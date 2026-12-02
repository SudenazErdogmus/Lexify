using System;
using System.Collections.Generic;
using System.Security.Cryptography;
using System.Text;
using UnityEngine;

using LocalPrefs = UnityEngine.PlayerPrefs;

public static class PaytakAccountPrefs
{
    private static readonly Dictionary<string, object>
        temporaryValues = new Dictionary<string, object>();

#if UNITY_ANDROID && !UNITY_EDITOR
    private static string cachedUserId = "";
    private static string cachedPrefix = "";
#endif

    [RuntimeInitializeOnLoadMethod(
        RuntimeInitializeLoadType.SubsystemRegistration)]
    private static void ResetTemporaryState()
    {
        temporaryValues.Clear();

#if UNITY_ANDROID && !UNITY_EDITOR
        cachedUserId = "";
        cachedPrefix = "";
#endif
    }

    public static bool CanPersist
    {
        get
        {
#if UNITY_ANDROID && !UNITY_EDITOR
            return PaytakLexifySession.IsLinked &&
                !string.IsNullOrWhiteSpace(
                    PaytakLexifySession.UserId
                );
#else
            return true;
#endif
        }
    }

    private static string ScopedKey(string key)
    {
#if UNITY_ANDROID && !UNITY_EDITOR

        string userId = PaytakLexifySession.UserId;

        if (string.IsNullOrWhiteSpace(userId))
            throw new InvalidOperationException(
                "Paytak hesabı bulunamadı."
            );

        if (cachedUserId != userId)
        {
            using (var sha = SHA256.Create())
            {
                byte[] hash = sha.ComputeHash(
                    Encoding.UTF8.GetBytes(userId)
                );

                string accountHash =
                    BitConverter.ToString(hash)
                    .Replace("-", "")
                    .ToLowerInvariant();

                cachedPrefix =
                    "Lexify.Paytak.Account." +
                    accountHash + ".";
            }

            cachedUserId = userId;
        }

        return cachedPrefix + key;

#else
        return key;
#endif
    }

    public static bool HasKey(string key)
    {
        if (!CanPersist)
            return temporaryValues.ContainsKey(key);

        return LocalPrefs.HasKey(ScopedKey(key));
    }

    public static int GetInt(
        string key,
        int defaultValue = 0
    )
    {
        if (!CanPersist)
        {
            return temporaryValues.TryGetValue(
                key, out object value
            ) && value is int number
                ? number
                : defaultValue;
        }

        return LocalPrefs.GetInt(
            ScopedKey(key), defaultValue
        );
    }

    public static float GetFloat(
        string key,
        float defaultValue = 0f
    )
    {
        if (!CanPersist)
        {
            return temporaryValues.TryGetValue(
                key, out object value
            ) && value is float number
                ? number
                : defaultValue;
        }

        return LocalPrefs.GetFloat(
            ScopedKey(key), defaultValue
        );
    }

    public static string GetString(
        string key,
        string defaultValue = ""
    )
    {
        if (!CanPersist)
        {
            return temporaryValues.TryGetValue(
                key, out object value
            ) && value is string content
                ? content
                : defaultValue;
        }

        return LocalPrefs.GetString(
            ScopedKey(key), defaultValue
        );
    }

    public static void SetInt(
        string key, int value
    )
    {
        if (!CanPersist)
        {
            temporaryValues[key] = value;
            return;
        }

        LocalPrefs.SetInt(
            ScopedKey(key), value
        );
    }

    public static void SetFloat(
        string key, float value
    )
    {
        if (!CanPersist)
        {
            temporaryValues[key] = value;
            return;
        }

        LocalPrefs.SetFloat(
            ScopedKey(key), value
        );
    }

    public static void SetString(
        string key, string value
    )
    {
        value = value ?? "";

        if (!CanPersist)
        {
            temporaryValues[key] = value;
            return;
        }

        LocalPrefs.SetString(
            ScopedKey(key), value
        );
    }

    public static void DeleteKey(string key)
    {
        if (!CanPersist)
        {
            temporaryValues.Remove(key);
            return;
        }

        LocalPrefs.DeleteKey(ScopedKey(key));
    }

    public static void Save()
    {
        if (CanPersist)
            LocalPrefs.Save();
    }
}