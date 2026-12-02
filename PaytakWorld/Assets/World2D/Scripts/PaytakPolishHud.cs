using UnityEngine;
using UnityEngine.UI;

/// <summary>
/// Display-only cooking timer and short status messages. It never consumes
/// input, advances recipes, awards gold, or creates a second EventSystem.
/// </summary>
[DisallowMultipleComponent]
public sealed class PaytakPolishHud : MonoBehaviour
{
    [Header("Display")]
    [Range(.08f, .5f)] public float fadeSeconds = .18f;
    public Vector2 referenceResolution = new Vector2(960, 540);
    public Vector2 progressOffset = new Vector2(0, -78);
    public Vector2 toastOffset = new Vector2(0, 112);
    public int sortingOrder = 23000;
    public bool ProgressVisible => wantsProgress;

    Canvas canvas;
    RectTransform safeArea, progressRoot, toastRoot;
    CanvasGroup progressGroup, toastGroup;
    Image progressFill;
    Text titleText, secondsText, statusText, toastText;
    Texture2D ringTexture;
    Sprite ringSprite;
    Font font;
    bool wantsProgress;
    float toastUntil;
    Rect lastSafeArea;
    int lastScreenWidth, lastScreenHeight;

    public void ShowProgress(string title, float elapsed, float duration)
    {
        if (!EnsureUI()) return;
        duration = Finite(duration) ? Mathf.Max(.01f, duration) : 10f;
        elapsed = Finite(elapsed) ? Mathf.Clamp(elapsed, 0, duration) : 0;
        float amount = Mathf.Clamp01(elapsed / duration);
        wantsProgress = true;
        progressRoot.gameObject.SetActive(true);
        titleText.text = string.IsNullOrEmpty(title) ? "Paytak hazırlıyor" : title;
        secondsText.text = Mathf.CeilToInt(Mathf.Max(0, duration - elapsed)).ToString() + " sn";
        statusText.text = amount >= 1f ? "Hazır!" : "Hazırlanıyor  ·  %" + Mathf.FloorToInt(amount * 100).ToString();
        progressFill.fillAmount = amount;
        LayoutSafeArea();
    }

    public void HideProgress()
    {
        wantsProgress = false;
        if (!isActiveAndEnabled && progressRoot) progressRoot.gameObject.SetActive(false);
    }

    public void Toast(string text, float seconds = 2f)
    {
        if (string.IsNullOrWhiteSpace(text) || !EnsureUI()) return;
        toastText.text = text;
        toastUntil = Time.unscaledTime + (Finite(seconds) ? Mathf.Clamp(seconds, .3f, 15f) : 2f);
        toastRoot.gameObject.SetActive(true);
        LayoutSafeArea();
    }

    bool EnsureUI()
    {
        if (canvas && progressRoot && toastRoot && progressGroup && toastGroup && progressFill && titleText && secondsText && statusText && toastText)
            return true;
        ReleaseUI();
        if (!font)
        {
#if UNITY_2022_2_OR_NEWER
            font = Resources.GetBuiltinResource<Font>("LegacyRuntime.ttf");
#else
            font = Resources.GetBuiltinResource<Font>("Arial.ttf");
#endif
        }
        var root = new GameObject("Paytak Polish HUD", typeof(RectTransform), typeof(Canvas), typeof(CanvasScaler));
        root.transform.SetParent(transform, false);
        canvas = root.GetComponent<Canvas>();
        canvas.renderMode = RenderMode.ScreenSpaceOverlay;
        canvas.overrideSorting = true;
        canvas.sortingOrder = sortingOrder;
        var scaler = root.GetComponent<CanvasScaler>();
        scaler.uiScaleMode = CanvasScaler.ScaleMode.ScaleWithScreenSize;
        scaler.referenceResolution = new Vector2(Mathf.Max(320, referenceResolution.x), Mathf.Max(180, referenceResolution.y));
        scaler.screenMatchMode = CanvasScaler.ScreenMatchMode.Expand;
        // No GraphicRaycaster is added: all pointers pass through the entire HUD.
        safeArea = MakeRect("Safe area", root.transform);
        Stretch(safeArea);
        progressRoot = MakeRect("Cooking progress", safeArea);
        progressRoot.anchorMin = progressRoot.anchorMax = new Vector2(.5f, 1f);
        progressRoot.pivot = new Vector2(.5f, 1f);
        progressRoot.sizeDelta = new Vector2(336, 94);
        progressRoot.anchoredPosition = progressOffset;
        ApplySurface(progressRoot);
        progressGroup = MakeGroup(progressRoot);
        CreateRing();
        Image track = MakeImage("Progress track", progressRoot, ringSprite, new Color(.47f, .38f, .28f, .22f));
        SetBox(track.rectTransform, new Vector2(46, -47), new Vector2(62, 62));
        progressFill = MakeImage("Elapsed arc", progressRoot, ringSprite, PaytakCozyTheme.Green);
        SetBox(progressFill.rectTransform, new Vector2(46, -47), new Vector2(62, 62));
        progressFill.type = Image.Type.Filled;
        progressFill.fillMethod = Image.FillMethod.Radial360;
        progressFill.fillOrigin = (int)Image.Origin360.Top;
        progressFill.fillClockwise = true;
        progressFill.fillAmount = 0;
        secondsText = MakeText("Seconds remaining", progressRoot, 18, TextAnchor.MiddleCenter, FontStyle.Bold);
        SetBox(secondsText.rectTransform, new Vector2(46, -47), new Vector2(55, 40));
        titleText = MakeText("Recipe name", progressRoot, 21, TextAnchor.MiddleLeft, FontStyle.Bold);
        SetBox(titleText.rectTransform, new Vector2(202, -34), new Vector2(226, 46));
        titleText.resizeTextMinSize = 13;
        statusText = MakeText("Progress caption", progressRoot, 14, TextAnchor.MiddleLeft, FontStyle.Normal);
        statusText.color = new Color(.46f, .37f, .28f, 1);
        SetBox(statusText.rectTransform, new Vector2(202, -65), new Vector2(226, 22));

        toastRoot = MakeRect("Cozy message", safeArea);
        toastRoot.anchorMin = toastRoot.anchorMax = new Vector2(.5f, 0f);
        toastRoot.pivot = new Vector2(.5f, 0f);
        toastRoot.sizeDelta = new Vector2(416, 68);
        toastRoot.anchoredPosition = toastOffset;
        ApplySurface(toastRoot);
        toastGroup = MakeGroup(toastRoot);
        toastText = MakeText("Message", toastRoot, 20, TextAnchor.MiddleCenter, FontStyle.Normal);
        Stretch(toastText.rectTransform);
        toastText.rectTransform.offsetMin = new Vector2(20, 10);
        toastText.rectTransform.offsetMax = new Vector2(-20, -10);
        toastText.resizeTextMinSize = 13;
        progressRoot.gameObject.SetActive(false);
        toastRoot.gameObject.SetActive(false);
        LayoutSafeArea(true);
        return true;
    }

    void Update()
    {
        if (!canvas) return;
        LayoutSafeArea();
        float step = Mathf.Max(0, Time.unscaledDeltaTime) / Mathf.Max(.01f, fadeSeconds);
        if (progressGroup && progressRoot)
        {
            progressGroup.alpha = Mathf.MoveTowards(progressGroup.alpha, wantsProgress ? 1f : 0f, step);
            if (!wantsProgress && progressGroup.alpha <= 0) progressRoot.gameObject.SetActive(false);
        }
        if (toastGroup && toastRoot)
        {
            bool showToast = Time.unscaledTime < toastUntil;
            toastGroup.alpha = Mathf.MoveTowards(toastGroup.alpha, showToast ? 1f : 0f, step);
            if (!showToast && toastGroup.alpha <= 0) toastRoot.gameObject.SetActive(false);
        }
    }

    void LayoutSafeArea(bool force = false)
    {
        if (!canvas || !safeArea || Screen.width < 1 || Screen.height < 1) return;
        Rect current = Screen.safeArea;
        if (current.width <= 0 || current.height <= 0) current = new Rect(0, 0, Screen.width, Screen.height);
        if (!force && lastScreenWidth == Screen.width && lastScreenHeight == Screen.height && current == lastSafeArea) return;
        safeArea.anchorMin = new Vector2(current.xMin / Screen.width, current.yMin / Screen.height);
        safeArea.anchorMax = new Vector2(current.xMax / Screen.width, current.yMax / Screen.height);
        safeArea.offsetMin = safeArea.offsetMax = Vector2.zero;
        lastScreenWidth = Screen.width; lastScreenHeight = Screen.height; lastSafeArea = current;
        float available = current.width / Mathf.Max(.001f, canvas.scaleFactor) - 24;
        if (progressRoot) progressRoot.sizeDelta = new Vector2(Mathf.Clamp(available, 280, 336), 94);
        if (toastRoot) toastRoot.sizeDelta = new Vector2(Mathf.Clamp(available, 250, 416), 68);
    }

    static RectTransform MakeRect(string name, Transform parent)
    {
        var item = new GameObject(name, typeof(RectTransform));
        item.transform.SetParent(parent, false);
        return item.GetComponent<RectTransform>();
    }
    static void Stretch(RectTransform rect)
    {
        rect.anchorMin = Vector2.zero; rect.anchorMax = Vector2.one;
        rect.offsetMin = rect.offsetMax = Vector2.zero;
    }
    static void SetBox(RectTransform rect, Vector2 position, Vector2 size)
    {
        rect.anchorMin = rect.anchorMax = new Vector2(0, 1);
        rect.pivot = new Vector2(.5f, .5f);
        rect.anchoredPosition = position; rect.sizeDelta = size;
    }
    static void ApplySurface(RectTransform rect)
    {
        Image image = rect.gameObject.AddComponent<Image>();
        PaytakCozyTheme.ApplyPanel(image);
        image.raycastTarget = false;
    }
    static CanvasGroup MakeGroup(RectTransform rect)
    {
        CanvasGroup group = rect.gameObject.AddComponent<CanvasGroup>();
        group.alpha = 0; group.blocksRaycasts = false; group.interactable = false;
        return group;
    }
    static Image MakeImage(string name, Transform parent, Sprite sprite, Color color)
    {
        RectTransform rect = MakeRect(name, parent);
        Image image = rect.gameObject.AddComponent<Image>();
        image.sprite = sprite; image.color = color; image.raycastTarget = false;
        return image;
    }
    Text MakeText(string name, Transform parent, int size, TextAnchor alignment, FontStyle style)
    {
        RectTransform rect = MakeRect(name, parent);
        Text text = rect.gameObject.AddComponent<Text>();
        text.font = font; text.fontSize = size; text.fontStyle = style;
        text.alignment = alignment; text.color = PaytakCozyTheme.Ink;
        text.raycastTarget = false; text.supportRichText = false;
        text.horizontalOverflow = HorizontalWrapMode.Wrap;
        text.verticalOverflow = VerticalWrapMode.Truncate;
        text.resizeTextForBestFit = true; text.resizeTextMinSize = Mathf.Max(12, size - 3); text.resizeTextMaxSize = size;
        return text;
    }

    void CreateRing()
    {
        const int size = 128;
        ringTexture = new Texture2D(size, size, TextureFormat.RGBA32, false) {
            name = "Paytak timer ink ring", filterMode = FilterMode.Bilinear,
            wrapMode = TextureWrapMode.Clamp, hideFlags = HideFlags.DontSave
        };
        var pixels = new Color32[size * size];
        for (int y = 0; y < size; y++) for (int x = 0; x < size; x++)
        {
            float dx = x - (size - 1) * .5f, dy = y - (size - 1) * .5f;
            float radius = Mathf.Sqrt(dx * dx + dy * dy);
            float angle = Mathf.Atan2(dy, dx);
            float inkWobble = .35f * Mathf.Sin(angle * 7f) + .18f * Mathf.Sin(angle * 17f);
            float edge = Mathf.Max(radius - (59 + inkWobble), (49 + inkWobble) - radius);
            byte alpha = (byte)Mathf.RoundToInt(Mathf.Clamp01(1 - edge) * 255);
            pixels[y * size + x] = new Color32(255, 255, 255, alpha);
        }
        ringTexture.SetPixels32(pixels); ringTexture.Apply(false, false);
        ringSprite = Sprite.Create(ringTexture, new Rect(0, 0, size, size), new Vector2(.5f, .5f), 100, 0, SpriteMeshType.FullRect);
        ringSprite.name = "Paytak progress ring"; ringSprite.hideFlags = HideFlags.DontSave;
    }

    static bool Finite(float value) => !float.IsNaN(value) && !float.IsInfinity(value);
    void OnDisable()
    {
        wantsProgress = false; toastUntil = 0;
        if (progressGroup) progressGroup.alpha = 0;
        if (toastGroup) toastGroup.alpha = 0;
        if (progressRoot) progressRoot.gameObject.SetActive(false);
        if (toastRoot) toastRoot.gameObject.SetActive(false);
    }
    void OnDestroy() { ReleaseUI(); }
    void ReleaseUI()
    {
        if (canvas) { canvas.gameObject.SetActive(false); Destroy(canvas.gameObject); }
        canvas = null; safeArea = progressRoot = toastRoot = null;
        progressGroup = toastGroup = null; progressFill = null;
        titleText = secondsText = statusText = toastText = null;
        if (ringSprite) Destroy(ringSprite);
        if (ringTexture) Destroy(ringTexture);
        ringSprite = null; ringTexture = null;
    }
}
