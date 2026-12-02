using System;
using System.Collections.Generic;
using UnityEngine;

/// <summary>
/// Resets only the known Paytak progression keys, after saving their exact values.
/// The controller must request confirmation and suspend normal saving first.
/// Installation and entering Developer Mode never call these methods.
/// </summary>
public static class PaytakSaveBackup
{
    public const string BackupKey = "PaytakWorld.ResetBackup.v1";

    static readonly string[] IntKeyNames =
    {
        "PaytakWorld.Gold.v1", "PaytakWorld.ForestCoins.v1", "PaytakWorld.Furniture.v1",
        "PaytakWorld.LastRoom.v1", "PaytakWorld.SalonChoices.v1.chair",
        "PaytakWorld.SalonChoices.v1.shelf", "PaytakWorld.SalonChoices.v1.fire",
        "PaytakWorld.SalonChoices.v1.book", "PaytakWorld.SampleQuizMask.v1",
        "PaytakWorld.ReadingMask.v1"
    };
    static readonly string[] FloatKeyNames =
    {
        "PaytakWorld.ForestX.v1", "PaytakWorld.HomeX.v1", "PaytakWorld.RoomX.v1.2",
        "PaytakWorld.RoomX.v1.3", "PaytakWorld.RoomX.v1.4"
    };
    static readonly string[] StringKeyNames =
    {
        "PaytakWorld.SampleQuizDay.v1", "PaytakWorld.ReadingDay.v1", PaytakSalonInventory.SaveKey, PaytakRoomInventory.SaveKey
    };

    public static IReadOnlyList<string> IntKeys { get; } = Array.AsReadOnly(IntKeyNames);
    public static IReadOnlyList<string> FloatKeys { get; } = Array.AsReadOnly(FloatKeyNames);
    public static IReadOnlyList<string> StringKeys { get; } = Array.AsReadOnly(StringKeyNames);
    public static bool HasBackup { get { return PaytakAccountPrefs.HasKey(BackupKey); } }

    [Serializable] sealed class IntEntry { public string key; public bool exists; public int value; }
    [Serializable] sealed class FloatEntry { public string key; public bool exists; public float value; }
    [Serializable] sealed class StringEntry { public string key; public bool exists; public string value; }
    [Serializable]
    sealed class Snapshot
    {
        public int version;
        public string createdUtc;
        public IntEntry[] integers;
        public FloatEntry[] floats;
        public StringEntry[] strings;
    }

    public static bool ResetNormalProgress(out string error)
    {
        error = "";
        Snapshot before;
        bool hadBackup = false, backupTouched = false;
        string previousBackup = "";
        try
        {
            hadBackup = HasBackup;
            if (hadBackup) previousBackup = PaytakAccountPrefs.GetString(BackupKey, "");
            before = Capture();
            // Repeated resets of an already empty save must not erase recovery.
            if (AnyPresent(before) || !HasBackup)
            {
                string json = JsonUtility.ToJson(before);
                backupTouched = true;
                PaytakAccountPrefs.SetString(BackupKey, json);
                PaytakAccountPrefs.Save(); // Commit recovery BEFORE deleting progression.
            }
        }
        catch (Exception exception)
        {
            if (backupTouched)
            {
                try
                {
                    if (hadBackup) PaytakAccountPrefs.SetString(BackupKey, previousBackup);
                    else PaytakAccountPrefs.DeleteKey(BackupKey);
                    PaytakAccountPrefs.Save();
                }
                catch (Exception rollback) { Debug.LogWarning("Paytak yedek koruma hatası: " + rollback.Message); }
            }
            error = "Yedek oluşturulamadı; kayıt sıfırlanmadı. " + exception.Message;
            return false;
        }
        try
        {
            foreach (string key in IntKeyNames) PaytakAccountPrefs.DeleteKey(key);
            foreach (string key in FloatKeyNames) PaytakAccountPrefs.DeleteKey(key);
            foreach (string key in StringKeyNames) PaytakAccountPrefs.DeleteKey(key);
            PaytakAccountPrefs.Save();
            return true;
        }
        catch (Exception exception)
        {
            TryRollback(before);
            error = "Kayıt sıfırlanamadı. Yedek korundu. " + exception.Message;
            return false;
        }
    }

    public static bool RestoreNormalProgress(out string error)
    {
        error = "";
        Snapshot backup;
        Snapshot before;
        try
        {
            if (!HasBackup) { error = "Geri yüklenebilecek Paytak yedeği yok."; return false; }
            backup = JsonUtility.FromJson<Snapshot>(PaytakAccountPrefs.GetString(BackupKey, ""));
            if (!Valid(backup)) { error = "Yedek biçimi geçersiz; mevcut kayıt korundu."; return false; }
            before = Capture();
        }
        catch (Exception exception)
        {
            error = "Yedek okunamadı; mevcut kayıt korundu. " + exception.Message;
            return false;
        }
        try
        {
            Apply(backup);
            PaytakAccountPrefs.Save();
            return true; // Retain the same backup; restoring again is safe.
        }
        catch (Exception exception)
        {
            TryRollback(before);
            error = "Yedek geri yüklenemedi. " + exception.Message;
            return false;
        }
    }

    static Snapshot Capture()
    {
        var value = new Snapshot
        {
            version = 2,
            createdUtc = DateTime.UtcNow.ToString("o", System.Globalization.CultureInfo.InvariantCulture),
            integers = new IntEntry[IntKeyNames.Length],
            floats = new FloatEntry[FloatKeyNames.Length],
            strings = new StringEntry[StringKeyNames.Length]
        };
        for (int i = 0; i < IntKeyNames.Length; i++)
        {
            string key = IntKeyNames[i];
            value.integers[i] = new IntEntry { key = key, exists = PaytakAccountPrefs.HasKey(key), value = PaytakAccountPrefs.GetInt(key, 0) };
        }
        for (int i = 0; i < FloatKeyNames.Length; i++)
        {
            string key = FloatKeyNames[i];
            float number = PaytakAccountPrefs.GetFloat(key, 0);
            if (float.IsNaN(number) || float.IsInfinity(number))
                throw new FormatException("Geçersiz konum kaydı: " + key);
            value.floats[i] = new FloatEntry { key = key, exists = PaytakAccountPrefs.HasKey(key), value = number };
        }
        for (int i = 0; i < StringKeyNames.Length; i++)
        {
            string key = StringKeyNames[i];
            value.strings[i] = new StringEntry { key = key, exists = PaytakAccountPrefs.HasKey(key), value = PaytakAccountPrefs.GetString(key, "") };
        }
        return value;
    }

    static bool AnyPresent(Snapshot value)
    {
        foreach (IntEntry entry in value.integers) if (entry.exists) return true;
        foreach (FloatEntry entry in value.floats) if (entry.exists) return true;
        foreach (StringEntry entry in value.strings) if (entry.exists) return true;
        return false;
    }

    static bool Valid(Snapshot value)
    {
        if (value == null || (value.version != 1 && value.version != 2) || value.integers == null || value.floats == null || value.strings == null)
            return false;
        if (value.integers.Length != IntKeyNames.Length || value.floats.Length != FloatKeyNames.Length || value.strings.Length != (value.version == 1 ? 3 : StringKeyNames.Length))
            return false;
        var names = new HashSet<string>(IntKeyNames, StringComparer.Ordinal);
        foreach (IntEntry entry in value.integers)
            if (entry == null || entry.key == null || !names.Remove(entry.key)) return false;
        names = new HashSet<string>(FloatKeyNames, StringComparer.Ordinal);
        foreach (FloatEntry entry in value.floats)
            if (entry == null || entry.key == null || !names.Remove(entry.key) || float.IsNaN(entry.value) || float.IsInfinity(entry.value)) return false;
        names = new HashSet<string>(StringComparer.Ordinal);
        for (int i = 0; i < (value.version == 1 ? 3 : StringKeyNames.Length); i++) names.Add(StringKeyNames[i]);
        foreach (StringEntry entry in value.strings)
            if (entry == null || entry.key == null || !names.Remove(entry.key) || (entry.exists && entry.value == null)) return false;
        return true;
    }

    static void Apply(Snapshot value)
    {
        // Version 1 snapshots predate the room inventory. Restoring one keeps
        // its exact historical state: newer room purchases did not exist then.
        if (value.version == 1) PaytakAccountPrefs.DeleteKey(PaytakRoomInventory.SaveKey);
        foreach (IntEntry entry in value.integers)
            if (entry.exists) PaytakAccountPrefs.SetInt(entry.key, entry.value); else PaytakAccountPrefs.DeleteKey(entry.key);
        foreach (FloatEntry entry in value.floats)
            if (entry.exists) PaytakAccountPrefs.SetFloat(entry.key, entry.value); else PaytakAccountPrefs.DeleteKey(entry.key);
        foreach (StringEntry entry in value.strings)
            if (entry.exists) PaytakAccountPrefs.SetString(entry.key, entry.value); else PaytakAccountPrefs.DeleteKey(entry.key);
    }

    static void TryRollback(Snapshot before)
    {
        try { Apply(before); PaytakAccountPrefs.Save(); }
        catch (Exception exception) { Debug.LogWarning("Paytak kayıt geri alma hatası: " + exception.Message); }
    }
}
