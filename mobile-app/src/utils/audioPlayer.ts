import {
  createAudioPlayer,
  setAudioModeAsync,
  AudioPlayer,
} from 'expo-audio';

import * as FileSystem from 'expo-file-system/legacy';
import * as Speech from 'expo-speech';
import AsyncStorage from '@react-native-async-storage/async-storage';

const API_URL = 'http://192.168.1.107:8000';

const AUDIO_DIR =
  `${FileSystem.documentDirectory || FileSystem.cacheDirectory}lexify_audio/`;

const PLAYBACK_UPDATE_INTERVAL = 50;
const TIMINGS_TIMEOUT_MS = 3000;
const TIMINGS_CACHE_LIMIT = 500;

let activePlayer: AudioPlayer | null = null;
let dirReady = false;
let playRequestSeq = 0;

let activeSubscription: {
  remove: () => void;
} | null = null;

let activeEndCallback: (() => void) | null = null;

const inFlightDownloads = new Map<
  string,
  Promise<string | null>
>();

const timingsCache = new Map<
  string,
  NaturalWordTiming[]
>();

const inFlightTimings = new Map<
  string,
  Promise<NaturalWordTiming[]>
>();

export interface NaturalWordTiming {
  text: string;
  start: number;
  end: number;
}

interface MappedWordTiming {
  tokenIndex: number;
  start: number;
  end: number;
}

export interface PlayAudioOptions {
  text: string;

  accent?: 'en-US' | 'en-GB';

  videoId?: string | null;

  startSec?: number | null;
  endSec?: number | null;

  // İsteğe bağlı kelime takip sistemi.
  // Mevcut seslendirme çağrılarını etkilemez.

  trackWords?: boolean;

  onPlaybackStart?: () => void;

  onPlaybackEnd?: () => void;

  onWordChange?: (tokenIndex: number) => void;

  onPlaybackPosition?: (
    currentTime: number,
    duration: number
  ) => void;
}


// ======================================================
// MEVCUT SES DOSYASI HASH SİSTEMİ
// ======================================================

function stableHash(input: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;

  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);

    h1 = Math.imul(
      h1 ^ ch,
      2654435761
    );

    h2 = Math.imul(
      h2 ^ ch,
      1597334677
    );
  }

  h1 =
    Math.imul(
      h1 ^ (h1 >>> 16),
      2246822507
    ) ^
    Math.imul(
      h2 ^ (h2 >>> 13),
      3266489909
    );

  h2 =
    Math.imul(
      h2 ^ (h2 >>> 16),
      2246822507
    ) ^
    Math.imul(
      h1 ^ (h1 >>> 13),
      3266489909
    );

  return (
    `${(h2 >>> 0).toString(16)}` +
    `${(h1 >>> 0).toString(16)}`
  );
}


// ======================================================
// MEVCUT SES ÖNBELLEĞİ
// ======================================================

async function ensureAudioDir(): Promise<void> {
  if (dirReady) {
    return;
  }

  try {
    const info =
      await FileSystem.getInfoAsync(
        AUDIO_DIR
      );

    if (!info.exists) {
      await FileSystem.makeDirectoryAsync(
        AUDIO_DIR,
        {
          intermediates: true,
        }
      );
    }

    dirReady = true;

  } catch {
    // Mevcut davranış korunur.
  }
}


function buildLocalAudioUri(
  opts: PlayAudioOptions
): string {
  const cleanText =
    (opts.text || '')
      .trim()
      .toLowerCase();

  const accent =
    opts.accent || 'en-US';

  const hasClip = !!(
    opts.videoId &&
    opts.startSec != null &&
    opts.endSec != null
  );

  // Eski cache anahtarlarına dokunulmadı.
  // Mevcut indirilmiş sesler korunur.

  const keyRaw = hasClip
    ? (
        `yt2::${opts.videoId}::` +
        `${Number(opts.startSec).toFixed(2)}::` +
        `${Number(opts.endSec).toFixed(2)}`
      )
    : `tts::${accent}::${cleanText}`;

  return (
    `${AUDIO_DIR}aud_` +
    `${stableHash(keyRaw)}.mp3`
  );
}


async function ensureDownloaded(
  opts: PlayAudioOptions
): Promise<string | null> {
  const cleanText =
    (opts.text || '').trim();

  if (!cleanText && !opts.videoId) {
    return null;
  }

  await ensureAudioDir();

  const localUri =
    buildLocalAudioUri(opts);

  try {
    const existing =
      await FileSystem.getInfoAsync(
        localUri
      );

    if (
      existing.exists &&
      (existing as any).size > 500
    ) {
      return localUri;
    }
  } catch {
    // İndirme işlemiyle devam et.
  }

  const ongoing =
    inFlightDownloads.get(
      localUri
    );

  if (ongoing) {
    return ongoing;
  }

  const downloadPromise =
    (async (): Promise<string | null> => {
      try {
        const token =
          await AsyncStorage.getItem(
            'userToken'
          );

        if (!token) {
          return null;
        }

        const params =
          new URLSearchParams();

        params.append(
          'text',
          cleanText
        );

        params.append(
          'accent',
          opts.accent || 'en-US'
        );

        if (
          opts.videoId &&
          opts.startSec != null &&
          opts.endSec != null
        ) {
          params.append(
            'video_id',
            opts.videoId
          );

          params.append(
            'start_sec',
            String(opts.startSec)
          );

          params.append(
            'end_sec',
            String(opts.endSec)
          );
        }

        const url =
          `${API_URL}/api/audio/speak/?` +
          params.toString();

        const downloadRes =
          await FileSystem.downloadAsync(
            url,
            localUri,
            {
              headers: {
                Authorization:
                  `Bearer ${token}`,
              },
            }
          );

        if (downloadRes.status === 200) {
          return downloadRes.uri;
        }

        await FileSystem.deleteAsync(
          localUri,
          {
            idempotent: true,
          }
        ).catch(() => {});

        return null;

      } catch {
        return null;

      } finally {
        inFlightDownloads.delete(
          localUri
        );
      }
    })();

  inFlightDownloads.set(
    localUri,
    downloadPromise
  );

  return downloadPromise;
}


// ======================================================
// GERÇEK EDGE TTS KELİME ZAMAN DAMGALARI
// ======================================================

function buildTimingsCacheKey(
  opts: PlayAudioOptions
): string {
  return (
    `${opts.accent || 'en-US'}::` +
    `${(opts.text || '').trim().toLowerCase()}`
  );
}


function storeTimings(
  key: string,
  timings: NaturalWordTiming[]
): void {
  if (!timings.length) {
    return;
  }

  timingsCache.delete(key);

  timingsCache.set(
    key,
    timings
  );

  while (
    timingsCache.size >
    TIMINGS_CACHE_LIMIT
  ) {
    const oldestKey =
      timingsCache.keys().next().value;

    if (oldestKey === undefined) {
      break;
    }

    timingsCache.delete(
      oldestKey
    );
  }
}


async function ensureWordTimings(
  opts: PlayAudioOptions
): Promise<NaturalWordTiming[]> {
  const cleanText =
    (opts.text || '').trim();

  if (!cleanText || opts.videoId) {
    return [];
  }

  const key =
    buildTimingsCacheKey(opts);

  const cached =
    timingsCache.get(key);

  if (cached) {
    return cached;
  }

  const ongoing =
    inFlightTimings.get(key);

  if (ongoing) {
    return ongoing;
  }

  const request =
    (async (): Promise<NaturalWordTiming[]> => {
      const controller =
        new AbortController();

      const timeout = setTimeout(
        () => controller.abort(),
        TIMINGS_TIMEOUT_MS
      );

      try {
        const token =
          await AsyncStorage.getItem(
            'userToken'
          );

        if (!token) {
          return [];
        }

        const response = await fetch(
          `${API_URL}/api/audio/reader-timings/`,
          {
            method: 'POST',

            headers: {
              'Content-Type':
                'application/json',

              Authorization:
                `Bearer ${token}`,
            },

            body: JSON.stringify({
              text: cleanText,

              accent:
                opts.accent || 'en-US',

              rate: '+0%',
            }),

            signal:
              controller.signal,
          }
        );

        if (!response.ok) {
          return [];
        }

        const data =
          await response.json();

        if (!data?.basarili) {
          return [];
        }

        const rawTimings =
          data.word_timings ||
          data.timings ||
          [];

        if (!Array.isArray(rawTimings)) {
          return [];
        }

        const timings: NaturalWordTiming[] =
          rawTimings
            .map((item: any) => ({
              text: String(
                item?.text || ''
              ).trim(),

              start: Number(
                item?.start
              ),

              end: Number(
                item?.end
              ),
            }))
            .filter(
              (item: NaturalWordTiming) =>
                !!item.text &&
                Number.isFinite(
                  item.start
                ) &&
                Number.isFinite(
                  item.end
                ) &&
                item.start >= 0 &&
                item.end > item.start
            )
            .sort(
              (
                a: NaturalWordTiming,
                b: NaturalWordTiming
              ) => a.start - b.start
            );

        storeTimings(
          key,
          timings
        );

        return timings;

      } catch {
        // Zaman damgası alınamazsa
        // doğal seslendirme yine çalışır.

        return [];

      } finally {
        clearTimeout(timeout);

        inFlightTimings.delete(
          key
        );
      }
    })();

  inFlightTimings.set(
    key,
    request
  );

  return request;
}


// ======================================================
// KELİMELERİ EKRANDAKİ TOKEN'LARLA EŞLEŞTİR
// ======================================================

function normalizeWord(
  value: string
): string {
  return (value || '')
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}


function mapWordTimingsToTokens(
  sentence: string,
  timings: NaturalWordTiming[]
): MappedWordTiming[] {
  if (!sentence || !timings.length) {
    return [];
  }

  // TextsScreen ile aynı token ayırma yöntemi.
  // Boşlukların indeksleri de korunur.

  const tokens =
    sentence.split(/(\s+)/);

  let sentenceCharacters = '';

  const characterToToken: number[] = [];

  tokens.forEach(
    (token, tokenIndex) => {
      const normalized =
        normalizeWord(token);

      if (!normalized) {
        return;
      }

      sentenceCharacters +=
        normalized;

      for (
        let i = 0;
        i < normalized.length;
        i++
      ) {
        characterToToken.push(
          tokenIndex
        );
      }
    }
  );

  if (!sentenceCharacters) {
    return [];
  }

  const mapped: MappedWordTiming[] = [];

  let cursor = 0;

  for (const timing of timings) {
    const normalized =
      normalizeWord(timing.text);

    if (!normalized) {
      continue;
    }

    // Eşleşmeler metnin doğal sırasını izler.

    const expected =
      sentenceCharacters.slice(
        cursor,
        cursor + normalized.length
      );

    if (expected !== normalized) {
      // Örneğin sayının ses motoru tarafından
      // yazıyla okunması durumunda tahmini
      // bir kelime vurgusu üretme.

      return [];
    }

    const tokenIndex =
      characterToToken[cursor];

    if (
      typeof tokenIndex !== 'number'
    ) {
      return [];
    }

    const previous =
      mapped[mapped.length - 1];

    if (
      previous &&
      previous.tokenIndex === tokenIndex
    ) {
      // Don't, I'm gibi kelimeler ses motorundan
      // ayrı parçalar halinde gelirse birleştir.

      previous.end = Math.max(
        previous.end,
        timing.end
      );

    } else {
      mapped.push({
        tokenIndex,

        start: timing.start,

        end: timing.end,
      });
    }

    cursor += normalized.length;
  }

  if (
    cursor !==
    sentenceCharacters.length
  ) {
    return [];
  }

  // Bir sonraki kelime başlamışsa
  // önceki kelimenin vurgusunu bitir.

  for (
    let i = 0;
    i < mapped.length - 1;
    i++
  ) {
    mapped[i].end = Math.min(
      mapped[i].end,
      mapped[i + 1].start
    );
  }

  return mapped.filter(
    (item) =>
      item.end > item.start
  );
}


function findActiveWordToken(
  currentTime: number,
  timings: MappedWordTiming[]
): number {
  if (
    !timings.length ||
    !Number.isFinite(currentTime)
  ) {
    return -1;
  }

  // İkili arama: uzun cümlelerde
  // bütün kelimeler tekrar taranmaz.

  let left = 0;

  let right =
    timings.length - 1;

  let candidate = -1;

  while (left <= right) {
    const mid = Math.floor(
      (left + right) / 2
    );

    if (
      timings[mid].start <=
      currentTime
    ) {
      candidate = mid;

      left = mid + 1;

    } else {
      right = mid - 1;
    }
  }

  if (candidate < 0) {
    return -1;
  }

  const timing =
    timings[candidate];

  // Doğal duraklamalarda hiçbir kelime
  // yanlışlıkla turkuaz kalmasın.

  if (
    currentTime >= timing.end
  ) {
    return -1;
  }

  return timing.tokenIndex;
}


// ======================================================
// GÜVENLİ CALLBACK VE OYNATICI TEMİZLİĞİ
// ======================================================

function safeCallback(
  callback?: () => void
): void {
  try {
    callback?.();
  } catch {
    // Ekran callback'i sesi bozmamalı.
  }
}


function detachPlaybackListener(): void {
  const subscription =
    activeSubscription;

  activeSubscription = null;

  try {
    subscription?.remove();
  } catch {
    // Zaten kaldırılmış olabilir.
  }
}


function notifyPlaybackEnd(): void {
  const callback =
    activeEndCallback;

  activeEndCallback = null;

  // TypeScript TS2345 düzeltmesi:
  // null değerini undefined olarak aktar.

  safeCallback(callback ?? undefined);
}


function releaseActivePlayer(): void {
  detachPlaybackListener();

  const player =
    activePlayer;

  activePlayer = null;

  if (!player) {
    return;
  }

  try {
    player.pause();
  } catch {
    // Oynatıcı zaten durmuş olabilir.
  }

  try {
    player.remove();
  } catch {
    // Oynatıcı zaten temizlenmiş olabilir.
  }
}


// ======================================================
// SES ÖN HAZIRLIĞI
// ======================================================

export async function prefetchNaturalAudio(
  opts: PlayAudioOptions
): Promise<void> {
  try {
    const uri =
      await ensureDownloaded(opts);

    if (
      uri &&
      opts.trackWords &&
      !opts.videoId
    ) {
      await ensureWordTimings(opts);
    }

  } catch {
    // Ön indirme hatası mevcut sesi engellemez.
  }
}


// ======================================================
// SESİ DURDUR
// ======================================================

export async function stopNaturalAudio():
  Promise<void> {

  playRequestSeq += 1;

  releaseActivePlayer();

  notifyPlaybackEnd();

  try {
    const speaking =
      await Speech.isSpeakingAsync();

    if (speaking) {
      await Speech.stop();
    }
  } catch {
    // Mevcut davranış korunur.
  }
}


// ======================================================
// DOĞAL SES OYNATMA VE GERÇEK KELİME TAKİBİ
// ======================================================

export async function playNaturalAudio(
  opts: PlayAudioOptions
): Promise<void> {
  const cleanText =
    (opts.text || '').trim();

  if (!cleanText && !opts.videoId) {
    safeCallback(
      opts.onPlaybackEnd
    );

    return;
  }

  const stopTask =
    stopNaturalAudio();

  const currentReqId =
    playRequestSeq;

  await stopTask;

  if (
    currentReqId !== playRequestSeq
  ) {
    return;
  }

  let started = false;
  let ended = false;
  let lastWordIndex = -1;

  const isCurrentRequest = () =>
    currentReqId === playRequestSeq;

  const emitWord = (
    tokenIndex: number
  ) => {
    if (tokenIndex === lastWordIndex) {
      return;
    }

    lastWordIndex = tokenIndex;

    try {
      opts.onWordChange?.(
        tokenIndex
      );
    } catch {
      // Görsel takip sesi engellemez.
    }
  };

  const markStarted = () => {
    if (
      started ||
      ended ||
      !isCurrentRequest()
    ) {
      return;
    }

    started = true;

    safeCallback(
      opts.onPlaybackStart
    );
  };

  const finish = () => {
    if (ended) {
      return;
    }

    ended = true;

    emitWord(-1);

    safeCallback(
      opts.onPlaybackEnd
    );
  };

  activeEndCallback = finish;

  try {
    await setAudioModeAsync({
      allowsRecording: false,

      playsInSilentMode: true,
    });

    if (!isCurrentRequest()) {
      return;
    }

    const localUri =
      await ensureDownloaded(opts);

    if (!isCurrentRequest()) {
      return;
    }

    if (localUri) {
      let mappedTimings:
        MappedWordTiming[] = [];

      // Yalnızca normal metin ve
      // fotoğraftan aktarılan metinlerde
      // isteğe bağlı gerçek kelime takibi.

      if (
        opts.trackWords &&
        !opts.videoId
      ) {
        const timings =
          await ensureWordTimings(
            opts
          );

        if (!isCurrentRequest()) {
          return;
        }

        mappedTimings =
          mapWordTimingsToTokens(
            cleanText,
            timings
          );
      }

      const player =
        opts.trackWords
          ? createAudioPlayer(
              {
                uri: localUri,
              },
              {
                updateInterval:
                  PLAYBACK_UPDATE_INTERVAL,
              }
            )
          : createAudioPlayer({
              uri: localUri,
            });

      activePlayer = player;

      activeSubscription =
        player.addListener(
          'playbackStatusUpdate',

          (status) => {
            if (
              !isCurrentRequest() ||
              activePlayer !== player ||
              ended
            ) {
              return;
            }

            if (status.didJustFinish) {
              detachPlaybackListener();

              notifyPlaybackEnd();

              return;
            }

            if (!status.isLoaded) {
              return;
            }

            if (
              status.isBuffering ||
              !status.playing
            ) {
              emitWord(-1);

              return;
            }

            markStarted();

            const currentTime =
              Number(status.currentTime);

            const duration =
              Number(status.duration);

            if (
              Number.isFinite(
                currentTime
              )
            ) {
              try {
                opts.onPlaybackPosition?.(
                  currentTime,

                  Number.isFinite(duration)
                    ? duration
                    : 0
                );
              } catch {
                // Görsel takip hatası.
              }
            }

            if (
              opts.trackWords &&
              mappedTimings.length > 0
            ) {
              const tokenIndex =
                findActiveWordToken(
                  currentTime,
                  mappedTimings
                );

              emitWord(tokenIndex);
            }
          }
        );

      // Sesin tonu, aksanı ve hızı
      // değiştirilmeden oynatılır.

      player.play();

      return;
    }

  } catch (err) {
    console.log(
      'Doğal ses oynatma hatası, ' +
      'expo-speech yedeğine geçiliyor:',
      err
    );

    if (isCurrentRequest()) {
      releaseActivePlayer();
    }
  }

  if (!isCurrentRequest()) {
    return;
  }

  // ====================================================
  // MEVCUT EXPO SPEECH YEDEĞİ
  // ====================================================

  if (cleanText) {
    try {
      Speech.speak(cleanText, {
        language:
          opts.accent || 'en-US',

        rate: 0.92,

        pitch: 1.0,

        onStart: () => {
          if (isCurrentRequest()) {
            markStarted();
          }
        },

        onDone: () => {
          if (isCurrentRequest()) {
            notifyPlaybackEnd();
          }
        },

        onStopped: () => {
          if (isCurrentRequest()) {
            notifyPlaybackEnd();
          }
        },

        onError: () => {
          if (isCurrentRequest()) {
            notifyPlaybackEnd();
          }
        },
      });

    } catch {
      if (isCurrentRequest()) {
        notifyPlaybackEnd();
      }
    }

  } else {
    notifyPlaybackEnd();
  }
}