import AsyncStorage from '@react-native-async-storage/async-storage';

const API_URL = 'http://192.168.1.107:8000';

const MAX_BATCH_SIZE = 60;
const MAX_CACHE_SIZE = 5000;

const translationCache = new Map<string, string>();

const inFlightTranslations =
  new Map<string, Promise<string>>();

function saveTranslation(
  sentence: string,
  translation: string
): void {
  if (!translation.trim()) return;

  if (translationCache.size >= MAX_CACHE_SIZE) {
    const oldest = translationCache.keys().next().value;

    if (oldest !== undefined) {
      translationCache.delete(oldest);
    }
  }

  translationCache.set(
    sentence.trim(),
    translation.trim()
  );
}

async function requestTranslation(
  payload: Record<string, unknown>,
  timeoutMs = 30000
): Promise<any> {
  const token =
    await AsyncStorage.getItem('userToken');

  if (!token) {
    throw new Error('Lütfen yeniden giriş yap.');
  }

  const controller = new AbortController();

  const timeout = setTimeout(
    () => controller.abort(),
    timeoutMs
  );

  try {
    const response = await fetch(
      `${API_URL}/api/word-lookup/`,
      {
        method: 'POST',

        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },

        body: JSON.stringify(payload),

        signal: controller.signal,
      }
    );

    const data = await response.json();

    if (response.status === 401) {
      throw new Error(
        'Oturum süren dolmuş. Lütfen yeniden giriş yap.'
      );
    }

    if (!response.ok) {
      throw new Error(
        data?.hata ||
        data?.error ||
        data?.detail ||
        'Çeviri alınamadı.'
      );
    }

    return data;

  } catch (error) {
    if (
      error instanceof Error &&
      error.name === 'AbortError'
    ) {
      throw new Error(
        'Çeviri işlemi zaman aşımına uğradı.'
      );
    }

    throw error;

  } finally {
    clearTimeout(timeout);
  }
}


// ======================================================
// TEK CÜMLE ÇEVİRİSİ
// ======================================================

export async function translateVideoSentence(
  sentence: string
): Promise<string> {
  const text = sentence.trim();

  if (!text) return '';

  const cached = translationCache.get(text);

  if (cached) return cached;

  const pending = inFlightTranslations.get(text);

  if (pending) return pending;

  const request = (async () => {

    const data = await requestTranslation({
      word: text,
      context: text,
      mode: 'translate_sentence',
    });

    const translation = String(
      data?.ornek_ceviri || ''
    ).trim();

    if (!translation) {
      throw new Error('Çeviri bulunamadı.');
    }

    saveTranslation(text, translation);

    return translation;

  })();

  inFlightTranslations.set(text, request);

  try {
    return await request;
  } finally {
    inFlightTranslations.delete(text);
  }
}


// ======================================================
// TOPLU CÜMLE ÇEVİRİSİ
// ======================================================

export async function translateVideoSentences(
  sentences: string[]
): Promise<Record<string, string>> {

  const uniqueSentences = [
    ...new Set(
      sentences
        .map(sentence => sentence.trim())
        .filter(Boolean)
    ),
  ];

  const result: Record<string, string> =
    Object.create(null);

  const missing: string[] = [];

  for (const sentence of uniqueSentences) {
    const cached = translationCache.get(sentence);

    if (cached) {
      result[sentence] = cached;
    } else {
      missing.push(sentence);
    }
  }

  for (
    let index = 0;
    index < missing.length;
    index += MAX_BATCH_SIZE
  ) {
    const batch = missing.slice(
      index,
      index + MAX_BATCH_SIZE
    );

    const data = await requestTranslation(
      {
        mode: 'translate_batch',
        sentences: batch,
      },
      120000
    );

    const translations =
      data?.translations || {};

    for (const sentence of batch) {

      const translated = String(
        translations[sentence] || ''
      ).trim();

      if (translated) {
        result[sentence] = translated;

        saveTranslation(
          sentence,
          translated
        );
      }
    }
  }

  return result;
}

export function getCachedVideoTranslation(
  sentence: string
): string | undefined {

  return translationCache.get(
    sentence.trim()
  );
}