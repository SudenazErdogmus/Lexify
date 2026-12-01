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

  source_url?: string;

  source_type?: string;

  provider?: string;

  title?: string;

  resolved_from_web_page?: boolean;

  audio_language_verified?: boolean;

  required_audio_language?: string;

  use_existing_system?: boolean;

  hata?: string;
}


export interface LinkResolutionResult {

  kind: LinkKind;

  url: string;

  probe?: VideoProbeResult;

  error?: string;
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
// BAGLANTI TURU - HIZLI YEREL KONTROL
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

    // Mevcut video yonlendirmeleri korunur.

    const videoDomains = [

      'vimeo.com',

      'miraculous.to',

      'mucizekarakedi.com',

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
      /\.(mp4|m4v|webm|mov|m3u8|mkv)$/i.test(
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
// API HATA SINIFI
// ======================================================

class UniversalApiError extends Error {

  status: number;

  payload: any;

  constructor(
    message: string,
    status: number,
    payload: any
  ) {

    super(message);

    this.name = 'UniversalApiError';

    this.status = status;

    this.payload = payload;
  }
}


// ======================================================
// DJANGO API BAGLANTISI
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

      throw new UniversalApiError(
        'Oturum süren dolmuş. Lütfen tekrar giriş yap.',
        response.status,
        data
      );
    }

    if (
      !response.ok ||
      !data?.basarili
    ) {

      throw new UniversalApiError(

        data?.hata ||
        data?.detail ||
        'Video işlemi tamamlanamadı.',

        response.status,

        data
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
// VIDEO BASLIGI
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
        /\.(mp4|m4v|webm|mov|m3u8|mkv|html|htm)$/i,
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
// VIDEO ERISIM KONTROLU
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
// GENEL WEB BAGLANTISI COZUMLEME
// ======================================================

export async function resolveLexifyLink(
  value: string
): Promise<LinkResolutionResult> {

  const cleanUrl = value.trim();

  let parsed: URL;

  try {

    parsed = new URL(cleanUrl);

  } catch {

    throw new Error(
      'Lütfen geçerli bir web sitesi bağlantısı gir.'
    );
  }

  if (
    parsed.protocol !== 'https:' &&
    parsed.protocol !== 'http:'
  ) {

    throw new Error(
      'Geçerli bir HTTP veya HTTPS bağlantısı gir.'
    );
  }

  if (
    parsed.username ||
    parsed.password
  ) {

    throw new Error(
      'Kimlik bilgisi içeren bağlantılar desteklenmiyor.'
    );
  }

  const localKind =
    classifyLexifyLink(cleanUrl);


  // Mevcut YouTube sistemi degismez.

  if (localKind === 'youtube') {

    return {

      kind: 'youtube',

      url: cleanUrl,
    };
  }


  // Bilinen veya dogrudan video baglantilari.

  if (localKind === 'video') {

    const probe =
      await probeUniversalVideo(cleanUrl);

    return {

      kind: 'video',

      url: cleanUrl,

      probe,
    };
  }


  // Bilinmeyen web baglantilarini sunucuya sor.
  // Kullanici MP4 adresi bulmak zorunda degildir.

  try {

    const probe =
      await probeUniversalVideo(cleanUrl);

    if (
      probe.use_existing_system ||
      probe.source_type === 'youtube'
    ) {

      return {

        kind: 'youtube',

        url: cleanUrl,
      };
    }

    if (
      probe.basarili &&
      probe.accessible &&
      probe.video_url
    ) {

      return {

        kind: 'video',

        url: cleanUrl,

        probe,
      };
    }

    return {

      kind: 'article',

      url: cleanUrl,
    };

  } catch (error) {

    if (error instanceof UniversalApiError) {

      if (
        error.status === 401 ||
        error.status === 403 ||
        error.status === 429 ||
        error.status >= 500
      ) {

        throw error;
      }

      if (
        error.payload?.source_type === 'restricted'
      ) {

        throw error;
      }

      if (
        error.payload?.source_type === 'web_page' ||
        error.status === 400 ||
        error.status === 422
      ) {

        return {

          kind: 'article',

          url: cleanUrl,
        };
      }
    }

    throw error;
  }
}


// ======================================================
// ANALIZ + OTOMATIK KUTUPHANE KAYDI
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


  // Daha once analiz edilen videoyu kontrol et.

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


  // Normal web sayfasi veya dogrudan video URL.
  // Kaynak cozumleme sunucu tarafinda gerceklesir.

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

    // Kullanicinin yapistirdigi orijinal web adresi.

    source_url: cleanUrl,

    word_timings:
      Array.isArray(data.word_timings)
        ? data.word_timings
        : [],

    has_word_timings:
      !!data.has_word_timings,
  };


  // Basarili analizi Metinlerim'e otomatik kaydet.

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