using UnityEngine;
#if ENABLE_INPUT_SYSTEM
using UnityEngine.InputSystem;
#endif
#if UNITY_EDITOR
using UnityEditor;
using UnityEditor.SceneManagement;
#endif

public partial class PaytakWorld2DController : MonoBehaviour
{
    [Header("Art Assets")]
    public Texture2D forestTexture, runTexture, idleTexture, standTexture;
    public Texture2D homeTexture;
    public Texture2D kitchenTexture, bedroomTexture, cinemaTexture;
    public Texture2D[] activityTextures = new Texture2D[3];
    public Texture2D[] furnitureTextures = new Texture2D[18];
    [Header("Cozy upgrade")]
    public Material steamMaterial;
    [Range(.2f,1f)] public float cozySpeedMultiplier=.68f;
    [Range(.2f,1f)] public float cozyJumpMultiplier=.65f;
    [Min(.05f)] public float roomFadeSeconds=.4f;
    PaytakCozyEffects cozy;
    float manualVelocity, velocityDamp, walkStartX, walkElapsed, walkDuration, actorY, yDamp;
    bool readingCard, readRequested;
    int readingIndex;
    float nextSip, sipTimer;
    string readingMessage="";
    const string ReadingDayKey="PaytakWorld.ReadingDay.v1", ReadingMaskKey="PaytakWorld.ReadingMask.v1";
    static readonly string[] ReadingEN={"The forest is quiet today.","I enjoy a warm cup of tea.","A good book is a little adventure."};
    static readonly string[] ReadingTR={"Orman bugün sessiz.","Sıcak bir fincan çayın keyfini çıkarırım.","İyi bir kitap küçük bir maceradır."};
    int readingMask;
    bool IsBook(int i) => i==13 || i==14;
    bool IsKitchenItem(int i) => i>=15 && i<=17;
    bool CanCook => roomId==2 && Owns(15) && Owns(16) && furniture[15] && furniture[16] && furniture[15].gameObject.activeSelf && furniture[16].gameObject.activeSelf;
    float CozySpeed => Mathf.Max(.1f,moveSpeed*cozySpeedMultiplier);
    [Header("Movement")]
    public float moveSpeed = 3.5f, jumpHeight = 1.2f, jumpDuration = .7f;
    public float animationFPS = 12f, rabbitScale = .65f;
    public bool runArtFacesRight = true;
    const float Ground = -2.35f;
    const string GoldKey = "PaytakWorld.Gold.v1", MaskKey = "PaytakWorld.ForestCoins.v1";
    const string FurnitureKey = "PaytakWorld.Furniture.v1";
    const string RoomKey = "PaytakWorld.LastRoom.v1";
    const string ForestXKey = "PaytakWorld.ForestX.v1";
    const string HomeXKey = "PaytakWorld.HomeX.v1";
    // DEV is a temporary, isolated session; no test rewards or free items are saved.
    [Header("Developer tools")]
    public bool developerMode;
    [Tooltip("Normally DEV controls are limited to Editor / Development builds.")]
    public bool allowDeveloperToolsInRelease;
    [Header("Salon variants — configured by Apply DEV + Salon + Video")]
    public Texture2D[] salonVariantTextures = new Texture2D[15];
    [HideInInspector] public Rect[] salonVariantRects = new Rect[15];
    public CozyActivityVideoPlayer activityVideo;

    readonly PaytakSalonInventory salon = new PaytakSalonInventory();
    readonly Sprite[] salonSprites = new Sprite[15];
    readonly System.Collections.Generic.List<int> shopItems = new System.Collections.Generic.List<int>();
    readonly float[] devRoomPositions = new float[5];
    const int VariantStart = 100;
    bool devActive, ownedOnly, cookingVideoRequested, videoQueued;
    int salonFilter;
    string devMessage = "", devReadingDay = "", devQuizDay = "", observedDay = "";
    float nextDayCheck;
    CozyVideoActivity queuedVideo;
    public bool IsDeveloperMode => devActive;
    bool VideoBusy => activityVideo && activityVideo.IsBusy;
    bool DevToolsAvailable {
        get {
#if UNITY_EDITOR || DEVELOPMENT_BUILD
            return true;
#else
            return allowDeveloperToolsInRelease;
#endif
        }
    }
    static string Today => System.DateTime.Now.ToString("yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture);

    void LoadNormalProgress()
    {
        gold = Mathf.Max(0, PaytakAccountPrefs.GetInt(GoldKey, 0));
        collected = PaytakAccountPrefs.GetInt(MaskKey, 0) & 7;
        owned = PaytakAccountPrefs.GetInt(FurnitureKey, 0);
        chairChoice = PaytakAccountPrefs.GetInt(DecorKey + "chair", 0) == 6 ? 6 : 0;
        shelfChoice = PaytakAccountPrefs.GetInt(DecorKey + "shelf", 3) == 7 ? 7 : 3;
        fireChoice = PaytakAccountPrefs.GetInt(DecorKey + "fire", 5) == 8 ? 8 : 5;
        bookChoice = PaytakAccountPrefs.GetInt(DecorKey + "book", 13) == 14 ? 14 : 13;
        forestX = PaytakAccountPrefs.GetFloat(ForestXKey, -3f);
        homeX = PaytakAccountPrefs.GetFloat(HomeXKey, 0f);
        salon.Load(); Load90();
        ResetQuizDay(); ResetReadingDay(); observedDay = Today;
    }
    void CheckDayRollover()
    {
        if (Time.unscaledTime < nextDayCheck) return;
        nextDayCheck = Time.unscaledTime + 1f;
        string date = Today;
        if (date == observedDay) return;
        observedDay = date;
        ResetQuizDay(); ResetReadingDay();
        quizChoice = -1; quizMessage = "";
        if (panel == "Hazine") OpenQuiz();
        readingMessage = (readingMask & (1 << readingIndex)) == 0
            ? "Yeni gün, yeni bir okuma ödülü." : "Bu ifade bugün ödüllendirildi.";
        if (VideoBusy) SyncVideoReadingCard();
    }
    void AddGold(int amount)
    {
        gold = (int)System.Math.Min(int.MaxValue, (long)gold + Mathf.Max(0, amount));
    }
    void SaveEconomy()
    {
        if (devActive) return;
        PaytakAccountPrefs.SetInt(GoldKey, gold);
        PaytakAccountPrefs.SetInt(FurnitureKey, owned);
        PaytakAccountPrefs.SetInt(MaskKey, collected);
        PaytakAccountPrefs.Save();
    }
    void PollDeveloperMode()
    {
        bool key = false;
#if ENABLE_INPUT_SYSTEM
        if (Keyboard.current != null) key = Keyboard.current.f1Key.wasPressedThisFrame;
#else
        key = Input.GetKeyDown(KeyCode.F1);
#endif
        if (!DevToolsAvailable) developerMode = false;
        else if (key) developerMode = !developerMode;
        if (developerMode != devActive && !(cozy && cozy.IsFading)) SetDeveloperMode(developerMode);
    }
    public void SetDeveloperMode(bool value)
    {
        if (PaytakLexifySession.IsPurchasing)
            return;

        value = value && DevToolsAvailable;
        developerMode = value;
        if (!worldReady || value == devActive || (cozy && cozy.IsFading)) return;
        if (activityVideo) activityVideo.CloseImmediately();
        videoQueued = false; manualVelocity = velocityDamp = 0;
        if (value)
        {
            SaveLocation(true); // Flush the real position BEFORE entering the test session.
            devRoomPositions[0] = forestX; devRoomPositions[1] = homeX;
            for (int i = 2; i < devRoomPositions.Length; i++)
                devRoomPositions[i] = PaytakAccountPrefs.GetFloat(RoomXKey(i), 0f);
            devRoomPositions[roomId] = playerX;
            devReadingDay = devQuizDay = Today;
            salon.ClearPreview(); Preview90();
            devActive = true;
            devMessage = "Ücretsiz denemeler ve test altını normal kayda yazılmaz.";
            LeaveActivity(); panel = "";
            RefreshFurniture();
        }
        else
        {
            LeaveActivity(); panel = "";
            devActive = false;
            LoadNormalProgress();
            ApplyRoom(Mathf.Clamp(PaytakAccountPrefs.GetInt(RoomKey, 0), 0, 4));
        }
        RebuildShop();
    }
    void ResetDevSession()
    {
        if (!devActive) return;
        if (activityVideo) activityVideo.CloseImmediately();
        LeaveActivity(); videoQueued = false;
        gold = 0; collected = quizMask = readingMask = 0;
        chairChoice = 0; shelfChoice = 3; fireChoice = 5; bookChoice = 13;
        devReadingDay = devQuizDay = Today;
        salon.ClearPreview(); Preview90();
        // Explicit legacy previews override normal equipped variants for this test session.
        for (int i = 0; i < 5; i++) salon.ClearSelection((SalonSlot)i, true);
        for (int i = 0; i < devRoomPositions.Length; i++) devRoomPositions[i] = i == 0 ? -3f : 0f;
        ApplyRoom(0); RebuildShop();
        devMessage = "Test oturumu sıfırlandı. Normal kayıt değişmedi.";
        panel = "DEV";
    }
    void ResetNormalSave()
    {
        if (!devActive) return;
        if (PaytakLexifySession.IsLinked) { devMessage = "Çevrimiçi hesap kaydı DEV içinden değiştirilemez."; panel = "DEV"; return; }
        string error;
        if (PaytakSaveBackup.ResetNormalProgress(out error))
            devMessage = "Normal kayıt yedeklendi ve sıfırlandı. DEV kapanınca yeni oyun açılır.";
        else devMessage = error;
        panel = "DEV";
    }
    void RestoreNormalSave()
    {
        if (!devActive) return;
        if (PaytakLexifySession.IsLinked) { devMessage = "Çevrimiçi hesap kaydı DEV içinden değiştirilemez."; panel = "DEV"; return; }
        string error;
        devMessage = PaytakSaveBackup.RestoreNormalProgress(out error)
            ? "Son sıfırlama öncesindeki kayıt geri yüklendi. DEV'i kapatınca görebilirsin." : error;
        panel = "DEV";
    }

    static bool TrySalonSlot(int legacyIndex, out SalonSlot slot)
    {
        switch (legacyIndex)
        {
            case 0: case 6: slot = SalonSlot.Chair; return true;
            case 3: case 7: slot = SalonSlot.Shelf; return true;
            case 10: slot = SalonSlot.Lamp; return true;
            case 1: slot = SalonSlot.Rug; return true;
            case 11: slot = SalonSlot.Table; return true;
            default: slot = SalonSlot.Chair; return false;
        }
    }
    int VariantIndex(string id)
    {
        if (string.IsNullOrEmpty(id)) return -1;
        for (int i = 0; i < PaytakSalonInventory.Catalog.Length; i++)
            if (PaytakSalonInventory.Catalog[i].Id == id) return i;
        return -1;
    }
    int SelectedVariant(int slot)
    {
        SalonSlot category;
        return TrySalonSlot(slot, out category) ? VariantIndex(salon.ActiveId(category, devActive)) : -1;
    }
    int RenderedVariant(int slot)
    {
        int index = SelectedVariant(slot);
        return index >= 0 && index < salonSprites.Length && salonSprites[index] ? index : -1;
    }
    static int LegacySlot(SalonSlot slot)
    {
        return slot == SalonSlot.Chair ? 0 : slot == SalonSlot.Shelf ? 3 : slot == SalonSlot.Lamp ? 10 : slot == SalonSlot.Rug ? 1 : 11;
    }
    void CreateSalonSprites()
    {
        for (int i = 0; i < salonSprites.Length; i++)
        {
            var texture = salonVariantTextures != null && i < salonVariantTextures.Length ? salonVariantTextures[i] : null;
            if (!texture) continue;
            Rect r = salonVariantRects != null && i < salonVariantRects.Length ? salonVariantRects[i] : default(Rect);
            if (r.width <= 0 || r.height <= 0 || r.x < 0 || r.y < 0 || r.xMax > 1.001f || r.yMax > 1.001f)
                r = new Rect(0, 0, 1, 1);
            Rect pixels = new Rect(r.x * texture.width, r.y * texture.height,
                r.width * texture.width, r.height * texture.height);
            salonSprites[i] = Sprite.Create(texture, pixels, new Vector2(.5f, 0), 100f, 0, SpriteMeshType.FullRect);
        }
    }
    bool ShopOwns(int code)
    {
        if (cozy90Enabled) return ShopOwns90(code);
        return code >= VariantStart ? devActive || salon.Owns(PaytakSalonInventory.Catalog[code - VariantStart].Id) : Owns(code);
    }
    bool ShopEquipped(int code)
    {
        if (cozy90Enabled) return ShopEquipped90(code);
        if (code >= VariantStart)
        {
            var item = PaytakSalonInventory.Catalog[code - VariantStart];
            return RenderedVariant(LegacySlot(item.Slot)) == code - VariantStart;
        }
        SalonSlot slot;
        if (TrySalonSlot(code, out slot) && RenderedVariant(LegacySlot(slot)) >= 0) return false;
        return Owns(code) && ActiveItem(Slot(code)) == code;
    }
    void RebuildShop()
    {
        if (cozy90Enabled) { RebuildShop90(); return; }
        shopItems.Clear();
        shopPage = Mathf.Clamp(shopPage, 0, Catalog.Length - 1);
        if (shopPage == 0)
            for (int i = 0; i < PaytakSalonInventory.Catalog.Length; i++) AddShopItem(VariantStart + i);
        foreach (int i in Catalog[shopPage]) AddShopItem(i);
        int lastPage = shopItems.Count == 0 ? 0 : (shopItems.Count - 1) / 6 * 6;
        shopOffset = Mathf.Clamp(shopOffset, 0, lastPage);
    }
    void AddShopItem(int code)
    {
        if (ownedOnly && !ShopOwns(code)) return;
        if (shopPage == 0 && salonFilter > 0)
        {
            SalonSlot slot;
            if (code >= VariantStart) slot = PaytakSalonInventory.Catalog[code - VariantStart].Slot;
            else if (!TrySalonSlot(code, out slot)) return;
            if ((int)slot != salonFilter - 1) return;
        }
        shopItems.Add(code);
    }
    void OpenShop(int page)
    {
        if (cozy90Enabled) { OpenShop90(page); return; }
        panel = "Mağaza"; shopPage = Mathf.Clamp(page, 0, 3); shopOffset = 0;
        salonFilter = 0; ownedOnly = false;
        shopMessage = devActive ? "DEV: Tüm ürünleri ücretsiz deneyebilirsin." : "Satın aldığın ürünler envanterinde kalır.";
        RebuildShop();
    }
    void PurchaseShopItem(int code)
    {
        if (HandleLexifyPurchase(code))
            return;

        if (cozy90Enabled)
            Purchase90(code);
        else
            PurchaseShopItemLegacy(code);
    }
    void PurchaseShopItemLegacy(int code)
    {
        if (code < VariantStart) { Purchase(code); RebuildShop(); return; }
        int index = code - VariantStart;
        if (index < 0 || index >= salonSprites.Length) return;
        var item = PaytakSalonInventory.Catalog[index];
        if (!salonSprites[index]) { shopMessage = "Bu ürünün PNG görseli eksik."; return; }
        if (devActive)
        {
            salon.EquipPreview(item.Id);
            shopMessage = item.Name + " — ücretsiz DEV denemesi.";
        }
        else if (salon.Owns(item.Id))
        {
            if (!salon.EquipOwned(item.Id)) { shopMessage = salon.LoadError; return; }
            shopMessage = item.Name + " yerleştirildi.";
        }
        else
        {
            if (!salon.CanSave) { shopMessage = salon.LoadError; return; }
            if (gold < item.Price) { shopMessage = (item.Price - gold) + " altın daha gerekiyor."; return; }
            if (!salon.MarkPurchasedAndEquip(item.Id, false)) return;
            gold -= item.Price;
            SaveEconomy();
            shopMessage = item.Name + " satın alındı ve yerleştirildi.";
        }
        LeaveActivity(); RefreshFurniture(); RebuildShop();
    }

    void QueueActivityVideo(CozyVideoActivity activity)
    {
        if (!activityVideo || !activityVideo.HasClip(activity)) return;
        queuedVideo = activity; videoQueued = true;
    }
    void PlayQueuedVideo()
    {
        if (!videoQueued || !activityVideo || VideoBusy) return;
        var requested = queuedVideo; videoQueued = false;
        if (activityVideo.TryPlay(requested, () =>
        {
            manualVelocity = velocityDamp = 0;
            if (routine == Routine.Reading) { routineTimer = 0; nextPage = 2.2f; nextSip = 7.5f; }
            if (routine == Routine.Cooking) routineTimer = 0;
            if (activityVideo && !string.IsNullOrEmpty(activityVideo.LastError))
                devMessage = "Video açılamadı; mevcut 2D animasyon devam ediyor.";
        }))
        {
            if (pageAudio) pageAudio.Stop();
            if (requested == CozyVideoActivity.ReadingTea) SyncVideoReadingCard();
            else activityVideo.ClearReadingCard();
        }
    }
    void SyncVideoReadingCard()
    {
        if (!activityVideo || !VideoBusy || routine != Routine.Reading) return;
        readingCard = true;
        activityVideo.SetReadingCard(ReadingEN[readingIndex], ReadingTR[readingIndex], readingMessage,
            (readingMask & (1 << readingIndex)) == 0,
            () => { RewardReading(); SyncVideoReadingCard(); },
            () => {
                ResetReadingDay(); readingIndex = (readingIndex + 1) % ReadingEN.Length;
                readingMessage = (readingMask & (1 << readingIndex)) != 0
                    ? "Bu ifade bugün ödüllendirildi." : "Oku, anlamını düşün.";
                SyncVideoReadingCard();
            });
    }
    void BeginCinema()
    {
        if (cozy90Enabled) { BeginCinemaPolish(); return; }
        LeaveActivity(); panel = "";
        if (activityVideo && activityVideo.HasClip(CozyVideoActivity.Cinema))
        { QueueActivityVideo(CozyVideoActivity.Cinema); PlayQueuedVideo(); }
        else panel = "Sinema videosu";
    }

    Rect DevToggle => R(248, 19, 76, 38);
    Rect DevTools => R(18, 77, 146, 36);
    Rect DevAction(int row) => R(W / 2 - 215, H / 2 - 105 + row * 46, 430, 39);
    Rect DevBack => R(W / 2 - 95, H / 2 + 162, 190, 38);
    Rect DevConfirm => R(W / 2 - 210, H / 2 + 75, 200, 42);
    Rect DevCancel => R(W / 2 + 10, H / 2 + 75, 200, 42);
    Rect ShopFilter(int index) => R(ShopX + 20 + index * 98, ShopY + 108, 92, 28);
    Rect ShopInventory => R(ShopX + 616, ShopY + 108, 204, 28);
    bool DevPointer(Vector2 point, bool began)
    {
        if (!DevToolsAvailable) return false;
        if (DevToggle.Contains(point) && panel != "Mağaza")
        { if (began) SetDeveloperMode(!devActive); return true; }
        if (devActive && panel == "" && DevTools.Contains(point))
        { if (began) panel = "DEV"; return true; }
        if (panel == "DEV")
        {
            if (!began) return true;
            if (DevAction(0).Contains(point)) { AddGold(500); devMessage = "+500 test altını eklendi."; }
            else if (DevAction(1).Contains(point)) ResetDevSession();
            else if (DevAction(2).Contains(point)) panel = "DEV sıfırlama";
            else if (DevAction(3).Contains(point) && PaytakSaveBackup.HasBackup) panel = "DEV geri yükleme";
            else if (DevBack.Contains(point)) panel = "";
            return true;
        }
        if (panel == "DEV sıfırlama" || panel == "DEV geri yükleme")
        {
            if (!began) return true;
            if (DevConfirm.Contains(point))
            { if (panel == "DEV sıfırlama") ResetNormalSave(); else RestoreNormalSave(); }
            else if (DevCancel.Contains(point)) panel = "DEV";
            return true;
        }
        return false;
    }
    void DrawDevUI()
    {
        if (!DevToolsAvailable) return;
        var small = new GUIStyle(devActive ? shopTabActive : shopTab) { fontSize = Mathf.Max(11, Mathf.RoundToInt(13 * Unit)) };
        if (panel != "Mağaza") PaytakCozyTheme.DrawButton(DevToggle, devActive ? "DEV: ON" : "DEV", small);
        if (devActive && panel == "") PaytakCozyTheme.DrawButton(DevTools, "DEV araçları", small);
        if (panel == "DEV")
        {
            GUI.Box(R(W / 2 - 235, H / 2 - 170, 470, 380), "", shopShell);
            GUI.Label(R(W / 2 - 215, H / 2 - 160, 430, 44), "Geliştirici modu · test oturumu", headingStyle);
            var style = new GUIStyle(shopTab) { fontSize = Mathf.Max(11, Mathf.RoundToInt(16 * Unit)) };
            PaytakCozyTheme.DrawButton(DevAction(0), "+500 test altını", style);
            PaytakCozyTheme.DrawButton(DevAction(1), "Yalnız DEV oturumunu sıfırla", style);
            PaytakCozyTheme.DrawButton(DevAction(2), "Normal kaydı sıfırla…", style);
            PaytakCozyTheme.DrawButton(DevAction(3), PaytakSaveBackup.HasBackup ? "Son kayıt yedeğini geri yükle…" : "Henüz sıfırlama yedeği yok", style);
            GUI.Label(R(W / 2 - 215, H / 2 + 85, 430, 70), devMessage, textStyle);
            PaytakCozyTheme.DrawButton(DevBack, "Oyuna dön", style);
        }
        else if (panel == "DEV sıfırlama" || panel == "DEV geri yükleme")
        {
            bool reset = panel == "DEV sıfırlama";
            GUI.Box(R(W / 2 - 235, H / 2 - 145, 470, 280), "", shopShell);
            GUI.Label(R(W / 2 - 210, H / 2 - 128, 420, 44), reset ? "Normal kayıt sıfırlansın mı?" : "Kayıt yedeği geri yüklensin mi?", headingStyle);
            GUI.Label(R(W / 2 - 210, H / 2 - 75, 420, 135), reset
                ? "Paytak altını, satın alımlar, oda ve günlük ödüller sıfırlanır. Önce bir geri yükleme yedeği alınır. Diğer uygulama kayıtlarına dokunulmaz."
                : "Normal Paytak ilerlemesi son sıfırlama öncesindeki yedekle değiştirilir. Yedekten sonra yaptığın ilerlemeler bu işlemle geri alınır.", textStyle);
            var style = new GUIStyle(shopTab) { fontSize = Mathf.Max(11, Mathf.RoundToInt(16 * Unit)) };
            PaytakCozyTheme.DrawButton(DevConfirm, reset ? "Evet, yedekle ve sıfırla" : "Evet, geri yükle", style);
            PaytakCozyTheme.DrawButton(DevCancel, "Vazgeç", style);
        }
    }

    bool worldReady;
    float nextLocationSave;
    void SaveLocation(bool flush)
    {
        if (!worldReady) return;
        if (devActive) { devRoomPositions[roomId] = playerX; return; }
        if (roomId == 0) forestX = playerX; else if (roomId == 1) homeX = playerX;
        else PaytakAccountPrefs.SetFloat(RoomXKey(roomId), playerX);
        PaytakAccountPrefs.SetInt(RoomKey, roomId);
        PaytakAccountPrefs.SetFloat(ForestXKey, forestX);
        PaytakAccountPrefs.SetFloat(HomeXKey, homeX);
        if (flush) PaytakAccountPrefs.Save();
    }
    void OnApplicationPause(bool paused) { if (paused) SaveLocation(true); }
    void OnApplicationFocus(bool focused) { if (!focused) SaveLocation(true); }
    void OnApplicationQuit() { SaveLocation(true); }
    void OnDisable() { ClearPolishActivity(); if (activityVideo) activityVideo.CloseImmediately(); SaveLocation(true); }
    void OnDestroy() { CleanupPolish(); Cleanup90(); foreach (var sprite in salonSprites) if (sprite) Destroy(sprite); }
    static readonly string[] ItemNames = {"Yeşil koltuk", "Halı", "Saksı", "Klasik kitaplık", "Yatak", "Klasik şömine", "Tarçın koltuk", "Masal kitaplığı", "Taş şömine", "Havuçlu perde", "Lambader", "Yan sehpa", "Tavşan portresi", "Forest Tales", "Cozy Days", "Ocak", "Çorba tenceresi", "Çay fincanı"};
    static readonly int[][] Catalog = {new[]{0,1,2,3,5,6,7,8,9,10,11,12},new[]{15,16,17},new[]{4},new int[0]};
    static readonly string[] CatalogNames={"Salon", "Mutfak", "Yatak Odası", "Sinema Odası"};
    int shopOffset;
    int ShopVisible => Mathf.Min(6, Mathf.Max(0,shopItems.Count-shopOffset));
    int shopPage, chairChoice, shelfChoice, fireChoice, bookChoice=13;
    const string DecorKey="PaytakWorld.SalonChoices.v1.";
    int Slot(int i) { return i==6?0:i==7?3:i==8?5:i; }
    bool HasSlot(int i) => RenderedVariant(i)>=0 || Owns(i) || (i==0 && Owns(6)) || (i==3 && Owns(7)) || (i==5 && Owns(8));
    bool HasBook => (cozy90Enabled && roomInventory90.ActiveId("library.book",devActive,bookChoice)!=null) || Owns(13) || Owns(14);
    int ActiveItem(int slot) {
        int selected=slot==0?chairChoice:slot==3?shelfChoice:slot==5?fireChoice:slot;
        if(Owns(selected) && decorSprites[selected])return selected;
        if(Owns(slot) && decorSprites[slot])return slot;
        int alternate=slot==0?6:slot==3?7:slot==5?8:slot;
        return Owns(alternate) && decorSprites[alternate]?alternate:-1;
    }
    void Equip(int i) {
        SalonSlot slot;
        if (TrySalonSlot(i, out slot)) salon.ClearSelection(slot, devActive);
        if (i==0 || i==6) chairChoice=i;
        if (i==3 || i==7) shelfChoice=i;
        if (i==5 || i==8) fireChoice=i;
        if (IsBook(i)) bookChoice=i;
        if (!devActive) {
            PaytakAccountPrefs.SetInt(DecorKey+"chair",chairChoice);
            PaytakAccountPrefs.SetInt(DecorKey+"shelf",shelfChoice);
            PaytakAccountPrefs.SetInt(DecorKey+"fire",fireChoice);
            PaytakAccountPrefs.SetInt(DecorKey+"book",bookChoice);
            PaytakAccountPrefs.Save();
        }
        RefreshFurniture();
    }
    string BookTitle => cozy90Enabled ? BookTitle90 : HasBook?ItemNames[Owns(bookChoice)?bookChoice:Owns(13)?13:14]:"Günün ifadesi";
    static readonly int[] Prices = {30,20,15,65,90,120,45,80,135,25,25,20,15,10,15,35,20,12};
    static readonly float[] ItemX = {-.35f,0f,.19f,-.76f,.43f,.63f,0,0,0,0,.33f,-.12f,.37f,0,0,.27f,.27f,.27f};
    static readonly float[] ItemY = {-2.35f,-3.65f,-2.25f,-1.95f,-2.35f,-1.95f,0,0,0,-.20f,-2.25f,-2.35f,1.55f,0,0,-3.05f,0,0};
    static readonly float[] ItemHeight = {3.35f,1.10f,1.25f,3.65f,2.15f,3.15f,0,0,0,4.5f,2.65f,1.55f,1.18f,0,0,1.90f,.94f,.43f};
    static readonly float[] ItemWidth = {.30f,.62f,.12f,.20f,.29f,.25f,0,0,0,.29f,.09f,.11f,.10f,0,0,.30f,.12f,.065f};
    readonly SpriteRenderer[] furniture = new SpriteRenderer[18];
    readonly Sprite[] decorSprites = new Sprite[18];
    Sprite forestSprite, homeSprite;
    readonly Sprite[] rooms = new Sprite[5];
    static readonly string[] RoomNames={"Orman","Salon","Mutfak","Yatak Odası","Sinema Odası"};
    int roomId;
    bool atHome;
    bool InSalon => roomId==1;
    static string RoomXKey(int id) => "PaytakWorld.RoomX.v1."+id;
    float forestX = -3f, homeX = 0f;
    int owned;
    string shopMessage = "Altınlarınla evini güzelleştir!";
    float FloorY => atHome ? -3.05f : Ground;
    Camera cam;
    SpriteRenderer bg, rabbit;
    Transform actor;
    Sprite idle;
    readonly Sprite[] activities = new Sprite[3];
    bool walkTo, chairTarget;
    float targetX;
    int activity = -1; // -1: free, 0: sit, 1: read, 2: tea
    float ChairSeatY => cozy90Enabled ? SeatY90 : furniture[0].bounds.min.y + furniture[0].bounds.size.y * .34f;
    bool CanSit => InSalon && HasSlot(0) && furniture[0] && furniture[0].gameObject.activeSelf && activities[0];
    enum Routine { None, ToShelf, Choosing, ToChair, Reading, ToReturn, Returning, Resting, ToKitchen, Cooking, CookingDone, Descending, ToDining, Eating, Happy, ToChairTea, Drinking, ToCinema, Watching }
    Routine routine;
    float routineTimer, idleTimer, nextPage, pageTime=-1f;
    bool carryingBook;
    SpriteRenderer carried, turningPage;
    AudioSource pageAudio;
    const string QuizDayKey="PaytakWorld.SampleQuizDay.v1", QuizMaskKey="PaytakWorld.SampleQuizMask.v1";
    int quizMask, quizIndex, quizChoice=-1;
    string quizMessage="";
    static readonly string[] QuizWords={"curious","forest","cozy"};
    static readonly string[,] QuizAnswers={{"Yorgun","Meraklı","Mutlu"},{"Orman","Pencere","Nehir"},{"Soğuk","Gürültülü","Rahat ve sıcak"}};
    static readonly int[] QuizCorrect={1,0,2};
    bool CanRead => CanSit && HasSlot(3) && furniture[3] && furniture[3].gameObject.activeSelf && activities[1];
    void LeaveActivity() {
        ClearPolishActivity();
        ClearActivity90();
        activity=-1; walkTo=false; chairTarget=false; routine=Routine.None;
        carryingBook=false; pageTime=-1; idleTimer=0; readingCard=false; readRequested=false; sipTimer=0;
        videoQueued=false; cookingVideoRequested=false;
        RefreshFinalRoomsMotion();
    }
    void GoTo(float x, Routine next) {
        activity=-1; standTime=-1; jumpTime=-1;
        StartWalk(x); chairTarget=false; routine=next; routineTimer=0;
    }
    void StartWalk(float x) {
        if(!cam) return;
        float limit=Mathf.Max(.1f,cam.orthographicSize*cam.aspect-1.7f);
        targetX=Mathf.Clamp(x,-limit,limit);walkStartX=playerX;walkElapsed=0;
        walkDuration=Mathf.Max(.25f,Mathf.Abs(targetX-walkStartX)/CozySpeed*1.45f);
        manualVelocity=0;velocityDamp=0;walkTo=true;
    }
    void BeginRead(bool showCard=true) {
        if(!CanRead) { panel="Kitaplık"; return; }
        if(routine==Routine.Reading) {panel="";if(showCard){readRequested=true;ShowReadingCard();QueueActivityVideo(CozyVideoActivity.ReadingTea);}return;}
        LeaveActivity(); panel="";readRequested=showCard;
        GoTo(furniture[3].transform.position.x+.45f,Routine.ToShelf);
    }
    void BeginCook(bool requestVideo=true) {
        if(cozy90Enabled && requestVideo) { LeaveActivity(); OpenShop90(1,2); return; }
        if(!CanCook) {panel="Mutfak gerekli";return;}
        LeaveActivity();panel="";
        cookingVideoRequested=requestVideo;
        GoTo(furniture[16].transform.position.x-.66f,Routine.ToKitchen);
    }
    void ResetReadingDay() {
        if (UseLexifyRewardMasks())
            return;
        if(devActive) {if(devReadingDay!=Today){devReadingDay=Today;readingMask=0;}return;}
        string today=System.DateTime.Now.ToString("yyyy-MM-dd",System.Globalization.CultureInfo.InvariantCulture);
        if(PaytakAccountPrefs.GetString(ReadingDayKey,"")!=today) {
            PaytakAccountPrefs.SetString(ReadingDayKey,today);PaytakAccountPrefs.SetInt(ReadingMaskKey,0);PaytakAccountPrefs.Save();
        }
        readingMask=PaytakAccountPrefs.GetInt(ReadingMaskKey,0);
    }
    void ShowReadingCard() {
        ResetReadingDay();readingIndex=0;
        while(readingIndex<ReadingEN.Length-1 && (readingMask&(1<<readingIndex))!=0) readingIndex++;
        readingMessage=(readingMask&(1<<readingIndex))!=0?"Bugünkü ifadeler tamamlandı.":"Oku, anlamını düşün.";
        readingCard=true;
    }
    void RewardReading() {
        if(!readingCard || routine!=Routine.Reading)return;
        ResetReadingDay();
        int bit=1<<readingIndex;
        if((readingMask&bit)!=0){readingMessage="Bu ifade bugün ödüllendirildi."; FinishReadingPolish(); return;}
        if (HandleLexifyReward("reading", readingIndex))
            return;

        readingMask|=bit;AddGold(10);
        if(!devActive){PaytakAccountPrefs.SetInt(ReadingMaskKey,readingMask);SaveEconomy();}
        readingMessage="Harika! +10 Altın";
        if(polishHud)polishHud.Toast(readingMessage);
        FinishReadingPolish();
    }
    void RoutineArrival() {
        if(PolishArrival())return;
        switch(routine) {
            case Routine.ToShelf: routine=Routine.Choosing; routineTimer=0; break;
            case Routine.ToChair: SitDown(); carryingBook=false; activity=1; routine=Routine.Reading;
                routineTimer=0; nextPage=2.2f; pageTime=-1;nextSip=7.5f;sipTimer=0;
                if(readRequested){ShowReadingCard();QueueActivityVideo(CozyVideoActivity.ReadingTea);}break;
            case Routine.ToReturn: routine=Routine.Returning; routineTimer=0; break;
            case Routine.ToKitchen: if(cozy90Enabled){if(!HandleLexifyPreparation())ArriveKitchen90();break;} routine=Routine.Cooking;routineTimer=0;
                if(cookingVideoRequested)QueueActivityVideo(CozyVideoActivity.Cooking);break;
        }
    }
    void TickRoutine() {
        if(routine==Routine.None) return;
        if(TickPolishRoutine())return;
        // Equipment may disappear when a reference is removed or a set changes.
        if((routine==Routine.ToShelf || routine==Routine.Choosing || routine==Routine.ToChair || routine==Routine.Reading || routine==Routine.ToReturn || routine==Routine.Returning) && !CanRead) { LeaveActivity(); return; }
        if(routine==Routine.Resting && !CanSit) { LeaveActivity(); return; }
        if(routine==Routine.Cooking) {routineTimer+=Time.deltaTime;
            if(cozy90Enabled) { if(!CookingAllowed90 || (string.IsNullOrEmpty(activeRecipe90)&&routineTimer>14.4f))LeaveActivity(); }
            else if(!CanCook || routineTimer>16f)LeaveActivity(); return; }
        if(!InSalon)return;
        routineTimer+=Time.deltaTime;
        switch(routine) {
            case Routine.Choosing:
                if(routineTimer>.8f) carryingBook=true;
                if(routineTimer>1.7f) GoTo(cozy90Enabled?SeatX90:furniture[0].transform.position.x,Routine.ToChair);
                break;
            case Routine.Reading:
                if(pageTime>=0) { pageTime+=Time.deltaTime; if(pageTime>=.85f) pageTime=-1; }
                if(sipTimer>0) {sipTimer=Mathf.Max(0,sipTimer-Time.deltaTime);activity=sipTimer>0?2:1;}
                if(!cozy90Enabled && activities[2] && sipTimer<=0 && pageTime<0 && routineTimer>=nextSip) {
                    sipTimer=1.8f;activity=2;nextSip=routineTimer+8.2f;
                }
                if(activity==1 && pageTime<0 && routineTimer>=nextPage) {
                    pageTime=0; nextPage=routineTimer+Random.Range(3.6f,5.4f);
                    if(cozy90Enabled && atmosphere90)atmosphere90.Pulse("page"); else if(pageAudio) pageAudio.Play();
                }
                if(!readRequested && routineTimer>32f && pageTime<0 && sipTimer<=0) {
                    carryingBook=true;readingCard=false; GoTo(furniture[3].transform.position.x+.45f,Routine.ToReturn);
                }
                break;
            case Routine.Returning:
                if(routineTimer>.7f) carryingBook=false;
                if(routineTimer>1.5f) { if(teaAfterBookPolish && CanSit)GoTo(SeatX90,Routine.ToChairTea);else LeaveActivity(); }
                break;
            case Routine.Resting:
                if(routineTimer>RandomRestDuration) LeaveActivity();
                break;
        }
    }
    float RandomRestDuration=8f;
    void AutoLife(float limit) {
        if(walkTo || routine!=Routine.None || activity>=0 || standTime>=0 || jumpTime>=0) { idleTimer=0; return; }
        idleTimer+=Time.deltaTime;
        if(idleTimer<5.5f) return;
        idleTimer=0;
        if(CanRead && Random.value<.65f) {BeginRead(false);return;}
        if(!cozy90Enabled && CanCook && Random.value<.6f){BeginCook(false);return;}
        if(CanSit && Random.value<.55f) {Approach(furniture[0].transform.position.x,true);return;}
        float x=Random.Range(-limit,limit);
        if(Mathf.Abs(x-playerX)<1f) x=playerX>0?-limit*.7f:limit*.7f;
        Approach(x,false);
    }
    void ResetQuizDay() {
        if (UseLexifyRewardMasks())
            return;
        if(devActive){if(devQuizDay!=Today){devQuizDay=Today;quizMask=0;}return;}
        string today=System.DateTime.Now.ToString("yyyy-MM-dd",System.Globalization.CultureInfo.InvariantCulture);
        if(PaytakAccountPrefs.GetString(QuizDayKey,"")!=today) {
            PaytakAccountPrefs.SetString(QuizDayKey,today);PaytakAccountPrefs.SetInt(QuizMaskKey,0);PaytakAccountPrefs.Save();
        }
        quizMask=PaytakAccountPrefs.GetInt(QuizMaskKey,0);
    }
    void OpenQuiz() {
        ResetQuizDay();quizIndex=0;while(quizIndex<3 && (quizMask&(1<<quizIndex))!=0) quizIndex++;
        quizChoice=-1;quizMessage="";panel="Hazine";
        CaptureLexifyQuizDeck();
    }
    void QuizAnswer(int i) {
        ResetQuizDay();
        if(quizIndex<0 || quizIndex>=3 || i<0 || i>=3) return;
        if((quizMask&(1<<quizIndex))!=0){quizMessage="Bu kelime bugün ödüllendirildi.";return;}
        if (HandleLexifyReward("quiz", quizIndex, i))
            return;

        quizChoice=i;
        if(i!=QuizCorrect[quizIndex]) {quizMessage="Tekrar dene.";return;}
        quizMask|=1<<quizIndex;AddGold(25);
        if(!devActive){PaytakAccountPrefs.SetInt(QuizMaskKey,quizMask);SaveEconomy();}
        quizMessage="Doğru! +25 Altın";
    }
    void NextQuiz() {
        if(quizIndex<0 || quizIndex>=3) return;
        if(UsesLexifyRewards()) {
            if((quizMask&(1<<quizIndex))==0) return;
        } else if(quizChoice!=QuizCorrect[quizIndex]) return;
        do {quizIndex++;} while(quizIndex<3 && (quizMask&(1<<quizIndex))!=0);
        quizChoice=-1;quizMessage="";
    }
    void Approach(float x, bool chair) {
        LeaveActivity(); standTime=-1; jumpTime=-1;
        StartWalk(cozy90Enabled&&chair&&CanSit?SeatX90:x); chairTarget=chair;
    }
    void SitDown() {
        walkTo=false; chairTarget=false; activity=0;
        jumpTime=-1; standTime=-1; runTime=0;
        routine=Routine.Resting;routineTimer=0;RandomRestDuration=Random.Range(7f,13f);
    }
    Sprite[] run, stand;
    float playerX = -3f, runTime, jumpTime = -1f, standTime = -1f;
    float runScale, idleScale, standScale;
    bool facingLeft, jumpHeld, tapRabbit;
    int gold, collected;
    readonly SpriteRenderer[] coins = new SpriteRenderer[3];
    string panel = "";
    static readonly string[] RoomFiles = {"Forest_Background.png", "Home_Background.png", "Kitchen_Background.png", "Bedroom_Background.png", "Cinema_Background.png"};
    Texture2D cream, dark, coinTex;
    GUIStyle buttonStyle, textStyle, headingStyle;
    GUIStyle shopShell, shopTile, shopHeader, shopTitle, shopTab, shopTabActive, shopBuy, shopOwned, shopLocked, shopName, shopHint;
    Texture2D shopShadow, shopArtBacking;
    static readonly string[] FurnitureFiles={"Armchair","Rug","Plant","Bookshelf","Bed","Fireplace","ArmchairOrange","BookshelfDecor","FireplaceStone","Curtains","FloorLamp","SideTable","Portrait","BookForest","BookCozy","KitchenStove","KitchenPot","KitchenCup"};
#if UNITY_EDITOR
    public static string[] FurnitureFileNames => (string[])FurnitureFiles.Clone();
    void RepairEditorRoomReferences() {
        if(cozy90Enabled)return;
        const string folder = "Assets/World2D/Art/Environments/Home/";
        if(!homeTexture) homeTexture=PaytakWorld2DSetup.FindRoomTexture(RoomFiles[1],false);
        if(!kitchenTexture) kitchenTexture=PaytakWorld2DSetup.FindRoomTexture(RoomFiles[2],false);
        if(!bedroomTexture) bedroomTexture=PaytakWorld2DSetup.FindRoomTexture(RoomFiles[3],false);
        if(!cinemaTexture) cinemaTexture=PaytakWorld2DSetup.FindRoomTexture(RoomFiles[4],false);
        Texture2D[] art={homeTexture,kitchenTexture,bedroomTexture,cinemaTexture};
        for(int i=0;i<art.Length;i++) if(!art[i]) Debug.LogWarning("Paytak missing room: "+folder+RoomFiles[i+1]);
    }
    void RepairEditorFurnitureReferences() {
        if(cozy90Enabled)return;
        var old=furnitureTextures;
        var repaired=new Texture2D[FurnitureFiles.Length];
        for(int i=0;i<repaired.Length;i++) {
            string path="Assets/World2D/Art/Furniture/"+FurnitureFiles[i]+".png";
            repaired[i]=AssetDatabase.LoadAssetAtPath<Texture2D>(path);
            if(!repaired[i] && old!=null && i<old.Length) repaired[i]=old[i];
            if(!repaired[i]) Debug.LogWarning("Paytak missing furniture: "+path);
        }
        furnitureTextures=repaired;
    }
#endif

    // Fix5: the room artwork is an empty architectural plate. Never use a
    // furnished concept with a painted actor as the room's walkable layer.
    void LoadFinalRoomOverrides() {
        if(!cozy90Enabled) return;
        var kitchenOverride=PaytakUXArt.TextureFor("KitchenRoom_M3");
        if(kitchenOverride) {
            kitchenTexture=kitchenOverride;
            kitchenWindows90=new[] {new Rect(.36f,.69f,.135f,.19f),new Rect(.51f,.69f,.12f,.19f),
                new Rect(.36f,.55f,.135f,.12f),new Rect(.51f,.55f,.12f,.12f)};
        }
        // The preceding ZIP did not change the scene's serialized 90s art.
        // Preserve that working art. If a concept was manually assigned,
        // the replacement PNG at the same Resources path is an empty fallback.
        if(!bedroomTexture || bedroomTexture.name=="BedroomRoom_Moon") {
            var clean=PaytakUXArt.TextureFor("BedroomRoom_Moon");
            if(clean) {bedroomTexture=clean;bedroomWindows90=new Rect[0];}
        }
        if(!cinemaTexture || cinemaTexture.name=="CinemaRoom_S2B") {
            var clean=PaytakUXArt.TextureFor("CinemaRoom_S2B");
            if(clean) {cinemaTexture=clean;cinemaWindows90=new Rect[0];}
        }
        LoadFinalRoomsMotion();
    }

    void Start()
    {
#if UNITY_EDITOR
        // Installing the package also configures references before the first Play.
        Paytak90Setup.EnsureConfigured(this);
        PaytakPolishSetup.EnsureConfigured(this);
#endif
        if (!forestTexture || !runTexture || !idleTexture || !standTexture)
        {
            Debug.LogError("Paytak: art missing. Run Paytak World > Build 2D Forest.");
            enabled = false; return;
        }
#if UNITY_EDITOR
        // Older saved scenes may still have the original six serialized slots.
        RepairEditorRoomReferences();
        RepairEditorFurnitureReferences();
#endif
        LoadFinalRoomOverrides();
        LoadNormalProgress();
        var existing = Camera.main;
        if (existing != null) cam = existing;
        else {
            var go = new GameObject("World2D Camera"); go.transform.SetParent(transform, false);
            go.tag = "MainCamera"; cam = go.AddComponent<Camera>(); go.AddComponent<AudioListener>();
        }
        cam.orthographic = true; cam.orthographicSize = 5f;
        cam.transform.SetPositionAndRotation(new Vector3(0,0,-10), Quaternion.identity);
        cam.clearFlags = CameraClearFlags.SolidColor; cam.backgroundColor = new Color(.25f,.42f,.22f);
        bg = MakeRenderer("Forest Background", -10);
        forestSprite = Full(forestTexture, new Vector2(.5f,.5f));
        bg.sprite = forestSprite;
        if(homeTexture)homeSprite=Full(homeTexture,new Vector2(.5f,.5f));
        else if(kitchenTexture)homeSprite=Full(kitchenTexture,new Vector2(.5f,.5f));
        else if(bedroomTexture)homeSprite=Full(bedroomTexture,new Vector2(.5f,.5f));
        else if(cinemaTexture)homeSprite=Full(cinemaTexture,new Vector2(.5f,.5f));
        else {homeSprite=MakeWarmFallback();Debug.LogWarning("Paytak: no interior PNG; warm temporary interior in use.");}
        forestX = PaytakAccountPrefs.GetFloat(ForestXKey, -3f);
        homeX = PaytakAccountPrefs.GetFloat(HomeXKey, 0f);
        rooms[0]=forestSprite; rooms[1]=homeSprite;
        rooms[2]=kitchenTexture?Full(kitchenTexture,new Vector2(.5f,.5f)):homeSprite;
        rooms[3]=bedroomTexture?Full(bedroomTexture,new Vector2(.5f,.5f)):homeSprite;
        rooms[4]=cinemaTexture?Full(cinemaTexture,new Vector2(.5f,.5f)):homeSprite;
        roomId=Mathf.Clamp(PaytakAccountPrefs.GetInt(RoomKey,0),0,4);
        if(!rooms[roomId]) roomId=0;
        atHome=roomId!=0; bg.sprite=rooms[roomId];
        float startLimit = Mathf.Max(.1f, cam.orthographicSize * cam.aspect - 1.7f);
        playerX=Mathf.Clamp(RoomPosition(roomId),-startLimit,startLimit);
        run = Slice(runTexture, 3, 2, new Vector2(.5f,.13f));
        stand = Slice(standTexture, 4, 1, new Vector2(.5f, 44f/768f));
        idle = Full(idleTexture, new Vector2(.5f,.02f));
        for(int i=0;i<activities.Length;i++)
            if(activityTextures!=null && i<activityTextures.Length && activityTextures[i])
                activities[i]=Full(activityTextures[i],new Vector2(.5f,0));
        rabbit = MakeRenderer("Paytak", 10); actor = rabbit.transform;
        runScale = rabbitScale;
        // Match the seated poses to the existing running character's approximate visible height.
        float target = run[0].rect.height / 100f * runScale * .76f;
        idleScale = target / (idle.rect.height / 100f);
        standScale = target / (stand[0].rect.height / 100f * .725f);
        rabbit.sprite = idle;
        actor.localScale = Vector3.one * idleScale;
        actor.position = new Vector3(playerX, FloorY, -1);
        actorY=FloorY;
        CreateSalonSprites();
        ResizeForest(); CreateCoins(); CreateFurniture(); CreateLifeArt(); ResetQuizDay();ResetReadingDay();
        cozy=GetComponent<PaytakCozyEffects>();if(!cozy)cozy=gameObject.AddComponent<PaytakCozyEffects>();
        cozy.Initialize(RoomNames,i=>SwitchRoom(i),()=>{panel="";cozy.ShowRooms(false,roomId,RoomNames);},steamMaterial);
        if(!activityVideo) activityVideo=GetComponent<CozyActivityVideoPlayer>();
        if(!activityVideo) activityVideo=gameObject.AddComponent<CozyActivityVideoPlayer>();
        EnsurePolishReferences();
        LoadUXArt();
        Init90();
        InitializePolish();
        worldReady = true;
        RebuildShop();
        if(developerMode) SetDeveloperMode(true);
        nextLocationSave = Time.unscaledTime + 5f;
    }
    Sprite MakeWarmFallback() {
        // Only used when ALL four interior PNGs are absent, not a substitute for real artwork.
        var t=new Texture2D(256,144,TextureFormat.RGBA32,false);
        for(int y=0;y<t.height;y++)for(int x=0;x<t.width;x++){
            float v=y/(float)(t.height-1);
            Color c=v<.37f?Color.Lerp(new Color(.38f,.19f,.09f),new Color(.65f,.35f,.15f),v/.37f):Color.Lerp(new Color(.77f,.48f,.26f),new Color(.97f,.81f,.56f),(v-.37f)/.63f);
            if(v<.37f && y%10==0)c*=.8f;
            c.a=1;t.SetPixel(x,y,c);
        }
        t.Apply();return Full(t,new Vector2(.5f,.5f));
    }
    SpriteRenderer MakeRenderer(string name, int order)
    {
        var go = new GameObject(name); go.transform.SetParent(transform, false);
        var sr = go.AddComponent<SpriteRenderer>(); sr.sortingOrder = order;
        return sr;
    }
    static Sprite Full(Texture2D t, Vector2 pivot)
    { return Sprite.Create(t, new Rect(0,0,t.width,t.height), pivot, 100f, 0, SpriteMeshType.FullRect); }
    static Sprite[] Slice(Texture2D t, int cols, int rows, Vector2 pivot)
    {
        var result = new Sprite[cols*rows];
        float w = (float)t.width/cols, h = (float)t.height/rows;
        for(int y=0;y<rows;y++) for(int x=0;x<cols;x++)
            result[y*cols+x] = Sprite.Create(t,new Rect(x*w,t.height-(y+1)*h,w,h),pivot,100f,0,SpriteMeshType.FullRect);
        return result;
    }
    void ResizeForest()
    {
        if(!cam || !bg || !bg.sprite) return;
        var size = bg.sprite.bounds.size;
        if(size.x <= .001f || size.y <= .001f) return;
        // Preserve the artwork's proportions and fill the screen, including wide phones.
        float s = Mathf.Max(10f/size.y, 10f*cam.aspect/size.x);
        bg.transform.localScale = new Vector3(s,s,1);
    }
    void CreateFurniture()
    {
        for(int i=0;i<decorSprites.Length;i++) if(furnitureTextures!=null && i<furnitureTextures.Length && furnitureTextures[i])
            decorSprites[i]=Full(furnitureTextures[i],new Vector2(.5f,0));
        for(int i=0;i<furniture.Length;i++) {
            if((i>=6 && i<=8)||IsBook(i)) continue; // Alternatives share a slot; books are inventory.
            var sr=MakeRenderer(ItemNames[i], i==15?5:i==16||i==17?12:i==1?-4:i==9||i==12?-5:i==2||i==11?1:-2);
            sr.sprite=decorSprites[i]; furniture[i]=sr;
        }
        RefreshFurniture();
    }
    bool Owns(int i) => i>=0 && i<FurnitureFiles.Length && (devActive || (owned & (1<<i))!=0 || AdditionalOwns90(i));
    void RefreshFurniture()
    {
        if(!cam || !bg || !bg.sprite) return;
        float half=cam.orthographicSize*cam.aspect;
        for(int i=0;i<furniture.Length;i++) {
            var sr=furniture[i]; if(!sr) continue;
            int selected=(i==0||i==3||i==5)?ActiveItem(i):i;
            int variant=RenderedVariant(i);
            var art=variant>=0 && variant<salonSprites.Length?salonSprites[variant]:selected>=0 && selected<decorSprites.Length?decorSprites[selected]:null;
            if(art) sr.sprite=art;
            bool visible=(IsKitchenItem(i)?roomId==2:i==4?roomId==3:InSalon) && HasSlot(i) && art;
            if(i==16 || (i==17 && !cozy90Enabled)) visible=visible && furniture[15] && furniture[15].gameObject.activeSelf;
            sr.gameObject.SetActive(visible);
            if(!visible) continue;
            var size=sr.sprite.bounds.size;
            float scale=Mathf.Min(ItemHeight[i]/Mathf.Max(.001f,size.y), half*2*ItemWidth[i]/Mathf.Max(.001f,size.x));
            sr.transform.localScale=new Vector3(scale,scale,1);
            sr.transform.position=new Vector3(half*ItemX[i],ItemY[i],0);
            if((i==16 || i==17) && furniture[15] && furniture[15].sprite) {
                Bounds stove=furniture[15].bounds;
                float x=stove.center.x+(i==16?.04f:.33f)*stove.size.x;
                sr.transform.position=new Vector3(x,stove.max.y-.18f*stove.size.y,-.04f);
            }
            AlignLegacy90(i,sr,half);
            if(i==9) sr.transform.localScale=new Vector3(scale*(1f+Mathf.Sin(Time.time*1.4f)*.012f),scale,1);
        }
        RefreshObjects90();
    }
    float RoomPosition(int id) { return devActive?devRoomPositions[id]:id==0?forestX:id==1?homeX:PaytakAccountPrefs.GetFloat(RoomXKey(id),0f); }
    void SwitchRoom(int destination,System.Action after=null)
    {
        if(destination<0 || destination>=rooms.Length || !worldReady || (cozy && cozy.IsFading))return;
        if(activityVideo)activityVideo.CloseImmediately();videoQueued=false;
        panel="";if(cozy)cozy.ShowRooms(false,roomId,RoomNames);
        if(destination==roomId){after?.Invoke();return;}
        SaveLocation(false);LeaveActivity();manualVelocity=0;velocityDamp=0;jumpTime=standTime=-1;runTime=0;
        if(cozy)cozy.BeginFade(()=>ApplyRoom(destination),after,roomFadeSeconds);
        else {ApplyRoom(destination);after?.Invoke();}
    }
    void ApplyRoom(int destination)
    {
        if(destination<0 || destination>=rooms.Length || !cam || !bg || !actor || !rabbit || !idle) return;
        roomId=destination;atHome=roomId!=0;
        playerX=RoomPosition(roomId);bg.sprite=rooms[roomId]?rooms[roomId]:homeSprite;
        jumpTime=-1;standTime=-1;runTime=0;jumpHeld=false;panel="";
        for(int i=0;i<coins.Length;i++)if(coins[i])coins[i].gameObject.SetActive(!atHome&&(collected&(1<<i))==0);
        ResizeForest();RefreshFurniture();
        float limit=Mathf.Max(.1f,cam.orthographicSize*cam.aspect-1.7f);
        playerX=Mathf.Clamp(playerX,-limit,limit);actorY=FloorY;yDamp=0;
        rabbit.sprite=idle;rabbit.flipX=false;rabbit.sortingOrder=10;
        actor.localScale=Vector3.one*idleScale;actor.position=new Vector3(playerX,actorY,-1);
        ConfigureAtmosphere90();UpdateKitchenEffects();SaveLocation(true);
    }
    void UpdateKitchenEffects() {
        if(KitchenEffects90())return;
        if(!cozy)return;
        bool pot=roomId==2 && furniture[16] && furniture[16].gameObject.activeSelf;
        bool cup=roomId==2 && furniture[17] && furniture[17].gameObject.activeSelf;
        Vector3 p=Vector3.zero,c=Vector3.zero;
        if(pot){var b=furniture[16].bounds;p=new Vector3(b.center.x+.12f*b.size.x,b.min.y+b.size.y*.66f,-.20f);}
        if(cup){var b=furniture[17].bounds;c=new Vector3(b.center.x-.08f*b.size.x,b.min.y+b.size.y*.82f,-.20f);}
        cozy.Kitchen(pot,p,cup,c,routine==Routine.Cooking,routineTimer);
    }
    void Purchase(int i)
    {
        if(i<0 || i>=FurnitureFiles.Length)return;
        if(!decorSprites[i]) { shopMessage="Eşya görseli eksik."; return; }
        if(Owns(i)) { if(!IsBook(i)) LeaveActivity(); Equip(i); shopMessage=ItemNames[i]+(devActive?" — DEV denemesi.":" yerleştirildi!"); return; }
        if(!decorSprites[i]) { shopMessage="Eşya görseli eksik."; return; }
        if((i==16||i==17)&&(!Owns(15)||!decorSprites[15])) {shopMessage="Önce ocağı satın al.";return;}
        if(gold<Prices[i]) { shopMessage="Bu eşya için "+(Prices[i]-gold)+" altın daha gerekiyor."; return; }
        gold-=Prices[i]; owned|=1<<i;
        SaveEconomy();
        shopMessage=ItemNames[i]+(IsBook(i)?" kitaplığına eklendi!":" evine yerleştirildi!");
        Equip(i);
    }
    void CreateCoins()
    {
        coinTex = new Texture2D(64,64,TextureFormat.RGBA32,false);
        for(int y=0;y<64;y++) for(int x=0;x<64;x++) {
            float d = Vector2.Distance(new Vector2(x,y),new Vector2(31.5f,31.5f));
            Color c = d>29 ? Color.clear : d>25 ? new Color(.58f,.31f,.07f) : d>20 ? new Color(.98f,.69f,.16f) : new Color(1f,.85f,.36f);
            if(d<18 && (Mathf.Abs(x-32)<3 || Mathf.Abs(y-32)<3)) c = new Color(.85f,.49f,.08f);
            coinTex.SetPixel(x,y,c);
        }
        coinTex.Apply(); coinTex.filterMode = FilterMode.Bilinear;
        var sprite = Full(coinTex,new Vector2(.5f,.5f));
        for(int i=0;i<coins.Length;i++) {
            coins[i] = MakeRenderer("Forest Gold " + (i+1), 5); coins[i].sprite=sprite;
            coins[i].transform.localScale=Vector3.one*.85f;
            coins[i].gameObject.SetActive(!atHome && (collected & (1<<i))==0);
        }
    }
    // A small articulated paper overlay gives a real moving page, without altering the original art.
    void CreateLifeArt() {
        carried=MakeRenderer("Carried book",12);carried.transform.SetParent(actor,false);
        var book=new Texture2D(64,80,TextureFormat.RGBA32,false);
        for(int y=0;y<80;y++) for(int x=0;x<64;x++) {
            Color c=Color.clear;
            if(x>=3 && x<=60 && y>=3 && y<=76) {
                c=new Color(.30f,.36f,.15f);
                if(x<9 || y<8 || y>71) c=new Color(.23f,.24f,.10f);
                if(x>=12 && x<=56 && y>=9 && y<=70 && (x==12||x==56||y==9||y==70)) c=new Color(.78f,.61f,.30f);
                if(x>21 && x<44 && Mathf.Abs(y-42)<2) c=new Color(.78f,.61f,.30f);
            }
            book.SetPixel(x,y,c);
        }
        book.Apply();carried.sprite=Full(book,new Vector2(.5f,.5f));carried.gameObject.SetActive(false);
        turningPage=MakeRenderer("Turning page",13);turningPage.transform.SetParent(actor,false);
        var paper=new Texture2D(96,96,TextureFormat.RGBA32,false);
        for(int y=0;y<96;y++) for(int x=0;x<96;x++) {
            float u=x/95f, v=y/95f;
            float lo=.10f+.21f*u, hi=.80f+.15f*u;
            Color c=Color.clear;
            if(v>=lo && v<=hi && u>.02f && u<.98f) {
                c=Color.Lerp(new Color(.81f,.68f,.45f),new Color(1f,.91f,.69f),u);
                if(u>.15f && u<.86f && v>lo+.09f && v<hi-.10f && y%9==0) c=new Color(.65f,.52f,.34f,.9f);
            }
            paper.SetPixel(x,y,c);
        }
        paper.Apply();turningPage.sprite=Full(paper,new Vector2(0,.15f));turningPage.gameObject.SetActive(false);
        // Generated quiet paper-like sound; no external audio asset required.
        const int rate=22050; var samples=new float[(int)(rate*.67f)];
        var rng=new System.Random(79);float slow=0,fast=0;
        for(int i=0;i<samples.Length;i++) {
            float t=i/(float)samples.Length, n=(float)(rng.NextDouble()*2-1);
            slow=slow*.94f+n*.06f;fast=fast*.45f+n*.55f;
            float env=Mathf.Sin(Mathf.PI*t);env*=env;
            samples[i]=(fast-slow)*env*(.28f+.22f*Mathf.Sin(t*46f)*Mathf.Sin(t*46f));
        }
        var clip=AudioClip.Create("Page rustle (synthetic)",samples.Length,1,rate,false);clip.SetData(samples,0);
        pageAudio=gameObject.AddComponent<AudioSource>();pageAudio.clip=clip;pageAudio.playOnAwake=false;pageAudio.volume=.25f;pageAudio.spatialBlend=0;
    }
    void UpdateLifeArt() {
        if(!carried || !turningPage || !rabbit || !rabbit.sprite) return;
        carried.gameObject.SetActive(carryingBook && atHome);
        if(carryingBook && carried.sprite) {
            var b=rabbit.sprite.bounds;
            float side=facingLeft?-1:1;
            carried.transform.localPosition=new Vector3(side*b.size.x*.20f,b.min.y+b.size.y*(cozy90Enabled?.28f:.40f),-.03f);
            carried.transform.localScale=Vector3.one*(b.size.y*.28f/Mathf.Max(.001f,carried.sprite.bounds.size.y));
            carried.transform.localRotation=Quaternion.Euler(0,0,side*12f);
        }
        bool turning=routine==Routine.Reading && pageTime>=0 && activity==1;
        turningPage.gameObject.SetActive(turning);
        if(turning) {
            var b=rabbit.sprite.bounds;float p=Mathf.Clamp01(pageTime/.85f);
            float x=Mathf.Cos(p*Mathf.PI);
            if(Mathf.Abs(x)<.015f) x=.015f;
            turningPage.transform.localPosition=new Vector3(0,b.min.y+b.size.y*.43f,-.04f);
            turningPage.transform.localScale=new Vector3(b.size.x*.36f/.96f*x,b.size.y*.15f/.96f,1);
            turningPage.transform.localRotation=Quaternion.Euler(0,0,10f*Mathf.Sin(p*Mathf.PI));
        }
    }
    void Update()
    {
        if(!worldReady || !rabbit || !actor || !cam || !bg || !bg.sprite || !idle) return;
        PollDeveloperMode();
        TickLexifyWallet();
        TickLexifyRewards();
        CheckDayRollover();
        TickPolishClock();
        PaytakCozyTheme.PointerIsHeld=false;
        if(atmosphere90)atmosphere90.duckForVideo=VideoBusy;
        if(cozyAnimation90)cozyAnimation90.Paused=VideoBusy;
        if(VideoBusy)return;
        ResizeForest();if(atHome)RefreshFurniture();
        if(cozy && cozy.IsFading){UpdateLifeArt();UpdateKitchenEffects();return;}
        float h=0;bool jump=false;tapRabbit=false;
        if(!KitchenCutawayActiveFix5) ReadControls(ref h,ref jump);
        else { h=0; jump=false; tapRabbit=false; }
        if (CinemaSplitActiveUX) { h=0; jump=false; tapRabbit=false; }
        if((cozy && cozy.IsFading)||VideoBusy)return; // A pointer may have begun a transition.
        float limit=Mathf.Max(.1f,cam.orthographicSize*cam.aspect-1.7f);
        bool moving=false;float dt=Time.deltaTime;
        if(panel!="") {h=0;jump=false;tapRabbit=false;manualVelocity=0;velocityDamp=0;}
        else {
            bool manual=Mathf.Abs(h)>.01f;
            if(manual || (jump&&!jumpHeld))LeaveActivity();
            else {TickRoutine();if(!tapRabbit)AutoLife(limit);}
            if(manual || (!walkTo && routine==Routine.None && activity<0 && Mathf.Abs(manualVelocity)>.025f)) {
                manualVelocity=Mathf.SmoothDamp(manualVelocity,manual?h*CozySpeed:0,ref velocityDamp,.16f,Mathf.Infinity,dt);
                playerX+=manualVelocity*dt;moving=Mathf.Abs(manualVelocity)>.035f;
                if(moving){facingLeft=manualVelocity<0;standTime=-1;}
            } else if(walkTo) {
                if(chairTarget&&!CanSit)LeaveActivity();
                if(walkTo){
                    float goal=Mathf.Clamp(targetX,-limit,limit);
                    walkElapsed+=dt;float p=Mathf.Clamp01(walkElapsed/walkDuration);
                    playerX=Mathf.Lerp(walkStartX,goal,Mathf.SmoothStep(0,1,p));
                    moving=p<1 && Mathf.Abs(goal-walkStartX)>.025f;
                    if(moving){facingLeft=goal<walkStartX;standTime=-1;}
                    if(p>=1){playerX=goal;walkTo=false;moving=false;
                        if(chairTarget&&CanSit)SitDown();else RoutineArrival();chairTarget=false;}
                }
            }else{manualVelocity=0;velocityDamp=0;}
        }
        playerX=Mathf.Clamp(playerX,-limit,limit);
        if(jump&&!jumpHeld&&jumpTime<0){jumpTime=0;standTime=-1;}
        jumpHeld=jump;
        if(tapRabbit&&!moving&&jumpTime<0&&activity<0&&routine!=Routine.Cooking){LeaveActivity();standTime=0;}
        float lift=0;
        if(jumpTime>=0){jumpTime+=dt;float p=Mathf.Clamp01(jumpTime/Mathf.Max(.05f,jumpDuration*1.16f));
            lift=Mathf.Sin(Mathf.SmoothStep(0,1,p)*Mathf.PI)*jumpHeight*cozyJumpMultiplier;
            if(p>=1)jumpTime=-1;}
        float scale;
        if(cozyAnimation90)cozyAnimation90.CapturePose();
        bool cooking=routine==Routine.Cooking && (cozy90Enabled?CookingAllowed90:CanCook);
        bool seated=activity>=0&&CanSit;
        rabbit.sortingOrder=cooking?(cozy90Enabled?14:4):10;
        float polishFeet;
        bool polishPose=TryPolishPose(out scale,out polishFeet);
        if(polishPose) { }
        else if(cooking){
            rabbit.sprite=KitchenCutawayActiveFix5?idle:SafeFrame90(stand,stand!=null?stand.Length-1:0);rabbit.flipX=false;scale=rabbit.sprite==idle?idleScale:standScale;
        } else if(seated){
            playerX=cozy90Enabled?SeatX90:furniture[0].transform.position.x;
            rabbit.sprite=activity<activities.Length && activities[activity]?activities[activity]:activities[0]?activities[0]:idle;rabbit.flipX=false;
            // A common seated height keeps read/tea changes at the same scale.
            scale=furniture[0].bounds.size.y*.61f*(cozy90Enabled?characterSizeMultiplier90:1f)/Mathf.Max(.001f,rabbit.sprite.bounds.size.y);
        } else if(standTime>=0){
            standTime+=dt;
            int index=standTime<.56f?Mathf.Min(3,(int)(standTime/.14f)):standTime<1.75f?3:Mathf.Max(0,3-(int)((standTime-1.75f)/.14f));
            rabbit.sprite=SafeFrame90(stand,index);rabbit.flipX=false;scale=rabbit.sprite==idle?idleScale:standScale;if(standTime>=2.31f)standTime=-1;
        }else if(moving||jumpTime>=0){
            runTime+=dt;int frame=jumpTime>=0?2:Mathf.FloorToInt(runTime*Mathf.Clamp(animationFPS,1,9))%Mathf.Max(1,run!=null?run.Length:0);
            rabbit.sprite=SafeFrame90(run,frame);rabbit.flipX=runArtFacesRight?facingLeft:!facingLeft;scale=rabbit.sprite==idle?idleScale:runScale;
        }else{runTime=0;rabbit.sprite=idle;rabbit.flipX=false;scale=idleScale;}
        float breath=!moving&&jumpTime<0?1f+.0125f*(1f+Mathf.Sin(Time.time*1.55f)):1f;
        float tilt=cozy90Enabled?(routine==Routine.Watching?Mathf.SmoothStep(0,-4f,Mathf.Clamp01(routineTimer/.9f)):0):cooking?Mathf.Sin(routineTimer*2.1f)*2f:seated&&activity==2?Mathf.Sin((1f-sipTimer/1.8f)*Mathf.PI)*2f:0;
        actor.localRotation=Quaternion.Euler(0,0,tilt);
        actor.localScale=new Vector3(scale,scale*breath,scale);
        float targetY=polishPose?polishFeet:seated?ChairSeatY:cozy90Enabled&&cooking?CookingFeetY90:FloorY+lift;
        // Smooth climbing into and out of the chair. Jump height follows the eased trajectory directly.
        if(jumpTime>=0 || routine==Routine.Descending){actorY=targetY;yDamp=0;}else actorY=Mathf.SmoothDamp(actorY,targetY,ref yDamp,.16f,Mathf.Infinity,dt);
        if(Mathf.Abs(actorY-targetY)<.002f){actorY=targetY;yDamp=0;}
        actor.position=new Vector3(playerX,actorY,-1);
        if(panel=="Gardırop" && roomId==3) PreviewWardrobeActorUX();
        UpdateLifeArt();UpdateKitchenEffects();TickVisual90(moving); UpdateWardrobeOutfit90(moving); UpdatePolishProps();
        PlayQueuedVideo();
        if(VideoBusy)return;
        if(Time.unscaledTime>=nextLocationSave){nextLocationSave=Time.unscaledTime+5f;SaveLocation(true);}
        float half=cam.orthographicSize*cam.aspect;
        for(int i=0;i<coins.Length;i++){
            if(!coins[i] || !coins[i].gameObject.activeSelf)continue;
            float x=half*(i==0?-.1f:i==1?.34f:.68f);
            coins[i].transform.position=new Vector3(x,Ground+.48f+Mathf.Sin(Time.time*3+i)*.08f,-.5f);
            if(panel==""&&Mathf.Abs(playerX-x)<.55f&&lift<.9f){
                if (HandleLexifyReward("forest", i))
                    continue;

                collected |= 1 << i;
                AddGold(10);
                coins[i].gameObject.SetActive(false);
                SaveEconomy();}
        }
    }
    void LateUpdate(){if(worldReady && cozy)cozy.ShowRooms(panel=="Odalar"&&!VideoBusy,roomId,RoomNames);}
    float Unit => Mathf.Min(Screen.width/960f,Screen.height/540f);
    Rect R(float x,float y,float w,float h) => new Rect(x*Unit,y*Unit,w*Unit,h*Unit);
    float W => Screen.width/Unit;
    float H => Screen.height/Unit;
    Rect Left => R(24,H-100,76,76);
    Rect Right => R(112,H-100,76,76);
    Rect Jump => R(W-194,H-100,76,76);
    Rect Menu(int i) => R(W-154,76+i*65,134,56);
    Rect TreasureRect => R(W/2-90,H-88,180,54);
    Rect CookRect => R(W/2-90,H-88,180,54);
    Rect ReadCardRect => R(W/2-178,66,356,126);
    Rect ReadClaim => R(W/2-161,149,224,32);
    Rect ReadClose => R(W/2+74,149,87,32);
    Rect QuizOption(int i) => R(W/2-180,H/2-53+i*47,360,40);
    Rect QuizClose => R(W/2-180,H/2+125,170,42);
    Rect QuizNext => R(W/2+10,H/2+125,170,42);
    Rect LibraryShop => R(W/2-185,H/2+55,170,48);
    Rect LibraryClose => R(W/2+15,H/2+55,170,48);
    Rect GoldRect => R(W-204,14,184,48);
    float ShopX => W/2-420;
    float ShopY => H/2-249;
    Rect ShopCard(int i) => R(ShopX+20+(i%3)*268,ShopY+144+(i/3)*150,264,144);
    Rect BuyRect(int i) => R(ShopX+32+(i%3)*268,ShopY+251+(i/3)*150,240,30);
    Rect ShopTab(int i) => R(ShopX+20+i*200,ShopY+68,192,34);
    Rect ShopPrev => R(ShopX+454,ShopY+452,48,34);
    Rect ShopNext => R(ShopX+582,ShopY+452,48,34);
    Rect BookPick(int n) => R(W/2-185,H/2-50+n*45,370,39);
    Rect ShopClose => R(ShopX+730,ShopY+14,90,38);
    Rect ShopHome => R(ShopX+650,ShopY+452,170,34);
    Rect PanelClose => R(W/2-90,H/2+55,180,48);
    void ReadControls(ref float h,ref bool jump)
    {
#if ENABLE_INPUT_SYSTEM
        var k=Keyboard.current;
        if(k!=null) {
            if(k.aKey.isPressed || k.leftArrowKey.isPressed) h--;
            if(k.dKey.isPressed || k.rightArrowKey.isPressed) h++;
            jump=k.spaceKey.isPressed;
            if(k.eKey.wasPressedThisFrame) tapRabbit=true;
        }
        var t=Touchscreen.current;
        if(t!=null) foreach(var p in t.touches) if(p.press.isPressed || p.press.wasPressedThisFrame)
            Pointer(p.position.ReadValue(),p.press.wasPressedThisFrame,ref h,ref jump);
        var m=Mouse.current;
        if((t==null || (!t.primaryTouch.press.isPressed && !t.primaryTouch.press.wasPressedThisFrame && !t.primaryTouch.press.wasReleasedThisFrame)) && m!=null && (m.leftButton.isPressed || m.leftButton.wasPressedThisFrame))
            Pointer(m.position.ReadValue(),m.leftButton.wasPressedThisFrame,ref h,ref jump);
#else
        h=Input.GetAxisRaw("Horizontal"); jump=Input.GetKey(KeyCode.Space);
        if(Input.GetKeyDown(KeyCode.E)) tapRabbit=true;
        for(int i=0;i<Input.touchCount;i++) { var t=Input.GetTouch(i); if(t.phase!=TouchPhase.Ended && t.phase!=TouchPhase.Canceled) Pointer(t.position,t.phase==TouchPhase.Began,ref h,ref jump); }
        if(Input.touchCount==0 && Input.GetMouseButton(0)) Pointer(Input.mousePosition,Input.GetMouseButtonDown(0),ref h,ref jump);
#endif
        h=Mathf.Clamp(h,-1,1);
    }
    void Pointer(Vector2 p,bool began,ref float h,ref bool jump)
    {
        if(!worldReady || !cam || !rabbit || (cozy && cozy.IsFading)||VideoBusy)return;
        PaytakCozyTheme.SetPointer(p,true);
        Vector2 q=new Vector2(p.x,Screen.height-p.y);
        if(KitchenCutawayActiveFix5)return;
        if(panel=="Odalar")return; // Real uGUI Buttons handle input via EventSystem.
        if(CinemaSplitActiveUX) { if(began && CinemaExitUX.Contains(q)) LeaveActivity(); return; }
        if(DevPointer(q,began))return;
        if(panel!="") {
            if(!began) return;
            if(panel=="Mağaza") {
                if(ShopClose.Contains(q)) {panel="";return;}
                if(ShopHome.Contains(q)) {
                    if(cozy90Enabled && InSalon && shopPage==0 && shopSubTab90==1) {
                        if(CanRead) BeginRead(); else shopMessage="Okumak için koltuk ve kitaplık yerleştir.";
                    } else SwitchRoom(shopPage+1);
                    return;
                }
                for(int tab=0;tab<Catalog.Length;tab++) if(ShopTab(tab).Contains(q)) {OpenShop(tab);return;}
                if(ShopInventory.Contains(q)){ownedOnly=!ownedOnly;shopOffset=0;RebuildShop();return;}
                if(cozy90Enabled) {if(ShopPointer90(q))return;}
                else if(shopPage==0)for(int f=0;f<6;f++)if(ShopFilter(f).Contains(q)){salonFilter=f;shopOffset=0;RebuildShop();return;}
                if(ShopPrev.Contains(q)) {shopOffset=Mathf.Max(0,shopOffset-6);return;}
                if(ShopNext.Contains(q)) {if(shopOffset+6<shopItems.Count) shopOffset+=6;return;}
                for(int i=0;i<ShopVisible;i++) if(BuyRect(i).Contains(q)) {PurchaseShopItem(shopItems[shopOffset+i]);return;}
            } else if(panel=="Hazine") {
                if(QuizClose.Contains(q)) {panel="";return;}
                if(QuizNext.Contains(q)) {NextQuiz();return;}
                for(int i=0;i<3;i++) if(QuizOption(i).Contains(q)) {QuizAnswer(i);return;}
            } else if(panel=="Kitaplık") {
                if(LibraryShop.Contains(q)) {if(cozy90Enabled)OpenShop90(0,1);else OpenShop(0);}
                else if(LibraryClose.Contains(q)) panel="";
                else if(HasSlot(0) && HasSlot(3)) for(int n=0;n<2;n++) if(BookPick(n).Contains(q)) {if(Owns(13+n)){Equip(13+n);BeginRead();}return;}
            } else if(panel=="Gardırop") {
                WardrobePointer90(q);
            } else if(panel=="Mutfak gerekli") {
                if(LibraryShop.Contains(q)){OpenShop(1);shopMessage="Önce ocak ve tencere al.";}
                else if(LibraryClose.Contains(q))panel="";
            } else if(PanelClose.Contains(q)) panel="";
            return;
        }
        if(readingCard && ReadCardRect.Contains(q)) {
            if(began && ReadClaim.Contains(q))RewardReading();
            else if(began && ReadClose.Contains(q)){readingCard=false; if(cozy90Enabled)FinishReadingPolish();else readRequested=false;}
            return;
        }
        if(!cozy90Enabled && roomId==2 && CookRect.Contains(q)){if(began)BeginCook();return;}

        if(!cozy90Enabled && roomId==4 && CookRect.Contains(q)){if(began)BeginCinema();return;}
        if(Left.Contains(q)) {h=-1;return;} if(Right.Contains(q)) {h=1;return;} if(Jump.Contains(q)) {jump=true;return;}
        if(GoldRect.Contains(q) || R(18,14,218,48).Contains(q)) return;
        if(!atHome && TreasureRect.Contains(q)) {if(began) OpenQuiz();return;}
        for(int i=0;i<2;i++) if(Menu(i).Contains(q)) {
            if(began) {
                if(i==0) panel="Odalar";
                else if(i==1) OpenShop(Mathf.Clamp(roomId-1,0,3));
            }
            return;
        }
        if(began) {
            Vector3 world=cam.ScreenToWorldPoint(new Vector3(p.x,p.y,Mathf.Abs(cam.transform.position.z)));
            if(TryOpenWardrobe90(world)) return;
            if(TryOpenLibraryUX(world)) return;
            if(TryOpenKitchenCounterFix5(world)) return;
            if(roomId==2 && furniture[16] && furniture[16].gameObject.activeSelf && Hit(furniture[16].bounds,world)){BeginCook();return;}
            if(roomId==2 && furniture[15] && furniture[15].gameObject.activeSelf && Hit(furniture[15].bounds,world)){BeginCook();return;}
            if(roomId==4 && cozy90Enabled) {
                var sofa = ObjectPolish("cinema.sofa");
                if(sofa && sofa.gameObject.activeSelf && Hit(sofa.bounds,world)) { BeginCinema(); return; }
                var screen = ObjectPolish("cinema.screen");
                if(screen && screen.gameObject.activeSelf && Hit(screen.bounds,world)) { BeginCinema(); return; }
            }
            Bounds b=rabbit.bounds;
            if(Hit(b,world)) {
                if(routine==Routine.Reading && InSalon)return;
                if(activity<0) tapRabbit=true;
                return;
            }
            if(CanSit) {
                Bounds chair=furniture[0].bounds;
                if(world.x>=chair.min.x && world.x<=chair.max.x && world.y>=chair.min.y && world.y<=chair.max.y) {
                    if(activity<0)Approach(furniture[0].transform.position.x,true);
                    return;
                }
            }
            // Only the walkable ground responds to taps; sky and walls are decorative.
            if(world.y>=FloorY-1.35f && world.y<=FloorY+1.05f) Approach(world.x,false);
        }
    }
    static bool Hit(Bounds b,Vector3 p) => p.x>=b.min.x&&p.x<=b.max.x&&p.y>=b.min.y&&p.y<=b.max.y;
    static Texture2D Rounded(Color fill,Color border)
    {
        var t=new Texture2D(64,64,TextureFormat.RGBA32,false);
        for(int y=0;y<64;y++) for(int x=0;x<64;x++) {
            float dx=Mathf.Max(Mathf.Abs(x-31.5f)-20,0),dy=Mathf.Max(Mathf.Abs(y-31.5f)-20,0);
            float d=Mathf.Sqrt(dx*dx+dy*dy);
            t.SetPixel(x,y,d>11.5f?Color.clear:d>9.5f?border:fill);
        }
        t.Apply(); return t;
    }
    void InitGui()
    {
        if(buttonStyle!=null) return;
        cream=Rounded(new Color(1,.93f,.78f,.96f),new Color(.65f,.43f,.22f));
        dark=Rounded(new Color(.32f,.22f,.13f,.96f),new Color(.83f,.68f,.43f));
        buttonStyle=new GUIStyle(GUI.skin.button) { alignment=TextAnchor.MiddleCenter,fontStyle=FontStyle.Bold,border=new RectOffset(14,14,14,14) };
        buttonStyle.normal.background=cream; buttonStyle.hover.background=cream; buttonStyle.active.background=cream;
        buttonStyle.normal.textColor=buttonStyle.hover.textColor=buttonStyle.active.textColor=new Color(.31f,.21f,.12f);
        textStyle=new GUIStyle(GUI.skin.label) { alignment=TextAnchor.MiddleCenter,wordWrap=true };
        textStyle.normal.textColor=textStyle.hover.textColor=textStyle.active.textColor=textStyle.focused.textColor=new Color(.31f,.21f,.12f);
        headingStyle=new GUIStyle(textStyle) { fontStyle=FontStyle.Bold };
        shopShell=ShopStyle(new Color(.98f,.94f,.85f),new Color(.65f,.46f,.27f),Color.white);
        shopTile=ShopStyle(new Color(1f,.975f,.91f),new Color(.83f,.73f,.57f),Color.white);
        shopHeader=ShopStyle(new Color(.31f,.23f,.16f),new Color(.31f,.23f,.16f),Color.white);
        shopTab=ShopStyle(new Color(.92f,.86f,.73f),new Color(.78f,.65f,.47f),new Color(.34f,.25f,.16f));
        shopTabActive=ShopStyle(new Color(.35f,.45f,.26f),new Color(.25f,.34f,.18f),new Color(1f,.97f,.87f));
        shopBuy=ShopStyle(new Color(.43f,.53f,.30f),new Color(.30f,.40f,.20f),new Color(1f,.98f,.89f));
        shopOwned=ShopStyle(new Color(.87f,.92f,.76f),new Color(.62f,.72f,.45f),new Color(.26f,.39f,.19f));
        shopLocked=ShopStyle(new Color(.94f,.90f,.81f),new Color(.83f,.74f,.61f),new Color(.46f,.37f,.26f));
        shopTitle=ShopLabel(new Color(1f,.95f,.81f),true,TextAnchor.MiddleLeft);
        shopName=ShopLabel(new Color(.29f,.21f,.14f),true,TextAnchor.MiddleCenter);
        shopHint=ShopLabel(new Color(.42f,.32f,.22f),false,TextAnchor.MiddleLeft);
        shopShadow=Rounded(new Color(.12f,.08f,.05f,.40f),new Color(.12f,.08f,.05f,.40f));
        shopArtBacking=PaytakCozyTheme.GetTexture("paper");
        ApplyPolishGui();
    }
    void OnGUI()
    {
        if(!worldReady || !rabbit || !actor || !cam || Unit<=0 || VideoBusy || (cozy && cozy.IsFading) || panel=="Odalar") return;
        InitGui();
        if(CinemaSplitActiveUX) { DrawCinemaUX(); return; }
        if(KitchenCutawayActiveFix5) { DrawKitchenCutawayFix5(); return; }
        buttonStyle.fontSize=Mathf.Max(11,Mathf.RoundToInt(18*Unit));
        textStyle.fontSize=Mathf.Max(11,Mathf.RoundToInt(17*Unit));
        headingStyle.fontSize=Mathf.Max(12,Mathf.RoundToInt(21*Unit));
        var roomHeading=new GUIStyle(buttonStyle){fontSize=Mathf.Max(11,Mathf.RoundToInt(16*Unit)),padding=new RectOffset(7,7,3,3),wordWrap=true};
        PaytakCozyTheme.DrawButton(R(18,14,218,48),"Paytak | "+RoomNames[roomId],roomHeading);
        GUI.Box(GoldRect,"",buttonStyle);
        if(coinTex)GUI.DrawTexture(R(W-192,23,30,30),coinTex,ScaleMode.ScaleToFit);
        GUI.Label(R(W-157,14,130,48),gold+(devActive?" Test":" Altın"),headingStyle);
        string[] names={"Odalar","Mağaza"};
        for(int i=0;i<names.Length;i++) DrawSingleLineMenuUX(Menu(i),names[i]);
        buttonStyle.fontSize=Mathf.RoundToInt(31*Unit);
        PaytakCozyTheme.DrawButton(Left,"<",buttonStyle); PaytakCozyTheme.DrawButton(Right,">",buttonStyle); PaytakCozyTheme.DrawButton(Jump,"^",buttonStyle);
        if(InSalon && panel=="") {
            buttonStyle.fontSize=Mathf.RoundToInt(16*Unit);
            // The existing shelf -> chair routine runs before an optional movie.
            if(routine==Routine.Choosing) PaytakCozyTheme.DrawButton(R(W/2-105,14,210,38),"Kitap seçiyor...",buttonStyle);
            else if(routine==Routine.Reading) PaytakCozyTheme.DrawButton(R(W/2-105,14,210,38),BookTitle+" okuyor",buttonStyle);
        }
        if(!atHome && panel=="") {buttonStyle.fontSize=Mathf.RoundToInt(16*Unit);PaytakCozyTheme.DrawButton(TreasureRect,"Kelime hazinesi",buttonStyle);}
        if(roomId==2 && panel=="" && !cozy90Enabled){
            buttonStyle.fontSize=Mathf.RoundToInt(16*Unit);PaytakCozyTheme.DrawButton(CookRect,routine==Routine.Cooking?"Tarif değiştir":"Yemek Pişir",buttonStyle);
        }
        if(roomId==4 && panel=="" && !cozy90Enabled){buttonStyle.fontSize=Mathf.RoundToInt(16*Unit);PaytakCozyTheme.DrawButton(CookRect,"HavuçFlix",buttonStyle);}
        if(readingCard && InSalon && panel=="")DrawReadingCard();
        if(standTime>=0) {
            Vector3 p=cam.WorldToScreenPoint(actor.position+Vector3.up*(rabbit.bounds.size.y+.3f));
            var bubble=new Rect(p.x-95*Unit,Mathf.Max(70*Unit,Screen.height-p.y-34*Unit),190*Unit,42*Unit);
            buttonStyle.fontSize=Mathf.RoundToInt(18*Unit); PaytakCozyTheme.DrawButton(bubble,"Hello, friend!",buttonStyle);
        }
        if(panel=="Mağaza") { DrawShop(); }
        else if(panel=="Hazine") { DrawQuiz(); }
        else if(panel=="Gardırop") { DrawWardrobe90(); }
        else if(panel=="Kitaplık") {
            buttonStyle.fontSize=Mathf.RoundToInt(18*Unit);
            GUI.Box(R(W/2-205,H/2-125,410,250),"",buttonStyle);
            GUI.Label(R(W/2-185,H/2-106,370,50),"Kitaplık",headingStyle);
            if(!HasSlot(0) || !HasSlot(3)) GUI.Label(R(W/2-180,H/2-45,360,85),"Okumak için salon mağazasından koltuk ve kitaplık al.",textStyle);
            else if(!activities[0] || !activities[1]) GUI.Label(R(W/2-180,H/2-45,360,85),"Paytak_Sit.png veya Paytak_Read.png eksik. Kurulumu yeniden çalıştır.",textStyle);
            else if(!HasBook) GUI.Label(R(W/2-180,H/2-45,360,85),"Günün kısa ifadesi ücretsiz okunabilir. Kitap koleksiyonu ayrı bir sistemdir.",textStyle);
            else for(int n=0;n<2;n++) if(Owns(13+n)) PaytakCozyTheme.DrawButton(BookPick(n),ItemNames[13+n]+" | Oku",buttonStyle);
            PaytakCozyTheme.DrawButton(LibraryShop,"Salon mağazası",buttonStyle);PaytakCozyTheme.DrawButton(LibraryClose,"Kapat",buttonStyle);
        }
        else if(panel=="Mutfak gerekli") {
            buttonStyle.fontSize=Mathf.RoundToInt(18*Unit);
            GUI.Box(R(W/2-205,H/2-125,410,250),"",buttonStyle);
            GUI.Label(R(W/2-185,H/2-106,370,50),"Mutfak",headingStyle);
            GUI.Label(R(W/2-180,H/2-45,360,85),"Yemek pişirmek için mutfak mağazasından ocak ve tencere satın al.",textStyle);
            PaytakCozyTheme.DrawButton(LibraryShop,"Mutfak mağazası",buttonStyle);PaytakCozyTheme.DrawButton(LibraryClose,"Kapat",buttonStyle);
        }
        else if(panel=="Sinema videosu") {
            GUI.Box(R(W/2-205,H/2-125,410,250),"",buttonStyle);
            GUI.Label(R(W/2-185,H/2-106,370,50),"HavuçFlix",headingStyle);
            GUI.Label(R(W/2-180,H/2-45,360,85),devActive?"Henüz sinema klibi bağlı değil. Cinema Clip alanına videonu ekleyebilirsin.":"Burada henüz izlenecek bir film yok. Paytak odasında vakit geçirebilir.",textStyle);
            PaytakCozyTheme.DrawButton(PanelClose,"Kapat",buttonStyle);
        }
        else if(panel!="" && !panel.StartsWith("DEV",System.StringComparison.Ordinal)) {
            buttonStyle.fontSize=Mathf.RoundToInt(18*Unit);
            var rect=R(W/2-205,H/2-125,410,250);
            GUI.Box(rect,"",buttonStyle);
            GUI.Label(R(W/2-185,H/2-106,370,50),panel,headingStyle);
            GUI.Label(R(W/2-180,H/2-45,360,85),"Bu bölüm henüz kurulmadı.\nMobilyaları mağazadan alabilirsin.",textStyle);
            PaytakCozyTheme.DrawButton(PanelClose,"Kapat",buttonStyle);
        }
        DrawDevUI();
    }
    void DrawReadingCard() {
        GUI.Box(ReadCardRect,"",shopShell);
        var title=new GUIStyle(shopName){fontSize=Mathf.Max(11,Mathf.RoundToInt(14*Unit))};
        var body=new GUIStyle(textStyle){fontSize=Mathf.Max(10,Mathf.RoundToInt(14*Unit)),wordWrap=true};
        GUI.Label(R(W/2-165,70,330,22),"Günün İngilizce ifadesi",title);
        GUI.Label(R(W/2-165,94,330,28),ReadingEN[readingIndex],body);
        GUI.Label(R(W/2-165,120,330,26),ReadingTR[readingIndex],body);
        var btn=new GUIStyle(shopTabActive){fontSize=Mathf.Max(10,Mathf.RoundToInt(13*Unit))};
        var close=new GUIStyle(shopTab){fontSize=btn.fontSize};
        PaytakCozyTheme.DrawButton(ReadClaim,(readingMask&(1<<readingIndex))!=0?"Öğrendim · Kitabı bırak":"Öğrendim  |  +10 Altın",btn);
        PaytakCozyTheme.DrawButton(ReadClose,"Kapat",close);
    }
    void DrawQuiz() {
        GUI.color=new Color(0,0,0,.42f);GUI.DrawTexture(new Rect(0,0,Screen.width,Screen.height),Texture2D.whiteTexture);GUI.color=Color.white;
        buttonStyle.fontSize=Mathf.RoundToInt(17*Unit);
        GUI.Box(R(W/2-205,H/2-175,410,355),"",buttonStyle);
        GUI.Label(R(W/2-190,H/2-162,380,44),"Kelime Hazinesi",headingStyle);
        if (UsesLexifyRewards()) {
            DrawLexifyQuizContent();
            PaytakCozyTheme.DrawButton(QuizClose,"Kapat",buttonStyle);
            return;
        }
        GUI.Label(R(W/2-190,H/2-117,380,55),quizIndex>=3?"Bugünkü üç ödül tamamlandı!":"What does \""+QuizWords[quizIndex]+"\" mean?",textStyle);
        if(quizIndex<3) {
            for(int i=0;i<3;i++) {
                if(quizChoice==i) GUI.color=i==QuizCorrect[quizIndex]?new Color(.70f,.92f,.65f):new Color(1f,.70f,.65f);
                PaytakCozyTheme.DrawButton(QuizOption(i),QuizAnswers[quizIndex,i],buttonStyle);GUI.color=Color.white;
            }
            GUI.Label(R(W/2-190,H/2+91,380,30),quizMessage,textStyle);
            if(quizChoice==QuizCorrect[quizIndex]) PaytakCozyTheme.DrawButton(QuizNext,"Sonraki",buttonStyle);
        }
        PaytakCozyTheme.DrawButton(QuizClose,"Kapat",buttonStyle);
    }
    static void ShopColors(GUIStyle style, Color c) {
        style.normal.textColor=style.hover.textColor=style.active.textColor=style.focused.textColor=c;
        style.onNormal.textColor=style.onHover.textColor=style.onActive.textColor=style.onFocused.textColor=c;
    }
    static GUIStyle ShopStyle(Color fill,Color border,Color ink) {
        var style=new GUIStyle(GUI.skin.box){alignment=TextAnchor.MiddleCenter,fontStyle=FontStyle.Bold,border=new RectOffset(14,14,14,14),padding=new RectOffset(8,8,4,4)};
        var bg=Rounded(fill,border);
        style.normal.background=style.hover.background=style.active.background=style.focused.background=bg;
        ShopColors(style,ink);return style;
    }
    static GUIStyle ShopLabel(Color ink,bool bold,TextAnchor anchor) {
        var style=new GUIStyle(GUI.skin.label){alignment=anchor,fontStyle=bold?FontStyle.Bold:FontStyle.Normal,wordWrap=false};
        ShopColors(style,ink);return style;
    }
    void DrawShop()
    {
        if(cozy90Enabled) {DrawShop90();return;}
        GUI.color=new Color(.15f,.10f,.06f,.55f);
        GUI.DrawTexture(new Rect(0,0,Screen.width,Screen.height),Texture2D.whiteTexture);
        GUI.color=Color.white; GUI.contentColor=Color.white; GUI.backgroundColor=Color.white;
        GUI.DrawTexture(R(ShopX+5,ShopY+7,840,498),shopShadow,ScaleMode.StretchToFill,true);
        GUI.Box(R(ShopX,ShopY,840,498),"",shopShell);
        GUI.Box(R(ShopX+8,ShopY+8,824,50),"",shopHeader);
        shopTitle.fontSize=Mathf.RoundToInt(24*Unit);
        shopName.fontSize=Mathf.RoundToInt(14*Unit);
        shopHint.fontSize=Mathf.RoundToInt(12*Unit);shopHint.wordWrap=true;
        foreach(var style in new[]{shopTab,shopTabActive,shopBuy,shopOwned,shopLocked}) style.fontSize=Mathf.RoundToInt(14*Unit);
        GUI.Label(R(ShopX+24,ShopY+10,460,44),devActive?"Paytak'ın dükkânı · DEV":"Paytak'ın dükkânı",shopTitle);
        if(coinTex)GUI.DrawTexture(R(ShopX+540,ShopY+19,26,26),coinTex,ScaleMode.ScaleToFit,true);
        var goldStyle=new GUIStyle(shopTitle){fontSize=Mathf.RoundToInt(18*Unit)};
        GUI.Label(R(ShopX+573,ShopY+11,145,42),gold+(devActive?" Test":" Altın"),goldStyle);
        PaytakCozyTheme.DrawButton(ShopClose,"Kapat",shopTab);
        for(int tab=0;tab<CatalogNames.Length;tab++) PaytakCozyTheme.DrawButton(ShopTab(tab),CatalogNames[tab],tab==shopPage?shopTabActive:shopTab);
        var filterStyle=new GUIStyle(shopTab){fontSize=Mathf.Max(10,Mathf.RoundToInt(12*Unit))};
        var activeFilter=new GUIStyle(shopTabActive){fontSize=filterStyle.fontSize};
        if(shopPage==0){
            string[] filters={"Tümü","Koltuk","Kitaplık","Işık","Halı","Sehpa"};
            for(int f=0;f<filters.Length;f++)PaytakCozyTheme.DrawButton(ShopFilter(f),filters[f],salonFilter==f?activeFilter:filterStyle);
        }
        PaytakCozyTheme.DrawButton(ShopInventory,ownedOnly?"✓ Sahip olduklarım":"Sahip olduklarım",ownedOnly?activeFilter:filterStyle);
        if(ShopVisible==0) GUI.Label(R(ShopX+40,ShopY+184,760,100),ownedOnly?"Bu bölümde henüz satın aldığın bir eşya yok.":"Bu odanın yeni mobilyaları daha sonra eklenecek.",shopName);
        for(int j=0;j<ShopVisible;j++) {
            int code=shopItems[shopOffset+j];
            bool variant=code>=VariantStart;
            int v=code-VariantStart;
            var product=variant?PaytakSalonInventory.Catalog[v]:null;
            Texture2D art=variant?(salonVariantTextures!=null&&v<salonVariantTextures.Length?salonVariantTextures[v]:null)
                :(furnitureTextures!=null&&code<furnitureTextures.Length?furnitureTextures[code]:null);
            string name=variant?product.Name:ItemNames[code];
            int price=variant?product.Price:Prices[code];
            float x=ShopX+20+(j%3)*268,y=ShopY+144+(j/3)*150;
            GUI.Box(ShopCard(j),"",shopTile);
            GUI.DrawTexture(R(x+50,y+5,164,76),shopArtBacking,ScaleMode.StretchToFill,true);
            if(art) DrawProductArt(R(x+30,y+6,204,74),art,variant&&salonVariantRects!=null&&v<salonVariantRects.Length?salonVariantRects[v]:new Rect(0,0,1,1));
            else GUI.Label(R(x+12,y+22,240,36),"Görsel yüklenemedi",shopName);
            GUI.Label(R(x+8,y+81,248,25),name,shopName);
            bool ownedItem=ShopOwns(code),selected=ShopEquipped(code);
            string label=devActive?(selected?"DEV · Yerleştirildi":"Ücretsiz dene / Yerleştir")
                :ownedItem?(selected?"Yerleştirildi":"Yerleştir / Değiştir"):price+" Altın | Satın al";
            if(!art)label="Görsel eksik";
            PaytakCozyTheme.DrawButton(BuyRect(j),label,ownedItem?shopOwned:art&&gold>=price?shopBuy:shopLocked);
        }
        GUI.Label(R(ShopX+24,ShopY+449,420,40),shopMessage,shopHint);
        if(shopItems.Count>6){
            PaytakCozyTheme.DrawButton(ShopPrev,"<",shopTab);PaytakCozyTheme.DrawButton(ShopNext,">",shopTab);
            GUI.Label(R(ShopX+508,ShopY+451,72,36),(shopOffset/6+1)+" / "+((shopItems.Count+5)/6),shopName);
        }
        PaytakCozyTheme.DrawButton(ShopHome,"Odaya git",shopTabActive);
    }
    static void DrawProductArt(Rect box,Texture2D texture,Rect uv)
    {
        if(uv.width<=0||uv.height<=0)uv=new Rect(0,0,1,1);
        float aspect=texture.width*uv.width/(texture.height*uv.height);
        float width=Mathf.Min(box.width,box.height*aspect),height=width/aspect;
        GUI.DrawTextureWithTexCoords(new Rect(box.center.x-width*.5f,box.center.y-height*.5f,width,height),texture,uv,true);
    }

}
#if UNITY_EDITOR
public static class PaytakWorld2DSetup
{
    [MenuItem("Paytak World/Apply DEV + Salon + Video")]
    public static void ApplyUpgrade()
    {
        if(System.IO.File.Exists("Assets/World2D/Paytak90_Install.txt")){Paytak90Setup.Apply();return;}
        if(EditorApplication.isPlaying){Debug.LogWarning("Önce Play modunu durdur.");return;}
        var scene=EditorSceneManager.GetActiveScene();
        var controllers=Object.FindObjectsByType<PaytakWorld2DController>(FindObjectsInactive.Include,FindObjectsSortMode.None);
        PaytakWorld2DController controller=null;
        foreach(var candidate in controllers)if(candidate.gameObject.scene==scene){
            if(controller){Debug.LogError("Bu sahnede birden fazla Paytak controller var; önce kopyaları kontrol et.");return;}
            controller=candidate;
        }
        if(!controller){Debug.LogError("Paytak controller bulunamadı. Forest2D sahneni aç.");return;}
        ConfigureUpgrade(controller);
        Selection.activeGameObject=controller.gameObject;
        EditorSceneManager.MarkSceneDirty(scene);EditorSceneManager.SaveScene(scene);
        Debug.Log("PAYTAK DEV + SALON + VIDEO HAZIR. Eski görseller, altın ve satın alımlar korunur. Play'e bas.");
    }
    static void ConfigureUpgrade(PaytakWorld2DController controller)
    {
        Undo.RecordObject(controller,"Add Paytak salon variants and video");
        int count=PaytakSalonInventory.Catalog.Length;
        var old=controller.salonVariantTextures;var oldRects=controller.salonVariantRects;
        var textures=new Texture2D[count];var rects=new Rect[count];
        for(int i=0;i<count;i++){
            string path="Assets/World2D/Art/Furniture/SalonVariants/"+PaytakSalonInventory.Catalog[i].AssetName+".png";
            Rect rect;Texture2D texture=ImportVariant(path,out rect);
            textures[i]=texture?texture:(old!=null&&i<old.Length?old[i]:null);
            rects[i]=texture?rect:(oldRects!=null&&i<oldRects.Length?oldRects[i]:new Rect(0,0,1,1));
            if(!textures[i])Debug.LogWarning("Eksik salon PNG: "+path);
        }
        controller.salonVariantTextures=textures;controller.salonVariantRects=rects;
        if(!controller.activityVideo)controller.activityVideo=controller.GetComponent<CozyActivityVideoPlayer>();
        if(!controller.activityVideo)controller.activityVideo=Undo.AddComponent<CozyActivityVideoPlayer>(controller.gameObject);
        EditorUtility.SetDirty(controller);EditorUtility.SetDirty(controller.activityVideo);
    }
    static Texture2D ImportVariant(string path,out Rect normalized)
    {
        normalized=new Rect(0,0,1,1);
        var importer=AssetImporter.GetAtPath(path) as TextureImporter;
        if(!importer)return null;
        // Read alpha once in the Editor to crop Sprite/thumbnail bounds, not the PNG itself.
        importer.textureType=TextureImporterType.Default;importer.alphaIsTransparency=true;
        importer.mipmapEnabled=false;importer.npotScale=TextureImporterNPOTScale.None;
        importer.maxTextureSize=1024;importer.filterMode=FilterMode.Bilinear;importer.wrapMode=TextureWrapMode.Clamp;
        importer.isReadable=true;importer.textureCompression=TextureImporterCompression.Uncompressed;
        importer.SaveAndReimport();
        var texture=AssetDatabase.LoadAssetAtPath<Texture2D>(path);
        if(!texture)return null;
        try {
            var pixels=texture.GetPixels32();int w=texture.width,h=texture.height;
            int left=w,right=-1,bottom=h,top=-1;
            for(int y=0;y<h;y++)for(int x=0;x<w;x++)if(pixels[y*w+x].a>16){
                left=Mathf.Min(left,x);right=Mathf.Max(right,x);bottom=Mathf.Min(bottom,y);top=Mathf.Max(top,y);
            }
            if(right>=left&&top>=bottom){
                left=Mathf.Max(0,left-3);right=Mathf.Min(w-1,right+3);bottom=Mathf.Max(0,bottom-3);top=Mathf.Min(h-1,top+3);
                normalized=new Rect(left/(float)w,bottom/(float)h,(right-left+1f)/w,(top-bottom+1f)/h);
            }
        }
        finally {
            importer.isReadable=false;importer.textureCompression=TextureImporterCompression.CompressedHQ;
            importer.SaveAndReimport();
        }
        return AssetDatabase.LoadAssetAtPath<Texture2D>(path);
    }

    [MenuItem("Paytak World/Build 2D Forest")]
    public static void BuildForest()
    {
        if(System.IO.File.Exists("Assets/World2D/Paytak90_Install.txt")){Paytak90Setup.Apply();return;}
        if(EditorApplication.isPlaying) { Debug.LogWarning("Stop Play mode first."); return; }
        var scene=EditorSceneManager.GetActiveScene();
        if(scene.name!="Forest2D") { Debug.LogError("Open Forest2D first."); return; }
        const string b="Assets/World2D/Art/";
        var forest=Import(b+"Environments/Forest_Background.png");
        var run=Import(b+"Characters/Paytak_Run.png");
        var idle=Import(b+"Characters/Idle/Paytak_Front.png");
        var stand=Import(b+"Characters/Stand/Paytak_Stand.png");
        if(!forest || !run || !idle || !stand) { Debug.LogError("Missing PNG: check World2D/Art folders."); return; }
        var home=FindRoomTexture("Home_Background.png",true);
        var kitchen=FindRoomTexture("Kitchen_Background.png",true);
        var bedroom=FindRoomTexture("Bedroom_Background.png",true);
        var cinema=FindRoomTexture("Cinema_Background.png",true);
        string[] files=PaytakWorld2DController.FurnitureFileNames;
        var items=new Texture2D[files.Length];
        for(int j=0;j<items.Length;j++) items[j]=Import(b+"Furniture/"+files[j]+".png");
        // Optional room/furniture artwork must not block other valid references.
        for(int j=0;j<items.Length;j++) if(!items[j]) Debug.LogWarning("Missing furniture PNG: "+files[j]+".png");
        var root=GameObject.Find("PaytakWorld2D");
        if(!root) { root=new GameObject("PaytakWorld2D"); Undo.RegisterCreatedObjectUndo(root,"Build 2D Forest"); }
        var c=root.GetComponent<PaytakWorld2DController>();
        if(!c) c=Undo.AddComponent<PaytakWorld2DController>(root);
        Undo.RecordObject(c,"Configure Paytak World 2D");
        c.forestTexture=forest;c.runTexture=run;c.idleTexture=idle;c.standTexture=stand;
        if(home) c.homeTexture=home;
        if(kitchen) c.kitchenTexture=kitchen;
        if(bedroom) c.bedroomTexture=bedroom;
        if(cinema) c.cinemaTexture=cinema;
        var oldItems=c.furnitureTextures;
        for(int j=0;j<items.Length;j++) if(!items[j] && oldItems!=null && j<oldItems.Length) items[j]=oldItems[j];
        c.furnitureTextures=items;
        if(!c.steamMaterial){
            const string materialFolder="Assets/World2D/Art/Materials";
            if(!AssetDatabase.IsValidFolder(materialFolder))AssetDatabase.CreateFolder("Assets/World2D/Art","Materials");
            const string materialPath=materialFolder+"/PaytakSteam.mat";
            c.steamMaterial=AssetDatabase.LoadAssetAtPath<Material>(materialPath);
            if(!c.steamMaterial){var material=PaytakCozyEffects.NewSteamMaterial();if(material){AssetDatabase.CreateAsset(material,materialPath);c.steamMaterial=material;}}
        }
        var oldActivities=c.activityTextures;
        c.activityTextures=new Texture2D[3];
        string[] poses={"Sit","Read","Tea"};
        for(int j=0;j<poses.Length;j++) {
            var pose=Import(b+"Characters/Activities/Paytak_"+poses[j]+".png");
            c.activityTextures[j]=pose?pose:(oldActivities!=null && j<oldActivities.Length?oldActivities[j]:null);
        }
        ConfigureUpgrade(c);
        Selection.activeGameObject=root;
        foreach(SceneView v in SceneView.sceneViews) {v.in2DMode=true;v.Repaint();}
        EditorSceneManager.MarkSceneDirty(scene); EditorSceneManager.SaveScene(scene);
        if(c.homeTexture && c.kitchenTexture && c.bedroomTexture && c.cinemaTexture)
            Debug.Log("PAYTAK ROOMS READY: four rooms and forest. Press Play.");
        else Debug.LogWarning("Paytak setup complete. Missing room art uses the salon fallback. See paths above.");
    }
    public static Texture2D FindRoomTexture(string file,bool configure) {
        const string folder="Assets/World2D/Art/Environments";
        string preferred=folder+"/Home/"+file;
        if(AssetDatabase.LoadAssetAtPath<Texture2D>(preferred))return configure?Import(preferred):AssetDatabase.LoadAssetAtPath<Texture2D>(preferred);
        if(AssetDatabase.IsValidFolder(folder))foreach(string guid in AssetDatabase.FindAssets("t:Texture2D",new[]{folder})){
            string path=AssetDatabase.GUIDToAssetPath(guid);
            if(string.Equals(System.IO.Path.GetFileName(path),file,System.StringComparison.OrdinalIgnoreCase))return configure?Import(path):AssetDatabase.LoadAssetAtPath<Texture2D>(path);
        }
        if(configure)Debug.LogWarning("Paytak room fallback: "+preferred);return null;
    }
    static Texture2D Import(string path)
    {
        var i=AssetImporter.GetAtPath(path) as TextureImporter;
        if(!i) {Debug.LogWarning("Missing: "+path);return null;}
        i.textureType=TextureImporterType.Default;i.alphaIsTransparency=true;i.mipmapEnabled=false;
        i.maxTextureSize=2048;i.npotScale=TextureImporterNPOTScale.None;i.filterMode=FilterMode.Bilinear;
        i.wrapMode=TextureWrapMode.Clamp;i.textureCompression=TextureImporterCompression.Uncompressed;i.SaveAndReimport();
        return AssetDatabase.LoadAssetAtPath<Texture2D>(path);
    }
}
#endif
