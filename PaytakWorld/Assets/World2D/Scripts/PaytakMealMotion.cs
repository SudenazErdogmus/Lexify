using System;
using System.Collections.Generic;
using UnityEngine;

/// <summary>Shared imported art; no generated textures, material instances or sprites per frame.</summary>
public static class PaytakMotionArt
{
    const string Root = "PaytakFinalMotion/";
    static readonly Dictionary<string, Texture2D> textures = new Dictionary<string, Texture2D>(StringComparer.Ordinal);
    static readonly Dictionary<string, Sprite> sprites = new Dictionary<string, Sprite>(StringComparer.Ordinal);

    public static Texture2D Texture(string key)
    {
        if (string.IsNullOrEmpty(key)) return null;
        Texture2D value;
        if (textures.TryGetValue(key, out value) && value) return value;
        value = Resources.Load<Texture2D>(Root + key);
        if (value) textures[key] = value;
        return value;
    }

    public static Sprite Sprite(string key, Vector2 pivot)
    {
        string cache = key + ":" + pivot.x.ToString("R", System.Globalization.CultureInfo.InvariantCulture)
            + ":" + pivot.y.ToString("R", System.Globalization.CultureInfo.InvariantCulture);
        Sprite value;
        if (sprites.TryGetValue(cache, out value) && value) return value;
        var texture = Texture(key);
        if (!texture) return null;
        value = UnityEngine.Sprite.Create(texture, new Rect(0, 0, texture.width, texture.height), pivot, 100, 0, SpriteMeshType.FullRect);
        value.name = "Paytak motion " + key;
        value.hideFlags = HideFlags.DontSave;
        sprites[cache] = value;
        return value;
    }

    public static string MealKey(string recipeId)
    {
        if (string.IsNullOrEmpty(recipeId)) return "soup";
        return recipeId.Substring(recipeId.LastIndexOf('.') + 1);
    }

    public static Sprite Meal(string recipeId) => Sprite("Meals/" + MealKey(recipeId), new Vector2(.5f, 0));
    public static Sprite Body => Sprite("Cooking/PaytakBody", new Vector2(.5f, 0));
    public static Sprite SeatedBody => Sprite("Cooking/EatingBody", new Vector2(.5f, 0));
}

/// <summary>
/// Two visible forelimbs are attached to the armless activity body. The near
/// paw travels from the prepared plate/cup to the mouth and back. The sprites
/// live outside the actor SortingGroup so the tabletop cannot hide the hand.
/// The original cinema, reading and locomotion animation components are untouched.
/// </summary>
[DisallowMultipleComponent]
[DefaultExecutionOrder(240)]
public sealed class PaytakMealMotion : MonoBehaviour
{
    SpriteRenderer body, nearArm, farArm, heldCup, spoon, bite;
    SpriteRenderer tableMeal;
    Transform layerRoot;
    string recipeId = "", mode = "";
    float clock;
    bool initialized;
    readonly Dictionary<string, Sprite> bites = new Dictionary<string, Sprite>(StringComparer.Ordinal);

    public bool IsReady => initialized && layerRoot && body && PaytakMotionArt.Body && nearArm && nearArm.sprite
        && farArm && farArm.sprite && heldCup && spoon && bite;
    public bool HoldsDrink => mode == "eat" && PaytakRoomInventory.CookingGroup(recipeId) == "pour";

    public void Initialize(SpriteRenderer target)
    {
        if (!target) return;
        if (initialized && target == body) return;
        DisposeLayers();
        body = target;
        var root = new GameObject("Paytak meal foreground limbs");
        root.transform.SetParent(transform, false);
        layerRoot = root.transform;
        farArm = Part("Far forepaw", "Cooking/ArmDown", new Vector2(.10f, .55f));
        nearArm = Part("Near forepaw", "Cooking/ArmUp", new Vector2(.10f, .30f));
        heldCup = Part("Recipe cup", "Cooking/Cup", new Vector2(.5f, .5f));
        spoon = Part("Eating spoon", "Cooking/Spoon", new Vector2(.5f, .90f));
        bite = Part("Small recipe bite", "Meals/tart", new Vector2(.5f, .5f));
        initialized = true;
        Hide();
    }

    SpriteRenderer Part(string name, string key, Vector2 pivot)
    {
        var go = new GameObject(name);
        go.transform.SetParent(layerRoot, false);
        var sr = go.AddComponent<SpriteRenderer>();
        sr.sprite = PaytakMotionArt.Sprite(key, pivot);
        go.SetActive(false);
        return sr;
    }

    public void SetActivity(string activity, string recipe, float elapsed, SpriteRenderer preparedMeal)
    {
        mode = activity ?? "";
        recipeId = recipe ?? "";
        clock = Mathf.Max(0, elapsed);
        tableMeal = preparedMeal;
        if (string.IsNullOrEmpty(mode) || string.IsNullOrEmpty(recipeId)) Hide();
    }

    public void Stop()
    {
        mode = recipeId = "";
        tableMeal = null;
        Hide();
    }

    void Hide()
    {
        if (layerRoot) layerRoot.gameObject.SetActive(false);
    }

    static Vector3 Point(Bounds b, float x, float y)
    {
        return new Vector3(b.min.x + b.size.x * x, b.min.y + b.size.y * y, b.center.z - .01f);
    }

    static float Raise(float phase)
    {
        // Reach -> lift -> little chewing pause -> return. 2.4 seconds per bite.
        if (phase < .16f) return 0;
        if (phase < .43f) return Mathf.SmoothStep(0, 1, (phase - .16f) / .27f);
        if (phase < .67f) return 1;
        if (phase < .94f) return 1 - Mathf.SmoothStep(0, 1, (phase - .67f) / .27f);
        return 0;
    }

    void LateUpdate()
    {
        if (!IsReady || !body.enabled || !body.gameObject.activeInHierarchy || string.IsNullOrEmpty(mode)
            || string.IsNullOrEmpty(recipeId) || (body.sprite != PaytakMotionArt.Body && body.sprite != PaytakMotionArt.SeatedBody))
        { Hide(); return; }
        layerRoot.gameObject.SetActive(true);
        Bounds b = body.bounds;
        bool drinking = PaytakRoomInventory.CookingGroup(recipeId) == "pour";
        bool eating = mode == "eat", happy = mode == "happy";
        bool carry = mode == "carry";
        float phase = Mathf.Repeat(clock / 2.4f, 1);
        float lift = eating ? Raise(phase) : 0;
        float chew = eating && lift > .94f ? Mathf.Sin(clock * 15f) * b.size.y * .006f : 0;
        bool seatedBody = body.sprite == PaytakMotionArt.SeatedBody;
        Vector3 mouth = Point(b, seatedBody ? .895f : .865f, seatedBody ? .565f : .595f) + Vector3.up * chew;
        Vector3 shoulder = Point(b, .61f, .445f);
        Vector3 otherShoulder = Point(b, .71f, .425f);
        Vector3 rest = Point(b, .93f, .31f);
        if (tableMeal && tableMeal.sprite)
            rest = new Vector3(tableMeal.bounds.center.x, tableMeal.bounds.max.y - tableMeal.bounds.size.y * .25f, b.center.z - .02f);
        Vector3 farHand = Point(b, .90f, .29f);
        if (carry && tableMeal && tableMeal.sprite)
        {
            rest = Point(tableMeal.bounds, body.flipX ? .75f : .25f, .35f);
            farHand = Point(tableMeal.bounds, body.flipX ? .17f : .83f, .35f);
        }
        bool useSpoon = eating && !drinking && spoon && spoon.sprite && PaytakRoomInventory.CookingGroup(recipeId) == "stir";
        Vector3 mouthHand = useSpoon ? mouth - new Vector3(b.size.y * .13f, b.size.y * .025f, 0) : mouth;
        Vector3 paw = Vector3.Lerp(rest, mouthHand, lift);
        paw.y += Mathf.Sin(Mathf.PI * lift) * b.size.y * .045f;
        if (happy) paw = Point(b, .88f, .36f);
        if (body.flipX && carry)
        {
            shoulder.x = b.center.x * 2 - shoulder.x;
            otherShoulder.x = b.center.x * 2 - otherShoulder.x;
        }
        spoon.gameObject.SetActive(useSpoon);
        heldCup.gameObject.SetActive(eating && drinking);
        bite.gameObject.SetActive(eating && !drinking && !useSpoon && lift > .10f && phase < .67f);
        if (useSpoon)
        {
            Style(spoon, 18);
            float scale = b.size.y * .14f / Mathf.Max(.001f, spoon.sprite.bounds.size.y);
            spoon.transform.localScale = Vector3.one * scale;
            spoon.transform.SetPositionAndRotation(paw, Quaternion.Euler(0, 0, Mathf.Lerp(0, 105, lift)));
        }
        if (eating && drinking)
        {
            // The same cup leaves the tabletop, reaches the mouth and returns;
            // the static dish renderer is hidden while this renderer owns it.
            heldCup.sprite = PaytakMotionArt.Meal(recipeId);
            if (heldCup.sprite)
            {
                Style(heldCup, 18);
                float scale = tableMeal ? tableMeal.transform.localScale.x : b.size.y * .22f / Mathf.Max(.001f, heldCup.sprite.bounds.size.y);
                heldCup.transform.localScale = Vector3.one * scale;
                Quaternion rotation = Quaternion.Euler(0, 0, -15 * lift);
                Bounds cupBounds = heldCup.sprite.bounds;
                Vector3 rim = new Vector3(cupBounds.min.x + cupBounds.size.x * .40f,
                    cupBounds.min.y + cupBounds.size.y * .87f, 0);
                Vector3 start = tableMeal ? tableMeal.transform.position : rest - Vector3.up * b.size.y * .1f;
                Vector3 destination = mouth - rotation * (rim * scale);
                Vector3 position = Vector3.Lerp(start, destination, lift);
                heldCup.transform.SetPositionAndRotation(position, rotation);
                Vector3 handle = new Vector3(cupBounds.min.x + cupBounds.size.x * .78f,
                    cupBounds.min.y + cupBounds.size.y * .49f, 0);
                paw = position + rotation * (handle * scale);
            }
        }
        Limb(farArm, otherShoulder, farHand, b.size.y * .105f, carry ? 17 : 11);
        Limb(nearArm, shoulder, paw, b.size.y * .12f, 17);
        if (bite.gameObject.activeSelf)
        {
            bite.sprite = Bite(recipeId);
            if (bite.sprite)
            {
                Style(bite, 18);
                float scale = b.size.y * .047f / Mathf.Max(.001f, bite.sprite.bounds.size.y);
                bite.transform.localScale = Vector3.one * scale;
                bite.transform.SetPositionAndRotation(paw, Quaternion.Euler(0, 0, 12 * Mathf.Sin(clock * 2f)));
            }
        }
    }

    Sprite Bite(string id)
    {
        Sprite value;
        if (bites.TryGetValue(id, out value) && value) return value;
        var texture = PaytakMotionArt.Texture("Meals/" + PaytakMotionArt.MealKey(id));
        if (!texture) return null;
        value = UnityEngine.Sprite.Create(texture, new Rect(texture.width * .30f, texture.height * .35f,
            texture.width * .40f, texture.height * .40f), new Vector2(.5f, .5f), 100, 0, SpriteMeshType.FullRect);
        value.name = "Small bite " + id;
        value.hideFlags = HideFlags.DontSave;
        bites[id] = value;
        return value;
    }

    void Style(SpriteRenderer sr, int order)
    {
        if (!sr || !body) return;
        sr.color = body.color;
        sr.sharedMaterial = body.sharedMaterial;
        sr.sortingLayerID = body.sortingLayerID;
        sr.sortingOrder = order;
        sr.flipX = sr.flipY = false;
    }

    void Limb(SpriteRenderer sr, Vector3 start, Vector3 end, float thickness, int order)
    {
        if (!sr || !sr.sprite) return;
        sr.gameObject.SetActive(true);
        Style(sr, order);
        Vector2 delta = (Vector2)(end - start);
        float length = Mathf.Max(.02f, delta.magnitude);
        // The generated arms have a rounded shoulder at x=.10 and paw at x=.87.
        // ArmUp's paw lies .47 texture heights above its shoulder.
        float dy = sr == nearArm ? .47f : -.21f;
        float w = sr.sprite.rect.width / sr.sprite.pixelsPerUnit;
        float h = sr.sprite.rect.height / sr.sprite.pixelsPerUnit;
        float rise = dy * thickness;
        float along = Mathf.Sqrt(Mathf.Max(.0001f, length * length - rise * rise));
        sr.transform.localScale = new Vector3(along / Mathf.Max(.001f, .77f * w), thickness / Mathf.Max(.001f, h), 1);
        // Exact shoulder-to-paw target after the non-uniform scale.
        float slope = Mathf.Atan2(rise, along) * Mathf.Rad2Deg;
        float angle = Mathf.Atan2(delta.y, delta.x) * Mathf.Rad2Deg - slope;
        sr.transform.SetPositionAndRotation(start, Quaternion.Euler(0, 0, angle));
    }

    void DisposeLayers()
    {
        if (layerRoot) Destroy(layerRoot.gameObject);
        layerRoot = null;
        initialized = false;
    }
    void OnDisable() { Stop(); }
    void OnDestroy()
    {
        DisposeLayers();
        foreach (var sprite in bites.Values) if (sprite) Destroy(sprite);
        bites.Clear();
    }
}
