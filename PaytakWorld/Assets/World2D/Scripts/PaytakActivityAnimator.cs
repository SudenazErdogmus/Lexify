using System;
using UnityEngine;
using UnityEngine.Rendering;

/// <summary>
/// Plays registered opaque cel frames. A character's ink is never crossfaded
/// against a second translucent copy, so dark markings cannot wash out during
/// frame/pose changes. Movement, camera fades and rewards belong to the controller.
/// </summary>
[DisallowMultipleComponent]
[DefaultExecutionOrder(100)]
public sealed class PaytakActivityAnimator : MonoBehaviour
{
    [Serializable] public sealed class Atlas
    {
        public Texture2D texture;
        public Vector2Int grid = new Vector2Int(3, 2);
        [Tooltip("Shared crop inside every atlas cell, normalized from bottom left.")]
        public Rect cellBounds = new Rect(0, 0, 1, 1);
        [Tooltip("Per-frame horizontal registration correction, in source pixels.")]
        public float[] horizontalCorrections = new float[0];
        [Tooltip("Distance in source pixels from the crop bottom to the visible foot contact. The Editor setup fills this array.")]
        public float[] footCorrections = new float[0];
        [NonSerialized] public Sprite[] frames;
    }

    [Header("Hand-drawn animation sheets")]
    public Atlas reading = new Atlas(), tea = new Atlas(), chopping = new Atlas(), stirring = new Atlas();
    public Atlas eating = new Atlas(), cinema = new Atlas(), carrying = new Atlas();
    [Range(4f, 5f)] public float loopSeconds = 4.8f;
    [Tooltip("Pose height eases over this duration; the fur always remains opaque.")]
    [Range(.05f, .35f)] public float activityFadeSeconds = .18f;
    [Tooltip("Retained for scene compatibility. Cel opacity blending is disabled to prevent white/dark flicker.")]
    [Range(0f, .20f)] public float frameDissolveSeconds = 0f;
    public bool Paused { get; set; }
    public bool IsLooping => initialized && !string.IsNullOrEmpty(state);
    public string CurrentState => state;
    public float NormalizedTime => Mathf.Repeat(clock / LoopDuration, 1f);
    float LoopDuration => state == "carry" ? 2.4f : Mathf.Clamp(loopSeconds, 4, 5);

    SpriteRenderer target;
    SortingGroup drawingGroup;
    Material sharedInkMaterial;
    string state = "";
    float clock, stateAge, desiredHeight, previousHeight, capturedHeight;
    bool initialized;

    public void Initialize(SpriteRenderer renderer)
    {
        if (!renderer) return;
        if (initialized && target == renderer) return;
        if (initialized) ReleaseFrames();
        target = renderer;
        sharedInkMaterial = renderer.sharedMaterial;
        drawingGroup = renderer.GetComponent<SortingGroup>();
        if (!drawingGroup) drawingGroup = renderer.gameObject.AddComponent<SortingGroup>();
        foreach (var atlas in Atlases()) Build(atlas);
        // Old runtime clones may survive an Editor play session with domain
        // reload disabled. Disable only the two names owned by this animator.
        foreach (Transform child in target.transform)
            if (child.name == "Paytak next cel" || child.name == "Paytak pose transition")
                child.gameObject.SetActive(false);
        initialized = true;
        RestoreOpaqueInk();
        SyncSorting();
    }

    Atlas[] Atlases() => new[] { reading, tea, chopping, stirring, eating, cinema, carrying };

    /// <summary>Build new optional clips without invalidating existing reading/tea sprite references.</summary>
    public void BuildOptionalAtlases()
    {
        if (!initialized || !target) return;
        if (eating != null && (eating.frames == null || eating.frames.Length == 0)) Build(eating);
        if (cinema != null && (cinema.frames == null || cinema.frames.Length == 0)) Build(cinema);
        if (carrying != null && (carrying.frames == null || carrying.frames.Length == 0)) Build(carrying);
    }

    /// <summary>Rebuild all clips; the controller must reacquire FirstFrame references afterwards.</summary>
    public void RebuildAtlases()
    {
        if (!initialized || !target) return;
        StopLoop(); ReleaseFrames();
        foreach (var atlas in Atlases()) Build(atlas);
    }

    static void Build(Atlas atlas)
    {
        if (atlas == null || !atlas.texture) return;
        int columns = Mathf.Clamp(atlas.grid.x, 1, 16), rows = Mathf.Clamp(atlas.grid.y, 1, 16);
        Rect crop = atlas.cellBounds;
        if (crop.width <= 0 || crop.height <= 0 || crop.x < 0 || crop.y < 0 || crop.xMax > 1.001f || crop.yMax > 1.001f)
            crop = new Rect(0, 0, 1, 1);
        float width = atlas.texture.width / (float)columns, height = atlas.texture.height / (float)rows;
        atlas.frames = new Sprite[columns * rows];
        for (int y = 0; y < rows; y++) for (int x = 0; x < columns; x++)
        {
            int index = y * columns + x;
            float horizontal = ValueAt(atlas.horizontalCorrections, index);
            float foot = Mathf.Clamp(ValueAt(atlas.footCorrections, index), 0, crop.height * height);
            Vector2 pivot = new Vector2(.5f - horizontal / (crop.width * width), foot / (crop.height * height));
            Rect pixels = new Rect((x + crop.x) * width, (rows - y - 1 + crop.y) * height, crop.width * width, crop.height * height);
            // Floating cell sizes are valid, but tiny import rounding errors
            // must not create an out-of-texture rectangle on the final row.
            pixels.xMin = Mathf.Max(0, pixels.xMin); pixels.yMin = Mathf.Max(0, pixels.yMin);
            pixels.xMax = Mathf.Min(atlas.texture.width, pixels.xMax); pixels.yMax = Mathf.Min(atlas.texture.height, pixels.yMax);
            if (pixels.width <= 0 || pixels.height <= 0) continue;
            atlas.frames[index] = Sprite.Create(atlas.texture, pixels, pivot, 100, 0, SpriteMeshType.FullRect);
            atlas.frames[index].name = atlas.texture.name + " cel " + index;
        }
    }

    static float ValueAt(float[] values, int index)
    {
        if (values == null || index < 0 || index >= values.Length || float.IsNaN(values[index]) || float.IsInfinity(values[index])) return 0;
        return values[index];
    }

    public Sprite FirstFrame(string key)
    {
        Atlas atlas = Select(key);
        if (atlas == null || atlas.frames == null) return null;
        for (int i = 0; i < atlas.frames.Length; i++) if (atlas.frames[i]) return atlas.frames[i];
        return null;
    }
    public bool HasFrames(string key) => FirstFrame(key);

    Atlas Select(string key)
    {
        switch (key)
        {
            case "read": case "reading": return reading;
            case "tea": case "brew": case "coffee": return tea;
            case "chop": return chopping;
            case "stir": return stirring;
            case "eat": case "eating": return eating;
            case "cinema": case "popcorn": return cinema;
            case "carry": return carrying;
            default: return null;
        }
    }

    public void CapturePose() { if (target && target.sprite) capturedHeight = target.bounds.size.y; }

    public void SetState(string value, float worldHeight)
    {
        desiredHeight = Mathf.Max(0, worldHeight);
        if (!initialized || !target) return;
        value = value ?? "";
        if (state == value) return;
        if (string.IsNullOrEmpty(value) || !HasFrames(value)) { StopLoop(); return; }
        previousHeight = capturedHeight > .001f ? capturedHeight : target.bounds.size.y;
        state = value; clock = stateAge = 0;
        RestoreOpaqueInk();
    }

    public void StopLoop()
    {
        state = ""; clock = stateAge = 0;
        RestoreOpaqueInk();
    }

    void SyncSorting()
    {
        if (!drawingGroup || !target) return;
        drawingGroup.sortingLayerID = target.sortingLayerID;
        drawingGroup.sortingOrder = target.sortingOrder;
    }

    void RestoreOpaqueInk()
    {
        if (!target) return;
        // Retain the atmosphere's RGB tint. Never assign Color.white here.
        Color ink = target.color;
        ink.a = 1f;
        target.color = ink;
        if (sharedInkMaterial && target.sharedMaterial != sharedInkMaterial) target.sharedMaterial = sharedInkMaterial;
    }

    void LateUpdate()
    {
        if (!initialized || !target) return;
        SyncSorting();
        RestoreOpaqueInk();
        if (Paused || string.IsNullOrEmpty(state)) return;
        Atlas atlas = Select(state);
        if (atlas == null || atlas.frames == null || atlas.frames.Length == 0) { StopLoop(); return; }
        clock += Time.deltaTime; stateAge += Time.deltaTime;
        float duration = LoopDuration;
        int index = Mathf.Clamp(Mathf.FloorToInt(Mathf.Repeat(clock, duration) / duration * atlas.frames.Length), 0, atlas.frames.Length - 1);
        Sprite frame = atlas.frames[index];
        if (!frame) frame = FirstFrame(state);
        if (!frame) { StopLoop(); return; }
        target.sprite = frame;
        if (desiredHeight > .001f)
        {
            float ease = Mathf.SmoothStep(0, 1, Mathf.Clamp01(stateAge / Mathf.Max(.01f, activityFadeSeconds)));
            float height = Mathf.Lerp(previousHeight > .001f ? previousHeight : desiredHeight, desiredHeight, ease);
            float scale = height / Mathf.Max(.001f, frame.bounds.size.y);
            float breath = 1f + .0125f * (1f + Mathf.Sin(Time.time * 1.55f));
            target.transform.localScale = new Vector3(scale, scale * breath, scale);
        }
    }

    void OnDisable() { StopLoop(); }
    void ReleaseFrames()
    {
        foreach (var atlas in Atlases()) if (atlas != null && atlas.frames != null)
        {
            foreach (var frame in atlas.frames) if (frame) Destroy(frame);
            atlas.frames = null;
        }
    }
    void OnDestroy() { ReleaseFrames(); }
}
