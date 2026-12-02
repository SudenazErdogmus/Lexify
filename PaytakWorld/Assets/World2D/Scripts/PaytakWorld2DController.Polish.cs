using System;
using UnityEngine;

// Part of the existing controller, not a second controller component.
public partial class PaytakWorld2DController
{
    [Header("Final Polish — Apply Final Polish assigns these automatically")]
    public bool finalPolishConfigured;
    public Texture2D eatingLoopTexture, cinemaLoopTexture, carryingLoopTexture;
    public PaytakCinemaScreen cinemaScreenPolish;
    [Range(.65f,.95f)] public float stoolTopFractionPolish = .84f;
    [Range(3f,6f)] public float eatingSecondsPolish = 4.8f;
    [Tooltip("Foot line from bottom of the cinema sofa's visible bounds.")]
    public Vector2 cinemaSeatPolish = new Vector2(.53f,.30f);

    const float CookingSecondsPolish = 10f;
    PaytakWardrobeVisual wardrobeVisualPolish;
    PaytakMealMotion mealMotionFinal;
    PaytakPolishHud polishHud;
    SpriteRenderer diningTablePolish,diningChairPolish,salonCupPolish,mealPolish,blanketPolish,projectorShelfPolish;
    SpriteRenderer[] completionMotesPolish;
    float cookingElapsedPolish,completionAgePolish=-1;
    bool teaAfterBookPolish,polishReady;
    Sprite defaultMealFix5;
    string wardrobeMessagePolish="Kıyafet seçimi bütün odalarda korunur.";
    Vector2 wardrobeScrollPolish;
    float CharacterHeightPolish => Mathf.Max(.5f,baseCharacterHeight90)*Mathf.Max(1,characterSizeMultiplier90);
    float StoolTopFractionPolish => Mathf.Clamp(stoolTopFractionPolish,.65f,.95f);
    float DesiredCookingFeetYPolish => Mathf.Max(FloorY+.35f,RoomAnchor90(.5f,.482f).y-CharacterHeightPolish*.46f);
    float DiningCharacterHeightPolish => CharacterHeightPolish*.88f;
    float CinemaCharacterHeightPolish => CharacterHeightPolish*.85f;
    bool MealRoutinePolish => routine==Routine.ToKitchen||routine==Routine.Cooking||routine==Routine.CookingDone||routine==Routine.Descending||routine==Routine.ToDining||routine==Routine.Eating||routine==Routine.Happy;
    bool HasCinemaSnackPolish => EquippedPolish("cinema.popcornbowl")||EquippedPolish("cinema.popcornmachine")||EquippedPolish("cinema.snacktable");
    float DiningSeatXPolish => diningChairPolish&&diningChairPolish.sprite?diningChairPolish.bounds.center.x:RoomAnchor90(.225f,.25f).x;
    float DiningSeatYPolish => diningChairPolish&&diningChairPolish.sprite?diningChairPolish.bounds.min.y+diningChairPolish.bounds.size.y*.52f:FloorY+.8f;
    Rect CinemaWatchRectPolish => R(ShopX+225,ShopY+340,390,52);

    bool EquippedPolish(string id) => roomInventory90.IsEquipped(id,devActive);
    SpriteRenderer ObjectPolish(string id) => At90(roomObjects90,PaytakRoomInventory.IndexOf(id));
    SpriteRenderer PropPolish(string name,string art,int order) {
        var sr=MakeRenderer(name,order);sr.sprite=PaytakPolishArt.GetSprite(art);
        sr.gameObject.SetActive(false);
        if(atmosphere90)atmosphere90.RegisterTint(sr);
        return sr;
    }
    void EnsurePolishReferences() {
        if(!cozy90Enabled)return;
        int count=PaytakRoomInventory.Catalog.Length;
        if(roomItemTextures90==null)roomItemTextures90=new Texture2D[count];else if(roomItemTextures90.Length<count)Array.Resize(ref roomItemTextures90,count);
        if(roomItemBounds90==null)roomItemBounds90=new Rect[count];else if(roomItemBounds90.Length<count)Array.Resize(ref roomItemBounds90,count);
        for(int i=0;i<count;i++)if(!roomItemTextures90[i]&&PaytakPolishArt.HasKey(PaytakRoomInventory.Catalog[i].AssetName)) {
            var t=PaytakPolishArt.GetTexture(PaytakRoomInventory.Catalog[i].AssetName);roomItemTextures90[i]=t;
            Rect r=PaytakPolishArt.VisibleRect(t);roomItemBounds90[i]=new Rect(r.x/t.width,r.y/t.height,r.width/t.width,r.height/t.height);
        }
        if(!cozyAnimation90)cozyAnimation90=GetComponent<PaytakActivityAnimator>();
        if(!cozyAnimation90)cozyAnimation90=gameObject.AddComponent<PaytakActivityAnimator>();
        if(cozyAnimation90.eating==null)cozyAnimation90.eating=new PaytakActivityAnimator.Atlas();
        if(cozyAnimation90.carrying==null)cozyAnimation90.carrying=new PaytakActivityAnimator.Atlas();
        if(carryingLoopTexture&&!cozyAnimation90.carrying.texture)cozyAnimation90.carrying.texture=carryingLoopTexture;
        if(cozyAnimation90.cinema==null)cozyAnimation90.cinema=new PaytakActivityAnimator.Atlas();
        if(eatingLoopTexture&&!cozyAnimation90.eating.texture)cozyAnimation90.eating.texture=eatingLoopTexture;
        if(cinemaLoopTexture&&!cozyAnimation90.cinema.texture)cozyAnimation90.cinema.texture=cinemaLoopTexture;
    }
    void InitializePolish() {
        if(!cozy90Enabled||!actor||!rabbit)return;
        polishHud=GetComponent<PaytakPolishHud>();if(!polishHud)polishHud=gameObject.AddComponent<PaytakPolishHud>();
        wardrobeVisualPolish=actor.GetComponent<PaytakWardrobeVisual>();if(!wardrobeVisualPolish)wardrobeVisualPolish=actor.gameObject.AddComponent<PaytakWardrobeVisual>();
        wardrobeVisualPolish.Initialize(rabbit);
        wardrobeVisualPolish.SetIdleReference(idle);
        wardrobeVisualPolish.SetRunReference(runTexture);
        mealMotionFinal = GetComponent<PaytakMealMotion>();
        if (!mealMotionFinal) mealMotionFinal = gameObject.AddComponent<PaytakMealMotion>();
        mealMotionFinal.Initialize(rabbit);
        if(!cinemaScreenPolish)cinemaScreenPolish=GetComponent<PaytakCinemaScreen>();
        if(!cinemaScreenPolish)cinemaScreenPolish=gameObject.AddComponent<PaytakCinemaScreen>();
        cinemaScreenPolish.SetFallbackPlayer(activityVideo);
        cinemaScreenPolish.splitView=true;
        diningTablePolish=PropPolish("Cozy dining table","Dining_Table",12);
        diningChairPolish=PropPolish("Cozy dining chair","Dining_Chair",5);
        salonCupPolish=PropPolish("Steaming cup on side table","Salon_Cup",4);
        projectorShelfPolish=PropPolish("Projector wall shelf","Cinema_ProjectorShelf",-3);
        mealPolish=PropPolish("Prepared meal","Activity_Plate",25);
        defaultMealFix5=mealPolish.sprite;
        blanketPolish=PropPolish("Owned cinema blanket on Paytak","Cinema_BlanketDrape",32);
        var lap=PaytakUXArt.SpriteFor("CinemaLapBlanket",new Vector2(.5f,0));
        if(lap) blanketPolish.sprite=lap;
        mealPolish.transform.SetParent(actor,false);
        blanketPolish.transform.SetParent(actor,false);
        completionMotesPolish=new SpriteRenderer[7];
        for(int i=0;i<completionMotesPolish.Length;i++)completionMotesPolish[i]=PropPolish("Meal completion sparkle "+i,"Cinema_PopcornPiece",24);
        if(cozyAnimation90)cozyAnimation90.BuildOptionalAtlases();
        polishReady=true;RefreshPolishFurniture();UpdateWardrobePolish(false);
    }
    void GroundPlacePolish(SpriteRenderer sr,float x,float floor,float height,float width,int order) {
        if(!sr||!sr.sprite)return;
        var b=sr.sprite.bounds;
        float scale=Mathf.Min(height/Mathf.Max(.001f,b.size.y),width/Mathf.Max(.001f,b.size.x));
        sr.transform.localScale=new Vector3(scale,scale,1);
        sr.transform.SetPositionAndRotation(new Vector3(x-b.center.x*scale,floor-b.min.y*scale,0),Quaternion.identity);
        sr.sortingOrder=order;
    }
    void RefreshPolishFurniture() {
        if(!polishReady||!bg||!bg.sprite)return;
        bool dining=roomId==2&&(EquippedPolish("kitchen.tool.diningset")||MealRoutinePolish);
        if(diningTablePolish)diningTablePolish.gameObject.SetActive(dining);
        if(diningChairPolish)diningChairPolish.gameObject.SetActive(dining);
        if(dining) {
            // Floor contact is behind the foreground walking line, not on it.
            // Standing/walking Paytak (order 10) always passes in front.
            float diningFloor=FloorY+.43f;
            bool seatedAtTable=routine==Routine.Eating||routine==Routine.Happy;
            GroundPlacePolish(diningChairPolish,RoomAnchor90(.218f,.2f).x,diningFloor,CharacterHeightPolish*.78f,bg.bounds.size.x*.13f,5);
            GroundPlacePolish(diningTablePolish,RoomAnchor90(.295f,.2f).x,diningFloor,CharacterHeightPolish*.55f,bg.bounds.size.x*.23f,seatedAtTable?12:6);
        }
        var nightstand=ObjectPolish("bedroom.nightstand");var lamp=ObjectPolish("bedroom.lamp");
        if(roomId==3&&nightstand&&lamp&&nightstand.sprite&&nightstand.gameObject.activeSelf&&lamp.gameObject.activeSelf) {
            Vector3 p=lamp.transform.position;p.y+=nightstand.bounds.max.y-lamp.bounds.min.y;lamp.transform.position=p;
        }
        var projector=ObjectPolish("cinema.projector");
        bool projectorVisible=roomId==4&&projector&&projector.sprite&&projector.gameObject.activeSelf;
        if(projectorShelfPolish){
            projectorShelfPolish.gameObject.SetActive(projectorVisible);
            if(projectorVisible&&projectorShelfPolish.sprite){
                Bounds b=projector.bounds;GroundPlacePolish(projectorShelfPolish,b.center.x,0,1f,b.size.x*1.3f,projector.sortingOrder-1);
                Vector3 p=projectorShelfPolish.transform.position;p.y+=b.min.y-projectorShelfPolish.bounds.max.y;projectorShelfPolish.transform.position=p;
            }
        }
        bool table=InSalon&&furniture[11]&&furniture[11].sprite&&furniture[11].gameObject.activeSelf;
        if(salonCupPolish) {
            salonCupPolish.gameObject.SetActive(table&&routine!=Routine.Drinking);
            if(table){Bounds b=furniture[11].bounds;GroundPlacePolish(salonCupPolish,b.center.x+b.size.x*.13f,b.min.y+b.size.y*.82f,b.size.y*.28f,b.size.x*.40f,4);}
        }
        RefreshFinalRoomsMotion();
    }
    static int IngredientOrdinalPolish(string id) {
        int k=0;foreach(var item in PaytakRoomInventory.Catalog)if(item.Kind==RoomItemKind.Ingredient){if(item.Id==id)return k;k++;}return 0;
    }
    void OverrideItemLayoutPolish(PaytakRoomInventory.Item item,ref Vector3 position,ref float height,ref float width,SpriteRenderer sr) {
        if(item==null||!bg||!bg.sprite||!sr)return;
        float w=bg.bounds.size.x;
        // Props sit on painted counter/shelf surfaces; larger furniture sits on FloorY.
        if(item.Room==2&&item.Kind==RoomItemKind.Equipment) {
            switch(item.AssetName) {
                case "Kitchen_Pan":position=RoomAnchor90(.490f,.503f);height=.43f;width=w*.047f;break;
                case "Kitchen_SpoonJar":position=RoomAnchor90(.135f,.503f);height=.61f;width=w*.041f;break;
                case "Kitchen_CuttingBoard":position=RoomAnchor90(.555f,.503f);height=.36f;width=w*.055f;break;
                case "Kitchen_Kettle":position=RoomAnchor90(.610f,.503f);height=.65f;width=w*.050f;break;
                case "Kitchen_Tableware":position=RoomAnchor90(.665f,.503f);height=.42f;width=w*.049f;break;
                case "Kitchen_Pitcher":position=RoomAnchor90(.235f,.503f);height=.65f;width=w*.045f;break;
                case "Kitchen_Toaster":position=RoomAnchor90(.295f,.503f);height=.49f;width=w*.051f;break;
                case "Kitchen_SinkCaddy":position=RoomAnchor90(.187f,.503f);height=.40f;width=w*.039f;break;
                case "Kitchen_BreadBasket":position=RoomAnchor90(.330f,.2f);height=.60f;width=w*.08f;position.y=FloorY+.05f;sr.sortingOrder=4;break;
                case "Kitchen_OvenMitts":position=RoomAnchor90(.750f,.64f);height=.72f;width=w*.043f;sr.sortingOrder=-1;break;
            }
        }
        if(item.Room==3) {
            switch(item.AssetName) {
                case "Bedroom_Wardrobe":position=RoomAnchor90(.100f,.2f);position.y=FloorY;height=4.0f;width=w*.18f;sr.sortingOrder=-1;break;
                case "Bedroom_Nightstand":position=RoomAnchor90(.465f,.2f);position.y=FloorY;height=CharacterHeightPolish*.58f;width=w*.105f;sr.sortingOrder=0;break;
                case "Bedroom_Lamp":position=RoomAnchor90(.465f,.2f);position.y=EquippedPolish("bedroom.nightstand")?FloorY+CharacterHeightPolish*.58f:FloorY;height=1.18f;width=w*.065f;sr.sortingOrder=2;break;
                case "Bedroom_MoonRug":position=RoomAnchor90(.50f,.2f);position.y=FloorY-.83f;height=2.10f;width=w*.46f;sr.sortingOrder=-4;break;
            }
        }
        if(item.Room==4) {
            float x=.5f,y=FloorY;int order=0;
            switch(item.AssetName) {
                case "Cinema_Sofa":x=.29f;height=CharacterHeightPolish*.94f;width=w*.36f;order=0;break;
                case "Cinema_Screen":x=.73f;y=-.05f;height=3.65f;width=w*.40f;order=-3;break;
                case "Cinema_SnackTable":x=.50f;height=1.5f;width=w*.14f;order=12;break;
                case "Cinema_Blanket":x=.285f;y=FloorY+.80f;height=.95f;width=w*.17f;order=2;break;
                case "Cinema_PopcornMachine":x=.085f;height=2.10f;width=w*.11f;order=1;break;
                case "Cinema_PopcornBowl":x=.50f;y=EquippedPolish("cinema.snacktable")?FloorY+1.18f:FloorY;height=.60f;width=w*.075f;order=14;break;
                case "Cinema_Cushions":x=.36f;y=FloorY+.85f;height=.65f;width=w*.09f;order=3;break;
                case "Cinema_PosterForest":x=.42f;y=1.8f;height=1.5f;width=w*.095f;order=-5;break;
                case "Cinema_PosterMoon":x=.54f;y=1.8f;height=1.5f;width=w*.095f;order=-5;break;
                case "Cinema_FairyLights":x=.48f;y=3.75f;height=.78f;width=w*.73f;order=-4;break;
                case "Cinema_Speakers":x=.75f;height=1.2f;width=w*.17f;order=0;break;
                case "Cinema_Projector":x=.67f;y=3.8f;height=.63f;width=w*.09f;order=-2;break;
                case "Cinema_TicketBox":x=.925f;height=1.18f;width=w*.075f;order=1;break;
                case "Cinema_CarrotClock":x=.86f;y=3.1f;height=.84f;width=w*.07f;order=-5;break;
                case "Cinema_ThrowRug":x=.30f;y=FloorY-.20f;height=.80f;width=w*.41f;order=-4;break;
            }
            position=RoomAnchor90(x,.5f);position.y=y;sr.sortingOrder=order;
        }
    }
    void StartCookingClockPolish() {
        cookingElapsedPolish=0;completionAgePolish=-1;
        if(polishHud){if(KitchenCutawayActiveFix5)polishHud.HideProgress();else polishHud.ShowProgress("Hazırlanıyor",0,CookingSecondsPolish);}
    }
    void TickPolishClock() {
        if(!polishReady)return;
        if(routine==Routine.Cooking&&roomId==2&&!string.IsNullOrEmpty(activeRecipe90)) {
            // Deliberately runs before VideoBusy: a supplied MP4 cannot freeze cooking.
            cookingElapsedPolish=Mathf.Min(CookingSecondsPolish,cookingElapsedPolish+Time.deltaTime);
            var recipe=PaytakRoomInventory.Get(activeRecipe90);
            if(polishHud){if(KitchenCutawayActiveFix5)polishHud.HideProgress();else polishHud.ShowProgress(recipe!=null?recipe.Name:"Hazırlanıyor",cookingElapsedPolish,CookingSecondsPolish);}
            if(cookingElapsedPolish>=CookingSecondsPolish) {
                routine=Routine.CookingDone;routineTimer=0;completionAgePolish=0;videoQueued=false;cookingVideoRequested=false;
                if(activityVideo)activityVideo.CloseImmediately();
                if(cozyAnimation90){cozyAnimation90.Paused=false;cozyAnimation90.StopLoop();}
                if(atmosphere90)atmosphere90.Pulse("done");
                if(polishHud){polishHud.HideProgress();polishHud.Toast("Hazır! Sofraya geçelim.",2);}
            }
        } else if(polishHud)polishHud.HideProgress();
        if(completionAgePolish>=0)completionAgePolish+=Time.deltaTime;
        UpdateCompletionPolish();
    }
    bool TickPolishRoutine() {
        if(!cozy90Enabled)return false;
        switch(routine) {
            case Routine.CookingDone:
                routineTimer+=Time.deltaTime;
                if(routineTimer>=.8f) {
                    if(!string.IsNullOrEmpty(activeRecipe90))GoTo(DiningSeatXPolish,Routine.ToDining);
                    else {routine=Routine.Descending;routineTimer=0;}
                }return true;
            case Routine.Descending:
                routineTimer+=Time.deltaTime;if(routineTimer>=.65f)GoTo(DiningSeatXPolish,Routine.ToDining);return true;
            case Routine.Eating:
                routineTimer+=Time.deltaTime;
                if(routineTimer>=Mathf.Clamp(eatingSecondsPolish,3,6)){routine=Routine.Happy;routineTimer=0;if(polishHud)polishHud.Toast("Afiyet olsun, Paytak!",2);}
                return true;
            case Routine.Happy:
                routineTimer+=Time.deltaTime;if(routineTimer>=1.6f)LeaveActivity();return true;
            case Routine.Drinking:
                if(!CanSit){LeaveActivity();return true;}
                routineTimer+=Time.deltaTime;if(routineTimer>=9.6f)LeaveActivity();return true;
            case Routine.Watching:
                var sofa=ObjectPolish("cinema.sofa");if(roomId!=4||!sofa||!sofa.gameObject.activeSelf){LeaveActivity();return true;}
                routineTimer+=Time.deltaTime;return true;
        }
        return false;
    }
    bool PolishArrival() {
        switch(routine) {
            case Routine.ToDining: routine=Routine.Eating;routineTimer=0;walkTo=false;return true;
            case Routine.ToChairTea: SitDown();activity=2;routine=Routine.Drinking;routineTimer=0;return true;
            case Routine.ToCinema:
                routine=Routine.Watching;routineTimer=0;walkTo=false;
                RefreshFinalRoomsMotion();
                if(atmosphere90)atmosphere90.SetCinemaDim(true);
                if(cinemaScreenPolish)cinemaScreenPolish.Begin(ObjectPolish("cinema.screen"),activityVideo?activityVideo.cinemaClip:null);
                return true;
        }
        return false;
    }
    void FinishReadingPolish() {
        if(!cozy90Enabled||!CanRead)return;
        readingCard=false;readRequested=false;teaAfterBookPolish=true;carryingBook=true;
        videoQueued=false;
        if(activityVideo){activityVideo.ClearReadingCard();activityVideo.CloseImmediately();}
        if(cozyAnimation90){cozyAnimation90.Paused=false;cozyAnimation90.StopLoop();}
        GoTo(furniture[3].transform.position.x+.45f,Routine.ToReturn);
    }
    void BeginCinemaPolish() {
        if(routine==Routine.Watching){LeaveActivity();return;}
        LeaveActivity();panel="";
        Action start=()=>{
            var sofa=ObjectPolish("cinema.sofa");
            if(!sofa||!sofa.sprite||!sofa.gameObject.activeSelf){OpenShop90(3);shopMessage="Önce bir sinema koltuğu yerleştir.";return;}
            GoTo(CinemaApproachXFinalMotion(sofa),Routine.ToCinema);
        };
        if(roomId!=4)SwitchRoom(4,start);else start();
    }
    bool TryPolishPose(out float scale,out float feet) {
        scale=idleScale;feet=FloorY;
        if(!polishReady||!rabbit||!idle)return false;
        bool dining=routine==Routine.Eating||routine==Routine.Happy;
        bool cinema=routine==Routine.Watching;
        bool descending=routine==Routine.Descending||routine==Routine.CookingDone;
        bool carryingMeal=routine==Routine.ToDining;
        if(!dining&&!cinema&&!descending&&!carryingMeal)return false;
        Sprite pose=activities[0]?activities[0]:idle;float height=CharacterHeightPolish;
        if(dining) {
            height=DiningCharacterHeightPolish;feet=DiningSeatYPolish;playerX=DiningSeatXPolish;
            var eat=!SeparateMealFix5&&cozyAnimation90?cozyAnimation90.FirstFrame("eat"):null;if(eat)pose=eat;
            if(routine==Routine.Happy && !SeparateMealFix5 && cozyAnimation90 && cozyAnimation90.eating!=null && cozyAnimation90.eating.frames!=null) {
                var frames=cozyAnimation90.eating.frames;var happy=At90(frames,frames.Length-1);if(happy)pose=happy;
            }
        } else if(cinema) {
            var sofa=ObjectPolish("cinema.sofa");if(!sofa||!sofa.sprite)return false;
            Bounds b=sofa.bounds;playerX=b.min.x+b.size.x*cinemaSeatPolish.x;feet=b.min.y+b.size.y*cinemaSeatPolish.y;height=CinemaCharacterHeightPolish;
            var frame=cozyAnimation90&&HasCinemaSnackPolish?cozyAnimation90.FirstFrame("cinema"):null;if(frame)pose=frame;
        } else {
            var carry=!SeparateMealFix5&&cozyAnimation90?cozyAnimation90.FirstFrame("carry"):null;
            pose=carry?carry:SafeFrame90(stand,stand!=null?stand.Length-1:0);
            feet=carryingMeal?FloorY:routine==Routine.CookingDone?CookingFeetY90:Mathf.Lerp(CookingFeetY90,FloorY,Mathf.SmoothStep(0,1,routineTimer/.65f));
        }
        if (!cinema && SeparateMealFix5 && mealMotionFinal && mealMotionFinal.IsReady && PaytakMotionArt.Body)
            pose = dining && PaytakMotionArt.SeatedBody ? PaytakMotionArt.SeatedBody : PaytakMotionArt.Body;
        rabbit.sprite=pose;rabbit.flipX=carryingMeal&&facingLeft;rabbit.sortingOrder=dining?10:14;
        scale=height/Mathf.Max(.001f,pose.bounds.size.y);return true;
    }
    Sprite MealSpriteFix5() {
        if (string.IsNullOrEmpty(activeRecipe90)) return defaultMealFix5;
        var food = PaytakMotionArt.Meal(activeRecipe90);
        return food ? food : At90(roomSprites90, PaytakRoomInventory.IndexOf(activeRecipe90));
    }
    void UpdatePolishProps() {
        if(!polishReady||!rabbit||!rabbit.sprite)return;
        Bounds b=rabbit.sprite.bounds;
        if(mealPolish) {
            bool carrying=routine==Routine.CookingDone||routine==Routine.Descending||routine==Routine.ToDining;
            bool dining=routine==Routine.Eating||routine==Routine.Happy;
            bool separate=SeparateMealFix5;
            bool show=(carrying&&(separate||!cozyAnimation90||!cozyAnimation90.HasFrames("carry")))||(dining&&(separate||!cozyAnimation90||!cozyAnimation90.HasFrames("eat")));
            mealPolish.gameObject.SetActive(show);
            mealPolish.enabled = true;
            if(show) {
                mealPolish.sprite=MealSpriteFix5();
                if(mealPolish.sprite) {
                    mealPolish.color=rabbit.color;mealPolish.sharedMaterial=rabbit.sharedMaterial;mealPolish.sortingLayerID=rabbit.sortingLayerID;
                    if(dining&&diningTablePolish&&diningTablePolish.sprite) {
                        // Outside the actor's SortingGroup, on top of the table.
                        mealPolish.transform.SetParent(transform,false);
                        Bounds table=diningTablePolish.bounds;
                        GroundPlacePolish(mealPolish,table.center.x-table.size.x*.15f,table.min.y+table.size.y*.84f,
                            CharacterHeightPolish*.22f,table.size.x*.42f,15);
                    } else {
                        // This plate and both paws share world-space anchors;
                        // it cannot remain on the belly while the hands reach elsewhere.
                        mealPolish.transform.SetParent(transform,false);
                        Bounds carryBounds=rabbit.bounds;
                        float x=carryBounds.center.x+(facingLeft?-.45f:.45f)*carryBounds.size.x;
                        GroundPlacePolish(mealPolish,x,carryBounds.min.y+carryBounds.size.y*.25f,
                            carryBounds.size.y*.19f,carryBounds.size.y*.32f,16);
                    }
                }
            }
        }
        if (mealMotionFinal) {
            string mode = !SeparateMealFix5 ? "" : routine == Routine.Eating ? "eat" : routine == Routine.Happy ? "happy"
                : routine == Routine.CookingDone || routine == Routine.Descending || routine == Routine.ToDining ? "carry" : "";
            mealMotionFinal.SetActivity(mode, activeRecipe90, routineTimer, mealPolish);
            if (mealPolish && mealMotionFinal.IsReady && mealMotionFinal.HoldsDrink) mealPolish.enabled = false;
        }
        bool blanket=routine==Routine.Watching&&EquippedPolish("cinema.blanket");
        var folded=ObjectPolish("cinema.blanket");if(folded)folded.enabled=!blanket;
        if(blanketPolish) {
            blanketPolish.gameObject.SetActive(blanket);
            if(blanket&&blanketPolish.sprite) {
                var cloth=blanketPolish.sprite.bounds;
                float scale=Mathf.Min(b.size.x*.95f/Mathf.Max(.001f,cloth.size.x),b.size.y*.17f/Mathf.Max(.001f,cloth.size.y));
                blanketPolish.transform.localScale=Vector3.one*scale;
                blanketPolish.transform.localPosition=new Vector3(b.center.x-cloth.center.x*scale,b.min.y+b.size.y*.035f-cloth.min.y*scale,-.05f);
                blanketPolish.color=rabbit.color;blanketPolish.sharedMaterial=rabbit.sharedMaterial;blanketPolish.sortingLayerID=rabbit.sortingLayerID;
            }
        }
        RefreshPolishFurniture();
    }
    void UpdateCompletionPolish() {
        if(completionMotesPolish==null)return;
        bool visible=completionAgePolish>=0&&completionAgePolish<1.3f&&roomId==2&&actor;
        for(int i=0;i<completionMotesPolish.Length;i++) {
            var sr=completionMotesPolish[i];if(!sr)continue;sr.gameObject.SetActive(visible);if(!visible)continue;
            float t=completionAgePolish/1.3f,a=i*Mathf.PI*2/completionMotesPolish.Length;
            sr.transform.position=actor.position+new Vector3(Mathf.Cos(a)*(.15f+t*.7f),CharacterHeightPolish*.55f+Mathf.Sin(a)*t*.5f+t*.4f,-1.2f);
            sr.transform.localScale=Vector3.one*.035f;sr.color=new Color(1,.86f,.52f,1-t);
        }
    }
    void ClearPolishActivity() {
        teaAfterBookPolish=false;cookingElapsedPolish=0;completionAgePolish=-1;
        if (mealMotionFinal) mealMotionFinal.Stop();
        if (mealPolish) mealPolish.enabled = true;
        if(polishHud)polishHud.HideProgress();
        if(cinemaScreenPolish)cinemaScreenPolish.Stop();
        if(atmosphere90)atmosphere90.SetCinemaDim(false);
        if(mealPolish)mealPolish.gameObject.SetActive(false);
        if(blanketPolish)blanketPolish.gameObject.SetActive(false);
        var folded=ObjectPolish("cinema.blanket");if(folded)folded.enabled=true;
        UpdateCompletionPolish();
    }
    void UpdateWardrobePolish(bool moving) {
        if(!wardrobeVisualPolish)return;
        wardrobeVisualPolish.SetOutfit(roomInventory90.ActiveOutfitId(devActive));
        string pose=routine==Routine.ToDining||routine==Routine.CookingDone||routine==Routine.Descending?"carry":routine==Routine.Eating?"eat":routine==Routine.Watching?"cinema":routine==Routine.Cooking?(cookingKind90=="tea"?"tea":cookingKind90):routine==Routine.Reading?"read":routine==Routine.Drinking?"tea":(moving||jumpTime>=0)?"run":activity>=0?"seat":"idle";
        wardrobeVisualPolish.SetPose(pose);
    }
    Rect WardrobePanelUX => R(W-492,16,476,H-32);
    Rect WardrobeScrollPolish => R(W-470,86,444,H-184);
    Rect WardrobeClosePolish => R(W-198,H-66,174,39);
    Rect WardrobeShopPolish => R(W-470,H-66,250,39);
    Rect WardrobeCardPolish(int i) => new Rect(8*Unit+(i%2)*214*Unit,8*Unit+(i/2)*118*Unit,206*Unit,104*Unit);
    float WardrobeContentHeightPolish => Mathf.Ceil(PaytakRoomInventory.OutfitIds.Length/2f)*118f*Unit + 8f*Unit;
    void WardrobePointerPolish(Vector2 point) {
        if(roomId!=3){panel="";return;}
        if(WardrobeClosePolish.Contains(point)){panel="";return;}
        if(WardrobeShopPolish.Contains(point)){OpenShop90(2);return;}
        if(WardrobeScrollPolish.Contains(point)) {
            Vector2 local=point-new Vector2(WardrobeScrollPolish.x,WardrobeScrollPolish.y)+wardrobeScrollPolish;
            for(int i=0;i<PaytakRoomInventory.OutfitIds.Length;i++) if(WardrobeCardPolish(i).Contains(local)) {
                string id=PaytakRoomInventory.OutfitIds[i];
                if(!roomInventory90.Owns(id,devActive)){wardrobeMessagePolish="Bu kıyafeti mağazadan alabilirsin.";return;}
                string current=roomInventory90.ActiveOutfitId(devActive);
                string next=current==id ? PaytakRoomInventory.DefaultOutfitId : id;
                roomInventory90.TryEquipOutfit(next,devActive,out wardrobeMessagePolish);
                UpdateWardrobePolish(false);return;
            }
        }
    }
    void DrawWardrobePolish() {
        if(roomId!=3)return;
        var paper=PaytakUXArt.TextureFor("WardrobePanel");
        if(paper) GUI.DrawTexture(WardrobePanelUX,paper,ScaleMode.StretchToFill,true);
        else { PaytakCozyTheme.DrawPanel(WardrobePanelUX,shopShell);GUI.Label(R(W-470,30,444,40),"Paytak'ın gardırobu",headingStyle); }
        var name=new GUIStyle(shopName){fontSize=Mathf.Max(11,Mathf.RoundToInt(14*Unit)),wordWrap=true,alignment=TextAnchor.UpperLeft};
        var hint=new GUIStyle(shopHint){fontSize=Mathf.Max(10,Mathf.RoundToInt(11*Unit)),alignment=TextAnchor.MiddleLeft,wordWrap=false};
        string equipped=roomInventory90.ActiveOutfitId(devActive);
        var ev=Event.current;
        if(ev!=null && ev.type==EventType.ScrollWheel && WardrobeScrollPolish.Contains(ev.mousePosition)) {
            wardrobeScrollPolish.y=Mathf.Clamp(wardrobeScrollPolish.y+ev.delta.y*22f*Unit,0,Mathf.Max(0,WardrobeContentHeightPolish-WardrobeScrollPolish.height));
            ev.Use();
        }
        var view=WardrobeScrollPolish;
        var content=new Rect(0,0,430*Unit,WardrobeContentHeightPolish);
        wardrobeScrollPolish=GUI.BeginScrollView(view,wardrobeScrollPolish,content,false,true);
        for(int i=0;i<PaytakRoomInventory.OutfitIds.Length;i++) {
            string id=PaytakRoomInventory.OutfitIds[i];var item=PaytakRoomInventory.Get(id);if(item==null)continue;
            Rect r=WardrobeCardPolish(i);bool has=roomInventory90.Owns(id,devActive),selected=equipped==id;
            PaytakCozyTheme.DrawButton(r,"",selected?shopOwned:has?shopTile:shopLocked,selected);
            var texture=PaytakUXArt.TextureFor("OutfitPose_"+PaytakUXArt.OutfitName(id));
            if(texture) GUI.DrawTexture(new Rect(r.x+8*Unit,r.y+8*Unit,74*Unit,74*Unit),texture,ScaleMode.ScaleToFit,true);
            else {int index=PaytakRoomInventory.IndexOf(id);var old=At90(roomItemTextures90,index);if(old)DrawProductArt(new Rect(r.x+8*Unit,r.y+8*Unit,74*Unit,74*Unit),old,At90(roomItemBounds90,index));}
            GUI.Label(new Rect(r.x+88*Unit,r.y+8*Unit,r.width-96*Unit,42*Unit),item.Name,name);
            GUI.Label(new Rect(r.x+88*Unit,r.y+60*Unit,r.width-96*Unit,24*Unit),selected?(i==0?"Sade görünüm":"Çıkar"):has?"Giy":"Al · "+item.Price+" Altın",hint);
        }
        GUI.EndScrollView();
        GUI.Label(R(W-470,H-94,430,24),wardrobeMessagePolish,hint);
        PaytakCozyTheme.DrawButton(WardrobeShopPolish,"Kıyafet mağazası",shopTab);
        PaytakCozyTheme.DrawButton(WardrobeClosePolish,"Kapat",shopTab);
        var preview=new GUIStyle(headingStyle){fontSize=Mathf.Max(12,Mathf.RoundToInt(15*Unit))};
        PaytakCozyTheme.DrawButton(R(30,H-120,Mathf.Min(260,W-510),42),"Canlı kıyafet ön izlemesi",preview);
    }
    void ApplyPolishGui() {
        buttonStyle=new GUIStyle(PaytakCozyTheme.ButtonStyle);buttonStyle.wordWrap=true;
        textStyle=new GUIStyle(PaytakCozyTheme.LabelStyle);headingStyle=new GUIStyle(PaytakCozyTheme.HeadingStyle);
        shopShell=new GUIStyle(PaytakCozyTheme.PanelStyle);shopTile=new GUIStyle(shopShell);
        shopHeader=new GUIStyle(PaytakCozyTheme.WoodStyle);shopTab=new GUIStyle(PaytakCozyTheme.ButtonStyle);
        shopTabActive=new GUIStyle(PaytakCozyTheme.SelectedStyle);shopBuy=new GUIStyle(shopTabActive);
        shopOwned=new GUIStyle(PaytakCozyTheme.ButtonStyle);PaytakCozyTheme.Restyle(shopOwned,"sage");
        shopLocked=new GUIStyle(PaytakCozyTheme.ButtonStyle);
        shopTitle=new GUIStyle(PaytakCozyTheme.HeadingStyle);shopTitle.alignment=TextAnchor.MiddleLeft;
        shopName=new GUIStyle(PaytakCozyTheme.LabelStyle);shopName.fontStyle=FontStyle.Bold;
        shopHint=new GUIStyle(PaytakCozyTheme.MutedStyle);shopHint.alignment=TextAnchor.MiddleLeft;
    }
    void CleanupPolish() {
        if(cinemaScreenPolish)cinemaScreenPolish.Stop();
        if(wardrobeVisualPolish)wardrobeVisualPolish.Clear();
        if(mealMotionFinal)mealMotionFinal.Stop();
        CleanupFinalRoomsMotion();
        // Shared procedural caches remain valid until all scene users are gone;
        // Unity releases them on application exit. No saved textures are deleted.
    }
}
