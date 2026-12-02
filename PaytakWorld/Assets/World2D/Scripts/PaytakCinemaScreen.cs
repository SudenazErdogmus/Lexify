using System;
using UnityEngine;
using UnityEngine.UI;
using UnityEngine.Video;

/// <summary>
/// Optional video projected into the existing illustrated cinema screen. Does
/// not pause Paytak, own input, change rooms, award gold or touch player saves.
/// An empty clip deliberately leaves the original parchment screen visible.
/// </summary>
[DisallowMultipleComponent]
[DefaultExecutionOrder(110)]
public sealed class PaytakCinemaScreen : MonoBehaviour
{
    [Header("Optional film slot")]
    public VideoClip cinemaClip;
    [Tooltip("Optional compatibility source for the previously assigned Cinema Clip.")]
    public CozyActivityVideoPlayer previousVideoSlots;
    [Header("Screen placement")]
    [Tooltip("Blank projection area inside Cinema_Screen's visible sprite bounds; origin bottom left.")]
    public Rect blankScreenRect = new Rect(.055f, .18f, .89f, .72f);
    [Range(.1f, 1.5f)] public float fadeSeconds = .4f;
    [Range(256, 4096)] public int maximumRenderDimension = 1920;
    [Range(0f, 1f)] public float volume = .35f;
    [Min(1f)] public float prepareTimeoutSeconds = 12f;
    [Min(1f)] public float firstFrameTimeoutSeconds = 6f;

    [Tooltip("Show film and live Paytak in the illustrated split view.")] public bool splitView = true;
    public Texture SplitPicture => session!=null && session.firstFrame && session.output ? session.output : null;
    public float SplitOpacity => session!=null && session.opacity ? session.opacity.alpha : 0f;
    public bool IsWatching { get; private set; }
    public bool IsPlaying => IsWatching && session != null && session.firstFrame && session.player && session.player.isPlaying;
    public bool IsPreparing => IsWatching && session != null && !session.firstFrame && string.IsNullOrEmpty(session.error);
    public bool HasClip => cinemaClip || (previousVideoSlots && previousVideoSlots.cinemaClip);
    public string Status { get; private set; } = "Video alanı hazır · Klip bekleniyor";
    public string LastError { get; private set; } = "";

    sealed class Session
    {
        public GameObject owner;
        public RectTransform rectangle, pictureRect;
        public Canvas canvas;
        public CanvasGroup opacity;
        public RawImage picture;
        public VideoPlayer player;
        public AudioSource audio;
        public RenderTexture output;
        public float age, firstFrameAge, fade, aspect = 16f / 9f;
        public bool prepared, firstFrame, started;
        public string error;
        public VideoPlayer.EventHandler preparedHandler;
        public VideoPlayer.FrameReadyEventHandler frameHandler;
        public VideoPlayer.ErrorEventHandler errorHandler;
    }

    SpriteRenderer illustratedScreen;
    Session session;
    bool paused;

    public void SetFallbackPlayer(CozyActivityVideoPlayer player) { previousVideoSlots = player; }

    public bool Begin(SpriteRenderer screen, VideoClip fallback = null)
    {
        Stop();
        if (!isActiveAndEnabled || !screen || !screen.sprite || !screen.gameObject.activeInHierarchy)
        {
            Status = "Önce sinema perdesini yerleştir.";
            return false;
        }
        illustratedScreen = screen;
        IsWatching = true;
        LastError = "";
        VideoClip selected = cinemaClip ? cinemaClip : fallback ? fallback : previousVideoSlots ? previousVideoSlots.cinemaClip : null;
        if (!selected)
        {
            Status = "Video alanı hazır · Klip bekleniyor";
            return true;
        }
        var pending = new Session();
        session = pending;
        try
        {
            CreateSurface(pending, selected);
            Status = "Film hazırlanıyor…";
            pending.player.Prepare();
            return true;
        }
        catch (Exception exception)
        {
            Fail(pending, exception.Message);
            return true; // The cozy viewing pose can continue on the blank screen.
        }
    }

    void CreateSurface(Session pending, VideoClip clip)
    {
        pending.owner = new GameObject("Paytak cinema projection", typeof(RectTransform), typeof(Canvas), typeof(CanvasGroup));
        pending.owner.transform.SetParent(transform, false);
        pending.rectangle = pending.owner.GetComponent<RectTransform>();
        pending.canvas = pending.owner.GetComponent<Canvas>();
        pending.canvas.renderMode = RenderMode.WorldSpace;
        pending.canvas.overrideSorting = true;
        pending.canvas.enabled = !splitView;
        pending.canvas.worldCamera = Camera.main;
        pending.opacity = pending.owner.GetComponent<CanvasGroup>();
        pending.opacity.alpha = 0;
        pending.opacity.blocksRaycasts = false;
        pending.opacity.interactable = false;
        var pictureObject = new GameObject("Film inside illustrated screen", typeof(RectTransform), typeof(RawImage));
        pictureObject.transform.SetParent(pending.rectangle, false);
        pending.pictureRect = pictureObject.GetComponent<RectTransform>();
        pending.pictureRect.anchorMin = pending.pictureRect.anchorMax = pending.pictureRect.pivot = new Vector2(.5f, .5f);
        pending.picture = pictureObject.GetComponent<RawImage>();
        pending.picture.raycastTarget = false;
        pending.picture.color = Color.white;

        int width = (int)Math.Max(16u, clip.width), height = (int)Math.Max(16u, clip.height);
        float ratio = Mathf.Min(1, Mathf.Clamp(maximumRenderDimension, 256, 4096) / (float)Mathf.Max(width, height));
        width = Mathf.Max(16, Mathf.RoundToInt(width * ratio));
        height = Mathf.Max(16, Mathf.RoundToInt(height * ratio));
        width += width % 2; height += height % 2;
        pending.output = new RenderTexture(width, height, 0, RenderTextureFormat.ARGB32)
        { name = "Paytak cinema render texture", filterMode = FilterMode.Bilinear, wrapMode = TextureWrapMode.Clamp, useMipMap = false, autoGenerateMips = false };
        if (!pending.output.Create()) throw new InvalidOperationException("Sinema görüntü alanı oluşturulamadı.");
        RenderTexture previous = RenderTexture.active;
        try { RenderTexture.active = pending.output; GL.Clear(false, true, Color.clear); }
        finally { RenderTexture.active = previous; }
        pending.picture.texture = pending.output;
        float pixelAspect = clip.pixelAspectRatioDenominator > 0 ? clip.pixelAspectRatioNumerator / (float)clip.pixelAspectRatioDenominator : 1;
        pending.aspect = width / (float)height * Mathf.Max(.01f, pixelAspect);
        pending.audio = pending.owner.AddComponent<AudioSource>();
        pending.audio.playOnAwake = false; pending.audio.spatialBlend = 0; pending.audio.volume = 0;
        pending.player = pending.owner.AddComponent<VideoPlayer>();
        pending.player.playOnAwake = false;
        pending.player.source = VideoSource.VideoClip;
        pending.player.clip = clip;
        pending.player.renderMode = VideoRenderMode.RenderTexture;
        pending.player.targetTexture = pending.output;
        pending.player.aspectRatio = VideoAspectRatio.FitInside;
        pending.player.isLooping = true;
        pending.player.waitForFirstFrame = true;
        pending.player.skipOnDrop = true;
        if (clip.audioTrackCount > 0)
        {
            pending.player.audioOutputMode = VideoAudioOutputMode.AudioSource;
            pending.player.controlledAudioTrackCount = 1;
            pending.player.EnableAudioTrack(0, true);
            pending.player.SetTargetAudioSource(0, pending.audio);
        }
        else pending.player.audioOutputMode = VideoAudioOutputMode.None;
        pending.preparedHandler = player => { if (Current(pending)) pending.prepared = true; };
        pending.frameHandler = (player, index) =>
        {
            if (!Current(pending)) return;
            pending.firstFrame = true;
            player.sendFrameReadyEvents = false;
        };
        pending.errorHandler = (player, message) => { if (Current(pending)) pending.error = message; };
        pending.player.prepareCompleted += pending.preparedHandler;
        pending.player.frameReady += pending.frameHandler;
        pending.player.errorReceived += pending.errorHandler;
        pending.player.sendFrameReadyEvents = true;
        LayoutSurface(pending);
    }

    bool Current(Session candidate) => IsWatching && candidate != null && ReferenceEquals(session, candidate);

    void Update()
    {
        if (!IsWatching || paused) return;
        if (!illustratedScreen || !illustratedScreen.sprite || !illustratedScreen.gameObject.activeInHierarchy)
        { Stop(); return; }
        Session current = session;
        if (current == null) return;
        if (!current.owner || !current.player || !current.output || !current.opacity || !current.picture)
        { Fail(current, "Sinema görüntü bağlantısı kaldırıldı."); return; }
        if (!string.IsNullOrEmpty(current.error)) { Fail(current, current.error); return; }
        float delta = Mathf.Min(Time.unscaledDeltaTime, .1f);
        current.age += delta;
        if (!current.prepared)
        {
            if (current.age > Mathf.Max(1, prepareTimeoutSeconds)) Fail(current, "Video hazırlama zaman aşımı.");
            return;
        }
        if (!current.started)
        {
            try { current.player.Play(); current.started = true; }
            catch (Exception exception) { Fail(current, exception.Message); return; }
        }
        if (!current.firstFrame)
        {
            current.firstFrameAge += delta;
            if (current.firstFrameAge > Mathf.Max(1, firstFrameTimeoutSeconds)) Fail(current, "Videonun ilk karesi alınamadı.");
            return;
        }
        current.fade = Mathf.MoveTowards(current.fade, 1, delta / Mathf.Max(.05f, fadeSeconds));
        current.opacity.alpha = Mathf.SmoothStep(0, 1, current.fade);
        if (current.audio) current.audio.volume = Mathf.Clamp01(volume) * current.opacity.alpha;
        Status = "İyi seyirler";
    }

    void LateUpdate()
    {
        if (IsWatching && session != null && illustratedScreen && illustratedScreen.sprite) LayoutSurface(session);
    }

    void LayoutSurface(Session current)
    {
        if (current == null || !current.rectangle || !current.pictureRect || !current.canvas || !illustratedScreen) return;
        Rect area = blankScreenRect;
        if (area.width <= 0 || area.height <= 0) area = new Rect(.055f, .18f, .89f, .72f);
        area = Rect.MinMaxRect(Mathf.Clamp01(area.xMin), Mathf.Clamp01(area.yMin), Mathf.Clamp01(area.xMax), Mathf.Clamp01(area.yMax));
        Bounds b = illustratedScreen.bounds;
        Vector2 size = new Vector2(Mathf.Max(.01f, b.size.x * area.width), Mathf.Max(.01f, b.size.y * area.height));
        Vector3 scale = transform.lossyScale;
        current.rectangle.localScale = new Vector3(1 / Mathf.Max(.001f, Mathf.Abs(scale.x)), 1 / Mathf.Max(.001f, Mathf.Abs(scale.y)), 1);
        current.rectangle.SetPositionAndRotation(new Vector3(b.min.x + b.size.x * area.center.x,
            b.min.y + b.size.y * area.center.y, illustratedScreen.transform.position.z - .02f), Quaternion.identity);
        current.rectangle.sizeDelta = size;
        current.canvas.enabled = !splitView;
        current.canvas.sortingLayerID = illustratedScreen.sortingLayerID;
        current.canvas.sortingOrder = illustratedScreen.sortingOrder + 1;
        float aspect = Mathf.Max(.01f, current.aspect);
        float fitWidth = Mathf.Min(size.x, size.y * aspect);
        current.pictureRect.sizeDelta = new Vector2(fitWidth, fitWidth / aspect);
        current.pictureRect.anchoredPosition = Vector2.zero;
    }

    void Fail(Session failed, string message)
    {
        if (!ReferenceEquals(session, failed)) { DisposeSession(failed); return; }
        LastError = string.IsNullOrEmpty(message) ? "Video açılamadı." : message;
        Status = "Klip açılamadı · Sinema pozu devam ediyor";
        session = null;
        DisposeSession(failed);
    }

    public void Stop()
    {
        Session previous = session;
        session = null; illustratedScreen = null;
        IsWatching = false; paused = false;
        DisposeSession(previous);
        Status = "Video alanı hazır · Klip bekleniyor";
    }

    void DisposeSession(Session old)
    {
        if (old == null) return;
        if (old.player)
        {
            old.player.prepareCompleted -= old.preparedHandler;
            old.player.frameReady -= old.frameHandler;
            old.player.errorReceived -= old.errorHandler;
            old.player.sendFrameReadyEvents = false;
            try { old.player.Stop(); }
            catch (Exception exception) { LastError = "Video kapatılırken: " + exception.Message; }
            old.player.targetTexture = null;
        }
        if (old.picture) old.picture.texture = null;
        if (old.audio) old.audio.Stop();
        if (old.owner) { old.owner.SetActive(false); Destroy(old.owner); }
        if (old.output) { old.output.Release(); Destroy(old.output); }
    }
    void OnApplicationPause(bool value)
    {
        paused = value;
        if (session == null || !session.player || !session.started) return;
        try { if (value) session.player.Pause(); else session.player.Play(); }
        catch (Exception exception) { Fail(session, exception.Message); }
    }
    void OnDisable() { Stop(); }
    void OnDestroy() { Stop(); }
}
