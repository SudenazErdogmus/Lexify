using System;
using System.Collections.Generic;
using UnityEngine;

/// <summary>
/// Small original painted props for the final update. Existing imported artwork
/// is never changed. Textures are built once, cached, and work in a player build.
/// All coordinates below use a 100 x 100 drawing space, bottom-left origin.
/// </summary>
public static class PaytakPolishArt
{
    public const int TextureSize = 384;
    static readonly Dictionary<string, Texture2D> textures = new Dictionary<string, Texture2D>(StringComparer.Ordinal);
    static readonly Dictionary<string, Sprite> sprites = new Dictionary<string, Sprite>(StringComparer.Ordinal);
    public static readonly string[] ProductKeys = {
        "Kitchen_DiningSet", "Kitchen_Toaster", "Kitchen_SinkCaddy", "Kitchen_OvenMitts", "Kitchen_BreadBasket",
        "Ingredient_Cheese", "Ingredient_Mushrooms", "Ingredient_Oats", "Ingredient_Lemon", "Ingredient_Cocoa",
        "Recipe_MushroomSoup", "Recipe_Oatmeal", "Recipe_LemonTea", "Recipe_CheeseToast", "Recipe_HotCocoa",
        "Bedroom_Nightstand", "Bedroom_MoonRug",
        "Outfit_Default", "Outfit_Apron", "Outfit_Raincoat", "Outfit_BeanieScarf", "Outfit_FlowerHat",
        "Outfit_KnitSweater", "Outfit_Pajamas", "Outfit_GlassesVest", "Outfit_StarCape", "Outfit_CinemaHat",
        "Cinema_Blanket", "Cinema_PopcornMachine", "Cinema_PopcornBowl", "Cinema_Cushions",
        "Cinema_PosterForest", "Cinema_PosterMoon", "Cinema_FairyLights", "Cinema_Speakers",
        "Cinema_Projector", "Cinema_TicketBox", "Cinema_CarrotClock", "Cinema_ThrowRug"
    };
    public static readonly string[] HelperKeys = {
        "Dining_Table", "Dining_Chair", "Activity_Plate", "Activity_Spoon", "Activity_FoodBite",
        "Cinema_BlanketDrape", "Cinema_PopcornPiece", "Salon_Cup", "Activity_ClosedBook", "Cinema_ProjectorShelf"
    };

    static readonly Color Ink = Hex("594537"), Wood = Hex("B68960"), WoodLight = Hex("D5B28A");
    static readonly Color Cream = Hex("F1E4C7"), Paper = Hex("E9D3A3"), Green = Hex("7D9670");
    static readonly Color Sage = Hex("B4C09B"), Rose = Hex("C78781"), Blue = Hex("7798A8");
    static readonly Color Lavender = Hex("A69AB8"), Yellow = Hex("D8B461"), Red = Hex("AE6257");
    static Color Hex(string value) { Color c; ColorUtility.TryParseHtmlString("#" + value, out c); return c; }

    public static bool HasKey(string key)
    {
        if (string.IsNullOrEmpty(key)) return false;
        return Array.IndexOf(ProductKeys, key) >= 0 || Array.IndexOf(HelperKeys, key) >= 0;
    }
    public static Texture2D GetTexture(string key)
    {
        if (!HasKey(key)) return null;
        Texture2D cached;
        if (textures.TryGetValue(key, out cached) && cached) return cached;
        var p = new Paint(TextureSize, StableSeed(key));
        DrawProduct(p, key);
        cached = p.Texture("Paytak painted " + key);
        textures[key] = cached;
        return cached;
    }
    public static Sprite GetSprite(string key)
    {
        Sprite cached;
        if (!string.IsNullOrEmpty(key) && sprites.TryGetValue(key, out cached) && cached) return cached;
        Texture2D texture = GetTexture(key);
        if (!texture) return null;
        cached = Sprite.Create(texture, VisibleRect(texture), new Vector2(.5f, 0), 100, 0, SpriteMeshType.FullRect);
        cached.name = key; cached.hideFlags = HideFlags.DontSave;
        sprites[key] = cached;
        return cached;
    }

    /// <summary>
    /// Returns only the garment, with no rabbit/limbs. Parts are body, head and
    /// neck. Their centered pivot lets the controller register them to each pose.
    /// Collar art already belongs to Paytak and is deliberately not painted over.
    /// </summary>
    public static Sprite GetWearable(string outfitId, string part)
    {
        if (string.IsNullOrEmpty(outfitId) || string.IsNullOrEmpty(part)) return null;
        string name = outfitId.Substring(outfitId.LastIndexOf('.') + 1).ToLowerInvariant();
        part = part.ToLowerInvariant();
        bool has = part == "head" ? name == "beaniescarf" || name == "flowerhat" || name == "glassesvest" || name == "cinemahat"
            : part == "neck" ? name == "beaniescarf"
            : part == "body" && (name == "apron" || name == "raincoat" || name == "knitsweater" || name == "pajamas" || name == "glassesvest" || name == "starcape");
        if (!has) return null;
        string key = "wearable:" + name + ":" + part;
        Sprite cached;
        if (sprites.TryGetValue(key, out cached) && cached) return cached;
        var p = new Paint(TextureSize, StableSeed(key));
        DrawGarment(p, name, part);
        Texture2D t = p.Texture("Paytak " + key); textures[key] = t;
        cached = Sprite.Create(t, VisibleRect(t), new Vector2(.5f, .5f), 100, 0, SpriteMeshType.FullRect);
        cached.name = key; cached.hideFlags = HideFlags.DontSave; sprites[key] = cached;
        return cached;
    }

    public static Rect VisibleRect(Texture2D texture)
    {
        if (!texture) return new Rect(0, 0, 1, 1);
        Color32[] pixels = texture.GetPixels32();
        int left = texture.width, right = -1, bottom = texture.height, top = -1;
        for (int y = 0; y < texture.height; y++) for (int x = 0; x < texture.width; x++) {
            if (pixels[y * texture.width + x].a <= 24) continue;
            left = Mathf.Min(left, x); right = Mathf.Max(right, x); bottom = Mathf.Min(bottom, y); top = Mathf.Max(top, y);
        }
        if (right < left) return new Rect(0, 0, texture.width, texture.height);
        return new Rect(left, bottom, right - left + 1, top - bottom + 1);
    }
    public static void ReleaseAll()
    {
        foreach (var value in sprites.Values) DestroyOwned(value);
        foreach (var value in textures.Values) DestroyOwned(value);
        sprites.Clear(); textures.Clear();
    }
    static void DestroyOwned(UnityEngine.Object value)
    {
        if (!value) return;
        if (Application.isPlaying) UnityEngine.Object.Destroy(value); else UnityEngine.Object.DestroyImmediate(value);
    }
    static int StableSeed(string key) { unchecked { int h = 217; foreach (char c in key) h = h * 31 + c; return h; } }

    static void DrawProduct(Paint p, string key)
    {
        switch (key) {
            case "Kitchen_DiningSet": DiningChair(p, 0, 0, .78f); DiningTable(p, 15, -3, .88f); break;
            case "Dining_Table": DiningTable(p, 0, 0, 1); break;
            case "Dining_Chair": DiningChair(p, 0, 0, 1); break;
            case "Cinema_ProjectorShelf":
                // The visible top edge is the support plane for the projector.
                // Cropped bottom-center placement can align bounds.max.y exactly.
                p.Rounded(19, 16, 9, 64, 2, Wood); p.Rounded(72, 16, 9, 64, 2, Wood);
                p.Polygon(WoodLight,V(26,23),V(26,69),V(45,69),V(45,62));
                p.Polygon(WoodLight,V(74,23),V(74,69),V(55,69),V(55,62));
                p.Rounded(7, 68, 86, 13, 3, Wood); p.Rounded(8, 78, 84, 8, 2, WoodLight);
                p.Line(14,73,86,73,1,Paper); p.Line(17,83,83,83,.8f,Paper);
                p.Oval(23,24,1.5f,1.5f,Ink); p.Oval(77,24,1.5f,1.5f,Ink); break;
            case "Kitchen_Toaster":
                p.Rounded(19, 17, 64, 58, 10, Sage); p.Rounded(25, 70, 50, 8, 3, Ink);
                Bread(p, 31, 72, 16, 18); Bread(p, 54, 73, 16, 18);
                p.Rounded(23, 13, 56, 8, 3, Wood); p.Line(81, 51, 89, 51, 4, Ink);
                p.Rounded(85, 42, 8, 17, 3, Red); p.Oval(66, 33, 6, 6, Cream);
                p.Line(31, 34, 48, 34, 1.1f, Green); p.Line(31, 29, 48, 29, 1.1f, Green); break;
            case "Kitchen_SinkCaddy":
                p.Rounded(13, 16, 74, 27, 5, WoodLight); p.Rounded(19, 43, 24, 36, 4, Green);
                p.Rounded(25, 78, 12, 6, 2, Wood); p.Line(31, 83, 31, 89, 4, Ink); p.Line(31, 89, 44, 89, 4, Ink);
                p.Rounded(24, 54, 14, 15, 2, Cream); p.Leaf(31, 59, 4, 7, 20, Green);
                p.Rounded(48, 37, 29, 23, 4, Yellow); for (int i = 0; i < 5; i++) p.Line(52 + i * 5, 40, 52 + i * 5, 56, .8f, Paper);
                p.Line(66, 60, 70, 87, 4, Wood); p.Oval(70, 86, 9, 4, WoodLight);
                for (int i = 0; i < 6; i++) p.Line(63 + i * 3, 88, 63 + i * 3, 95, 1.2f, Cream);
                p.Line(20, 25, 80, 25, 1, Wood); break;
            case "Kitchen_OvenMitts":
                p.Polygon(Rose, V(18, 13), V(17, 44), V(10, 54), V(12, 65), V(21, 67), V(27, 57), V(29, 85), V(36, 92), V(45, 88), V(48, 77), V(47, 14));
                p.Polygon(Green, V(55, 10), V(54, 73), V(58, 86), V(67, 89), V(74, 81), V(73, 54), V(81, 66), V(89, 64), V(91, 54), V(82, 44), V(83, 10));
                for(int i=0;i<6;i++){p.Line(23,23+i*10,42,34+i*10,.7f,Cream);p.Line(59,20+i*10,78,31+i*10,.7f,Sage);}
                p.Rounded(17, 11, 32, 10, 2, Paper); p.Rounded(54, 8, 30, 10, 2, Paper); break;
            case "Kitchen_BreadBasket":
                Bread(p, 23, 43, 27, 43); Bread(p, 45, 43, 28, 48); Bread(p, 62, 40, 19, 38);
                p.Polygon(WoodLight,V(12,44),V(88,44),V(80,14),V(20,14)); p.Oval(50,44,39,8,Paper);
                p.Line(13,39,87,39,3,Wood); for(int x=24;x<83;x+=10)p.Line(x,16,x-5,39,1.3f,Wood);
                p.Line(19,23,82,23,1.4f,Wood);p.Line(17,31,84,31,1.4f,Wood);break;
            case "Ingredient_Cheese":
                p.Polygon(Yellow,V(16,20),V(83,20),V(83,66),V(54,86),V(16,55));
                p.Polygon(Paper,V(16,55),V(54,86),V(83,66),V(45,39));p.Line(45,39,45,20,1.5f,Ink);
                p.Oval(61,43,6,6,Hex("C49A4D"));p.Oval(74,30,4,4,Hex("C49A4D"));p.Oval(52,30,3,3,Hex("C49A4D"));
                p.Oval(49,62,5,3,Yellow);p.Oval(62,70,4,2.5f,Yellow);break;
            case "Ingredient_Mushrooms":
                Mushroom(p,32,27,25,39,Rose);Mushroom(p,66,23,22,36,WoodLight);Mushroom(p,51,10,21,28,Wood);
                p.Leaf(18,12,5,12,-45,Green);p.Leaf(80,14,4,10,42,Green);break;
            case "Ingredient_Oats":
                p.Polygon(Paper,V(28,14),V(73,14),V(80,39),V(72,79),V(64,86),V(35,83),V(25,42));
                p.Line(34,79,70,79,4,Wood);p.Rounded(34,31,34,35,4,Cream);Wheat(p,51,36,1);Wheat(p,76,10,.72f);break;
            case "Ingredient_Lemon":
                p.Oval(43,43,30,24,Yellow);p.Polygon(Yellow,V(11,43),V(17,49),V(17,36));p.Polygon(Yellow,V(69,45),V(77,43),V(69,37));
                p.Leaf(60,69,8,17,-35,Green);p.Oval(72,25,17,17,Cream);p.Oval(72,25,13,13,Yellow);
                for(int i=0;i<6;i++){float a=i*Mathf.PI/3;p.Line(72,25,72+11*Mathf.Cos(a),25+11*Mathf.Sin(a),1.3f,Cream);}break;
            case "Ingredient_Cocoa":
                p.Rounded(25,15,48,64,5,Wood);p.Rounded(22,76,54,12,3,WoodLight);p.Rounded(32,30,34,33,4,Paper);
                p.Oval(45,47,7,12,Hex("805C45"));p.Oval(56,46,6,10,Hex("805C45"));p.Line(45,38,46,56,1,Cream);
                p.Line(56,39,56,53,1,Cream);p.Line(20,12,78,12,3,Wood);break;
            case "Recipe_MushroomSoup": Bowl(p,WoodLight);Mushroom(p,45,43,18,17,Wood);p.Leaf(64,48,4,8,35,Green);Steam(p,38,75);break;
            case "Recipe_Oatmeal": Bowl(p,Paper);p.Oval(50,54,30,9,Hex("C4A882"));for(int i=0;i<11;i++)p.Oval(27+i*4,53+(i%3)*2,1.6f,1.2f,Cream,false);p.Oval(40,55,4,4,Rose);p.Oval(55,58,4,4,Rose);p.Leaf(63,58,4,7,35,Green);break;
            case "Recipe_LemonTea": Cup(p,Green,Hex("C18B4B"));p.Oval(44,61,10,5,Yellow);p.Line(39,63,48,59,1,Cream);Steam(p,61,77);break;
            case "Recipe_CheeseToast":
                Plate(p);Bread(p,26,29,48,41);p.Polygon(Yellow,V(31,58),V(67,61),V(70,36),V(54,33),V(48,38),V(30,37));
                for(int i=0;i<4;i++)p.Line(36+i*8,39,39+i*8,55,1.1f,Hex("BE8D49"));p.Leaf(79,41,5,12,35,Green);break;
            case "Recipe_HotCocoa":Cup(p,Rose,Hex("795B43"));p.Oval(43,63,7,4,Cream);p.Oval(58,64,6,4,Cream);Steam(p,51,79);break;
            case "Bedroom_Nightstand":
                p.Polygon(Wood,V(17,12),V(24,12),V(27,44),V(18,44));p.Polygon(Wood,V(76,12),V(83,12),V(82,44),V(73,44));
                p.Rounded(16,37,68,43,3,WoodLight);p.Rounded(12,76,76,10,3,Wood);p.Rounded(24,48,52,23,3,Paper);p.Oval(50,58,3,3,Wood);
                p.Line(28,42,72,42,1.2f,Wood);p.Line(25,80,78,80,1,WoodLight);p.Line(21,39,22,72,1,Wood);break;
            case "Bedroom_MoonRug":
                p.Oval(50,48,44,28,Blue);p.Oval(50,48,38,23,Lavender);p.Oval(50,48,33,19,Blue);
                Crescent(p,51,49,13,Cream);Star(p,29,50,4,Yellow);Star(p,71,50,4,Yellow);Star(p,50,65,3,Paper);
                for(int i=0;i<9;i++){p.Line(13,32+i*4,7,31+i*4,.8f,Paper);p.Line(87,32+i*4,93,31+i*4,.8f,Paper);}break;
            case "Cinema_Blanket": Blanket(p,false);break;
            case "Cinema_BlanketDrape": Blanket(p,true);break;
            case "Cinema_PopcornMachine":
                p.Rounded(22,10,56,23,4,Red);p.Rounded(26,31,48,45,2,Paper);p.Rounded(32,37,36,34,2,new Color(.87f,.87f,.76f,.68f));
                p.Polygon(Red,V(17,75),V(83,75),V(75,91),V(25,91));p.Line(25,71,25,33,4,Red);p.Line(75,71,75,33,4,Red);
                p.Oval(50,62,14,8,Wood);p.Line(39,63,39,72,2,Ink);p.Line(61,63,61,72,2,Ink);
                for(int i=0;i<14;i++)Pop(p,36+(i%5)*7,39+(i/5)*6,3.4f);p.Oval(50,21,4,4,Yellow);break;
            case "Cinema_PopcornBowl": PopcornBowl(p);break;
            case "Cinema_PopcornPiece": Pop(p,50,50,27);break;
            case "Cinema_Cushions":
                Cushion(p,30,43,27,28,Green);Cushion(p,64,37,26,25,Rose);Star(p,65,38,10,Paper);p.Line(20,26,36,62,.9f,Sage);break;
            case "Cinema_PosterForest": Poster(p,false);break;
            case "Cinema_PosterMoon":Poster(p,true);break;
            case "Cinema_FairyLights":
                p.Curve(V(7,78),V(27,36),V(74,36),V(93,78),1.7f,Ink);
                for(int i=0;i<7;i++){float x=12+i*12.7f;float y=48+Mathf.Pow((x-50)/38,2)*22;p.Line(x,y,x,y-8,1.6f,Ink);p.Oval(x,y-11,4.2f,6.1f,i%2==0?Yellow:Cream);}
                break;
            case "Cinema_Speakers": Speaker(p,15,17,28,65);Speaker(p,57,17,28,65);break;
            case "Cinema_Projector":
                p.Rounded(20,21,61,37,6,Green);p.Rounded(77,29,14,20,3,Wood);p.Oval(90,39,6,10,Blue);
                p.Oval(37,73,18,18,WoodLight);p.Oval(68,72,16,16,WoodLight);Reel(p,37,73,14);Reel(p,68,72,12);
                p.Line(31,21,26,10,4,Wood);p.Line(70,21,75,10,4,Wood);p.Rounded(30,32,35,13,3,Sage);break;
            case "Cinema_TicketBox":
                p.Rounded(19,15,62,45,4,Wood);p.Rounded(16,57,68,12,3,WoodLight);p.Rounded(30,62,40,3,1,Ink);
                p.Polygon(Paper,V(39,65),V(37,89),V(65,92),V(67,65));for(int i=0;i<5;i++)p.Line(43+i*4,71,43+i*4,84,.7f,Wood);
                p.Rounded(30,28,40,17,3,Paper);Star(p,50,37,6,Yellow);break;
            case "Cinema_CarrotClock":
                p.Oval(50,54,33,33,Wood);p.Oval(50,54,27,27,Cream);p.Line(50,54,50,73,2.4f,Ink);p.Line(50,54,64,47,2.3f,Ink);p.Oval(50,54,3,3,Yellow);
                for(int i=0;i<12;i++){float a=i*Mathf.PI/6;p.Oval(50+23*Mathf.Cos(a),54+23*Mathf.Sin(a),1.5f,1.5f,Wood,false);}
                p.Line(50,21,50,9,2,Wood);p.Polygon(Rose,V(43,14),V(57,14),V(50,2));p.Leaf(47,17,2,5,-30,Green);p.Leaf(53,17,2,5,30,Green);break;
            case "Cinema_ThrowRug":
                p.Polygon(Red,V(8,25),V(84,19),V(94,73),V(18,80));p.Polygon(Paper,V(16,31),V(78,26),V(86,67),V(24,73));
                p.Polygon(Green,V(24,37),V(72,33),V(78,61),V(30,67));Star(p,51,50,12,Yellow);
                for(int i=0;i<8;i++){p.Line(14+i*10,24-i*.6f,13+i*10,17-i*.6f,1,Paper);p.Line(22+i*9,80-i*.6f,24+i*9,87-i*.6f,1,Paper);}break;
            case "Salon_Cup": Cup(p,Cream,Hex("8B6A4B"));break;
            case "Activity_Plate": Plate(p);p.Oval(48,46,24,13,Yellow);p.Leaf(64,50,4,8,30,Green);break;
            case "Activity_Spoon": p.Curve(V(50,12),V(48,27),V(51,51),V(52,72),6,Wood);p.Oval(52,80,11,15,WoodLight);p.Oval(52,82,7,9,Wood,false);break;
            case "Activity_FoodBite":p.Oval(49,50,15,13,Yellow);p.Oval(61,54,8,8,Rose);p.Leaf(43,62,6,9,-20,Green);break;
            case "Activity_ClosedBook":
                p.Rounded(20,16,59,71,4,Green);p.Rounded(25,20,48,63,2,Cream);p.Rounded(20,22,52,65,3,Green);p.Line(27,26,27,82,2,Wood);p.Rounded(33,41,31,29,2,Paper);p.Leaf(48,55,7,12,-30,Green);break;
            default:
                if(key.StartsWith("Outfit_",StringComparison.Ordinal)) DrawOutfitIcon(p,key.Substring(7));
                break;
        }
    }

    static Vector2 V(float x,float y) { return new Vector2(x,y); }
    static void DiningTable(Paint p,float dx,float dy,float s)
    {
        p.Push(dx,dy,s);
        p.Polygon(Wood,V(21,7),V(29,7),V(34,54),V(22,57));p.Polygon(Wood,V(71,7),V(79,7),V(78,57),V(66,54));
        p.Line(25,10,28,49,1.4f,WoodLight);p.Line(75,10,73,49,1.4f,WoodLight);
        p.Rounded(13,48,74,12,4,Wood);p.Oval(50,62,43,15,WoodLight);
        p.Curve(V(15,63),V(33,69),V(68,68),V(84,62),.9f,Wood);
        p.Curve(V(21,58),V(38,63),V(59,62),V(79,58),.8f,Wood);
        p.Polygon(Cream,V(38,74),V(57,76),V(69,54),V(48,51));
        for(int i=0;i<5;i++)p.Line(47+i*4,52,47+i*4,47,.7f,Paper);
        p.Pop();
    }
    static void DiningChair(Paint p,float dx,float dy,float s)
    {
        p.Push(dx,dy,s);
        p.Polygon(Wood,V(25,8),V(32,8),V(38,48),V(28,48));p.Polygon(Wood,V(69,8),V(76,8),V(71,49),V(62,49));
        p.Rounded(23,47,9,45,3,Wood);p.Rounded(68,47,9,45,3,Wood);p.Rounded(26,74,48,20,5,WoodLight);
        p.Line(37,77,37,89,1,Wood);p.Line(63,77,63,89,1,Wood);
        p.Rounded(22,39,56,12,3,Wood);p.Oval(50,52,30,10,Green);p.Curve(V(27,53),V(39,61),V(63,60),V(73,52),1,Sage);
        p.Pop();
    }
    static void Bread(Paint p,float x,float y,float w,float h)
    {
        p.Rounded(x,y,w,h,Mathf.Min(w,h)*.3f,Yellow);p.Rounded(x+3,y+3,w-6,h-6,Mathf.Min(w,h)*.23f,Paper);
        p.Line(x+w*.35f,y+h*.34f,x+w*.53f,y+h*.62f,1.1f,WoodLight);p.Line(x+w*.58f,y+h*.31f,x+w*.76f,y+h*.59f,1.1f,WoodLight);
    }
    static void Mushroom(Paint p,float x,float y,float w,float h,Color cap)
    {
        p.Rounded(x-w*.15f,y,w*.30f,h*.65f,w*.12f,Cream);p.Oval(x,y+h*.65f,w*.58f,h*.32f,cap);
        p.Line(x-w*.42f,y+h*.50f,x+w*.42f,y+h*.50f,.8f,Wood);
        p.Oval(x-w*.22f,y+h*.74f,w*.07f,h*.05f,Paper,false);p.Oval(x+w*.18f,y+h*.78f,w*.06f,h*.05f,Paper,false);
    }
    static void Wheat(Paint p,float x,float y,float scale)
    {
        p.Line(x,y,x,y+25*scale,1.2f*scale,Wood);
        for(int i=0;i<4;i++){p.Leaf(x-3*scale,y+(7+i*5)*scale,2.8f*scale,5*scale,-35,Yellow);p.Leaf(x+3*scale,y+(7+i*5)*scale,2.8f*scale,5*scale,35,Yellow);}
    }
    static void Plate(Paint p) { p.Oval(50,37,41,19,Blue);p.Oval(50,40,36,16,Cream);p.Oval(50,43,29,11,Paper); }
    static void Bowl(Paint p,Color filling)
    {
        p.Oval(50,21,22,6,Wood);p.Polygon(Green,V(16,55),V(84,55),V(76,27),V(65,17),V(35,17),V(24,27));
        p.Curve(V(26,33),V(35,25),V(67,25),V(75,34),1.4f,Sage);p.Oval(50,55,35,12,Cream);p.Oval(50,57,29,8,filling);
    }
    static void Cup(Paint p,Color cup,Color drink)
    {
        p.Oval(51,14,35,8,Paper);p.Oval(80,43,12,15,cup);p.EraseOval(80,44,6,9);
        p.Polygon(cup,V(19,64),V(74,64),V(70,26),V(62,19),V(31,19),V(23,26));p.Oval(46,64,28,10,Cream);p.Oval(46,65,23,6,drink);
        p.Curve(V(29,30),V(37,25),V(53,25),V(63,31),1.2f,Paper);
    }
    static void Steam(Paint p,float x,float y)
    {
        Color c=new Color(.74f,.72f,.65f,.55f);p.Curve(V(x,y-7),V(x-9,y+2),V(x+7,y+5),V(x,y+15),1.4f,c);
    }
    static void Pop(Paint p,float x,float y,float r)
    {
        p.Oval(x-r*.48f,y,r*.67f,r*.60f,Cream);p.Oval(x+r*.38f,y+r*.15f,r*.66f,r*.63f,Paper);p.Oval(x,y+r*.55f,r*.59f,r*.60f,Cream);
        p.Oval(x,y+r*.07f,r*.22f,r*.20f,Yellow,false);
    }
    static void PopcornBowl(Paint p)
    {
        p.Polygon(Red,V(17,49),V(83,49),V(74,13),V(26,13));
        for(int i=0;i<4;i++)p.Polygon(Cream,V(25+i*14,47),V(32+i*14,47),V(34+i*11,16),V(28+i*11,16));
        for(int row=0;row<3;row++)for(int col=0;col<5;col++)Pop(p,25+col*12+(row%2)*3,49+row*11,7);
        p.Curve(V(18,48),V(37,40),V(65,40),V(82,48),2,Ink);
    }
    static void Blanket(Paint p,bool drape)
    {
        Vector2[] outline=drape?new[]{V(8,69),V(23,90),V(78,90),V(93,68),V(84,13),V(70,9),V(56,14),V(40,8),V(24,14),V(12,10)}
            :new[]{V(17,15),V(82,15),V(87,77),V(75,89),V(23,89),V(13,78)};
        p.Polygon(Lavender,outline);
        Color[] patch={Rose,Sage,Yellow,Blue,Lavender,Paper};
        for(int y=0;y<3;y++)for(int x=0;x<3;x++){
            p.Rounded(22+x*19,22+y*20,18,19,1.4f,patch[(x+y*2)%patch.Length]);
            for(int k=0;k<4;k++)p.Line(24+x*19+k*4,23+y*20,25+x*19+k*4,23+y*20,.6f,Ink);
            if((x+y)%2==0)Star(p,31+x*19,32+y*20,4.4f,Cream);
        }
        p.Curve(V(20,79),V(37,73),V(68,75),V(81,82),1.1f,Paper);
        for(int i=0;i<10;i++)p.Line(20+i*6,15,19+i*6,9,.9f,Paper);
    }
    static void Cushion(Paint p,float x,float y,float rx,float ry,Color fill)
    {
        p.Rounded(x-rx,y-ry,rx*2,ry*2,9,fill);p.Curve(V(x-rx+6,y-ry+4),V(x-4,y-ry+10),V(x+4,y-ry+10),V(x+rx-6,y-ry+4),.9f,Paper);
        p.Oval(x,y,2,2,Wood,false);
    }
    static void Poster(Paint p,bool moon)
    {
        p.Rounded(18,7,64,86,3,Wood);p.Rounded(23,12,54,76,1,Paper);p.Rounded(27,25,46,59,1,moon?Blue:Sage);
        if(moon){Crescent(p,53,64,13,Cream);Star(p,37,72,3.4f,Yellow);Star(p,64,43,4,Yellow);Star(p,36,46,3,Yellow);}
        else {p.Oval(59,70,8,8,Yellow);p.Polygon(Green,V(28,26),V(28,38),V(44,57),V(58,36),V(72,48),V(72,26));p.Line(40,30,40,60,2,Wood);p.Polygon(Green,V(31,44),V(40,69),V(49,44));p.Line(61,28,61,48,1.4f,Wood);}
        p.Line(34,18,66,18,1.6f,Wood);p.Line(40,15,60,15,.7f,Wood);
    }
    static void Speaker(Paint p,float x,float y,float w,float h)
    {
        p.Rounded(x,y,w,h,4,Wood);p.Rounded(x+3,y+4,w-6,h-8,2,Hex("76695A"));p.Oval(x+w/2,y+h*.69f,w*.25f,w*.25f,Ink);p.Oval(x+w/2,y+h*.29f,w*.34f,w*.34f,Ink);
        p.Oval(x+w/2,y+h*.69f,w*.13f,w*.13f,WoodLight);p.Oval(x+w/2,y+h*.29f,w*.20f,w*.20f,WoodLight);p.Oval(x+w/2,y+h*.29f,w*.08f,w*.08f,Ink);
    }
    static void Reel(Paint p,float x,float y,float r)
    {
        p.Oval(x,y,2,2,Ink);for(int i=0;i<5;i++){float a=i*Mathf.PI*2/5;p.Oval(x+Mathf.Cos(a)*r*.62f,y+Mathf.Sin(a)*r*.62f,r*.23f,r*.23f,Paper);}
    }
    static void Star(Paint p,float x,float y,float r,Color color)
    {
        Vector2[] points=new Vector2[10];for(int i=0;i<10;i++){float a=Mathf.PI*.5f+i*Mathf.PI/5;float k=i%2==0?r:r*.44f;points[i]=V(x+Mathf.Cos(a)*k,y+Mathf.Sin(a)*k);}p.Polygon(color,points);
    }
    static void Crescent(Paint p,float x,float y,float r,Color fill)
    {
        Vector2[] points=new Vector2[28];
        for(int i=0;i<15;i++){float a=(72+i*216f/14)*Mathf.Deg2Rad;points[i]=V(x+r*Mathf.Cos(a),y+r*Mathf.Sin(a));}
        for(int i=0;i<13;i++){float a=(-108-i*144f/12)*Mathf.Deg2Rad;points[15+i]=V(x+r*.58f+r*.83f*Mathf.Cos(a),y+r*.83f*Mathf.Sin(a));}
        p.Polygon(fill,points);
    }
    static void DrawOutfitIcon(Paint p,string name)
    {
        string id=name.ToLowerInvariant();
        if(id=="default") {
            p.Oval(50,56,34,23,Green);p.EraseOval(50,61,26,16);p.Rounded(39,29,22,17,6,Yellow);p.Line(45,34,45,41,1.5f,Ink);p.Line(45,41,52,41,1.5f,Ink);p.Line(52,41,52,37,1.5f,Ink);p.Line(45,37,52,37,1.5f,Ink);return;
        }
        bool head=id=="beaniescarf"||id=="flowerhat"||id=="cinemahat";
        if(head){DrawGarment(p,id,"head");if(id=="beaniescarf"){p.Push(19,-16,.65f);DrawGarment(p,id,"neck");p.Pop();}return;}
        DrawGarment(p,id,"body");
        if(id=="glassesvest"){p.Push(20,35,.60f);DrawGarment(p,id,"head");p.Pop();}
    }
    static void DrawGarment(Paint p,string name,string part)
    {
        if(part=="head") {
            switch(name) {
                case "beaniescarf":
                    p.Oval(50,53,34,25,Red);p.Rounded(16,27,68,15,5,Rose);p.Oval(50,82,10,10,Paper);
                    for(int i=0;i<8;i++)p.Line(23+i*8,30,23+i*8,40,1,Paper);p.Curve(V(31,44),V(27,61),V(36,72),V(43,76),1.2f,Rose);break;
                case "flowerhat":
                    p.Oval(50,33,45,13,Paper);p.Rounded(25,34,50,35,12,Yellow);p.Oval(50,68,24,7,Paper);p.Rounded(24,34,52,9,2,Green);
                    for(int i=0;i<5;i++)p.Line(29,46+i*4,70,46+i*4,.6f,WoodLight);
                    Flower(p,70,42,8);Flower(p,79,34,6);p.Leaf(63,40,4,9,-35,Green);break;
                case "glassesvest":
                    p.Oval(29,50,20,18,Ink);p.EraseOval(29,50,16,14);p.Oval(71,50,20,18,Ink);p.EraseOval(71,50,16,14);
                    p.Curve(V(46,53),V(49,59),V(52,59),V(55,53),3.2f,Ink);p.Line(9,56,2,60,2.5f,Ink);p.Line(91,56,98,60,2.5f,Ink);
                    p.Line(21,57,31,61,1.2f,new Color(.94f,.89f,.75f,.6f));break;
                case "cinemahat":
                    p.Oval(50,30,43,10,Red);p.Rounded(25,33,50,42,8,Blue);p.Rounded(24,33,52,12,3,Paper);Star(p,51,57,12,Yellow);break;
            }
            return;
        }
        if(part=="neck" && name=="beaniescarf") {
            p.Rounded(13,54,74,20,7,Red);p.Polygon(Rose,V(54,55),V(74,54),V(76,12),V(54,15));
            for(int i=0;i<5;i++)p.Line(56+i*4,14,56+i*4,7,1.2f,Paper);
            p.Line(19,62,80,62,1,Paper);p.Line(59,49,70,49,1,Paper);p.Line(59,37,71,37,1,Paper);return;
        }
        if(part!="body")return;
        switch(name) {
            case "apron":
                p.Polygon(Green,V(23,12),V(77,12),V(70,53),V(65,73),V(35,73),V(30,53));p.Line(35,73,42,88,3,Green);p.Line(65,73,58,88,3,Green);
                p.Rounded(36,29,28,21,4,Paper);p.Leaf(50,39,5,9,25,Green);p.Line(27,20,73,20,1,Paper);break;
            case "raincoat":
                Coat(p,Yellow);p.Polygon(Paper,V(35,84),V(48,67),V(40,61),V(29,77));p.Polygon(Paper,V(65,84),V(52,67),V(60,61),V(71,77));
                p.Line(50,65,50,17,1.6f,Wood);for(int i=0;i<4;i++)p.Oval(55,25+i*10,1.5f,1.5f,Wood);
                p.Rounded(25,28,16,15,3,Yellow);p.Rounded(59,28,16,15,3,Yellow);break;
            case "knitsweater":
                Shirt(p,Rose);p.Rounded(27,14,46,9,2,Red);p.Rounded(39,74,22,9,3,Paper);
                for(int y=29;y<70;y+=10)for(int x=29;x<73;x+=9){p.Line(x,y+3,x+3,y,.7f,Paper);p.Line(x+3,y,x+6,y+3,.7f,Paper);}
                p.Line(32,18,32,22,.8f,Paper);p.Line(40,18,40,22,.8f,Paper);p.Line(49,18,49,22,.8f,Paper);p.Line(58,18,58,22,.8f,Paper);break;
            case "pajamas":
                Shirt(p,Lavender);p.Line(50,73,50,18,1.2f,Paper);p.Polygon(Paper,V(35,78),V(49,64),V(41,58),V(30,71));p.Polygon(Paper,V(65,78),V(51,64),V(59,58),V(70,71));
                p.Rounded(59,37,12,12,2,Blue);for(int i=0;i<4;i++)Star(p,31+(i%2)*29,29+(i/2)*24,3.4f,Paper);break;
            case "glassesvest":
                p.Polygon(Wood,V(19,17),V(43,14),V(50,22),V(57,14),V(81,17),V(72,66),V(65,82),V(55,62),V(50,53),V(45,62),V(35,82),V(28,66));
                p.Line(50,53,50,24,1.4f,Paper);p.Rounded(26,31,16,13,2,WoodLight);p.Rounded(58,31,16,13,2,WoodLight);for(int i=0;i<3;i++)p.Oval(54,28+i*9,1.4f,1.4f,Yellow);break;
            case "starcape":
                p.Polygon(Blue,V(10,13),V(24,7),V(39,14),V(51,8),V(65,15),V(81,8),V(92,15),V(64,83),V(55,89),V(46,82),V(36,83));
                p.Polygon(Lavender,V(50,83),V(62,77),V(79,23),V(66,29));
                Star(p,30,29,6,Yellow);Star(p,62,42,7,Paper);Star(p,45,59,5,Yellow);Star(p,75,23,4,Paper);break;
        }
    }
    static void Coat(Paint p,Color c) { p.Polygon(c,V(19,14),V(81,14),V(75,61),V(88,53),V(95,68),V(75,84),V(61,87),V(50,75),V(39,87),V(25,84),V(5,68),V(12,53),V(25,61)); }
    static void Shirt(Paint p,Color c) { p.Polygon(c,V(25,16),V(75,16),V(74,62),V(86,55),V(94,72),V(71,85),V(60,84),V(58,76),V(42,76),V(40,84),V(29,85),V(6,72),V(14,55),V(26,62)); }
    static void Flower(Paint p,float x,float y,float r) { for(int i=0;i<5;i++){float a=i*Mathf.PI*2/5;p.Oval(x+Mathf.Cos(a)*r*.63f,y+Mathf.Sin(a)*r*.63f,r*.44f,r*.44f,Rose);}p.Oval(x,y,r*.32f,r*.32f,Yellow); }

    // Analytic shapes with a small, deterministic edge wobble and paper pigment.
    // No random state from UnityEngine.Random is consumed by asset creation.
    sealed class Paint
    {
        readonly int size,seed; readonly Color[] pixels;
        float tx,ty,scale=1; readonly Stack<Vector3> transforms=new Stack<Vector3>();
        public Paint(int resolution,int seedValue) { size=resolution;seed=seedValue;pixels=new Color[size*size]; }
        public void Push(float x,float y,float s) { transforms.Push(new Vector3(tx,ty,scale));tx+=x*scale;ty+=y*scale;scale*=s; }
        public void Pop() { Vector3 t=transforms.Pop();tx=t.x;ty=t.y;scale=t.z; }
        Vector2 P(Vector2 v){return new Vector2(tx+v.x*scale,ty+v.y*scale);}
        float Grain(int x,int y) { unchecked { uint h=(uint)(x*374761393+y*668265263+seed);h=(h^(h>>13))*1274126177;return (h&1023)/1023f-.5f; } }
        void Pixel(int x,int y,Color color,float coverage,bool pigment)
        {
            if(x<0||y<0||x>=size||y>=size||coverage<=0)return;
            float a=Mathf.Clamp01(color.a*coverage);if(a<=0)return;
            float noise=pigment?Grain(x,y)*.035f+Mathf.Sin(x*.17f+y*.11f+seed)*.008f:0;
            Color top=new Color(Mathf.Clamp01(color.r+noise),Mathf.Clamp01(color.g+noise),Mathf.Clamp01(color.b+noise),a);
            int index=y*size+x;Color underneath=pixels[index];float resultA=a+underneath.a*(1-a);
            pixels[index]=new Color((top.r*a+underneath.r*underneath.a*(1-a))/resultA,(top.g*a+underneath.g*underneath.a*(1-a))/resultA,(top.b*a+underneath.b*underneath.a*(1-a))/resultA,resultA);
        }
        void Shape(float xmin,float ymin,float xmax,float ymax,Func<float,float,float> sdf,Color fill,bool outline)
        {
            float px=100f/size, edge=.72f*px, outlineWidth=.55f;
            int x0=Mathf.Max(0,Mathf.FloorToInt((xmin-2)/px)),x1=Mathf.Min(size-1,Mathf.CeilToInt((xmax+2)/px));
            int y0=Mathf.Max(0,Mathf.FloorToInt((ymin-2)/px)),y1=Mathf.Min(size-1,Mathf.CeilToInt((ymax+2)/px));
            for(int y=y0;y<=y1;y++)for(int x=x0;x<=x1;x++){
                float u=(x+.5f)*px,v=(y+.5f)*px;
                float wobble=.12f*Mathf.Sin(u*1.9f+v*.3f)+.09f*Mathf.Sin(v*2.3f+seed);
                float d=sdf(u,v)+wobble;
                float cover=Mathf.Clamp01(.5f-d/(edge*2));
                if(cover<=0)continue;
                Color c=outline&&d>-outlineWidth?Ink:fill;
                if(outline && fill.a<1 && d>-outlineWidth)c.a=fill.a;
                Pixel(x,y,c,cover,true);
            }
        }
        public void Rounded(float x,float y,float w,float h,float r,Color fill,bool outline=true)
        {
            Vector2 origin=P(V(x,y));w*=scale;h*=scale;r=Mathf.Min(r*scale,Mathf.Min(w,h)*.5f);float cx=origin.x+w*.5f,cy=origin.y+h*.5f;
            float ww=w,hh=h,rr=r;
            Shape(origin.x,origin.y,origin.x+w,origin.y+h,(a,b)=>{float qx=Mathf.Abs(a-cx)-ww*.5f+rr,qy=Mathf.Abs(b-cy)-hh*.5f+rr;return Mathf.Sqrt(Mathf.Max(qx,0)*Mathf.Max(qx,0)+Mathf.Max(qy,0)*Mathf.Max(qy,0))+Mathf.Min(Mathf.Max(qx,qy),0)-rr;},fill,outline);
        }
        public void Oval(float x,float y,float rx,float ry,Color fill,bool outline=true)
        {
            Vector2 center=P(V(x,y));rx*=scale;ry*=scale;float ax=Mathf.Max(.05f,rx),ay=Mathf.Max(.05f,ry);
            Shape(center.x-rx,center.y-ry,center.x+rx,center.y+ry,(a,b)=>{float dx=(a-center.x)/ax,dy=(b-center.y)/ay;return (Mathf.Sqrt(dx*dx+dy*dy)-1)*Mathf.Min(ax,ay);},fill,outline);
        }
        public void EraseOval(float x,float y,float rx,float ry)
        {
            Vector2 c=P(V(x,y));rx*=scale;ry*=scale;float px=100f/size;
            for(int yy=Mathf.Max(0,(int)((c.y-ry)/px));yy<Mathf.Min(size,(c.y+ry)/px+1);yy++)for(int xx=Mathf.Max(0,(int)((c.x-rx)/px));xx<Mathf.Min(size,(c.x+rx)/px+1);xx++){
                float dx=((xx+.5f)*px-c.x)/Mathf.Max(rx,.01f),dy=((yy+.5f)*px-c.y)/Mathf.Max(ry,.01f);
                float d=(Mathf.Sqrt(dx*dx+dy*dy)-1)*Mathf.Min(rx,ry);float amount=Mathf.Clamp01(.5f-d/px);int i=yy*size+xx;Color value=pixels[i];value.a*=1-amount;pixels[i]=value;
            }
        }
        public void Polygon(Color fill,params Vector2[] source)
        {
            if(source==null||source.Length<3)return;var points=new Vector2[source.Length];float xmin=1000,ymin=1000,xmax=-1000,ymax=-1000;
            for(int i=0;i<source.Length;i++){points[i]=P(source[i]);xmin=Mathf.Min(xmin,points[i].x);xmax=Mathf.Max(xmax,points[i].x);ymin=Mathf.Min(ymin,points[i].y);ymax=Mathf.Max(ymax,points[i].y);}
            Shape(xmin,ymin,xmax,ymax,(x,y)=>{bool inside=false;float distance=1000;var q=V(x,y);for(int i=0,j=points.Length-1;i<points.Length;j=i++){
                Vector2 a=points[j],b=points[i];if((a.y>y)!=(b.y>y)&&x<(b.x-a.x)*(y-a.y)/(b.y-a.y)+a.x)inside=!inside;
                Vector2 ab=b-a;float t=Mathf.Clamp01(Vector2.Dot(q-a,ab)/Mathf.Max(.0001f,ab.sqrMagnitude));distance=Mathf.Min(distance,Vector2.Distance(q,a+ab*t));}return inside?-distance:distance;},fill,true);
        }
        public void Line(float x0,float y0,float x1,float y1,float width,Color color)
        {
            Vector2 a=P(V(x0,y0)),b=P(V(x1,y1)),ab=b-a;float r=width*scale*.5f;
            Shape(Mathf.Min(a.x,b.x)-r,Mathf.Min(a.y,b.y)-r,Mathf.Max(a.x,b.x)+r,Mathf.Max(a.y,b.y)+r,(x,y)=>{Vector2 q=V(x,y)-a;float t=Mathf.Clamp01(Vector2.Dot(q,ab)/Mathf.Max(.0001f,ab.sqrMagnitude));return (q-ab*t).magnitude-r;},color,false);
        }
        public void Curve(Vector2 a,Vector2 b,Vector2 c,Vector2 d,float width,Color color)
        {
            Vector2 previous=a;for(int i=1;i<=20;i++){float t=i/20f,u=1-t;Vector2 current=u*u*u*a+3*u*u*t*b+3*u*t*t*c+t*t*t*d;Line(previous.x,previous.y,current.x,current.y,width,color);previous=current;}
        }
        public void Leaf(float x,float y,float rx,float ry,float angle,Color color)
        {
            float a=angle*Mathf.Deg2Rad;var points=new Vector2[14];for(int i=0;i<14;i++){float t=i*Mathf.PI*2/14;float xx=Mathf.Cos(t)*rx,yy=Mathf.Sin(t)*ry;points[i]=V(x+xx*Mathf.Cos(a)-yy*Mathf.Sin(a),y+xx*Mathf.Sin(a)+yy*Mathf.Cos(a));}Polygon(color,points);
            Line(x+Mathf.Sin(a)*ry*.65f,y-Mathf.Cos(a)*ry*.65f,x-Mathf.Sin(a)*ry*.65f,y+Mathf.Cos(a)*ry*.65f,.7f,Paper);
        }
        public Texture2D Texture(string name)
        {
            var result=new Texture2D(size,size,TextureFormat.RGBA32,false){name=name,filterMode=FilterMode.Bilinear,wrapMode=TextureWrapMode.Clamp,hideFlags=HideFlags.DontSave};
            result.SetPixels(pixels);result.Apply(false,false);return result;
        }
    }
}
