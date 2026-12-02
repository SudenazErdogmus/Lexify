using System;
using System.Collections.Generic;
using UnityEngine;

public enum RoomItemKind { Equipment, Ingredient, Recipe }

/// <summary>
/// Additional room items use stable string IDs instead of extending the legacy
/// 18-bit furniture mask. Legacy purchases are read as aliases, never rewritten.
/// Gold remains owned by PaytakWorld2DController.
/// </summary>
public sealed class PaytakRoomInventory
{
    public const string SaveKey = "PaytakWorld.RoomInventory.v1";
    public const int MaximumStock = 999;
    public const int LegacyCatalogCount = 42;
    public const string OutfitSlot = "wardrobe.outfit";
    public const string DefaultOutfitId = "wardrobe.outfit.default";
    public static readonly string[] OutfitIds =
    {
        DefaultOutfitId, "wardrobe.outfit.apron", "wardrobe.outfit.raincoat",
        "wardrobe.outfit.beaniescarf", "wardrobe.outfit.flowerhat", "wardrobe.outfit.knitsweater",
        "wardrobe.outfit.pajamas", "wardrobe.outfit.glassesvest", "wardrobe.outfit.starcape",
        "wardrobe.outfit.cinemahat"
    };

    public sealed class Ingredient
    {
        public readonly string Id;
        public readonly int Count;
        public Ingredient(string id, int count = 1) { Id = "kitchen.ingredient." + id; Count = count; }
    }

    public sealed class Item
    {
        public readonly string Id, Name, AssetName, Slot, Activity, OwnershipAlias;
        public readonly int Room, SubTab, Price, LegacyIndex;
        public readonly bool OwnedByDefault;
        public readonly RoomItemKind Kind;
        public readonly Ingredient[] Ingredients;
        public readonly string[] RequiredTools;

        public Item(string id, string name, int room, int tab, RoomItemKind kind,
            int price, string assetName, string slot = "", int legacyIndex = -1,
            string activity = "", Ingredient[] ingredients = null, string[] tools = null,
            string ownershipAlias = "", bool ownedByDefault = false)
        {
            Id = id; Name = name; Room = room; SubTab = tab; Kind = kind;
            Price = price; AssetName = assetName; Slot = slot; LegacyIndex = legacyIndex;
            Activity = activity; Ingredients = ingredients ?? new Ingredient[0];
            RequiredTools = tools ?? new string[0];
            OwnershipAlias = ownershipAlias ?? ""; OwnedByDefault = ownedByDefault;
        }
    }

    static Item Tool(string id, string name, int price, string asset, int legacy = -1, string ownershipAlias = "")
    {
        return new Item("kitchen.tool." + id, name, 2, 0, RoomItemKind.Equipment,
            price, "Kitchen_" + asset, "kitchen." + id, legacy, ownershipAlias: ownershipAlias);
    }
    static Item Food(string id, string name, int price, string asset)
    {
        return new Item("kitchen.ingredient." + id, name, 2, 1, RoomItemKind.Ingredient,
            price, "Ingredient_" + asset);
    }
    static Item Recipe(string id, string name, int price, string asset, string activity,
        Ingredient[] ingredients, params string[] tools)
    {
        for (int i = 0; i < tools.Length; i++) tools[i] = "kitchen.tool." + tools[i];
        return new Item("kitchen.recipe." + id, name, 2, 2, RoomItemKind.Recipe,
            price, "Recipe_" + asset, activity: activity, ingredients: ingredients, tools: tools);
    }
    static Item Outfit(string id, string name, int price, string asset, string alias = "", bool starter = false)
    {
        return new Item("wardrobe.outfit." + id, name, 3, 0, RoomItemKind.Equipment,
            price, "Outfit_" + asset, OutfitSlot, ownershipAlias: alias, ownedByDefault: starter);
    }

    // Art arrays use this order. Existing IDs must remain stable when adding items.
    public static readonly Item[] Catalog =
    {
        new Item("library.book.forest", "Orman masalları", 1, 1, RoomItemKind.Equipment, 10, "Library_Book_Forest", "library.book", 13),
        new Item("library.book.cream", "Sakin günler", 1, 1, RoomItemKind.Equipment, 15, "Library_Book_Cream", "library.book", 14),
        new Item("library.book.lavender", "Lavanta akşamları", 1, 1, RoomItemKind.Equipment, 18, "Library_Book_Lavender", "library.book"),
        new Item("library.book.amber", "Kehribar defter", 1, 1, RoomItemKind.Equipment, 20, "Library_Book_Amber", "library.book"),
        new Item("library.book.blue", "Yağmur hikâyeleri", 1, 1, RoomItemKind.Equipment, 22, "Library_Book_Blue", "library.book"),
        new Item("library.book.rose", "Pembe düşler", 1, 1, RoomItemKind.Equipment, 25, "Library_Book_Rose", "library.book"),
        Tool("stove", "Ocak", 35, "Stove", 15),
        Tool("pot", "Çorba tenceresi", 20, "Pot", 16),
        Tool("pan", "Tava", 22, "Pan"),
        Tool("kettle", "Çaydanlık", 24, "Kettle"),
        Tool("tableware", "Tabak-çanak seti", 18, "Tableware"),
        Tool("pitcher", "Sürahi ve bardak", 16, "Pitcher"),
        Tool("cup", "Çay fincanı", 12, "Cup", 17),
        Tool("apron", "Mutfak önlüğü", 20, "Apron", ownershipAlias: "wardrobe.outfit.apron"),
        Tool("cuttingboard", "Kesme tahtası ve bıçak", 18, "CuttingBoard"),
        Tool("spoonjar", "Tahta kaşık kavanozu", 15, "SpoonJar"),
        Food("carrot", "Havuç", 3, "Carrot"),
        Food("greens", "Domates ve yeşillik", 4, "Greens"),
        Food("fruit", "Meyve sepeti", 5, "Fruit"),
        Food("tea", "Bitki çayı", 3, "Tea"),
        Food("honey", "Bal", 5, "Honey"),
        Food("milk", "Süt", 3, "Milk"),
        Food("flour", "Un", 3, "Flour"),
        Food("eggs", "Yumurta", 4, "Eggs"),
        Food("herbs", "Taze baharatlar", 3, "Herbs"),
        Food("berries", "Orman meyveleri", 5, "Berries"),
        Recipe("soup", "Havuç Çorbası", 25, "Soup", "stir", new[] { new Ingredient("carrot"), new Ingredient("herbs") }, "stove", "pot"),
        Recipe("tea", "Kuşburnu Çayı", 20, "Tea", "tea", new[] { new Ingredient("tea") }, "stove", "kettle", "cup"),
        Recipe("salad", "Çoban Salatası", 20, "Salad", "chop", new[] { new Ingredient("greens"), new Ingredient("herbs") }, "cuttingboard", "tableware"),
        Recipe("pancakes", "Ballı Krep", 35, "Pancakes", "stir", new[] { new Ingredient("flour"), new Ingredient("eggs"), new Ingredient("honey") }, "stove", "pan"),
        Recipe("tart", "Meyveli Tart", 40, "Tart", "chop", new[] { new Ingredient("flour"), new Ingredient("fruit"), new Ingredient("milk") }, "stove", "tableware"),
        Recipe("stew", "Sebze Güveç", 35, "Stew", "stir", new[] { new Ingredient("carrot"), new Ingredient("greens"), new Ingredient("herbs") }, "stove", "pot"),
        Recipe("honeymilk", "Ballı Süt", 25, "HoneyMilk", "tea", new[] { new Ingredient("honey"), new Ingredient("milk") }, "stove", "pot", "cup"),
        Recipe("roastcarrot", "Fırın Havuç", 30, "RoastCarrot", "chop", new[] { new Ingredient("carrot"), new Ingredient("herbs") }, "stove", "tableware"),
        Recipe("omelet", "Omlet", 30, "Omelet", "stir", new[] { new Ingredient("eggs"), new Ingredient("milk") }, "stove", "pan"),
        Recipe("fruitplate", "Meyve Tabağı", 20, "FruitPlate", "chop", new[] { new Ingredient("fruit"), new Ingredient("berries") }, "cuttingboard", "tableware"),
        new Item("bedroom.bed.music", "Müzik notalı yatak", 3, 0, RoomItemKind.Equipment, 90, "Bedroom_Bed", "bedroom.bed", 4),
        new Item("bedroom.wardrobe", "Ahşap gardırop", 3, 0, RoomItemKind.Equipment, 65, "Bedroom_Wardrobe", "bedroom.wardrobe"),
        new Item("bedroom.lamp", "Başucu abajuru", 3, 0, RoomItemKind.Equipment, 25, "Bedroom_Lamp", "bedroom.lamp"),
        new Item("cinema.sofa", "İkili sinema koltuğu", 4, 0, RoomItemKind.Equipment, 80, "Cinema_Sofa", "cinema.sofa"),
        new Item("cinema.screen", "Sinema perdesi", 4, 0, RoomItemKind.Equipment, 100, "Cinema_Screen", "cinema.screen"),
        new Item("cinema.snacktable", "Atıştırmalık masası", 4, 0, RoomItemKind.Equipment, 35, "Cinema_SnackTable", "cinema.snacktable"),

        // Final Polish is append-only: original indices 0..41 and save IDs remain unchanged.
        Tool("diningset", "Yemek masası ve sandalye", 55, "DiningSet"),
        Tool("toaster", "Ahşap detaylı tost makinesi", 32, "Toaster"),
        Tool("sinkcaddy", "Lavabo düzenleyicisi", 18, "SinkCaddy"),
        Tool("ovenmitts", "Ekose fırın eldivenleri", 16, "OvenMitts"),
        Tool("breadbasket", "Hasır ekmek sepeti", 22, "BreadBasket"),
        Food("cheese", "Köy peyniri", 4, "Cheese"),
        Food("mushrooms", "Taze mantarlar", 4, "Mushrooms"),
        Food("oats", "Yulaf", 3, "Oats"),
        Food("lemon", "Limon", 3, "Lemon"),
        Food("cocoa", "Kakao", 5, "Cocoa"),
        Recipe("mushroomsoup", "Mantar Çorbası", 35, "MushroomSoup", "stir", new[] { new Ingredient("mushrooms"), new Ingredient("milk"), new Ingredient("herbs") }, "stove", "pot"),
        Recipe("oatmeal", "Ballı Yulaf", 25, "Oatmeal", "stir", new[] { new Ingredient("oats"), new Ingredient("milk"), new Ingredient("honey") }, "stove", "pot"),
        Recipe("lemontea", "Çay", 25, "LemonTea", "tea", new[] { new Ingredient("tea"), new Ingredient("lemon") }, "stove", "kettle", "cup"),
        Recipe("cheesetoast", "Peynirli Tost", 30, "CheeseToast", "chop", new[] { new Ingredient("flour"), new Ingredient("cheese") }, "toaster", "cuttingboard"),
        Recipe("hotcocoa", "Sıcak Kakao", 30, "HotCocoa", "tea", new[] { new Ingredient("cocoa"), new Ingredient("milk") }, "stove", "pot", "cup"),
        new Item("bedroom.nightstand", "Ahşap başucu komodini", 3, 0, RoomItemKind.Equipment, 35, "Bedroom_Nightstand", "bedroom.nightstand"),
        new Item("bedroom.moonrug", "Ay ışığı halısı", 3, 0, RoomItemKind.Equipment, 28, "Bedroom_MoonRug", "bedroom.moonrug"),
        Outfit("default", "Günlük Paytak tasması", 0, "Default", starter: true),
        Outfit("apron", "Mutfak önlüğü", 20, "Apron", "kitchen.tool.apron"),
        Outfit("raincoat", "Sarı yağmurluk", 45, "Raincoat"),
        Outfit("beaniescarf", "Kırmızı bere ve atkı", 35, "BeanieScarf"),
        Outfit("flowerhat", "Çiçekli hasır şapka", 32, "FlowerHat"),
        Outfit("knitsweater", "Cozy örgü kazak", 40, "KnitSweater"),
        Outfit("pajamas", "Yıldızlı pijama takımı", 38, "Pajamas"),
        Outfit("glassesvest", "Kütüphaneci gözlüğü ve yelek", 42, "GlassesVest"),
        Outfit("starcape", "Yıldızlı pelerin", 48, "StarCape"),
        Outfit("cinemahat", "Sinema kurdelesi ve şapkası", 36, "CinemaHat"),
        new Item("cinema.blanket", "Rengârenk sinema battaniyesi", 4, 0, RoomItemKind.Equipment, 32, "Cinema_Blanket", "cinema.blanket"),
        new Item("cinema.popcornmachine", "Nostaljik patlamış mısır makinesi", 4, 0, RoomItemKind.Equipment, 65, "Cinema_PopcornMachine", "cinema.popcornmachine"),
        new Item("cinema.popcornbowl", "Patlamış mısır kâsesi", 4, 0, RoomItemKind.Equipment, 15, "Cinema_PopcornBowl", "cinema.popcornbowl"),
        new Item("cinema.cushions", "Renkli sinema minderleri", 4, 0, RoomItemKind.Equipment, 24, "Cinema_Cushions", "cinema.cushions"),
        new Item("cinema.posterforest", "Orman macerası posteri", 4, 0, RoomItemKind.Equipment, 18, "Cinema_PosterForest", "cinema.posterforest"),
        new Item("cinema.postermoon", "Ay yolculuğu posteri", 4, 0, RoomItemKind.Equipment, 18, "Cinema_PosterMoon", "cinema.postermoon"),
        new Item("cinema.fairylights", "Sıcak peri ışıkları", 4, 0, RoomItemKind.Equipment, 26, "Cinema_FairyLights", "cinema.fairylights"),
        new Item("cinema.speakers", "Ahşap hoparlör çifti", 4, 0, RoomItemKind.Equipment, 45, "Cinema_Speakers", "cinema.speakers"),
        new Item("cinema.projector", "Eski film projektörü", 4, 0, RoomItemKind.Equipment, 55, "Cinema_Projector", "cinema.projector"),
        new Item("cinema.ticketbox", "Hatıra bilet kutusu", 4, 0, RoomItemKind.Equipment, 14, "Cinema_TicketBox", "cinema.ticketbox"),
        new Item("cinema.carrotclock", "Havuç biçimli duvar saati", 4, 0, RoomItemKind.Equipment, 22, "Cinema_CarrotClock", "cinema.carrotclock"),
        new Item("cinema.throwrug", "Örgü sinema halısı", 4, 0, RoomItemKind.Equipment, 30, "Cinema_ThrowRug", "cinema.throwrug")
    };

    // Public recipe order. Stable IDs and the legacy Catalog positions above are
    // intentionally unchanged: saved unlocks and serialized art arrays use them.
    public static readonly string[] RecipeIds =
    {
        "kitchen.recipe.soup", "kitchen.recipe.stew", "kitchen.recipe.tea",
        "kitchen.recipe.lemontea", "kitchen.recipe.honeymilk", "kitchen.recipe.hotcocoa",
        "kitchen.recipe.salad", "kitchen.recipe.tart", "kitchen.recipe.fruitplate",
        "kitchen.recipe.omelet", "kitchen.recipe.cheesetoast", "kitchen.recipe.roastcarrot"
    };

    // Retired definitions are retained only to round-trip older save files.
    // They cannot be listed, purchased or prepared, including in DEV mode.
    public static bool IsAvailable(Item item)
    {
        if (item == null) return false;
        return item.Id != "kitchen.recipe.pancakes" &&
               item.Id != "kitchen.recipe.mushroomsoup" &&
               item.Id != "kitchen.recipe.oatmeal";
    }

    /// <summary>
    /// Stable animation routing uses recipe IDs, never localized labels or
    /// broad activity names. Omelet, toast and roast therefore have dedicated
    /// sequences even though older saves originally grouped them with soup.
    /// </summary>
    public static string CookingGroup(string recipeId)
    {
        switch (recipeId)
        {
            case "kitchen.recipe.soup":
            case "kitchen.recipe.stew": return "stir";
            case "kitchen.recipe.tea":
            case "kitchen.recipe.lemontea":
            case "kitchen.recipe.honeymilk":
            case "kitchen.recipe.hotcocoa": return "pour";
            case "kitchen.recipe.salad":
            case "kitchen.recipe.tart":
            case "kitchen.recipe.fruitplate": return "chop";
            case "kitchen.recipe.omelet": return "omelet";
            case "kitchen.recipe.cheesetoast": return "toast";
            case "kitchen.recipe.roastcarrot": return "roast";
            default: return "";
        }
    }

    public static bool IsOutfit(Item item)
    {
        return item != null && item.Kind == RoomItemKind.Equipment && item.Slot == OutfitSlot;
    }
    public static IEnumerable<Item> ShopItems(int room, int subTab)
    {
        if (room == 2 && subTab == 2)
        {
            foreach (string id in RecipeIds)
            {
                Item recipe = Get(id);
                if (IsAvailable(recipe)) yield return recipe;
            }
            yield break;
        }
        foreach (Item item in Catalog)
            if (IsAvailable(item) && item.Room == room && item.SubTab == subTab) yield return item;
    }

    [Serializable] sealed class Entry { public string id; public int quantity; }
    [Serializable] sealed class Selection { public string slot; public string id; }
    [Serializable] sealed class SaveData
    {
        public int version;
        public List<string> owned;
        public List<Entry> stock;
        public List<Selection> equipped;
    }

    readonly HashSet<string> purchased = new HashSet<string>(StringComparer.Ordinal);
    readonly Dictionary<string, int> stock = new Dictionary<string, int>(StringComparer.Ordinal);
    readonly Dictionary<string, string> equipped = new Dictionary<string, string>(StringComparer.Ordinal);
    readonly Dictionary<string, string> preview = new Dictionary<string, string>(StringComparer.Ordinal);
    int legacyOwnedMask;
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
    public static int IndexOf(string id)
    {
        for (int i = 0; i < Catalog.Length; i++) if (Catalog[i].Id == id) return i;
        return -1;
    }

    public void Load(int legacyMask)
    {
        legacyOwnedMask = legacyMask;
        loaded = true; CanSave = true; LoadError = "";
        purchased.Clear(); stock.Clear(); equipped.Clear(); preview.Clear();
        string raw = PaytakAccountPrefs.GetString(SaveKey, "");
        if (string.IsNullOrWhiteSpace(raw)) return;
        try
        {
            string trimmed = raw.Trim();
            if (!trimmed.StartsWith("{", StringComparison.Ordinal) || !trimmed.EndsWith("}", StringComparison.Ordinal))
                throw new FormatException("Oda envanteri JSON nesnesi değil.");
            SaveData data = JsonUtility.FromJson<SaveData>(raw);
            if (data == null || data.version != 1 || data.owned == null || data.stock == null || data.equipped == null)
                throw new FormatException("Oda envanterinin sürümü veya alanları geçersiz.");
            foreach (string id in data.owned)
            {
                Item item = Get(id);
                if (item == null || item.Kind == RoomItemKind.Ingredient || !purchased.Add(id))
                    throw new FormatException("Bilinmeyen veya yinelenen satın alım.");
            }
            foreach (Entry entry in data.stock)
            {
                Item item = entry == null ? null : Get(entry.id);
                if (item == null || item.Kind != RoomItemKind.Ingredient || entry.quantity < 0 || entry.quantity > MaximumStock || stock.ContainsKey(entry.id))
                    throw new FormatException("Geçersiz malzeme adedi.");
                stock.Add(entry.id, entry.quantity);
            }
            foreach (Selection selection in data.equipped)
            {
                Item item = selection == null ? null : Get(selection.id);
                if (item == null || item.Kind != RoomItemKind.Equipment || item.Slot != selection.slot ||
                    !NormalOwns(item) || equipped.ContainsKey(selection.slot))
                    throw new FormatException("Geçersiz yerleştirilmiş eşya.");
                equipped.Add(selection.slot, item.Id);
            }
        }
        catch (Exception exception)
        {
            purchased.Clear(); stock.Clear(); equipped.Clear(); CanSave = false;
            LoadError = "Oda envanteri okunamadı; mevcut kayıt korundu.";
            Debug.LogWarning("Paytak: " + LoadError + " " + exception.Message);
        }
    }

    void EnsureLoaded() { if (!loaded) Load(PaytakAccountPrefs.GetInt("PaytakWorld.Furniture.v1", 0)); }
    public void SetLegacyOwnership(int mask) { EnsureLoaded(); legacyOwnedMask = mask; }
    bool NormalOwns(Item item)
    {
        if (DirectlyOwns(item)) return true;
        // The same apron appears in the kitchen and wardrobe. Ownership is
        // shared, selections are separate; buy it once from either location.
        return item != null && !string.IsNullOrEmpty(item.OwnershipAlias) && DirectlyOwns(Get(item.OwnershipAlias));
    }
    bool DirectlyOwns(Item item)
    {
        return item != null && (item.OwnedByDefault || purchased.Contains(item.Id) ||
            (item.LegacyIndex >= 0 && item.LegacyIndex < 18 && (legacyOwnedMask & (1 << item.LegacyIndex)) != 0));
    }
    public bool Owns(string id, bool dev = false)
    {
        EnsureLoaded(); Item item = Get(id);
        return item != null && (dev || (item.Kind == RoomItemKind.Ingredient ? Quantity(id) > 0 : NormalOwns(item)));
    }
    public int Quantity(string id, bool dev = false)
    {
        EnsureLoaded(); Item item = Get(id);
        if (item == null || item.Kind != RoomItemKind.Ingredient) return 0;
        int count;
        return dev ? MaximumStock : stock.TryGetValue(id, out count) ? count : 0;
    }
    public string ActiveId(string slot, bool dev, int preferredLegacyIndex = -1)
    {
        EnsureLoaded();
        if (string.IsNullOrEmpty(slot)) return null;
        string id;
        if (dev && preview.TryGetValue(slot, out id)) return id;
        if (equipped.TryGetValue(slot, out id) && NormalOwns(Get(id))) return id;
        foreach (Item item in Catalog)
            if (item.Slot == slot && item.Kind == RoomItemKind.Equipment && item.LegacyIndex == preferredLegacyIndex && preferredLegacyIndex >= 0 && (dev || NormalOwns(item))) return item.Id;
        foreach (Item item in Catalog)
            if (item.Slot == slot && item.Kind == RoomItemKind.Equipment && (dev || NormalOwns(item))) return item.Id;
        return null;
    }
    public bool IsEquipped(string id, bool dev)
    {
        Item item = Get(id);
        return item != null && item.Kind == RoomItemKind.Equipment && ActiveId(item.Slot, dev) == id;
    }
    public string ActiveOutfitId(bool dev)
    {
        return ActiveId(OutfitSlot, dev) ?? DefaultOutfitId;
    }
    /// <summary>Equip an already-owned outfit; never charges gold or grants ownership.</summary>
    public bool TryEquipOutfit(string id, bool dev, out string message)
    {
        EnsureLoaded(); message = "";
        Item outfit = Get(id);
        if (!IsOutfit(outfit)) { message = "Kıyafet bulunamadı."; return false; }
        if (!Owns(id, dev)) { message = "Bu kıyafeti önce mağazadan almalısın."; return false; }
        if (dev) { preview[OutfitSlot] = id; message = outfit.Name + " — DEV denemesi."; return true; }
        if (!CanSave) { message = LoadError; return false; }
        SaveData before = Capture();
        bool hadSave = PaytakAccountPrefs.HasKey(SaveKey);
        string previousSave = PaytakAccountPrefs.GetString(SaveKey, "");
        try
        {
            equipped[OutfitSlot] = id;
            Save(true);
            message = outfit.Name + " giyildi.";
            return true;
        }
        catch (Exception exception)
        {
            RestoreMemory(before);
            try
            {
                if (hadSave) PaytakAccountPrefs.SetString(SaveKey, previousSave); else PaytakAccountPrefs.DeleteKey(SaveKey);
                PaytakAccountPrefs.Save();
            }
            catch (Exception rollback) { Debug.LogWarning("Paytak kıyafet geri alma: " + rollback.Message); }
            message = "Kıyafet seçimi kaydedilemedi; önceki seçim korundu. " + exception.Message;
            return false;
        }
    }
    public void ClearPreview() { preview.Clear(); }

    /// <summary>
    /// On true, subtract charged from the controller's gold then immediately call
    /// its existing SaveEconomy(). The inventory SetString and gold SetInt are
    /// flushed together by that call. Do not call this on every animation loop.
    /// DEV never mutates the normal inventory or PaytakAccountPrefs.
    /// </summary>
    public bool TryBuyOrEquip(string id, int currentGold, bool dev, out int charged, out string message)
    {
        EnsureLoaded(); charged = 0; message = "";
        Item item = Get(id);
        if (item == null) { message = "Ürün bulunamadı."; return false; }
        if (!IsAvailable(item)) { message = "Bu tarif artık tarif kitabında yer almıyor."; return false; }
        if (dev)
        {
            if (item.Kind == RoomItemKind.Equipment) preview[item.Slot] = item.Id;
            message = item.Name + " — ücretsiz DEV denemesi.";
            return true;
        }
        if (!CanSave) { message = LoadError; return false; }
        bool alreadyOwned = item.Kind != RoomItemKind.Ingredient && NormalOwns(item);
        int cost = alreadyOwned ? 0 : item.Price;
        if (currentGold < cost) { message = (cost - Math.Max(0, currentGold)) + " altın daha gerekiyor."; return false; }
        if (item.Kind == RoomItemKind.Ingredient && Quantity(item.Id) >= MaximumStock)
        { message = "Bu malzemeden en fazla " + MaximumStock + " paket saklanabilir."; return false; }
        SaveData before = Capture();
        bool hadSave = PaytakAccountPrefs.HasKey(SaveKey);
        string previousSave = PaytakAccountPrefs.GetString(SaveKey, "");
        try
        {
            if (item.Kind == RoomItemKind.Ingredient) stock[item.Id] = Quantity(item.Id) + 1;
            else
            {
                if (!alreadyOwned) purchased.Add(item.Id);
                if (item.Kind == RoomItemKind.Equipment) equipped[item.Slot] = item.Id;
            }
            Save(false);
            charged = cost;
            message = item.Kind == RoomItemKind.Ingredient ? item.Name + " +1 paket alındı."
                : item.Kind == RoomItemKind.Recipe ? item.Name + " tarifi açıldı." : item.Name + " yerleştirildi.";
            return true;
        }
        catch (Exception exception)
        {
            RestoreMemory(before);
            try
            {
                if (hadSave) PaytakAccountPrefs.SetString(SaveKey, previousSave); else PaytakAccountPrefs.DeleteKey(SaveKey);
            }
            catch (Exception rollback) { Debug.LogWarning("Paytak satın alım geri alma: " + rollback.Message); }
            message = "Satın alım kaydedilemedi; altın harcanmadı. " + exception.Message;
            return false;
        }
    }

    public bool CanPrepare(string id, bool dev, out string message)
    {
        EnsureLoaded(); message = "";
        Item recipe = Get(id);
        if (recipe == null || recipe.Kind != RoomItemKind.Recipe) { message = "Tarif bulunamadı."; return false; }
        if (!IsAvailable(recipe)) { message = "Bu tarif artık tarif kitabında yer almıyor."; return false; }
        if (dev) return true;
        if (!CanSave) { message = LoadError; return false; }
        if (!NormalOwns(recipe)) { message = "Önce bu tarifi altınla açmalısın."; return false; }
        foreach (string toolId in recipe.RequiredTools)
        {
            Item tool = Get(toolId);
            if (tool == null || tool.Kind != RoomItemKind.Equipment) { message = "Tarifin araç tanımı eksik."; return false; }
            if (!Owns(toolId)) { message = "Gerekli araç: " + tool.Name; return false; }
        }
        foreach (Ingredient ingredient in recipe.Ingredients)
        {
            Item food = ingredient == null ? null : Get(ingredient.Id);
            if (food == null || food.Kind != RoomItemKind.Ingredient || ingredient.Count <= 0)
            { message = "Tarifin malzeme tanımı eksik."; return false; }
            if (Quantity(ingredient.Id) < ingredient.Count)
            { message = "Eksik malzeme: " + food.Name + " ×" + ingredient.Count; return false; }
        }
        return true;
    }

    /// <summary>
    /// Call exactly once, when Paytak reaches the preparation point. Subsequent
    /// 4–5 second visual loops do not consume anything. A canceled walk is free.
    /// </summary>
    public bool TryPrepare(string id, bool dev, out string message)
    {
        if (!CanPrepare(id, dev, out message)) return false;
        Item recipe = Get(id);
        if (dev) { message = recipe.Name + " hazırlanıyor — DEV."; return true; }
        SaveData before = Capture();
        bool hadKey = PaytakAccountPrefs.HasKey(SaveKey);
        string oldValue = PaytakAccountPrefs.GetString(SaveKey, "");
        try
        {
            foreach (Ingredient ingredient in recipe.Ingredients) stock[ingredient.Id] = Quantity(ingredient.Id) - ingredient.Count;
            Save(true);
            message = recipe.Name + " hazırlanıyor. Malzemeler bir kez kullanıldı.";
            return true;
        }
        catch (Exception exception)
        {
            RestoreMemory(before);
            try
            {
                if (hadKey) PaytakAccountPrefs.SetString(SaveKey, oldValue); else PaytakAccountPrefs.DeleteKey(SaveKey);
                PaytakAccountPrefs.Save();
            }
            catch (Exception rollback) { Debug.LogWarning("Paytak malzeme geri alma: " + rollback.Message); }
            message = "Malzemeler kaydedilemedi; hazırlama başlatılmadı. " + exception.Message;
            return false;
        }
    }
    public static string Requirements(Item recipe)
    {
        if (recipe == null || recipe.Kind != RoomItemKind.Recipe) return "";
        var parts = new List<string>();
        foreach (Ingredient ingredient in recipe.Ingredients)
        { Item item = Get(ingredient.Id); if (item != null) parts.Add(item.Name + " ×" + ingredient.Count); }
        return string.Join(", ", parts.ToArray());
    }

    SaveData Capture()
    {
        var data = new SaveData { version = 1, owned = new List<string>(), stock = new List<Entry>(), equipped = new List<Selection>() };
        foreach (Item item in Catalog)
        {
            if (purchased.Contains(item.Id)) data.owned.Add(item.Id);
            int count;
            if (stock.TryGetValue(item.Id, out count)) data.stock.Add(new Entry { id = item.Id, quantity = count });
            string active;
            if (item.Kind == RoomItemKind.Equipment && equipped.TryGetValue(item.Slot, out active) && active == item.Id)
                data.equipped.Add(new Selection { slot = item.Slot, id = item.Id });
        }
        return data;
    }
    void RestoreMemory(SaveData data)
    {
        purchased.Clear(); stock.Clear(); equipped.Clear();
        foreach (string id in data.owned) purchased.Add(id);
        foreach (Entry entry in data.stock) stock.Add(entry.id, entry.quantity);
        foreach (Selection selection in data.equipped) equipped.Add(selection.slot, selection.id);
    }
    // Replace ownership and stock with a verified server snapshot, keeping valid selections.
    public bool ApplyServerInventory(HashSet<string> ids, PaytakLexifySession.StockEntry[] entries, int legacyMask)
    {
        EnsureLoaded();
        if (!CanSave || ids == null || entries == null) return false;
        var before = Capture(); int previousMask = legacyOwnedMask;
        try
        {
            legacyOwnedMask = legacyMask;
            purchased.Clear(); stock.Clear();
            foreach (var item in Catalog)
                if (item.Kind != RoomItemKind.Ingredient && ids.Contains(item.Id) && !item.OwnedByDefault) purchased.Add(item.Id);
            foreach (var entry in entries)
            {
                var item = Get(entry.id);
                if (item != null && item.Kind == RoomItemKind.Ingredient) stock[entry.id] = entry.quantity;
            }
            foreach (var slot in new List<string>(equipped.Keys))
                if (!NormalOwns(Get(equipped[slot]))) equipped.Remove(slot);
            Save(false); return true;
        }
        catch (Exception) { legacyOwnedMask = previousMask; RestoreMemory(before); return false; }
    }

    void Save(bool flush)
    {
        if (!CanSave) throw new InvalidOperationException(LoadError);
        PaytakAccountPrefs.SetString(SaveKey, JsonUtility.ToJson(Capture()));
        if (flush) PaytakAccountPrefs.Save();
    }
}
