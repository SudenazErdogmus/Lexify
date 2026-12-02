using System;
using UnityEngine;

// This partial class extends the existing controller; it is not a second
// component and must NOT be added to a second GameObject.
public partial class PaytakWorld2DController
{
    [Header("90s hand-drawn world — assigned by Apply 90s Cozy Update")]
    public bool cozy90Enabled;
    [Range(1f, 1.5f)] public float characterSizeMultiplier90 = 1.22f;
    [Min(.5f)] public float baseCharacterHeight90 = 2.25f;
    [Tooltip("Foot contact point within the chair's visible bounds: X from left, Y from bottom.")]
    public Vector2 chairSeat90 = new Vector2(.55f, .40f);
    public Vector2 creamChairSeat90 = new Vector2(.56f, .42f);
    public Vector2 lavenderChairSeat90 = new Vector2(.42f, .38f);
    [Header("90s layout corrections (relative to chair bounds)")]
    public Vector2 forestChairSeatOffset90 = new Vector2(.03f, -.09f);
    public Vector2 creamChairSeatOffset90 = new Vector2(.02f, -.10f);
    public Vector2 lavenderChairSeatOffset90 = new Vector2(.07f, -.08f);
    public Texture2D[] roomItemTextures90 = new Texture2D[PaytakRoomInventory.Catalog.Length];
    [HideInInspector] public Rect[] roomItemBounds90 = new Rect[PaytakRoomInventory.Catalog.Length];
    [HideInInspector] public Rect[] legacyItemBounds90 = new Rect[18];
    [HideInInspector] public Rect idleBounds90, sitBounds90, runCellBounds90, standCellBounds90;
    public PaytakActivityAnimator cozyAnimation90;
    public PaytakAtmosphere atmosphere90;
    public Texture2D kitchenStepStool90;
    [HideInInspector] public Rect stepStoolBounds90;
    [Tooltip("Only glass rectangles, normalized to background pixels, origin bottom-left.")]
    public Rect[] salonWindows90 = new Rect[0], kitchenWindows90 = new Rect[0], bedroomWindows90 = new Rect[0], cinemaWindows90 = new Rect[0];

    readonly PaytakRoomInventory roomInventory90 = new PaytakRoomInventory();
    readonly Sprite[] roomSprites90 = new Sprite[PaytakRoomInventory.Catalog.Length];
    readonly SpriteRenderer[] roomObjects90 = new SpriteRenderer[PaytakRoomInventory.Catalog.Length];
    const int RoomItemStart90 = 200;
    int shopSubTab90;
    string pendingRecipe90, activeRecipe90, cookingKind90 = "stir";
    float nextFoley90;
    bool ready90;
    SpriteRenderer stepStoolRenderer90;
    Sprite stepStoolSprite90;
    BoxCollider2D wardrobeCollider90;
    const string WardrobeId90 = "bedroom.wardrobe";
    static readonly string[][] SubTabs90 = {
        new[] { "Salon Eşyaları", "Kütüphane Eşyaları", "Salon Dekoru" },
        new[] { "Mutfak Araç Gereçleri", "Mutfak Alışverişi / Malzemeler", "Tarif Kitabı" },
        new[] { "Yatak Odası / Kıyafetler" },
        new[] { "Sinema Eşyaları", "İzleme Köşesi" }
    };

    bool IsRoomCode90(int code) => code >= RoomItemStart90 && code < RoomItemStart90 + PaytakRoomInventory.Catalog.Length;
    bool IsVariant90(int code) => code >= VariantStart && code < VariantStart + PaytakSalonInventory.Catalog.Length;
    string LegacyRoomId90(int legacy)
    {
        foreach (var item in PaytakRoomInventory.Catalog) if (item.LegacyIndex == legacy) return item.Id;
        return null;
    }
    bool AdditionalOwns90(int legacy)
    {
        if (!cozy90Enabled) return false;
        string id = LegacyRoomId90(legacy);
        return id != null && roomInventory90.Owns(id, devActive);
    }
    // Existing green/orange chairs, shelf alternatives, rug, lamp and table
    // remain selectable under their new artwork without a second purchase.
    static int LegacyVariant90(int index)
    {
        switch (index) {
            case 0: return 0; case 1: return 6; case 3: return 3; case 4: return 7;
            case 7: return 10; case 10: return 1; case 13: return 11;
            default: return -1;
        }
    }
    bool ShopOwns90(int code)
    {
        if (IsRoomCode90(code)) return roomInventory90.Owns(PaytakRoomInventory.Catalog[code - RoomItemStart90].Id, devActive);
        if (IsVariant90(code)) {
            int index = code - VariantStart, alias = LegacyVariant90(index);
            return devActive || salon.Owns(PaytakSalonInventory.Catalog[index].Id) || (alias >= 0 && Owns(alias));
        }
        return code == 5 ? HasSlot(5) : Owns(code);
    }
    bool ShopEquipped90(int code)
    {
        if (IsRoomCode90(code)) {
            var item = PaytakRoomInventory.Catalog[code - RoomItemStart90];
            return item.Kind == RoomItemKind.Equipment && roomInventory90.ActiveId(item.Slot, devActive, bookChoice) == item.Id;
        }
        if (IsVariant90(code)) {
            int index = code - VariantStart;
            var item = PaytakSalonInventory.Catalog[index];
            int slot = LegacySlot(item.Slot), chosen = RenderedVariant(slot);
            return chosen >= 0 ? chosen == index : ActiveItem(slot) == LegacyVariant90(index) && LegacyVariant90(index) >= 0;
        }
        return Owns(code) && ActiveItem(Slot(code)) == code;
    }
    void RebuildShop90()
    {
        shopItems.Clear(); shopPage = Mathf.Clamp(shopPage, 0, 3);
        shopSubTab90 = Mathf.Clamp(shopSubTab90, 0, SubTabs90[shopPage].Length - 1);
        if (shopPage == 0 && shopSubTab90 == 0) {
            for (int i = 0; i < PaytakSalonInventory.Catalog.Length; i++) AddShop90(VariantStart + i);

        }
        if(shopPage==0 && shopSubTab90==2)foreach(int legacy in new[]{2,5,9,12})AddShop90(legacy);
        foreach (var item in PaytakRoomInventory.ShopItems(shopPage + 1, shopSubTab90)) {
            int index = PaytakRoomInventory.IndexOf(item.Id);
            if (index >= 0) AddShop90(RoomItemStart90 + index);
        }
        int last = shopItems.Count == 0 ? 0 : (shopItems.Count - 1) / 6 * 6;
        shopOffset = Mathf.Clamp(shopOffset, 0, last);
    }
    void AddShop90(int code) { if (!ownedOnly || ShopOwns90(code)) shopItems.Add(code); }
    void OpenShop90(int page, int subTab = 0)
    {
        panel = "Mağaza"; shopPage = Mathf.Clamp(page, 0, 3); shopSubTab90 = subTab;
        shopOffset = 0; ownedOnly = false; salonFilter = 0;
        shopMessage = devActive ? "DEV · Eşyalar açık, malzemeler sınırsız. Normal kayıt değişmez."
            : "Satın aldıkların sende kalır. Yerleştir / Değiştir ile düzenle.";
        RebuildShop90();
    }
    void Purchase90(int code)
    {
        if (IsRoomCode90(code)) {
            int index = code - RoomItemStart90; var item = PaytakRoomInventory.Catalog[index];
            if (!roomSprites90[index]) { shopMessage = "Ürün görseli eksik; kurulum raporunu kontrol et."; return; }
            if (item.Kind == RoomItemKind.Recipe && roomInventory90.Owns(item.Id, devActive)) { BeginRecipe90(item.Id); return; }
            int charged; string message;
            if (!roomInventory90.TryBuyOrEquip(item.Id, gold, devActive, out charged, out message)) { shopMessage = message; return; }
            gold -= charged;
            if (!devActive) SaveEconomy();
            shopMessage = message;
            if (item.Kind == RoomItemKind.Equipment) LeaveActivity();
            RefreshFurniture(); RebuildShop90(); return;
        }
        if (IsVariant90(code)) {
            int index = code - VariantStart, alias = LegacyVariant90(index);
            if (!devActive && !salon.Owns(PaytakSalonInventory.Catalog[index].Id) && alias >= 0 && Owns(alias)) {
                LeaveActivity(); Equip(alias); shopMessage = "Önceki satın alımın yerleştirildi; altın harcanmadı."; RebuildShop90(); return;
            }
            PurchaseShopItemLegacy(code); return;
        }
        if (code == 5 && !Owns(5) && Owns(8)) { Equip(8); shopMessage = "Satın aldığın şömine yerleştirildi."; return; }
        Purchase(code); roomInventory90.SetLegacyOwnership(owned); RebuildShop90();
    }
    Rect SubTab90(int index)
    {
        int count = SubTabs90[Mathf.Clamp(shopPage, 0, 3)].Length;
        float width = 590f / count;
        return R(ShopX + 20 + index * width, ShopY + 104, width - 6, 36);
    }
    bool ShopPointer90(Vector2 point)
    {
        if(shopPage==3 && shopSubTab90==1 && CinemaWatchRectPolish.Contains(point)){BeginCinemaPolish();return true;}
        for (int i = 0; i < SubTabs90[shopPage].Length; i++)
            if (SubTab90(i).Contains(point)) {
                shopSubTab90 = i; shopOffset = 0; ownedOnly = false; RebuildShop90();
                shopMessage = shopPage == 1 && i == 2 ? "Tarifi aç → gerekenleri al → Hazırla. Her hazırlama bir porsiyon kullanır."
                    : shopPage == 0 && i == 1 ? "Kitaplar ayrı alınır. Yerleştir ile kitaplıktaki kitabı değiştir." : "";
                return true;
            }
        return false;
    }
    void DrawShop90()
    {
        GUI.color = new Color(.13f, .11f, .09f, .56f);
        GUI.DrawTexture(new Rect(0, 0, Screen.width, Screen.height), Texture2D.whiteTexture); GUI.color = Color.white;
        GUI.DrawTexture(R(ShopX + 5, ShopY + 7, 840, 498), shopShadow);
        GUI.Box(R(ShopX, ShopY, 840, 498), "", shopShell);
        GUI.Box(R(ShopX + 8, ShopY + 8, 824, 50), "", shopHeader);
        shopTitle.fontSize = Mathf.RoundToInt(23 * Unit); shopName.fontSize = Mathf.Max(10, Mathf.RoundToInt(14 * Unit));
        shopHint.fontSize = Mathf.Max(10, Mathf.RoundToInt(12 * Unit)); shopHint.wordWrap = true;
        foreach (var style in new[] { shopTab, shopTabActive, shopBuy, shopOwned, shopLocked }) style.fontSize = Mathf.Max(10, Mathf.RoundToInt(14 * Unit));
        GUI.Label(R(ShopX + 24, ShopY + 10, 460, 44), devActive ? "Paytak'ın dükkânı · DEV" : "Paytak'ın dükkânı", shopTitle);
        if(coinTex)GUI.DrawTexture(R(ShopX + 540, ShopY + 19, 26, 26), coinTex, ScaleMode.ScaleToFit);
        GUI.Label(R(ShopX + 573, ShopY + 11, 145, 42), gold + (devActive ? " Test" : " Altın"), new GUIStyle(shopTitle) { fontSize = Mathf.RoundToInt(18 * Unit) });
        PaytakCozyTheme.DrawButton(ShopClose, "Kapat", shopTab);
        for (int i = 0; i < CatalogNames.Length; i++) PaytakCozyTheme.DrawButton(ShopTab(i), CatalogNames[i], i == shopPage ? shopTabActive : shopTab);
        var sub = new GUIStyle(shopTab) { fontSize = Mathf.Max(10, Mathf.RoundToInt(12 * Unit)), wordWrap = true };
        var selectedSub = new GUIStyle(shopTabActive) { fontSize = sub.fontSize, wordWrap = true };
        for (int i = 0; i < SubTabs90[shopPage].Length; i++) PaytakCozyTheme.DrawButton(SubTab90(i), SubTabs90[shopPage][i], i == shopSubTab90 ? selectedSub : sub);
        PaytakCozyTheme.DrawButton(ShopInventory, ownedOnly ? "✓ Sahip olduklarım" : "Sahip olduklarım", ownedOnly ? selectedSub : sub);
        bool comingSoon = shopPage == 3 && shopSubTab90 == 1;
        if (comingSoon) {
            GUI.Label(R(ShopX + 80, ShopY + 215, 680, 48), "Paytak'ın sinema akşamı", headingStyle);
            GUI.Label(R(ShopX + 110, ShopY + 267, 620, 56), "Video slotu hazır. Koltuğa yerleş ve dinlen.", textStyle);
            PaytakCozyTheme.DrawButton(CinemaWatchRectPolish,"İzleme modunu başlat",shopBuy);
        } else if (ShopVisible == 0) GUI.Label(R(ShopX + 40, ShopY + 210, 760, 90), "Bu sekmede henüz sahip olduğun bir ürün yok.", shopName);
        for (int j = 0; j < ShopVisible; j++) {
            int code = shopItems[shopOffset + j]; bool isRoom = IsRoomCode90(code), isVariant = IsVariant90(code);
            int index = isRoom ? code - RoomItemStart90 : isVariant ? code - VariantStart : code;
            var item = isRoom ? PaytakRoomInventory.Catalog[index] : null;
            var variant = isVariant ? PaytakSalonInventory.Catalog[index] : null;
            Texture2D art = isRoom ? At90(roomItemTextures90,index) : isVariant ? At90(salonVariantTextures,index) : At90(furnitureTextures,index);
            Rect uv = isRoom ? At90(roomItemBounds90,index) : isVariant ? At90(salonVariantRects,index) : At90(legacyItemBounds90,index);
            string title = isRoom ? item.Name : isVariant ? variant.Name : ItemNames[index];
            int price = isRoom ? item.Price : isVariant ? variant.Price : Prices[index];
            float x = ShopX + 20 + j % 3 * 268, y = ShopY + 144 + j / 3 * 150;
            GUI.Box(ShopCard(j), "", shopTile);
            if (art) DrawProductArt(R(x + 47, y + 3, 170, 56), art, uv);
            GUI.Label(R(x + 8, y + 61, 248, 21), title, shopName);
            bool has = ShopOwns90(code), equipped = ShopEquipped90(code);
            var detail = new GUIStyle(shopHint) { alignment = TextAnchor.MiddleCenter, fontSize = Mathf.Max(9, Mathf.RoundToInt(10 * Unit)), wordWrap = true };
            string hint = isVariant ? variant.Style : "";
            if (item != null && item.Kind == RoomItemKind.Ingredient) hint = devActive ? "Sınırsız test malzemesi" : "Kilerde " + roomInventory90.Quantity(item.Id) + " paket · her alım +1";
            if (item != null && item.Kind == RoomItemKind.Recipe) hint = PaytakRoomInventory.Requirements(item);
            GUI.Label(R(x + 8, y + 82, 248, 23), hint, detail);
            string label;
            if (item != null && item.Kind == RoomItemKind.Recipe) label = has ? "Hazırla" : price + " Altın · Tarifi aç";
            else if (item != null && item.Kind == RoomItemKind.Ingredient) label = devActive ? "DEV · Sınırsız" : price + " Altın · +1 Paket al";
            else label = devActive ? (equipped ? "DEV · Yerleştirildi" : "Ücretsiz yerleştir") : has ? (equipped ? "Yerleştirildi" : "Yerleştir / Değiştir") : price + " Altın · Satın al";
            if (!art) label = "Görsel eksik";
            PaytakCozyTheme.DrawButton(BuyRect(j), label, has ? shopOwned : gold >= price || devActive ? shopBuy : shopLocked);
        }
        GUI.Label(R(ShopX + 24, ShopY + 449, 420, 40), shopMessage, shopHint);
        if (shopItems.Count > 6) {
            PaytakCozyTheme.DrawButton(ShopPrev, "<", shopTab); PaytakCozyTheme.DrawButton(ShopNext, ">", shopTab);
            GUI.Label(R(ShopX + 508, ShopY + 451, 72, 36), (shopOffset / 6 + 1) + " / " + ((shopItems.Count + 5) / 6), shopName);
        }
        PaytakCozyTheme.DrawButton(ShopHome, InSalon && shopPage==0 && shopSubTab90==1 ? "Kitap Oku" : "Odaya git", shopTabActive);
    }

    // This activity is a live two-forelimb puppet with separate tools, food,
    // liquid and steam. Concept illustrations are never loaded as an animation.
    bool SeparateMealFix5 => cozy90Enabled && roomId == 2 && !string.IsNullOrEmpty(activeRecipe90);
    bool KitchenCutawayActiveFix5 => cozy90Enabled && roomId == 2 &&
        (routine == Routine.Cooking || routine == Routine.CookingDone) &&
        !string.IsNullOrEmpty(activeRecipe90) && PaytakCookingStage.Ready;
    void DrawKitchenCutawayFix5() {
        if (!KitchenCutawayActiveFix5 || Unit <= 0) return;
        var recipe = PaytakRoomInventory.Get(activeRecipe90);
        if (recipe == null) return;
        float elapsed = routine == Routine.CookingDone ? CookingSecondsPolish + routineTimer : cookingElapsedPolish;
        PaytakCookingStage.Draw(new Rect(0, 0, Screen.width, Screen.height), kitchenTexture,
            recipe.Id, recipe.Name, elapsed, CookingSecondsPolish, shopShell, shopName);
    }
    bool TryOpenKitchenCounterFix5(Vector3 world) {
        if(!cozy90Enabled||roomId!=2||!bg||!bg.sprite)return false;
        Bounds b=bg.bounds;
        float x=(world.x-b.min.x)/Mathf.Max(.001f,b.size.x),y=(world.y-b.min.y)/Mathf.Max(.001f,b.size.y);
        // Architecture counter spans the left/centre, oven sits on the right.
        if(x<.085f||x>.94f||y<.30f||y>.56f)return false;
        BeginCook();return true;
    }
    void BeginRecipe90(string id)
    {
        string message;
        if (PaytakRoomInventory.Get(id) == null || !cam || !worldReady) return;
        if (!roomInventory90.CanPrepare(id, devActive, out message)) { shopMessage = message; return; }
        LeaveActivity(); panel = "";
        // Room transition finishes before setting the pending recipe. Its
        // LeaveActivity call therefore cannot discard this request.
        Action walk = () => {
            var recipe=PaytakRoomInventory.Get(id); if(recipe==null || !cam || roomId!=2) return;
            pendingRecipe90 = id; cookingKind90 = recipe.Activity;
            cookingVideoRequested = true;
            GoTo(CounterX90(cookingKind90), Routine.ToKitchen);
        };
        if (roomId != 2) SwitchRoom(2, walk); else walk();
    }
    float CounterX90(string kind)
    {
        if (!cam) return 0;
        if(kind=="chop") return RoomAnchor90(.555f, .503f).x;
        if(kind=="tea") return RoomAnchor90(.610f, .503f).x;
        if(furniture[15] && furniture[15].gameObject.activeSelf && furniture[15].sprite)
            return furniture[15].bounds.center.x + furniture[15].bounds.size.x * .18f;
        return RoomAnchor90(.400f, .503f).x;
    }
    void ArriveKitchen90()
    {
        if (!string.IsNullOrEmpty(pendingRecipe90)) {
            string message;
            if (!roomInventory90.TryPrepare(pendingRecipe90, devActive, out message)) {
                LeaveActivity(); OpenShop90(1, 2); shopMessage = message; return;
            }
            activeRecipe90 = pendingRecipe90; pendingRecipe90 = null;
            shopMessage = message;
        }
        routine = Routine.Cooking; routineTimer = 0; nextFoley90 = 0;
        StartCookingClockPolish();
        if (cozyAnimation90) cozyAnimation90.StopLoop();
        cookingVideoRequested = false; videoQueued = false;
        // Only an explicitly assigned matching clip can replace its drawn loop.
        // Generic soup videos must never stand in for drinks, omelets or toast.
        string group = PaytakRoomInventory.CookingGroup(activeRecipe90);
        if (activityVideo) {
            if (group == "stir" && activityVideo.cookingClip) QueueActivityVideo(CozyVideoActivity.Cooking);
            else if (group == "chop" && activityVideo.choppingClip) QueueActivityVideo(CozyVideoActivity.Chopping);
            else if (group == "pour" && activityVideo.teaBrewingClip) QueueActivityVideo(CozyVideoActivity.TeaBrewing);
        }
    }
    bool CookingAllowed90 => roomId == 2 && (!string.IsNullOrEmpty(activeRecipe90) || CanCook);
    void ClearActivity90()
    {
        pendingRecipe90 = activeRecipe90 = null; cookingKind90 = "stir";
        if (cozyAnimation90) cozyAnimation90.StopLoop();
        if (furniture[16]) furniture[16].enabled = true;
        if (furniture[17]) furniture[17].enabled = true;
        if (roomObjects90[14]) roomObjects90[14].enabled = true;
    }
    string BookTitle90
    {
        get {
            string id = roomInventory90.ActiveId("library.book", devActive, bookChoice);
            var book = PaytakRoomInventory.Get(id); return book == null ? "Günün ifadesi" : book.Name;
        }
    }
    void Load90() { roomInventory90.Load(owned); }
    void Preview90() { roomInventory90.ClearPreview(); }

    static Rect ValidBounds90(Rect r) => r.width > 0 && r.height > 0 && r.xMin >= 0 && r.yMin >= 0 && r.xMax <= 1.001f && r.yMax <= 1.001f ? r : new Rect(0, 0, 1, 1);
    static Sprite Cropped90(Texture2D texture, Rect uv, Vector2 pivot)
    {
        if (!texture) return null; uv = ValidBounds90(uv);
        return Sprite.Create(texture, new Rect(uv.x * texture.width, uv.y * texture.height, uv.width * texture.width, uv.height * texture.height), pivot, 100, 0, SpriteMeshType.FullRect);
    }
    static Sprite[] Atlas90(Texture2D texture, int cols, int rows, Rect local)
    {
        var result = new Sprite[cols * rows]; local = ValidBounds90(local);
        for (int y = 0; y < rows; y++) for (int x = 0; x < cols; x++)
            result[y * cols + x] = Cropped90(texture, new Rect((x + local.x) / cols, (rows - y - 1 + local.y) / rows, local.width / cols, local.height / rows), new Vector2(.5f, 0));
        return result;
    }
    void Init90()
    {
        if (!cozy90Enabled) return;
        characterSizeMultiplier90 = Mathf.Max(characterSizeMultiplier90, 1.32f);
        baseCharacterHeight90 = Mathf.Max(baseCharacterHeight90, 2.55f);
        // The legacy art references are retained in the scene; only the
        // installed setup assigns the new art to them. No Resources guessing.
        if (!rabbit || !actor || !runTexture || !standTexture || !idleTexture) return;
        if (run != null) foreach (var sprite in run) if (sprite) Destroy(sprite);
        if (stand != null) foreach (var sprite in stand) if (sprite) Destroy(sprite);
        if (idle) Destroy(idle);
        run = Atlas90(runTexture, 3, 2, runCellBounds90); stand = Atlas90(standTexture, 4, 1, standCellBounds90);
        idle = Cropped90(idleTexture, idleBounds90, new Vector2(.5f, 0));
        float height = Mathf.Max(.5f, baseCharacterHeight90) * characterSizeMultiplier90;
        runScale = height / Mathf.Max(.01f, run[0].bounds.size.y);
        idleScale = height / Mathf.Max(.01f, idle.bounds.size.y);
        standScale = height / Mathf.Max(.01f, stand[0].bounds.size.y);
        if (activities[0]) Destroy(activities[0]);
        activities[0] = Cropped90(At90(activityTextures,0), sitBounds90, new Vector2(.5f, 0));
        if (!cozyAnimation90) cozyAnimation90 = GetComponent<PaytakActivityAnimator>();
        if (cozyAnimation90) {
            cozyAnimation90.Initialize(rabbit);
            if (activities[1]) Destroy(activities[1]); if (activities[2]) Destroy(activities[2]);
            var read=cozyAnimation90.FirstFrame("read"); var tea=cozyAnimation90.FirstFrame("tea");
            activities[1] = read ? read : activities[0];
            activities[2] = tea ? tea : activities[0];
        } else {
            if(activities[1]) Destroy(activities[1]);
            if(activities[2]) Destroy(activities[2]);
            activities[1]=activities[0]; activities[2]=activities[0];
        }
        for (int i = 0; i < Mathf.Min(roomSprites90.Length,PaytakRoomInventory.Catalog.Length); i++) {
            var itemArt=PaytakRoomInventory.Catalog[i];
            var texture = At90(roomItemTextures90,i);
            roomSprites90[i] = texture ? Cropped90(texture, At90(roomItemBounds90,i), new Vector2(.5f, 0)) : PaytakPolishArt.GetSprite(itemArt.AssetName);
            var item = PaytakRoomInventory.Catalog[i];
            if (PaytakRoomInventory.IsOutfit(item) || item.Id=="kitchen.tool.diningset" || item.Kind == RoomItemKind.Recipe || (item.LegacyIndex >= 0 && item.LegacyIndex != 13 && item.LegacyIndex != 14)) continue;
            var sr = MakeRenderer(item.Name, item.Room == 2 ? 12 : item.Room == 4 && item.Slot == "cinema.screen" ? -3 : 0);
            sr.sprite = roomSprites90[i]; sr.gameObject.SetActive(false); roomObjects90[i] = sr;
            if(item.Id==WardrobeId90 && sr.sprite) {
                wardrobeCollider90=sr.gameObject.AddComponent<BoxCollider2D>();
                wardrobeCollider90.isTrigger=true;
                wardrobeCollider90.offset=(Vector2)sr.sprite.bounds.center;
                wardrobeCollider90.size=(Vector2)sr.sprite.bounds.size;
            }
        }
        for (int i = 0; i < decorSprites.Length; i++) {
            if (decorSprites[i]) Destroy(decorSprites[i]);
            decorSprites[i] = Cropped90(At90(furnitureTextures,i), At90(legacyItemBounds90,i), new Vector2(.5f, 0));
        }
        if (!atmosphere90) atmosphere90 = GetComponent<PaytakAtmosphere>();
        if (!atmosphere90) atmosphere90 = gameObject.AddComponent<PaytakAtmosphere>();
        atmosphere90.RegisterTint(rabbit);
        foreach (var sr in furniture) if (sr) atmosphere90.RegisterTint(sr);
        foreach (var sr in roomObjects90) if (sr) atmosphere90.RegisterTint(sr);
        stepStoolSprite90 = Cropped90(kitchenStepStool90, stepStoolBounds90, new Vector2(.5f, 0));
        if (stepStoolSprite90) {
            stepStoolRenderer90 = MakeRenderer("Paytak preparation step", 3); stepStoolRenderer90.sprite = stepStoolSprite90;
            atmosphere90.RegisterTint(stepStoolRenderer90);
        }
        InitWardrobeOutfit90();
        ready90 = true; ConfigureAtmosphere90(); RefreshFurniture();
        rabbit.sprite = idle; actor.localScale = Vector3.one * idleScale;
    }
    void ConfigureAtmosphere90()
    {
        if (!cozy90Enabled || !atmosphere90 || !bg) return;
        var panes = roomId == 1 ? salonWindows90 : roomId == 2 ? kitchenWindows90 : roomId == 3 ? bedroomWindows90 : roomId == 4 ? cinemaWindows90 : null;
        if (bg.sprite == homeSprite) panes = homeTexture ? salonWindows90 : kitchenTexture ? kitchenWindows90 : bedroomTexture ? bedroomWindows90 : cinemaTexture ? cinemaWindows90 : null;
        atmosphere90.Configure(roomId, bg, panes);
    }
    void RefreshObjects90()
    {
        if (!ready90 || !cam || !bg || !bg.sprite) return;
        roomInventory90.SetLegacyOwnership(owned);
        float half = cam.orthographicSize * cam.aspect;
        string selectedBook = roomInventory90.ActiveId("library.book", devActive, bookChoice);
        for (int i = 0; i < Mathf.Min(roomObjects90.Length,PaytakRoomInventory.Catalog.Length); i++) {
            var sr = roomObjects90[i]; if (!sr) continue; var item = PaytakRoomInventory.Catalog[i];
            bool book = item.Room == 1, ingredient = item.Kind == RoomItemKind.Ingredient;
            bool active = item.Room == roomId && sr.sprite && roomInventory90.Owns(item.Id, devActive);
            if (book) active &= item.Id == selectedBook && HasSlot(3) && furniture[3] && furniture[3].gameObject.activeSelf;
            else if (!ingredient) active &= roomInventory90.IsEquipped(item.Id, devActive);
            sr.gameObject.SetActive(active); if (!active) continue;
            Vector3 position; float height, maxWidth = 3f;
            if (book) {
                Bounds shelf = furniture[3].bounds;
                height = shelf.size.y * .23f; maxWidth = shelf.size.x * .45f;
                int selectedShelf = RenderedVariant(3);
                float shelfSurface = selectedShelf == 5 ? .40f : selectedShelf == 4 || ActiveItem(3) == 7 ? .41f : .42f;
                position = new Vector3(shelf.center.x, shelf.min.y + shelf.size.y * shelfSurface, -.12f);
            } else if (ingredient) {
                int k = IngredientOrdinalPolish(item.Id);
                // Fifteen separate positions: eight upper, seven lower.
                height = bg.bounds.size.y * .048f; maxWidth = bg.bounds.size.x * .024f;
                position = RoomAnchor90(.120f + (k % 8) * .027f, k < 8 ? .791f : .675f, -.04f);
                sr.sortingOrder=2;
            } else {
                height = .62f; position = RoomAnchor90(.645f, .482f, -.10f);
                if(item.Room==2) { maxWidth=bg.bounds.size.x*.056f; sr.sortingOrder=3; }
                switch (item.AssetName) {
                    case "Kitchen_Pan": position = RoomAnchor90(.580f,.482f,-.10f); height = .47f; break;
                    case "Kitchen_Kettle": position = RoomAnchor90(.710f,.482f,-.10f); height = .72f; break;
                    case "Kitchen_Tableware": position = RoomAnchor90(.775f,.482f,-.10f); height = .48f; break;
                    case "Kitchen_Pitcher": position = RoomAnchor90(.840f,.482f,-.10f); height = .76f; break;
                    case "Kitchen_Apron": position = RoomAnchor90(.460f,.555f,-.04f); height = 1.25f; maxWidth = bg.bounds.size.x*.046f; sr.sortingOrder=-1; break;
                    case "Kitchen_CuttingBoard": position = RoomAnchor90(.645f,.482f,-.10f); height = .43f; break;
                    case "Kitchen_SpoonJar": position = RoomAnchor90(.515f,.482f,-.10f); height = .66f; break;
                    case "Bedroom_Wardrobe": position = new Vector3(-half * .64f, -2.44f, 0); height = 4.55f; maxWidth = half * .62f; break;
                    case "Bedroom_Lamp": position = new Vector3(half * .02f, -2.35f, 0); height = 1.25f; break;
                    case "Cinema_Sofa": position = new Vector3(-half * .45f, -2.80f, 0); height = 2.20f; maxWidth = half * .70f; break;
                    case "Cinema_Screen": position = new Vector3(half * .40f, -.55f, 0); height = 3.90f; maxWidth = half * .84f; break;
                    case "Cinema_SnackTable": position = new Vector3(half * .10f, -2.95f, 0); height = 1.50f; maxWidth = half * .28f; break;
                }
            }
            OverrideItemLayoutPolish(item,ref position,ref height,ref maxWidth,sr);
            Vector3 size = sr.sprite.bounds.size;
            float scale = Mathf.Min(height / Mathf.Max(.001f, size.y), maxWidth / Mathf.Max(.001f, size.x));
            sr.transform.SetPositionAndRotation(position, Quaternion.identity); sr.transform.localScale = new Vector3(scale, scale, 1);
        }
        if (carried && selectedBook != null) {
            int index = PaytakRoomInventory.IndexOf(selectedBook);
            if (index >= 0 && index<roomSprites90.Length && roomSprites90[index]) carried.sprite = roomSprites90[index];
        }
        if (stepStoolRenderer90 && stepStoolSprite90) {
            bool visible = roomId == 2 && string.IsNullOrEmpty(pendingRecipe90) && string.IsNullOrEmpty(activeRecipe90) && (routine == Routine.ToKitchen || routine == Routine.Cooking || routine==Routine.CookingDone || routine==Routine.Descending);
            stepStoolRenderer90.gameObject.SetActive(visible);
            if (visible) {
                float height = Mathf.Max(.15f, DesiredCookingFeetYPolish - StepBaseY90) / StoolTopFractionPolish;
                float scale = height / Mathf.Max(.001f,stepStoolSprite90.bounds.size.y);
                stepStoolRenderer90.transform.localScale = new Vector3(scale, scale, 1);
                stepStoolRenderer90.transform.position = new Vector3(CounterX90(cookingKind90), StepBaseY90, -.18f);
                stepStoolRenderer90.sortingOrder=5;
            }
        }
        RefreshPolishFurniture();
    }
    Vector2 CurrentSeat90 {
        get {
            int variant = RenderedVariant(0);
            return variant == 2 ? lavenderChairSeat90 + lavenderChairSeatOffset90
                : variant == 1 || (variant < 0 && ActiveItem(0) == 6) ? creamChairSeat90 + creamChairSeatOffset90
                : chairSeat90 + forestChairSeatOffset90;
        }
    }
    float SeatX90 => furniture[0] && furniture[0].sprite ? furniture[0].bounds.min.x + furniture[0].bounds.size.x * Mathf.Clamp01(CurrentSeat90.x) : playerX;
    float SeatY90 => furniture[0] && furniture[0].sprite ? furniture[0].bounds.min.y + furniture[0].bounds.size.y * Mathf.Clamp01(CurrentSeat90.y) : FloorY;
    float StepBaseY90 => FloorY;
    float CookingFeetY90 => !string.IsNullOrEmpty(activeRecipe90) ? FloorY : stepStoolRenderer90 && stepStoolRenderer90.sprite && stepStoolRenderer90.gameObject.activeSelf
        ? stepStoolRenderer90.bounds.min.y + stepStoolRenderer90.bounds.size.y*StoolTopFractionPolish : DesiredCookingFeetYPolish;
    Vector3 RoomAnchor90(float x,float y,float z=0) {
        if(!bg || !bg.sprite) return new Vector3(0,FloorY,z);
        Bounds b=bg.bounds;
        return new Vector3(b.min.x+b.size.x*x,b.min.y+b.size.y*y,z);
    }
    static T At90<T>(T[] values,int index) => values!=null && index>=0 && index<values.Length ? values[index] : default(T);
    Sprite SafeFrame90(Sprite[] frames,int index) { Sprite frame=At90(frames,index); return frame?frame:idle; }
    void TickVisual90(bool moving)
    {
        if (!ready90 || !rabbit || !actor) return;
        if (turningPage) turningPage.gameObject.SetActive(false); // The new drawings contain the turning page.
        bool preparing = routine == Routine.Cooking && !KitchenCutawayActiveFix5;
        if (furniture[16]) furniture[16].enabled = !(preparing && cookingKind90 == "stir");
        if (furniture[17]) furniture[17].enabled = !(preparing && cookingKind90 == "tea");
        if (roomObjects90[14]) roomObjects90[14].enabled = !(preparing && cookingKind90 == "chop");
        if (cozyAnimation90) {
            string state = routine==Routine.ToDining && moving?"carry":routine == Routine.Cooking ? (cookingKind90 == "tea" ? "brew" : cookingKind90) : routine == Routine.Reading ? "reading" : routine==Routine.Drinking?"tea":routine==Routine.Eating?"eat":routine==Routine.Watching && HasCinemaSnackPolish?"cinema":"";
            if(KitchenCutawayActiveFix5 || (SeparateMealFix5&&(routine==Routine.ToDining||routine==Routine.Eating||routine==Routine.Happy||routine==Routine.CookingDone||routine==Routine.Descending)))state="";
            float height = routine==Routine.Eating?DiningCharacterHeightPolish:routine==Routine.Watching?CinemaCharacterHeightPolish:roomId == 2 ? baseCharacterHeight90 * characterSizeMultiplier90
                : CanSit ? furniture[0].bounds.size.y * .61f * characterSizeMultiplier90 : 0;
            cozyAnimation90.SetState(state, height);
        }
        if (atmosphere90) {
            atmosphere90.duckForVideo = VideoBusy;
            if (!moving && routine == Routine.Cooking && routineTimer >= nextFoley90) {
                string group = PaytakRoomInventory.CookingGroup(activeRecipe90);
                string sound = group == "chop" ? "chop" : group == "pour" ? "tea" : "stir";
                atmosphere90.Pulse(sound); nextFoley90 = routineTimer + (sound == "chop" ? .65f : 1.60f);
            }
        }
    }
    void Cleanup90()
    {
        foreach (var sprite in roomSprites90) if (sprite) Destroy(sprite);
        if (stepStoolSprite90) Destroy(stepStoolSprite90);
    }
    void Place90(SpriteRenderer sr, float x, float y, float height, float maxWidth, int order, float z=0) {
        if(!sr || !sr.sprite) return;
        Vector3 size=sr.sprite.bounds.size;
        float scale=Mathf.Min(height/Mathf.Max(.001f,size.y),maxWidth/Mathf.Max(.001f,size.x));
        sr.transform.localScale=new Vector3(scale,scale,1);
        sr.transform.position=RoomAnchor90(x,y,z);
        sr.sortingOrder=order;
    }
    void AlignLegacy90(int index, SpriteRenderer renderer, float half)
    {
        if (!cozy90Enabled || !renderer || !renderer.sprite || !bg || !bg.sprite) return;
        float width=bg.bounds.size.x, height=bg.bounds.size.y;
        if(index==4){
            float h=CharacterHeightPolish*1.48f;
            // Final room layout refines this fallback after all furniture has refreshed.
            GroundPlacePolish(renderer,RoomAnchor90(.72f,.5f).x,FloorY,h,width*.28f,-2);
        } else if (index == 15) {
            // Freestanding stove fits against the LEFT end of the painted counter.
            // Floor line=.265; cooktop aligns with the counter top around .482.
            Place90(renderer,.400f,.286f,height*.215f,width*.115f,1);
        } else if (index == 16) {
            if(!furniture[15] || !furniture[15].sprite) return;
            Bounds stove=furniture[15].bounds;
            float h=height*.073f;
            Vector3 size=renderer.sprite.bounds.size;
            float scale=Mathf.Min(h/Mathf.Max(.001f,size.y),stove.size.x*.80f/Mathf.Max(.001f,size.x));
            renderer.transform.localScale=new Vector3(scale,scale,1);
            renderer.transform.position=new Vector3(stove.center.x,stove.min.y+stove.size.y*.88f,-.08f);
            renderer.sortingOrder=3;
        } else if (index == 17) {
            Place90(renderer,.704f,.503f,height*.046f,width*.049f,3,-.10f);
        } else if (InSalon) {
            // The rug is behind every item; the floor lamp is at the back wall,
            // and the side table is just in front of the seating line.
            switch(index) {
                case 1: Place90(renderer,.455f,.135f,height*.130f,width*.60f,-4,.04f); break;
                case 10: Place90(renderer,.665f,.267f,height*.265f,width*.095f,-1); break;
                case 11: Place90(renderer,.485f,.216f,height*.145f,width*.120f,2,-.10f); break;
            }
        }
    }
    SpriteRenderer WardrobeRenderer90() {
        int i=PaytakRoomInventory.IndexOf(WardrobeId90);
        return At90(roomObjects90,i);
    }
    bool TryOpenWardrobe90(Vector3 world) {
        if(!cozy90Enabled || !ready90 || roomId!=3) return false;
        var sr=WardrobeRenderer90();
        if(!sr || !sr.sprite || !sr.gameObject.activeInHierarchy || !sr.enabled || !wardrobeCollider90) return false;
        // Touch uses the existing world-space input; only the actual equipped wardrobe can hit.
        Physics2D.SyncTransforms();
        if(!wardrobeCollider90.enabled || !wardrobeCollider90.OverlapPoint((Vector2)world)) return false;
        LeaveActivity(); manualVelocity=velocityDamp=0; panel="Gardırop"; return true;
    }
    void InitWardrobeOutfit90() { }
    void UpdateWardrobeOutfit90(bool moving) { UpdateWardrobePolish(moving); }
    void WardrobePointer90(Vector2 point) { WardrobePointerPolish(point); }
    void DrawWardrobe90() { DrawWardrobePolish(); }
    bool KitchenEffects90()
    {
        if (!ready90 || !cozy || !actor) return false;
        if(roomId==1 && salonCupPolish && salonCupPolish.gameObject.activeSelf) {
            Bounds b=salonCupPolish.bounds;
            cozy.Kitchen(false,Vector3.zero,true,new Vector3(b.center.x,b.min.y+b.size.y*.82f,-.2f),false,0);return true;
        }
        if(KitchenCutawayActiveFix5){cozy.Kitchen(false,Vector3.zero,false,Vector3.zero,false,0);return true;}
        bool cooking = roomId == 2 && routine == Routine.Cooking;
        bool pot = roomId == 2 && furniture[16] && furniture[16].gameObject.activeSelf;
        bool cup = roomId == 2 && furniture[17] && furniture[17].gameObject.activeSelf;
        Vector3 potPosition = pot ? furniture[16].bounds.center : Vector3.zero;
        Vector3 cupPosition = cup ? furniture[17].bounds.center : Vector3.zero;
        if (pot) potPosition.y = furniture[16].bounds.min.y + furniture[16].bounds.size.y * .70f;
        if (cup) cupPosition.y = furniture[17].bounds.min.y + furniture[17].bounds.size.y * .82f;
        if (cooking && cookingKind90 == "stir") {
            pot = true; potPosition = actor.position + Vector3.up * (baseCharacterHeight90 * characterSizeMultiplier90 * .29f);
        }
        if (cooking && cookingKind90 == "tea") {
            cup = true; cupPosition = actor.position + Vector3.up * (baseCharacterHeight90 * characterSizeMultiplier90 * .45f);
        }
        // The spoon is already drawn into the cel frames. Only steam is added.
        cozy.Kitchen(pot, potPosition, cup, cupPosition, false, routineTimer);
        return true;
    }
}
