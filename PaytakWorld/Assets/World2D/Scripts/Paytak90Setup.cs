#if UNITY_EDITOR
using System;
using System.Collections.Generic;
using System.IO;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.SceneManagement;

/// <summary>Assigns the new artwork without rebuilding the existing world.</summary>
public static class Paytak90Setup
{
    const string Art = "Assets/World2D/Art/Cozy90s/";
    const string ScenePath = "Assets/World2D/Scenes/Forest2D.unity";
    const string Marker = "Assets/World2D/Paytak90_Install.txt";
    const string SessionKey = "Paytak90.AutoApply.v1";
    static bool configuring;
    struct Imported { public Texture2D texture; public Rect bounds; }
    static readonly Dictionary<string, Imported> cache = new Dictionary<string, Imported>();

    [InitializeOnLoadMethod]
    static void ScheduleApply()
    {
        if (!File.Exists(Marker) || SessionState.GetBool(SessionKey, false)) return;
        EditorApplication.delayCall += AutoApply;
    }
    static void AutoApply()
    {
        if (EditorApplication.isCompiling || EditorApplication.isUpdating) { EditorApplication.delayCall += AutoApply; return; }
        if (EditorApplication.isPlayingOrWillChangePlaymode) return;
        SessionState.SetBool(SessionKey, true);
        Scene scene = SceneManager.GetSceneByPath(ScenePath);
        bool openedHere = !scene.IsValid() || !scene.isLoaded;
        if (openedHere && !File.Exists(ScenePath)) {
            Debug.LogWarning("Paytak 90s: Forest2D sahnesi farklı konumda. Sahneni açıp Paytak World > Apply 90s Cozy Update seç."); return;
        }
        if (openedHere) scene = EditorSceneManager.OpenScene(ScenePath, OpenSceneMode.Additive);
        try {
            var controller = FindController(scene);
            if (!controller) { Debug.LogWarning("Paytak 90s: sahnede mevcut controller bulunamadı. Yeni bir dünya oluşturulmadı."); return; }
            if (!controller.cozy90Enabled && Configure(controller)) {
                EditorSceneManager.MarkSceneDirty(scene); EditorSceneManager.SaveScene(scene);
                Debug.Log("PAYTAK 90s HAZIR — görseller ve yeni sekmeler bağlandı. Altın ve oyun kayıtları değişmedi. Play'e bas.");
            }
        } catch (Exception exception) { Debug.LogError("Paytak 90s kurulumu: " + exception.Message); }
        finally { if (openedHere) EditorSceneManager.CloseScene(scene, true); }
    }
    [MenuItem("Paytak World/Apply 90s Cozy Update")]
    public static void Apply()
    {
        if (EditorApplication.isPlayingOrWillChangePlaymode) { Debug.LogWarning("Önce Play modunu durdur."); return; }
        Scene scene = SceneManager.GetActiveScene(); var controller = FindController(scene);
        if (!controller) { Debug.LogError("Forest2D sahneni aç. Bu işlem mevcut Paytak controller'ını günceller."); return; }
        if (!Configure(controller)) return;
        controller.finalPolishConfigured=false;
        PaytakPolishSetup.EnsureConfigured(controller);
        EditorSceneManager.MarkSceneDirty(scene); EditorSceneManager.SaveScene(scene);
        Selection.activeGameObject = controller.gameObject;
        Debug.Log("PAYTAK 90s HAZIR. Inspector'daki video ve ses slotları korunur; yeni PNG'ler bağlandı.");
    }
    static PaytakWorld2DController FindController(Scene scene)
    {
        PaytakWorld2DController found = null;
        foreach (var root in scene.GetRootGameObjects()) foreach (var current in root.GetComponentsInChildren<PaytakWorld2DController>(true)) {
            if (found) throw new InvalidOperationException("Sahnede iki Paytak controller var; otomatik kurulum durdu.");
            found = current;
        }
        return found;
    }
    public static void EnsureConfigured(PaytakWorld2DController controller)
    {
        if (!controller || controller.cozy90Enabled || !File.Exists(Marker)) return;
        try { Configure(controller); }
        catch (Exception exception) { Debug.LogWarning("Paytak 90s referansları tamamlanamadı; mevcut dünya korunuyor. " + exception.Message); }
    }
    static bool Configure(PaytakWorld2DController controller)
    {
        if (configuring) return false;
        configuring = true; cache.Clear();
        try {
            // Validate the whole installation before assigning a partial array.
            var requiredAssets = new List<string> {
                "Forest_Background90", "Home_Background90", "Kitchen_Background90", "Bedroom_Background90", "Cinema_Background90",
                "Paytak_Idle90", "Paytak_Run90", "Paytak_Stand90", "Paytak_Sit90", "Paytak_Read90", "Paytak_Tea90", "Paytak_Chop90", "Paytak_Stir90",
                "Decor_Plant", "Decor_Fireplace", "Decor_Curtains", "Decor_Portrait", "Kitchen_StepStool"
            };
            foreach (var item in PaytakSalonInventory.Catalog) requiredAssets.Add(item.AssetName);
            for(int i=0;i<PaytakRoomInventory.LegacyCatalogCount;i++) requiredAssets.Add(PaytakRoomInventory.Catalog[i].AssetName);
            foreach (string name in requiredAssets) if (!File.Exists(Art + name + ".png")) throw new FileNotFoundException("Paket PNG'si eksik: " + Art + name + ".png");
            // Complete all imports/crop reads before changing scene references.
            foreach (string name in requiredAssets) {
                bool background = name.EndsWith("_Background90", StringComparison.Ordinal);
                bool six = name == "Paytak_Run90" || name == "Paytak_Read90" || name == "Paytak_Tea90" || name == "Paytak_Chop90" || name == "Paytak_Stir90";
                Import(name, !background, six ? 3 : name == "Paytak_Stand90" ? 4 : 1, six ? 2 : 1);
            }
            Undo.RecordObject(controller, "Apply Paytak 90s artwork and shops");
            if (!controller.cozy90Enabled && controller.runTexture)
                controller.baseCharacterHeight90 = Mathf.Clamp(controller.runTexture.height / 2f / 100f * controller.rabbitScale * .76f, 1.8f, 2.65f);
            controller.forestTexture = Import("Forest_Background90", false).texture;
            controller.homeTexture = Import("Home_Background90", false).texture;
            controller.kitchenTexture = Import("Kitchen_Background90", false).texture;
            controller.bedroomTexture = Import("Bedroom_Background90", false).texture;
            controller.cinemaTexture = Import("Cinema_Background90", false).texture;
            Imported idle = Import("Paytak_Idle90"); controller.idleTexture = idle.texture; controller.idleBounds90 = idle.bounds;
            Imported run = Import("Paytak_Run90", true, 3, 2); controller.runTexture = run.texture; controller.runCellBounds90 = run.bounds;
            Imported stand = Import("Paytak_Stand90", true, 4, 1); controller.standTexture = stand.texture; controller.standCellBounds90 = stand.bounds;
            Imported sit = Import("Paytak_Sit90"); controller.sitBounds90 = sit.bounds;
            Imported read = Import("Paytak_Read90", true, 3, 2), tea = Import("Paytak_Tea90", true, 3, 2);
            Imported chop = Import("Paytak_Chop90", true, 3, 2), stir = Import("Paytak_Stir90", true, 3, 2);
            controller.activityTextures = new[] { sit.texture, read.texture, tea.texture };
            Imported step = Import("Kitchen_StepStool"); controller.kitchenStepStool90 = step.texture; controller.stepStoolBounds90 = step.bounds;
            controller.salonVariantTextures = new Texture2D[PaytakSalonInventory.Catalog.Length];
            controller.salonVariantRects = new Rect[controller.salonVariantTextures.Length];
            for (int i = 0; i < controller.salonVariantTextures.Length; i++) {
                Imported result = Import(PaytakSalonInventory.Catalog[i].AssetName);
                controller.salonVariantTextures[i] = result.texture; controller.salonVariantRects[i] = result.bounds;
            }
            controller.roomItemTextures90 = new Texture2D[PaytakRoomInventory.LegacyCatalogCount];
            controller.roomItemBounds90 = new Rect[controller.roomItemTextures90.Length];
            for (int i = 0; i < controller.roomItemTextures90.Length; i++) {
                Imported result = Import(PaytakRoomInventory.Catalog[i].AssetName);
                controller.roomItemTextures90[i] = result.texture; controller.roomItemBounds90[i] = result.bounds;
            }
            string[] legacy = { "Salon_Chair_Forest", "Salon_Rug_Cream", "Decor_Plant", "Salon_Bookshelf_Forest", "Bedroom_Bed", "Decor_Fireplace",
                "Salon_Chair_Cream", "Salon_Bookshelf_Cream", "Decor_Fireplace", "Decor_Curtains", "Salon_FloorLamp_Cream", "Salon_SideTable_Cream", "Decor_Portrait",
                "Library_Book_Forest", "Library_Book_Cream", "Kitchen_Stove", "Kitchen_Pot", "Kitchen_Cup" };
            controller.furnitureTextures = new Texture2D[legacy.Length]; controller.legacyItemBounds90 = new Rect[legacy.Length];
            for (int i = 0; i < legacy.Length; i++) {
                Imported result = Import(legacy[i]); controller.furnitureTextures[i] = result.texture; controller.legacyItemBounds90[i] = result.bounds;
            }
            if (!controller.activityVideo) controller.activityVideo = controller.GetComponent<CozyActivityVideoPlayer>();
            if (!controller.activityVideo) controller.activityVideo = controller.gameObject.AddComponent<CozyActivityVideoPlayer>();
            // Keep every existing VideoClip assignment. Added slots start empty.
            controller.activityVideo.keepRoomVisible = true;
            if (!controller.cozyAnimation90) controller.cozyAnimation90 = controller.GetComponent<PaytakActivityAnimator>();
            if (!controller.cozyAnimation90) controller.cozyAnimation90 = controller.gameObject.AddComponent<PaytakActivityAnimator>();
            controller.cozyAnimation90.reading = Atlas(read); controller.cozyAnimation90.tea = Atlas(tea);
            controller.cozyAnimation90.chopping = Atlas(chop); controller.cozyAnimation90.stirring = Atlas(stir);
            controller.cozyAnimation90.loopSeconds = 4.8f;
            controller.cozyAnimation90.chopping.horizontalCorrections = new[] {0f,12f,24f,0f,12f,24f};
            controller.cozyAnimation90.stirring.horizontalCorrections = new[] {0f,12f,24f,0f,12f,24f};
            controller.cozyAnimation90.tea.horizontalCorrections = new[] {0f,5f,9f,0f,5f,9f};
            if (!controller.atmosphere90) controller.atmosphere90 = controller.GetComponent<PaytakAtmosphere>();
            if (!controller.atmosphere90) controller.atmosphere90 = controller.gameObject.AddComponent<PaytakAtmosphere>();
            // Glass panes only. Window frames and furniture remain dry.
            controller.salonWindows90 = new[] {
                new Rect(0.360646f, 0.657811f, 0.089115f, 0.142402f),
                new Rect(0.462919f, 0.658874f, 0.087919f, 0.140276f),
                new Rect(0.563995f, 0.657811f, 0.087919f, 0.141339f),
                new Rect(0.360048f, 0.495218f, 0.089713f, 0.141339f),
                new Rect(0.463517f, 0.496281f, 0.086722f, 0.139214f),
                new Rect(0.563995f, 0.495218f, 0.087919f, 0.141339f)
            };
            controller.kitchenWindows90 = new[] {
                new Rect(0.184809f, 0.657811f, 0.066388f, 0.114772f),
                new Rect(0.261962f, 0.657811f, 0.064593f, 0.114772f),
                new Rect(0.336722f, 0.657811f, 0.065191f, 0.114772f),
                new Rect(0.185407f, 0.523911f, 0.065191f, 0.113709f),
                new Rect(0.261962f, 0.523911f, 0.064593f, 0.113709f),
                new Rect(0.336722f, 0.523911f, 0.065191f, 0.113709f)
            };
            controller.bedroomWindows90 = new[] {
                new Rect(0.541268f, 0.651435f, 0.087919f, 0.123273f),
                new Rect(0.642344f, 0.651435f, 0.086722f, 0.12221f),
                new Rect(0.741627f, 0.651435f, 0.087919f, 0.123273f),
                new Rect(0.541268f, 0.501594f, 0.087919f, 0.130712f),
                new Rect(0.641746f, 0.501594f, 0.087321f, 0.130712f),
                new Rect(0.741627f, 0.501594f, 0.087321f, 0.130712f)
            };
            controller.cinemaWindows90 = new[] {
                new Rect(0.116029f, 0.633369f, 0.052632f, 0.096706f),
                new Rect(0.179426f, 0.633369f, 0.058014f, 0.095643f),
                new Rect(0.116029f, 0.51966f, 0.05323f, 0.09458f),
                new Rect(0.179426f, 0.51966f, 0.058014f, 0.09458f)
            };
            controller.cozy90Enabled = true;
            EditorUtility.SetDirty(controller); EditorUtility.SetDirty(controller.activityVideo);
            EditorUtility.SetDirty(controller.cozyAnimation90); EditorUtility.SetDirty(controller.atmosphere90);
            return true;
        } finally { cache.Clear(); configuring = false; }
    }
    static PaytakActivityAnimator.Atlas Atlas(Imported value)
    {
        return new PaytakActivityAnimator.Atlas { texture = value.texture, grid = new Vector2Int(3, 2), cellBounds = value.bounds };
    }
    static Imported Import(string name, bool crop = true, int cols = 1, int rows = 1)
    {
        string key = name + ":" + cols + ":" + rows; Imported cached;
        if (cache.TryGetValue(key, out cached)) return cached;
        string path = Art + name + ".png";
        var importer = AssetImporter.GetAtPath(path) as TextureImporter;
        if (!importer) { AssetDatabase.ImportAsset(path, ImportAssetOptions.ForceSynchronousImport); importer = AssetImporter.GetAtPath(path) as TextureImporter; }
        if (!importer) throw new InvalidOperationException("PNG içe aktarılamadı: " + path);
        importer.textureType = TextureImporterType.Default; importer.alphaIsTransparency = crop;
        importer.mipmapEnabled = false; importer.npotScale = TextureImporterNPOTScale.None;
        importer.maxTextureSize = name.StartsWith("Paytak_", StringComparison.Ordinal) ? 4096 : 2048;
        importer.filterMode = FilterMode.Bilinear; importer.wrapMode = TextureWrapMode.Clamp;
        importer.isReadable = crop; importer.textureCompression = TextureImporterCompression.Uncompressed;
        importer.SaveAndReimport();
        Texture2D texture = AssetDatabase.LoadAssetAtPath<Texture2D>(path);
        Rect bounds = new Rect(0, 0, 1, 1);
        try {
            if (crop) {
                Color32[] pixels = texture.GetPixels32();
                int w = texture.width, h = texture.height;
                float cellWidth = w / (float)cols, cellHeight = h / (float)rows;
                float left = cellWidth, right = -1, bottom = cellHeight, top = -1;
                for (int y = 0; y < h; y++) for (int x = 0; x < w; x++) if (pixels[y * w + x].a > 24) {
                    float localX = x - Mathf.Floor(x / cellWidth) * cellWidth, localY = y - Mathf.Floor(y / cellHeight) * cellHeight;
                    left = Mathf.Min(left, localX); right = Mathf.Max(right, localX); bottom = Mathf.Min(bottom, localY); top = Mathf.Max(top, localY);
                }
                if (right >= left && top >= bottom) {
                    left = Mathf.Max(0, left - 3); right = Mathf.Min(cellWidth - 1, right + 3);
                    bottom = Mathf.Max(0, bottom - 3); top = Mathf.Min(cellHeight - 1, top + 3);
                    bounds = new Rect(left / cellWidth, bottom / cellHeight, (right - left + 1) / cellWidth, (top - bottom + 1) / cellHeight);
                }
            }
        } finally {
            importer.isReadable = false; importer.textureCompression = TextureImporterCompression.CompressedHQ;
            importer.SaveAndReimport();
        }
        var result = new Imported { texture = AssetDatabase.LoadAssetAtPath<Texture2D>(path), bounds = bounds };
        cache[key] = result; return result;
    }
}
#endif
