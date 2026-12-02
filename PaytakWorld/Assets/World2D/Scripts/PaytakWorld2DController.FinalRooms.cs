using UnityEngine;

// Room-only finishing pass. This partial does not create another controller,
// alter inventory/save records, or change either protected UI panel.
public partial class PaytakWorld2DController
{
    const string FinalRoomsResourcePath = "PaytakFinalMotion/Rooms/";
    Sprite cinemaChairFinalMotion, cinemaScreenFinalMotion, cinemaRugFinalMotion;
    bool finalRoomsArtAttempted;

    // Call after the older fallback resolver and before Start creates rooms[].
    void LoadFinalRoomsMotion()
    {
        if (!cozy90Enabled || finalRoomsArtAttempted) return;
        finalRoomsArtAttempted = true;

        var bedroom = Resources.Load<Texture2D>(FinalRoomsResourcePath + "BedroomWindowClear");
        if (bedroom)
        {
            bedroomTexture = bedroom;
            // Glass only, bottom-left normalized coordinates. The short upper
            // rectangles remain inside the arched glass and off the curtains.
            bedroomWindows90 = new[] {
                new Rect(.425f, .655f, .066f, .067f),
                new Rect(.512f, .655f, .065f, .067f),
                new Rect(.417f, .551f, .074f, .080f),
                new Rect(.512f, .551f, .073f, .080f),
                new Rect(.417f, .446f, .074f, .086f),
                new Rect(.512f, .446f, .073f, .086f)
            };
        }

        var cinema = Resources.Load<Texture2D>(FinalRoomsResourcePath + "CinemaAtticClean");
        if (cinema)
        {
            cinemaTexture = cinema;
            cinemaWindows90 = new[] {
                new Rect(.180f, .782f, .071f, .071f),
                new Rect(.269f, .782f, .080f, .071f),
                new Rect(.367f, .782f, .063f, .071f),
                new Rect(.176f, .646f, .075f, .105f),
                new Rect(.269f, .646f, .080f, .105f),
                new Rect(.367f, .646f, .063f, .105f)
            };
        }

        cinemaChairFinalMotion = CreateFinalRoomSpriteMotion("CinemaChairFootrest", 1339, 950);
        cinemaScreenFinalMotion = CreateFinalRoomSpriteMotion("CinemaScreenRight", 1147, 1195);
        cinemaRugFinalMotion = CreateFinalRoomSpriteMotion("CinemaMoonRug", 1736, 730);
    }

    static Sprite CreateFinalRoomSpriteMotion(string name, float sourceWidth, float sourceHeight)
    {
        var texture = Resources.Load<Texture2D>(FinalRoomsResourcePath + name);
        if (!texture || texture.width < 4 || texture.height < 4) return null;
        // Assets have a known 8px transparent gutter. Use normalized measures
        // so this also works with a platform texture-size override. No CPU pixel
        // reads or Read/Write Enabled setting are needed for these sprites.
        float padX = texture.width * (8f / sourceWidth);
        float padY = texture.height * (8f / sourceHeight);
        var rect = new Rect(padX, padY, texture.width - padX * 2f, texture.height - padY * 2f);
        if (rect.width <= 0 || rect.height <= 0) return null;
        var sprite = Sprite.Create(texture, rect, new Vector2(.5f, 0f), 100f, 0, SpriteMeshType.FullRect);
        sprite.name = name + " (room only)";
        return sprite;
    }

    static bool VisibleFinalRoomMotion(SpriteRenderer renderer)
    {
        return renderer && renderer.sprite && renderer.gameObject.activeInHierarchy;
    }

    // Called after the normal ownership/equipment/layout pass. It only moves
    // existing equipped objects; it never activates or purchases an object.
    void RefreshFinalRoomsMotion()
    {
        if (!cozy90Enabled || !ready90 || !bg || !bg.sprite) return;
        if (roomId == 3) RefreshBedroomFinalMotion();
        if (roomId != 4) return;

        if (routine == Routine.Watching)
        {
            RestoreCinemaLayoutFinalMotion();
            return;
        }
        RefreshCinemaRoomFinalMotion();
    }

    void RefreshBedroomFinalMotion()
    {
        float width = bg.bounds.size.x;
        var bed = At90(furniture, 4);
        var wardrobe = ObjectPolish("bedroom.wardrobe");
        var nightstand = ObjectPolish("bedroom.nightstand");
        var lamp = ObjectPolish("bedroom.lamp");
        var rug = ObjectPolish("bedroom.moonrug");

        // The window and curtains occupy x=.34..66. Neither tall object enters
        // that interval; the nightstand is low and immediately beside the bed.
        if (VisibleFinalRoomMotion(bed))
            GroundPlacePolish(bed, RoomAnchor90(.843f, .5f).x, FloorY,
                4.5f, width * .27f, -2);
        if (VisibleFinalRoomMotion(wardrobe))
            GroundPlacePolish(wardrobe, RoomAnchor90(.160f, .5f).x, FloorY,
                5.2f, width * .225f, -1);
        if (VisibleFinalRoomMotion(nightstand))
            GroundPlacePolish(nightstand, RoomAnchor90(.674f, .5f).x, FloorY,
                1.3f, width * .075f, 0);
        if (VisibleFinalRoomMotion(lamp))
        {
            float surface = VisibleFinalRoomMotion(nightstand) ? nightstand.bounds.max.y : FloorY;
            GroundPlacePolish(lamp, RoomAnchor90(.674f, .5f).x, surface,
                1.02f, width * .060f, 2);
        }
        if (VisibleFinalRoomMotion(rug))
        {
            // Retain the existing blue moon PNG and existing large scale.
            GroundPlacePolish(rug, RoomAnchor90(.49f, .5f).x, FloorY - .83f,
                2.10f, width * .46f, -4);
        }
        // The wardrobe's existing collider follows the transformed renderer;
        // its click handler already synchronizes Physics2D transforms.
    }

    void RefreshCinemaRoomFinalMotion()
    {
        float width = bg.bounds.size.x;
        var sofa = ObjectPolish("cinema.sofa");
        var screen = ObjectPolish("cinema.screen");
        var rug = ObjectPolish("cinema.throwrug");

        if (VisibleFinalRoomMotion(sofa) && cinemaChairFinalMotion)
        {
            sofa.sprite = cinemaChairFinalMotion;
            GroundPlacePolish(sofa, RoomAnchor90(.2225f, .5f).x, FloorY,
                5.0f, width * .395f, 0);
        }
        if (VisibleFinalRoomMotion(screen) && cinemaScreenFinalMotion)
        {
            screen.sprite = cinemaScreenFinalMotion;
            GroundPlacePolish(screen, RoomAnchor90(.835f, .5f).x, -1.8f,
                5.0f, width * .27f, -3);
        }
        if (VisibleFinalRoomMotion(rug) && cinemaRugFinalMotion)
        {
            rug.sprite = cinemaRugFinalMotion;
            // Flatten only this floor textile to the room's painted perspective.
            Bounds b = bg.bounds;
            Rect floorRect = new Rect(b.min.x + width * .29f,
                b.min.y + b.size.y * .06f, width * .61f, b.size.y * .26f);
            FitFinalRoomRectMotion(rug, floorRect, -4);
        }

        // The old prop positions were designed for a different room. Keep the
        // same owned renderers while arranging them outside the new chair and
        // the rainy window. Watching restores the complete original layout.
        var table = ObjectPolish("cinema.snacktable");
        if (VisibleFinalRoomMotion(table))
            GroundPlacePolish(table, RoomAnchor90(.555f, .5f).x, FloorY + .55f,
                1.35f, width * .14f, 3);
        var machine = ObjectPolish("cinema.popcornmachine");
        if (VisibleFinalRoomMotion(machine))
        {
            bool onTable = VisibleFinalRoomMotion(table);
            GroundPlacePolish(machine, RoomAnchor90(onTable ? .53f : .545f, .5f).x,
                onTable ? table.bounds.max.y : FloorY,
                onTable ? 1.15f : 1.85f, width * .075f, 4);
        }
        var bowl = ObjectPolish("cinema.popcornbowl");
        if (VisibleFinalRoomMotion(bowl))
            GroundPlacePolish(bowl, RoomAnchor90(.591f, .5f).x,
                VisibleFinalRoomMotion(table) ? table.bounds.max.y : FloorY,
                .48f, width * .055f, 5);

        PlaceCinemaPropFinalMotion("cinema.posterforest", .525f, .15f, 1.35f, .080f, -5);
        PlaceCinemaPropFinalMotion("cinema.postermoon", .624f, -.05f, 1.35f, .080f, -5);
        PlaceCinemaPropFinalMotion("cinema.carrotclock", .625f, 1.55f, .68f, .055f, -5);
        PlaceCinemaPropFinalMotion("cinema.speakers", .885f, FloorY + .25f, 1.12f, .135f, 1);
        PlaceCinemaPropFinalMotion("cinema.ticketbox", .66f, FloorY + .15f, .82f, .070f, 1);
        PlaceCinemaPropFinalMotion("cinema.cushions", .47f, FloorY + .15f, .65f, .095f, 2);
        if (VisibleFinalRoomMotion(sofa))
        {
            Bounds s = sofa.bounds;
            var folded = ObjectPolish("cinema.blanket");
            if (VisibleFinalRoomMotion(folded))
                GroundPlacePolish(folded, s.min.x + s.size.x * .30f,
                    s.min.y + s.size.y * .30f, .72f, width * .105f, 2);
        }
    }

    void PlaceCinemaPropFinalMotion(string id, float normalizedX, float bottom,
        float height, float widthFraction, int order)
    {
        var renderer = ObjectPolish(id);
        if (!VisibleFinalRoomMotion(renderer)) return;
        GroundPlacePolish(renderer, RoomAnchor90(normalizedX, .5f).x,
            bottom, height, bg.bounds.size.x * widthFraction, order);
    }

    static void FitFinalRoomRectMotion(SpriteRenderer renderer, Rect target, int order)
    {
        if (!renderer || !renderer.sprite || target.width <= 0 || target.height <= 0) return;
        Bounds b = renderer.sprite.bounds;
        float sx = target.width / Mathf.Max(.001f, b.size.x);
        float sy = target.height / Mathf.Max(.001f, b.size.y);
        renderer.transform.localScale = new Vector3(sx, sy, 1f);
        renderer.transform.SetPositionAndRotation(new Vector3(
            target.xMin - b.min.x * sx, target.yMin - b.min.y * sy, 0f), Quaternion.identity);
        renderer.sortingOrder = order;
    }

    // Call after entering Watching, before the first TryPolishPose/GUI pass.
    // roomSprites90 is never overwritten by the normal-room replacements.
    void RestoreCinemaLayoutFinalMotion()
    {
        if (!bg || !bg.sprite || roomObjects90 == null || roomSprites90 == null) return;
        int count = Mathf.Min(roomObjects90.Length, PaytakRoomInventory.Catalog.Length);
        for (int i = 0; i < count; i++)
        {
            var item = PaytakRoomInventory.Catalog[i];
            var renderer = roomObjects90[i];
            if (item == null || item.Room != 4 || !renderer) continue;
            var original = At90(roomSprites90, i);
            if (original) renderer.sprite = original;
            if (!VisibleFinalRoomMotion(renderer)) continue;

            Vector3 position = RoomAnchor90(.5f, .5f);
            float height = .62f, width = 3f;
            // Use the original layout method rather than approximating its
            // geometry. PIP keeps its original sofa aspect, seat and renderer.
            OverrideItemLayoutPolish(item, ref position, ref height, ref width, renderer);
            Vector3 size = renderer.sprite.bounds.size;
            float scale = Mathf.Min(height / Mathf.Max(.001f, size.y), width / Mathf.Max(.001f, size.x));
            renderer.transform.SetPositionAndRotation(position, Quaternion.identity);
            renderer.transform.localScale = new Vector3(scale, scale, 1f);
        }
    }

    float CinemaApproachXFinalMotion(SpriteRenderer sofa)
    {
        if (!sofa || !sofa.sprite) return playerX;
        Bounds b = sofa.bounds;
        float seatX = sofa.sprite == cinemaChairFinalMotion ? .36f : cinemaSeatPolish.x;
        return b.min.x + b.size.x * seatX;
    }

    // Call from the existing controller OnDestroy. Resource textures and the
    // original inventory sprites remain owned by their existing lifecycles.
    void CleanupFinalRoomsMotion()
    {
        if (cinemaChairFinalMotion) Destroy(cinemaChairFinalMotion);
        if (cinemaScreenFinalMotion) Destroy(cinemaScreenFinalMotion);
        if (cinemaRugFinalMotion) Destroy(cinemaRugFinalMotion);
        cinemaChairFinalMotion = cinemaScreenFinalMotion = cinemaRugFinalMotion = null;
    }
}
