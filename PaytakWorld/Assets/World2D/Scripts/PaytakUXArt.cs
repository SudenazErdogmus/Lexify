using System;
using System.Collections.Generic;
using UnityEngine;

// Art is stored under Assets/World2D/Art/Resources/PaytakUX. Resources makes
// the same assets available in the Editor and in Android/iOS player builds.
public static class PaytakUXArt
{
    static readonly Dictionary<string, Texture2D> textures = new Dictionary<string, Texture2D>(StringComparer.Ordinal);
    static readonly Dictionary<string, Sprite> sprites = new Dictionary<string, Sprite>(StringComparer.Ordinal);
    public static string OutfitName(string id) {
        if(string.IsNullOrEmpty(id))return "default";
        return id.Substring(id.LastIndexOf('.')+1).ToLowerInvariant();
    }
    public static Texture2D TextureFor(string name) {
        if(string.IsNullOrEmpty(name))return null;
        Texture2D t;
        if(textures.TryGetValue(name,out t)&&t)return t;
        t=Resources.Load<Texture2D>("PaytakUX/"+name);
        if(t)textures[name]=t;
        return t;
    }
    public static Sprite SpriteFor(string name,Vector2 pivot) {
        string key=name+":"+(pivot.y>.25f?"center":"bottom");Sprite value;
        if(sprites.TryGetValue(key,out value)&&value)return value;
        var t=TextureFor(name);if(!t)return null;
        value=Sprite.Create(t,new Rect(0,0,t.width,t.height),pivot,100,0,SpriteMeshType.FullRect);
        value.name="Paytak UX "+name;value.hideFlags=HideFlags.DontSave;sprites[key]=value;return value;
    }
    public static Sprite Wearable(string id,string part) {
        string name=OutfitName(id);
        if(name=="default")return null;
        var art=SpriteFor("Wear_"+name+"_"+part,new Vector2(.5f,.5f));
        if(art)return art;
        // The new set intentionally has empty head/body/neck slots. Do not
        // accidentally draw a legacy icon on an otherwise complete outfit.
        if(TextureFor("OutfitPose_"+name))return null;
        return PaytakPolishArt.GetWearable(id,part);
    }
}
