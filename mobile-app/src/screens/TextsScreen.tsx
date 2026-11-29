import React, { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  SafeAreaView,
  ScrollView,
  ImageBackground,
  Platform,
  ActivityIndicator,
  Alert,
  Modal,
  TextInput,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect } from '@react-navigation/native';
import YoutubePlayer from 'react-native-youtube-iframe';
import WordLookupModal from '../components/WordLookupModal';
import {
  playNaturalAudio,
  stopNaturalAudio,
  prefetchNaturalAudio,
} from '../utils/audioPlayer';

const YoutubePlayerView = YoutubePlayer as any;
const API_URL = 'http://192.168.1.107:8000';
const bgSource = require('../../assets/login-bg.jpeg');
const DOT_TOKEN = '\uE000';
const SYNC_LEAD_SEC = 0.4;

interface TranscriptSegment {
  text: string;
  start: number;
  end: number;
}

interface SavedText {
  id: string;
  title: string;
  content: string;
  type: 'text' | 'link';
  date: string;
  videoId?: string | null;
  segments?: TranscriptSegment[];
}

interface WordTiming {
  start: number;
  end: number;
}

interface SentenceTiming {
  start: number | null;
  end: number | null;
  wordTimings: Record<number, WordTiming>;
}

function splitIntoSentences(text: string): string[] {
  const normalized = (text || '').replace(/\s+/g, ' ').trim();
  if (!normalized) return [];

  const protectedText = normalized
    .replace(/\b(a\.m|p\.m|e\.g|i\.e|u\.s|u\.k|u\.n|ph\.d)\./gi, (m) =>
      m.replace(/\./g, DOT_TOKEN)
    )
    .replace(
      /\b(mr|mrs|ms|dr|prof|sr|jr|st|vs|etc|inc|ltd|co|fig|no|approx)\./gi,
      (m) => m.replace(/\./g, DOT_TOKEN)
    )
    .replace(/(\d)\.(\d)/g, `$1${DOT_TOKEN}$2`);

  const matches = protectedText.match(/[^.!?]+[.!?]+(?:\s|$)|[^.!?]+$/g) || [protectedText];
  return matches
    .map((s) => s.replace(new RegExp(DOT_TOKEN, 'g'), '.').trim())
    .filter(Boolean);
}

function formatSeconds(sec: number): string {
  const safe = Math.max(0, Math.floor(sec || 0));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function distributeWordTimings(
  sentence: string,
  startSec: number,
  endSec: number
): Record<number, WordTiming> {
  const tokens = sentence.split(/(\s+)/);
  const wordEntries: { tIdx: number; weight: number }[] = [];

  tokens.forEach((tok, tIdx) => {
    if (/^\s+$/.test(tok)) return;
    const cleaned = tok.replace(/[^a-zA-Z0-9']/g, '');
    if (!cleaned) return;
    wordEntries.push({
      tIdx,
      weight: Math.max(2, cleaned.length) + 1,
    });
  });

  const totalWeight = wordEntries.reduce((acc, item) => acc + item.weight, 0);
  const totalDur = Math.max(0.4, endSec - startSec);
  const map: Record<number, WordTiming> = {};

  let cur = startSec;
  wordEntries.forEach((entry) => {
    const dur = (entry.weight / Math.max(totalWeight, 1)) * totalDur;
    map[entry.tIdx] = { start: cur, end: cur + dur };
    cur += dur;
  });

  return map;
}

function buildSentenceTimings(
  sentences: string[],
  segments?: TranscriptSegment[]
): SentenceTiming[] {
  if (!sentences.length || !segments || segments.length === 0) {
    return sentences.map(() => ({ start: null, end: null, wordTimings: {} }));
  }

  const flatTokens: { tok: string; segIdx: number; wStart: number; wEnd: number }[] = [];
  segments.forEach((seg, idx) => {
    const segWords = (seg.text || '').toLowerCase().match(/[a-z0-9']+/g) || [];
    if (!segWords.length) return;

    const segStart = Number(seg.start) || 0;
    const segEnd = Math.max(segStart + 0.3, Number(seg.end) || segStart + 1);
    const segDur = segEnd - segStart;
    const weights = segWords.map((w) => Math.max(2, w.length) + 1);
    const totalW = weights.reduce((a, b) => a + b, 0);

    let tCursor = segStart;
    segWords.forEach((tok, wIdx) => {
      const wDur = (weights[wIdx] / Math.max(totalW, 1)) * segDur;
      flatTokens.push({
        tok,
        segIdx: idx,
        wStart: tCursor,
        wEnd: tCursor + wDur,
      });
      tCursor += wDur;
    });
  });

  if (flatTokens.length === 0) {
    return sentences.map(() => ({ start: null, end: null, wordTimings: {} }));
  }

  const wordsOnly = flatTokens.map((x) => x.tok);
  const m = wordsOnly.length;
  let cursor = 0;

  return sentences.map((sentence) => {
    const tokens = sentence.split(/(\s+)/);
    const tokenSubwords: { tIdx: number; subwords: string[] }[] = [];
    const targetTokens: string[] = [];

    tokens.forEach((tok, tIdx) => {
      if (/^\s+$/.test(tok)) return;
      const subwords = tok.toLowerCase().match(/[a-z0-9']+/g) || [];
      if (subwords.length > 0) {
        tokenSubwords.push({ tIdx, subwords });
        subwords.forEach((sw) => targetTokens.push(sw));
      }
    });

    const n = targetTokens.length;
    if (n === 0) return { start: null, end: null, wordTimings: {} };

    const searchFrom = Math.max(0, cursor - 4);
    const searchLimit = Math.min(m, cursor + 160);

    for (let i = searchFrom; i <= searchLimit - n; i++) {
      let matched = true;
      for (let j = 0; j < n; j++) {
        if (wordsOnly[i + j] !== targetTokens[j]) {
          matched = false;
          break;
        }
      }
      if (matched) {
        const wordTimings: Record<number, WordTiming> = {};
        let subOffset = 0;
        tokenSubwords.forEach(({ tIdx, subwords }) => {
          const firstFlat = flatTokens[i + subOffset];
          const lastFlat = flatTokens[i + subOffset + subwords.length - 1];
          wordTimings[tIdx] = {
            start: firstFlat.wStart,
            end: lastFlat.wEnd,
          };
          subOffset += subwords.length;
        });

        const startSec = flatTokens[i].wStart;
        const endSec = flatTokens[i + n - 1].wEnd;
        cursor = i + n;
        return { start: startSec, end: endSec, wordTimings };
      }
    }

    const targetSet = new Set(targetTokens);
    let bestScore = 0;
    let bestRange: [number, number] | null = null;
    const win = Math.min(n, m - searchFrom);

    if (win > 0) {
      for (let i = searchFrom; i <= Math.min(m, searchLimit) - win; i++) {
        const windowSet = new Set(wordsOnly.slice(i, i + win));
        let common = 0;
        targetSet.forEach((t) => {
          if (windowSet.has(t)) common++;
        });
        const score = common / Math.max(targetSet.size, 1);
        if (score > bestScore) {
          bestScore = score;
          bestRange = [i, i + win - 1];
        }
      }
    }

    if (bestRange && bestScore >= 0.65) {
      const startSec = flatTokens[bestRange[0]].wStart;
      const endSec = flatTokens[bestRange[1]].wEnd;
      cursor = bestRange[1] + 1;
      return {
        start: startSec,
        end: endSec,
        wordTimings: distributeWordTimings(sentence, startSec, endSec),
      };
    }

    return { start: null, end: null, wordTimings: {} };
  });
}

export default function TextsScreen() {
  const [texts, setTexts] = useState<SavedText[]>([]);
  const [savedWordsMap, setSavedWordsMap] = useState<Record<string, any>>({});
  const [selectedText, setSelectedText] = useState<SavedText | null>(null);
  const [fontSize, setFontSize] = useState(17);

  // Yeni metin ekleme modalı
  const [showAddModal, setShowAddModal] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newContent, setNewContent] = useState('');

  // Cümle bazlı Türkçe çeviri & ses durumları
  const [sentenceTranslations, setSentenceTranslations] = useState<Record<string, string>>({});
  const [openSentenceKeys, setOpenSentenceKeys] = useState<Record<string, boolean>>({});
  const [loadingSentenceKeys, setLoadingSentenceKeys] = useState<Record<string, boolean>>({});
  const [playingSentenceKey, setPlayingSentenceKey] = useState<string | null>(null);

  // YouTube oynatıcı & canlı kelime senkronizasyon durumları
  const playerRef = useRef<any>(null);
  const scrollViewRef = useRef<any>(null);
  const sentenceYMap = useRef<Record<number, number>>({});
  const syncAnchorRef = useRef<{ videoTime: number; wallMs: number }>({
    videoTime: 0,
    wallMs: 0,
  });
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [activeSentenceIdx, setActiveSentenceIdx] = useState<number>(-1);
  const [activeWordTokenIdx, setActiveWordTokenIdx] = useState<number>(-1);
  const [autoScroll, setAutoScroll] = useState(true);

  // Kelime anlamı modalı (UK/US, IPA, Sözlüğe Ekle)
  const [lookupTarget, setLookupTarget] = useState<{
    word: string;
    contextSentence: string;
    level?: string;
    translation?: string;
    definition?: string;
  } | null>(null);

  const isYouTubeText = !!selectedText?.videoId;

  const sentences = useMemo(
    () => splitIntoSentences(selectedText?.content || ''),
    [selectedText?.content]
  );

  const sentenceTimings = useMemo(
    () => buildSentenceTimings(sentences, selectedText?.segments),
    [sentences, selectedText?.segments]
  );

  const loadData = async () => {
    try {
      const raw = await AsyncStorage.getItem('savedTexts');
      if (raw) {
        setTexts(JSON.parse(raw));
      }

      const token = await AsyncStorage.getItem('userToken');
      if (token) {
        const res = await fetch(`${API_URL}/api/contextual-words/`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.ok) {
          const data = await res.json();
          const map: Record<string, any> = {};
          data.forEach((item: any) => {
            map[item.word.toLowerCase()] = item;
          });
          setSavedWordsMap(map);
        }
      }
    } catch {
      // Sessiz geç
    }
  };

  useFocusEffect(
    useCallback(() => {
      loadData();
      return () => {
        setIsPlaying(false);
        stopNaturalAudio();
      };
    }, [])
  );

  useEffect(() => {
    sentenceYMap.current = {};
    syncAnchorRef.current = { videoTime: 0, wallMs: Date.now() };
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    setActiveSentenceIdx(-1);
    setActiveWordTokenIdx(-1);

    if (!selectedText) return;

    let cancelled = false;
    const allSentences = splitIntoSentences(selectedText.content);

    (async () => {
      try {
        const token = await AsyncStorage.getItem('userToken');
        if (token && allSentences.length > 0) {
          const chunkSize = 40;
          for (let offset = 0; offset < allSentences.length; offset += chunkSize) {
            if (cancelled) break;
            const chunk = allSentences.slice(offset, offset + chunkSize);
            const res = await fetch(`${API_URL}/api/word-lookup/`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${token}`,
              },
              body: JSON.stringify({
                sentences: chunk,
                mode: 'translate_batch',
              }),
            });
            if (res.ok && !cancelled) {
              const data = await res.json();
              const trMap = data.translations || {};
              setSentenceTranslations((prev) => {
                const next = { ...prev };
                chunk.forEach((s, localIdx) => {
                  const key = `${selectedText.id}-${offset + localIdx}`;
                  if (trMap[s]) next[key] = trMap[s];
                });
                return next;
              });
            }
          }
        }
      } catch {
        // Sessiz geç
      }

      if (!selectedText.videoId) {
        for (const sentence of allSentences.slice(0, 5)) {
          if (cancelled) break;
          await prefetchNaturalAudio({
            text: sentence,
            accent: 'en-US',
          });
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [selectedText]);

  useEffect(() => {
    if (!isYouTubeText || !isPlaying) return;

    const syncTimer = setInterval(async () => {
      try {
        const reqStart = Date.now();
        const t = await playerRef.current?.getCurrentTime?.();
        const rttSec = (Date.now() - reqStart) / 2000;
        if (typeof t === 'number' && !Number.isNaN(t)) {
          syncAnchorRef.current = {
            videoTime: t + rttSec,
            wallMs: Date.now(),
          };
          setCurrentTime(t);
        }

        if (duration <= 0) {
          const d = await playerRef.current?.getDuration?.();
          if (typeof d === 'number' && d > 0) setDuration(d);
        }
      } catch {
        // Sessiz geç
      }
    }, 350);

    return () => clearInterval(syncTimer);
  }, [isYouTubeText, isPlaying, duration]);

  useEffect(() => {
    if (!isYouTubeText || !isPlaying) return;

    const tickTimer = setInterval(() => {
      const anchor = syncAnchorRef.current;
      if (anchor.wallMs === 0) return;

      const elapsed = (Date.now() - anchor.wallMs) / 1000;
      const t = anchor.videoTime + elapsed + SYNC_LEAD_SEC;

      let foundSentIdx = -1;
      for (let i = 0; i < sentenceTimings.length; i++) {
        const item = sentenceTimings[i];
        if (item.start == null || item.end == null) continue;
        if (t >= item.start - 0.08 && t <= item.end + 0.08) {
          foundSentIdx = i;
          break;
        }
        if (t >= item.start) {
          foundSentIdx = i;
        }
      }

      let foundWordIdx = -1;
      if (foundSentIdx >= 0) {
        const wtMap = sentenceTimings[foundSentIdx].wordTimings;
        const entries = Object.entries(wtMap);
        for (let k = 0; k < entries.length; k++) {
          const tIdx = Number(entries[k][0]);
          const wt = entries[k][1];
          if (t >= wt.start && t <= wt.end) {
            foundWordIdx = tIdx;
            break;
          }
          if (t >= wt.start) {
            foundWordIdx = tIdx;
          }
        }
      }

      setActiveSentenceIdx((prev) => (prev !== foundSentIdx ? foundSentIdx : prev));
      setActiveWordTokenIdx((prev) => (prev !== foundWordIdx ? foundWordIdx : prev));
    }, 60);

    return () => clearInterval(tickTimer);
  }, [isYouTubeText, isPlaying, sentenceTimings]);

  useEffect(() => {
    if (!isYouTubeText || !autoScroll || activeSentenceIdx < 0) return;
    const targetY = sentenceYMap.current[activeSentenceIdx];
    if (typeof targetY === 'number') {
      scrollViewRef.current?.scrollTo?.({
        y: Math.max(0, targetY - 14),
        animated: true,
      });
    }
  }, [activeSentenceIdx, autoScroll, isYouTubeText]);

  const handleSeekRelative = async (deltaSec: number) => {
    try {
      const current = (await playerRef.current?.getCurrentTime?.()) ?? currentTime;
      const maxDur = duration > 0 ? duration : current + 60;
      const target = Math.max(0, Math.min(maxDur, current + deltaSec));
      playerRef.current?.seekTo?.(target, true);
      syncAnchorRef.current = { videoTime: target, wallMs: Date.now() };
      setCurrentTime(target);
    } catch {
      // Sessiz geç
    }
  };

  const handleRestartVideo = () => {
    playerRef.current?.seekTo?.(0, true);
    syncAnchorRef.current = { videoTime: 0, wallMs: Date.now() };
    setCurrentTime(0);
    setActiveSentenceIdx(0);
    setActiveWordTokenIdx(0);
    setIsPlaying(true);
    scrollViewRef.current?.scrollTo?.({ y: 0, animated: true });
  };

  const handleAddText = async () => {
    if (!newContent.trim()) {
      Alert.alert('Eksik İçerik', 'Lütfen kaydetmek istediğin metni yapıştır.');
      return;
    }

    const title =
      newTitle.trim() ||
      newContent.trim().split(/\s+/).slice(0, 5).join(' ') + '...';

    const newItem: SavedText = {
      id: Date.now().toString(),
      title,
      content: newContent.trim(),
      type: 'text',
      date: new Date().toLocaleDateString('tr-TR'),
    };

    const updated = [newItem, ...texts];
    setTexts(updated);
    await AsyncStorage.setItem('savedTexts', JSON.stringify(updated));
    setNewTitle('');
    setNewContent('');
    setShowAddModal(false);
  };

  const handleDeleteText = (id: string) => {
    Alert.alert('Metni Sil', 'Bu metni kütüphanenden silmek istiyor musun?', [
      { text: 'İptal', style: 'cancel' },
      {
        text: 'Sil',
        style: 'destructive',
        onPress: async () => {
          const updated = texts.filter((t) => t.id !== id);
          setTexts(updated);
          await AsyncStorage.setItem('savedTexts', JSON.stringify(updated));
        },
      },
    ]);
  };

  const handleWordPress = (rawToken: string, contextSentence: string) => {
    const cleaned = rawToken.replace(/[^a-zA-Z'-]/g, '').trim();
    if (!cleaned || cleaned.length < 2) return;

    if (isYouTubeText && isPlaying) {
      setIsPlaying(false);
    }

    const lower = cleaned.toLowerCase();
    const existing = savedWordsMap[lower];

    setLookupTarget({
      word: cleaned,
      contextSentence,
      level: existing?.cefr_level || 'B2',
      translation: existing?.translation || '',
      definition: existing?.definition || '',
    });
  };

  const handleSpeakOrSeekSentence = async (idx: number, sKey: string, sentence: string) => {
    const timing = sentenceTimings[idx];

    if (isYouTubeText && timing && timing.start != null) {
      const targetSec = Math.max(0, timing.start);
      playerRef.current?.seekTo?.(targetSec, true);
      syncAnchorRef.current = { videoTime: targetSec, wallMs: Date.now() };
      setCurrentTime(targetSec);
      setActiveSentenceIdx(idx);
      setActiveWordTokenIdx(0);
      setIsPlaying(true);
      return;
    }

    setPlayingSentenceKey(sKey);
    try {
      await playNaturalAudio({
        text: sentence,
        accent: 'en-US',
      });
    } finally {
      setPlayingSentenceKey(null);
    }
  };

  const handleToggleSentenceTranslation = async (key: string, sentence: string) => {
    const isOpen = !!openSentenceKeys[key];
    if (isOpen) {
      setOpenSentenceKeys((prev) => ({ ...prev, [key]: false }));
      return;
    }

    setOpenSentenceKeys((prev) => ({ ...prev, [key]: true }));
    if (sentenceTranslations[key]) return;

    setLoadingSentenceKeys((prev) => ({ ...prev, [key]: true }));
    try {
      const token = await AsyncStorage.getItem('userToken');
      const res = await fetch(`${API_URL}/api/word-lookup/`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          context: sentence,
          mode: 'translate_sentence',
        }),
      });
      if (res.ok) {
        const data = await res.json();
        setSentenceTranslations((prev) => ({
          ...prev,
          [key]: data.ornek_ceviri || 'Çeviri bulunamadı.',
        }));
      }
    } catch {
      setSentenceTranslations((prev) => ({ ...prev, [key]: 'Çeviri getirilemedi.' }));
    } finally {
      setLoadingSentenceKeys((prev) => ({ ...prev, [key]: false }));
    }
  };

  // OKUMA MODU EKRANI
  if (selectedText) {
    return (
      <ImageBackground source={bgSource} style={styles.backgroundImage}>
        <LinearGradient
          colors={['rgba(26, 11, 46, 0.72)', 'rgba(19, 11, 41, 0.94)', 'rgba(19, 11, 41, 1)']}
          style={styles.overlay}
        >
          <SafeAreaView style={styles.container}>
            <View style={styles.readerHeader}>
              <TouchableOpacity
                onPress={() => {
                  setIsPlaying(false);
                  stopNaturalAudio();
                  setSelectedText(null);
                  setOpenSentenceKeys({});
                }}
                style={styles.iconButton}
              >
                <Ionicons name="arrow-back" size={22} color="#C4B5FD" />
              </TouchableOpacity>

              <Text style={styles.readerTitle} numberOfLines={1}>
                {selectedText.title}
              </Text>

              <View style={styles.fontControls}>
                <TouchableOpacity
                  onPress={() => setFontSize((s) => Math.max(14, s - 2))}
                  style={styles.fontBtn}
                >
                  <Text style={styles.fontBtnText}>A-</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => setFontSize((s) => Math.min(24, s + 2))}
                  style={styles.fontBtn}
                >
                  <Text style={styles.fontBtnText}>A+</Text>
                </TouchableOpacity>
              </View>
            </View>

            {isYouTubeText && selectedText.videoId ? (
              <View style={styles.youtubeWrapper}>
                <View style={styles.youtubeFrame}>
                  <YoutubePlayerView
                    ref={playerRef}
                    height={196}
                    play={isPlaying}
                    videoId={selectedText.videoId}
                    webViewProps={{
                      mediaPlaybackRequiresUserAction: false,
                      allowsInlineMediaPlayback: true,
                      sharedCookiesEnabled: true,
                      thirdPartyCookiesEnabled: true,
                    }}
                    webViewStyle={{ opacity: 0.99 }}
                    initialPlayerParams={{
                      controls: true,
                      modestbranding: true,
                      rel: false,
                    }}
                    onReady={() => {
                      playerRef.current
                        ?.getDuration?.()
                        .then((d: number) => {
                          if (typeof d === 'number' && d > 0) setDuration(d);
                        })
                        .catch(() => {});
                    }}
                    onChangeState={(state: string) => {
                      if (state === 'playing') {
                        playerRef.current
                          ?.getCurrentTime?.()
                          .then((t: number) => {
                            if (typeof t === 'number' && !Number.isNaN(t)) {
                              syncAnchorRef.current = { videoTime: t, wallMs: Date.now() };
                              setCurrentTime(t);
                            }
                          })
                          .catch(() => {});
                        setIsPlaying(true);
                      } else if (state === 'paused' || state === 'ended') {
                        setIsPlaying(false);
                      }
                    }}
                  />
                </View>

                <BlurView intensity={45} tint="dark" style={styles.controlBar}>
                  <TouchableOpacity
                    style={styles.ctrlBtn}
                    onPress={handleRestartVideo}
                    activeOpacity={0.75}
                  >
                    <Ionicons name="play-skip-back" size={17} color="#E2E8F0" />
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.ctrlBtn}
                    onPress={() => handleSeekRelative(-5)}
                    activeOpacity={0.75}
                  >
                    <Ionicons name="play-back" size={16} color="#E2E8F0" />
                    <Text style={styles.ctrlSubText}>5s</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.playPauseBtn}
                    onPress={() => {
                      setIsPlaying((prev) => {
                        const next = !prev;
                        if (next) {
                          syncAnchorRef.current = {
                            videoTime: currentTime,
                            wallMs: Date.now(),
                          };
                        }
                        return next;
                      });
                    }}
                    activeOpacity={0.8}
                  >
                    <Ionicons
                      name={isPlaying ? 'pause' : 'play'}
                      size={20}
                      color="#130B29"
                    />
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.ctrlBtn}
                    onPress={() => handleSeekRelative(5)}
                    activeOpacity={0.75}
                  >
                    <Ionicons name="play-forward" size={16} color="#E2E8F0" />
                    <Text style={styles.ctrlSubText}>5s</Text>
                  </TouchableOpacity>

                  <Text style={styles.timeText}>
                    {formatSeconds(currentTime)}
                    {duration > 0 ? ` / ${formatSeconds(duration)}` : ''}
                  </Text>

                  <TouchableOpacity
                    style={[
                      styles.autoScrollBtn,
                      autoScroll && styles.autoScrollBtnActive,
                    ]}
                    onPress={() => setAutoScroll((prev) => !prev)}
                    activeOpacity={0.75}
                  >
                    <Ionicons
                      name="locate"
                      size={15}
                      color={autoScroll ? '#130B29' : '#94A3B8'}
                    />
                  </TouchableOpacity>
                </BlurView>
              </View>
            ) : null}

            <View style={styles.readerHintBar}>
              <Ionicons name="hand-left-outline" size={14} color="#FEF08A" />
              <Text style={styles.readerHintText}>
                {isYouTubeText
                  ? 'Cümledeki oynat ikonuna dokunup o ana atla • Kelimeye dokunup anlamını gör'
                  : 'Kelimeye dokunup anlamını gör • Alttan cümle çevirisini aç'}
              </Text>
            </View>

            <ScrollView
              ref={scrollViewRef}
              contentContainerStyle={styles.readerScroll}
              showsVerticalScrollIndicator={false}
            >
              {sentences.map((sentence, idx) => {
                const sKey = `${selectedText.id}-${idx}`;
                const isTrOpen = !!openSentenceKeys[sKey];
                const isTrLoading = !!loadingSentenceKeys[sKey];
                const isPlayingEdge = playingSentenceKey === sKey;
                const isActiveSentence = isYouTubeText && activeSentenceIdx === idx;
                const tokens = sentence.split(/(\s+)/);

                return (
                  <View
                    key={sKey}
                    onLayout={(e) => {
                      sentenceYMap.current[idx] = e.nativeEvent.layout.y;
                    }}
                  >
                    <BlurView
                      intensity={isActiveSentence ? 52 : 40}
                      tint="dark"
                      style={[
                        styles.sentenceCard,
                        isActiveSentence && styles.sentenceCardActive,
                      ]}
                    >
                      <View style={styles.sentenceTopRow}>
                        <Text
                          style={[
                            styles.readerText,
                            { fontSize, lineHeight: fontSize * 1.65, flex: 1 },
                          ]}
                        >
                          {tokens.map((token, tIdx) => {
                            if (/^\s+$/.test(token)) {
                              return token;
                            }
                            const clean = token.replace(/[^a-zA-Z'-]/g, '').toLowerCase();
                            const isSaved = !!savedWordsMap[clean];
                            const isSpokenWord =
                              isActiveSentence && activeWordTokenIdx === tIdx;

                            return (
                              <Text
                                key={`${sKey}-${tIdx}`}
                                onPress={() => handleWordPress(token, sentence)}
                                style={[
                                  isSaved && styles.highlightedWord,
                                  isSpokenWord && styles.spokenWord,
                                ]}
                              >
                                {token}
                              </Text>
                            );
                          })}
                        </Text>

                        <TouchableOpacity
                          style={[
                            styles.sentenceSpeakBtn,
                            isActiveSentence && styles.sentenceSpeakBtnActive,
                          ]}
                          onPress={() => handleSpeakOrSeekSentence(idx, sKey, sentence)}
                          disabled={isPlayingEdge}
                          activeOpacity={0.7}
                        >
                          {isPlayingEdge ? (
                            <ActivityIndicator
                              size="small"
                              color="#FEF08A"
                              style={{ transform: [{ scale: 0.75 }] }}
                            />
                          ) : (
                            <Ionicons
                              name={isYouTubeText ? 'play' : 'volume-medium'}
                              size={17}
                              color={isActiveSentence ? '#2DD4BF' : '#FEF08A'}
                            />
                          )}
                        </TouchableOpacity>
                      </View>

                      <View style={styles.trSection}>
                        <TouchableOpacity
                          style={styles.trToggleBtn}
                          onPress={() => handleToggleSentenceTranslation(sKey, sentence)}
                          activeOpacity={0.75}
                        >
                          <Ionicons
                            name={isTrOpen ? 'eye-off-outline' : 'language-outline'}
                            size={13}
                            color="#C4B5FD"
                          />
                          <Text style={styles.trToggleText}>
                            {isTrOpen ? 'Türkçe Çeviriyi Gizle' : 'Türkçe Çeviri'}
                          </Text>
                          <Ionicons
                            name={isTrOpen ? 'chevron-up' : 'chevron-down'}
                            size={13}
                            color="#C4B5FD"
                          />
                        </TouchableOpacity>

                        {isTrOpen ? (
                          isTrLoading ? (
                            <ActivityIndicator
                              size="small"
                              color="#FEF08A"
                              style={{ marginTop: 8, alignSelf: 'flex-start' }}
                            />
                          ) : (
                            <Text style={styles.sentenceTrText}>
                              {sentenceTranslations[sKey] || 'Çeviri bulunamadı.'}
                            </Text>
                          )
                        ) : null}
                      </View>
                    </BlurView>
                  </View>
                );
              })}
            </ScrollView>

            <WordLookupModal
              visible={!!lookupTarget}
              word={lookupTarget?.word || ''}
              contextSentence={lookupTarget?.contextSentence || ''}
              initialLevel={lookupTarget?.level || 'B2'}
              initialTranslation={lookupTarget?.translation || ''}
              initialDefinition={lookupTarget?.definition || ''}
              onClose={() => setLookupTarget(null)}
              onWordSaved={() => {
                if (lookupTarget?.word) {
                  const key = lookupTarget.word.toLowerCase();
                  setSavedWordsMap((prev) => ({
                    ...prev,
                    [key]: { word: lookupTarget.word },
                  }));
                }
              }}
            />
          </SafeAreaView>
        </LinearGradient>
      </ImageBackground>
    );
  }

  // METİNLERİM LİSTE EKRANI
  return (
    <ImageBackground source={bgSource} style={styles.backgroundImage}>
      <LinearGradient
        colors={['rgba(26, 11, 46, 0.6)', 'rgba(26, 11, 46, 0.9)', 'rgba(26, 11, 46, 1)']}
        style={styles.overlay}
      >
        <SafeAreaView style={styles.container}>
          <View style={styles.header}>
            <View style={styles.iconButtonPlaceholder} />
            <Text style={styles.title}>Metinlerim</Text>
            <TouchableOpacity
              style={styles.addHeaderBtn}
              onPress={() => setShowAddModal(true)}
            >
              <Ionicons name="add" size={22} color="#1E1B4B" />
            </TouchableOpacity>
          </View>

          {texts.length === 0 ? (
            <View style={styles.centerState}>
              <Ionicons name="document-text-outline" size={56} color="#C4B5FD" />
              <Text style={styles.stateTitle}>Henüz Kayıtlı Metin Yok</Text>
              <Text style={styles.stateSubtitle}>
                Ana sayfada analiz ettiğin metinler burada otomatik birikir veya sağ üstteki "+" ile yeni metin ekleyebilirsin.
              </Text>
            </View>
          ) : (
            <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
              {texts.map((item) => (
                <TouchableOpacity
                  key={item.id}
                  activeOpacity={0.85}
                  onPress={() => setSelectedText(item)}
                >
                  <BlurView intensity={35} tint="dark" style={styles.textCard}>
                    <View style={styles.textCardHeader}>
                      <View style={styles.textTitleRow}>
                        <Ionicons
                          name={item.videoId ? 'logo-youtube' : item.type === 'link' ? 'link' : 'document-text'}
                          size={18}
                          color={item.videoId ? '#2DD4BF' : '#FEF08A'}
                        />
                        <Text style={styles.textTitle} numberOfLines={1}>
                          {item.title}
                        </Text>
                      </View>
                      <TouchableOpacity
                        onPress={() => handleDeleteText(item.id)}
                        style={styles.deleteBtn}
                      >
                        <Ionicons name="trash-outline" size={18} color="#F43F5E" />
                      </TouchableOpacity>
                    </View>

                    <Text style={styles.textPreview} numberOfLines={3}>
                      {item.content}
                    </Text>

                    <View style={styles.textFooter}>
                      <Text style={styles.textDate}>{item.date}</Text>
                      <View style={styles.readPill}>
                        <Text style={styles.readPillText}>
                          {item.videoId ? 'İzle & Oku' : 'Oku'}
                        </Text>
                        <Ionicons name="chevron-forward" size={14} color="#FEF08A" />
                      </View>
                    </View>
                  </BlurView>
                </TouchableOpacity>
              ))}
            </ScrollView>
          )}

          {/* YENİ METİN EKLEME MODALI */}
          <Modal visible={showAddModal} transparent animationType="slide">
            <View style={styles.modalBackdrop}>
              <BlurView intensity={65} tint="dark" style={styles.lookupCard}>
                <View style={styles.lookupHeader}>
                  <Text style={styles.lookupWordTitle}>Yeni Metin Ekle</Text>
                  <TouchableOpacity onPress={() => setShowAddModal(false)}>
                    <Ionicons name="close" size={24} color="#C4B5FD" />
                  </TouchableOpacity>
                </View>

                <TextInput
                  style={styles.input}
                  placeholder="Başlık (isteğe bağlı)..."
                  placeholderTextColor="#94A3B8"
                  value={newTitle}
                  onChangeText={setNewTitle}
                />

                <TextInput
                  style={[styles.input, { height: 140, textAlignVertical: 'top', marginTop: 12 }]}
                  placeholder="Okumak istediğin İngilizce metni buraya yapıştır..."
                  placeholderTextColor="#94A3B8"
                  multiline
                  value={newContent}
                  onChangeText={setNewContent}
                />

                <TouchableOpacity style={styles.addWordBtn} onPress={handleAddText}>
                  <Ionicons name="bookmark-outline" size={20} color="#1E1B4B" />
                  <Text style={styles.addWordBtnText}>Metinlerime Kaydet</Text>
                </TouchableOpacity>
              </BlurView>
            </View>
          </Modal>
        </SafeAreaView>
      </LinearGradient>
    </ImageBackground>
  );
}

const styles = StyleSheet.create({
  backgroundImage: { flex: 1, width: '100%', height: '100%' },
  overlay: { flex: 1 },
  container: { flex: 1, paddingTop: Platform.OS === 'android' ? 36 : 8 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 12,
  },
  iconButtonPlaceholder: { width: 38 },
  title: { fontSize: 20, fontWeight: 'bold', color: '#FDF4FF', letterSpacing: 0.3 },
  addHeaderBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: '#FEF08A',
    alignItems: 'center',
    justifyContent: 'center',
  },
  centerState: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32 },
  stateTitle: { fontSize: 20, fontWeight: 'bold', color: '#FDF4FF', marginTop: 14, marginBottom: 8 },
  stateSubtitle: { fontSize: 14, color: '#C4B5FD', textAlign: 'center', lineHeight: 21 },
  scroll: { paddingHorizontal: 20, paddingBottom: 28 },

  textCard: {
    backgroundColor: 'rgba(30, 15, 50, 0.45)',
    padding: 18,
    borderRadius: 22,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: 'rgba(254, 240, 138, 0.22)',
    overflow: 'hidden',
  },
  textCardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  textTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1, paddingRight: 10 },
  textTitle: { color: '#FDF4FF', fontSize: 17, fontWeight: 'bold', flex: 1 },
  deleteBtn: { backgroundColor: 'rgba(244, 63, 94, 0.12)', padding: 7, borderRadius: 10 },
  textPreview: { color: '#C4B5FD', fontSize: 14, lineHeight: 20, marginBottom: 14 },
  textFooter: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  textDate: { color: '#94A3B8', fontSize: 12 },
  readPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(254, 240, 138, 0.14)',
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 10,
  },
  readPillText: { color: '#FEF08A', fontSize: 13, fontWeight: 'bold' },

  // READER MODE
  readerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 10,
    gap: 10,
  },
  iconButton: { padding: 8, backgroundColor: 'rgba(255,255,255,0.08)', borderRadius: 12 },
  readerTitle: { flex: 1, color: '#FDF4FF', fontSize: 18, fontWeight: 'bold' },
  fontControls: { flexDirection: 'row', gap: 6 },
  fontBtn: {
    backgroundColor: 'rgba(254, 240, 138, 0.14)',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'rgba(254, 240, 138, 0.3)',
  },
  fontBtnText: { color: '#FEF08A', fontSize: 13, fontWeight: 'bold' },

  // YOUTUBE PLAYER + CONTROLS
  youtubeWrapper: {
    paddingHorizontal: 18,
    marginBottom: 10,
  },
  youtubeFrame: {
    borderRadius: 18,
    overflow: 'hidden',
    borderWidth: 1.5,
    borderColor: 'rgba(45, 212, 191, 0.45)',
    backgroundColor: '#000',
  },
  controlBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 16,
    backgroundColor: 'rgba(30, 15, 50, 0.65)',
    borderWidth: 1,
    borderColor: 'rgba(196, 181, 253, 0.25)',
    overflow: 'hidden',
  },
  ctrlBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
  },
  ctrlSubText: { color: '#CBD5E1', fontSize: 11, fontWeight: '700' },
  playPauseBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#2DD4BF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  timeText: {
    color: '#E2E8F0',
    fontSize: 12,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  autoScrollBtn: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  autoScrollBtnActive: {
    backgroundColor: '#2DD4BF',
  },

  readerHintBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 18,
    marginBottom: 10,
  },
  readerHintText: { color: '#C4B5FD', fontSize: 12, textAlign: 'center' },
  readerScroll: { paddingHorizontal: 18, paddingBottom: 32, gap: 12 },
  sentenceCard: {
    backgroundColor: 'rgba(30, 15, 50, 0.55)',
    padding: 18,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: 'rgba(254, 240, 138, 0.22)',
    overflow: 'hidden',
  },
  sentenceCardActive: {
    backgroundColor: 'rgba(45, 212, 191, 0.09)',
    borderWidth: 1.5,
    borderColor: 'rgba(45, 212, 191, 0.55)',
  },
  sentenceTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  sentenceSpeakBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    padding: 7,
    borderRadius: 50,
    marginTop: 2,
  },
  sentenceSpeakBtnActive: {
    backgroundColor: 'rgba(45, 212, 191, 0.2)',
    borderWidth: 1,
    borderColor: 'rgba(45, 212, 191, 0.5)',
  },
  readerText: { color: '#F8FAFC', letterSpacing: 0.2 },
  highlightedWord: {
    color: '#FEF08A',
    fontWeight: 'bold',
    textDecorationLine: 'underline',
  },
  spokenWord: {
    color: '#2DD4BF',
    fontWeight: 'bold',
  },
  trSection: {
    marginTop: 10,
    borderTopWidth: 1,
    borderTopColor: 'rgba(196, 181, 253, 0.16)',
    paddingTop: 8,
  },
  trToggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 5,
    backgroundColor: 'rgba(196, 181, 253, 0.12)',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 8,
  },
  trToggleText: { color: '#DDD6FE', fontSize: 11, fontWeight: '600' },
  sentenceTrText: {
    color: '#FEF08A',
    fontSize: 14,
    fontStyle: 'italic',
    lineHeight: 20,
    marginTop: 8,
  },

  // MODALS
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
    justifyContent: 'flex-end',
    padding: 16,
  },
  lookupCard: {
    backgroundColor: 'rgba(26, 11, 46, 0.96)',
    borderRadius: 28,
    padding: 22,
    borderWidth: 1.5,
    borderColor: 'rgba(254, 240, 138, 0.35)',
    overflow: 'hidden',
  },
  lookupHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },
  lookupWordTitle: { color: '#FDF4FF', fontSize: 22, fontWeight: 'bold', textTransform: 'capitalize' },
  addWordBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#FEF08A',
    paddingVertical: 14,
    borderRadius: 14,
    marginTop: 14,
  },
  addWordBtnText: { color: '#1E1B4B', fontSize: 15, fontWeight: 'bold' },
  input: {
    backgroundColor: 'rgba(0, 0, 0, 0.35)',
    borderRadius: 14,
    padding: 14,
    color: '#FDF4FF',
    fontSize: 15,
    borderWidth: 1,
    borderColor: 'rgba(167, 139, 250, 0.35)',
  },
});