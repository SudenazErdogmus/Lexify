using System;
using System.Collections.Generic;
using UnityEngine;

public enum SalonSlot { Chair, Shelf, Lamp, Rug, Table }

/// <summary>
/// The new salon catalogue has stable string IDs. Existing furniture bitmasks,
/// gold and room keys are deliberately owned by the original controller.
/// Developer previews live only in memory and never become purchases.
/// </summary>
public sealed class PaytakSalonInventory
{
    public const string SaveKey = "PaytakWorld.SalonInventory.v1";

    public sealed class Item
    {
        public readonly string Id, Name, Style, AssetName;
        public readonly SalonSlot Slot;
        public readonly int Price;

        public Item(string id, string name, string style, SalonSlot slot, int price, string assetName)
        {
            Id = id; Name = name; Style = style; Slot = slot; Price = price; AssetName = assetName;
        }
    }

    // The texture array uses this order; never change an existing product ID.
    // AssetName excludes the .png extension.
    public static readonly Item[] Catalog =
    {
        new Item("salon.chair.forest", "Orman yeşili koltuk", "Orman Yeşili", SalonSlot.Chair, 45, "Salon_Chair_Forest"),
        new Item("salon.chair.cream", "Krem keten koltuk", "Krem / Ahşap", SalonSlot.Chair, 45, "Salon_Chair_Cream"),
        new Item("salon.chair.lavender", "Lavanta koltuk", "Pastel Lavanta", SalonSlot.Chair, 45, "Salon_Chair_Lavender"),
        new Item("salon.shelf.forest", "Orman kitaplığı", "Orman Yeşili", SalonSlot.Shelf, 75, "Salon_Bookshelf_Forest"),
        new Item("salon.shelf.cream", "Meşe kitaplık", "Krem / Ahşap", SalonSlot.Shelf, 75, "Salon_Bookshelf_Cream"),
        new Item("salon.shelf.lavender", "Lavanta kitaplık", "Pastel Lavanta", SalonSlot.Shelf, 75, "Salon_Bookshelf_Lavender"),
        new Item("salon.lamp.forest", "Orman lambaderi", "Orman Yeşili", SalonSlot.Lamp, 30, "Salon_FloorLamp_Forest"),
        new Item("salon.lamp.cream", "Keten lambader", "Krem / Ahşap", SalonSlot.Lamp, 30, "Salon_FloorLamp_Cream"),
        new Item("salon.lamp.lavender", "Lavanta lambader", "Pastel Lavanta", SalonSlot.Lamp, 30, "Salon_FloorLamp_Lavender"),
        new Item("salon.rug.forest", "Orman dokuma halı", "Orman Yeşili", SalonSlot.Rug, 25, "Salon_Rug_Forest"),
        new Item("salon.rug.cream", "Krem dokuma halı", "Krem / Ahşap", SalonSlot.Rug, 25, "Salon_Rug_Cream"),
        new Item("salon.rug.lavender", "Lavanta halı", "Pastel Lavanta", SalonSlot.Rug, 25, "Salon_Rug_Lavender"),
        new Item("salon.table.forest", "Orman yan sehpa", "Orman Yeşili", SalonSlot.Table, 30, "Salon_SideTable_Forest"),
        new Item("salon.table.cream", "Meşe yan sehpa", "Krem / Ahşap", SalonSlot.Table, 30, "Salon_SideTable_Cream"),
        new Item("salon.table.lavender", "Lavanta yan sehpa", "Pastel Lavanta", SalonSlot.Table, 30, "Salon_SideTable_Lavender")
    };

    [Serializable]
    sealed class SaveData
    {
        public int version;
        public List<string> owned = new List<string>();
        public List<Selection> equipped = new List<Selection>();
    }

    [Serializable]
    sealed class Selection
    {
        public int slot;
        public string id;
    }

    readonly HashSet<string> purchased = new HashSet<string>(StringComparer.Ordinal);
    readonly Dictionary<SalonSlot, string> equipped = new Dictionary<SalonSlot, string>();
    readonly Dictionary<SalonSlot, string> preview = new Dictionary<SalonSlot, string>();
    bool loaded;
    public bool CanSave { get; private set; } = true;
    public string LoadError { get; private set; } = "";

    public static Item Get(string id)
    {
        if (string.IsNullOrEmpty(id)) return null;
        for (int i = 0; i < Catalog.Length; i++)
            if (string.Equals(Catalog[i].Id, id, StringComparison.Ordinal)) return Catalog[i];
        return null;
    }

    public void Load()
    {
        purchased.Clear(); equipped.Clear(); preview.Clear();
        loaded = true; CanSave = true; LoadError = "";
        string raw = PaytakAccountPrefs.GetString(SaveKey, "");
        if (string.IsNullOrWhiteSpace(raw)) return;
        try
        {
            string trimmed = raw.Trim();
            if (!trimmed.StartsWith("{", StringComparison.Ordinal) || !trimmed.EndsWith("}", StringComparison.Ordinal))
                throw new FormatException("Salon kaydı JSON nesnesi değil.");
            SaveData data = JsonUtility.FromJson<SaveData>(raw);
            if (data == null || data.version != 1)
                throw new FormatException("Salon kayıt sürümü desteklenmiyor.");
            if (data.owned != null)
                foreach (string id in data.owned)
                    if (Get(id) != null) purchased.Add(id);
            if (data.equipped != null)
                foreach (Selection selection in data.equipped)
                {
                    if (selection == null || !ValidSlot(selection.slot)) continue;
                    Item item = Get(selection.id);
                    if (item != null && (int)item.Slot == selection.slot && purchased.Contains(item.Id))
                        equipped[item.Slot] = item.Id;
                }
        }
        catch (Exception exception)
        {
            // Never silently overwrite a malformed or future-version save.
            // Existing legacy purchases still work in the original controller.
            purchased.Clear(); equipped.Clear(); CanSave = false;
            LoadError = "Salon varyasyon kaydı okunamadı; mevcut kayıt korundu.";
            Debug.LogWarning("Paytak: " + LoadError + " " + exception.Message);
        }
    }

    void EnsureLoaded() { if (!loaded) Load(); }
    static bool ValidSlot(int slot) { return slot >= 0 && slot <= (int)SalonSlot.Table; }

    public bool Owns(string id)
    {
        EnsureLoaded();
        return id != null && purchased.Contains(id);
    }

    // Only call after the controller has checked the price and available art.
    // For a purchase use flush:false, update GoldKey, then PaytakAccountPrefs.Save()
    // once in the controller. The helper never modifies the gold balance.
    public bool MarkPurchasedAndEquip(string id, bool flush = true)
    {
        EnsureLoaded();
        Item item = Get(id);
        if (!CanSave || item == null || purchased.Contains(id)) return false;
        purchased.Add(id); equipped[item.Slot] = id;
        Save(flush);
        return true;
    }

    public bool EquipOwned(string id)
    {
        EnsureLoaded();
        Item item = Get(id);
        if (!CanSave || item == null || !purchased.Contains(id)) return false;
        equipped[item.Slot] = id;
        Save(true);
        return true;
    }

    public bool EquipPreview(string id)
    {
        EnsureLoaded();
        Item item = Get(id);
        if (item == null) return false;
        preview[item.Slot] = id;
        return true;
    }

    public void ClearPreview() { preview.Clear(); }

    // null means "use the existing legacy furniture choice for this slot".
    public string ActiveId(SalonSlot slot, bool devMode)
    {
        EnsureLoaded();
        if (!ValidSlot((int)slot)) return null;
        string id;
        if (devMode && preview.TryGetValue(slot, out id)) return id;
        return equipped.TryGetValue(slot, out id) && purchased.Contains(id) ? id : null;
    }

    public void ClearSelection(SalonSlot slot, bool devMode)
    {
        EnsureLoaded();
        if (!ValidSlot((int)slot)) return;
        if (devMode)
        {
            // An explicit null overrides a purchased new variant temporarily.
            preview[slot] = null;
            return;
        }
        if (CanSave && equipped.Remove(slot)) Save(true);
    }

    // Preserve valid equipped choices while replacing account ownership.
    public bool ApplyServerInventory(HashSet<string> ids)
    {
        EnsureLoaded(); if (!CanSave || ids == null) return false;
        var oldPurchased = new HashSet<string>(purchased, StringComparer.Ordinal);
        var oldEquipped = new Dictionary<SalonSlot, string>(equipped);
        try
        {
            purchased.Clear();
            foreach (var item in Catalog) if (ids.Contains(item.Id)) purchased.Add(item.Id);
            foreach (var slot in new List<SalonSlot>(equipped.Keys))
                if (!purchased.Contains(equipped[slot])) equipped.Remove(slot);
            // A restored account without a local selection gets one owned variant per slot.
            foreach (var item in Catalog)
                if (purchased.Contains(item.Id) && !oldPurchased.Contains(item.Id) && !equipped.ContainsKey(item.Slot)) equipped[item.Slot] = item.Id;
            Save(false); return true;
        }
        catch (Exception)
        {
            purchased.Clear(); foreach (var id in oldPurchased) purchased.Add(id);
            equipped.Clear(); foreach (var pair in oldEquipped) equipped[pair.Key] = pair.Value;
            return false;
        }
    }

    void Save(bool flush)
    {
        if (!CanSave) return;
        var data = new SaveData { version = 1 };
        // Deterministic catalogue order keeps the saved JSON easy to compare.
        foreach (Item item in Catalog)
            if (purchased.Contains(item.Id)) data.owned.Add(item.Id);
        for (int index = 0; index <= (int)SalonSlot.Table; index++)
        {
            string id;
            if (equipped.TryGetValue((SalonSlot)index, out id) && purchased.Contains(id))
                data.equipped.Add(new Selection { slot = index, id = id });
        }
        PaytakAccountPrefs.SetString(SaveKey, JsonUtility.ToJson(data));
        if (flush) PaytakAccountPrefs.Save();
    }
}
