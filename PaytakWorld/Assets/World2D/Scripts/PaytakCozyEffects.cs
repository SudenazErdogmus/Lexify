using System;
using System.Collections;
using UnityEngine;
using UnityEngine.UI;
using UnityEngine.EventSystems;
#if ENABLE_INPUT_SYSTEM
using UnityEngine.InputSystem.UI;
#endif

// The controller creates this component at runtime. No manual scene UI is required.
public sealed class PaytakCozyEffects : MonoBehaviour
{
    CanvasGroup fade;
    GameObject roomPanel;
    Image[] roomImages;
    Text[] roomLabels;
    Font font;
    Sprite rounded;
    Texture2D roundedTexture, smokeTexture, spoonTexture;
    Sprite spoonSprite;
    Material smokeMaterial;
    ParticleSystem potSteam, cupSteam;
    SpriteRenderer spoon;
    GameObject ownedEventSystem;
    Coroutine transition;
    public bool IsFading { get; private set; }
    public bool RoomPickerVisible => roomPanel && roomPanel.activeSelf;
    static readonly Color Cream = new Color(.99f,.94f,.83f,1f);
    static readonly Color Ink = new Color(.31f,.22f,.13f,1f);
    static readonly Color Green = new Color(.35f,.45f,.26f,1f);

    public void Initialize(string[] names, Action<int> choose, Action close, Material particleTemplate)
    {
        if (fade) return;
        if(names==null || names.Length==0) return;
        font = Resources.GetBuiltinResource<Font>("LegacyRuntime.ttf");
        rounded = MakeRoundedSprite();
        var eventSystem=EventSystem.current;
        if(!eventSystem)eventSystem=FindAnyObjectByType<EventSystem>();
        if(!eventSystem) {
            ownedEventSystem=new GameObject("Paytak UI EventSystem",typeof(EventSystem));
            ownedEventSystem.transform.SetParent(transform,false);
            eventSystem=ownedEventSystem.GetComponent<EventSystem>();
        }
        if(!eventSystem.GetComponent<BaseInputModule>()) {
#if ENABLE_INPUT_SYSTEM
            eventSystem.gameObject.AddComponent<InputSystemUIInputModule>();
#else
            eventSystem.gameObject.AddComponent<StandaloneInputModule>();
#endif
        }
        var canvasObject = new GameObject("Paytak Cozy UI", typeof(RectTransform), typeof(Canvas), typeof(CanvasScaler), typeof(GraphicRaycaster));
        canvasObject.transform.SetParent(transform, false);
        var canvas = canvasObject.GetComponent<Canvas>();
        canvas.renderMode = RenderMode.ScreenSpaceOverlay;
        canvas.sortingOrder = 20000;
        var scaler = canvasObject.GetComponent<CanvasScaler>();
        scaler.uiScaleMode = CanvasScaler.ScaleMode.ScaleWithScreenSize;
        scaler.referenceResolution = new Vector2(960,540);
        scaler.screenMatchMode = CanvasScaler.ScreenMatchMode.Expand;

        roomPanel = new GameObject("Odalar", typeof(RectTransform), typeof(Image));
        roomPanel.transform.SetParent(canvasObject.transform,false);
        Stretch((RectTransform)roomPanel.transform,0);
        roomPanel.GetComponent<Image>().color = new Color(.12f,.08f,.04f,.48f);
        var shell = MakeImage("Room menu",roomPanel.transform, new Vector2(524,350), Vector2.zero, Cream);
        MakeText("Nereye gidelim?",shell.transform,new Vector2(470,50),new Vector2(0,136),28,Ink,true);
        roomImages=new Image[names.Length]; roomLabels=new Text[names.Length];
        for(int i=0;i<names.Length;i++)
        {
            int index=i;
            var pos=new Vector2(i%2==0?-120:120,70-(i/2)*67);
            var b=MakeButton(names[i],shell.transform,new Vector2(224,55),pos,()=>choose?.Invoke(index));
            roomImages[i]=b.GetComponent<Image>(); roomLabels[i]=b.GetComponentInChildren<Text>();
        }
        MakeButton("Kapat",shell.transform,new Vector2(200,45),new Vector2(0,-139),close);
        roomPanel.SetActive(false);

        var fadeObj=new GameObject("Room fade",typeof(RectTransform),typeof(CanvasGroup),typeof(Image));
        fadeObj.transform.SetParent(canvasObject.transform,false);
        Stretch((RectTransform)fadeObj.transform,0);
        fadeObj.GetComponent<Image>().color=new Color(.075f,.05f,.035f,1);
        fade=fadeObj.GetComponent<CanvasGroup>(); fade.alpha=0; fade.blocksRaycasts=false; fade.interactable=false;
        fadeObj.SetActive(false);
        CreateSteam(particleTemplate);
        CreateSpoon();
    }

    static void Stretch(RectTransform t,float margin)
    {
        t.anchorMin=Vector2.zero; t.anchorMax=Vector2.one;
        t.offsetMin=new Vector2(margin,margin); t.offsetMax=new Vector2(-margin,-margin);
    }
    static void Center(RectTransform t,Vector2 size,Vector2 pos)
    {
        t.anchorMin=t.anchorMax=t.pivot=new Vector2(.5f,.5f);
        t.sizeDelta=size;t.anchoredPosition=pos;
    }
    Image MakeImage(string name,Transform parent,Vector2 size,Vector2 pos,Color color)
    {
        var go=new GameObject(name,typeof(RectTransform),typeof(Image));go.transform.SetParent(parent,false);
        Center((RectTransform)go.transform,size,pos);
        var img=go.GetComponent<Image>();img.sprite=rounded;img.type=Image.Type.Sliced;img.color=color;
        PaytakCozyTheme.ApplyPanel(img);
        return img;
    }
    Text MakeText(string value,Transform parent,Vector2 size,Vector2 pos,int max,Color ink,bool bold)
    {
        var go=new GameObject("Text",typeof(RectTransform),typeof(Text));go.transform.SetParent(parent,false);
        Center((RectTransform)go.transform,size,pos);
        var t=go.GetComponent<Text>();t.font=font;t.text=value;t.fontSize=max;t.color=ink;
        t.fontStyle=bold?FontStyle.Bold:FontStyle.Normal;t.alignment=TextAnchor.MiddleCenter;
        t.resizeTextForBestFit=true;t.resizeTextMinSize=12;t.resizeTextMaxSize=max;
        t.horizontalOverflow=HorizontalWrapMode.Wrap;t.verticalOverflow=VerticalWrapMode.Truncate;t.raycastTarget=false;
        return t;
    }
    Button MakeButton(string value,Transform parent,Vector2 size,Vector2 pos,Action click)
    {
        var img=MakeImage(value,parent,size,pos,new Color(.93f,.86f,.73f,1));
        var btn=img.gameObject.AddComponent<Button>();btn.targetGraphic=img;
        var colors=btn.colors;colors.normalColor=Color.white;colors.highlightedColor=new Color(1,.98f,.90f);colors.pressedColor=new Color(.89f,.86f,.77f);colors.selectedColor=Color.white;btn.colors=colors;
        var nav=btn.navigation;nav.mode=Navigation.Mode.None;btn.navigation=nav;
        var t=MakeText(value,img.transform,size,Vector2.zero,21,Ink,true);
        // Padding is real RectTransform space, not text alignment alone.
        var rt=t.rectTransform;Stretch(rt,0);rt.offsetMin=new Vector2(14,8);rt.offsetMax=new Vector2(-14,-8);
        btn.onClick.AddListener(()=>click?.Invoke());PaytakCozyTheme.Apply(btn);return btn;
    }
    Sprite MakeRoundedSprite()
    {
        roundedTexture=new Texture2D(64,64,TextureFormat.RGBA32,false);
        roundedTexture.name="Paytak UI rounded";
        for(int y=0;y<64;y++)for(int x=0;x<64;x++)
        {
            float d=new Vector2(Mathf.Max(Mathf.Abs(x-31.5f)-20,0),Mathf.Max(Mathf.Abs(y-31.5f)-20,0)).magnitude;
            roundedTexture.SetPixel(x,y,new Color(1,1,1,1-Mathf.SmoothStep(0,1,Mathf.InverseLerp(10,12,d))));
        }
        roundedTexture.Apply();roundedTexture.filterMode=FilterMode.Bilinear;
        return Sprite.Create(roundedTexture,new Rect(0,0,64,64),new Vector2(.5f,.5f),100,0,SpriteMeshType.FullRect,new Vector4(14,14,14,14));
    }
    public void ShowRooms(bool show,int current,string[] names)
    {
        if(!roomPanel || roomImages==null || roomLabels==null || names==null)return;
        bool visible=show&&!IsFading;
        if(roomPanel.activeSelf==visible)return;
        roomPanel.SetActive(visible);
        if(!visible)return;
        for(int i=0;i<Mathf.Min(names.Length,Mathf.Min(roomImages.Length,roomLabels.Length));i++)
        {
            if(!roomImages[i] || !roomLabels[i]) continue;
            PaytakCozyTheme.Apply(roomImages[i].GetComponent<Button>(),i==current);
            roomLabels[i].text=names[i]+(i==current?" •":"");
        }
    }
    public void BeginFade(Action atBlack,Action onFinished,float seconds=.4f)
    {
        if(IsFading)return;
        if(!fade || !isActiveAndEnabled) { atBlack?.Invoke(); onFinished?.Invoke(); return; }
        IsFading=true;if(roomPanel)roomPanel.SetActive(false);
        fade.gameObject.SetActive(true);fade.blocksRaycasts=true;
        transition=StartCoroutine(FadeRoutine(atBlack,onFinished,Mathf.Max(.02f,seconds)));
    }
    IEnumerator FadeRoutine(Action atBlack,Action onFinished,float seconds)
    {
        yield return FadeTo(0,1,seconds*.5f);
        try {atBlack?.Invoke();}
        catch(Exception ex){Debug.LogException(ex);}
        yield return FadeTo(1,0,seconds*.5f);
        if(fade){fade.blocksRaycasts=false;fade.gameObject.SetActive(false);}IsFading=false;transition=null;
        onFinished?.Invoke();
    }
    IEnumerator FadeTo(float from,float to,float duration)
    {
        if(!fade)yield break;
        fade.alpha=from;float elapsed=0;
        while(elapsed<duration && fade)
        {
            elapsed+=Time.unscaledDeltaTime;
            float p=Mathf.SmoothStep(0,1,Mathf.Clamp01(elapsed/duration));
            fade.alpha=Mathf.Lerp(from,to,p);yield return null;
        }
        if(fade)fade.alpha=to;
    }

    // Use the URP particle shader, with a saved material from the editor setup to avoid stripping.
    public static Material NewSteamMaterial()
    {
        var shader=Shader.Find("Universal Render Pipeline/Particles/Unlit");
        if(!shader)shader=Shader.Find("Sprites/Default");
        if(!shader)return null;
        var m=new Material(shader){name="Paytak Steam",renderQueue=3000};
        if(m.HasProperty("_Surface"))m.SetFloat("_Surface",1);
        if(m.HasProperty("_Blend"))m.SetFloat("_Blend",0);
        if(m.HasProperty("_SrcBlend"))m.SetFloat("_SrcBlend",(float)UnityEngine.Rendering.BlendMode.SrcAlpha);
        if(m.HasProperty("_DstBlend"))m.SetFloat("_DstBlend",(float)UnityEngine.Rendering.BlendMode.OneMinusSrcAlpha);
        if(m.HasProperty("_ZWrite"))m.SetFloat("_ZWrite",0);
        if(m.HasProperty("_BaseColor"))m.SetColor("_BaseColor",Color.white);
        m.SetOverrideTag("RenderType","Transparent");m.EnableKeyword("_SURFACE_TYPE_TRANSPARENT");
        m.DisableKeyword("_ALPHATEST_ON");m.DisableKeyword("_ALPHAPREMULTIPLY_ON");
        return m;
    }
    void CreateSteam(Material template)
    {
        smokeMaterial=template?new Material(template):NewSteamMaterial();
        if(!smokeMaterial){Debug.LogWarning("Paytak: steam shader unavailable.");return;}
        smokeTexture=new Texture2D(64,64,TextureFormat.RGBA32,false);
        smokeTexture.name="Paytak soft steam";smokeTexture.wrapMode=TextureWrapMode.Clamp;
        for(int y=0;y<64;y++)for(int x=0;x<64;x++)
        {
            float d=new Vector2((x-31.5f)/31.5f,(y-31.5f)/31.5f).magnitude;
            float a=Mathf.Pow(Mathf.Clamp01(1-d*d),2.5f);
            smokeTexture.SetPixel(x,y,new Color(1,1,1,a));
        }
        smokeTexture.Apply();
        if(smokeMaterial.HasProperty("_BaseMap"))smokeMaterial.SetTexture("_BaseMap",smokeTexture);
        if(smokeMaterial.HasProperty("_MainTex"))smokeMaterial.SetTexture("_MainTex",smokeTexture);
        potSteam=MakeSteam("Tencere buhari",5f,.34f);cupSteam=MakeSteam("Fincan buhari",2.3f,.20f);
    }
    ParticleSystem MakeSteam(string name,float rate,float size)
    {
        var go=new GameObject(name);go.transform.SetParent(transform,false);
        var ps=go.AddComponent<ParticleSystem>();ps.Stop(true,ParticleSystemStopBehavior.StopEmittingAndClear);
        var main=ps.main;main.loop=true;main.playOnAwake=false;main.startLifetime=new ParticleSystem.MinMaxCurve(2.0f,3.0f);
        main.startSpeed=0;main.startSize=new ParticleSystem.MinMaxCurve(size*.7f,size*1.15f);main.startColor=Color.white;
        main.gravityModifier=0;main.simulationSpace=ParticleSystemSimulationSpace.World;main.maxParticles=32;
        var emission=ps.emission;emission.rateOverTime=rate;
        var shape=ps.shape;shape.enabled=true;shape.shapeType=ParticleSystemShapeType.Circle;shape.radius=.06f;
        var velocity=ps.velocityOverLifetime;velocity.enabled=true;velocity.space=ParticleSystemSimulationSpace.World;
        velocity.x=new ParticleSystem.MinMaxCurve(.045f);velocity.y=new ParticleSystem.MinMaxCurve(.40f);velocity.z=new ParticleSystem.MinMaxCurve(0);
        var colors=ps.colorOverLifetime;colors.enabled=true;
        var gradient=new Gradient();gradient.SetKeys(new[]{new GradientColorKey(new Color(1,.98f,.94f),0),new GradientColorKey(Color.white,1)},new[]{new GradientAlphaKey(0,0),new GradientAlphaKey(.38f,.15f),new GradientAlphaKey(.18f,.55f),new GradientAlphaKey(0,1)});
        colors.color=new ParticleSystem.MinMaxGradient(gradient);
        var sizes=ps.sizeOverLifetime;sizes.enabled=true;sizes.size=new ParticleSystem.MinMaxCurve(1.8f,AnimationCurve.EaseInOut(0,.45f,1,1));
        var renderer=ps.GetComponent<ParticleSystemRenderer>();renderer.renderMode=ParticleSystemRenderMode.Billboard;
        renderer.sharedMaterial=smokeMaterial;renderer.sortingOrder=16;
        go.SetActive(false);return ps;
    }
    void SetSteam(ParticleSystem ps,bool visible,Vector3 position)
    {
        if(!ps)return;
        ps.transform.position=position;
        if(visible&&!ps.gameObject.activeSelf){ps.gameObject.SetActive(true);ps.Play();}
        else if(!visible&&ps.gameObject.activeSelf){ps.Stop(true,ParticleSystemStopBehavior.StopEmittingAndClear);ps.gameObject.SetActive(false);}
    }
    void CreateSpoon()
    {
        spoonTexture=new Texture2D(32,96,TextureFormat.RGBA32,false);
        for(int y=0;y<96;y++)for(int x=0;x<32;x++)
        {
            float u=(x-15.5f),head=(u/11f)*(u/11f)+((y-17)/15f)*((y-17)/15f);
            bool handle=Mathf.Abs(u)<3.7f&&y>=16&&y<93;
            bool visible=head<=1||handle;
            spoonTexture.SetPixel(x,y,visible?Color.Lerp(new Color(.40f,.19f,.07f),new Color(.82f,.56f,.30f),Mathf.Clamp01((x-4)/24f)):Color.clear);
        }
        spoonTexture.Apply();spoonSprite=Sprite.Create(spoonTexture,new Rect(0,0,32,96),new Vector2(.5f,.15f),100);
        var go=new GameObject("Stirring spoon");go.transform.SetParent(transform,false);
        spoon=go.AddComponent<SpriteRenderer>();spoon.sprite=spoonSprite;spoon.sortingOrder=15;go.SetActive(false);
    }
    public void Kitchen(bool showPot,Vector3 pot,bool showCup,Vector3 cup,bool stirring,float phase)
    {
        SetSteam(potSteam,showPot,pot);SetSteam(cupSteam,showCup,cup);
        if(!spoon)return;
        spoon.gameObject.SetActive(showPot&&stirring);
        if(showPot&&stirring)
        {
            spoon.transform.position=pot+new Vector3(Mathf.Sin(phase*2.1f)*.13f,-.12f,-.2f);
            spoon.transform.localScale=Vector3.one*.73f;
            spoon.transform.rotation=Quaternion.Euler(0,0,15+Mathf.Sin(phase*2.1f)*20);
        }
    }
    void OnDisable()
    {
        if(transition!=null)StopCoroutine(transition);
        transition=null;IsFading=false;
        if(fade){fade.alpha=0;fade.gameObject.SetActive(false);}
        if(roomPanel)roomPanel.SetActive(false);
    }
    void OnDestroy()
    {
        if(smokeMaterial)Destroy(smokeMaterial);if(smokeTexture)Destroy(smokeTexture);
        if(spoonSprite)Destroy(spoonSprite);if(spoonTexture)Destroy(spoonTexture);
        if(rounded)Destroy(rounded);if(roundedTexture)Destroy(roundedTexture);
    }
}
