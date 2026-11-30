import { createAudioPlayer, setAudioModeAsync, AudioPlayer } from 'expo-audio';
import * as FileSystem from 'expo-file-system/legacy';
import * as Speech from 'expo-speech';
import AsyncStorage from '@react-native-async-storage/async-storage';

const API_URL = 'http://192.168.1.107:8000';
const AUDIO_DIR = `${FileSystem.documentDirectory || FileSystem.cacheDirectory}lexify_audio/`;

let activePlayer: AudioPlayer | null = null;
let dirReady = false;
let playRequestSeq = 0;
const inFlightDownloads = new Map<string, Promise<string | null>>();

export interface PlayAudioOptions {
  text: string;
  accent?: 'en-US' | 'en-GB';
  videoId?: string | null;
  startSec?: number | null;
  endSec?: number | null;
}

function stableHash(input: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${(h2 >>> 0).toString(16)}${(h1 >>> 0).toString(16)}`;
}

async function ensureAudioDir(): Promise<void> {
  if (dirReady) return;
  try {
    const info = await FileSystem.getInfoAsync(AUDIO_DIR);
    if (!info.exists) {
      await FileSystem.makeDirectoryAsync(AUDIO_DIR, { intermediates: true });
    }
    dirReady = true;
  } catch {
    // Sessiz geç
  }
}

function buildLocalAudioUri(opts: PlayAudioOptions): string {
  const cleanText = (opts.text || '').trim().toLowerCase();
  const accent = opts.accent || 'en-US';
  const hasClip = !!(opts.videoId && opts.startSec != null && opts.endSec != null);
  const keyRaw = hasClip
    ? `yt2::${opts.videoId}::${Number(opts.startSec).toFixed(2)}::${Number(opts.endSec).toFixed(2)}`
    : `tts::${accent}::${cleanText}`;
  return `${AUDIO_DIR}aud_${stableHash(keyRaw)}.mp3`;
}

async function ensureDownloaded(opts: PlayAudioOptions): Promise<string | null> {
  const cleanText = (opts.text || '').trim();
  if (!cleanText && !opts.videoId) return null;

  await ensureAudioDir();
  const localUri = buildLocalAudioUri(opts);

  try {
    const existing = await FileSystem.getInfoAsync(localUri);
    if (existing.exists && (existing as any).size > 500) {
      return localUri;
    }
  } catch {
    // Devam et
  }

  // Aynı dosya halihazırda indiriliyorsa ikinci indirme başlatma, mevcut olanı bekle
  const ongoing = inFlightDownloads.get(localUri);
  if (ongoing) {
    return ongoing;
  }

  const downloadPromise = (async (): Promise<string | null> => {
    try {
      const token = await AsyncStorage.getItem('userToken');
      if (!token) return null;

      const params = new URLSearchParams();
      params.append('text', cleanText);
      params.append('accent', opts.accent || 'en-US');
      if (opts.videoId && opts.startSec != null && opts.endSec != null) {
        params.append('video_id', opts.videoId);
        params.append('start_sec', String(opts.startSec));
        params.append('end_sec', String(opts.endSec));
      }

      const url = `${API_URL}/api/audio/speak/?${params.toString()}`;
      const downloadRes = await FileSystem.downloadAsync(url, localUri, {
        headers: { Authorization: `Bearer ${token}` },
      });

      if (downloadRes.status === 200) {
        return downloadRes.uri;
      }
      return null;
    } catch {
      return null;
    } finally {
      inFlightDownloads.delete(localUri);
    }
  })();

  inFlightDownloads.set(localUri, downloadPromise);
  return downloadPromise;
}

export async function prefetchNaturalAudio(opts: PlayAudioOptions): Promise<void> {
  try {
    await ensureDownloaded(opts);
  } catch {
    // Arka plan ön-indirme hatasını sessiz geç
  }
}

export async function stopNaturalAudio(): Promise<void> {
  playRequestSeq += 1;
  try {
    if (activePlayer) {
      activePlayer.pause();
      activePlayer.remove();
      activePlayer = null;
    }
    const speaking = await Speech.isSpeakingAsync();
    if (speaking) {
      await Speech.stop();
    }
  } catch {
    // Sessiz geç
  }
}

export async function playNaturalAudio(opts: PlayAudioOptions): Promise<void> {
  const cleanText = (opts.text || '').trim();
  if (!cleanText && !opts.videoId) return;

  await stopNaturalAudio();
  const currentReqId = playRequestSeq;

  try {
    await setAudioModeAsync({
      allowsRecording: false,
      playsInSilentMode: true,
    });

    const localUri = await ensureDownloaded(opts);
    // İndirme sırasında kullanıcı başka bir sese bastıysa veya durdurduysa çalma
    if (currentReqId !== playRequestSeq) return;

    if (localUri) {
      const player = createAudioPlayer({ uri: localUri });
      activePlayer = player;
      player.play();
      return;
    }
  } catch (err) {
    console.log('Doğal ses oynatma hatası, expo-speech yedeğine geçiliyor:', err);
  }

  if (currentReqId !== playRequestSeq) return;

  if (cleanText) {
    Speech.speak(cleanText, {
      language: opts.accent || 'en-US',
      rate: 0.92,
      pitch: 1.0,
    });
  }
}