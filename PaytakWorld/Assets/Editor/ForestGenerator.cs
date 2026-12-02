
using UnityEngine;
using UnityEditor;
using UnityEditor.SceneManagement;

public static class ForestGenerator
{
    private const string ModelFolder =
        "Assets/ThirdParty/StylizedNature/FBX (Unity)";

    private static System.Random rng;

    [MenuItem("Paytak World/Generate Forest")]
    public static void GenerateForest()
    {
        if (!AssetDatabase.IsValidFolder(ModelFolder))
        {
            Debug.LogError("Forest asset folder not found!");
            return;
        }

        GameObject oldForest = GameObject.Find("PaytakForest");

        if (oldForest != null)
            Undo.DestroyObjectImmediate(oldForest);

        rng = new System.Random(42);

        GameObject forest = new GameObject("PaytakForest");
        Undo.RegisterCreatedObjectUndo(forest, "Generate Forest");

        Transform ground = CreateGroup("Ground", forest.transform);
        Transform trees = CreateGroup("Trees", forest.transform);
        Transform bushes = CreateGroup("Bushes", forest.transform);
        Transform grass = CreateGroup("Grass", forest.transform);
        Transform flowers = CreateGroup("Flowers", forest.transform);
        Transform rocks = CreateGroup("Rocks", forest.transform);
        Transform mushrooms = CreateGroup("Mushrooms", forest.transform);
        Transform path = CreateGroup("Path", forest.transform);

        CreateGround(ground);
        CreatePath(path);

        Scatter(trees, new string[]
        {
            "CommonTree_1", "CommonTree_2",
            "CommonTree_3", "CommonTree_4",
            "CommonTree_5", "Pine_1",
            "Pine_2", "Pine_3",
            "TwistedTree_1", "TwistedTree_2"
        }, 70, 0.7f, 1.4f, 3.5f);

        Scatter(bushes, new string[]
        {
            "Bush_Common",
            "Bush_Common_Flowers"
        }, 65, 0.6f, 1.2f, 2.4f);

        Scatter(grass, new string[]
        {
            "Grass_Common_Short",
            "Grass_Common_Tall",
            "Grass_Wispy_Short",
            "Grass_Wispy_Tall"
        }, 200, 0.7f, 1.3f, 1.8f);

        Scatter(flowers, new string[]
        {
            "Flower_3_Group",
            "Flower_4_Group",
            "Clover_1", "Clover_2"
        }, 100, 0.7f, 1.2f, 1.8f);

        Scatter(rocks, new string[]
        {
            "Rock_Medium_1",
            "Rock_Medium_2",
            "Rock_Medium_3",
            "Pebble_Round_1",
            "Pebble_Round_2"
        }, 35, 0.5f, 1.1f, 2f);

        Scatter(mushrooms, new string[]
        {
            "Mushroom_Common",
            "Mushroom_Laetiporus"
        }, 25, 0.6f, 1.2f, 2f);

        GameObject spawn = new GameObject("PaytakSpawn");
        spawn.transform.SetParent(forest.transform);
        spawn.transform.position = new Vector3(0, 0, 0);

        SetupCamera();
        SetupLighting();

        EditorSceneManager.MarkSceneDirty(
            EditorSceneManager.GetActiveScene());

        Selection.activeGameObject = forest;

        Debug.Log("Paytak forest generated successfully!");
    }

    private static Transform CreateGroup(
        string name, Transform parent)
    {
        GameObject group = new GameObject(name);
        group.transform.SetParent(parent);
        return group.transform;
    }

    private static float Range(float min, float max)
    {
        return min + (float)rng.NextDouble() * (max - min);
    }

    private static Material CreateMaterial(
        string name, Color color)
    {
        const string folder = "Assets/ForestMaterials";

        if (!AssetDatabase.IsValidFolder(folder))
            AssetDatabase.CreateFolder("Assets", "ForestMaterials");

        string path = folder + "/" + name + ".mat";

        Material mat = AssetDatabase.LoadAssetAtPath<Material>(path);

        if (mat == null)
        {
            mat = new Material(
                Shader.Find("Universal Render Pipeline/Lit"));

            AssetDatabase.CreateAsset(mat, path);
        }

        mat.color = color;
        mat.SetFloat("_Smoothness", 0f);

        EditorUtility.SetDirty(mat);
        return mat;
    }

    private static void CreateGround(Transform parent)
    {
        GameObject obj =
            GameObject.CreatePrimitive(PrimitiveType.Plane);

        obj.name = "ForestGround";
        obj.transform.SetParent(parent);
        obj.transform.position = new Vector3(0, 0, 12);
        obj.transform.localScale = new Vector3(5, 1, 5);

        obj.GetComponent<Renderer>().sharedMaterial =
            CreateMaterial("GrassGround",
                new Color(0.36f, 0.55f, 0.20f));
    }

    private static float PathX(float z)
    {
        return Mathf.Sin(z * 0.13f) * 2.2f;
    }

    private static void CreatePath(Transform parent)
    {
        GameObject obj = new GameObject("ForestTrail");
        obj.transform.SetParent(parent);

        int segments = 100;

        Vector3[] vertices = new Vector3[(segments + 1) * 2];
        int[] triangles = new int[segments * 6];

        for (int i = 0; i <= segments; i++)
        {
            float z = Mathf.Lerp(-12f, 35f,
                i / (float)segments);

            float x = PathX(z);

            vertices[i * 2] =
                new Vector3(x - 1.6f, 0.015f, z);

            vertices[i * 2 + 1] =
                new Vector3(x + 1.6f, 0.015f, z);

            if (i < segments)
            {
                int v = i * 2;
                int t = i * 6;

                triangles[t] = v;
                triangles[t + 1] = v + 2;
                triangles[t + 2] = v + 1;

                triangles[t + 3] = v + 1;
                triangles[t + 4] = v + 2;
                triangles[t + 5] = v + 3;
            }
        }

        Mesh mesh = new Mesh();
        mesh.name = "ForestTrailMesh";
        mesh.vertices = vertices;
        mesh.triangles = triangles;
        mesh.RecalculateNormals();
        mesh.RecalculateBounds();

        string meshPath =
            "Assets/ForestMaterials/ForestTrail.asset";

        Mesh savedMesh =
            AssetDatabase.LoadAssetAtPath<Mesh>(meshPath);

        if (savedMesh == null)
        {
            AssetDatabase.CreateAsset(mesh, meshPath);
            savedMesh = mesh;
        }
        else
        {
            EditorUtility.CopySerialized(mesh, savedMesh);
            Object.DestroyImmediate(mesh);
            EditorUtility.SetDirty(savedMesh);
        }

        obj.AddComponent<MeshFilter>().sharedMesh = savedMesh;

        obj.AddComponent<MeshRenderer>().sharedMaterial =
            CreateMaterial("TrailMaterial",
                new Color(0.60f, 0.45f, 0.27f));

        AssetDatabase.SaveAssets();
    }

    private static void Scatter(
        Transform parent,
        string[] models,
        int count,
        float minScale,
        float maxScale,
        float pathClearance)
    {
        int placed = 0;
        int attempts = 0;

        while (placed < count && attempts < count * 20)
        {
            attempts++;

            float x = Range(-22f, 22f);
            float z = Range(-10f, 35f);

            if (Mathf.Abs(x - PathX(z)) < pathClearance)
                continue;

            if (new Vector2(x, z).magnitude < 3f)
                continue;

            string name = models[rng.Next(models.Length)];

            string assetPath =
                ModelFolder + "/" + name + ".fbx";

            GameObject prefab =
                AssetDatabase.LoadAssetAtPath<GameObject>(
                    assetPath);

            if (prefab == null)
            {
                Debug.LogWarning("Model not found: " + name);
                continue;
            }

            GameObject instance =
                PrefabUtility.InstantiatePrefab(prefab)
                as GameObject;

            if (instance == null)
                continue;

            instance.transform.SetParent(parent);

            instance.transform.position =
                new Vector3(x, 0, z);

            instance.transform.rotation =
                Quaternion.Euler(0, Range(0, 360), 0);

            float scale = Range(minScale, maxScale);
            instance.transform.localScale *= scale;

            placed++;
        }
    }

    private static void SetupCamera()
    {
        Camera cam = Camera.main;

        if (cam == null)
        {
            GameObject obj = new GameObject("Main Camera");
            obj.tag = "MainCamera";
            cam = obj.AddComponent<Camera>();
        }

        cam.transform.position =
            new Vector3(0, 2.8f, -7f);

        cam.transform.LookAt(
            new Vector3(0, 1.2f, 6f));

        cam.orthographic = false;
        cam.fieldOfView = 60f;
        cam.nearClipPlane = 0.1f;
        cam.farClipPlane = 150f;
    }

    private static void SetupLighting()
    {
        Light sun = null;

        foreach (Light light in
            Object.FindObjectsByType<Light>(
                FindObjectsSortMode.None))
        {
            if (light.type == LightType.Directional)
            {
                sun = light;
                break;
            }
        }

        if (sun == null)
        {
            GameObject obj =
                new GameObject("Directional Light");

            sun = obj.AddComponent<Light>();
            sun.type = LightType.Directional;
        }

        sun.transform.rotation =
            Quaternion.Euler(45f, -35f, 0f);

        sun.color = new Color(1f, 0.91f, 0.73f);
        sun.intensity = 1.4f;
        sun.shadows = LightShadows.Soft;

        RenderSettings.ambientLight =
            new Color(0.65f, 0.72f, 0.65f);

        RenderSettings.fog = true;

        RenderSettings.fogColor =
            new Color(0.65f, 0.79f, 0.73f);

        RenderSettings.fogMode = FogMode.ExponentialSquared;
        RenderSettings.fogDensity = 0.025f;
    }
}
