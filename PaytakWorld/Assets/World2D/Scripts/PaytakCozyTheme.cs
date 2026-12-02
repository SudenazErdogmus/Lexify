using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.UI;

/// <summary>
/// The same warm paper/wood palette is shared by IMGUI and uGUI controls.
/// DrawButton is deliberately visual-only: the controller still owns pointer
/// input and no GUI event is consumed here.
/// </summary>
public static class PaytakCozyTheme
{
    public static readonly Color Ink = new Color(.28f,.21f,.16f,1);
    public static readonly Color Paper = new Color(.93f,.86f,.70f,1);
    public static readonly Color LightPaper = new Color(.98f,.94f,.83f,1);
    public static readonly Color Green = new Color(.43f,.53f,.36f,1);
    public static readonly Color Wood = new Color(.67f,.48f,.32f,1);
    public static bool PointerIsHeld;
    static Vector2 pointerGuiPosition;
    static int pointerFrame = -1;

    static readonly Dictionary<string, Texture2D> textures = new Dictionary<string, Texture2D>(StringComparer.Ordinal);
    static readonly Dictionary<string, Sprite> sprites = new Dictionary<string, Sprite>(StringComparer.Ordinal);
    static GUIStyle buttonStyle, selectedStyle, panelStyle, woodStyle, labelStyle, headingStyle, mutedStyle, shadowStyle;
    static GUISkin lastSkin;
    static readonly Dictionary<int, float> hoverAmounts = new Dictionary<int,float>();
    static readonly Dictionary<int, int> lastHoverFrame = new Dictionary<int,int>();
    const int Size = 128;

    // Callers adjust font sizes/alignment per panel. Return independent styles
    // so restyling an owned-item card cannot also recolor the movement buttons.
    public static GUIStyle ButtonStyle { get { EnsureStyles(); return new GUIStyle(buttonStyle); } }
    public static GUIStyle SelectedStyle { get { EnsureStyles(); return new GUIStyle(selectedStyle); } }
    public static GUIStyle PanelStyle { get { EnsureStyles(); return new GUIStyle(panelStyle); } }
    public static GUIStyle WoodStyle { get { EnsureStyles(); return new GUIStyle(woodStyle); } }
    public static GUIStyle LabelStyle { get { EnsureStyles(); return new GUIStyle(labelStyle); } }
    public static GUIStyle HeadingStyle { get { EnsureStyles(); return new GUIStyle(headingStyle); } }
    public static GUIStyle MutedStyle { get { EnsureStyles(); return new GUIStyle(mutedStyle); } }

    static void EnsureStyles()
    {
        if(buttonStyle!=null && lastSkin==GUI.skin)return;
        lastSkin=GUI.skin;
        buttonStyle=MakeStyle(GetTexture("paper"),GetTexture("hover"),GetTexture("pressed"),Ink,true);
        selectedStyle=MakeStyle(GetTexture("sage"),GetTexture("sage-hover"),GetTexture("sage-pressed"),LightPaper,true);
        panelStyle=MakeStyle(GetTexture("panel"),GetTexture("panel"),GetTexture("panel"),Ink,false);
        woodStyle=MakeStyle(GetTexture("wood"),GetTexture("wood-hover"),GetTexture("wood-pressed"),LightPaper,true);
        shadowStyle=MakeStyle(GetTexture("shadow"),GetTexture("shadow"),GetTexture("shadow"),Color.clear,false);
        labelStyle=new GUIStyle(GUI.skin.label){alignment=TextAnchor.MiddleCenter,wordWrap=true,fontSize=17,padding=new RectOffset(4,4,2,2)};
        SetInk(labelStyle,Ink);
        headingStyle=new GUIStyle(labelStyle){fontSize=22,fontStyle=FontStyle.Bold};
        mutedStyle=new GUIStyle(labelStyle){fontSize=13};SetInk(mutedStyle,new Color(.43f,.35f,.27f,1));
    }
    static GUIStyle MakeStyle(Texture2D normal,Texture2D hover,Texture2D pressed,Color ink,bool bold)
    {
        var result=new GUIStyle(GUI.skin.box){alignment=TextAnchor.MiddleCenter,wordWrap=true,fontSize=17,
            fontStyle=bold?FontStyle.Bold:FontStyle.Normal,border=new RectOffset(26,26,26,26),
            padding=new RectOffset(14,14,7,7),margin=new RectOffset(3,3,3,3),overflow=new RectOffset()};
        result.normal.background=result.onNormal.background=normal;
        result.hover.background=result.onHover.background=hover;
        result.active.background=result.onActive.background=pressed;
        result.focused.background=result.onFocused.background=hover;
        SetInk(result,ink);return result;
    }
    public static void SetInk(GUIStyle style,Color color)
    {
        if(style==null)return;
        style.normal.textColor=style.hover.textColor=style.active.textColor=style.focused.textColor=color;
        style.onNormal.textColor=style.onHover.textColor=style.onActive.textColor=style.onFocused.textColor=color;
    }
    /// <summary>Use once inside the controller's InitGui after its original style creation.</summary>
    public static void Restyle(GUIStyle style,string surface="paper",Color? ink=null)
    {
        if(style==null)return;
        string baseKey=surface=="sage"?"sage":surface=="wood"?"wood":surface=="panel"?"panel":"paper";
        style.normal.background=style.onNormal.background=GetTexture(baseKey);
        string hover=baseKey=="paper"?"hover":baseKey=="panel"?"panel":baseKey+"-hover";
        string active=baseKey=="paper"?"pressed":baseKey=="panel"?"panel":baseKey+"-pressed";
        style.hover.background=style.onHover.background=GetTexture(hover);
        style.active.background=style.onActive.background=GetTexture(active);
        style.focused.background=style.onFocused.background=GetTexture(hover);
        style.border=new RectOffset(26,26,26,26);style.padding=new RectOffset(12,12,6,6);
        style.alignment=TextAnchor.MiddleCenter;style.wordWrap=true;
        SetInk(style,ink??(baseKey=="sage"||baseKey=="wood"?LightPaper:Ink));
    }

    /// <summary>Optional touch feedback hook. Input uses bottom-left screen coordinates.</summary>
    public static void SetPointer(Vector2 screenPosition,bool held)
    {
        pointerGuiPosition=new Vector2(screenPosition.x,Screen.height-screenPosition.y);
        pointerFrame=Time.frameCount;PointerIsHeld=held;
    }
    public static void DrawButton(Rect rectangle,string text,GUIStyle style=null,bool selected=false,bool held=false)
    {
        if(rectangle.width<=0 || rectangle.height<=0)return;
        EnsureStyles();style=style??(selected?selectedStyle:buttonStyle);
        Event ev=Event.current;
        Vector2 pointer=pointerFrame==Time.frameCount?pointerGuiPosition:ev!=null?ev.mousePosition:new Vector2(-10000,-10000);
        bool hover=rectangle.Contains(pointer);
        bool pressed=hover&&(held||PointerIsHeld);
        int id=RectId(rectangle,text);
        float amount;hoverAmounts.TryGetValue(id,out amount);
        int frame;lastHoverFrame.TryGetValue(id,out frame);
        if(frame!=Time.frameCount){amount=Mathf.MoveTowards(amount,hover?1:0,Mathf.Max(.016f,Time.unscaledDeltaTime)*8);hoverAmounts[id]=amount;lastHoverFrame[id]=Time.frameCount;}
        if(hoverAmounts.Count>512){hoverAmounts.Clear();lastHoverFrame.Clear();}
        float unit=Mathf.Max(.5f,Mathf.Min(Screen.width/960f,Screen.height/540f));
        Rect shadow=rectangle;shadow.x+=unit*1.5f;shadow.y+=unit*(pressed?1:3.5f);
        GUI.Box(shadow,GUIContent.none,shadowStyle);
        Rect front=rectangle;front.y+=(pressed?1.8f:-amount*.8f)*unit;
        // Use GUIStyle.Draw to select real hover/pressed textures even though
        // controls intentionally remain GUI.Box from the input system's view.
        if(ev==null||ev.type!=EventType.Repaint){GUI.Box(front,GUIContent.none,style);return;}
        Color previousColor=GUI.color;
        if(!GUI.enabled)GUI.color=new Color(previousColor.r,previousColor.g,previousColor.b,previousColor.a*.58f);
        style.Draw(front,new GUIContent(text??""),hover,pressed,selected,false);
        GUI.color=previousColor;
    }
    static int RectId(Rect r,string text)
    {
        unchecked{return ((Mathf.RoundToInt(r.x)*397)^Mathf.RoundToInt(r.y)*197)^((text??"").GetHashCode());}
    }
    public static void DrawPanel(Rect rectangle,GUIStyle style=null,bool shadow=true)
    {
        EnsureStyles();style=style??panelStyle;
        if(shadow){Rect shifted=rectangle;shifted.x+=3;shifted.y+=5;GUI.Box(shifted,GUIContent.none,shadowStyle);}
        GUI.Box(rectangle,GUIContent.none,style);
    }

    public static Texture2D GetTexture(string variant)
    {
        Texture2D value;if(textures.TryGetValue(variant,out value)&&value)return value;
        bool shadow=variant=="shadow",wood=variant.StartsWith("wood",StringComparison.Ordinal),sage=variant.StartsWith("sage",StringComparison.Ordinal);
        Color fill=wood?Wood:sage?Green:Paper;
        if(variant=="panel")fill=LightPaper;
        bool hover=variant=="hover"||variant.EndsWith("-hover",StringComparison.Ordinal);
        bool pressed=variant=="pressed"||variant.EndsWith("-pressed",StringComparison.Ordinal);
        if(hover)fill=Color.Lerp(fill,LightPaper,.12f);
        if(pressed)fill=Color.Lerp(fill,Ink,.10f);
        value=new Texture2D(Size,Size,TextureFormat.RGBA32,false){name="Paytak cozy UI "+variant,wrapMode=TextureWrapMode.Clamp,filterMode=FilterMode.Bilinear,hideFlags=HideFlags.DontSave};
        var pixels=new Color[Size*Size];
        for(int y=0;y<Size;y++)for(int x=0;x<Size;x++){
            float dx=Mathf.Abs(x-(Size-1)*.5f)-(Size*.5f-23),dy=Mathf.Abs(y-(Size-1)*.5f)-(Size*.5f-23);
            float d=Mathf.Sqrt(Mathf.Max(dx,0)*Mathf.Max(dx,0)+Mathf.Max(dy,0)*Mathf.Max(dy,0))+Mathf.Min(Mathf.Max(dx,dy),0)-19;
            float wobble=.42f*Mathf.Sin(x*.23f+y*.17f)+.23f*Mathf.Sin(y*.47f+x*.03f);d+=wobble;
            float alpha=Mathf.Clamp01(.8f-d);
            if(shadow){pixels[y*Size+x]=new Color(.20f,.14f,.09f,Mathf.Clamp01(1-d/5)*.25f);continue;}
            if(alpha<=0){pixels[y*Size+x]=Color.clear;continue;}
            float noise=Hash(x,y)*.035f;
            float grain=wood?Mathf.Sin(y*.22f+Mathf.Sin(x*.05f)*2.6f)*.021f:Mathf.Sin(x*.82f)*Mathf.Sin(y*.77f)*.008f;
            Color color=fill;
            if(d> -1.8f)color=Ink;
            else if(d> -3.5f)color=Color.Lerp(fill,LightPaper,.45f);
            else if(d> -5.0f)color=Color.Lerp(fill,Ink,.25f);
            else color=new Color(Mathf.Clamp01(fill.r+noise+grain),Mathf.Clamp01(fill.g+noise+grain),Mathf.Clamp01(fill.b+noise+grain),1);
            color.a=alpha;
            pixels[y*Size+x]=color;
        }
        value.SetPixels(pixels);value.Apply(false,false);textures[variant]=value;return value;
    }
    static float Hash(int x,int y) { unchecked {uint n=(uint)(x*374761393+y*668265263+901991);n=(n^(n>>13))*1274126177;return (n&1023)/1023f-.5f;} }
    public static Sprite GetSprite(string variant="paper")
    {
        Sprite sprite;if(sprites.TryGetValue(variant,out sprite)&&sprite)return sprite;
        Texture2D texture=GetTexture(variant);
        sprite=Sprite.Create(texture,new Rect(0,0,Size,Size),new Vector2(.5f,.5f),100,0,SpriteMeshType.FullRect,new Vector4(26,26,26,26));
        sprite.name="Paytak cozy UI "+variant;sprite.hideFlags=HideFlags.DontSave;sprites[variant]=sprite;return sprite;
    }

    public static void Apply(Button button,bool selected=false)
    {
        if(!button)return;
        var image=button.targetGraphic as Image;if(!image)image=button.GetComponent<Image>();
        if(image){image.sprite=GetSprite(selected?"sage":"paper");image.type=Image.Type.Sliced;image.color=Color.white;button.targetGraphic=image;}
        button.transition=Selectable.Transition.SpriteSwap;
        var state=button.spriteState;
        state.highlightedSprite=GetSprite(selected?"sage-hover":"hover");state.pressedSprite=GetSprite(selected?"sage-pressed":"pressed");
        state.selectedSprite=state.highlightedSprite;state.disabledSprite=GetSprite("panel");button.spriteState=state;
        var nav=button.navigation;nav.mode=Navigation.Mode.None;button.navigation=nav;
        foreach(var label in button.GetComponentsInChildren<Text>(true)){
            label.color=selected?LightPaper:Ink;label.fontStyle=FontStyle.Bold;label.resizeTextForBestFit=true;
            label.resizeTextMinSize=Mathf.Min(11,label.fontSize);label.resizeTextMaxSize=Mathf.Max(label.fontSize,14);
            label.raycastTarget=false;label.alignment=TextAnchor.MiddleCenter;
        }
        Shadow shadow=button.GetComponent<Shadow>();if(!shadow)shadow=button.gameObject.AddComponent<Shadow>();
        shadow.effectColor=new Color(.22f,.15f,.10f,.23f);shadow.effectDistance=new Vector2(1.5f,-3);shadow.useGraphicAlpha=true;
    }
    public static void ApplyPanel(Image image,bool wood=false,bool shadow=true)
    {
        if(!image)return;
        image.sprite=GetSprite(wood?"wood":"panel");image.type=Image.Type.Sliced;image.color=Color.white;
        if(shadow){Shadow effect=image.GetComponent<Shadow>();if(!effect)effect=image.gameObject.AddComponent<Shadow>();effect.effectColor=new Color(.20f,.14f,.09f,.23f);effect.effectDistance=new Vector2(2,-4);effect.useGraphicAlpha=true;}
    }
    public static void ReleaseAll()
    {
        foreach(var sprite in sprites.Values)DestroyOwned(sprite);
        foreach(var texture in textures.Values)DestroyOwned(texture);
        sprites.Clear();textures.Clear();hoverAmounts.Clear();lastHoverFrame.Clear();
        buttonStyle=selectedStyle=panelStyle=woodStyle=labelStyle=headingStyle=mutedStyle=shadowStyle=null;lastSkin=null;PointerIsHeld=false;pointerFrame=-1;
    }
    static void DestroyOwned(UnityEngine.Object value)
    {
        if(!value)return;if(Application.isPlaying)UnityEngine.Object.Destroy(value);else UnityEngine.Object.DestroyImmediate(value);
    }
}
