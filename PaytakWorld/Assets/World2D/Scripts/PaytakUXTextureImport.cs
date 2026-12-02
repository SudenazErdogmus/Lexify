#if UNITY_EDITOR
using UnityEditor;
using UnityEngine;

// Automatic first import, and an idempotent delayed pass for ZIP copies where
// Unity imported the PNGs before the new C# assembly had compiled.
[InitializeOnLoad]
public sealed class PaytakUXTextureImport : AssetPostprocessor
{
    static readonly string[] Folders = {
        "Assets/World2D/Art/Resources/PaytakUX",
        "Assets/World2D/Art/Resources/PaytakFinalMotion"
    };
    static bool InFolder(string path) {
        foreach (var folder in Folders) if(path.StartsWith(folder+"/",System.StringComparison.Ordinal)) return true;
        return false;
    }
    static PaytakUXTextureImport() { EditorApplication.delayCall += EnsureTextures; }
    static bool Configure(TextureImporter t) {
        if(!t)return false;
        bool changed=t.textureType!=TextureImporterType.Default || t.alphaSource!=TextureImporterAlphaSource.FromInput ||
            !t.alphaIsTransparency || t.mipmapEnabled || t.npotScale!=TextureImporterNPOTScale.None ||
            t.textureCompression!=TextureImporterCompression.Uncompressed || t.filterMode!=FilterMode.Bilinear ||
            t.wrapMode!=TextureWrapMode.Clamp || t.maxTextureSize!=2048 || t.isReadable;
        if(!changed)return false;
        t.textureType=TextureImporterType.Default;
        t.alphaSource=TextureImporterAlphaSource.FromInput;t.alphaIsTransparency=true;
        t.mipmapEnabled=false;t.npotScale=TextureImporterNPOTScale.None;
        t.textureCompression=TextureImporterCompression.Uncompressed;
        t.filterMode=FilterMode.Bilinear;t.wrapMode=TextureWrapMode.Clamp;
        t.maxTextureSize=2048;t.isReadable=false;return true;
    }
    void OnPreprocessTexture() {
        if(!InFolder(assetPath))return;
        Configure(assetImporter as TextureImporter);
    }
    static void EnsureTextures() {
        if(EditorApplication.isPlayingOrWillChangePlaymode)return;
        foreach (var folder in Folders) {
        if (!AssetDatabase.IsValidFolder(folder)) continue;
        foreach(string guid in AssetDatabase.FindAssets("t:Texture2D",new[]{folder})) {
            string path=AssetDatabase.GUIDToAssetPath(guid);
            var importer=AssetImporter.GetAtPath(path) as TextureImporter;
            if(Configure(importer))importer.SaveAndReimport();
        }
        }
    }
}
#endif
