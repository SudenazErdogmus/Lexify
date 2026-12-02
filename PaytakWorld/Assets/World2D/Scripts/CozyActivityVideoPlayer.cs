using System;
using System.Collections;
using UnityEngine;
using UnityEngine.UI;
using UnityEngine.Video;
#if ENABLE_INPUT_SYSTEM
using UnityEngine.InputSystem;
#endif

// Keep the first three numeric values stable for existing serialized data.
public enum CozyVideoActivity { ReadingTea = 0, Cooking = 1, Cinema = 2, Chopping = 3, TeaBrewing = 4 }

/// <summary>
/// Optional, full-screen activity movies. Missing/unplayable clips return to the
/// existing 2D routine. Owns only its UI, decoder, audio source and RenderTexture;
/// never changes timeScale, PlayerPrefs, furniture, or the player's gold.
/// </summary>
[DisallowMultipleComponent]
public sealed class CozyActivityVideoPlayer : MonoBehaviour
{
    [Header("Optional activity loops — 4-5 seconds recommended; empty uses drawn frames")]
    [Tooltip("Use a reading-only loop here. The existing serialized slot name is retained for compatibility.")]
    public VideoClip readingTeaClip;
    public VideoClip cookingClip;
    public VideoClip cinemaClip;
    public VideoClip choppingClip;
    public VideoClip teaBrewingClip;

    [Header("Presentation")]
    [Tooltip("Keep the current room behind the video instead of an opaque black matte. MP4 pixels themselves are usually opaque.")]
    public bool keepRoomVisible = true;
    [Tooltip("Normalized display rectangle. Full room = (0,0,1,1); an inset leaves room edges visible. Origin bottom-left.")]
    public Rect videoViewport = new Rect(0, 0, 1, 1);

    [Header("Playback")]
    [Min(.05f)] public float fadeSeconds = .4f;
    [Min(1f)] public float prepareTimeoutSeconds = 12f;
    [Min(1f)] public float firstFrameTimeoutSeconds = 6f;
    [Range(0f, 1f)] public float volume = .65f;
    [Range(256, 4096)] public int maxRenderDimension = 1920;

    public bool IsBusy { get; private set; }
    public bool IsPlaying => IsBusy && active != null && active.firstFrame && !active.closeRequested;
    public string LastError { get; private set; } = "";

    sealed class Session
    {
        public GameObject owner;
        public VideoPlayer player;
        public AudioSource audio;
        public RenderTexture texture;
        public Action closed;
        public bool prepared, firstFrame, closeRequested;
        public string error;
        public VideoPlayer.EventHandler preparedHandler;
        public VideoPlayer.FrameReadyEventHandler frameHandler;
        public VideoPlayer.ErrorEventHandler errorHandler;
    }

    Session active;
    Coroutine playback;
    GameObject overlay, loading, readingPanel;
    CanvasGroup pictureGroup;
    RawImage picture;
    AspectRatioFitter aspect;
    RectTransform safeArea;
    Text heading, englishText, translationText, statusText;
    Button readingToggle, claimButton;
    Font font;
    Action claimReading, nextReading;
    bool hasReadingCard, cardOpen = true, uiReady;
    string cardEnglish = "", cardTurkish = "", cardStatus = "";
    bool cardRewardAvailable;
    Rect lastSafeArea;
    Vector2Int lastScreen;
    static readonly Color Cream = new Color(.99f, .95f, .86f, .97f);
    static readonly Color Ink = new Color(.24f, .20f, .15f, 1);
    static readonly Color Green = new Color(.27f, .39f, .29f, 1);

    public bool HasClip(CozyVideoActivity activity) => GetClip(activity) != null;

    VideoClip GetClip(CozyVideoActivity activity)
    {
        switch (activity)
        {
            case CozyVideoActivity.ReadingTea: return readingTeaClip;
            case CozyVideoActivity.Cooking: return cookingClip;
            case CozyVideoActivity.Cinema: return cinemaClip;
            case CozyVideoActivity.Chopping: return choppingClip ? choppingClip : cookingClip;
            case CozyVideoActivity.TeaBrewing: return teaBrewingClip ? teaBrewingClip : cookingClip;
            default: return null;
        }
    }

    // true: this component now owns the activity overlay until onClosed runs.
    // false: no session was started; continue the normal 2D activity immediately.
    public bool TryPlay(CozyVideoActivity activity, Action onClosed = null)
    {
        if (!isActiveAndEnabled || IsBusy) return false;
        VideoClip clip = GetClip(activity);
        if (!clip) return false;
        LastError = "";
        var session = new Session { closed = onClosed };
        try
        {
            EnsureUI();
            if(!VideoUiReady()) { LastError="Video arayüzü hazır değil."; return false; }
            active = session;
            IsBusy = true;
            if (activity != CozyVideoActivity.ReadingTea) ClearReadingCard();
            heading.text = activity == CozyVideoActivity.ReadingTea ? "Kitap Oku"
                : activity == CozyVideoActivity.Cinema ? "HavuçFlix zamanı" : "Mutfakta sakin bir an";
            pictureGroup.alpha = 0;
            overlay.SetActive(true);
            loading.SetActive(true);
            RefreshSafeArea(true);
            RefreshReadingCard();
            CreateSessionPlayer(session, clip);
            playback = StartCoroutine(PlaySession(session));
            return true;
        }
        catch (Exception ex)
        {
            LastError = ex.Message;
            Debug.LogWarning("Paytak: video açılamadı; 2D animasyon devam ediyor. " + ex.Message, this);
            ReleaseSession(session, false);
            if (!IsBusy && overlay) overlay.SetActive(false);
            return false;
        }
    }

    void CreateSessionPlayer(Session session, VideoClip clip)
    {
        // A fresh decoder for each request prevents late callbacks from an old
        // preparation request being mistaken for events from the next clip.
        session.owner = new GameObject("Cozy activity decoder");
        session.owner.transform.SetParent(transform, false);
        session.audio = session.owner.AddComponent<AudioSource>();
        session.audio.playOnAwake = false;
        session.audio.spatialBlend = 0;
        session.audio.volume = 0;
        session.player = session.owner.AddComponent<VideoPlayer>();
        var player = session.player;
        player.playOnAwake = false;
        player.source = VideoSource.VideoClip;
        player.clip = clip;
        player.renderMode = VideoRenderMode.RenderTexture;
        player.aspectRatio = VideoAspectRatio.FitInside;
        player.isLooping = true;
        player.waitForFirstFrame = true;
        player.skipOnDrop = true;
        player.timeUpdateMode = VideoTimeUpdateMode.UnscaledGameTime;

        int sourceWidth = Mathf.Max(16, (int)clip.width);
        int sourceHeight = Mathf.Max(16, (int)clip.height);
        float scale = Mathf.Min(1f, Mathf.Clamp(maxRenderDimension, 256, 4096) / (float)Mathf.Max(sourceWidth, sourceHeight));
        int width = Mathf.Max(16, Mathf.RoundToInt(sourceWidth * scale));
        int height = Mathf.Max(16, Mathf.RoundToInt(sourceHeight * scale));
        session.texture = new RenderTexture(width, height, 0, RenderTextureFormat.ARGB32)
        {
            name = "Paytak activity video",
            antiAliasing = 1,
            useMipMap = false,
            autoGenerateMips = false,
            anisoLevel = 0,
            wrapMode = TextureWrapMode.Clamp,
            filterMode = FilterMode.Bilinear
        };
        if (!session.texture.Create()) throw new InvalidOperationException("RenderTexture oluşturulamadı.");
        var previous = RenderTexture.active;
        try { RenderTexture.active = session.texture; GL.Clear(false, true, Color.clear); }
        finally { RenderTexture.active = previous; }
        player.targetTexture = session.texture;
        picture.texture = session.texture;
        float pixelAspect = clip.pixelAspectRatioDenominator > 0
            ? (float)clip.pixelAspectRatioNumerator / clip.pixelAspectRatioDenominator : 1f;
        aspect.aspectRatio = sourceWidth / (float)sourceHeight * Mathf.Max(.01f, pixelAspect);

        if (clip.audioTrackCount > 0)
        {
            player.audioOutputMode = VideoAudioOutputMode.AudioSource;
            ushort count = (ushort)Math.Min(clip.audioTrackCount, VideoPlayer.controlledAudioTrackMaxCount);
            player.controlledAudioTrackCount = count;
            for (ushort i = 0; i < count; i++) player.EnableAudioTrack(i, i == 0);
            if (count > 0) player.SetTargetAudioSource(0, session.audio);
        }
        else player.audioOutputMode = VideoAudioOutputMode.None;

        session.preparedHandler = p => { if (IsCurrent(session)) session.prepared = true; };
        session.frameHandler = (p, index) =>
        {
            if (!IsCurrent(session)) return;
            session.firstFrame = true;
            p.sendFrameReadyEvents = false; // No per-frame CPU callback after startup.
        };
        session.errorHandler = (p, error) => { if (IsCurrent(session)) session.error = error; };
        player.prepareCompleted += session.preparedHandler;
        player.frameReady += session.frameHandler;
        player.errorReceived += session.errorHandler;
        player.sendFrameReadyEvents = true;
    }

    bool IsCurrent(Session session) => IsBusy && ReferenceEquals(active, session);
    bool Interrupted(Session session) => !IsCurrent(session) || session.closeRequested || !session.player || !VideoUiReady() || !string.IsNullOrEmpty(session.error);

    void StartPreparing(Session session)
    {
        try { session.player.Prepare(); }
        catch (Exception ex) { session.error = ex.Message; }
    }
    void StartPlaying(Session session)
    {
        try { session.player.Play(); }
        catch (Exception ex) { session.error = ex.Message; }
    }

    IEnumerator PlaySession(Session session)
    {
        // Never invoke onClosed inside TryPlay before its caller can finish
        // configuring the optional reading card and activity state.
        yield return null;
        if (!IsCurrent(session)) yield break;
        if (Interrupted(session)) { ReleaseSession(session, true); yield break; }
        StartPreparing(session);
        float elapsed = 0;
        while (!session.prepared && !Interrupted(session))
        {
            elapsed += Time.unscaledDeltaTime;
            if (elapsed >= Mathf.Max(1, prepareTimeoutSeconds))
            { session.error = "Video hazırlama zaman aşımı."; break; }
            yield return null;
        }
        if (!Interrupted(session))
        {
            StartPlaying(session);
            elapsed = 0;
            while (!session.firstFrame && !Interrupted(session))
            {
                elapsed += Time.unscaledDeltaTime;
                if (elapsed >= Mathf.Max(1, firstFrameTimeoutSeconds))
                { session.error = "Videonun ilk karesi alınamadı."; break; }
                yield return null;
            }
        }
        if (!IsCurrent(session)) yield break;
        if (!Interrupted(session))
        {
            // Let Unity finish submitting the decoded first frame to the target.
            yield return null;
            if (!IsCurrent(session)) yield break;
            if(loading)loading.SetActive(false);
            yield return FadePicture(session, 1, true);
        }
        while (!Interrupted(session)) yield return null;
        if (!IsCurrent(session)) yield break;
        if (!string.IsNullOrEmpty(session.error))
        {
            LastError = session.error;
            Debug.LogWarning("Paytak: video oynatılamadı; 2D animasyon devam ediyor. " + session.error, this);
        }
        if(loading)loading.SetActive(false);
        // Keep the decoder and last picture alive until the return fade finishes.
        if (pictureGroup && pictureGroup.alpha > 0) yield return FadePicture(session, 0, false);
        if (IsCurrent(session)) ReleaseSession(session, true);
    }

    IEnumerator FadePicture(Session session, float to, bool canInterrupt)
    {
        if(!pictureGroup)yield break;
        float from = pictureGroup.alpha;
        float elapsed = 0, duration = Mathf.Max(.05f, fadeSeconds);
        while (elapsed < duration && IsCurrent(session) && pictureGroup)
        {
            if (canInterrupt && Interrupted(session)) yield break;
            elapsed += Time.unscaledDeltaTime;
            float eased = Mathf.SmoothStep(0, 1, Mathf.Clamp01(elapsed / duration));
            pictureGroup.alpha = Mathf.Lerp(from, to, eased);
            if (session.audio) session.audio.volume = volume * pictureGroup.alpha;
            yield return null;
        }
        if (!IsCurrent(session) || !pictureGroup) yield break;
        pictureGroup.alpha = to;
        if (session.audio) session.audio.volume = volume * to;
    }

    public void Close()
    {
        if (active != null) active.closeRequested = true;
    }

    public void CloseImmediately()
    {
        if (playback != null) StopCoroutine(playback);
        playback = null;
        if (active != null) ReleaseSession(active, true);
    }

    void ReleaseSession(Session session, bool notify)
    {
        bool isActive = ReferenceEquals(active, session);
        Action callback = session.closed;
        session.closed = null;
        if (isActive)
        {
            active = null;
            IsBusy = false;
            playback = null;
            if (picture) picture.texture = null;
            if (pictureGroup) pictureGroup.alpha = 0;
            if (overlay) overlay.SetActive(false);
            ClearReadingCard();
        }
        if (session.player)
        {
            session.player.prepareCompleted -= session.preparedHandler;
            session.player.frameReady -= session.frameHandler;
            session.player.errorReceived -= session.errorHandler;
            session.player.sendFrameReadyEvents = false;
            try { session.player.Stop(); }
            catch (Exception ex) { Debug.LogWarning("Paytak: video decoder kapanışı: " + ex.Message, this); }
            session.player.targetTexture = null;
        }
        if (session.owner) { session.owner.SetActive(false); Destroy(session.owner); }
        if (session.texture) { session.texture.Release(); Destroy(session.texture); }
        if (notify && isActive && callback != null)
        {
            try { callback(); }
            catch (Exception ex) { Debug.LogException(ex, this); }
        }
    }

    public void SetReadingCard(string english, string turkish, string status, bool rewardAvailable, Action reward, Action next)
    {
        hasReadingCard = true;
        cardEnglish = english ?? "";
        cardTurkish = turkish ?? "";
        cardStatus = status ?? "";
        cardRewardAvailable = rewardAvailable;
        claimReading = reward;
        nextReading = next;
        RefreshReadingCard();
    }

    public void ClearReadingCard()
    {
        hasReadingCard = false;
        claimReading = null;
        nextReading = null;
        cardOpen = true;
        RefreshReadingCard();
    }

    void RefreshReadingCard()
    {
        if (!readingPanel || !readingToggle || !englishText || !translationText || !statusText || !claimButton) return;
        readingToggle.gameObject.SetActive(hasReadingCard);
        readingPanel.SetActive(hasReadingCard && cardOpen);
        englishText.text = cardEnglish;
        translationText.text = cardTurkish;
        statusText.text = cardStatus;
        claimButton.interactable = claimReading != null;
        var claimLabel=claimButton.GetComponentInChildren<Text>();
        if(claimLabel)claimLabel.text=cardRewardAvailable?"Öğrendim · +10 Altın":"Öğrendim · Kitabı bırak";
    }

    void Update()
    {
        if (!IsBusy) return;
        if(active==null || !VideoUiReady()) { CloseImmediately(); return; }
        RefreshSafeArea(false);
        if (active != null && active.audio) active.audio.volume = Mathf.Clamp01(volume) * pictureGroup.alpha;
#if ENABLE_INPUT_SYSTEM
        if (Keyboard.current != null && Keyboard.current.escapeKey.wasPressedThisFrame) Close();
#elif ENABLE_LEGACY_INPUT_MANAGER
        if (Input.GetKeyDown(KeyCode.Escape)) Close();
#endif
    }

    void OnApplicationPause(bool paused) { if (paused) CloseImmediately(); }
    void OnDisable() { CloseImmediately(); }
    void OnDestroy() { CloseImmediately(); if (overlay) Destroy(overlay); }

    bool VideoUiReady() => overlay && uiReady && loading && heading && pictureGroup && picture && aspect && safeArea
        && readingPanel && readingToggle && englishText && translationText && statusText && claimButton;
    void EnsureUI()
    {
        if (VideoUiReady()) return;
        if (overlay) { overlay.SetActive(false); Destroy(overlay); }
        uiReady = false;
        font = Resources.GetBuiltinResource<Font>("LegacyRuntime.ttf");
        overlay = new GameObject("Cozy activity video UI", typeof(RectTransform), typeof(Canvas), typeof(CanvasScaler), typeof(GraphicRaycaster));
        overlay.transform.SetParent(transform, false);
        var canvas = overlay.GetComponent<Canvas>();
        canvas.renderMode = RenderMode.ScreenSpaceOverlay;
        canvas.sortingOrder = 21000;
        var scaler = overlay.GetComponent<CanvasScaler>();
        scaler.uiScaleMode = CanvasScaler.ScaleMode.ScaleWithScreenSize;
        scaler.referenceResolution = new Vector2(960, 540);
        scaler.screenMatchMode = CanvasScaler.ScreenMatchMode.Expand;

        var blocker = ImageObject("Input blocker", overlay.transform, Color.clear);
        Stretch(blocker.rectTransform);
        var pictureLayer = ImageObject("Video matte", overlay.transform, keepRoomVisible ? Color.clear : new Color(.045f, .035f, .025f, 1));
        Stretch(pictureLayer.rectTransform);
        Rect area = videoViewport;
        if (area.width <= 0 || area.height <= 0) area = new Rect(0, 0, 1, 1);
        pictureLayer.rectTransform.anchorMin = new Vector2(Mathf.Clamp01(area.xMin), Mathf.Clamp01(area.yMin));
        pictureLayer.rectTransform.anchorMax = new Vector2(Mathf.Clamp01(area.xMax), Mathf.Clamp01(area.yMax));
        pictureGroup = pictureLayer.gameObject.AddComponent<CanvasGroup>();
        pictureGroup.alpha = 0;
        pictureGroup.blocksRaycasts = false;
        var raw = new GameObject("Video", typeof(RectTransform), typeof(RawImage), typeof(AspectRatioFitter));
        raw.transform.SetParent(pictureLayer.transform, false);
        picture = raw.GetComponent<RawImage>();
        picture.raycastTarget = false;
        aspect = raw.GetComponent<AspectRatioFitter>();
        aspect.aspectMode = AspectRatioFitter.AspectMode.FitInParent;
        aspect.aspectRatio = 16f / 9f;

        safeArea = new GameObject("Safe area", typeof(RectTransform)).GetComponent<RectTransform>();
        safeArea.SetParent(overlay.transform, false);
        Stretch(safeArea);
        var titlePanel = ImageObject("Activity title", safeArea, Cream);
        Anchor(titlePanel.rectTransform, new Vector2(0, 1), new Vector2(0, 1), new Vector2(16, -16), new Vector2(310, 44));
        heading = TextObject("Activity", titlePanel.transform, 20, Ink, TextAnchor.MiddleLeft);
        Stretch(heading.rectTransform, 12, 5);
        var close = ButtonObject("Dünyaya dön", safeArea, Close);
        Anchor((RectTransform)close.transform, Vector2.one, Vector2.one, new Vector2(-16, -16), new Vector2(158, 46));

        var loadingImage = ImageObject("Preparing", safeArea, Cream);
        Anchor(loadingImage.rectTransform, new Vector2(.5f, .5f), new Vector2(.5f, .5f), Vector2.zero, new Vector2(300, 56));
        var loadingText = TextObject("Video hazırlanıyor…", loadingImage.transform, 20, Ink, TextAnchor.MiddleCenter);
        Stretch(loadingText.rectTransform, 12, 6);
        loading = loadingImage.gameObject;

        var card = ImageObject("Reading card", safeArea, Cream);
        Anchor(card.rectTransform, new Vector2(1, 0), new Vector2(1, 0), new Vector2(-16, 72), new Vector2(370, 196));
        readingPanel = card.gameObject;
        englishText = CardLine(card.transform, "", 21, new Vector2(16, -14), new Vector2(338, 48));
        englishText.fontStyle = FontStyle.Bold;
        translationText = CardLine(card.transform, "", 17, new Vector2(16, -65), new Vector2(338, 40));
        statusText = CardLine(card.transform, "", 14, new Vector2(16, -110), new Vector2(338, 24));
        claimButton = ButtonObject("Öğrendim · +10 Altın", card.transform, () => claimReading?.Invoke());
        Anchor((RectTransform)claimButton.transform, Vector2.zero, Vector2.zero, new Vector2(14, 14), new Vector2(220, 40));
        var nextButton = ButtonObject("Sonraki", card.transform, () => nextReading?.Invoke());
        Anchor((RectTransform)nextButton.transform, Vector2.right, Vector2.right, new Vector2(-14, 14), new Vector2(110, 40));
        readingToggle = ButtonObject("İfade kartı", safeArea, () => { cardOpen = !cardOpen; RefreshReadingCard(); });
        Anchor((RectTransform)readingToggle.transform, Vector2.right, Vector2.right, new Vector2(-16, 16), new Vector2(158, 44));
        RefreshReadingCard();
        overlay.SetActive(false);
        uiReady = true;
    }

    Text CardLine(Transform parent, string text, int size, Vector2 position, Vector2 dimensions)
    {
        var label = TextObject(text, parent, size, Ink, TextAnchor.MiddleLeft);
        Anchor(label.rectTransform, new Vector2(0, 1), new Vector2(0, 1), position, dimensions);
        return label;
    }

    Image ImageObject(string name, Transform parent, Color color)
    {
        var go = new GameObject(name, typeof(RectTransform), typeof(Image));
        go.transform.SetParent(parent, false);
        var image = go.GetComponent<Image>();
        image.color = color;
        if(name!="Input blocker" && name!="Video matte")PaytakCozyTheme.ApplyPanel(image);
        return image;
    }

    Text TextObject(string text, Transform parent, int size, Color color, TextAnchor alignment)
    {
        var go = new GameObject("Label", typeof(RectTransform), typeof(Text));
        go.transform.SetParent(parent, false);
        var label = go.GetComponent<Text>();
        label.font = font;
        label.text = text;
        label.fontSize = size;
        label.color = color;
        label.alignment = alignment;
        label.raycastTarget = false;
        label.resizeTextForBestFit = true;
        label.resizeTextMinSize = 12;
        label.resizeTextMaxSize = size;
        label.horizontalOverflow = HorizontalWrapMode.Wrap;
        label.verticalOverflow = VerticalWrapMode.Truncate;
        return label;
    }

    Button ButtonObject(string label, Transform parent, Action click)
    {
        var image = ImageObject(label, parent, Green);
        var button = image.gameObject.AddComponent<Button>();
        button.targetGraphic = image;
        var colors = button.colors;
        colors.disabledColor = new Color(.65f, .65f, .65f, .8f);
        button.colors = colors;
        var navigation = button.navigation;
        navigation.mode = Navigation.Mode.None;
        button.navigation = navigation;
        var text = TextObject(label, button.transform, 17, Color.white, TextAnchor.MiddleCenter);
        Stretch(text.rectTransform, 10, 5);
        button.onClick.AddListener(() => click?.Invoke());
        PaytakCozyTheme.Apply(button);
        return button;
    }

    static void Stretch(RectTransform rect, float horizontal = 0, float vertical = 0)
    {
        rect.anchorMin = Vector2.zero;
        rect.anchorMax = Vector2.one;
        rect.offsetMin = new Vector2(horizontal, vertical);
        rect.offsetMax = new Vector2(-horizontal, -vertical);
    }

    static void Anchor(RectTransform rect, Vector2 anchor, Vector2 pivot, Vector2 position, Vector2 size)
    {
        rect.anchorMin = rect.anchorMax = anchor;
        rect.pivot = pivot;
        rect.anchoredPosition = position;
        rect.sizeDelta = size;
    }

    void RefreshSafeArea(bool force)
    {
        var screen = new Vector2Int(Screen.width, Screen.height);
        Rect area = Screen.safeArea;
        if (!force && area == lastSafeArea && screen == lastScreen) return;
        lastSafeArea = area;
        lastScreen = screen;
        if (!safeArea || screen.x <= 0 || screen.y <= 0) return;
        safeArea.anchorMin = new Vector2(area.xMin / screen.x, area.yMin / screen.y);
        safeArea.anchorMax = new Vector2(area.xMax / screen.x, area.yMax / screen.y);
        safeArea.offsetMin = safeArea.offsetMax = Vector2.zero;
    }
}
