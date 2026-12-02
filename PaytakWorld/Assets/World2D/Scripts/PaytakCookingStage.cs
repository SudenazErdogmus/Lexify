using System;
using System.Collections.Generic;
using UnityEngine;

/// <summary>
/// Layered close-up cooking animation. The controller owns recipe payment,
/// the ten-second clock, cancellation and the subsequent walk to the table.
/// No photograph, video, inventory or scene object is created by this renderer.
/// </summary>
public static class PaytakCookingStage
{
    const float Width = 1600f, Height = 900f;
    const string Root = "PaytakFinalMotion/Cooking/";
    static readonly Dictionary<string, Texture2D> textures = new Dictionary<string, Texture2D>(StringComparer.Ordinal);
    static Texture2D steam;
    static GUIStyle title, detail;
    static readonly Rect Body = new Rect(380f, -12f, 430f, 941f);
    static readonly Vector2 NearShoulder = new Vector2(696f, 520f);
    static readonly Vector2 FarShoulder = new Vector2(628f, 512f);

    public static bool Ready { get { return Get("PaytakBody") && Get("ArmDown") && Get("ArmUp") && Get("Counter"); } }

    public static void Draw(Rect viewport, Texture2D kitchenBackground, string recipeId,
        string recipeName, float elapsed, float total, GUIStyle panelStyle, GUIStyle labelStyle)
    {
        if (viewport.width <= 0f || viewport.height <= 0f) return;
        if (Event.current != null && Event.current.type != EventType.Repaint) return;
        total = Mathf.Max(.01f, total);
        float rawElapsed = Mathf.Max(0f, elapsed);
        elapsed = Mathf.Clamp(rawElapsed, 0f, total);
        Matrix4x4 previousMatrix = GUI.matrix;
        Color previousColor = GUI.color;
        try
        {
            // At completion reveal the already-restored world through the same
            // black fade, rather than holding a frozen final cooking picture.
            if (rawElapsed >= total)
            {
                float outAlpha = 1f - Mathf.SmoothStep(0f, 1f, (rawElapsed - total) / .28f);
                if (outAlpha > 0f) Fill(viewport, new Color(.055f, .037f, .025f, outAlpha));
                return;
            }
            Fill(viewport, new Color(.055f, .037f, .025f, 1f));
            float unit = Mathf.Min(viewport.width / Width, viewport.height / Height);
            Vector3 origin = new Vector3(viewport.x + (viewport.width - Width * unit) * .5f,
                viewport.y + (viewport.height - Height * unit) * .5f, 0);
            GUI.matrix = previousMatrix * Matrix4x4.TRS(origin, Quaternion.identity, new Vector3(unit, unit, 1));
            GUI.color = previousColor;
            if (kitchenBackground) GUI.DrawTexture(new Rect(0, 0, Width, Height), kitchenBackground, ScaleMode.ScaleAndCrop, false);
            else Fill(new Rect(0, 0, Width, Height), new Color(.34f, .28f, .22f, 1));
            Fill(new Rect(0, 0, Width, Height), new Color(.17f, .12f, .08f, .13f));

            // Feet and lower body are behind the physical countertop. Only the
            // two detached forearms below are added to this armless body cel.
            float breath = Mathf.Sin(elapsed * 1.5f) * 1.6f;
            Image("PaytakBody", new Rect(Body.x, Body.y + breath, Body.width, Body.height));
            Image("Counter", new Rect(-15, 625, 1630, 366));
            string group = PaytakRoomInventory.CookingGroup(recipeId);
            switch (group)
            {
                case "pour": Pour(elapsed); break;
                case "chop": Chop(elapsed, recipeId); break;
                case "omelet": Omelet(elapsed); break;
                case "toast": Toast(elapsed); break;
                case "roast": Roast(elapsed); break;
                default: Stir(elapsed); break;
            }
            Texture2D bodyTexture = Get("PaytakBody");
            if (bodyTexture)
            {
                // Registered head/collar foreground protects the face and the
                // name tag from a forearm lifted in front of the shoulder.
                const float headFraction = .565f;
                GUI.DrawTextureWithTexCoords(new Rect(Body.x, Body.y + breath, Body.width, Body.height * headFraction),
                    bodyTexture, new Rect(0, 1f - headFraction, 1, headFraction), true);
            }
            DrawClock(recipeName, elapsed, total, panelStyle, labelStyle);

            // Short black cross-fade at both ends; the normal body palette is
            // never changed while the activity itself is running.
            float fade = Mathf.Min(Mathf.SmoothStep(0, 1, elapsed / .28f),
                Mathf.SmoothStep(0, 1, (total - elapsed) / .28f));
            if (fade < 1f) Fill(new Rect(0, 0, Width, Height), new Color(.055f, .037f, .025f, 1f - fade));
        }
        finally { GUI.matrix = previousMatrix; GUI.color = previousColor; }
    }

    static void Stir(float time)
    {
        float phase = time * (Mathf.PI * 2f / 2.4f);
        Rect pot = new Rect(815, 461, 350, 244);
        Image("Pot", pot);
        Vector2 restingHand = new Vector2(825, 540);
        Arm(false, FarShoulder, restingHand);
        Vector2 hand = new Vector2(1003 + Mathf.Cos(phase) * 39, 402 + Mathf.Sin(phase) * 13);
        float angle = -8f + Mathf.Sin(phase) * 12f;
        // Spoon bowl follows an ellipse inside the soup, with its shaft held
        // by the moving near paw. The pot front occludes the submerged bowl.
        Tool("Spoon", hand, new Vector2(.72f, .12f), 186f, angle);
        Arm(true, NearShoulder, hand);
        Image("PotFront", pot);
        Steam(new Vector2(985, 502), time, 4, .75f);
    }

    static void Pour(float time)
    {
        float cycle = Mathf.Repeat(time / 4.2f, 1f);
        float tilt = 35f * Mathf.SmoothStep(0f, 1f, Mathf.Sin(cycle * Mathf.PI));
        Vector2 spout = new Vector2(1020 + Mathf.Sin(time * .8f) * 3f, 480);
        Texture2D kettle = Get("Kettle");
        Vector2 gripUV = new Vector2(.41f, .14f), spoutUV = new Vector2(.94f, .47f);
        float h = 236, w = kettle ? h * kettle.width / Mathf.Max(1f, kettle.height) : 227;
        Vector2 grip = spout - Rotate(new Vector2((spoutUV.x - gripUV.x) * w, (spoutUV.y - gripUV.y) * h), tilt);
        Image("Cup", new Rect(947, 556, 180, 135));
        Arm(false, FarShoulder, new Vector2(840, 611));
        Tool("Kettle", grip, gripUV, h, tilt);
        float pouring = Mathf.SmoothStep(0, 1, Mathf.InverseLerp(9, 23, tilt));
        if (pouring > .01f)
        {
            Vector2 end = new Vector2(1020, 587);
            // A visible moving liquid column, with tiny falling droplets.
            Line(spout, end, 6f, new Color(.58f, .31f, .12f, .85f * pouring));
            for (int i = 0; i < 4; i++)
            {
                float f = Mathf.Repeat(time * 1.8f + i * .25f, 1f);
                Vector2 p = Vector2.Lerp(spout, end, f);
                Blob(new Rect(p.x - 3, p.y - 6, 6, 12), new Color(.84f, .60f, .30f, .8f * pouring));
            }
        }
        Arm(true, NearShoulder, grip);
        Steam(new Vector2(1027, 575), time, 3, .62f);
    }

    static void Chop(float time, string id)
    {
        Rect board = new Rect(808, 567, 410, 187);
        Image("Board", board);
        bool salad = id == "kitchen.recipe.salad";
        Texture2D ingredients = LoadFull("PaytakFinalMotion/Meals/" + (salad ? "prep_salad" : "prep_strawberries"));
        if (ingredients) GUI.DrawTexture(new Rect(928, 578, 198, 107), ingredients, ScaleMode.ScaleToFit, true);
        // One paw steadies the food; the other lifts the knife then presses it
        // to the board. The two shoulder-to-grip transforms stay connected.
        Vector2 steady = new Vector2(937 + Mathf.Sin(time * 1.6f) * 4, 617);
        Arm(false, FarShoulder, steady);
        float beat = Mathf.Repeat(time / .93f, 1f);
        float raise = beat < .55f ? Mathf.SmoothStep(0, 1, beat / .55f) : 1f - Mathf.SmoothStep(0, 1, (beat - .55f) / .45f);
        Vector2 grip = new Vector2(900 + Mathf.Sin(time * .75f) * 9, 616 - raise * 83);
        Tool("Knife", grip, new Vector2(.18f, .48f), 55f, -raise * 9f);
        Arm(true, NearShoulder, grip);
        // Revealed pieces shift a few pixels along the board after each cut.
        if (ingredients)
        {
            float fraction = Mathf.Repeat(time / 2.8f, 1f);
            Rect pieces = new Rect(1102 + fraction * 12, 648, 75, 43);
            GUI.DrawTexture(pieces, ingredients, ScaleMode.ScaleToFit, true);
        }
    }

    static void Omelet(float time)
    {
        float phase = Mathf.Repeat(time / 3.6f, 1f);
        float toss = phase < .48f ? Mathf.Sin(phase / .48f * Mathf.PI) : 0f;
        Vector2 hand = new Vector2(847, 603 - toss * 19);
        float angle = -toss * 14f;
        Arm(false, FarShoulder, new Vector2(791, 620));
        Tool("Pan", hand, new Vector2(.14f, .39f), 168, angle);
        Texture2D pan = Get("Pan");
        float width = pan ? 168f * pan.width / pan.height : 377f;
        Vector2 center = hand + Rotate(new Vector2((.67f - .14f) * width, (.52f - .39f) * 168), angle);
        Vector2 foodCenter = center + new Vector2(toss * 12, -toss * 145f);
        float flip = phase < .48f ? 360 * Mathf.SmoothStep(0, 1, phase / .48f) : 360;
        Tool("Omelet", foodCenter, new Vector2(.5f, .5f), 101, flip);
        Tool("PanFront", hand, new Vector2(.14f, .39f), 168, angle);
        Arm(true, NearShoulder, hand);
        Steam(center + new Vector2(25, -12), time, 2, .43f);
    }

    static void Toast(float time)
    {
        float cycle = Mathf.Repeat(time / 4.4f, 1f);
        float close = cycle < .45f ? Mathf.SmoothStep(0, 1, cycle / .45f) :
            cycle < .76f ? 1f : 1f - Mathf.SmoothStep(0, 1, (cycle - .76f) / .24f);
        Rect grill = new Rect(868, 536, 344, 223);
        Image("PressBase", grill);
        Texture2D toast = Get("Toast");
        if (toast) GUI.DrawTextureWithTexCoords(new Rect(951, 591, 172, 113), toast, new Rect(.14f, .28f, .70f, .70f), true);
        Arm(false, FarShoulder, new Vector2(865, 624));
        Vector2 grip = new Vector2(1025, 405 + close * 111);
        Tool("PressLid", grip, new Vector2(.49f, .13f), 223, -18f * (1f - close));
        Arm(true, NearShoulder, grip);
        if (close > .7f) Steam(new Vector2(1152, 650), time, 2, .40f);
    }

    static void Roast(float time)
    {
        float phase = Mathf.Repeat(time / 5f, 1f);
        float open, inside;
        if (phase < .18f) { open = Mathf.SmoothStep(0, 1, phase / .18f); inside = 0; }
        else if (phase < .38f) { open = 1; inside = Mathf.SmoothStep(0, 1, (phase - .18f) / .20f); }
        else if (phase < .56f) { open = 1f - Mathf.SmoothStep(0, 1, (phase - .38f) / .18f); inside = 1; }
        else if (phase < .72f) { open = 0; inside = 1; }
        else if (phase < .86f) { open = Mathf.SmoothStep(0, 1, (phase - .72f) / .14f); inside = 1; }
        else { open = 1; inside = 1f - Mathf.SmoothStep(0, 1, (phase - .86f) / .14f); }
        Rect oven = new Rect(902, 274, 454, 437);
        Image("Oven", oven);
        Arm(false, FarShoulder, new Vector2(824, 618));
        Rect tray = new Rect(Mathf.Lerp(816, 1015, inside), Mathf.Lerp(579, 519, inside),
            Mathf.Lerp(312, 229, inside), Mathf.Lerp(198, 145, inside));
        Image("CarrotTray", tray);
        // The front door folds down around its lower edge; the separate tray
        // scales and slides into the opening instead of becoming another pot.
        float doorHeight = Mathf.Lerp(276, 48, open);
        Rect door = new Rect(950, 681 - doorHeight, 357, doorHeight);
        Image("OvenDoor", door);
        bool handling = open > .72f;
        Vector2 hand = handling ? new Vector2(tray.x + 28, tray.y + 83) : new Vector2(837, 625);
        Arm(true, NearShoulder, hand);
        Steam(new Vector2(1157, 493), time, 3, open > .7f ? .62f : .22f);
        if (inside > .8f && open < .25f)
            Fill(new Rect(1007, 485, 240, 134), new Color(.95f, .39f, .09f, .075f + .025f * Mathf.Sin(time * 4)));
    }

    static void Arm(bool near, Vector2 shoulder, Vector2 grip)
    {
        Texture2D texture = Get(near ? "ArmUp" : "ArmDown");
        if (!texture) return;
        Vector2 anchor = near ? new Vector2(.13f, .69f) : new Vector2(.12f, .37f);
        Vector2 paw = near ? new Vector2(.87f, .22f) : new Vector2(.88f, .72f);
        Vector2 native = Vector2.Scale(paw - anchor, new Vector2(texture.width, texture.height));
        Vector2 direction = grip - shoulder;
        float scale = direction.magnitude / Mathf.Max(1f, native.magnitude);
        float targetAngle = Mathf.Atan2(direction.y, direction.x) * Mathf.Rad2Deg;
        float nativeAngle = Mathf.Atan2(native.y, native.x) * Mathf.Rad2Deg;
        Matrix4x4 before = GUI.matrix;
        try
        {
            GUI.matrix = before * Matrix4x4.TRS(new Vector3(shoulder.x, shoulder.y, 0),
                Quaternion.Euler(0, 0, targetAngle), new Vector3(scale, near ? .74f : .65f, 1)) *
                Matrix4x4.Rotate(Quaternion.Euler(0, 0, -nativeAngle)) *
                Matrix4x4.Translate(new Vector3(-anchor.x * texture.width, -anchor.y * texture.height, 0));
            GUI.DrawTexture(new Rect(0, 0, texture.width, texture.height), texture, ScaleMode.StretchToFill, true);
        }
        finally { GUI.matrix = before; }
    }

    static void Tool(string name, Vector2 grip, Vector2 gripUV, float height, float angle)
    {
        Texture2D texture = Get(name);
        if (!texture || height <= 0) return;
        float width = height * texture.width / Mathf.Max(1f, texture.height);
        Matrix4x4 before = GUI.matrix;
        try
        {
            GUI.matrix = before * Matrix4x4.TRS(new Vector3(grip.x, grip.y, 0), Quaternion.Euler(0, 0, angle), Vector3.one);
            GUI.DrawTexture(new Rect(-gripUV.x * width, -gripUV.y * height, width, height), texture, ScaleMode.StretchToFill, true);
        }
        finally { GUI.matrix = before; }
    }

    static Vector2 Rotate(Vector2 value, float degrees)
    {
        float radians = degrees * Mathf.Deg2Rad, c = Mathf.Cos(radians), s = Mathf.Sin(radians);
        return new Vector2(value.x * c - value.y * s, value.x * s + value.y * c);
    }

    static void Steam(Vector2 origin, float time, int strands, float strength)
    {
        for (int i = 0; i < strands; i++)
        {
            float age = Mathf.Repeat(time * .32f + i / (float)Mathf.Max(1, strands), 1f);
            float x = origin.x + (i - (strands - 1) * .5f) * 24 + Mathf.Sin(time * 1.2f + i * 1.7f) * (8 + age * 17);
            float y = origin.y - age * 155;
            float alpha = Mathf.Sin(age * Mathf.PI) * .35f * strength;
            float size = Mathf.Lerp(12, 49, age);
            Blob(new Rect(x - size * .5f, y - size, size, size * 1.8f), new Color(1, .96f, .88f, alpha));
        }
    }

    static void Blob(Rect rect, Color color)
    {
        if (!steam)
        {
            steam = new Texture2D(32, 32, TextureFormat.RGBA32, false);
            steam.name = "Paytak cooking steam"; steam.hideFlags = HideFlags.DontSave;
            steam.wrapMode = TextureWrapMode.Clamp; steam.filterMode = FilterMode.Bilinear;
            Color[] pixels = new Color[1024];
            for (int y = 0; y < 32; y++) for (int x = 0; x < 32; x++)
            {
                float radius = new Vector2((x - 15.5f) / 15.5f, (y - 15.5f) / 15.5f).magnitude;
                float a = Mathf.Pow(Mathf.Clamp01(1 - radius), 1.7f);
                pixels[y * 32 + x] = new Color(1, 1, 1, a);
            }
            steam.SetPixels(pixels); steam.Apply(false, true);
        }
        Color previous = GUI.color; GUI.color = previous * color;
        GUI.DrawTexture(rect, steam, ScaleMode.StretchToFill, true); GUI.color = previous;
    }

    static void Line(Vector2 a, Vector2 b, float width, Color color)
    {
        Matrix4x4 before = GUI.matrix; Color previous = GUI.color;
        Vector2 delta = b - a;
        try
        {
            GUI.color = previous * color;
            GUI.matrix = before * Matrix4x4.TRS(new Vector3(a.x, a.y, 0),
                Quaternion.Euler(0, 0, Mathf.Atan2(delta.y, delta.x) * Mathf.Rad2Deg), Vector3.one);
            GUI.DrawTexture(new Rect(0, -width * .5f, delta.magnitude, width), Texture2D.whiteTexture);
        }
        finally { GUI.matrix = before; GUI.color = previous; }
    }

    static void DrawClock(string name, float elapsed, float total, GUIStyle panel, GUIStyle label)
    {
        if (title == null)
        {
            title = label != null ? new GUIStyle(label) : new GUIStyle(GUI.skin.label);
            title.fontSize = 28; title.alignment = TextAnchor.MiddleCenter; title.wordWrap = false;
            title.normal.textColor = new Color(.28f, .16f, .08f);
            detail = new GUIStyle(title); detail.fontSize = 19;
        }
        Rect box = new Rect(400, 774, 800, 108);
        if (panel != null) GUI.Box(box, GUIContent.none, panel);
        else Fill(box, new Color(.96f, .89f, .75f, .97f));
        GUI.Label(new Rect(box.x + 15, box.y + 6, box.width - 30, 37), name ?? "Hazırlanıyor", title);
        Rect track = new Rect(box.x + 28, box.y + 50, box.width - 56, 13);
        Fill(track, new Color(.38f, .28f, .18f, .20f));
        Fill(new Rect(track.x, track.y, track.width * Mathf.Clamp01(elapsed / total), track.height), new Color(.41f, .52f, .31f, 1));
        GUI.Label(new Rect(box.x + 20, box.y + 70, box.width - 40, 26),
            "Paytak hazırlıyor · " + Mathf.CeilToInt(Mathf.Max(0, total - elapsed)).ToString() + " sn", detail);
    }

    static void Image(string name, Rect rect)
    {
        Texture2D texture = Get(name);
        if (texture) GUI.DrawTexture(rect, texture, ScaleMode.StretchToFill, true);
    }
    static void Fill(Rect rect, Color color)
    {
        Color previous = GUI.color; GUI.color = previous * color;
        GUI.DrawTexture(rect, Texture2D.whiteTexture); GUI.color = previous;
    }
    static Texture2D Get(string name) { return LoadFull(Root + name); }
    static Texture2D LoadFull(string path)
    {
        Texture2D texture;
        if (textures.TryGetValue(path, out texture)) return texture;
        texture = Resources.Load<Texture2D>(path); textures[path] = texture; return texture;
    }
}
