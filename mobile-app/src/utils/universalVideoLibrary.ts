import { createAccountStorage } from './accountStorage';

import type {
  UniversalVideoData,
} from './universalVideoPlayer';

const TEXTS_STORAGE_KEY = 'savedTexts';

const VIDEO_STORAGE_PREFIX =
  'lexify_universal_video_v1_';

const CHUNK_SIZE = 100000;

type AccountStorage = ReturnType<
  typeof createAccountStorage
>;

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
    Math.random()
      .toString(36)
      .slice(2, 10)
  );
}

async function readSavedTexts(
  storage: AccountStorage
): Promise<any[]> {
  const raw = await storage.getItem(
    TEXTS_STORAGE_KEY
  );

  if (!raw) {
    return [];
  }

  const data = JSON.parse(raw);

  if (!Array.isArray(data)) {
    throw new Error(
      'Kayıtlı metinler okunamadı.'
    );
  }

  return data;
}

async function removePayload(
  storage: AccountStorage,
  storageKey: string
): Promise<void> {
  if (
    !storageKey ||
    !storageKey.startsWith(
      VIDEO_STORAGE_PREFIX
    )
  ) {
    return;
  }

  const keys = await storage.getAllKeys();

  const matchingKeys = keys.filter(
    key =>
      key === storageKey ||
      key.startsWith(`${storageKey}_`)
  );

  if (matchingKeys.length > 0) {
    await storage.multiRemove(matchingKeys);
  }
}

async function loadPayload(
  storage: AccountStorage,
  storageKey: string
): Promise<UniversalVideoData> {
  if (
    !storageKey ||
    !storageKey.startsWith(
      VIDEO_STORAGE_PREFIX
    )
  ) {
    throw new Error(
      'Geçersiz video kayıt anahtarı.'
    );
  }

  const rawManifest = await storage.getItem(
    storageKey
  );

  if (!rawManifest) {
    throw new Error(
      'Kayıtlı video bulunamadı.'
    );
  }

  const manifest = JSON.parse(rawManifest);

  const chunkCount = manifest.chunkCount;

  if (
    !Number.isInteger(chunkCount) ||
    chunkCount < 1 ||
    chunkCount > 10000
  ) {
    throw new Error(
      'Video kayıt bilgisi geçersiz.'
    );
  }

  const chunkKeys = Array.from(
    { length: chunkCount },
    (_, index) => `${storageKey}_${index}`
  );

  const entries = await storage.multiGet(
    chunkKeys
  );

  const chunks = new Map(entries);

  const serialized = chunkKeys
    .map(key => {
      const value = chunks.get(key);

      if (
        value === null ||
        value === undefined
      ) {
        throw new Error(
          'Video kaydının bir bölümü eksik.'
        );
      }

      return value;
    })
    .join('');

  const data = JSON.parse(
    serialized
  ) as UniversalVideoData;

  if (
    !data ||
    !data.video_url ||
    !Array.isArray(data.segments)
  ) {
    throw new Error(
      'Video verisi okunamadı.'
    );
  }

  return data;
}

export async function saveUniversalVideo(
  data: UniversalVideoData,
  title?: string,
  storage: AccountStorage =
    createAccountStorage()
): Promise<SavedUniversalVideo> {
  if (
    !data ||
    !data.video_url ||
    !Array.isArray(data.segments)
  ) {
    throw new Error(
      'Geçersiz video analiz verisi.'
    );
  }

  const sourceUrl =
    data.source_url ||
    data.video_url;

  const currentTexts =
    await readSavedTexts(storage);

  const existing = currentTexts.find(
    item =>
      item.sourceType ===
        'universal_video' &&
      item.sourceUrl === sourceUrl
  );

  const id =
    existing?.id || createVideoId();

  const storageKey =
    VIDEO_STORAGE_PREFIX +
    id +
    '-' +
    Date.now();

  const serialized = JSON.stringify(data);

  const chunks: [string, string][] = [];

  for (
    let offset = 0;
    offset < serialized.length;
    offset += CHUNK_SIZE
  ) {
    const index = chunks.length;

    chunks.push([
      `${storageKey}_${index}`,
      serialized.slice(
        offset,
        offset + CHUNK_SIZE
      ),
    ]);
  }

  const savedVideo: SavedUniversalVideo = {
    id,

    title:
      title?.trim() ||
      existing?.title ||
      'Video Analizi',

    content: '',

    type: 'link',

    date: new Date().toISOString(),

    videoId: null,

    sourceType: 'universal_video',

    sourceUrl,

    universalVideoKey: storageKey,
  };

  const manifest = JSON.stringify({
    chunkCount: chunks.length,
  });

  try {
    await storage.multiSet([
      ...chunks,
      [storageKey, manifest],
    ]);

    const latestTexts =
      await readSavedTexts(storage);

    const updatedTexts = [
      savedVideo,
      ...latestTexts.filter(
        item => item.id !== id
      ),
    ];

    await storage.setItem(
      TEXTS_STORAGE_KEY,
      JSON.stringify(updatedTexts)
    );

  } catch (error) {
    await storage
      .multiRemove([
        ...chunks.map(
          ([key]) => key
        ),
        storageKey,
      ])
      .catch(() => {});

    throw error;
  }

  if (
    existing?.universalVideoKey &&
    existing.universalVideoKey !==
      storageKey
  ) {
    await removePayload(
      storage,
      existing.universalVideoKey
    ).catch(error => {
      console.log(
        '[Lexify] Eski video temizleme hatası:',
        error
      );
    });
  }

  return savedVideo;
}

export async function loadUniversalVideo(
  storageKey: string,
  storage: AccountStorage =
    createAccountStorage()
): Promise<UniversalVideoData> {
  return loadPayload(
    storage,
    storageKey
  );
}

export async function removeUniversalVideoPayload(
  storageKey: string,
  storage: AccountStorage =
    createAccountStorage()
): Promise<void> {
  await removePayload(
    storage,
    storageKey
  );
}

export async function findSavedUniversalVideo(
  sourceUrl: string,
  storage: AccountStorage =
    createAccountStorage()
): Promise<UniversalVideoData | null> {
  try {
    const texts = await readSavedTexts(
      storage
    );

    const saved = texts.find(
      item =>
        item.sourceType ===
          'universal_video' &&
        item.sourceUrl === sourceUrl
    );

    if (!saved?.universalVideoKey) {
      return null;
    }

    return await loadPayload(
      storage,
      saved.universalVideoKey
    );

  } catch {
    return null;
  }
}