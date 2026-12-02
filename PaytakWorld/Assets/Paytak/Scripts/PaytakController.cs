
using UnityEngine;

#if ENABLE_INPUT_SYSTEM
using UnityEngine.InputSystem;
#endif

#if UNITY_EDITOR
using UnityEditor;
using UnityEditor.SceneManagement;
#endif

public class PaytakController : MonoBehaviour
{
    [Header("Paytak Images")]
    public Sprite frontSprite;
    public Sprite sideSprite;
    public Sprite angleSprite;

    [Header("Movement")]
    public float moveSpeed = 2.2f;
    public float hopHeight = 0.24f;
    public float hopSpeed = 9f;
    public float characterHeight = 1.15f;

    [Header("Camera")]
    public float cameraDistance = 4.8f;
    public float cameraHeight = 1.9f;
    public float cameraSmoothness = 5f;

    private SpriteRenderer spriteRenderer;
    private Transform visual;
    private Transform shadow;
    private Camera mainCamera;

    private float movementPhase;
    private float jumpTimer = -1f;
    private Vector2 touchOrigin;
    private bool touchActive;
    private bool movementTouch;
    private Vector2 movement;

    private Sprite currentSprite;

    private void Start()
    {
        mainCamera = Camera.main;

        visual = new GameObject("PaytakVisual").transform;
        visual.SetParent(transform, false);

        spriteRenderer =
            visual.gameObject.AddComponent<SpriteRenderer>();

        spriteRenderer.sortingOrder = 1;

        SetSprite(angleSprite);
        CreateShadow();

        if (mainCamera != null)
        {
            mainCamera.transform.position =
                transform.position +
                new Vector3(0, cameraHeight, -cameraDistance);

            mainCamera.transform.LookAt(
                transform.position + Vector3.up * 0.75f);
        }
    }

    private void Update()
    {
        movement = ReadMovement();

        bool moving = movement.sqrMagnitude > 0.01f;

        if (moving)
        {
            Vector3 direction = new Vector3(
                movement.x, 0, movement.y);

            Vector3 next = transform.position +
                direction.normalized *
                moveSpeed * Time.deltaTime;

            next.z = Mathf.Clamp(next.z, -3f, 30f);

            // Keep Paytak safely on the forest trail.
            float trailX = Mathf.Sin(next.z * 0.13f) * 2.2f;

            next.x = Mathf.Clamp(
                next.x, trailX - 1.25f, trailX + 1.25f);

            transform.position = next;

            movementPhase += Time.deltaTime * hopSpeed;

            SetSprite(sideSprite);

            if (Mathf.Abs(movement.x) > 0.1f)
                spriteRenderer.flipX = movement.x > 0;
        }
        else
        {
            movementPhase = 0;

            SetSprite(frontSprite);
            spriteRenderer.flipX = false;
        }

        float hop = moving
            ? Mathf.Abs(Mathf.Sin(movementPhase)) * hopHeight
            : 0f;

        if (jumpTimer >= 0)
        {
            jumpTimer += Time.deltaTime * 2f;

            hop += Mathf.Sin(
                Mathf.Clamp01(jumpTimer) * Mathf.PI) * 0.55f;

            if (jumpTimer >= 1f)
                jumpTimer = -1f;
        }

        float breathing =
            1f + Mathf.Sin(Time.time * 2.5f) * 0.018f;

        float scale = characterHeight /
            Mathf.Max(0.01f, currentSprite.bounds.size.y);

        visual.localScale = new Vector3(
            scale,
            scale * breathing,
            scale
        );

        float bottom = currentSprite.bounds.min.y;

        visual.localPosition = new Vector3(
            0,
            hop - bottom * scale * breathing,
            0
        );

        if (shadow != null)
        {
            float size = 0.7f - hop * 0.3f;

            shadow.localScale =
                new Vector3(size, size * 0.65f, 1);
        }
    }

    private Vector2 ReadMovement()
    {
        Vector2 input = Vector2.zero;

#if ENABLE_INPUT_SYSTEM

        Keyboard keyboard = Keyboard.current;

        if (keyboard != null)
        {
            if (keyboard.aKey.isPressed ||
                keyboard.leftArrowKey.isPressed)
                input.x -= 1;

            if (keyboard.dKey.isPressed ||
                keyboard.rightArrowKey.isPressed)
                input.x += 1;

            if (keyboard.wKey.isPressed ||
                keyboard.upArrowKey.isPressed)
                input.y += 1;

            if (keyboard.sKey.isPressed ||
                keyboard.downArrowKey.isPressed)
                input.y -= 1;

            if (keyboard.spaceKey.wasPressedThisFrame)
                Jump();
        }

        Touchscreen screen = Touchscreen.current;

        if (screen != null)
        {
            var touch = screen.primaryTouch;
            Vector2 position = touch.position.ReadValue();

            if (touch.press.wasPressedThisFrame)
            {
                touchOrigin = position;
                touchActive = true;

                movementTouch =
                    position.x < Screen.width * 0.5f;

                if (!movementTouch)
                    Jump();
            }

            if (touchActive &&
                touch.press.isPressed &&
                movementTouch)
            {
                input = Vector2.ClampMagnitude(
                    (position - touchOrigin) / 75f, 1f);
            }

            if (!touch.press.isPressed)
                touchActive = false;
        }

#else

        input.x = Input.GetAxisRaw("Horizontal");
        input.y = Input.GetAxisRaw("Vertical");

        if (Input.GetKeyDown(KeyCode.Space))
            Jump();

        if (Input.touchCount > 0)
        {
            Touch touch = Input.GetTouch(0);

            if (touch.phase == TouchPhase.Began)
            {
                touchOrigin = touch.position;
                movementTouch =
                    touch.position.x < Screen.width * 0.5f;

                if (!movementTouch)
                    Jump();
            }

            if (movementTouch)
            {
                input = Vector2.ClampMagnitude(
                    (touch.position - touchOrigin) / 75f, 1f);
            }
        }

#endif

        return Vector2.ClampMagnitude(input, 1f);
    }

    private void Jump()
    {
        if (jumpTimer < 0)
            jumpTimer = 0;
    }

    private void SetSprite(Sprite sprite)
    {
        if (sprite == null || sprite == currentSprite)
            return;

        currentSprite = sprite;
        spriteRenderer.sprite = sprite;
    }

    private void LateUpdate()
    {
        if (mainCamera == null)
            return;

        Vector3 target = transform.position +
            new Vector3(0, cameraHeight, -cameraDistance);

        mainCamera.transform.position = Vector3.Lerp(
            mainCamera.transform.position,
            target,
            Time.deltaTime * cameraSmoothness
        );

        mainCamera.transform.LookAt(
            transform.position + Vector3.up * 0.75f);

        visual.rotation = mainCamera.transform.rotation;
    }

    private void CreateShadow()
    {
        Texture2D texture = new Texture2D(
            64, 64, TextureFormat.RGBA32, false);

        for (int y = 0; y < 64; y++)
        {
            for (int x = 0; x < 64; x++)
            {
                float dx = (x - 31.5f) / 32f;
                float dy = (y - 31.5f) / 32f;

                float distance =
                    Mathf.Sqrt(dx * dx + dy * dy);

                float alpha = Mathf.Pow(
                    Mathf.Clamp01(1f - distance), 1.5f);

                texture.SetPixel(
                    x, y, new Color(0, 0, 0, alpha * 0.45f));
            }
        }

        texture.Apply();
        texture.wrapMode = TextureWrapMode.Clamp;

        Sprite shadowSprite = Sprite.Create(
            texture,
            new Rect(0, 0, 64, 64),
            new Vector2(0.5f, 0.5f),
            64f
        );

        shadow = new GameObject("PaytakShadow").transform;
        shadow.SetParent(transform, false);
        shadow.localPosition = new Vector3(0, 0.025f, 0);
        shadow.localRotation = Quaternion.Euler(90, 0, 0);

        SpriteRenderer renderer =
            shadow.gameObject.AddComponent<SpriteRenderer>();

        renderer.sprite = shadowSprite;
        renderer.sortingOrder = 0;
    }
}

#if UNITY_EDITOR

public static class PaytakSetup
{
    private const string Folder =
        "Assets/Paytak/Sprites/";

    [MenuItem("Paytak World/Create Paytak")]
    public static void CreatePaytak()
    {
        if (EditorApplication.isPlaying)
            return;

        Sprite front = ImportSprite("Paytak_Front");
        Sprite side = ImportSprite("Paytak_Side");
        Sprite angle = ImportSprite("Paytak_Angle");

        if (front == null || side == null || angle == null)
        {
            Debug.LogError("Paytak sprite files not found.");
            return;
        }

        GameObject existing = GameObject.Find("Paytak");

        if (existing != null)
            Undo.DestroyObjectImmediate(existing);

        GameObject player = new GameObject("Paytak");

        Undo.RegisterCreatedObjectUndo(
            player, "Create Paytak");

        GameObject spawn = GameObject.Find("PaytakSpawn");

        player.transform.position = spawn != null
            ? spawn.transform.position
            : Vector3.zero;

        PaytakController controller =
            player.AddComponent<PaytakController>();

        controller.frontSprite = front;
        controller.sideSprite = side;
        controller.angleSprite = angle;

        Selection.activeGameObject = player;

        EditorSceneManager.MarkSceneDirty(
            EditorSceneManager.GetActiveScene());

        EditorSceneManager.SaveOpenScenes();

        Debug.Log("PAYTAK CREATED! Press Play.");
    }

    private static Sprite ImportSprite(string fileName)
    {
        string path = Folder + fileName + ".png";

        TextureImporter importer =
            AssetImporter.GetAtPath(path) as TextureImporter;

        if (importer == null)
            return null;

        importer.textureType = TextureImporterType.Sprite;
        importer.spriteImportMode = SpriteImportMode.Single;
        importer.spritePixelsPerUnit = 100;
        importer.alphaIsTransparency = true;
        importer.mipmapEnabled = false;
        importer.maxTextureSize = 1024;
        importer.filterMode = FilterMode.Bilinear;
        importer.textureCompression =
            TextureImporterCompression.Uncompressed;

        importer.SaveAndReimport();

        return AssetDatabase.LoadAssetAtPath<Sprite>(path);
    }
}

#endif
