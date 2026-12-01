import AsyncStorage from '@react-native-async-storage/async-storage';

import type {
  UniversalVideoData,
} from './universalVideoPlayer';

const TEXTS_STORAGE_KEY = 'savedTexts';

const VIDEO_STORAGE_PREFIX =
  'lexify_universal_video_v1_';

export interface SavedUniversalVideo {
  id: string;
  title: string;
  content: string;
  type: 'link';
  date: string;
  videoId: null;
  sourceType: 'universal_video';
  sourceUrl: string;
  universalVideoKey: string;
}

function createVideoId(): string {
  return (
    `universal-${Date.now()}-` +
    Math.random().toString(36).slice(2, 10)
  );
}

async function readSavedTexts(): Promise<any[]> {
  const raw = await AsyncStorage.getItem(
    TEXTS_STORAGE_KEY
  );

  if (!raw) return [];

  const parsed = JSON.parse(raw);

  if (!Array.isArray(parsed)) {
    throw new Error(
      'Mevcut kütüphane verileri okunamadı. Hiçbir kayıt değiştirilmedi.'
    );
  }

  return parsed;
}

export async function saveUniversalVideo(
  videoData: UniversalVideoData,
  title: string
): Promise<SavedUniversalVideo> {

  if (
    !videoData.video_url ||
    !Array.isArray(videoData.segments)
  ) {
    throw new Error(
      'Kaydedilecek video bilgileri eksik.'
    );
  }

  const sourceUrl =
    videoData.source_url ||
    videoData.video_url;

  const currentTexts =
    await readSavedTexts();

  const existing = currentTexts.find(
    item =>
      item.sourceType === 'universal_video' &&
      item.sourceUrl === sourceUrl
  );

  const id =
    existing?.id ||
    createVideoId();

  const storageKey =
    VIDEO_STORAGE_PREFIX +
    id +
    '-' +
    Date.now();

  const serialized =
    JSON.stringify(videoData);

  // Uzun video verilerini küçük parçalara ayır.
  // Android'deki tek kayıt boyutu sınırına
  // takılma riskini azaltır.

  const chunkSize = 100000;

  const chunks: [string, string][] = [];

  for (
    let offset = 0;
    offset < serialized.length;
    offset += chunkSize
  ) {
    chunks.push([
      `${storageKey}_${chunks.length}`,
      serialized.slice(
        offset,
        offset + chunkSize
      ),
    ]);
  }

  const newItem: SavedUniversalVideo = {
    id,

    title:
      existing?.title ||
      title ||
      'Universal Video',

    content:
      videoData.ham_metin || '',

    type: 'link',

    date:
      existing?.date ||
      new Date().toLocaleDateString('tr-TR'),

    videoId: null,

    sourceType: 'universal_video',

    sourceUrl,

    universalVideoKey: storageKey,
  };

  try {
    await AsyncStorage.multiSet([
      ...chunks,

      [
        storageKey,
        JSON.stringify({
          chunkCount: chunks.length,
        }),
      ],
    ]);

    const latestTexts =
      await readSavedTexts();

    const updated = [
      newItem,

      ...latestTexts.filter(
        item => item.id !== id
      ),
    ];

    await AsyncStorage.setItem(
      TEXTS_STORAGE_KEY,
      JSON.stringify(updated)
    );

  } catch (error) {

    await AsyncStorage.multiRemove([
      storageKey,

      ...chunks.map(
        ([key]) => key
      ),
    ]).catch(() => {});

    throw error;
  }

  if (
    existing?.universalVideoKey &&
    existing.universalVideoKey !== storageKey
  ) {
    await removeUniversalVideoPayload(
      existing.universalVideoKey
    ).catch(() => {});
  }

  return newItem;
}

export async function loadUniversalVideo(
  storageKey: string
): Promise<UniversalVideoData> {

  if (
    !storageKey.startsWith(
      VIDEO_STORAGE_PREFIX
    )
  ) {
    throw new Error(
      'Video kayıt anahtarı geçersiz.'
    );
  }

  const raw = await AsyncStorage.getItem(
    storageKey
  );

  if (!raw) {
    throw new Error(
      'Kayıtlı video bilgisi bulunamadı.'
    );
  }

  const manifest = JSON.parse(raw);

  const chunkCount =
    Number(manifest.chunkCount);

  if (
    !Number.isInteger(chunkCount) ||
    chunkCount < 1 ||
    chunkCount > 10000
  ) {
    throw new Error(
      'Video kayıt bilgisi geçersiz.'
    );
  }

  const keys = Array.from(
    { length: chunkCount },
    (_, index) =>
      `${storageKey}_${index}`
  );

  const stored =
    await AsyncStorage.multiGet(keys);

  const pieces = new Map(stored);

  const serialized = keys.map(key => {

    const value = pieces.get(key);

    if (typeof value !== 'string') {
      throw new Error(
        'Video kaydının bir bölümü eksik.'
      );
    }

    return value;

  }).join('');

  const data = JSON.parse(
    serialized
  ) as UniversalVideoData;

  if (
    !data.video_url ||
    !Array.isArray(data.segments)
  ) {
    throw new Error(
      'Kayıtlı video verisi geçersiz.'
    );
  }

  return data;
}

export async function removeUniversalVideoPayload(
  storageKey: string
): Promise<void> {

  if (
    !storageKey.startsWith(
      VIDEO_STORAGE_PREFIX
    )
  ) {
    return;
  }

  const allKeys =
    await AsyncStorage.getAllKeys();

  const keys = allKeys.filter(
    key =>
      key === storageKey ||
      key.startsWith(`${storageKey}_`)
  );

  if (keys.length > 0) {
    await AsyncStorage.multiRemove(keys);
  }
}

export async function findSavedUniversalVideo(
  sourceUrl: string
): Promise<UniversalVideoData | null> {

  const texts =
    await readSavedTexts();

  const existing = texts.find(
    item =>
      item.sourceType === 'universal_video' &&
      item.sourceUrl === sourceUrl &&
      item.universalVideoKey
  );

  if (!existing) return null;

  try {

    return await loadUniversalVideo(
      existing.universalVideoKey
    );

  } catch {
    return null;
  }
}