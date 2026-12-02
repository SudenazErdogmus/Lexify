#if UNITY_EDITOR
using System;
using System.Collections.Generic;
using System.IO;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.SceneManagement;

/// <summary>
/// Non-destructive final-polish setup. It only creates missing files in its own
/// new art folder, appends the new catalogue references and registers sprite feet.
/// Existing PNG bytes, purchase IDs, VideoClips and audio slots are untouched.
/// </summary>
public static class PaytakPolishSetup
{
    const string ArtFolder = "Assets/World2D/Art/FinalPolish/";
    const string OriginalArtFolder = "Assets/World2D/Art/Cozy90s/";
    static bool configuring;

    [MenuItem("Tools/Paytak/Apply Final Polish")]
    public static void Apply()
    {
        if(EditorApplication.isPlayingOrWillChangePlaymode){Debug.LogWarning("Önce Play modunu durdur.");return;}
        Scene scene=SceneManager.GetActiveScene();
        if(!scene.IsValid() || !scene.isLoaded){Debug.LogWarning("PaytakWorld sahnesini aç.");return;}
        var matches=new List<PaytakWorld2DController>();
        foreach(GameObject root in scene.GetRootGameObjects())matches.AddRange(root.GetComponentsInChildren<PaytakWorld2DController>(true));
        if(matches.Count!=1){Debug.LogWarning("Aktif sahnede tek bir PaytakWorld2DController bulunmalı. Sahne yeniden oluşturulmadı.");return;}
        var controller=matches[0];
        if(!Configure(controller,true))return;
        EditorSceneManager.MarkSceneDirty(scene);
        if(string.IsNullOrEmpty(scene.path))EditorSceneManager.SaveScene(scene);
        else EditorSceneManager.SaveScene(scene,scene.path);
        Selection.activeGameObject=controller.gameObject;
        Debug.Log("PAYTAK FINAL POLISH HAZIR — ürün görselleri, kıyafetler ve aktivite referansları bağlandı. Oyun kayıtları değişmedi.",controller);
    }

    /// <summary>Safe automatic Editor fallback. Does not save a scene during Play.</summary>
    public static bool EnsureConfigured(PaytakWorld2DController controller)
    {
        if(!controller)return false;
        if(controller.finalPolishConfigured && HasCompleteReferences(controller))return true;
        return Configure(controller,false);
    }

    static bool HasCompleteReferences(PaytakWorld2DController controller)
    {
        int count=PaytakRoomInventory.Catalog.Length;
        if(controller.roomItemTextures90==null || controller.roomItemTextures90.Length!=count ||
           controller.roomItemBounds90==null || controller.roomItemBounds90.Length!=count || !controller.cozyAnimation90)return false;
        for(int i=42;i<count;i++)if(!controller.roomItemTextures90[i])return false;
        var animator=controller.cozyAnimation90;
        return controller.eatingLoopTexture && controller.cinemaLoopTexture && controller.carryingLoopTexture && controller.cinemaScreenPolish &&
            animator.eating!=null && animator.eating.texture && animator.eating.footCorrections!=null && animator.eating.footCorrections.Length==6 &&
            animator.cinema!=null && animator.cinema.texture && animator.cinema.footCorrections!=null && animator.cinema.footCorrections.Length==6 &&
            animator.carrying!=null && animator.carrying.texture && animator.carrying.footCorrections!=null && animator.carrying.footCorrections.Length==6;
    }

    static bool Configure(PaytakWorld2DController controller,bool force)
    {
        if(configuring || !controller)return false;
        configuring=true;
        try {
            // Validate the authored character sheets before mutating references.
            string eatingPath=ArtFolder+"Paytak_EatFinal.png",cinemaPath=ArtFolder+"Paytak_CinemaFinal.png",carryingPath=ArtFolder+"Paytak_CarryFinal.png";
            if(!controller.eatingLoopTexture && !File.Exists(eatingPath))throw new FileNotFoundException("Yeme animasyonu eksik: "+eatingPath);
            if(!controller.cinemaLoopTexture && !File.Exists(cinemaPath))throw new FileNotFoundException("Sinema animasyonu eksik: "+cinemaPath);
            if(!controller.carryingLoopTexture && !File.Exists(carryingPath))throw new FileNotFoundException("Yemek taşıma animasyonu eksik: "+carryingPath);
            ExportMissingArtwork();
            var textures=new Texture2D[PaytakRoomInventory.Catalog.Length];var bounds=new Rect[textures.Length];
            if(controller.roomItemTextures90!=null)Array.Copy(controller.roomItemTextures90,textures,Mathf.Min(textures.Length,controller.roomItemTextures90.Length));
            if(controller.roomItemBounds90!=null)Array.Copy(controller.roomItemBounds90,bounds,Mathf.Min(bounds.Length,controller.roomItemBounds90.Length));
            for(int i=0;i<textures.Length;i++) {
                string artName=PaytakRoomInventory.Catalog[i].AssetName;
                if(i<42) {
                    if(!textures[i])textures[i]=AssetDatabase.LoadAssetAtPath<Texture2D>(OriginalArtFolder+artName+".png");
                    if(textures[i] && !Valid(bounds[i]))bounds[i]=ReadBounds(textures[i]);
                    continue;
                }
                // A custom Inspector texture is retained if it was assigned.
                if(!textures[i])textures[i]=ImportProp(ArtFolder+artName+".png");
                if(!textures[i])throw new InvalidOperationException("Ürün görseli okunamadı: "+artName);
                if(force || !Valid(bounds[i]))bounds[i]=ReadBounds(textures[i]);
            }
            Texture2D eating=controller.eatingLoopTexture?controller.eatingLoopTexture:ImportCharacter(eatingPath);
            Texture2D cinema=controller.cinemaLoopTexture?controller.cinemaLoopTexture:ImportCharacter(cinemaPath);
            Texture2D carrying=controller.carryingLoopTexture?controller.carryingLoopTexture:ImportCharacter(carryingPath);
            if(!eating || !cinema || !carrying)throw new InvalidOperationException("Aktivite PNG referansları eksik.");
            PaytakActivityAnimator animator=controller.cozyAnimation90;
            if(!animator)animator=controller.GetComponent<PaytakActivityAnimator>();
            if(!animator)animator=controller.gameObject.AddComponent<PaytakActivityAnimator>();
            // Prepare data before assigning any expanded controller arrays.
            var eatAtlas=RegisteredAtlas(eating,new Vector2Int(3,2),null);
            var cinemaAtlas=RegisteredAtlas(cinema,new Vector2Int(3,2),null);
            var carryAtlas=RegisteredAtlas(carrying,new Vector2Int(3,2),null);
            PaytakActivityAnimator.Atlas reading=RegisterExisting(animator.reading),tea=RegisterExisting(animator.tea);
            PaytakActivityAnimator.Atlas chopping=RegisterExisting(animator.chopping),stirring=RegisterExisting(animator.stirring);
            var screen=controller.cinemaScreenPolish;
            if(!screen)screen=controller.GetComponent<PaytakCinemaScreen>();
            if(!screen)screen=Application.isPlaying?controller.gameObject.AddComponent<PaytakCinemaScreen>():Undo.AddComponent<PaytakCinemaScreen>(controller.gameObject);
            Undo.RecordObject(controller,"Apply Paytak final polish");Undo.RecordObject(animator,"Register Paytak activity frames");
            Undo.RecordObject(screen,"Connect Paytak cinema video slot");
            controller.roomItemTextures90=textures;controller.roomItemBounds90=bounds;
            controller.eatingLoopTexture=eating;controller.cinemaLoopTexture=cinema;controller.carryingLoopTexture=carrying;controller.cozyAnimation90=animator;
            if(controller.kitchenStepStool90)controller.stepStoolBounds90=ReadBounds(controller.kitchenStepStool90);
            if(controller.furnitureTextures!=null && controller.furnitureTextures.Length>4 && controller.furnitureTextures[4]) {
                if(controller.legacyItemBounds90==null || controller.legacyItemBounds90.Length<18)Array.Resize(ref controller.legacyItemBounds90,18);
                controller.legacyItemBounds90[4]=ReadBounds(controller.furnitureTextures[4]);
            }
            controller.cinemaScreenPolish=screen;
            if(controller.activityVideo)screen.SetFallbackPlayer(controller.activityVideo);
            if(reading!=null)animator.reading=reading;if(tea!=null)animator.tea=tea;
            if(chopping!=null)animator.chopping=chopping;if(stirring!=null)animator.stirring=stirring;
            animator.eating=eatAtlas;animator.cinema=cinemaAtlas;animator.carrying=carryAtlas;animator.frameDissolveSeconds=0;
            controller.finalPolishConfigured=true;
            EditorUtility.SetDirty(controller);EditorUtility.SetDirty(animator);EditorUtility.SetDirty(screen);
            return true;
        } catch(Exception error) {
            // This reports the real missing asset. It does not erase progress or
            // rebuild the existing world to conceal a configuration failure.
            Debug.LogError("Paytak final polish kurulumu: "+error.Message,controller);return false;
        } finally { configuring=false; }
    }

    static void ExportMissingArtwork()
    {
        Directory.CreateDirectory(ArtFolder);
        bool changed=false;
        foreach(string name in PaytakPolishArt.ProductKeys)changed|=ExportOne(name);
        foreach(string name in PaytakPolishArt.HelperKeys)changed|=ExportOne(name);
        if(changed)AssetDatabase.Refresh(ImportAssetOptions.ForceSynchronousImport);
        foreach(string name in PaytakPolishArt.ProductKeys)ImportProp(ArtFolder+name+".png");
        foreach(string name in PaytakPolishArt.HelperKeys)ImportProp(ArtFolder+name+".png");
    }
    static bool ExportOne(string name)
    {
        string path=ArtFolder+name+".png";
        if(File.Exists(path))return false;
        Texture2D texture=PaytakPolishArt.GetTexture(name);
        if(!texture)throw new InvalidOperationException("Çizim anahtarı bulunamadı: "+name);
        byte[] png=texture.EncodeToPNG();
        if(png==null || png.Length==0)throw new InvalidOperationException("PNG oluşturulamadı: "+name);
        File.WriteAllBytes(path,png);return true;
    }
    static Texture2D ImportProp(string path)
    {
        if(!File.Exists(path))return null;
        AssetDatabase.ImportAsset(path,ImportAssetOptions.ForceSynchronousImport);
        var importer=AssetImporter.GetAtPath(path) as TextureImporter;
        if(!importer)return null;
        bool dirty=importer.textureType!=TextureImporterType.Sprite || importer.spriteImportMode!=SpriteImportMode.Single ||
            !importer.alphaIsTransparency || importer.mipmapEnabled || importer.isReadable || importer.npotScale!=TextureImporterNPOTScale.None ||
            importer.filterMode!=FilterMode.Bilinear || importer.wrapMode!=TextureWrapMode.Clamp;
        if(dirty){importer.textureType=TextureImporterType.Sprite;importer.spriteImportMode=SpriteImportMode.Single;importer.spritePixelsPerUnit=100;
            importer.spritePivot=new Vector2(.5f,0);var settings=new TextureImporterSettings();importer.ReadTextureSettings(settings);settings.spriteAlignment=(int)SpriteAlignment.Custom;settings.spritePivot=new Vector2(.5f,0);importer.SetTextureSettings(settings);
            importer.alphaIsTransparency=true;importer.mipmapEnabled=false;importer.isReadable=false;importer.npotScale=TextureImporterNPOTScale.None;
            importer.filterMode=FilterMode.Bilinear;importer.wrapMode=TextureWrapMode.Clamp;importer.SaveAndReimport();}
        return AssetDatabase.LoadAssetAtPath<Texture2D>(path);
    }
    static Texture2D ImportCharacter(string path)
    {
        if(!File.Exists(path))return null;
        AssetDatabase.ImportAsset(path,ImportAssetOptions.ForceSynchronousImport);
        var importer=AssetImporter.GetAtPath(path) as TextureImporter;
        if(!importer)return null;
        bool dirty=importer.textureType!=TextureImporterType.Default || !importer.alphaIsTransparency || importer.mipmapEnabled ||
            importer.maxTextureSize<2048 || importer.npotScale!=TextureImporterNPOTScale.None;
        if(dirty){importer.textureType=TextureImporterType.Default;importer.alphaIsTransparency=true;importer.mipmapEnabled=false;
            importer.maxTextureSize=Mathf.Max(2048,importer.maxTextureSize);importer.npotScale=TextureImporterNPOTScale.None;importer.filterMode=FilterMode.Bilinear;importer.wrapMode=TextureWrapMode.Clamp;importer.SaveAndReimport();}
        return AssetDatabase.LoadAssetAtPath<Texture2D>(path);
    }
    static bool Valid(Rect bounds) => bounds.width>0 && bounds.height>0 && bounds.xMin>=0 && bounds.yMin>=0 && bounds.xMax<=1.001f && bounds.yMax<=1.001f;

    struct Pixels { public Color32[] colors; public int width,height; }
    static Pixels ReadPixels(Texture2D texture)
    {
        if(!texture)throw new ArgumentNullException("texture");
        if(texture.isReadable)return new Pixels{colors=texture.GetPixels32(),width=texture.width,height=texture.height};
        string path=AssetDatabase.GetAssetPath(texture);var importer=AssetImporter.GetAtPath(path) as TextureImporter;
        if(!importer)throw new InvalidOperationException("Görselin okunabilir kaynak dosyası bulunamadı: "+texture.name);
        bool wasReadable=importer.isReadable;
        try {importer.isReadable=true;importer.SaveAndReimport();var loaded=AssetDatabase.LoadAssetAtPath<Texture2D>(path);
            if(!loaded)throw new InvalidOperationException("Görsel yeniden yüklenemedi: "+path);
            return new Pixels{colors=loaded.GetPixels32(),width=loaded.width,height=loaded.height};
        } finally {importer.isReadable=wasReadable;importer.SaveAndReimport();}
    }
    static Rect ReadBounds(Texture2D texture)
    {
        Pixels image=ReadPixels(texture);int minX=image.width,minY=image.height,maxX=-1,maxY=-1;
        for(int y=0;y<image.height;y++)for(int x=0;x<image.width;x++)if(image.colors[y*image.width+x].a>32){minX=Mathf.Min(minX,x);minY=Mathf.Min(minY,y);maxX=Mathf.Max(maxX,x);maxY=Mathf.Max(maxY,y);}
        if(maxX<minX)return new Rect(0,0,1,1);
        return new Rect(minX/(float)image.width,minY/(float)image.height,(maxX-minX+1)/(float)image.width,(maxY-minY+1)/(float)image.height);
    }
    static PaytakActivityAnimator.Atlas RegisterExisting(PaytakActivityAnimator.Atlas atlas)
    {
        if(atlas==null || !atlas.texture)return null;
        return RegisteredAtlas(atlas.texture,atlas.grid,atlas.horizontalCorrections);
    }
    static PaytakActivityAnimator.Atlas RegisteredAtlas(Texture2D texture,Vector2Int grid,float[] existingHorizontal)
    {
        Pixels image=ReadPixels(texture);int columns=Mathf.Clamp(grid.x,1,16),rows=Mathf.Clamp(grid.y,1,16),count=columns*rows;
        float cw=image.width/(float)columns,ch=image.height/(float)rows;
        float left=cw,right=-1,bottom=ch,top=-1;
        var feet=new float[count];var minX=new float[count];var maxX=new float[count];var visible=new bool[count];
        for(int i=0;i<count;i++){feet[i]=ch;minX[i]=cw;maxX[i]=-1;}
        for(int y=0;y<image.height;y++)for(int x=0;x<image.width;x++){
            if(image.colors[y*image.width+x].a<=32)continue;
            int col=Mathf.Min(columns-1,Mathf.FloorToInt(x/cw)),bottomRow=Mathf.Min(rows-1,Mathf.FloorToInt(y/ch));
            int index=(rows-bottomRow-1)*columns+col;
            float localX=x-col*cw,localY=y-bottomRow*ch;
            left=Mathf.Min(left,localX);right=Mathf.Max(right,localX);bottom=Mathf.Min(bottom,localY);top=Mathf.Max(top,localY);
            feet[index]=Mathf.Min(feet[index],localY);minX[index]=Mathf.Min(minX[index],localX);maxX[index]=Mathf.Max(maxX[index],localX);visible[index]=true;
        }
        if(right<left || top<bottom)throw new InvalidOperationException("Animasyon PNG boş: "+texture.name);
        for(int i=0;i<count;i++)if(!visible[i])throw new InvalidOperationException("Animasyon karesi boş: "+texture.name+" / "+i);
        // Register the lower silhouette (the two feet), not a moving spoon or
        // a book at the side of the head. This prevents horizontal prop wobble.
        var footLeft=new float[count];var footRight=new float[count];
        for(int i=0;i<count;i++){footLeft[i]=cw;footRight[i]=-1;}
        float footBand=Mathf.Max(4,(top-bottom)*.18f);
        for(int y=0;y<image.height;y++)for(int x=0;x<image.width;x++){
            if(image.colors[y*image.width+x].a<=32)continue;
            int col=Mathf.Min(columns-1,Mathf.FloorToInt(x/cw)),bottomRow=Mathf.Min(rows-1,Mathf.FloorToInt(y/ch));
            int index=(rows-bottomRow-1)*columns+col;float localY=y-bottomRow*ch;
            if(localY>feet[index]+footBand)continue;
            float localX=x-col*cw;footLeft[index]=Mathf.Min(footLeft[index],localX);footRight[index]=Mathf.Max(footRight[index],localX);
        }
        left=Mathf.Max(0,left-2);right=Mathf.Min(cw-1,right+2);bottom=Mathf.Max(0,bottom-2);top=Mathf.Min(ch-1,top+2);
        var result=new PaytakActivityAnimator.Atlas{texture=texture,grid=new Vector2Int(columns,rows),
            cellBounds=new Rect(left/cw,bottom/ch,(right-left+1)/cw,(top-bottom+1)/ch),footCorrections=new float[count],horizontalCorrections=new float[count]};
        for(int i=0;i<count;i++){
            result.footCorrections[i]=Mathf.Max(0,feet[i]-bottom);
            // Preserve the previous authored registration. New clips use the
            // lower silhouette's center, independent of a moving held prop.
            float center=footRight[i]>=footLeft[i]?(footLeft[i]+footRight[i])*.5f:(minX[i]+maxX[i])*.5f;
            result.horizontalCorrections[i]=existingHorizontal!=null&&existingHorizontal.Length==count?existingHorizontal[i]
                :(right-left+1)*.5f-(center-left);
        }
        return result;
    }
}
#endif
