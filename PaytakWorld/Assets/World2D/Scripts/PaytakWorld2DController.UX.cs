using System;
using UnityEngine;

// Targeted UX changes on top of Final Polish; no PlayerPrefs, currency or
// recipe implementation is duplicated here.
public partial class PaytakWorld2DController
{
    void LoadUXArt() {
        if(!cozy90Enabled || roomItemTextures90==null || roomItemBounds90==null)return;
        for(int i=0;i<PaytakRoomInventory.Catalog.Length;i++) {
            if(i>=roomItemTextures90.Length||i>=roomItemBounds90.Length)break;
            var item=PaytakRoomInventory.Catalog[i]; if(item==null)continue;
            string name=PaytakRoomInventory.IsOutfit(item)?"OutfitPose_"+PaytakUXArt.OutfitName(item.Id):item.Id=="bedroom.moonrug"?"BedroomMoonRug":null;
            if(name==null)continue;
            var t=PaytakUXArt.TextureFor(name); if(!t)continue;
            // Only replace the display art at runtime. Existing product IDs and
            // serialized texture references are never edited or written to disk.
            roomItemTextures90[i]=t;roomItemBounds90[i]=new Rect(0,0,1,1);
        }
    }
    void PreviewWardrobeActorUX() {
        if(!actor||!rabbit||!idle||!cam)return;
        // Preview-only staging: do not mutate playerX or the saved room position.
        float panelLeft=WardrobePanelUX.xMin;
        float screenX=Mathf.Clamp(panelLeft*.47f,Screen.width*.12f,Screen.width*.40f);
        float x=cam.ScreenToWorldPoint(new Vector3(screenX,0,Mathf.Abs(cam.transform.position.z))).x;
        actor.position=new Vector3(x,FloorY,-1);
        actor.localRotation=Quaternion.identity;
        actor.localScale=Vector3.one*idleScale*1.13f;
        rabbit.sprite=idle;rabbit.flipX=false;rabbit.sortingOrder=15;
    }
    bool TryOpenLibraryUX(Vector3 world) {
        if(!cozy90Enabled||!InSalon||!HasSlot(3)||furniture==null||furniture.Length<=3)return false;
        var shelf=furniture[3];
        if(!shelf||!shelf.sprite||!shelf.enabled||!shelf.gameObject.activeInHierarchy||!Hit(shelf.bounds,world))return false;
        LeaveActivity();manualVelocity=velocityDamp=0;
        OpenShop90(0,1);return true;
    }
    void DrawSingleLineMenuUX(Rect r,string label) {
        if(buttonStyle==null)return;
        var style=new GUIStyle(buttonStyle){wordWrap=false,clipping=TextClipping.Clip,alignment=TextAnchor.MiddleCenter,
            padding=new RectOffset(Mathf.RoundToInt(8*Unit),Mathf.RoundToInt(8*Unit),Mathf.RoundToInt(3*Unit),Mathf.RoundToInt(3*Unit)),
            fontSize=Mathf.Max(11,Mathf.RoundToInt(18*Unit))};
        var content=new GUIContent(label);
        while(style.fontSize>8 && style.CalcSize(content).x>r.width-8*Unit)style.fontSize--;
        PaytakCozyTheme.DrawButton(r,label,style);
    }

    bool CinemaSplitActiveUX => roomId==4&&routine==Routine.Watching&&panel==""&&cinemaScreenPolish&&cinemaScreenPolish.splitView;
    Rect CinemaExitUX => R(W-172,12,152,38);
    Rect CinemaFrameUX {
        get {
            float ratio=1672f/941f;
            float w=Mathf.Min(Screen.width,Screen.height*ratio),h=w/ratio;
            return new Rect((Screen.width-w)*.5f,(Screen.height-h)*.5f,w,h);
        }
    }
    static Rect RelativeUX(Rect r,float x,float y,float w,float h) => new Rect(r.x+r.width*x,r.y+r.height*y,r.width*w,r.height*h);
    static Rect FitUX(Rect area,float aspect) {
        aspect=Mathf.Max(.001f,aspect);float w=Mathf.Min(area.width,area.height*aspect),h=w/aspect;
        return new Rect(area.center.x-w*.5f,area.center.y-h*.5f,w,h);
    }
    static void SolidUX(Rect r,Color color) {
        Color previous=GUI.color;GUI.color=color;GUI.DrawTexture(r,Texture2D.whiteTexture);GUI.color=previous;
    }
    static void DrawSpriteUX(SpriteRenderer renderer,Rect rect) {
        if(!renderer||!renderer.enabled||!renderer.sprite||!renderer.sprite.texture)return;
        var s=renderer.sprite;var t=s.texture;var uv=s.rect;
        uv=new Rect(uv.x/t.width,uv.y/t.height,uv.width/t.width,uv.height/t.height);
        if(renderer.flipX){uv.x+=uv.width;uv.width=-uv.width;}
        if(renderer.flipY){uv.y+=uv.height;uv.height=-uv.height;}
        Color before=GUI.color;GUI.color=renderer.color;GUI.DrawTextureWithTexCoords(rect,t,uv,true);GUI.color=before;
    }
    void DrawLivePaytakUX(Rect area) {
        GUI.BeginGroup(area);
        try {
            Rect local=new Rect(0,0,area.width,area.height);
            SolidUX(local,new Color(.25f,.17f,.16f,1));
            var sofa=ObjectPolish("cinema.sofa");
            if(sofa&&sofa.sprite) {
                var b=sofa.sprite.bounds;
                var dst=FitUX(new Rect(local.width*.06f,local.height*.30f,local.width*.88f,local.height*.72f),b.size.x/Mathf.Max(.001f,b.size.y));
                DrawSpriteUX(sofa,dst);
            }
            if(!rabbit||!rabbit.sprite||!actor)return;
            Bounds rb=rabbit.bounds;
            float size=Mathf.Min(local.width*.72f/Mathf.Max(.001f,rb.size.x),local.height*.90f/Mathf.Max(.001f,rb.size.y));
            float baseX=local.width*.50f,feetY=local.height*.93f;
            // Mirror the actual active renderer layers, including the current
            // popcorn cel, fitted clothing and lap blanket. No static portrait
            // is substituted for the animated character.
            var layers=actor.GetComponentsInChildren<SpriteRenderer>(false);
            Array.Sort(layers,(a,b)=> (a?a.sortingOrder:int.MinValue).CompareTo(b?b.sortingOrder:int.MinValue));
            foreach(var layer in layers) {
                if(!layer||!layer.enabled||!layer.sprite||!layer.gameObject.activeInHierarchy)continue;
                Bounds b=layer.bounds;
                var r=new Rect(baseX+(b.min.x-rb.center.x)*size,feetY-(b.max.y-rb.min.y)*size,b.size.x*size,b.size.y*size);
                DrawSpriteUX(layer,r);
            }
        } finally {GUI.EndGroup();}
    }
    void DrawCinemaUX() {
        Rect frame=CinemaFrameUX;
        SolidUX(new Rect(0,0,Screen.width,Screen.height),new Color(.13f,.09f,.08f,1));
        // These two openings were measured from the actual authored 1672x941 PNG.
        Rect film=RelativeUX(frame,.140f,.140f,.610f,.557f);
        Rect pip=RelativeUX(frame,.648f,.603f,.278f,.288f);
        SolidUX(film,new Color(.16f,.13f,.12f,1));
        Texture picture=cinemaScreenPolish?cinemaScreenPolish.SplitPicture:null;
        if(picture) {
            Color before=GUI.color;GUI.color=new Color(1,1,1,cinemaScreenPolish.SplitOpacity);
            GUI.DrawTexture(FitUX(film,picture.width/(float)Mathf.Max(1,picture.height)),picture,ScaleMode.ScaleToFit,false);GUI.color=before;
        } else {
            string status=cinemaScreenPolish?cinemaScreenPolish.Status:"Video alanı hazır";
            var text=new GUIStyle(textStyle){wordWrap=true,fontSize=Mathf.Max(12,Mathf.RoundToInt(17*Unit)),alignment=TextAnchor.MiddleCenter};
            text.normal.textColor=new Color(.92f,.81f,.63f);
            GUI.Label(new Rect(film.x+18*Unit,film.y+film.height*.35f,film.width-36*Unit,film.height*.25f),status,text);
        }
        DrawLivePaytakUX(pip);
        var artwork=PaytakUXArt.TextureFor("CinemaSplitFrame");
        if(artwork)GUI.DrawTexture(frame,artwork,ScaleMode.StretchToFill,true);
        else {
            var rim=new GUIStyle(shopTab){wordWrap=false};
            PaytakCozyTheme.DrawButton(RelativeUX(frame,.16f,.08f,.52f,.06f),"HavuçFlix",rim);
        }
        var button=new GUIStyle(PaytakCozyTheme.ButtonStyle){wordWrap=false,fontSize=Mathf.Max(10,Mathf.RoundToInt(14*Unit)),padding=new RectOffset(5,5,3,3)};
        PaytakCozyTheme.DrawButton(CinemaExitUX,"İzlemeyi bitir",button);
    }
}
