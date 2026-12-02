using System;
using System.Collections.Generic;
using UnityEngine;

public partial class PaytakWorld2DController
{
    private const string LexifyPendingPrefix = "PaytakWorld.Lexify.PendingPurchase.v1.";
    private const string LexifyPreparePrefix = "PaytakWorld.Lexify.PendingPrepare.v1.";
    private int appliedInventoryRevision = -1;
#if UNITY_ANDROID && !UNITY_EDITOR
    private float nextInventoryRefresh;
#endif

    private void TickLexifyWallet()
    {
#if UNITY_ANDROID && !UNITY_EDITOR
        if (devActive) { appliedInventoryRevision = -1; return; }
        gold = PaytakLexifySession.IsLinked ? PaytakLexifySession.Gold : 0;
        if (!PaytakLexifySession.IsLinked || PaytakLexifySession.Instance == null) return;
        if (PaytakLexifySession.InventoryRevision > 0 && appliedInventoryRevision != PaytakLexifySession.InventoryRevision)
            SyncLexifyInventory();
        if (Time.unscaledTime >= nextInventoryRefresh && !PaytakLexifySession.IsLoading && !PaytakLexifySession.IsPurchasing)
        {
            nextInventoryRefresh = Time.unscaledTime + 45f;
            PaytakLexifySession.Instance.RefreshWallet();
        }
#endif
    }

    private bool SyncLexifyInventory()
    {
        if (devActive || !PaytakLexifySession.IsLinked || PaytakLexifySession.InventoryRevision <= 0) return false;
        if (appliedInventoryRevision == PaytakLexifySession.InventoryRevision) return true;
        if (!roomInventory90.CanSave || !salon.CanSave) return false;
        var ids = new HashSet<string>(PaytakLexifySession.OwnedItems, StringComparer.Ordinal);
        int mask = 0;
        for (int i = 0; i < Prices.Length; i++) if (ids.Contains("legacy." + i)) mask |= 1 << i;
        if (!roomInventory90.ApplyServerInventory(ids, PaytakLexifySession.Stock, mask) || !salon.ApplyServerInventory(ids)) return false;
        owned = mask;
        gold = PaytakLexifySession.Gold;
        appliedInventoryRevision = PaytakLexifySession.InventoryRevision;
        SaveEconomy();
        RefreshFurniture(); RebuildShop();
        return true;
    }

    private static string PendingLexifyId(string key)
    {
        string id = PaytakAccountPrefs.GetString(key, "");
        if (!Guid.TryParse(id, out _))
        {
            id = Guid.NewGuid().ToString();
            PaytakAccountPrefs.SetString(key, id);
            PaytakAccountPrefs.Save();
        }
        return id;
    }

    private bool HandleLexifyPurchase(int code)
    {
#if UNITY_ANDROID && !UNITY_EDITOR
        if (devActive) return false;
        var session = PaytakLexifySession.Instance;
        if (!PaytakLexifySession.IsLinked || session == null)
        { shopMessage = "Lexify oturumu bulunamadı."; return true; }
        if (PaytakLexifySession.IsPurchasing || PaytakLexifySession.IsLoading)
        { shopMessage = "İşlem devam ediyor..."; return true; }
        if (!PaytakLexifySession.WalletReady || PaytakLexifySession.InventoryRevision <= 0)
        { shopMessage = "Altın ve envanter doğrulanıyor. Tekrar dene."; session.RefreshWallet(); return true; }
        if (!SyncLexifyInventory())
        { shopMessage = "Hesap envanteri yerel kayda uygulanamadı."; return true; }

        string itemId;
        bool ingredient = false;
        if (IsRoomCode90(code))
        {
            int index = code - RoomItemStart90;
            var item = PaytakRoomInventory.Catalog[index];
            if (!PaytakRoomInventory.IsAvailable(item) || !roomSprites90[index])
            { shopMessage = "Ürün veya görsel bulunamadı."; return true; }
            itemId = item.Id; ingredient = item.Kind == RoomItemKind.Ingredient;
        }
        else if (IsVariant90(code))
        {
            int index = code - VariantStart;
            if (!salonSprites[index]) { shopMessage = "Ürün görseli eksik."; return true; }
            itemId = PaytakSalonInventory.Catalog[index].Id;
        }
        else
        {
            if (code < 0 || code >= Prices.Length || !decorSprites[code])
            { shopMessage = "Eşya bulunamadı."; return true; }
            if ((code == 16 || code == 17) && (!Owns(15) || !decorSprites[15]))
            { shopMessage = "Önce ocağı satın al."; return true; }
            itemId = "legacy." + code;
        }
        string key = LexifyPendingPrefix + itemId;
        bool pending = Guid.TryParse(PaytakAccountPrefs.GetString(key, ""), out _);
        if (!pending && !ingredient && ShopOwns(code)) return false;
        string id = PendingLexifyId(key);
        shopMessage = "Satın alma doğrulanıyor...";
        session.Purchase(itemId, id, (response, error) =>
        {
            if (!this) return;
            if (response == null) { shopMessage = error; return; }
            if (devActive) return;
            if (!SyncLexifyInventory()) { shopMessage = "Sunucu onayladı; envanter kaydedilemedi. Tekrar dene."; return; }
            string message = "Satın alım kaydedildi.";
            if (IsRoomCode90(code))
            {
                var item = PaytakRoomInventory.Catalog[code - RoomItemStart90];
                // Stock is already absolute and authoritative; never increment it again.
                if (item.Kind == RoomItemKind.Ingredient)
                    message = item.Name + " · Kilerde " + roomInventory90.Quantity(item.Id) + " paket.";
                else if (item.Kind == RoomItemKind.Recipe)
                    message = item.Name + " tarifi açıldı.";
                else
                {
                    int ignored;
                    if (!roomInventory90.TryBuyOrEquip(item.Id, 0, false, out ignored, out message))
                    { shopMessage = message; return; }
                    LeaveActivity();
                }
            }
            else if (IsVariant90(code))
            {
                var item = PaytakSalonInventory.Catalog[code - VariantStart];
                if (!salon.EquipOwned(item.Id)) { shopMessage = "Eşya seçilemedi. Tekrar dene."; return; }
                LeaveActivity(); message = item.Name + " yerleştirildi.";
            }
            else
            {
                if (!Owns(code)) { shopMessage = "Eşya sahipliği doğrulanamadı."; return; }
                LeaveActivity(); Equip(code); message = ItemNames[code] + " yerleştirildi.";
            }
            gold = response.gold;
            PaytakAccountPrefs.DeleteKey(key); SaveEconomy();
            shopMessage = response.charged > 0 && !response.duplicate ? message + " -" + response.charged + " Altın" : message;
            RefreshFurniture(); RebuildShop();
        });
        return true;
#else
        return false;
#endif
    }

    // Called when Paytak reaches the counter. The original animation starts
    // only after server confirmation, with pendingRecipe90 cleared so the
    // original local TryPrepare is not called a second time.
    private bool HandleLexifyPreparation()
    {
#if UNITY_ANDROID && !UNITY_EDITOR
        if (devActive || string.IsNullOrEmpty(pendingRecipe90)) return false;
        string recipeId = pendingRecipe90;
        var session = PaytakLexifySession.Instance;
        if (session == null || !PaytakLexifySession.WalletReady || PaytakLexifySession.IsLoading || PaytakLexifySession.IsPurchasing || !SyncLexifyInventory())
        { LeaveActivity(); OpenShop90(1, 2); shopMessage = "Sunucu hazırlanıyor. Tekrar dene."; return true; }
        string key = LexifyPreparePrefix + recipeId;
        string id = PendingLexifyId(key);
        shopMessage = "Malzemeler doğrulanıyor...";
        session.Prepare(recipeId, id, (response, error) =>
        {
            if (!this || devActive) return;
            bool stillWaiting = roomId == 2 && routine == Routine.ToKitchen && pendingRecipe90 == recipeId;
            if (response == null)
            {
                if (stillWaiting) { LeaveActivity(); OpenShop90(1, 2); shopMessage = error; }
                return;
            }
            if (!SyncLexifyInventory())
            {
                if (stillWaiting) { LeaveActivity(); OpenShop90(1, 2); shopMessage = "Sunucu onayladı; stok güncellenemedi."; }
                return;
            }
            PaytakAccountPrefs.DeleteKey(key); SaveEconomy();
            if (!stillWaiting) return;
            activeRecipe90 = recipeId; pendingRecipe90 = null;
            var item = PaytakRoomInventory.Get(recipeId);
            shopMessage = (item != null ? item.Name : "Tarif") + " hazırlanıyor.";
            ArriveKitchen90();
        });
        return true;
#else
        return false;
#endif
    }
}
