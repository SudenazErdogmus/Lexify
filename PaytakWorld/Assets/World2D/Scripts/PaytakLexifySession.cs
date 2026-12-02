using System;
using System.Collections;
using System.Text;
using UnityEngine;
using UnityEngine.Networking;

public sealed partial class PaytakLexifySession : MonoBehaviour
{
    public static PaytakLexifySession Instance { get; private set; }
    public static bool IsLinked { get; private set; }
    public static bool WalletReady { get; private set; }
    public static bool IsLoading { get; private set; }
    public static bool IsPurchasing { get; private set; }
    public static string UserId { get; private set; }
    public static int Gold { get; private set; }
    public static string LastError { get; private set; }
    private static string gameToken, apiBase;
    public static event Action<int> WalletUpdated;
    public static string[] OwnedItems { get; private set; } = new string[0];
    public static StockEntry[] Stock { get; private set; } = new StockEntry[0];
    public static int InventoryRevision { get; private set; }

    [Serializable] public sealed class StockEntry { public string id; public int quantity; }
    [Serializable] public sealed class WalletResponse
    {
        public string user_id;
        public int gold = -1;
        public string[] owned_items;
        public StockEntry[] stock;
    }
    [Serializable] public sealed class PurchaseResponse
    {
        public bool success, duplicate, already_owned, prepared;
        public string user_id, item_id, recipe_id, detail;
        public int gold = -1;
        public int charged;
        public string[] owned_items;
        public StockEntry[] stock;
    }
    [Serializable] private sealed class PurchaseRequest
    {
        public string action, item_id, recipe_id, request_id;
    }

    [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.SubsystemRegistration)]
    private static void ResetSession()
    {
        Instance = null;
        IsLinked = WalletReady = IsLoading = IsPurchasing = false;
        UserId = gameToken = apiBase = LastError = "";
        Gold = InventoryRevision = 0;
        OwnedItems = new string[0]; Stock = new StockEntry[0]; WalletUpdated = null;
    }

    [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.BeforeSceneLoad)]
    private static void Initialize()
    {
#if UNITY_ANDROID && !UNITY_EDITOR
        try
        {
            var activity = UnityEngine.Android.AndroidApplication.currentActivity;
            if (activity == null) return;
            using (var intent = activity.Call<AndroidJavaObject>("getIntent"))
            {
                if (intent == null) return;
                UserId = intent.Call<string>("getStringExtra", "paytak_user_id");
                gameToken = intent.Call<string>("getStringExtra", "paytak_game_token");
                apiBase = intent.Call<string>("getStringExtra", "paytak_api_base");
            }
            IsLinked = !string.IsNullOrWhiteSpace(UserId) && !string.IsNullOrWhiteSpace(gameToken) && !string.IsNullOrWhiteSpace(apiBase);
            if (!IsLinked) { LastError = "Lexify oturumu bulunamadı."; return; }
            apiBase = apiBase.TrimEnd('/');
            var sessionObject = new GameObject("PaytakLexifySession");
            DontDestroyOnLoad(sessionObject);
            Instance = sessionObject.AddComponent<PaytakLexifySession>();
            Instance.RefreshWallet();
        }
        catch (Exception) { WalletReady = false; LastError = "Oyun oturumu okunamadı."; Debug.LogWarning("[Paytak] Oturum okunamadı."); }
#endif
    }

    private static void ConfigureRequest(UnityWebRequest request)
    {
        request.timeout = 15;
        request.redirectLimit = 0;
        request.SetRequestHeader("Authorization", "Paytak " + gameToken);
        request.SetRequestHeader("Accept", "application/json");
    }

    // Reward responses update only the wallet, not the inventory snapshot.
    private static void ApplyWallet(int gold, string[] items)
    {
        Gold = gold; OwnedItems = items ?? new string[0];
        WalletReady = true; LastError = "";
        WalletUpdated?.Invoke(Gold);
    }
    private static bool ValidSnapshot(string user, int gold, string[] items, StockEntry[] stock)
    {
        if (user != UserId || gold < 0 || items == null || stock == null) return false;
        var seen = new System.Collections.Generic.HashSet<string>(StringComparer.Ordinal);
        foreach (var entry in stock)
        {
            if (entry == null || string.IsNullOrEmpty(entry.id) || entry.quantity < 0 || entry.quantity > PaytakRoomInventory.MaximumStock || !seen.Add(entry.id)) return false;
            var item = PaytakRoomInventory.Get(entry.id);
            if (item == null || item.Kind != RoomItemKind.Ingredient) return false;
        }
        foreach (var item in PaytakRoomInventory.Catalog)
            if (item.Kind == RoomItemKind.Ingredient && !seen.Contains(item.Id)) return false;
        return true;
    }
    private static void ApplySnapshot(int gold, string[] items, StockEntry[] stock)
    {
        Stock = stock; InventoryRevision++;
        ApplyWallet(gold, items);
    }
    public void RefreshWallet()
    {
        if (!IsLinked || IsLoading || IsPurchasing) return;
        StartCoroutine(ReadWallet());
    }
    private IEnumerator ReadWallet()
    {
        IsLoading = true; WalletReady = false; LastError = "";
        using (var request = UnityWebRequest.Get(apiBase + "/paytak/game/wallet/"))
        {
            ConfigureRequest(request);
            UnityWebRequestAsyncOperation operation = null;
            try { operation = request.SendWebRequest(); } catch (Exception) { }
            if (operation == null) { IsLoading = false; LastError = "Bağlantı başlatılamadı."; yield break; }
            yield return operation;
            IsLoading = false;
            WalletResponse data = null;
            if (request.result == UnityWebRequest.Result.Success)
                try { data = JsonUtility.FromJson<WalletResponse>(request.downloadHandler.text); } catch (Exception) { }
            if (data == null || !ValidSnapshot(data.user_id, data.gold, data.owned_items, data.stock))
            {
                LastError = request.responseCode == 401 ? "Oturum süresi doldu. Lexify'a dön." : "Cüzdan ve envanter doğrulanamadı.";
                yield break;
            }
            ApplySnapshot(data.gold, data.owned_items, data.stock);
        }
    }
    public void Purchase(string itemId, string requestId, Action<PurchaseResponse, string> completed)
    {
        Submit("purchase", itemId, requestId, completed);
    }
    public void Prepare(string recipeId, string requestId, Action<PurchaseResponse, string> completed)
    {
        Submit("prepare", recipeId, requestId, completed);
    }
    private void Submit(string action, string id, string requestId, Action<PurchaseResponse, string> completed)
    {
        if (!IsLinked || !WalletReady || IsLoading || IsPurchasing)
        { completed?.Invoke(null, "Sunucu hazırlanıyor. Tekrar dene."); return; }
        if (string.IsNullOrWhiteSpace(id) || !Guid.TryParse(requestId, out _))
        { completed?.Invoke(null, "Geçersiz işlem."); return; }
        StartCoroutine(SendOperation(action, id, requestId, completed));
    }
    private IEnumerator SendOperation(string action, string id, string requestId, Action<PurchaseResponse, string> completed)
    {
        IsPurchasing = true; LastError = "";
        var body = new PurchaseRequest { action = action, item_id = action == "purchase" ? id : "", recipe_id = action == "prepare" ? id : "", request_id = requestId };
        using (var request = new UnityWebRequest(apiBase + "/paytak/game/wallet/", "POST"))
        {
            request.uploadHandler = new UploadHandlerRaw(Encoding.UTF8.GetBytes(JsonUtility.ToJson(body)));
            request.downloadHandler = new DownloadHandlerBuffer();
            request.SetRequestHeader("Content-Type", "application/json");
            ConfigureRequest(request);
            UnityWebRequestAsyncOperation operation = null;
            try { operation = request.SendWebRequest(); } catch (Exception) { }
            if (operation == null)
            {
                IsPurchasing = false; WalletReady = false; LastError = "Bağlantı kurulamadı.";
                completed?.Invoke(null, LastError); yield break;
            }
            yield return operation;
            IsPurchasing = false;
            PurchaseResponse data = null;
            try { data = JsonUtility.FromJson<PurchaseResponse>(request.downloadHandler.text); } catch (Exception) { }
            if (request.result == UnityWebRequest.Result.Success && data != null && data.success &&
                (action == "purchase" ? data.item_id == id && data.charged >= 0 : data.recipe_id == id && data.prepared) &&
                ValidSnapshot(data.user_id, data.gold, data.owned_items, data.stock))
            {
                ApplySnapshot(data.gold, data.owned_items, data.stock);
                completed?.Invoke(data, ""); yield break;
            }
            WalletReady = false;
            LastError = request.responseCode == 401 ? "Oturum süresi doldu. Lexify'a dön." : data != null && !string.IsNullOrEmpty(data.detail) ? data.detail : "İşlem sonucu doğrulanamadı.";
            completed?.Invoke(null, LastError);
        }
    }
    private void OnApplicationFocus(bool focused) { if (focused) RefreshWallet(); }
}
