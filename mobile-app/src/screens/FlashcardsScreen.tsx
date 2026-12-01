import React, { useState, useCallback, useEffect, useRef } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TextInput,
  TouchableOpacity,
  SafeAreaView,
  ImageBackground,
  Platform,
  ActivityIndicator,
  KeyboardAvoidingView,
  ScrollView,
  BackHandler,
  Modal,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useAudioRecorder, AudioModule, RecordingPresets, setAudioModeAsync } from 'expo-audio';
import * as FileSystem from 'expo-file-system/legacy';
import * as Notifications from 'expo-notifications';
import * as Speech from 'expo-speech';
import { createAccountStorage } from '../utils/accountStorage';
import { useFocusEffect } from '@react-navigation/native';

const API_URL = 'http://192.168.1.107:8000';
const bgSource = require('../../assets/login-bg.jpeg');

const lowVideo = require('../../assets/videos/low.mp4');
const midVideo = require('../../assets/videos/mid.mp4');
const highVideo = require('../../assets/videos/high.mp4');

interface PracticeCardItem {
  id: number;
  word_id: number;
  word: string;
  cefr_level?: string;
  part_of_speech?: string;
  translation: string;
  sentence_with_blank: string;
  full_sentence: string;
  expected_answer: string;
  turkish_hint: string;
  priority_score: number;
  repetitions: number;
  easiness_factor: number;
  lapse_count: number;
}

interface DailyPracticeSet {
  set_number: number;
  title: string;
  card_count: number;
  cards: PracticeCardItem[];
}

interface CustomModalState {
  visible: boolean;
  title: string;
  message: string;
  icon?: keyof typeof Ionicons.glyphMap;
}

interface LookupWordModalState {
  visible: boolean;
  word: string;
  level: string;
  pos: string;
  phonetic: string;
  translation: string;
  definition: string;
  isLoading: boolean;
  isSaving: boolean;
  isSaved: boolean;
}

function formatCountdown(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  return [hrs, mins, secs].map((n) => String(n).padStart(2, '0')).join(':');
}

function EndSessionVideoOverlay({
  videoSource,
  onFinish,
}: {
  videoSource: any;
  onFinish: () => void;
}) {
  const player = useVideoPlayer(videoSource, (p) => {
    p.loop = false;
    p.play();
  });

  useEffect(() => {
    const subscription = player.addListener('playToEnd', () => {
      onFinish();
    });
    return () => {
      subscription.remove();
    };
  }, [player, onFinish]);

  useEffect(() => {
    const backSub = BackHandler.addEventListener('hardwareBackPress', () => {
      onFinish();
      return true;
    });
    return () => backSub.remove();
  }, [onFinish]);

  return (
    <View style={styles.endVideoOverlay}>
      <VideoView
        player={player}
        style={styles.videoFull}
        contentFit="cover"
        nativeControls={false}
      />
      <TouchableOpacity style={styles.skipVideoButton} onPress={onFinish} activeOpacity={0.8}>
        <Text style={styles.skipVideoText}>Sonuca Geç</Text>
        <Ionicons name="arrow-forward" size={16} color="#FDF4FF" />
      </TouchableOpacity>
    </View>
  );
}

export default function FlashcardsScreen({
  navigation,
  onPracticeStateChange,
  registerAbandonHandler,
}: {
  navigation?: any;
  onPracticeStateChange?: (active: boolean) => void;
  registerAbandonHandler?: (fn: () => Promise<void>) => void;
}) {
  const AsyncStorage = React.useMemo(() => createAccountStorage(), []);

  const [dailySets, setDailySets] = useState<DailyPracticeSet[]>([]);
  const [selectedSetNumber, setSelectedSetNumber] = useState<number>(1);
  const [cards, setCards] = useState<PracticeCardItem[]>([]);
  const [totalWords, setTotalWords] = useState(0);
  const [hasStartedSet, setHasStartedSet] = useState(false);
  const [isGeneratingExtra, setIsGeneratingExtra] = useState(false);
  const [isRequestingExtra, setIsRequestingExtra] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState<number>(0);
  const [showTimerModal, setShowTimerModal] = useState(false);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [userInput, setUserInput] = useState('');
  const [attemptNumber, setAttemptNumber] = useState(1);
  const [usedHint, setUsedHint] = useState(false);
  const [showHint, setShowHint] = useState(false);
  const [showSentenceTr, setShowSentenceTr] = useState(false);
  const [checkResult, setCheckResult] = useState<'idle' | 'correct' | 'wrong' | 'gave_up'>('idle');
  const [feedbackMsg, setFeedbackMsg] = useState('');
  const [correctCount, setCorrectCount] = useState(0);
  const [isFinished, setIsFinished] = useState(false);
  const [showEndVideo, setShowEndVideo] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [voices, setVoices] = useState<{ us?: string; gb?: string }>({});
  const [showLeaveConfirm, setShowLeaveConfirm] = useState(false);

  const [alertModal, setAlertModal] = useState<CustomModalState>({
    visible: false,
    title: '',
    message: '',
    icon: 'alert-circle-outline',
  });

  const [lookupModal, setLookupModal] = useState<LookupWordModalState>({
    visible: false,
    word: '',
    level: 'B2',
    pos: '',
    phonetic: '',
    translation: '',
    definition: '',
    isLoading: false,
    isSaving: false,
    isSaved: false,
  });

  const showStyledAlert = (
    title: string,
    message: string,
    icon: keyof typeof Ionicons.glyphMap = 'alert-circle-outline'
  ) => {
    setAlertModal({ visible: true, title, message, icon });
  };

  const audioRecorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const cardsRef = useRef<PracticeCardItem[]>([]);
  const abandonHandlerRef = useRef<(() => Promise<void>) | null>(null);

  useEffect(() => {
    cardsRef.current = cards;
  }, [cards]);

  useEffect(() => {
    const interval = setInterval(() => {
      setSecondsLeft((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    const loadVoices = async () => {
      try {
        const available = await Speech.getAvailableVoicesAsync();
        const gbVoice =
          available.find(
            (v) =>
              v.language.toLowerCase().replace('_', '-') === 'en-gb' &&
              !v.identifier.toLowerCase().includes('network')
          ) || available.find((v) => v.language.toLowerCase().replace('_', '-') === 'en-gb');

        const usVoice =
          available.find(
            (v) =>
              v.language.toLowerCase().replace('_', '-') === 'en-us' &&
              !v.identifier.toLowerCase().includes('network')
          ) || available.find((v) => v.language.toLowerCase().replace('_', '-') === 'en-us');

        setVoices({ gb: gbVoice?.identifier, us: usVoice?.identifier });
      } catch (err) {
        console.log('Ses listesi alınamadı:', err);
      }
    };
    loadVoices();
  }, []);

  const closeActiveSessionKeepList = useCallback(async () => {
    try {
      const token = await AsyncStorage.getItem('userToken');
      await fetch(`${API_URL}/api/practice/abandon/`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ card_ids: cardsRef.current.map((c) => c.id) }),
      });
    } catch (e) {
      console.log('Oturum kapatma isteği hatası:', e);
    } finally {
      setHasStartedSet(false);
      setCurrentIndex(0);
      setIsFinished(false);
      setShowEndVideo(false);
    }
  }, []);

  useEffect(() => {
    abandonHandlerRef.current = closeActiveSessionKeepList;
    registerAbandonHandler?.(closeActiveSessionKeepList);
  }, [closeActiveSessionKeepList, registerAbandonHandler]);

  const isPracticeActive = !isLoading && hasStartedSet && cards.length > 0 && !isFinished;

  useEffect(() => {
    onPracticeStateChange?.(isPracticeActive);
  }, [isPracticeActive, onPracticeStateChange]);

  useFocusEffect(
    useCallback(() => {
      if (!isPracticeActive) return undefined;

      const onBackPress = () => {
        setShowLeaveConfirm(true);
        return true;
      };

      const subscription = BackHandler.addEventListener('hardwareBackPress', onBackPress);
      return () => subscription.remove();
    }, [isPracticeActive])
  );

  const handleConfirmBackLeave = async () => {
    setShowLeaveConfirm(false);
    if (abandonHandlerRef.current) {
      await abandonHandlerRef.current();
    }
    navigation?.navigate('Home');
  };

  const resetCardState = () => {
    setUserInput('');
    setAttemptNumber(1);
    setUsedHint(false);
    setShowHint(false);
    setShowSentenceTr(false);
    setCheckResult('idle');
    setFeedbackMsg('');
  };

  const handleStartSelectedSet = (setItem?: DailyPracticeSet) => {
    const target = setItem || dailySets.find((s) => s.set_number === selectedSetNumber) || dailySets[0];
    if (!target || target.cards.length === 0) return;
    setSelectedSetNumber(target.set_number);
    setCards(target.cards);
    setCurrentIndex(0);
    resetCardState();
    setCorrectCount(0);
    setIsFinished(false);
    setShowEndVideo(false);
    setHasStartedSet(true);
  };

  const applyDeckData = (data: any) => {
    if (typeof data.total_words === 'number') {
      setTotalWords(data.total_words);
    }
    if (typeof data.seconds_until_refresh === 'number') {
      setSecondsLeft(data.seconds_until_refresh);
    }
    setIsGeneratingExtra(!!data.is_generating);

    const sets: DailyPracticeSet[] = Array.isArray(data.sets) && data.sets.length > 0
      ? data.sets
      : (data.cards && data.cards.length > 0)
        ? [{ set_number: 1, title: 'Set 1', card_count: data.cards.length, cards: data.cards }]
        : [];

    setDailySets(sets);
    if (!hasStartedSet) {
      const defaultSet = sets.find((s) => s.set_number === selectedSetNumber) || sets[0];
      setCards(defaultSet ? defaultSet.cards : []);
    }
  };

  const fetchDeck = async (silent = false) => {
    if (!silent) setIsLoading(true);
    try {
      const token = await AsyncStorage.getItem('userToken');
      const [deckRes, wordsRes] = await Promise.all([
        fetch(`${API_URL}/api/practice/deck/`, {
          headers: { Authorization: `Bearer ${token}` },
        }),
        fetch(`${API_URL}/api/contextual-words/`, {
          headers: { Authorization: `Bearer ${token}` },
        }),
      ]);

      if (wordsRes.ok) {
        const savedWords = await wordsRes.json();
        setTotalWords(Array.isArray(savedWords) ? savedWords.length : 0);
      }

      if (deckRes.ok) {
        const data = await deckRes.json();
        if (data.ready_notification?.ready) {
          await AsyncStorage.setItem('lexifyGeneratingExtraSet', 'false');
          const msg = data.ready_notification.message || 'Ekstra flashcard setin hazır!';
          showStyledAlert('Ekstra Set Hazır', msg, 'sparkles-outline');
          await Notifications.scheduleNotificationAsync({
            content: {
              title: 'Lexify • Ekstra Set Hazır',
              body: msg,
              data: { screen: 'Flashcards' },
            },
            trigger: null,
          }).catch(() => {});
        }
        applyDeckData(data);
        if (!silent) {
          setHasStartedSet(false);
          setCurrentIndex(0);
          resetCardState();
          setCorrectCount(0);
          setIsFinished(false);
          setShowEndVideo(false);
        }
      }
    } catch (error) {
      if (!silent) {
        showStyledAlert('Bağlantı Hatası', 'Kartlar yüklenirken sunucuya ulaşılamadı.', 'cloud-offline-outline');
      }
    } finally {
      if (!silent) setIsLoading(false);
    }
  };

  // Ekstra set arka planda üretilirken bu ekrandaysa periyodik yokla
  useEffect(() => {
    if (!isGeneratingExtra) return;
    const poller = setInterval(() => {
      fetchDeck(true);
    }, 3500);
    return () => clearInterval(poller);
  }, [isGeneratingExtra]);

  const handleRequestExtraSet = async () => {
    if (isRequestingExtra || isGeneratingExtra) return;
    if (totalWords === 0) {
      showStyledAlert('Kelime Gerekli', 'Ekstra set üretmek için önce sözlüğüne kelime eklemelisin.', 'book-outline');
      return;
    }

    setIsRequestingExtra(true);
    try {
      const token = await AsyncStorage.getItem('userToken');
      const res = await fetch(`${API_URL}/api/practice/extra-set/`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ cards_count: 10 }),
      });

      if (res.ok) {
        setIsGeneratingExtra(true);
        await AsyncStorage.setItem('lexifyGeneratingExtraSet', 'true');
        showStyledAlert(
          'Arka Planda Üretiliyor',
          'Ekstra set üretimi başlatıldı. İstersen başka sekmelere geçebilirsin; bittiğinde sana bildirim göndereceğim.',
          'notifications-outline'
        );
      } else {
        showStyledAlert('Hata', 'Ekstra set üretimi başlatılamadı.');
      }
    } catch (e) {
      showStyledAlert('Bağlantı Hatası', 'Sunucuya ulaşılamadı.', 'cloud-offline-outline');
    } finally {
      setIsRequestingExtra(false);
    }
  };

  useFocusEffect(
    useCallback(() => {
      fetchDeck(false);
      return () => {
        Speech.stop();
        onPracticeStateChange?.(false);
      };
    }, [onPracticeStateChange])
  );

  const currentCard = cards[currentIndex];

  const getEndVideoSource = () => {
    if (cards.length === 0) return midVideo;
    const ratio = correctCount / cards.length;
    if (ratio >= 0.8) return highVideo;
    if (ratio >= 0.5) return midVideo;
    return lowVideo;
  };

  const speakText = async (text: string, accent: 'en-US' | 'en-GB' = 'en-US') => {
    try {
      await setAudioModeAsync({
        allowsRecording: false,
        playsInSilentMode: true,
      });

      const speaking = await Speech.isSpeakingAsync();
      if (speaking) {
        await Speech.stop();
      }

      const selectedVoice = accent === 'en-GB' ? voices.gb : voices.us;
      const spokenText = text.replace(/_{3,}/g, 'blank');
      Speech.speak(spokenText, {
        language: accent,
        voice: selectedVoice,
        rate: 0.9,
        pitch: 1.0,
        onError: () => {
          Speech.speak(spokenText, { language: 'en', rate: 0.9 });
        },
      });
    } catch (err) {
      console.log('Seslendirme hatası:', err);
    }
  };

  const handleWordTap = async (rawToken: string) => {
    if (!currentCard || rawToken.includes('_')) return;
    const cleanWord = rawToken.replace(/[^a-zA-Z'-]/g, '').toLowerCase();
    if (!cleanWord || cleanWord.length < 2) return;

    setLookupModal({
      visible: true,
      word: cleanWord,
      level: 'B2',
      pos: '',
      phonetic: '',
      translation: '',
      definition: '',
      isLoading: true,
      isSaving: false,
      isSaved: false,
    });

    try {
      const token = await AsyncStorage.getItem('userToken');
      const res = await fetch(`${API_URL}/api/word-lookup/`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          word: cleanWord,
          context: currentCard.full_sentence,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        setLookupModal((prev) => ({
          ...prev,
          level: data.seviye || 'B2',
          pos: data.tur || '',
          phonetic: data.fonetik || '',
          translation: data.turkce_ceviri || 'Çeviri bulunamadı',
          definition: data.ingilizce_tanim || '',
          isLoading: false,
        }));
      } else {
        setLookupModal((prev) => ({
          ...prev,
          translation: 'Anlam getirilemedi',
          isLoading: false,
        }));
      }
    } catch (e) {
      setLookupModal((prev) => ({
        ...prev,
        translation: 'Sunucuya ulaşılamadı',
        isLoading: false,
      }));
    }
  };

  const handleSaveLookedUpWord = async () => {
    if (!currentCard || lookupModal.isSaving || lookupModal.isSaved) return;
    setLookupModal((prev) => ({ ...prev, isSaving: true }));
    try {
      const token = await AsyncStorage.getItem('userToken');
      const res = await fetch(`${API_URL}/api/contextual-words/`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          word: lookupModal.word,
          cefr_level: lookupModal.level || 'B2',
          translation: lookupModal.translation,
          definition: lookupModal.definition,
          context_sentence: currentCard.full_sentence,
          status: 'new',
        }),
      });
      if (res.ok) {
        setLookupModal((prev) => ({ ...prev, isSaving: false, isSaved: true }));
      } else {
        setLookupModal((prev) => ({ ...prev, isSaving: false }));
        showStyledAlert('Hata', 'Kelime sözlüğe eklenemedi.');
      }
    } catch (e) {
      setLookupModal((prev) => ({ ...prev, isSaving: false }));
      showStyledAlert('Bağlantı Hatası', 'Sunucuya ulaşılamadı.', 'cloud-offline-outline');
    }
  };

  const handleToggleHint = () => {
    setShowHint((prev) => !prev);
    setUsedHint(true);
  };

  const toggleRecording = async () => {
    if (isRecording) {
      setIsRecording(false);
      setIsTranscribing(true);
      try {
        await audioRecorder.stop();
        await setAudioModeAsync({
          allowsRecording: false,
          playsInSilentMode: true,
        });
        await new Promise((resolve) => setTimeout(resolve, 350));

        const rawUri = audioRecorder.uri;
        if (!rawUri) {
          showStyledAlert('Kayıt Hatası', 'Ses kaydı oluşturulamadı, tekrar dene.', 'mic-off-outline');
          setIsTranscribing(false);
          return;
        }

        const fileUri = rawUri.startsWith('file://') ? rawUri : `file://${rawUri}`;

        const base64Audio = await FileSystem.readAsStringAsync(fileUri, {
          encoding: FileSystem.EncodingType.Base64,
        });

        const token = await AsyncStorage.getItem('userToken');
        const res = await fetch(`${API_URL}/api/practice/transcribe/`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ audio_base64: base64Audio }),
        });

        const data = await res.json();
        if (res.ok && data.text) {
          const cleaned = data.text.replace(/[.,!?;:]/g, '').trim();
          setUserInput(cleaned);
        } else {
          showStyledAlert('Dikte Hatası', data.error || 'Ses anlaşılamadı, tekrar dene.', 'mic-off-outline');
        }
      } catch (err: any) {
        console.log('Dikte gönderme hatası:', err);
        showStyledAlert(
          'Bağlantı Hatası',
          `Ses sunucuya gönderilemedi: ${err?.message || 'Bilinmeyen hata'}`,
          'cloud-offline-outline'
        );
      } finally {
        setIsTranscribing(false);
      }
    } else {
      try {
        const status = await AudioModule.requestRecordingPermissionsAsync();
        if (!status.granted) {
          showStyledAlert('Mikrofon İzni', 'Sesli dikte için mikrofon izni gerekli.', 'mic-off-outline');
          return;
        }
        await setAudioModeAsync({
          allowsRecording: true,
          playsInSilentMode: true,
        });
        await audioRecorder.prepareToRecordAsync();
        audioRecorder.record();
        setIsRecording(true);
      } catch (err: any) {
        console.log('Mikrofon başlatma hatası:', err);
        showStyledAlert('Hata', `Mikrofon başlatılamadı: ${err?.message || ''}`, 'mic-off-outline');
      }
    }
  };

  const submitAnswer = async (gaveUp = false) => {
    if (!currentCard || isSubmitting) return;
    if (!gaveUp && !userInput.trim()) {
      showStyledAlert('Boş Cevap', 'Lütfen kelimeyi yaz veya mikrofonla söyle.', 'create-outline');
      return;
    }

    setIsSubmitting(true);
    try {
      const token = await AsyncStorage.getItem('userToken');
      const res = await fetch(`${API_URL}/api/practice/submit/`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          card_id: currentCard.id,
          user_answer: userInput.trim(),
          used_hint: usedHint,
          attempt_number: attemptNumber,
          gave_up: gaveUp,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        showStyledAlert('Hata', data.error || 'Cevap gönderilemedi.');
        return;
      }

      setFeedbackMsg(data.feedback || '');

      if (gaveUp) {
        setCheckResult('gave_up');
      } else if (data.is_correct) {
        setCheckResult('correct');
        setCorrectCount((prev) => prev + 1);
      } else {
        setCheckResult('wrong');
      }
    } catch (err) {
      showStyledAlert('Bağlantı Hatası', 'Sunucuya ulaşılamadı.', 'cloud-offline-outline');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRetryCurrent = () => {
    setUserInput('');
    setAttemptNumber((prev) => prev + 1);
    setCheckResult('idle');
    setFeedbackMsg('');
  };

  const handleNext = () => {
    if (currentIndex + 1 < cards.length) {
      setCurrentIndex((prev) => prev + 1);
      resetCardState();
    } else {
      setIsFinished(true);
      setShowEndVideo(true);
    }
  };

  const hintLetterMask = currentCard
    ? `${currentCard.expected_answer.charAt(0).toUpperCase()}${'•'.repeat(
        Math.max(currentCard.expected_answer.length - 1, 1)
      )} (${currentCard.expected_answer.length} harf)`
    : '';

  const isAnswerRevealed = checkResult === 'correct' || checkResult === 'gave_up';
  const displayedSentence = currentCard
    ? isAnswerRevealed
      ? currentCard.full_sentence
      : currentCard.sentence_with_blank
    : '';

  return (
    <ImageBackground source={bgSource} style={styles.backgroundImage}>
      <LinearGradient
        colors={['rgba(26, 11, 46, 0.6)', 'rgba(26, 11, 46, 0.9)', 'rgba(26, 11, 46, 1)']}
        style={styles.overlay}
      >
        <SafeAreaView style={styles.container}>
          <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            style={{ flex: 1 }}
          >
            <View style={styles.header}>
              <TouchableOpacity
                style={styles.timerButton}
                onPress={() => setShowTimerModal(true)}
                activeOpacity={0.8}
              >
                <Ionicons name="time-outline" size={14} color="#FEF08A" />
                <Text style={styles.timerButtonText}>{formatCountdown(secondsLeft)}</Text>
              </TouchableOpacity>

              <Text style={styles.title}>Akıllı Pratik</Text>

              <View style={styles.counterBadge}>
                <Text style={styles.counterText}>
                  {cards.length > 0 && hasStartedSet && !isFinished
                    ? `S${selectedSetNumber} • ${currentIndex + 1}/${cards.length}`
                    : `${dailySets.length} Set`}
                </Text>
              </View>
            </View>

            {isLoading ? (
              <View style={styles.centerState}>
                <ActivityIndicator size="large" color="#FEF08A" />
                <Text style={styles.stateSubtitle}>Günlük flashcard setlerin yükleniyor...</Text>
              </View>
            ) : totalWords === 0 ? (
              <View style={styles.centerState}>
                <Ionicons name="layers-outline" size={56} color="#C4B5FD" />
                <Text style={styles.stateTitle}>Çalışılacak Kelime Yok</Text>
                <Text style={styles.stateSubtitle}>
                  Ana sayfadan metin analiz edip sözlüğüne kelime eklediğinde sana özel flashcard setlerin hazırlanır.
                </Text>
              </View>
            ) : !hasStartedSet ? (
              <ScrollView
                contentContainerStyle={styles.setsListContainer}
                showsVerticalScrollIndicator={false}
              >
                <View style={styles.setsHeaderBlock}>
                  <Text style={styles.setsMainTitle}>Flashcard Setlerin</Text>
                  <Text style={styles.setsSubTitle}>
                    Setler ertesi gün yenilenene kadar listede durur. İstediğin seti tekrar çözebilir veya ekstra set üretebilirsin.
                  </Text>
                </View>

                {dailySets.map((setItem) => {
                  const isSelected = setItem.set_number === selectedSetNumber;
                  return (
                    <BlurView
                      key={setItem.set_number}
                      intensity={45}
                      tint="dark"
                      style={[styles.setRowCard, isSelected && styles.setRowCardSelected]}
                    >
                      <View style={styles.setRowInfo}>
                        <View style={styles.setBadgeRow}>
                          <Text style={styles.setRowTitle}>{setItem.title}</Text>
                          <View style={styles.setCountPill}>
                            <Text style={styles.setCountPillText}>{setItem.card_count} Kelime</Text>
                          </View>
                        </View>
                        <Text style={styles.setRowDesc}>
                          Günlük yenilenmeye kadar tekrar çözülebilir
                        </Text>
                      </View>

                      <TouchableOpacity
                        style={styles.setPlayButton}
                        onPress={() => handleStartSelectedSet(setItem)}
                        activeOpacity={0.85}
                      >
                        <Ionicons name="play" size={16} color="#1E1B4B" style={{ marginRight: 4 }} />
                        <Text style={styles.setPlayButtonText}>Başla</Text>
                      </TouchableOpacity>
                    </BlurView>
                  );
                })}

                {/* EKSTRA SET ÜRETME DÜĞMESİ */}
                <TouchableOpacity
                  style={[styles.extraSetButton, isGeneratingExtra && styles.extraSetButtonBusy]}
                  onPress={handleRequestExtraSet}
                  disabled={isRequestingExtra || isGeneratingExtra}
                  activeOpacity={0.85}
                >
                  {isRequestingExtra || isGeneratingExtra ? (
                    <>
                      <ActivityIndicator size="small" color="#FEF08A" />
                      <Text style={styles.extraSetButtonBusyText}>
                        Ekstra Set Arka Planda Hazırlanıyor...
                      </Text>
                    </>
                  ) : (
                    <>
                      <Ionicons name="add-circle-outline" size={20} color="#FEF08A" />
                      <Text style={styles.extraSetButtonText}>Ekstra Set Üret (10 Soru)</Text>
                    </>
                  )}
                </TouchableOpacity>
              </ScrollView>
            ) : isFinished ? (
              <View style={styles.centerState}>
                <View style={styles.trophyCircle}>
                  <Ionicons name="trophy" size={48} color="#FEF08A" />
                </View>
                <Text style={styles.stateTitle}>{`Set ${selectedSetNumber} Tamamlandı!`}</Text>
                <Text style={styles.stateSubtitle}>
                  {cards.length} karttan {correctCount} tanesini doğru bildin. Bu set ertesi gün yenilenene kadar listede kalır.
                </Text>
                <View style={styles.finishedActions}>
                  <TouchableOpacity
                    style={styles.restartButton}
                    onPress={() => handleStartSelectedSet()}
                    activeOpacity={0.85}
                  >
                    <Ionicons name="repeat" size={18} color="#1E1B4B" style={{ marginRight: 8 }} />
                    <Text style={styles.restartButtonText}>Bu Seti Tekrar Çöz</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.secondaryListButton}
                    onPress={() => {
                      setHasStartedSet(false);
                      setIsFinished(false);
                      setShowEndVideo(false);
                    }}
                    activeOpacity={0.85}
                  >
                    <Text style={styles.secondaryListButtonText}>Set Listesine Dön</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ) : (
              <ScrollView
                contentContainerStyle={styles.scrollContent}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
              >
                <BlurView intensity={45} tint="dark" style={styles.flashcard}>
                  <View style={styles.cardTopRow}>
                    <View style={styles.badgesRow}>
                      <View style={styles.levelBadge}>
                        <Text style={styles.levelBadgeText}>{currentCard.cefr_level || 'B2'}</Text>
                      </View>
                      {currentCard.part_of_speech ? (
                        <View style={styles.posBadge}>
                          <Text style={styles.posBadgeText}>{currentCard.part_of_speech}</Text>
                        </View>
                      ) : null}
                    </View>

                    {checkResult === 'idle' && (
                      <TouchableOpacity
                        style={styles.hintButton}
                        onPress={handleToggleHint}
                        activeOpacity={0.7}
                      >
                        <Ionicons name="bulb-outline" size={16} color="#FEF08A" />
                        <Text style={styles.hintButtonText}>İpucu</Text>
                      </TouchableOpacity>
                    )}
                  </View>

                  <View style={styles.contextBox}>
                    <View style={styles.speakIconRow}>
                      <TouchableOpacity
                        style={styles.sentenceSpeakBtn}
                        onPress={() => speakText(displayedSentence, 'en-US')}
                        activeOpacity={0.7}
                      >
                        <Ionicons name="volume-medium" size={16} color="#FEF08A" />
                      </TouchableOpacity>
                    </View>

                    <View style={styles.clickableSentenceWrap}>
                      {displayedSentence.split(/\s+/).map((token, idx) => {
                        const isBlank = token.includes('_');
                        return (
                          <TouchableOpacity
                            key={`${idx}-${token}`}
                            disabled={isBlank}
                            onPress={() => handleWordTap(token)}
                            activeOpacity={0.6}
                          >
                            <Text style={[styles.contextWord, isBlank && styles.blankWord]}>
                              {token}{' '}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>

                    {isAnswerRevealed && currentCard.turkish_hint ? (
                      <View style={styles.translationToggleWrap}>
                        <TouchableOpacity
                          style={styles.translationToggleBtn}
                          onPress={() => setShowSentenceTr((prev) => !prev)}
                          activeOpacity={0.75}
                        >
                          <Ionicons
                            name={showSentenceTr ? 'eye-off-outline' : 'language-outline'}
                            size={14}
                            color="#C4B5FD"
                          />
                          <Text style={styles.translationToggleText}>
                            {showSentenceTr ? 'Çeviriyi Gizle' : 'Türkçe Çeviriyi Göster'}
                          </Text>
                          <Ionicons
                            name={showSentenceTr ? 'chevron-up' : 'chevron-down'}
                            size={14}
                            color="#C4B5FD"
                          />
                        </TouchableOpacity>

                        {showSentenceTr ? (
                          <Text style={styles.sentenceTrText}>{currentCard.turkish_hint}</Text>
                        ) : null}
                      </View>
                    ) : null}
                  </View>

                  {showHint && checkResult === 'idle' && (
                    <View style={styles.hintBox}>
                      <Text style={styles.hintText}>Harf İpucu: {hintLetterMask}</Text>
                      {currentCard.turkish_hint ? (
                        <Text style={styles.hintSentence}>"{currentCard.turkish_hint}"</Text>
                      ) : null}
                    </View>
                  )}

                  <View style={styles.inputRow}>
                    <TextInput
                      style={[
                        styles.input,
                        checkResult === 'correct' && styles.inputCorrect,
                        (checkResult === 'wrong' || checkResult === 'gave_up') && styles.inputWrong,
                      ]}
                      placeholder={isRecording ? 'Dinleniyor...' : 'Kelimeyi yaz veya söyle...'}
                      placeholderTextColor="#94A3B8"
                      value={userInput}
                      onChangeText={setUserInput}
                      autoCapitalize="none"
                      autoCorrect={false}
                      editable={checkResult === 'idle' && !isRecording && !isTranscribing}
                      onSubmitEditing={() => submitAnswer(false)}
                    />
                    <TouchableOpacity
                      style={[
                        styles.micButton,
                        isRecording && styles.micButtonActive,
                      ]}
                      onPress={toggleRecording}
                      disabled={checkResult !== 'idle' || isTranscribing}
                      activeOpacity={0.75}
                    >
                      {isTranscribing ? (
                        <ActivityIndicator size="small" color="#1E1B4B" />
                      ) : (
                        <Ionicons
                          name={isRecording ? 'stop' : 'mic'}
                          size={22}
                          color={isRecording ? '#FDF4FF' : '#1E1B4B'}
                        />
                      )}
                    </TouchableOpacity>
                  </View>

                  {checkResult === 'correct' && (
                    <View style={styles.feedbackCorrect}>
                      <Ionicons name="checkmark-circle" size={22} color="#86EFAC" />
                      <View style={{ flex: 1 }}>
                        <Text style={styles.feedbackCorrectText}>{feedbackMsg}</Text>
                        <View style={styles.answerWordRow}>
                          <Text style={styles.greenWord}>{currentCard.expected_answer}</Text>
                          <TouchableOpacity
                            style={styles.wordSpeakBtn}
                            onPress={() => speakText(currentCard.expected_answer, 'en-US')}
                            activeOpacity={0.7}
                          >
                            <Ionicons name="volume-medium" size={16} color="#86EFAC" />
                          </TouchableOpacity>
                        </View>
                        {currentCard.translation ? (
                          <Text style={styles.meaningValue}>Anlamı: {currentCard.translation}</Text>
                        ) : null}
                      </View>
                    </View>
                  )}

                  {checkResult === 'wrong' && (
                    <View style={styles.feedbackWrong}>
                      <Ionicons name="close-circle" size={22} color="#FDA4AF" />
                      <Text style={styles.feedbackWrongText}>{feedbackMsg}</Text>
                    </View>
                  )}

                  {checkResult === 'gave_up' && (
                    <View style={styles.feedbackWrong}>
                      <Ionicons name="close-circle" size={22} color="#FDA4AF" />
                      <View style={{ flex: 1 }}>
                        <View style={styles.answerWordRow}>
                          <Text style={styles.feedbackWrongLabel}>Doğru cevap:</Text>
                          <Text style={styles.greenWord}>{currentCard.expected_answer}</Text>
                          <TouchableOpacity
                            style={styles.wordSpeakBtn}
                            onPress={() => speakText(currentCard.expected_answer, 'en-US')}
                            activeOpacity={0.7}
                          >
                            <Ionicons name="volume-medium" size={16} color="#86EFAC" />
                          </TouchableOpacity>
                        </View>
                        {currentCard.translation ? (
                          <Text style={styles.meaningValue}>Anlamı: {currentCard.translation}</Text>
                        ) : null}
                      </View>
                    </View>
                  )}
                </BlurView>

                {checkResult === 'idle' ? (
                  <View style={styles.bottomActions}>
                    <TouchableOpacity
                      style={styles.primaryButton}
                      onPress={() => submitAnswer(false)}
                      disabled={isSubmitting}
                      activeOpacity={0.85}
                    >
                      {isSubmitting ? (
                        <ActivityIndicator size="small" color="#1E1B4B" />
                      ) : (
                        <>
                          <Ionicons name="checkmark-done" size={20} color="#1E1B4B" style={{ marginRight: 8 }} />
                          <Text style={styles.primaryButtonText}>Kontrol Et</Text>
                        </>
                      )}
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={styles.giveUpBtn}
                      onPress={() => submitAnswer(true)}
                      disabled={isSubmitting}
                      activeOpacity={0.75}
                    >
                      <Text style={styles.giveUpText}>Bilemedim, Cevabı Göster</Text>
                    </TouchableOpacity>
                  </View>
                ) : checkResult === 'wrong' ? (
                  <View style={styles.actionRow}>
                    <TouchableOpacity
                      style={[styles.actionButton, styles.retryButton]}
                      onPress={handleRetryCurrent}
                      activeOpacity={0.85}
                    >
                      <Ionicons name="refresh-outline" size={20} color="#C4B5FD" />
                      <Text style={styles.retryText}>Tekrar Dene</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.actionButton, styles.giveUpActionBtn]}
                      onPress={() => submitAnswer(true)}
                      activeOpacity={0.85}
                    >
                      <Text style={styles.giveUpActionText}>Cevabı Göster</Text>
                    </TouchableOpacity>
                  </View>
                ) : (
                  <TouchableOpacity style={styles.primaryButton} onPress={handleNext} activeOpacity={0.85}>
                    <Text style={styles.primaryButtonText}>
                      {currentIndex + 1 < cards.length ? 'Sonraki Kart' : 'Sonucu Gör'}
                    </Text>
                    <Ionicons name="arrow-forward" size={20} color="#1E1B4B" style={{ marginLeft: 8 }} />
                  </TouchableOpacity>
                )}
              </ScrollView>
            )}
          </KeyboardAvoidingView>

          <Modal
            visible={showTimerModal}
            transparent
            animationType="fade"
            onRequestClose={() => setShowTimerModal(false)}
          >
            <View style={styles.modalBackdrop}>
              <BlurView intensity={60} tint="dark" style={styles.modalCard}>
                <View style={styles.modalIconCircle}>
                  <Ionicons name="alarm-outline" size={28} color="#FEF08A" />
                </View>
                <Text style={styles.modalTitle}>Günlük Yenilenme Sayacı</Text>
                <Text style={styles.timerBigValue}>{formatCountdown(secondsLeft)}</Text>
                <Text style={styles.modalMessage}>
                  Bugünkü setler ertesi gün yenilenene kadar listede durur. Süre dolduğunda yeni günün setleri aktif olur.
                </Text>
                <TouchableOpacity
                  style={styles.modalPrimaryBtn}
                  onPress={() => setShowTimerModal(false)}
                  activeOpacity={0.85}
                >
                  <Text style={styles.modalPrimaryBtnText}>Tamam</Text>
                </TouchableOpacity>
              </BlurView>
            </View>
          </Modal>

          <Modal
            visible={showLeaveConfirm}
            transparent
            animationType="fade"
            onRequestClose={() => setShowLeaveConfirm(false)}
          >
            <View style={styles.modalBackdrop}>
              <BlurView intensity={60} tint="dark" style={styles.modalCard}>
                <View style={styles.modalIconCircle}>
                  <Ionicons name="warning-outline" size={28} color="#FEF08A" />
                </View>
                <Text style={styles.modalTitle}>Oturumdan Çıkılsın mı?</Text>
                <Text style={styles.modalMessage}>
                  Çıkarsan bu oturum kapanır ama {`Set ${selectedSetNumber}`} ertesi gün yenilenene kadar listede kalır; istediğin zaman tekrar çözebilirsin.
                </Text>
                <View style={styles.modalActions}>
                  <TouchableOpacity
                    style={styles.cancelBtn}
                    onPress={() => setShowLeaveConfirm(false)}
                    activeOpacity={0.85}
                  >
                    <Text style={styles.cancelBtnText}>Devam Et</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.confirmBtn}
                    onPress={handleConfirmBackLeave}
                    activeOpacity={0.85}
                  >
                    <Text style={styles.confirmBtnText}>Çık</Text>
                  </TouchableOpacity>
                </View>
              </BlurView>
            </View>
          </Modal>

          <Modal
            visible={lookupModal.visible}
            transparent
            animationType="fade"
            onRequestClose={() => setLookupModal((prev) => ({ ...prev, visible: false }))}
          >
            <View style={styles.modalBackdrop}>
              <BlurView intensity={65} tint="dark" style={styles.modalCard}>
                <View style={styles.lookupHeaderRow}>
                  <View style={styles.lookupTitleWrap}>
                    <Text style={styles.lookupWordTitle}>{lookupModal.word}</Text>
                    {!lookupModal.isLoading && lookupModal.level ? (
                      <View style={styles.levelBadge}>
                        <Text style={styles.levelBadgeText}>{lookupModal.level}</Text>
                      </View>
                    ) : null}
                    {!lookupModal.isLoading && lookupModal.pos ? (
                      <View style={styles.posBadge}>
                        <Text style={styles.posBadgeText}>{lookupModal.pos}</Text>
                      </View>
                    ) : null}
                  </View>
                </View>

                {lookupModal.isLoading ? (
                  <View style={{ paddingVertical: 20, alignItems: 'center' }}>
                    <ActivityIndicator size="small" color="#FEF08A" />
                    <Text style={[styles.modalMessage, { marginTop: 10, marginBottom: 0 }]}>
                      Anlamı getiriliyor...
                    </Text>
                  </View>
                ) : (
                  <>
                    <View style={styles.phoneticRow}>
                      <TouchableOpacity
                        style={styles.accentButton}
                        onPress={() => speakText(lookupModal.word, 'en-GB')}
                        activeOpacity={0.7}
                      >
                        <Text style={styles.accentLabel}>UK</Text>
                        <Ionicons name="volume-medium" size={14} color="#FEF08A" />
                      </TouchableOpacity>

                      {lookupModal.phonetic ? (
                        <Text style={styles.phoneticText}>{lookupModal.phonetic}</Text>
                      ) : null}

                      <TouchableOpacity
                        style={styles.accentButton}
                        onPress={() => speakText(lookupModal.word, 'en-US')}
                        activeOpacity={0.7}
                      >
                        <Text style={styles.accentLabel}>US</Text>
                        <Ionicons name="volume-medium" size={14} color="#FEF08A" />
                      </TouchableOpacity>
                    </View>

                    <Text style={styles.lookupTranslation}>{lookupModal.translation}</Text>

                    <View style={styles.lookupActions}>
                      <TouchableOpacity
                        style={[styles.lookupSaveBtn, lookupModal.isSaved && styles.lookupSavedBtn]}
                        onPress={handleSaveLookedUpWord}
                        disabled={lookupModal.isSaving || lookupModal.isSaved}
                        activeOpacity={0.85}
                      >
                        {lookupModal.isSaving ? (
                          <ActivityIndicator size="small" color="#1E1B4B" />
                        ) : (
                          <>
                            <Ionicons
                              name={lookupModal.isSaved ? 'checkmark-circle' : 'add-circle-outline'}
                              size={18}
                              color="#1E1B4B"
                            />
                            <Text style={styles.lookupSaveBtnText}>
                              {lookupModal.isSaved ? 'Sözlüğe Eklendi' : 'Sözlüğüme Ekle'}
                            </Text>
                          </>
                        )}
                      </TouchableOpacity>

                      <TouchableOpacity
                        style={styles.lookupCloseBtn}
                        onPress={() => setLookupModal((prev) => ({ ...prev, visible: false }))}
                        activeOpacity={0.8}
                      >
                        <Text style={styles.lookupCloseBtnText}>Kapat</Text>
                      </TouchableOpacity>
                    </View>
                  </>
                )}
              </BlurView>
            </View>
          </Modal>

          <Modal
            visible={alertModal.visible}
            transparent
            animationType="fade"
            onRequestClose={() => setAlertModal((prev) => ({ ...prev, visible: false }))}
          >
            <View style={styles.modalBackdrop}>
              <BlurView intensity={60} tint="dark" style={styles.modalCard}>
                <View style={styles.modalIconCircle}>
                  <Ionicons name={alertModal.icon || 'alert-circle-outline'} size={28} color="#FEF08A" />
                </View>
                <Text style={styles.modalTitle}>{alertModal.title}</Text>
                <Text style={styles.modalMessage}>{alertModal.message}</Text>
                <TouchableOpacity
                  style={styles.modalPrimaryBtn}
                  onPress={() => setAlertModal((prev) => ({ ...prev, visible: false }))}
                  activeOpacity={0.85}
                >
                  <Text style={styles.modalPrimaryBtnText}>Tamam</Text>
                </TouchableOpacity>
              </BlurView>
            </View>
          </Modal>

          {isFinished && showEndVideo && (
            <EndSessionVideoOverlay
              videoSource={getEndVideoSource()}
              onFinish={() => setShowEndVideo(false)}
            />
          )}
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
    paddingHorizontal: 18,
    paddingVertical: 12,
  },
  timerButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(196, 181, 253, 0.14)',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(196, 181, 253, 0.35)',
  },
  timerButtonText: {
    color: '#FEF08A',
    fontSize: 12,
    fontWeight: '700',
  },
  title: { fontSize: 19, fontWeight: 'bold', color: '#FDF4FF', letterSpacing: 0.3 },
  counterBadge: {
    backgroundColor: 'rgba(254, 240, 138, 0.14)',
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(254, 240, 138, 0.3)',
  },
  counterText: { color: '#FEF08A', fontSize: 12, fontWeight: 'bold' },
  centerState: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32 },
  setsListContainer: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: 20,
    paddingBottom: 28,
    gap: 14,
  },
  setsHeaderBlock: {
    marginBottom: 6,
    alignItems: 'center',
  },
  setsMainTitle: {
    fontSize: 22,
    fontWeight: 'bold',
    color: '#FDF4FF',
    marginBottom: 6,
  },
  setsSubTitle: {
    fontSize: 13,
    color: '#C4B5FD',
    textAlign: 'center',
    lineHeight: 19,
  },
  setRowCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: 'rgba(30, 15, 50, 0.58)',
    borderRadius: 20,
    padding: 18,
    borderWidth: 1.2,
    borderColor: 'rgba(254, 240, 138, 0.25)',
    overflow: 'hidden',
  },
  setRowCardSelected: {
    borderColor: 'rgba(254, 240, 138, 0.55)',
  },
  setRowInfo: {
    flex: 1,
    marginRight: 12,
  },
  setBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 5,
  },
  setRowTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#FDF4FF',
  },
  setCountPill: {
    backgroundColor: 'rgba(254, 240, 138, 0.16)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  setCountPillText: {
    color: '#FEF08A',
    fontSize: 11,
    fontWeight: '700',
  },
  setRowDesc: {
    color: '#C4B5FD',
    fontSize: 12,
  },
  setPlayButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FEF08A',
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: 14,
  },
  setPlayButtonText: {
    color: '#1E1B4B',
    fontSize: 14,
    fontWeight: 'bold',
  },
  extraSetButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 6,
    paddingVertical: 15,
    borderRadius: 16,
    backgroundColor: 'rgba(254, 240, 138, 0.12)',
    borderWidth: 1.5,
    borderColor: 'rgba(254, 240, 138, 0.45)',
  },
  extraSetButtonBusy: {
    backgroundColor: 'rgba(196, 181, 253, 0.12)',
    borderColor: 'rgba(196, 181, 253, 0.35)',
  },
  extraSetButtonText: {
    color: '#FEF08A',
    fontSize: 15,
    fontWeight: 'bold',
  },
  extraSetButtonBusyText: {
    color: '#DDD6FE',
    fontSize: 13,
    fontWeight: '600',
  },
  finishedActions: {
    width: '100%',
    alignItems: 'center',
    gap: 10,
    marginTop: 18,
  },
  secondaryListButton: {
    paddingVertical: 10,
    paddingHorizontal: 16,
  },
  secondaryListButtonText: {
    color: '#C4B5FD',
    fontSize: 14,
    fontWeight: '600',
    textDecorationLine: 'underline',
  },
  trophyCircle: {
    width: 96,
    height: 96,
    borderRadius: 48,
    backgroundColor: 'rgba(254, 240, 138, 0.12)',
    borderWidth: 1.5,
    borderColor: 'rgba(254, 240, 138, 0.4)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 18,
  },
  stateTitle: { fontSize: 22, fontWeight: 'bold', color: '#FDF4FF', marginTop: 12, marginBottom: 8 },
  stateSubtitle: { fontSize: 14, color: '#C4B5FD', textAlign: 'center', lineHeight: 22 },
  restartButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FEF08A',
    paddingHorizontal: 28,
    paddingVertical: 14,
    borderRadius: 16,
    marginTop: 8,
  },
  restartButtonText: { color: '#1E1B4B', fontSize: 16, fontWeight: 'bold' },
  scrollContent: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: 20, paddingBottom: 28 },
  flashcard: {
    position: 'relative',
    backgroundColor: 'rgba(30, 15, 50, 0.5)',
    borderRadius: 28,
    padding: 22,
    borderWidth: 1.5,
    borderColor: 'rgba(254, 240, 138, 0.3)',
    overflow: 'hidden',
    marginBottom: 18,
  },
  endVideoOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 50,
    backgroundColor: '#000',
  },
  videoFull: { width: '100%', height: '100%' },
  skipVideoButton: {
    position: 'absolute',
    top: Platform.OS === 'android' ? 46 : 54,
    right: 20,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(19, 11, 41, 0.78)',
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(254, 240, 138, 0.4)',
  },
  skipVideoText: { color: '#FDF4FF', fontSize: 13, fontWeight: '700' },
  cardTopRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 18 },
  badgesRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  levelBadge: {
    backgroundColor: 'rgba(254, 240, 138, 0.18)',
    borderWidth: 1,
    borderColor: 'rgba(254, 240, 138, 0.45)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 10,
  },
  levelBadgeText: { color: '#FEF08A', fontSize: 13, fontWeight: 'bold' },
  posBadge: {
    backgroundColor: 'rgba(196, 181, 253, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(196, 181, 253, 0.4)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 10,
  },
  posBadgeText: { color: '#DDD6FE', fontSize: 12, fontWeight: '600' },
  hintButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(254, 240, 138, 0.12)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
  },
  hintButtonText: { color: '#FEF08A', fontSize: 13, fontWeight: '600' },
  contextBox: {
    backgroundColor: 'rgba(0, 0, 0, 0.3)',
    padding: 16,
    borderRadius: 14,
    borderLeftWidth: 2,
    borderLeftColor: '#FEF08A',
    marginBottom: 16,
  },
  speakIconRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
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
  contextWord: {
    color: '#FDF4FF',
    fontSize: 16,
    fontStyle: 'italic',
    lineHeight: 26,
  },
  blankWord: {
    color: '#FEF08A',
    fontWeight: 'bold',
    fontStyle: 'normal',
  },
  translationToggleWrap: {
    marginTop: 12,
    borderTopWidth: 1,
    borderTopColor: 'rgba(196, 181, 253, 0.16)',
    paddingTop: 10,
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
  sentenceTrText: {
    color: '#E9D5FF',
    fontSize: 13,
    fontStyle: 'italic',
    lineHeight: 19,
    marginTop: 8,
  },
  hintBox: {
    backgroundColor: 'rgba(254, 240, 138, 0.1)',
    padding: 12,
    borderRadius: 12,
    marginBottom: 14,
  },
  hintText: { color: '#FEF08A', fontSize: 13, fontWeight: '700', marginBottom: 4 },
  hintSentence: { color: '#E9D5FF', fontSize: 13, fontStyle: 'italic', lineHeight: 19 },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 4,
  },
  input: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.35)',
    borderRadius: 14,
    padding: 15,
    color: '#FDF4FF',
    fontSize: 16,
    borderWidth: 1.5,
    borderColor: 'rgba(167, 139, 250, 0.4)',
  },
  inputCorrect: { borderColor: '#86EFAC', backgroundColor: 'rgba(134, 239, 172, 0.1)' },
  inputWrong: { borderColor: '#FDA4AF', backgroundColor: 'rgba(244, 63, 94, 0.1)' },
  micButton: {
    width: 52,
    height: 52,
    borderRadius: 14,
    backgroundColor: '#FEF08A',
    alignItems: 'center',
    justifyContent: 'center',
  },
  micButtonActive: {
    backgroundColor: '#F43F5E',
  },
  feedbackCorrect: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 14,
    backgroundColor: 'rgba(134, 239, 172, 0.12)',
    padding: 12,
    borderRadius: 12,
  },
  feedbackCorrectText: { color: '#86EFAC', fontSize: 14, fontWeight: '600' },
  feedbackWrong: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 14,
    backgroundColor: 'rgba(244, 63, 94, 0.14)',
    padding: 12,
    borderRadius: 12,
  },
  feedbackWrongText: { color: '#FDA4AF', fontSize: 14, flex: 1 },
  feedbackWrongLabel: { color: '#FDA4AF', fontSize: 14 },
  answerWordRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 4,
  },
  greenWord: { color: '#86EFAC', fontWeight: 'bold', fontSize: 16 },
  wordSpeakBtn: {
    backgroundColor: 'rgba(134, 239, 172, 0.16)',
    padding: 5,
    borderRadius: 50,
  },
  meaningValue: { color: '#FEF08A', fontSize: 13, marginTop: 4, fontWeight: '600' },
  bottomActions: { gap: 10 },
  primaryButton: {
    flexDirection: 'row',
    backgroundColor: '#FEF08A',
    padding: 16,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryButtonText: { color: '#1E1B4B', fontSize: 17, fontWeight: 'bold' },
  giveUpBtn: {
    alignItems: 'center',
    paddingVertical: 10,
  },
  giveUpText: { color: '#C4B5FD', fontSize: 13, textDecorationLine: 'underline' },
  actionRow: { flexDirection: 'row', gap: 12 },
  actionButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 15,
    borderRadius: 16,
    gap: 8,
  },
  retryButton: {
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(196, 181, 253, 0.35)',
  },
  retryText: { color: '#C4B5FD', fontSize: 15, fontWeight: 'bold' },
  giveUpActionBtn: {
    backgroundColor: 'rgba(244, 63, 94, 0.2)',
    borderWidth: 1,
    borderColor: 'rgba(253, 164, 175, 0.4)',
  },
  giveUpActionText: { color: '#FDA4AF', fontSize: 15, fontWeight: 'bold' },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(12, 5, 24, 0.72)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 28,
  },
  modalCard: {
    width: '100%',
    backgroundColor: 'rgba(30, 15, 55, 0.94)',
    borderRadius: 24,
    padding: 24,
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: 'rgba(254, 240, 138, 0.35)',
    overflow: 'hidden',
  },
  modalIconCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: 'rgba(254, 240, 138, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(254, 240, 138, 0.35)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  modalTitle: {
    color: '#FDF4FF',
    fontSize: 19,
    fontWeight: 'bold',
    marginBottom: 8,
    textAlign: 'center',
  },
  timerBigValue: {
    color: '#FEF08A',
    fontSize: 28,
    fontWeight: 'bold',
    letterSpacing: 1,
    marginBottom: 10,
  },
  modalMessage: {
    color: '#C4B5FD',
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 21,
    marginBottom: 22,
  },
  modalActions: {
    flexDirection: 'row',
    gap: 12,
    width: '100%',
  },
  cancelBtn: {
    flex: 1,
    backgroundColor: '#FEF08A',
    paddingVertical: 13,
    borderRadius: 14,
    alignItems: 'center',
  },
  cancelBtnText: {
    color: '#1E1B4B',
    fontSize: 15,
    fontWeight: 'bold',
  },
  confirmBtn: {
    flex: 1,
    backgroundColor: 'rgba(244, 63, 94, 0.22)',
    borderWidth: 1,
    borderColor: 'rgba(253, 164, 175, 0.45)',
    paddingVertical: 13,
    borderRadius: 14,
    alignItems: 'center',
  },
  confirmBtnText: {
    color: '#FDA4AF',
    fontSize: 15,
    fontWeight: 'bold',
  },
  modalPrimaryBtn: {
    width: '100%',
    backgroundColor: '#FEF08A',
    paddingVertical: 13,
    borderRadius: 14,
    alignItems: 'center',
  },
  modalPrimaryBtnText: {
    color: '#1E1B4B',
    fontSize: 15,
    fontWeight: 'bold',
  },
  lookupHeaderRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  lookupTitleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  lookupWordTitle: {
    color: '#FDF4FF',
    fontSize: 24,
    fontWeight: 'bold',
    textTransform: 'capitalize',
  },
  phoneticRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 10,
    marginBottom: 14,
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
  lookupTranslation: {
    width: '100%',
    color: '#FEF08A',
    fontSize: 19,
    fontWeight: '700',
    marginBottom: 20,
  },
  lookupActions: {
    width: '100%',
    gap: 10,
  },
  lookupSaveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#FEF08A',
    paddingVertical: 13,
    borderRadius: 14,
  },
  lookupSavedBtn: {
    backgroundColor: '#86EFAC',
  },
  lookupSaveBtnText: {
    color: '#1E1B4B',
    fontSize: 15,
    fontWeight: 'bold',
  },
  lookupCloseBtn: {
    alignItems: 'center',
    paddingVertical: 10,
  },
  lookupCloseBtnText: {
    color: '#C4B5FD',
    fontSize: 14,
    fontWeight: '600',
  },
});