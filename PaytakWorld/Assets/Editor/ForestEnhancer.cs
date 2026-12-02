using UnityEngine;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine.Rendering;
using System.Collections.Generic;

public static class ForestEnhancer
{
    private const string MaterialFolder =
        "Assets/ForestMaterials/Enhanced";

    [MenuItem("Paytak World/Enhance Forest")]
    public static void EnhanceForest()
    {
        GameObject forest = GameObject.Find("PaytakForest");

        if (forest == null)
        {
            Debug.LogError("PaytakForest not found.");
            return;
        }

        Shader shader = Shader.Find(
            "Universal Render Pipeline/Lit");

        if (shader == null)
        {
            Debug.LogError("URP shader not found.");
            return;
        }

        if (!AssetDatabase.IsValidFolder("Assets/ForestMaterials"))
            AssetDatabase.CreateFolder("Assets", "ForestMaterials");

        if (!AssetDatabase.IsValidFolder(MaterialFolder))
            AssetDatabase.CreateFolder(
                "Assets/ForestMaterials", "Enhanced");

        Dictionary<Material, Material> cache =
            new Dictionary<Material, Material>();

        foreach (Renderer renderer in
            forest.GetComponentsInChildren<Renderer>(true))
        {
            Material[] materials = renderer.sharedMaterials;

            for (int i = 0; i < materials.Length; i++)
            {
                Material source = materials[i];

                if (source == null)
                    continue;

                string name = source.name.ToLowerInvariant();

                bool foliage =
                    name.Contains("leaf") ||
                    name.Contains("leaves") ||
                    name.Contains("grass") ||
                    name.Contains("flower") ||
                    name.Contains("petal") ||
                    name.Contains("fern") ||
                    name.Contains("clover") ||
                    name.Contains("bush") ||
                    name.Contains("plant");

                if (!foliage)
                    continue;

                if (!cache.TryGetValue(source, out Material mat))
                {
                    string path = MaterialFolder + "/" +
                        source.name + "_" +
                        source.GetInstanceID() + ".mat";

                    mat = new Material(source);
                    mat.shader = shader;

                    mat.SetFloat("_Surface", 0);
                    mat.SetFloat("_AlphaClip", 1);
                    mat.SetFloat("_Cutoff", 0.4f);
                    mat.SetFloat("_Cull", 0);
                    mat.SetFloat("_ZWrite", 1);
                    mat.SetFloat("_Smoothness", 0.05f);
                    mat.SetFloat("_Metallic", 0);

                    mat.EnableKeyword("_ALPHATEST_ON");
                    mat.DisableKeyword(
                        "_SURFACE_TYPE_TRANSPARENT");

                    mat.SetOverrideTag(
                        "RenderType", "TransparentCutout");

                    mat.renderQueue =
                        (int)RenderQueue.AlphaTest;

                    path = AssetDatabase.GenerateUniqueAssetPath(path);

                    AssetDatabase.CreateAsset(mat, path);

                    cache.Add(source, mat);
                }

                materials[i] = mat;
            }

            Undo.RecordObject(renderer, "Enhance Materials");

            renderer.sharedMaterials = materials;
        }

        foreach (Light light in
            Object.FindObjectsByType<Light>(
                FindObjectsSortMode.None))
        {
            if (light.type != LightType.Directional)
                continue;

            Undo.RecordObject(light, "Enhance Lighting");

            light.transform.rotation =
                Quaternion.Euler(50f, -35f, 0f);

            light.color = new Color(1f, 0.96f, 0.84f);
            light.intensity = 1.7f;
            light.shadows = LightShadows.Soft;
            light.shadowStrength = 0.55f;
        }

        RenderSettings.ambientMode = AmbientMode.Flat;

        RenderSettings.ambientLight =
            new Color(0.72f, 0.78f, 0.72f);

        RenderSettings.fog = true;

        RenderSettings.fogColor =
            new Color(0.76f, 0.88f, 0.83f);

        RenderSettings.fogMode =
            FogMode.ExponentialSquared;

        RenderSettings.fogDensity = 0.013f;

        Camera camera = Camera.main;

        if (camera != null)
        {
            Undo.RecordObject(camera, "Enhance Camera");
            Undo.RecordObject(camera.transform, "Camera Position");

            camera.transform.position =
                new Vector3(0f, 2.1f, -6f);

            camera.transform.LookAt(
                new Vector3(0f, 1.3f, 9f));

            camera.fieldOfView = 65f;
        }

        AssetDatabase.SaveAssets();

        EditorSceneManager.MarkSceneDirty(
            EditorSceneManager.GetActiveScene());

        Debug.Log("Paytak forest enhanced successfully!");
    }
}