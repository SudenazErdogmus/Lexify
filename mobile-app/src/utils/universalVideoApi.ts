import AsyncStorage from '@react-native-async-storage/async-storage';

import type {
  UniversalVideoData,
} from './universalVideoPlayer';

import {
  saveUniversalVideo,
  findSavedUniversalVideo,
} from './universalVideoLibrary';

const API_URL = 'http://192.168.1.107:8000';

const UNIVERSAL_API =
  `${API_URL}/api/universal-video`;

export type LinkKind =
  | 'youtube'
  | 'video'
  | 'article';

interface VideoProbeResult {
  basarili: boolean;
  accessible?: boolean;
  video_url?: string;
  source_type?: string;
  hata?: string;
}

function matchesDomain(
  hostname: string,
  domain: string
): boolean {
  return (
    hostname === domain ||
    hostname.endsWith(`.${domain}`)
  );
}


// ======================================================
// BAĞLANTI TÜRÜ
// ======================================================

export function classifyLexifyLink(
  value: string
): LinkKind {
  try {
    const url = new URL(value.trim());

    const host = url.hostname
      .toLowerCase()
      .replace(/\.$/, '');

    if (
      matchesDomain(host, 'youtube.com') ||
      matchesDomain(host, 'youtu.be') ||
      matchesDomain(host, 'youtube-nocookie.com')
    ) {
      return 'youtube';
    }

    const videoDomains = [
      'vimeo.com',
      'miraculous.to',
      'netflix.com',
      'disneyplus.com',
      'primevideo.com',
      'max.com',
      'hulu.com',
    ];

    if (
      videoDomains.some(domain =>
        matchesDomain(host, domain)
      )
    ) {
      return 'video';
    }

    if (
      /\.(mp4|m4v|webm|mov|m3u8)$/i.test(
        url.pathname
      )
    ) {
      return 'video';
    }

    return 'article';

  } catch {
    return 'article';
  }
}


// ======================================================
// DJANGO API BAĞLANTISI
// ======================================================

async function postUniversal<T>(
  endpoint: string,
  payload: Record<string, unknown>,
  timeoutMs: number
): Promise<T> {

  const token =
    await AsyncStorage.getItem('userToken');

  if (!token) {
    throw new Error(
      'Oturumun bulunamadı. Lütfen yeniden giriş yap.'
    );
  }

  const controller =
    new AbortController();

  const timeout = setTimeout(
    () => controller.abort(),
    timeoutMs
  );

  try {

    const response = await fetch(
      `${UNIVERSAL_API}/${endpoint}/`,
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

    let data: any;

    try {

      data = await response.json();

    } catch {

      throw new Error(
        `Sunucudan geçersiz yanıt alındı (${response.status}).`
      );
    }

    if (response.status === 401) {

      throw new Error(
        'Oturum süren dolmuş. Lütfen tekrar giriş yap.'
      );
    }

    if (
      !response.ok ||
      !data?.basarili
    ) {

      throw new Error(
        data?.hata ||
        data?.detail ||
        'Video işlemi tamamlanamadı.'
      );
    }

    return data as T;

  } catch (error) {

    if (
      error instanceof Error &&
      error.name === 'AbortError'
    ) {

      throw new Error(
        'Video işlemi zaman aşımına uğradı. Sunucudaki işlem henüz bitmemiş olabilir.'
      );
    }

    throw error;

  } finally {

    clearTimeout(timeout);
  }
}


// ======================================================
// VİDEO BAŞLIĞI
// ======================================================

export function getUniversalVideoTitle(
  url: string
): string {

  try {

    const parsed = new URL(url);

    const parts = parsed.pathname
      .split('/')
      .filter(Boolean);

    const lastPart =
      parts[parts.length - 1] ||
      'Video';

    const title = decodeURIComponent(lastPart)
      .replace(
        /\.(mp4|m4v|webm|mov|m3u8|html)$/i,
        ''
      )
      .replace(/[-_]+/g, ' ')
      .trim();

    return title || 'Universal Video';

  } catch {

    return 'Universal Video';
  }
}


// ======================================================
// VİDEO ERİŞİM KONTROLÜ
// ======================================================

export async function probeUniversalVideo(
  url: string
): Promise<VideoProbeResult> {

  const cleanUrl = url.trim();

  return postUniversal<VideoProbeResult>(
    'probe',
    {
      url: cleanUrl,
    },
    45000
  );
}


// ======================================================
// ANALİZ + OTOMATİK KÜTÜPHANE KAYDI
// ======================================================

export async function analyzeUniversalVideo(
  url: string,
  rightsConfirmed: boolean
): Promise<UniversalVideoData> {

  if (!rightsConfirmed) {

    throw new Error(
      'Video analiz izni doğrulanmadı.'
    );
  }

  const cleanUrl = url.trim();

  const token =
    await AsyncStorage.getItem('userToken');

  if (!token) {
    throw new Error(
      'Lütfen yeniden giriş yap.'
    );
  }


  // Daha önce analiz edilen videoyu kontrol et.

  const cachedVideo =
    await findSavedUniversalVideo(
      cleanUrl
    );

  if (cachedVideo) {

    console.log(
      '[Lexify Universal Video] Kayıtlı analiz açılıyor.'
    );

    return cachedVideo;
  }


  // Kayıt yoksa Whisper ile yeni analiz oluştur.

  const data =
    await postUniversal<UniversalVideoData>(
      'analyze',
      {
        url: cleanUrl,
        rights_confirmed: true,
      },
      30 * 60 * 1000
    );

  if (
    !data.video_url ||
    !Array.isArray(data.segments)
  ) {

    throw new Error(
      'Video okuyucu verileri eksik.'
    );
  }

  const normalizedData: UniversalVideoData = {

    ...data,

    source_url: cleanUrl,

    word_timings:
      Array.isArray(data.word_timings)
        ? data.word_timings
        : [],

    has_word_timings:
      !!data.has_word_timings,
  };


  // Başarılı analizi Metinlerim'e otomatik kaydet.

  const title =
    getUniversalVideoTitle(cleanUrl);

  try {

    const savedItem =
      await saveUniversalVideo(
        normalizedData,
        title
      );

    console.log(
      '[Lexify Universal Video] Metinlerim kaydı:',
      savedItem.id
    );

  } catch (error) {

    console.log(
      '[Lexify Universal Video] Kayıt hatası:',
      error
    );

    throw new Error(
      'Video analiz edildi ancak Metinlerim kütüphanesine kaydedilemedi.'
    );
  }

  return normalizedData;
}