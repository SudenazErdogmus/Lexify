using System;
using System.Collections.Generic;
using UnityEngine;

public enum PaytakWeather { Automatic, LightRain, Mist, Sunset }

/// <summary>
/// Gentle world-only lighting, window-clipped rain and quiet optional audio.
/// Window rectangles use normalized background coordinates, origin bottom-left.
/// No UI canvas, economy, input, scene or PlayerPrefs state is modified here.
/// </summary>
[DisallowMultipleComponent]
[DefaultExecutionOrder(80)]
public sealed class PaytakAtmosphere : MonoBehaviour
{
    [Header("Slow weather")]
    public PaytakWeather weather = PaytakWeather.Automatic;
    [Min(20)] public float phaseSeconds = 120f;
    [Range(5, 90)] public float transitionSeconds = 35f;
    [Range(0f, 1f)] public float rainOpacity = .24f;
    [Range(0f, 1f)] public float mistOpacity = .22f;
    [Range(.1f, 2f)] public float rainSpeed = .55f;
    [Header("Optional recordings — procedural fallback when empty")]
    public AudioClip rainClip;
    public AudioClip pageClip;
    public AudioClip stirClip;
    public AudioClip chopClip;
    public AudioClip teaClip;
    public AudioClip completionClip;
    [Header("Cinema lighting")]
    [Range(.35f, 1f)] public float cinemaBrightness = .64f;
    [Range(.15f, 3f)] public float cinemaFadeSeconds = .8f;
    [Range(0f, .5f)] public float rainVolume = .075f;
    [Range(0f, .5f)] public float activityVolume = .12f;
    [Tooltip("A video with its own sound can temporarily duck procedural sounds.")]
    public bool duckForVideo;

    const int MaximumWindows = 8;
    const int DropsPerWindow = 18;
    const int ForestDrops = 64;
    readonly Color[] weatherTints =
    {
        new Color(.90f, .92f, .94f, 1),
        new Color(.93f, .94f, .92f, 1),
        new Color(1f, .93f, .84f, 1)
    };
    sealed class Drop
    {
        public SpriteRenderer renderer;
        public float x, y, speed, length;
    }
    sealed class TintedSprite
    {
        public SpriteRenderer renderer;
        public Color original;
    }
    readonly List<TintedSprite> subjects = new List<TintedSprite>();
    readonly List<AudioClip> generatedClips = new List<AudioClip>();
    readonly Rect[] panes = new Rect[MaximumWindows];
    readonly SpriteRenderer[] fog = new SpriteRenderer[MaximumWindows];
    readonly Drop[] drops = new Drop[MaximumWindows * DropsPerWindow];
    SpriteRenderer background;
    Color originalBackground = Color.white;
    Sprite lineSprite, fogSprite;
    Texture2D lineTexture, fogTexture;
    GameObject effectsRoot;
    AudioSource ambience, interactions;
    AudioClip generatedRain, generatedPage, generatedStir, generatedChop, generatedTea, generatedBell;
    int room, paneCount;
    float weatherTime, motionTime, nextPulse;
    bool initialized, applicationPaused, cinemaDim;
    float dimLevel = 1f, dimVelocity;
    public float CinemaBrightness => dimLevel;
    public Color SceneTint { get; private set; } = Color.white;
    public string WeatherLabel { get; private set; } = "Hafif yağmur";

    /// <summary>
    /// Call after assigning/rescaling the room's background. Indoor panes should
    /// describe the glass only, excluding frames, wall and curtains. An indoor
    /// room with no panes has no visible rain; its quiet distant ambience remains.
    /// </summary>
    public void Configure(int roomId, SpriteRenderer roomBackground, Rect[] normalizedWindows)
    {
        Initialize();
        if (background != roomBackground)
        {
            if (background) background.color = originalBackground;
            background = roomBackground;
            if (background) originalBackground = background.color;
        }
        room = roomId; paneCount = 0;
        if (room != 4) cinemaDim = false;
        if (room == 0) panes[paneCount++] = new Rect(0, 0, 1, 1);
        else if (normalizedWindows != null)
        {
            for (int i = 0; i < normalizedWindows.Length && paneCount < MaximumWindows; i++)
            {
                Rect input = normalizedWindows[i];
                float x0 = Mathf.Clamp01(input.xMin), x1 = Mathf.Clamp01(input.xMax);
                float y0 = Mathf.Clamp01(input.yMin), y1 = Mathf.Clamp01(input.yMax);
                if (x1 > x0 && y1 > y0) panes[paneCount++] = Rect.MinMaxRect(x0, y0, x1, y1);
            }
        }
        int order = background ? background.sortingOrder + 1 : -19;
        int layer = background ? background.sortingLayerID : 0;
        for (int i = 0; i < fog.Length; i++)
        {
            if(!fog[i]) continue;
            fog[i].sortingLayerID = layer; fog[i].sortingOrder = order;
            fog[i].enabled = i < paneCount;
        }
        for (int i = 0; i < drops.Length; i++)
        {
            if(drops[i]==null || !drops[i].renderer) continue;
            drops[i].renderer.sortingLayerID = layer;
            drops[i].renderer.sortingOrder = order + 1;
            drops[i].renderer.enabled = false;
        }
        float initialRain, initialHaze;
        EvaluateWeather(out initialRain, out initialHaze);
        SceneTint = new Color(SceneTint.r * dimLevel, SceneTint.g * dimLevel, SceneTint.b * dimLevel, 1f);
        ApplyTint();
        if (isActiveAndEnabled && !applicationPaused && ambience && !ambience.isPlaying) ambience.Play();
    }

    public void SetCinemaDim(bool value) { cinemaDim = value && room == 4; }

    /// <summary>Optional: register characters/furniture once for the same gentle light tint.</summary>
    public void RegisterTint(SpriteRenderer renderer)
    {
        if (!renderer || renderer == background) return;
        for (int i = 0; i < subjects.Count; i++) if (subjects[i] != null && subjects[i].renderer == renderer) return;
        Color original = renderer.color;
        subjects.Add(new TintedSprite { renderer = renderer, original = original });
        renderer.color = Multiply(original, SceneTint);
    }

    public void Pulse(string kind)
    {
        bool completion = kind == "done" || kind == "bell";
        if (!isActiveAndEnabled || applicationPaused || (!completion && (duckForVideo || Time.unscaledTime < nextPulse))) return;
        Initialize();
        AudioClip clip;
        switch (kind)
        {
            case "page": clip = pageClip ? pageClip : generatedPage; break;
            case "stir": clip = stirClip ? stirClip : generatedStir; break;
            case "chop": clip = chopClip ? chopClip : generatedChop; break;
            case "tea": clip = teaClip ? teaClip : generatedTea; break;
            case "done": case "bell": clip = completionClip ? completionClip : generatedBell; break;
            default: return;
        }
        if (!clip || !interactions) return;
        nextPulse = Time.unscaledTime + Mathf.Min(.35f, clip.length * .65f);
        interactions.volume = activityVolume;
        interactions.PlayOneShot(clip, 1f);
    }

    void Initialize()
    {
        if (initialized) return;
        initialized = true;
        effectsRoot = new GameObject("Paytak weather — clipped to windows");
        effectsRoot.transform.SetParent(transform, false);
        lineTexture = new Texture2D(1, 1, TextureFormat.RGBA32, false) { name = "Paytak rain line", filterMode = FilterMode.Bilinear };
        lineTexture.SetPixel(0, 0, Color.white); lineTexture.Apply();
        lineSprite = Sprite.Create(lineTexture, new Rect(0, 0, 1, 1), new Vector2(.5f, .5f), 1);
        lineSprite.name = "Paytak rain line";
        fogTexture = MakeFog();
        fogSprite = Sprite.Create(fogTexture, new Rect(0, 0, fogTexture.width, fogTexture.height), new Vector2(.5f, .5f), fogTexture.width);
        fogSprite.name = "Paytak soft window haze";
        for (int i = 0; i < fog.Length; i++) fog[i] = MakeRenderer("Window haze " + (i + 1), fogSprite);
        var random = new System.Random(1989);
        for (int i = 0; i < drops.Length; i++)
            drops[i] = new Drop
            {
                renderer = MakeRenderer("Rain " + (i + 1), lineSprite),
                x = (float)random.NextDouble(), y = (float)random.NextDouble(),
                speed = Mathf.Lerp(.65f, 1.15f, (float)random.NextDouble()),
                length = Mathf.Lerp(.04f, .08f, (float)random.NextDouble())
            };
        generatedRain = MakeRain();
        generatedPage = MakeSound("page", .32f);
        generatedStir = MakeSound("stir", .50f);
        generatedChop = MakeSound("chop", .17f);
        generatedTea = MakeSound("tea", .65f);
        generatedBell = MakeBell();
        ambience = MakeAudioSource("Quiet rain ambience"); ambience.loop = true;
        ambience.clip = rainClip ? rainClip : generatedRain; ambience.volume = 0;
        interactions = MakeAudioSource("Quiet activity sounds");
        if (isActiveAndEnabled && !applicationPaused) ambience.Play();
    }
    SpriteRenderer MakeRenderer(string label, Sprite sprite)
    {
        var child = new GameObject(label);
        child.transform.SetParent(effectsRoot.transform, false);
        var renderer = child.AddComponent<SpriteRenderer>();
        renderer.sprite = sprite; renderer.enabled = false;
        return renderer;
    }
    AudioSource MakeAudioSource(string label)
    {
        var child = new GameObject(label);
        child.transform.SetParent(effectsRoot.transform, false);
        var source = child.AddComponent<AudioSource>();
        source.playOnAwake = false; source.spatialBlend = 0;
        source.priority = 160; source.volume = 0;
        return source;
    }

    void Update()
    {
        if (!initialized || !background || !background.sprite || applicationPaused) return;
        float delta = Mathf.Min(Time.unscaledDeltaTime, .1f);
        weatherTime += delta;
        motionTime += delta * Mathf.Max(.1f, rainSpeed);
        float rain, haze;
        EvaluateWeather(out rain, out haze);
        dimLevel = Mathf.SmoothDamp(dimLevel, cinemaDim ? Mathf.Clamp(cinemaBrightness, .35f, 1f) : 1f,
            ref dimVelocity, Mathf.Max(.05f, cinemaFadeSeconds), Mathf.Infinity, delta);
        Color baseTint = SceneTint;
        SceneTint = new Color(baseTint.r * dimLevel, baseTint.g * dimLevel, baseTint.b * dimLevel, 1f);
        ApplyTint();
        AudioClip wanted = rainClip ? rainClip : generatedRain;
        if(ambience) {
            if (ambience.clip != wanted) { ambience.clip = wanted; if(wanted)ambience.Play(); }
            float level = rainVolume * rain * (room == 0 ? 1 : .52f) * (duckForVideo ? .3f : 1f);
            ambience.volume = Mathf.MoveTowards(ambience.volume, level, delta * .035f);
        }
        Bounds bounds = background.bounds;
        for (int p = 0; p < fog.Length; p++)
        {
            SpriteRenderer renderer = fog[p];
            if(!renderer || !fogSprite)continue;
            renderer.enabled = p < paneCount && haze > .005f;
            if (!renderer.enabled) continue;
            Rect world = WindowWorld(bounds, panes[p]);
            renderer.transform.position = new Vector3(world.center.x, world.center.y, background.transform.position.z);
            renderer.transform.localScale = new Vector3(world.width, world.height / fogSprite.bounds.size.y, 1);
            renderer.color = new Color(.82f, .86f, .84f,
                mistOpacity * haze * (.86f + .14f * Mathf.Sin(motionTime * .28f + p)));
        }
        int count = room == 0 ? ForestDrops : paneCount * DropsPerWindow;
        for (int i = 0; i < drops.Length; i++)
        {
            Drop drop = drops[i];
            if(drop==null || !drop.renderer)continue;
            bool visible = i < count && paneCount > 0 && rain > .005f;
            drop.renderer.enabled = visible;
            if (!visible) continue;
            int pane = room == 0 ? 0 : i / DropsPerWindow;
            Rect world = WindowWorld(bounds, panes[pane]);
            float phase = Mathf.Repeat(drop.y - motionTime * drop.speed * .33f, 1);
            float y = Mathf.Lerp(world.yMin, world.yMax, phase);
            float x = Mathf.Lerp(world.xMin, world.xMax, Mathf.Clamp01(drop.x + .012f * Mathf.Sin(motionTime * .23f + i)));
            float length = Mathf.Min(world.height * drop.length, room == 0 ? .20f : .12f);
            // Both ends and the line thickness fit inside the glass rectangle.
            float width = Mathf.Min(world.width * .008f, room == 0 ? .012f : .008f);
            float left = world.xMin + width, right = world.xMax - width;
            Vector2 a = new Vector2(Mathf.Clamp(x, left, right), Mathf.Min(world.yMax - width, y + length));
            Vector2 b = new Vector2(Mathf.Clamp(x - length * .12f, left, right), Mathf.Max(world.yMin + width, y));
            float visibleLength = Vector2.Distance(a, b);
            if (visibleLength < width || world.width <= width * 2 || world.height <= width * 2)
            { drop.renderer.enabled = false; continue; }
            drop.renderer.transform.position = new Vector3((a.x + b.x) * .5f, (a.y + b.y) * .5f, background.transform.position.z);
            drop.renderer.transform.rotation = Quaternion.Euler(0, 0, Mathf.Atan2(a.y - b.y, a.x - b.x) * Mathf.Rad2Deg - 90f);
            drop.renderer.transform.localScale = new Vector3(width, visibleLength, 1);
            float edge = Mathf.SmoothStep(0, 1, Mathf.Min(phase, 1 - phase) * 12f);
            drop.renderer.color = new Color(.76f, .82f, .86f, rainOpacity * rain * edge);
        }
    }

    void ApplyTint()
    {
        if (background) background.color = Multiply(originalBackground, SceneTint);
        for (int i = subjects.Count - 1; i >= 0; i--)
        {
            var subject = subjects[i];
            if (subject == null || !subject.renderer) { subjects.RemoveAt(i); continue; }
            Color tint = Multiply(subject.original, SceneTint);
            // Opacity belongs to the owner, while all animated RGB uses the
            // same original ink and current weather value, never accumulated tint.
            tint.a = subject.renderer.color.a;
            subject.renderer.color = tint;
        }
    }

    void EvaluateWeather(out float rain, out float haze)
    {
        int current, next; float blend;
        if (weather == PaytakWeather.Automatic)
        {
            float length = Mathf.Max(20, phaseSeconds);
            float phase = Mathf.Repeat(weatherTime, length * 3f) / length;
            current = Mathf.FloorToInt(phase); next = (current + 1) % 3;
            float transition = Mathf.Clamp(transitionSeconds / length, .02f, .9f);
            blend = Mathf.SmoothStep(0, 1, Mathf.InverseLerp(1 - transition, 1, phase - current));
        }
        else { current = Mathf.Clamp((int)weather - 1, 0, 2); next = current; blend = 0; }
        SceneTint = Color.Lerp(weatherTints[current], weatherTints[next], blend);
        rain = Mathf.Lerp(current == 0 ? 1 : 0, next == 0 ? 1 : 0, blend);
        haze = Mathf.Lerp(current == 1 ? 1 : current == 0 ? .18f : .03f,
            next == 1 ? 1 : next == 0 ? .18f : .03f, blend);
        int label = blend > .5f ? next : current;
        WeatherLabel = label == 0 ? "Hafif yağmur" : label == 1 ? "Sisli / bulutlu" : "Yumuşak gün batımı";
    }
    static Rect WindowWorld(Bounds b, Rect normalized)
    {
        return new Rect(b.min.x + normalized.x * b.size.x, b.min.y + normalized.y * b.size.y,
            normalized.width * b.size.x, normalized.height * b.size.y);
    }
    static Color Multiply(Color a, Color b)
    {
        return new Color(a.r * b.r, a.g * b.g, a.b * b.b, a.a);
    }
    static Texture2D MakeFog()
    {
        const int width = 64, height = 32;
        var texture = new Texture2D(width, height, TextureFormat.RGBA32, false)
        { name = "Paytak generated window haze", filterMode = FilterMode.Bilinear, wrapMode = TextureWrapMode.Clamp };
        var colors = new Color[width * height];
        for (int y = 0; y < height; y++) for (int x = 0; x < width; x++)
        {
            float u = x / (float)(width - 1), v = y / (float)(height - 1);
            float edge = Mathf.SmoothStep(0, 1, Mathf.Min(Mathf.Min(u, 1 - u), Mathf.Min(v, 1 - v)) * 14f);
            colors[y * width + x] = new Color(1, 1, 1, edge * (.45f + .55f * Mathf.PerlinNoise(u * 3.2f, v * 2.1f)));
        }
        texture.SetPixels(colors); texture.Apply(); return texture;
    }
    AudioClip MakeRain()
    {
        const int rate = 22050, seconds = 8;
        var data = new float[rate * seconds];
        var random = new System.Random(1990);
        float low = 0, mid = 0;
        for (int i = 0; i < data.Length; i++)
        {
            float noise = (float)(random.NextDouble() * 2 - 1);
            low += .025f * (noise - low); mid += .18f * (noise - mid);
            float seam = Mathf.Clamp01(Mathf.Min(i, data.Length - 1 - i) / (rate * .1f));
            data[i] = (low * 1.3f + mid * .36f + noise * .025f) * seam;
        }
        return StoreClip("Paytak quiet filtered rain", data, rate);
    }
    AudioClip MakeSound(string kind, float seconds)
    {
        const int rate = 22050;
        var data = new float[Mathf.CeilToInt(seconds * rate)];
        var random = new System.Random(kind == "page" ? 11 : kind == "stir" ? 12 : kind == "chop" ? 13 : 14);
        float filtered = 0;
        for (int i = 0; i < data.Length; i++)
        {
            float t = i / (float)rate, u = i / (float)(data.Length - 1);
            float noise = (float)(random.NextDouble() * 2 - 1);
            filtered += (kind == "page" ? .28f : .08f) * (noise - filtered);
            float envelope = Mathf.Sin(u * Mathf.PI);
            float value;
            if (kind == "chop")
                value = (Mathf.Sin(2 * Mathf.PI * 115 * t) * .42f + filtered * .4f) * Mathf.Exp(-t * 33f) * Mathf.Clamp01(t * 400);
            else if (kind == "page") value = filtered * envelope * (.35f + .30f * Mathf.Sin(u * Mathf.PI));
            else if (kind == "stir") value = filtered * envelope * (.40f + .18f * Mathf.Sin(t * 30));
            else value = (filtered * .65f + Mathf.Sin(2 * Mathf.PI * (380 + u * 160) * t) * .02f) * envelope;
            data[i] = value;
        }
        return StoreClip("Paytak quiet " + kind, data, rate);
    }
    AudioClip MakeBell()
    {
        const int rate = 22050;
        var data = new float[Mathf.RoundToInt(rate * .95f)];
        for (int i = 0; i < data.Length; i++)
        {
            float t = i / (float)rate;
            float attack = Mathf.Clamp01(t * 150f);
            float end = Mathf.Clamp01((data.Length - 1 - i) / (rate * .08f));
            data[i] = (Mathf.Sin(2 * Mathf.PI * 880f * t) * .30f * Mathf.Exp(-5.2f * t)
                + Mathf.Sin(2 * Mathf.PI * 1320f * t) * .13f * Mathf.Exp(-6.5f * t)
                + Mathf.Sin(2 * Mathf.PI * 1760f * t) * .06f * Mathf.Exp(-8f * t)) * attack * end;
        }
        return StoreClip("Paytak gentle completion bell", data, rate);
    }
    AudioClip StoreClip(string label, float[] data, int rate)
    {
        var clip = AudioClip.Create(label, data.Length, 1, rate, false);
        clip.SetData(data, 0); generatedClips.Add(clip); return clip;
    }

    void OnEnable()
    {
        if (!initialized) return;
        if (effectsRoot) effectsRoot.SetActive(true);
        if (ambience && !applicationPaused) ambience.Play();
    }
    void OnDisable()
    {
        if (background) background.color = originalBackground;
        foreach (var subject in subjects) if (subject!=null && subject.renderer)
        {
            Color restored = subject.original; restored.a = subject.renderer.color.a;
            subject.renderer.color = restored;
        }
        if (effectsRoot) effectsRoot.SetActive(false);
        if (ambience) ambience.Stop();
        if (interactions) interactions.Stop();
    }
    void OnApplicationPause(bool paused)
    {
        applicationPaused = paused;
        if (!ambience) return;
        if (paused) { ambience.Pause(); if (interactions) interactions.Stop(); }
        else if (isActiveAndEnabled) ambience.UnPause();
    }
    void OnDestroy()
    {
        if (background) background.color = originalBackground;
        if (lineSprite) Destroy(lineSprite); if (fogSprite) Destroy(fogSprite);
        if (lineTexture) Destroy(lineTexture); if (fogTexture) Destroy(fogTexture);
        foreach (AudioClip clip in generatedClips) if (clip) Destroy(clip);
        if (effectsRoot) Destroy(effectsRoot);
    }
}
