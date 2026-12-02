using System;
using System.Collections.Generic;
using UnityEngine;

/// <summary>
/// Draws the selected garment over the existing Paytak cel. The actor, inventory
/// and room saves remain owned by the controller. Original collar/foreground
/// pixels are registered over the garment so no extra paws are ever drawn.
/// </summary>
[DisallowMultipleComponent]
[DefaultExecutionOrder(150)]
public sealed class PaytakWardrobeVisual : MonoBehaviour
{
    [Header("Fine adjustment, relative to the drawn character")]
    [Range(.65f, 1.35f)] public float bodySize = 1f;
    [Range(.65f, 1.35f)] public float headSize = 1f;
    public Vector2 bodyOffset;
    public Vector2 headOffset;
    public bool preserveOriginalPawsAndCollar = true;
    public string CurrentOutfit => outfitId;
    public string CurrentPose => pose;

    SpriteRenderer actor, body, head, neck, paws, collar, motionGarment;
    Texture2D runReference;
    readonly Dictionary<string, Sprite> motionSprites = new Dictionary<string, Sprite>(StringComparer.Ordinal);
    readonly Dictionary<string, Texture2D> motionTextures = new Dictionary<string, Texture2D>(StringComparer.Ordinal);
    // The supplied six-cell clothing sheets use the SAME pixel registration as
    // Paytak_Run90. A source-rect crop handles the setup importer's alpha bounds.
    public void SetRunReference(Texture2D value) { runReference = value; }
    GameObject visuals;
    string outfitId = "wardrobe.outfit.default", pose = "idle";
    string garmentName = "default";
    Sprite previousCel, idleReference;
    readonly Dictionary<string, Sprite> fittedIdle = new Dictionary<string, Sprite>(StringComparer.Ordinal);
    public void SetIdleReference(Sprite value) { idleReference=value; }
    string previousPose;
    readonly Dictionary<string, Sprite> foregroundSprites = new Dictionary<string, Sprite>(StringComparer.Ordinal);
    Rect pawsRect, collarRect;

    struct PoseFit
    {
        public Vector2 body, hat, glasses, neck;
        public Vector2 bodySize;
        public float hatWidth, glassesWidth, rotation;
        public Rect paws, collar;
    }

    public void Initialize(SpriteRenderer renderer)
    {
        if (!renderer) return;
        if (actor == renderer && visuals) { Refresh(); return; }
        ReleaseVisuals();
        actor = renderer;
        visuals = new GameObject("Paytak wardrobe visuals");
        visuals.transform.SetParent(actor.transform, false);
        body = MakeLayer("Garment body"); head = MakeLayer("Garment head"); neck = MakeLayer("Garment scarf");
        paws = MakeLayer("Original paws and activity prop"); collar = MakeLayer("Original Paytak collar");
        motionGarment = MakeLayer("Registered side-view clothing");
        AssignGarment();
        Refresh();
    }

    SpriteRenderer MakeLayer(string name)
    {
        var child = new GameObject(name);
        child.transform.SetParent(visuals.transform, false);
        return child.AddComponent<SpriteRenderer>();
    }

    public void SetOutfit(string id)
    {
        string selected = string.IsNullOrWhiteSpace(id) ? "wardrobe.outfit.default" : id.Trim();
        if (outfitId == selected && visuals) return;
        outfitId = selected;
        AssignGarment();
    }

    void AssignGarment()
    {
        garmentName = outfitId.Substring(outfitId.LastIndexOf('.') + 1).ToLowerInvariant();
        if (!visuals) return;
        body.sprite = PaytakUXArt.Wearable(outfitId,"body");
        head.sprite = PaytakUXArt.Wearable(outfitId,"head");
        neck.sprite = PaytakUXArt.Wearable(outfitId,"neck");
        previousCel = null;
        previousPose = null;
    }

    public void SetPose(string value)
    {
        string selected = (value ?? "idle").Trim().ToLowerInvariant();
        switch (selected)
        {
            case "reading": selected = "read"; break;
            case "drinking": case "brew": case "coffee": selected = "tea"; break;
            case "cooking": selected = "cook"; break;
            case "eating": selected = "eat"; break;
            case "watching": case "popcorn": selected = "cinema"; break;
            case "walking": case "moving": selected = "walk"; break;
            case "running": selected = "run"; break;
        }
        if (pose == selected) return;
        pose = selected;
    }

    public void Clear()
    {
        outfitId = "wardrobe.outfit.default";
        garmentName = "default";
        ReleaseVisuals();
        actor = null;
    }

    void LateUpdate() { Refresh(); }

    void Refresh()
    {
        if (!actor || !visuals || !body || !head || !neck || !paws || !collar || !motionGarment) return;
        motionGarment.enabled = false;
        bool visible = actor.enabled && actor.gameObject.activeInHierarchy && actor.sprite;
        bool hasGarment = body.sprite || head.sprite || neck.sprite;
        // Registered full cels for idle: the new garment is drawn around the
        // original two front paws instead of placing a shop icon on the face.
        bool wasIdle = idleReference && actor.sprite==idleReference;
        if(!wasIdle && idleReference) foreach(var fitted in fittedIdle.Values) if(actor.sprite==fitted) {wasIdle=true;break;}
        if(visible && pose=="idle" && wasIdle && idleReference) {
            Sprite fitted=null;
            if(garmentName!="default") {
                if(!fittedIdle.TryGetValue(garmentName,out fitted) || !fitted) {
                    var t=PaytakUXArt.TextureFor("OutfitPose_"+garmentName);
                    if(t) {
                        float ppu=t.height/Mathf.Max(.001f,idleReference.bounds.size.y);
                        fitted=Sprite.Create(t,new Rect(0,0,t.width,t.height),new Vector2(.5f,0),ppu,0,SpriteMeshType.FullRect);
                        fitted.name="Fitted Paytak "+garmentName;fitted.hideFlags=HideFlags.DontSave;
                        fittedIdle[garmentName]=fitted;
                    }
                }
            }
            actor.sprite=fitted?fitted:idleReference;
            body.enabled=head.enabled=neck.enabled=paws.enabled=collar.enabled=false;
            return;
        }
        // Run and jump both use the existing quadruped six-cel atlas. These are
        // separately drawn side garments, not front clothing moved under a belly.
        if (pose == "run" || pose == "walk" || pose == "jump")
        {
            body.enabled = head.enabled = neck.enabled = paws.enabled = collar.enabled = false;
            if (visible) DrawMotionGarment();
            return;
        }
        if (!visible || !hasGarment)
        {
            body.enabled = head.enabled = neck.enabled = paws.enabled = collar.enabled = false;
            return;
        }
        PoseFit fit = FitForPose(pose);
        Bounds bounds = actor.sprite.bounds;
        // Garment sizes are fractions of the character height, not of a prop's
        // width. A wide spoon/book consequently cannot enlarge a shirt.
        PlaceGarment(body, fit.body + bodyOffset, fit.bodySize * bodySize, fit.rotation, bounds);
        bool glasses = garmentName == "glassesvest";
        // Cap and brim are deliberately above the eyes. Preserve the original
        // face and actual ears; glasses are only thin transparent rings.
        Vector2 hat=fit.hat;hat.y=Mathf.Max(hat.y,(pose=="run"||pose=="walk") ? .79f : .84f);
        float width=glasses?fit.glassesWidth:Mathf.Min(fit.hatWidth,garmentName=="flowerhat" ? .25f : .20f);
        PlaceGarment(head,(glasses?fit.glasses:hat)+headOffset,new Vector2(width*headSize,0),0,bounds);
        PlaceGarment(neck, fit.neck, new Vector2(.22f, .14f), fit.rotation * .3f, bounds);

        pawsRect = fit.paws; collarRect = fit.collar;
        bool restore = preserveOriginalPawsAndCollar && (body.sprite || neck.sprite);
        bool armlessMealBody = actor.sprite == PaytakMotionArt.Body || actor.sprite == PaytakMotionArt.SeatedBody;
        if (restore && (previousCel != actor.sprite || previousPose != pose))
        {
            paws.sprite = Foreground(actor.sprite, pawsRect, "paws:" + pose);
            collar.sprite = Foreground(actor.sprite, collarRect, "collar:" + pose);
            previousCel = actor.sprite; previousPose = pose;
        }
        PlaceOriginal(paws, pawsRect, restore && !armlessMealBody);
        PlaceOriginal(collar, collarRect, restore);
        // A color is copied, not multiplied each frame. Weather/dimming and the
        // actor's unlit ink material remain exactly the same for every layer.
        Sync(body, 3); Sync(neck, 4); Sync(paws, 5); Sync(head, 6); Sync(collar, 7);
    }

    void DrawMotionGarment()
    {
        if (!actor || !actor.sprite || !actor.sprite.texture || !motionGarment) return;
        // The normal collar is already painted in every native movement cel.
        if (garmentName == "default") return;
        Sprite source = actor.sprite;
        if (runReference && source.texture != runReference) return;
        if (!runReference && source.texture.name.IndexOf("Run", StringComparison.OrdinalIgnoreCase) < 0) return;

        Texture2D texture;
        if (!motionTextures.TryGetValue(garmentName, out texture) || !texture)
        {
            texture = Resources.Load<Texture2D>("PaytakFinalMotion/Side_" + garmentName);
            if (!texture) return;
            motionTextures[garmentName] = texture;
        }
        string key = garmentName + ":" + source.GetInstanceID().ToString();
        Sprite registered;
        float sx = texture.width / (float)Mathf.Max(1, source.texture.width);
        float sy = texture.height / (float)Mathf.Max(1, source.texture.height);
        if (!motionSprites.TryGetValue(key, out registered) || !registered)
        {
            Rect r = source.rect;
            Rect pixels = new Rect(r.x * sx, r.y * sy, r.width * sx, r.height * sy);
            if (pixels.width < 1 || pixels.height < 1 || pixels.x < 0 || pixels.y < 0 ||
                pixels.xMax > texture.width + .01f || pixels.yMax > texture.height + .01f) return;
            Vector2 pivot = new Vector2(source.pivot.x / Mathf.Max(1f, r.width),
                source.pivot.y / Mathf.Max(1f, r.height));
            registered = Sprite.Create(texture, pixels, pivot,
                Mathf.Max(.01f, source.pixelsPerUnit * sx), 0, SpriteMeshType.FullRect);
            registered.name = "Paytak side " + garmentName + " " + source.GetInstanceID().ToString();
            registered.hideFlags = HideFlags.DontSave;
            motionSprites[key] = registered;
        }
        motionGarment.sprite = registered;
        motionGarment.transform.localPosition = Vector3.zero;
        motionGarment.transform.localRotation = Quaternion.identity;
        // Independent x/y correction also keeps registration exact when a
        // platform downsizes a non-power-of-two texture by a rounded pixel.
        motionGarment.transform.localScale = new Vector3(1f, sx / Mathf.Max(.0001f, sy), 1f);
        Sync(motionGarment, 3);
        motionGarment.enabled = actor.enabled && registered;
    }

    void PlaceGarment(SpriteRenderer layer, Vector2 anchor, Vector2 size, float angle, Bounds bounds)
    {
        layer.enabled = layer.sprite;
        if (!layer.sprite) return;
        float x = bounds.min.x + bounds.size.x * anchor.x;
        float y = bounds.min.y + bounds.size.y * anchor.y;
        layer.transform.localPosition = new Vector3(actor.flipX ? -x : x, actor.flipY ? -y : y, 0);
        Vector2 dimensions = layer.sprite.bounds.size;
        float sx = bounds.size.y * Mathf.Max(.01f, size.x) / Mathf.Max(.001f, dimensions.x);
        float sy = size.y > 0 ? bounds.size.y * size.y / Mathf.Max(.001f, dimensions.y) : sx;
        layer.transform.localScale = new Vector3(sx, sy, 1);
        layer.transform.localRotation = Quaternion.Euler(0, 0, actor.flipX ? -angle : angle);
    }

    void PlaceOriginal(SpriteRenderer layer, Rect rect, bool enabled)
    {
        layer.enabled = enabled && layer.sprite;
        if (!layer.enabled) return;
        Sprite source = actor.sprite;
        Vector2 pixelCenter = new Vector2((rect.x + rect.width * .5f) * source.rect.width,
            (rect.y + rect.height * .5f) * source.rect.height);
        Vector2 local = (pixelCenter - source.pivot) / Mathf.Max(1f, source.pixelsPerUnit);
        layer.transform.localPosition = new Vector3(actor.flipX ? -local.x : local.x, actor.flipY ? -local.y : local.y, 0);
        layer.transform.localScale = Vector3.one;
        layer.transform.localRotation = Quaternion.identity;
    }

    void Sync(SpriteRenderer layer, int order)
    {
        if (!layer) return;
        layer.flipX = actor.flipX; layer.flipY = actor.flipY;
        layer.color = actor.color;
        layer.sharedMaterial = actor.sharedMaterial;
        layer.sortingLayerID = actor.sortingLayerID;
        layer.sortingOrder = actor.sortingOrder + order;
        layer.maskInteraction = actor.maskInteraction;
    }

    Sprite Foreground(Sprite source, Rect normalized, string part)
    {
        if (!source || !source.texture || normalized.width <= 0 || normalized.height <= 0) return null;
        string key = source.GetInstanceID().ToString() + ":" + part;
        Sprite found;
        if (foregroundSprites.TryGetValue(key, out found) && found) return found;
        Rect pixels = source.rect;
        pixels = new Rect(pixels.x + normalized.x * pixels.width, pixels.y + normalized.y * pixels.height,
            normalized.width * pixels.width, normalized.height * pixels.height);
        // Cropping a texture region does not require its import Read/Write flag.
        found = Sprite.Create(source.texture, pixels, new Vector2(.5f, .5f), source.pixelsPerUnit, 0, SpriteMeshType.FullRect);
        found.name = "Paytak preserved " + part;
        found.hideFlags = HideFlags.DontSave;
        foregroundSprites[key] = found;
        return found;
    }

    static PoseFit FitForPose(string state)
    {
        var fit = new PoseFit {
            body = new Vector2(.5f, .26f), bodySize = new Vector2(.39f, .29f),
            hat = new Vector2(.5f, .72f), glasses = new Vector2(.5f, .61f), neck = new Vector2(.55f, .34f),
            hatWidth = .38f, glassesWidth = .30f,
            paws = new Rect(.27f, .20f, .46f, .20f), collar = new Rect(.35f, .37f, .30f, .15f)
        };
        switch (state)
        {
            case "walk": case "run":
                fit.body = new Vector2(.40f, .27f); fit.bodySize = new Vector2(.40f, .27f); fit.rotation = -13;
                fit.hat = new Vector2(.69f, .69f); fit.glasses = new Vector2(.73f, .55f); fit.neck = new Vector2(.66f, .29f);
                fit.hatWidth = .35f; fit.glassesWidth = .24f;
                fit.paws = new Rect(.48f, .02f, .50f, .32f); fit.collar = new Rect(.54f, .24f, .41f, .18f); break;
            case "carry":
                // Upright three-quarter walk, with both original forepaws
                // holding the bowl. This is not the quadruped running pose.
                fit.body = new Vector2(.47f, .28f); fit.bodySize = new Vector2(.40f, .31f);
                fit.hat = new Vector2(.56f, .75f); fit.glasses = new Vector2(.60f, .645f); fit.neck = new Vector2(.60f, .36f);
                fit.hatWidth = .37f; fit.glassesWidth = .27f;
                fit.paws = new Rect(.24f, .25f, .65f, .19f); fit.collar = new Rect(.40f, .405f, .32f, .15f); break;
            case "read":
                fit.body = new Vector2(.50f, .23f); fit.bodySize = new Vector2(.43f, .29f);
                fit.paws = new Rect(.14f, .14f, .73f, .25f); break;
            case "tea":
                fit.glasses = new Vector2(.5f, .63f);
                fit.body = new Vector2(.50f, .24f);
                fit.paws = new Rect(.22f, .25f, .56f, .16f); break;
            case "chop": case "cook":
                fit.body = new Vector2(.50f, .23f); fit.bodySize = new Vector2(.41f, .28f);
                fit.paws = new Rect(.12f, .20f, .81f, .22f); break;
            case "stir":
                fit.body = new Vector2(.50f, .23f); fit.bodySize = new Vector2(.43f, .28f);
                fit.paws = new Rect(.13f, .17f, .76f, .28f); break;
            case "eat":
                fit.body = new Vector2(.50f, .23f); fit.bodySize = new Vector2(.43f, .29f);
                fit.paws = new Rect(.12f, .20f, .79f, .25f); break;
            case "cinema":
                fit.body = new Vector2(.50f, .23f); fit.bodySize = new Vector2(.45f, .29f);
                fit.paws = new Rect(.12f, .18f, .78f, .27f); break;
        }
        return fit;
    }

    void OnDisable()
    {
        if (visuals) visuals.SetActive(false);
    }
    void OnEnable()
    {
        if (visuals) visuals.SetActive(true);
    }
    void OnDestroy() { ReleaseVisuals(); }
    void ReleaseVisuals()
    {
        if (visuals) { visuals.SetActive(false); Destroy(visuals); }
        visuals = null; body = head = neck = paws = collar = motionGarment = null;
        previousCel = null; previousPose = null;
        foreach (var sprite in foregroundSprites.Values) if (sprite) Destroy(sprite);
        foregroundSprites.Clear();
        foreach(var sprite in fittedIdle.Values) if(sprite) Destroy(sprite);
        fittedIdle.Clear();
        foreach (var sprite in motionSprites.Values) if (sprite) Destroy(sprite);
        motionSprites.Clear();
        motionTextures.Clear();
    }
}
