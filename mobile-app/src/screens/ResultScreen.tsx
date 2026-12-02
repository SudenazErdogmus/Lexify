import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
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
  BackHandler,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import { useEvent, useEventListener } from 'expo';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useIsFocused } from '@react-navigation/native';
import {
  type UniversalVideoData,
  normalizeVocabularyPhrase,
  splitVideoSentences,
} from '../utils/universalVideoPlayer';
import { createAccountStorage } from '../utils/accountStorage';
import WordLookupModal from '../components/WordLookupModal';
import LexifyAlertModal, { LexifyAlertVariant } from '../components/LexifyAlertModal';
import {
  playNaturalAudio,
  stopNaturalAudio,
  prefetchNaturalAudio,
} from '../utils/audioPlayer';

const API_URL = 'http://127.0.0.1:8000';
const bgSource = require('../../assets/login-bg.jpeg');

type EntryCategory = 'word' | 'phrasal_verb' | 'idiom';
type ActiveView = 'hub' | EntryCategory;

const PHRASAL_PARTICLES = new Set([
  'up', 'down', 'in', 'out', 'on', 'off', 'away', 'back', 'over',
  'through', 'around', 'about', 'into', 'onto', 'after', 'for',
  'with', 'by', 'across', 'along', 'apart', 'aside', 'forward',
  'together', 'under', 'without',
]);

interface WordItem {
  kelime: string;
  kategori?: string;
  seviye?: string;
  tur?: string;
  fonetik?: string;
  turkce_ceviri: string;
  ingilizce_tanim: string;
  ornek_cumle?: string;
  ornek_ceviri?: string;
  baglam: string;
  baglam_ceviri?: string;
  source_video_id?: string | null;
  clip_start?: number | null;
  clip_end?: number | null;
  seviye_tahmini?: boolean;
  universalClip?: { start: number; end: number };
}

interface CustomAlertState {
  visible: boolean;
  title: string;
  message: string;
  variant?: LexifyAlertVariant;
  icon?: keyof typeof Ionicons.glyphMap;
  confirmText?: string;
  cancelText?: string;
  confirmDestructive?: boolean;
  onConfirm: () => void;
  onCancel?: () => void;
}

function classifyResultItem(item: WordItem): EntryCategory {
  const rawCat = (item.kategori || '').trim().toLowerCase();
  if (rawCat === 'phrasal_verb' || rawCat === 'phrasal verb' || rawCat === 'phrasal') {
    return 'phrasal_verb';
  }
  if (rawCat === 'idiom' || rawCat === 'deyim' || rawCat === 'idioms') {
    return 'idiom';
  }
  if (rawCat === 'word' || rawCat === 'kelime') {
    return 'word';
  }

  const rawTur = (item.tur || '').trim().toLowerCase();
  if (rawTur.includes('phrasal')) return 'phrasal_verb';
  if (rawTur.includes('deyim') || rawTur.includes('idiom')) return 'idiom';

  const tokens = (item.kelime || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length <= 1) return 'word';
  if (tokens.length >= 2 && tokens.length <= 3 && PHRASAL_PARTICLES.has(tokens[1])) {
    return 'phrasal_verb';
  }
  return 'idiom';
}

const CATEGORY_CONFIG: {
  key: EntryCategory;
  title: string;
  subtitle: string;
  icon: keyof typeof Ionicons.glyphMap;
  accent: string;
  iconBg: string;
  borderColor: string;
}[] = [
  {
    key: 'word',
    title: 'Kelimeler',
    subtitle: 'Seviyenin üzerindeki tekil İngilizce kelimeler',
    icon: 'book-outline',
    accent: '#FEF08A',
    iconBg: 'rgba(254, 240, 138, 0.16)',
    borderColor: 'rgba(254, 240, 138, 0.36)',
  },
  {
    key: 'phrasal_verb',
    title: 'Phrasal Verbs',
    subtitle: 'Metinde geçen fiil + edat birleşimleri',
    icon: 'git-merge-outline',
    accent: '#2DD4BF',
    iconBg: 'rgba(45, 212, 191, 0.16)',
    borderColor: 'rgba(45, 212, 191, 0.36)',
  },
  {
    key: 'idiom',
    title: 'Deyimler (Idioms)',
    subtitle: 'Günlük İngilizce deyimler ve kalıp ifadeler',
    icon: 'sparkles-outline',
    accent: '#F472B6',
    iconBg: 'rgba(244, 114, 182, 0.16)',
    borderColor: 'rgba(244, 114, 182, 0.36)',
  },
];

type UniversalClip = { key: string; url: string; start: number; end: number };

// Only mounted when the user requests original web video context audio.
function UniversalContextPlayback({ clip, onFinish }: {
  clip: UniversalClip;
  onFinish: (key: string, failed?: boolean) => void;
}) {
  const started = useRef(false);
  const entered = useRef(false);
  const finished = useRef(false);
  const player = useVideoPlayer(clip.url, instance => {
    instance.loop = false;
    instance.muted = false;
    instance.volume = 1;
    instance.timeUpdateEventInterval = 0.05;
    instance.staysActiveInBackground = false;
  });
  const { status } = useEvent(player, 'statusChange', { status: player.status });
  const finish = useCallback((failed = false) => {
    if (finished.current) return;
    finished.current = true;
    player.pause();
    onFinish(clip.key, failed);
  }, [player, clip.key, onFinish]);

  useEffect(() => {
    if (status === 'error') {
      finish(true);
    } else if (status === 'readyToPlay' && !started.current) {
      started.current = true;
      player.currentTime = clip.start;
      player.play();
    }
  }, [status, player, clip.start, finish]);

  useEffect(() => {
    const timeout = setTimeout(() => {
      if (!entered.current) finish(true);
    }, 20000);
    return () => clearTimeout(timeout);
  }, [finish]);

  useEventListener(player, 'timeUpdate', ({ currentTime }) => {
    if (finished.current || !started.current) return;
    if (!entered.current) {
      if (currentTime >= clip.start - 0.15 && currentTime < clip.end) {
        entered.current = true;
      } else {
        return;
      }
    }
    if (currentTime >= clip.end) finish();
  });
  useEventListener(player, 'playToEnd', () => finish(!entered.current));

  // A tiny attached view also supports platforms that need a video surface.
  // It is not an extra player interface and has no interactive controls.
  return <View pointerEvents="none" style={{ position: 'absolute', width: 1, height: 1, opacity: 0 }}>
    <VideoView player={player} nativeControls={false} style={{ width: 1, height: 1 }} />
  </View>;
}

function getUniversalContextClip(item: WordItem, videoData: UniversalVideoData) {
  const context = normalizeVocabularyPhrase(item.baglam || '');
  if (!context) return undefined;
  const segments = splitVideoSentences(videoData.segments || []);
  const segment = segments.find(s => normalizeVocabularyPhrase(s.text) === context);
  if (!segment || !Number.isFinite(segment.start) || !Number.isFinite(segment.end) ||
      segment.start < 0 || segment.end <= segment.start) return undefined;
  return { start: segment.start, end: segment.end };
}

export default function ResultScreen({ route, navigation }: any) {
  const AsyncStorage = React.useMemo(() => createAccountStorage(), []);

  const { contentType, content, videoData: routeVideoData } = route?.params || {};
  const isUniversalVideo = contentType === 'universal_video';
  const videoData = isUniversalVideo ? routeVideoData as UniversalVideoData | undefined : undefined;
  const isFocused = useIsFocused();
  const [universalClip, setUniversalClip] = useState<UniversalClip | null>(null);
  const universalClipRef = useRef<UniversalClip | null>(null);
  const audioGeneration = useRef(0);
  const [words, setWords] = useState<WordItem[]>([]);
  const [activeView, setActiveView] = useState<ActiveView>('hub');
  const [saved, setSaved] = useState<string[]>([]);
  const [savingWord, setSavingWord] = useState<string | null>(null);
  const [loadingExampleWord, setLoadingExampleWord] = useState<string | null>(null);
  const [loadingContextKey, setLoadingContextKey] = useState<string | null>(null);
  const [playingAudioKey, setPlayingAudioKey] = useState<string | null>(null);
  const [isSavingAll, setIsSavingAll] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [expandedExamples, setExpandedExamples] = useState<Record<string, boolean>>({});
  const [expandedContexts, setExpandedContexts] = useState<Record<string, boolean>>({});
  const [lookupTarget, setLookupTarget] = useState<{
    word: string;
    contextSentence: string;
  } | null>(null);

  const [alertState, setAlertState] = useState<CustomAlertState>({
    visible: false,
    title: '',
    message: '',
    onConfirm: () => {},
  });

  const closeAlert = useCallback(() => {
    setAlertState((prev) => ({ ...prev, visible: false }));
  }, []);

  const showAlert = useCallback(
    (config: Omit<CustomAlertState, 'visible'>) => {
      setAlertState({
        ...config,
        visible: true,
        onConfirm: () => {
          closeAlert();
          config.onConfirm();
        },
        onCancel: () => {
          closeAlert();
          config.onCancel?.();
        },
      });
    },
    [closeAlert]
  );

  const stopUniversalContext = useCallback(() => {
    audioGeneration.current += 1;
    universalClipRef.current = null;
    setUniversalClip(null);
    setPlayingAudioKey(null);
  }, []);

  const finishUniversalContext = useCallback((key: string, failed = false) => {
    if (universalClipRef.current?.key !== key) return;
    stopUniversalContext();
    if (failed) showAlert({
      title: 'Video Sesi Oynatılamadı',
      message: 'Orijinal bağlam sesi açılamadı. Kaynak bağlantısını kontrol et.',
      variant: 'info',
      confirmText: 'Tamam',
      onConfirm: () => {},
    });
  }, [stopUniversalContext, showAlert]);

  useEffect(() => {
    if (isUniversalVideo && !isFocused) {
      stopUniversalContext();
      stopNaturalAudio();
    }
  }, [isUniversalVideo, isFocused, stopUniversalContext]);

  useEffect(() => {
    if (isUniversalVideo && lookupTarget) {
      stopUniversalContext();
      stopNaturalAudio();
    }
  }, [isUniversalVideo, lookupTarget, stopUniversalContext]);

  useEffect(() => {
    analyzeContent();
    return () => {
      stopNaturalAudio();
    };
  }, []);

  // İlk 8 kaydın US/UK ve bağlam seslerini arka planda telefona ön-indir
  useEffect(() => {
    if (!words.length) return;
    let cancelled = false;

    (async () => {
      const topWords = words.slice(0, 8);
      for (const item of topWords) {
        if (cancelled) break;
        await Promise.all([
          prefetchNaturalAudio({ text: item.kelime, accent: 'en-US' }),
          prefetchNaturalAudio({ text: item.kelime, accent: 'en-GB' }),
        ]);
        if (cancelled) break;
        if (item.baglam && !isUniversalVideo) {
          await prefetchNaturalAudio({
            text: item.baglam,
            accent: 'en-US',
            videoId: item.source_video_id || null,
            startSec: item.clip_start ?? null,
            endSec: item.clip_end ?? null,
          });
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [words.length, isUniversalVideo]);

  const categorized = useMemo(() => {
    const map: Record<EntryCategory, WordItem[]> = {
      word: [],
      phrasal_verb: [],
      idiom: [],
    };
    for (const item of words) {
      map[classifyResultItem(item)].push(item);
    }
    return map;
  }, [words]);

  const allSaved = words.length > 0 && saved.length === words.length;

  const handleExitAttempt = useCallback(() => {
    if (alertState.visible) {
      closeAlert();
      return;
    }

    if (isUniversalVideo) stopUniversalContext();

    // Kategori ekranındaysak uyarısız 3 butonlu Analiz Sonucu ekranına dön
    if (activeView !== 'hub') {
      stopNaturalAudio();
      setActiveView('hub');
      return;
    }

    // Yükleniyorsa, hata varsa, sonuç yoksa veya hepsi eklendiyse direkt çık
    if (isLoading || !!errorMessage || words.length === 0 || allSaved) {
      stopNaturalAudio();
      navigation.goBack();
      return;
    }

    const remainingCount = words.length - saved.length;
    showAlert({
      title: 'Analiz Ekranından Çık',
      message: `Henüz sözlüğüne eklemediğin ${remainingCount} ifade var. Tüm bilmediğin kelimeleri, phrasal verb ve deyimleri sözlüğüne eklediğinden emin misin?\n\nBu analiz ekranına tekrar dönülemez.`,
      variant: 'warning',
      icon: 'bookmark-outline',
      cancelText: 'Hayır, Kal',
      confirmText: 'Evet, Çık',
      confirmDestructive: true,
      onConfirm: () => {
        stopNaturalAudio();
        navigation.goBack();
      },
    });
  }, [
    alertState.visible,
    closeAlert,
    activeView,
    isLoading,
    errorMessage,
    words.length,
    saved.length,
    allSaved,
    navigation,
    showAlert,
    isUniversalVideo,
    stopUniversalContext,
  ]);

  // Android fiziksel geri tuşunu da aynı mantığa bağla
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      handleExitAttempt();
      return true;
    });
    return () => sub.remove();
  }, [handleExitAttempt]);

  const toggleExampleTranslation = (key: string) => {
    setExpandedExamples((prev) => ({
      ...prev,
      [key]: !prev[key],
    }));
  };

  const toggleContextTranslation = async (item: WordItem, key: string) => {
    const isOpen = !!expandedContexts[key];
    if (isOpen) {
      setExpandedContexts((prev) => ({ ...prev, [key]: false }));
      return;
    }

    setExpandedContexts((prev) => ({ ...prev, [key]: true }));
    if (item.baglam_ceviri || !item.baglam) return;

    setLoadingContextKey(key);
    try {
      const token = await AsyncStorage.getItem('userToken');
      const response = await fetch(`${API_URL}/api/word-lookup/`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          word: item.kelime,
          context: item.baglam,
          mode: 'translate_sentence',
        }),
      });

      const data = await response.json();
      if (response.ok && data.ornek_ceviri) {
        setWords((prev) =>
          prev.map((w) =>
            w.kelime === item.kelime && w.baglam === item.baglam
              ? { ...w, baglam_ceviri: data.ornek_ceviri }
              : w
          )
        );
      }
    } catch {
      // Sessiz geç
    } finally {
      setLoadingContextKey(null);
    }
  };

  const handleSentenceWordTap = (rawToken: string, contextSentence: string) => {
    const cleanWord = rawToken.replace(/[^a-zA-Z'-]/g, '').toLowerCase();
    if (!cleanWord || cleanWord.length < 2) return;
    setLookupTarget({ word: cleanWord, contextSentence });
  };

  const speakText = async (
    text: string,
    accent: 'en-US' | 'en-GB' = 'en-US',
    key?: string,
    videoId?: string | null,
    startSec?: number | null,
    endSec?: number | null
  ) => {
    if (isUniversalVideo) {
      stopUniversalContext();
      stopNaturalAudio();
    }
    const generation = audioGeneration.current;
    if (key) setPlayingAudioKey(key);
    try {
      await playNaturalAudio({
        text,
        accent,
        videoId: videoId || null,
        startSec: startSec ?? null,
        endSec: endSec ?? null,
      });
    } finally {
      if (key && (!isUniversalVideo || generation === audioGeneration.current)) {
        setPlayingAudioKey(null);
      }
    }
  };

  const speakContext = (item: WordItem, key: string) => {
    if (!isUniversalVideo) {
      void speakText(item.baglam, 'en-US', key, item.source_video_id, item.clip_start, item.clip_end);
      return;
    }
    if (universalClipRef.current?.key === key) {
      stopUniversalContext();
      return;
    }
    stopUniversalContext();
    stopNaturalAudio();
    if (!videoData?.video_url || !item.universalClip) {
      showAlert({
        title: 'Orijinal Ses Bulunamadı',
        message: 'Bu bağlamın video zaman aralığı eşleştirilemedi.',
        variant: 'info', confirmText: 'Tamam', onConfirm: () => {},
      });
      return;
    }
    const clip = { key, url: videoData.video_url, ...item.universalClip };
    universalClipRef.current = clip;
    setPlayingAudioKey(key);
    setUniversalClip(clip);
  };

  const generateExampleForWord = async (item: WordItem) => {
    setLoadingExampleWord(item.kelime);
    try {
      const token = await AsyncStorage.getItem('userToken');
      const response = await fetch(`${API_URL}/api/word-lookup/`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          word: item.kelime,
          context: item.baglam,
          mode: 'example',
        }),
      });

      const data = await response.json();
      if (response.ok && data.ornek_cumle) {
        setWords((prev) =>
          prev.map((w) =>
            w.kelime === item.kelime && w.baglam === item.baglam
              ? {
                  ...w,
                  ornek_cumle: data.ornek_cumle,
                  ornek_ceviri: data.ornek_ceviri || '',
                }
              : w
          )
        );
      } else {
        showAlert({
          title: 'Örnek Üretilemedi',
          message: 'Bağlama özel örnek cümle şu an oluşturulamadı. Ollama servisinin açık olduğundan emin ol.',
          variant: 'info',
          confirmText: 'Tamam',
          onConfirm: () => {},
        });
      }
    } catch {
      showAlert({
        title: 'Bağlantı Hatası',
        message: 'Sunucuya ulaşılamadı. Bağlantını kontrol edip tekrar dene.',
        variant: 'danger',
        confirmText: 'Tamam',
        onConfirm: () => {},
      });
    } finally {
      setLoadingExampleWord(null);
    }
  };

  const analyzeContent = async () => {
    setIsLoading(true);
    setErrorMessage(null);

    try {
      const token = await AsyncStorage.getItem('userToken');
      const level = (await AsyncStorage.getItem('userLevel')) || 'B1';

      // The universal API already analyzed the video and saved it to Metinlerim.
      // Never send the URL back through the existing article/YouTube analyzer.
      if (isUniversalVideo) {
        if (!videoData?.video_url || !videoData.basarili) {
          setErrorMessage('Video analiz verisi bulunamadı.');
          return;
        }
        if (videoData.language_analysis_success !== true) {
          setErrorMessage(videoData.language_analysis_error || 'Bu video için dil analizi bulunmuyor. Videoyu yeniden analiz et.');
          return;
        }
        const savedRes = await fetch(`${API_URL}/api/contextual-words/`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!savedRes.ok) {
          setErrorMessage('Sözlüğündeki mevcut ifadeler kontrol edilemedi.');
          return;
        }
        const savedList = await savedRes.json();
        if (!Array.isArray(savedList)) throw new Error('Sözlük verisi geçersiz.');
        const existingWords = new Set(savedList.map((w: any) => normalizeVocabularyPhrase(w.word || '')));
        const seen = new Set<string>();
        const newWords: WordItem[] = [];
        for (const raw of videoData.bulunan_kelimeler || []) {
          const key = normalizeVocabularyPhrase(raw.kelime || '');
          if (!key || existingWords.has(key) || seen.has(key)) continue;
          seen.add(key);
          const item: WordItem = {
            ...raw,
            turkce_ceviri: raw.turkce_ceviri || '',
            ingilizce_tanim: raw.ingilizce_tanim || '',
            baglam: raw.baglam || '',
            source_video_id: null,
            clip_start: null,
            clip_end: null,
          };
          item.universalClip = getUniversalContextClip(item, videoData);
          newWords.push(item);
        }
        setWords(newWords);
        return;
      }

      const bodyData =
        contentType === 'link'
          ? { url: content, level }
          : { text: content, level, ...(route?.params?.sourceType === 'image' ? { paytak_image_pages: route.params.paytakImagePages || [] } : {}) };

      const [analyzeRes, savedRes] = await Promise.all([
        fetch(`${API_URL}/api/media-sources/process_url/`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(bodyData),
        }),
        fetch(`${API_URL}/api/contextual-words/`, {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }),
      ]);

      const data = await analyzeRes.json();
      let existingWords = new Set<string>();

      if (savedRes.ok) {
        const savedList = await savedRes.json();
        existingWords = new Set(
          savedList.map((w: any) => w.word?.trim().toLowerCase())
        );
      }

      if (analyzeRes.ok) {
        const rawWords: WordItem[] = data.bulunan_kelimeler || [];
        const newWordsOnly = rawWords.filter(
          (item) => !existingWords.has(item.kelime?.trim().toLowerCase())
        );
        setWords(newWordsOnly);

        const missingSentences = Array.from(
          new Set(
            newWordsOnly
              .filter((w) => w.baglam && !w.baglam_ceviri)
              .map((w) => w.baglam.trim())
          )
        );
        if (missingSentences.length > 0 && token) {
          fetch(`${API_URL}/api/word-lookup/`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              sentences: missingSentences,
              mode: 'translate_batch',
            }),
          })
            .then((r) => (r.ok ? r.json() : null))
            .then((batchData) => {
              const map = batchData?.translations;
              if (!map) return;
              setWords((prev) =>
                prev.map((w) => {
                  const tr = map[w.baglam?.trim()];
                  return tr && !w.baglam_ceviri ? { ...w, baglam_ceviri: tr } : w;
                })
              );
            })
            .catch(() => {});
        }

        const extractedText = (data.ham_metin || (typeof content === 'string' ? content : '')).trim();
        if (contentType !== 'image' && extractedText) {
          const rawSaved = await AsyncStorage.getItem('savedTexts');
          const list = rawSaved ? JSON.parse(rawSaved) : [];

          const alreadyIdx = list.findIndex((t: any) => t.content === extractedText);
          if (alreadyIdx === -1) {
            const title =
              contentType === 'link'
                ? `YouTube / Link (${new Date().toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })})`
                : extractedText.split(/\s+/).slice(0, 5).join(' ') + '...';

            const newItem = {
              id: Date.now().toString(),
              title,
              content: extractedText,
              type: contentType === 'link' ? 'link' : 'text',
              date: new Date().toLocaleDateString('tr-TR'),
              videoId: data.video_id || null,
              segments: Array.isArray(data.segments) ? data.segments : [],
            };
            await AsyncStorage.setItem('savedTexts', JSON.stringify([newItem, ...list]));
          } else if (data.video_id && !list[alreadyIdx].videoId) {
            list[alreadyIdx] = {
              ...list[alreadyIdx],
              videoId: data.video_id,
              segments: Array.isArray(data.segments) ? data.segments : [],
            };
            await AsyncStorage.setItem('savedTexts', JSON.stringify(list));
          }
        }
      } else {
        setErrorMessage(data.hata || 'Analiz sırasında bir hata oluştu.');
      }
    } catch {
      setErrorMessage("Sunucuya bağlanılamadı. Django'nun açık olduğundan emin olun.");
    } finally {
      setIsLoading(false);
    }
  };

  const saveWordToBackend = async (item: WordItem) => {
    if (saved.includes(item.kelime)) return;

    setSavingWord(item.kelime);
    try {
      const token = await AsyncStorage.getItem('userToken');
      const category = classifyResultItem(item);
      const response = await fetch(`${API_URL}/api/contextual-words/`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          word: item.kelime,
          category,
          cefr_level: item.seviye || 'B2',
          translation: item.turkce_ceviri,
          definition: item.ingilizce_tanim,
          context_sentence: item.baglam,
          context_translation: item.baglam_ceviri || '',
          source_video_id: item.source_video_id || '',
          clip_start: item.clip_start ?? null,
          clip_end: item.clip_end ?? null,
          status: 'new',
        }),
      });

      if (response.ok) {
        setSaved((current) => [...current, item.kelime]);
      } else {
        const errText = await response.text();
        showAlert({
          title: 'Kayıt Eklenemedi',
          message: `İfade kaydedilirken bir sorun oluştu (${response.status}): ${errText}`,
          variant: 'danger',
          confirmText: 'Tamam',
          onConfirm: () => {},
        });
      }
    } catch {
      showAlert({
        title: 'Bağlantı Hatası',
        message: 'Sunucuya ulaşılamadı. Lütfen tekrar dene.',
        variant: 'danger',
        confirmText: 'Tamam',
        onConfirm: () => {},
      });
    } finally {
      setSavingWord(null);
    }
  };

  const saveBatch = async (targetList: WordItem[]) => {
    const unsavedWords = targetList.filter((item) => !saved.includes(item.kelime));
    if (unsavedWords.length === 0) return;

    setIsSavingAll(true);
    try {
      const token = await AsyncStorage.getItem('userToken');
      const newlySaved: string[] = [];

      for (const item of unsavedWords) {
        const category = classifyResultItem(item);
        const response = await fetch(`${API_URL}/api/contextual-words/`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            word: item.kelime,
            category,
            cefr_level: item.seviye || 'B2',
            translation: item.turkce_ceviri,
            definition: item.ingilizce_tanim,
            context_sentence: item.baglam,
            context_translation: item.baglam_ceviri || '',
            source_video_id: item.source_video_id || '',
            clip_start: item.clip_start ?? null,
            clip_end: item.clip_end ?? null,
            status: 'new',
          }),
        });
        if (response.ok) {
          newlySaved.push(item.kelime);
        }
      }

      setSaved((current) => [...current, ...newlySaved]);
    } catch {
      showAlert({
        title: 'Kısmi Hata',
        message: 'Bazı ifadeler kaydedilemedi. Kalanları tekrar deneyebilirsin.',
        variant: 'danger',
        confirmText: 'Tamam',
        onConfirm: () => {},
      });
    } finally {
      setIsSavingAll(false);
    }
  };

  const activeCategoryMeta =
    activeView !== 'hub'
      ? CATEGORY_CONFIG.find((c) => c.key === activeView)
      : null;

  const activeCategoryItems =
    activeView !== 'hub' ? categorized[activeView] : [];

  const activeCategoryAllSaved =
    activeCategoryItems.length > 0 &&
    activeCategoryItems.every((item) => saved.includes(item.kelime));

  return (
    <ImageBackground source={bgSource} style={styles.backgroundImage}>
      <LinearGradient
        colors={['rgba(26, 11, 46, 0.6)', 'rgba(26, 11, 46, 0.9)', 'rgba(26, 11, 46, 1)']}
        style={styles.overlay}
      >
        <SafeAreaView style={styles.container}>
          <View style={styles.header}>
            <TouchableOpacity
              onPress={handleExitAttempt}
              style={styles.iconButton}
              activeOpacity={0.7}
            >
              <Ionicons name="arrow-back" size={22} color="#C4B5FD" />
            </TouchableOpacity>

            <Text style={styles.title}>
              {activeCategoryMeta ? activeCategoryMeta.title : 'Analiz Sonucu'}
            </Text>

            <View style={styles.iconButtonPlaceholder} />
          </View>

          {isLoading ? (
            <View style={styles.centerState}>
              <View style={styles.loaderCircle}>
                <ActivityIndicator size="large" color="#FEF08A" />
              </View>
              <Text style={styles.stateTitle}>İçerik Analiz Ediliyor</Text>
              <Text style={styles.stateSubtitle}>
                Metin taranıyor; kelimeler, phrasal verb ve deyimler ayıklanıyor...
              </Text>
            </View>
          ) : errorMessage ? (
            <View style={styles.centerState}>
              <Ionicons name="alert-circle-outline" size={52} color="#F43F5E" />
              <Text style={styles.stateTitle}>Bir Sorun Oluştu</Text>
              <Text style={styles.stateSubtitle}>{errorMessage}</Text>
              <TouchableOpacity style={styles.retryButton} onPress={analyzeContent}>
                <Text style={styles.primaryButtonText}>Tekrar Dene</Text>
              </TouchableOpacity>
            </View>
          ) : activeView === 'hub' ? (
            // 3 ALT ALTA BUTONLU ANA ANALİZ SONUCU EKRANI
            <>
              <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
                <BlurView intensity={40} tint="dark" style={styles.successBanner}>
                  <View style={styles.successIcon}>
                    <Ionicons name="sparkles" size={22} color="#FEF08A" />
                  </View>
                  <View style={styles.successTextWrap}>
                    <Text style={styles.successTitle}>{words.length} yeni ifade bulundu</Text>
                    <Text style={styles.successSubtitle}>
                      {saved.length === 0
                        ? 'Aşağıdaki kategorilere girip sözlüğüne eklemek istediklerini seç.'
                        : `${saved.length} / ${words.length} ifade sözlüğüne kaydedildi.`}
                    </Text>
                  </View>
                </BlurView>

                {words.length === 0 ? (
                  <View style={styles.emptyHubBox}>
                    <Ionicons name="checkmark-done-circle-outline" size={52} color="#86EFAC" />
                    <Text style={styles.stateTitle}>Tüm İfadeler Sözlüğünde!</Text>
                    <Text style={styles.stateSubtitle}>
                      Bu metinde seviyenin üzerinde olup sözlüğünde bulunmayan yeni bir ifade tespit edilmedi.
                    </Text>
                  </View>
                ) : (
                  <View style={styles.categoryStack}>
                    {CATEGORY_CONFIG.map((cat) => {
                      const items = categorized[cat.key];
                      const savedInCat = items.filter((w) => saved.includes(w.kelime)).length;
                      const isDone = items.length > 0 && savedInCat === items.length;

                      return (
                        <TouchableOpacity
                          key={cat.key}
                          activeOpacity={0.85}
                          onPress={() => setActiveView(cat.key)}
                        >
                          <BlurView
                            intensity={42}
                            tint="dark"
                            style={[styles.categoryButtonCard, { borderColor: cat.borderColor }]}
                          >
                            <View style={[styles.catIconWrap, { backgroundColor: cat.iconBg }]}>
                              <Ionicons name={cat.icon} size={26} color={cat.accent} />
                            </View>

                            <View style={styles.catTextCol}>
                              <View style={styles.catTitleRow}>
                                <Text style={styles.catTitle}>{cat.title}</Text>
                                {isDone && (
                                  <Ionicons
                                    name="checkmark-circle"
                                    size={18}
                                    color="#86EFAC"
                                    style={{ marginLeft: 6 }}
                                  />
                                )}
                              </View>
                              <Text style={styles.catSubtitle}>{cat.subtitle}</Text>
                              <Text style={[styles.catProgressText, { color: cat.accent }]}>
                                {items.length === 0
                                  ? 'Bu metinde tespit edilmedi'
                                  : `${items.length} yeni • ${savedInCat} eklendi`}
                              </Text>
                            </View>

                            <View style={styles.catRightCol}>
                              <View style={[styles.catCountPill, { borderColor: cat.borderColor }]}>
                                <Text style={[styles.catCountText, { color: cat.accent }]}>
                                  {items.length}
                                </Text>
                              </View>
                              <Ionicons name="chevron-forward" size={20} color="#C4B5FD" />
                            </View>
                          </BlurView>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                )}
              </ScrollView>

              {words.length > 0 && (
                <View style={styles.footer}>
                  <TouchableOpacity
                    style={styles.primaryButton}
                    onPress={allSaved ? () => navigation.goBack() : () => saveBatch(words)}
                    disabled={isSavingAll}
                    activeOpacity={0.85}
                  >
                    {isSavingAll ? (
                      <ActivityIndicator size="small" color="#1E1B4B" />
                    ) : (
                      <>
                        <Ionicons
                          name={allSaved ? 'checkmark-done' : 'library-outline'}
                          size={20}
                          color="#1E1B4B"
                          style={{ marginRight: 8 }}
                        />
                        <Text style={styles.primaryButtonText}>
                          {allSaved ? 'Tamamlandı • Ana Sayfaya Dön' : 'Tüm Kategorileri Ekle'}
                        </Text>
                      </>
                    )}
                  </TouchableOpacity>
                </View>
              )}
            </>
          ) : (
            // SEÇİLEN KATEGORİNİN DETAY LİSTESİ (KELİMELER / PHRASAL VERBS / DEYİMLER)
            <>
              {activeCategoryItems.length === 0 ? (
                <View style={styles.centerState}>
                  <Ionicons
                    name={activeCategoryMeta?.icon || 'book-outline'}
                    size={52}
                    color={activeCategoryMeta?.accent || '#C4B5FD'}
                  />
                  <Text style={styles.stateTitle}>Bu Kategoride Kayıt Yok</Text>
                  <Text style={styles.stateSubtitle}>
                    Bu metinde yeni {activeCategoryMeta?.title.toLowerCase()} tespit edilmedi. Diğer kategorilere göz atabilirsin.
                  </Text>
                  <TouchableOpacity
                    style={styles.retryButton}
                    onPress={() => setActiveView('hub')}
                  >
                    <Text style={styles.primaryButtonText}>Kategorilere Dön</Text>
                  </TouchableOpacity>
                </View>
              ) : (
                <>
                  <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
                    <BlurView intensity={40} tint="dark" style={styles.successBanner}>
                      <View
                        style={[
                          styles.successIcon,
                          { backgroundColor: activeCategoryMeta?.iconBg || 'rgba(254, 240, 138, 0.12)' },
                        ]}
                      >
                        <Ionicons
                          name={activeCategoryMeta?.icon || 'sparkles'}
                          size={22}
                          color={activeCategoryMeta?.accent || '#FEF08A'}
                        />
                      </View>
                      <View style={styles.successTextWrap}>
                        <Text style={styles.successTitle}>
                          {activeCategoryItems.length} {activeCategoryMeta?.title}
                        </Text>
                        <Text style={styles.successSubtitle}>
                          Sözlüğüne eklemek istediklerini seç, sonra geri dönüp diğer kategorilere geç.
                        </Text>
                      </View>
                    </BlurView>

                    {activeCategoryItems.map((item, index) => {
                      const cardKey = `${activeView}-${item.kelime}-${index}`;
                      const isSaved = saved.includes(item.kelime);
                      const isSavingThis = savingWord === item.kelime;
                      const isLoadingExample = loadingExampleWord === item.kelime;
                      const isTrExpanded = !!expandedExamples[cardKey];
                      const isContextTrExpanded = !!expandedContexts[cardKey];
                      const isContextTrLoading = loadingContextKey === cardKey;

                      return (
                        <BlurView key={cardKey} intensity={35} tint="dark" style={styles.wordCard}>
                          <View style={styles.wordHeader}>
                            <View style={styles.wordTitleRow}>
                              <Text style={styles.wordTitle}>{item.kelime}</Text>
                              <View style={styles.levelBadge}>
                                <Text style={styles.levelBadgeText}>{item.seviye || 'B2'}{isUniversalVideo && item.seviye_tahmini ? '*' : ''}</Text>
                              </View>
                              {item.tur ? (
                                <View style={styles.posBadge}>
                                  <Text style={styles.posBadgeText}>{item.tur}</Text>
                                </View>
                              ) : null}
                            </View>
                            <TouchableOpacity
                              style={styles.audioButton}
                              onPress={() => speakText(item.kelime, 'en-US', `main-${cardKey}`)}
                              activeOpacity={0.7}
                            >
                              {playingAudioKey === `main-${cardKey}` ? (
                                <ActivityIndicator
                                  size="small"
                                  color="#FEF08A"
                                  style={{ transform: [{ scale: 0.75 }] }}
                                />
                              ) : (
                                <Ionicons name="volume-high" size={18} color="#FEF08A" />
                              )}
                            </TouchableOpacity>
                          </View>

                          <View style={styles.phoneticRow}>
                            <TouchableOpacity
                              style={styles.accentButton}
                              onPress={() => speakText(item.kelime, 'en-GB', `gb-${cardKey}`)}
                              activeOpacity={0.7}
                            >
                              <Text style={styles.accentLabel}>UK</Text>
                              {playingAudioKey === `gb-${cardKey}` ? (
                                <ActivityIndicator
                                  size="small"
                                  color="#FEF08A"
                                  style={{ transform: [{ scale: 0.7 }] }}
                                />
                              ) : (
                                <Ionicons name="volume-medium" size={14} color="#FEF08A" />
                              )}
                            </TouchableOpacity>

                            {item.fonetik ? (
                              <Text style={styles.phoneticText}>{item.fonetik}</Text>
                            ) : null}

                            <TouchableOpacity
                              style={styles.accentButton}
                              onPress={() => speakText(item.kelime, 'en-US', `us-${cardKey}`)}
                              activeOpacity={0.7}
                            >
                              <Text style={styles.accentLabel}>US</Text>
                              {playingAudioKey === `us-${cardKey}` ? (
                                <ActivityIndicator
                                  size="small"
                                  color="#FEF08A"
                                  style={{ transform: [{ scale: 0.7 }] }}
                                />
                              ) : (
                                <Ionicons name="volume-medium" size={14} color="#FEF08A" />
                              )}
                            </TouchableOpacity>
                          </View>

                          <Text style={styles.wordTranslation}>{item.turkce_ceviri}</Text>
                          {item.ingilizce_tanim ? (
                            <Text style={styles.wordDefinition}>{item.ingilizce_tanim}</Text>
                          ) : null}

                          <View style={styles.contextBox}>
                            <View style={styles.boxHeaderRow}>
                              <Text style={styles.contextLabel}>Bağlam</Text>
                              <TouchableOpacity
                                style={styles.sentenceSpeakBtn}
                                onPress={() => speakContext(item, `ctx-${cardKey}`)}
                                activeOpacity={0.7}
                              >
                                {isUniversalVideo ? (
                                  <Ionicons name={playingAudioKey === `ctx-${cardKey}` ? 'pause' : 'play'} size={16} color="#FEF08A" />
                                ) : playingAudioKey === `ctx-${cardKey}` ? (
                                  <ActivityIndicator
                                    size="small"
                                    color="#FEF08A"
                                    style={{ transform: [{ scale: 0.75 }] }}
                                  />
                                ) : (
                                  <Ionicons name="volume-medium" size={16} color="#FEF08A" />
                                )}
                              </TouchableOpacity>
                            </View>

                            <View style={styles.clickableSentenceWrap}>
                              {item.baglam.split(/\s+/).map((tok, tIdx) => (
                                <TouchableOpacity
                                  key={`${cardKey}-ctx-${tIdx}-${tok}`}
                                  onPress={() => handleSentenceWordTap(tok, item.baglam)}
                                  activeOpacity={0.65}
                                >
                                  <Text style={styles.contextText}>{tok} </Text>
                                </TouchableOpacity>
                              ))}
                            </View>

                            <View style={styles.translationToggleWrap}>
                              <TouchableOpacity
                                style={styles.translationToggleBtn}
                                onPress={() => toggleContextTranslation(item, cardKey)}
                                activeOpacity={0.75}
                              >
                                <Ionicons
                                  name={isContextTrExpanded ? 'eye-off-outline' : 'language-outline'}
                                  size={14}
                                  color="#C4B5FD"
                                />
                                <Text style={styles.translationToggleText}>
                                  {isContextTrExpanded ? 'Çeviriyi Gizle' : 'Türkçe Çeviriyi Göster'}
                                </Text>
                                <Ionicons
                                  name={isContextTrExpanded ? 'chevron-up' : 'chevron-down'}
                                  size={14}
                                  color="#C4B5FD"
                                />
                              </TouchableOpacity>

                              {isContextTrExpanded ? (
                                isContextTrLoading ? (
                                  <ActivityIndicator
                                    size="small"
                                    color="#FEF08A"
                                    style={{ marginTop: 8, alignSelf: 'flex-start' }}
                                  />
                                ) : (
                                  <Text style={styles.contextTranslationText}>
                                    {item.baglam_ceviri || 'Çeviri bulunamadı.'}
                                  </Text>
                                )
                              ) : null}
                            </View>
                          </View>

                          {item.ornek_cumle ? (
                            <View style={styles.exampleBox}>
                              <View style={styles.boxHeaderRow}>
                                <View style={styles.exampleHeader}>
                                  <Ionicons name="sparkles-outline" size={13} color="#A78BFA" />
                                  <Text style={styles.exampleLabel}>Bağlama Özel Örnek</Text>
                                </View>
                                <TouchableOpacity
                                  style={styles.sentenceSpeakBtn}
                                  onPress={() => speakText(item.ornek_cumle!, 'en-US', `ex-${cardKey}`)}
                                  activeOpacity={0.7}
                                >
                                  {playingAudioKey === `ex-${cardKey}` ? (
                                    <ActivityIndicator
                                      size="small"
                                      color="#C4B5FD"
                                      style={{ transform: [{ scale: 0.75 }] }}
                                    />
                                  ) : (
                                    <Ionicons name="volume-medium" size={16} color="#C4B5FD" />
                                  )}
                                </TouchableOpacity>
                              </View>

                              <View style={styles.clickableSentenceWrap}>
                                {item.ornek_cumle.split(/\s+/).map((tok, eIdx) => (
                                  <TouchableOpacity
                                    key={`${cardKey}-ex-${eIdx}-${tok}`}
                                    onPress={() => handleSentenceWordTap(tok, item.ornek_cumle!)}
                                    activeOpacity={0.65}
                                  >
                                    <Text style={styles.exampleText}>{tok} </Text>
                                  </TouchableOpacity>
                                ))}
                              </View>

                              {item.ornek_ceviri ? (
                                <View style={styles.translationToggleWrap}>
                                  <TouchableOpacity
                                    style={styles.translationToggleBtn}
                                    onPress={() => toggleExampleTranslation(cardKey)}
                                    activeOpacity={0.75}
                                  >
                                    <Ionicons
                                      name={isTrExpanded ? 'eye-off-outline' : 'language-outline'}
                                      size={14}
                                      color="#C4B5FD"
                                    />
                                    <Text style={styles.translationToggleText}>
                                      {isTrExpanded ? 'Çeviriyi Gizle' : 'Türkçe Çeviriyi Göster'}
                                    </Text>
                                    <Ionicons
                                      name={isTrExpanded ? 'chevron-up' : 'chevron-down'}
                                      size={14}
                                      color="#C4B5FD"
                                    />
                                  </TouchableOpacity>

                                  {isTrExpanded ? (
                                    <Text style={styles.exampleTranslation}>{item.ornek_ceviri}</Text>
                                  ) : null}
                                </View>
                              ) : null}
                            </View>
                          ) : (
                            <TouchableOpacity
                              style={styles.generateExampleBtn}
                              onPress={() => generateExampleForWord(item)}
                              disabled={isLoadingExample}
                              activeOpacity={0.75}
                            >
                              {isLoadingExample ? (
                                <ActivityIndicator size="small" color="#DDD6FE" />
                              ) : (
                                <>
                                  <Ionicons name="sparkles-outline" size={15} color="#DDD6FE" />
                                  <Text style={styles.generateExampleText}>Bağlama Özel Örnek Üret</Text>
                                </>
                              )}
                            </TouchableOpacity>
                          )}

                          <TouchableOpacity
                            style={[styles.addButton, isSaved && styles.addButtonSaved]}
                            onPress={() => saveWordToBackend(item)}
                            disabled={isSaved || isSavingThis}
                            activeOpacity={0.8}
                          >
                            {isSavingThis ? (
                              <ActivityIndicator size="small" color="#1E1B4B" />
                            ) : (
                              <>
                                <Ionicons
                                  name={isSaved ? 'checkmark-circle' : 'add-circle-outline'}
                                  size={20}
                                  color="#1E1B4B"
                                />
                                <Text style={styles.addButtonText}>
                                  {isSaved ? 'Sözlüğe Eklendi' : 'Sözlüğüme Ekle'}
                                </Text>
                              </>
                            )}
                          </TouchableOpacity>
                        </BlurView>
                      );
                    })}
                  </ScrollView>

                  <View style={styles.footer}>
                    <TouchableOpacity
                      style={styles.primaryButton}
                      onPress={
                        activeCategoryAllSaved
                          ? () => {
                              if (isUniversalVideo) {
                                stopUniversalContext();
                                stopNaturalAudio();
                              }
                              setActiveView('hub');
                            }
                          : () => saveBatch(activeCategoryItems)
                      }
                      disabled={isSavingAll}
                      activeOpacity={0.85}
                    >
                      {isSavingAll ? (
                        <ActivityIndicator size="small" color="#1E1B4B" />
                      ) : (
                        <>
                          <Ionicons
                            name={activeCategoryAllSaved ? 'arrow-back' : 'library-outline'}
                            size={20}
                            color="#1E1B4B"
                            style={{ marginRight: 8 }}
                          />
                          <Text style={styles.primaryButtonText}>
                            {activeCategoryAllSaved
                              ? 'Kategorilere Dön'
                              : `Tüm ${activeCategoryMeta?.title} Ekle`}
                          </Text>
                        </>
                      )}
                    </TouchableOpacity>
                  </View>
                </>
              )}
            </>
          )}

          {isUniversalVideo && universalClip && (
            <UniversalContextPlayback
              key={universalClip.key}
              clip={universalClip}
              onFinish={finishUniversalContext}
            />
          )}

          <WordLookupModal
            visible={!!lookupTarget}
            word={lookupTarget?.word || ''}
            contextSentence={lookupTarget?.contextSentence || ''}
            onClose={() => setLookupTarget(null)}
          />

          <LexifyAlertModal
            visible={alertState.visible}
            title={alertState.title}
            message={alertState.message}
            variant={alertState.variant}
            icon={alertState.icon}
            confirmText={alertState.confirmText}
            cancelText={alertState.cancelText}
            confirmDestructive={alertState.confirmDestructive}
            onConfirm={alertState.onConfirm}
            onCancel={alertState.onCancel}
          />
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
  iconButton: { padding: 8, backgroundColor: 'rgba(255,255,255,0.05)', borderRadius: 12 },
  iconButtonPlaceholder: { width: 38 },
  title: { fontSize: 20, fontWeight: 'bold', color: '#FDF4FF', letterSpacing: 0.3 },
  centerState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
  },
  loaderCircle: {
    width: 90,
    height: 90,
    borderRadius: 45,
    backgroundColor: 'rgba(254, 240, 138, 0.1)',
    borderWidth: 1.5,
    borderColor: 'rgba(254, 240, 138, 0.3)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 20,
  },
  stateTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#FDF4FF',
    marginTop: 12,
    marginBottom: 8,
    textAlign: 'center',
  },
  stateSubtitle: { fontSize: 14, color: '#C4B5FD', textAlign: 'center', lineHeight: 21 },
  retryButton: {
    marginTop: 24,
    backgroundColor: '#FEF08A',
    paddingHorizontal: 28,
    paddingVertical: 14,
    borderRadius: 14,
  },
  scroll: { paddingHorizontal: 20, paddingBottom: 24 },
  successBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(30, 15, 50, 0.45)',
    padding: 16,
    borderRadius: 20,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: 'rgba(254, 240, 138, 0.3)',
    overflow: 'hidden',
  },
  successIcon: {
    backgroundColor: 'rgba(254, 240, 138, 0.12)',
    padding: 10,
    borderRadius: 12,
    marginRight: 12,
  },
  successTextWrap: { flex: 1 },
  successTitle: { color: '#FDF4FF', fontSize: 16, fontWeight: 'bold' },
  successSubtitle: { color: '#C4B5FD', fontSize: 13, marginTop: 4, lineHeight: 18 },

  // 3 ALT ALTA KATEGORİ BUTONU STİLLERİ
  emptyHubBox: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 48,
    paddingHorizontal: 20,
  },
  categoryStack: {
    gap: 14,
    marginTop: 4,
  },
  categoryButtonCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(30, 15, 50, 0.52)',
    padding: 18,
    borderRadius: 22,
    borderWidth: 1.3,
    overflow: 'hidden',
  },
  catIconWrap: {
    width: 52,
    height: 52,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 14,
  },
  catTextCol: {
    flex: 1,
    paddingRight: 8,
  },
  catTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  catTitle: {
    color: '#FDF4FF',
    fontSize: 18,
    fontWeight: 'bold',
  },
  catSubtitle: {
    color: '#C4B5FD',
    fontSize: 12,
    marginTop: 3,
    lineHeight: 17,
  },
  catProgressText: {
    fontSize: 12,
    fontWeight: '700',
    marginTop: 6,
  },
  catRightCol: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  catCountPill: {
    minWidth: 34,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 12,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  catCountText: {
    fontSize: 14,
    fontWeight: 'bold',
  },

  wordCard: {
    backgroundColor: 'rgba(30, 15, 50, 0.4)',
    padding: 18,
    borderRadius: 22,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: 'rgba(254, 240, 138, 0.22)',
    overflow: 'hidden',
  },
  wordHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  wordTitleRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8, flex: 1, marginRight: 8 },
  wordTitle: { color: '#FDF4FF', fontSize: 24, fontWeight: 'bold', textTransform: 'capitalize' },
  levelBadge: {
    backgroundColor: 'rgba(254, 240, 138, 0.18)',
    borderWidth: 1,
    borderColor: 'rgba(254, 240, 138, 0.45)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  levelBadgeText: { color: '#FEF08A', fontSize: 12, fontWeight: 'bold' },
  posBadge: {
    backgroundColor: 'rgba(196, 181, 253, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(196, 181, 253, 0.4)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  posBadgeText: { color: '#DDD6FE', fontSize: 12, fontWeight: '600' },
  audioButton: { backgroundColor: 'rgba(254, 240, 138, 0.12)', padding: 8, borderRadius: 50 },
  phoneticRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 10,
    marginBottom: 10,
  },
  accentButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(254, 240, 138, 0.25)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  accentLabel: { color: '#E2E8F0', fontSize: 11, fontWeight: '700' },
  phoneticText: { color: '#C4B5FD', fontSize: 14, fontStyle: 'italic' },
  wordTranslation: { color: '#FEF08A', fontSize: 17, fontWeight: '600', marginBottom: 8 },
  wordDefinition: { color: '#C4B5FD', fontSize: 15, marginBottom: 14, lineHeight: 22 },
  contextBox: {
    backgroundColor: 'rgba(0, 0, 0, 0.28)',
    padding: 12,
    borderRadius: 12,
    borderLeftWidth: 2,
    borderLeftColor: '#FEF08A',
    marginBottom: 12,
  },
  boxHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  sentenceSpeakBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    padding: 6,
    borderRadius: 50,
  },
  clickableSentenceWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
  },
  contextLabel: { color: '#94A3B8', fontSize: 11, fontWeight: '700', letterSpacing: 0.6 },
  contextText: { color: '#E2E8F0', fontSize: 14, fontStyle: 'italic', lineHeight: 20 },
  contextTranslationText: {
    color: '#FEF08A',
    fontSize: 13,
    fontStyle: 'italic',
    lineHeight: 19,
    marginTop: 8,
  },
  exampleBox: {
    backgroundColor: 'rgba(139, 92, 246, 0.14)',
    padding: 12,
    borderRadius: 12,
    borderLeftWidth: 2,
    borderLeftColor: '#A78BFA',
    marginBottom: 14,
  },
  exampleHeader: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  exampleLabel: { color: '#C4B5FD', fontSize: 11, fontWeight: '700', letterSpacing: 0.6 },
  exampleText: { color: '#FDF4FF', fontSize: 14, lineHeight: 20 },
  generateExampleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: 'rgba(139, 92, 246, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(167, 139, 250, 0.35)',
    paddingVertical: 10,
    borderRadius: 12,
    marginBottom: 14,
  },
  generateExampleText: { color: '#DDD6FE', fontSize: 13, fontWeight: '600' },
  translationToggleWrap: {
    marginTop: 10,
    borderTopWidth: 1,
    borderTopColor: 'rgba(196, 181, 253, 0.16)',
    paddingTop: 8,
  },
  translationToggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 6,
    backgroundColor: 'rgba(196, 181, 253, 0.12)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
  translationToggleText: { color: '#DDD6FE', fontSize: 12, fontWeight: '600' },
  exampleTranslation: {
    color: '#E9D5FF',
    fontSize: 13,
    fontStyle: 'italic',
    lineHeight: 19,
    marginTop: 8,
  },
  addButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FEF08A',
    padding: 12,
    borderRadius: 12,
  },
  addButtonSaved: { backgroundColor: '#86EFAC' },
  addButtonText: { color: '#1E1B4B', fontSize: 15, fontWeight: '700', marginLeft: 8 },
  footer: { paddingHorizontal: 20, paddingBottom: Platform.OS === 'android' ? 18 : 12, paddingTop: 8 },
  primaryButton: {
    flexDirection: 'row',
    backgroundColor: '#FEF08A',
    padding: 16,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryButtonText: { color: '#1E1B4B', fontSize: 17, fontWeight: 'bold' },
});