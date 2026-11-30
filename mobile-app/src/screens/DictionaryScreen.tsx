import React, { useState, useCallback, useMemo } from 'react';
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
  RefreshControl,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect } from '@react-navigation/native';
import WordLookupModal from '../components/WordLookupModal';
import { playNaturalAudio, stopNaturalAudio } from '../utils/audioPlayer';

const API_URL = 'http://192.168.1.107:8000';
const bgSource = require('../../assets/login-bg.jpeg');
const LEVELS = ['Tümü', 'A2', 'B1', 'B2', 'C1', 'C2'];

type EntryCategory = 'word' | 'phrasal_verb' | 'idiom';
type ActiveView = 'hub' | EntryCategory;

const PHRASAL_PARTICLES = new Set([
  'up', 'down', 'in', 'out', 'on', 'off', 'away', 'back', 'over',
  'through', 'around', 'about', 'into', 'onto', 'after', 'for',
  'with', 'by', 'across', 'along', 'apart', 'aside', 'forward',
  'together', 'under', 'without',
]);

interface SavedWord {
  id: number;
  word: string;
  category?: string;
  cefr_level?: string;
  translation: string;
  definition: string;
  context_sentence: string;
  context_translation?: string | null;
  source_video_id?: string;
  clip_start?: number | null;
  clip_end?: number | null;
  status: string;
  created_at?: string;
}

function classifyEntry(item: SavedWord): EntryCategory {
  const rawCat = (item.category || '').trim().toLowerCase();
  if (rawCat === 'phrasal_verb' || rawCat === 'phrasal verb' || rawCat === 'phrasal') {
    return 'phrasal_verb';
  }
  if (rawCat === 'idiom' || rawCat === 'deyim' || rawCat === 'idioms') {
    return 'idiom';
  }
  if (rawCat === 'word' || rawCat === 'kelime') {
    return 'word';
  }

  const tokens = (item.word || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length <= 1) return 'word';
  if (tokens.length >= 2 && tokens.length <= 3 && PHRASAL_PARTICLES.has(tokens[1])) {
    return 'phrasal_verb';
  }
  return 'idiom';
}

const VIEW_META: Record<
  EntryCategory,
  { title: string; emptyTitle: string; emptySub: string; badge: string; accent: string }
> = {
  word: {
    title: 'Kelimeler',
    emptyTitle: 'Henüz Kayıtlı Kelime Yok',
    emptySub: 'Metin analiz edip eklediğin tekil kelimeler burada seviyesine ve A-Z sırasına göre listelenir.',
    badge: 'Kelime',
    accent: '#FEF08A',
  },
  phrasal_verb: {
    title: 'Phrasal Verbs',
    emptyTitle: 'Henüz Phrasal Verb Yok',
    emptySub: 'Metinlerden yakalanan veya eklediğin phrasal verb ifadeleri (ör. give up, look after) burada birikir.',
    badge: 'Phrasal Verb',
    accent: '#2DD4BF',
  },
  idiom: {
    title: 'Deyimler',
    emptyTitle: 'Henüz Kayıtlı Deyim Yok',
    emptySub: 'Metinlerde karşılaştığın İngilizce deyimler (idioms) burada anlamları ve bağlamlarıyla listelenir.',
    badge: 'Deyim',
    accent: '#F472B6',
  },
};

export default function DictionaryScreen({ navigation }: any) {
  const [words, setWords] = useState<SavedWord[]>([]);
  const [activeView, setActiveView] = useState<ActiveView>('hub');
  const [selectedLevel, setSelectedLevel] = useState<string>('Tümü');
  const [isLoading, setIsLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [phoneticsMap, setPhoneticsMap] = useState<Record<string, string>>({});
  const [posMap, setPosMap] = useState<Record<string, string>>({});
  const [visibleContextTrIds, setVisibleContextTrIds] = useState<Record<number, boolean>>({});
  const [loadingContextTrIds, setLoadingContextTrIds] = useState<Record<number, boolean>>({});
  const [playingAudioKey, setPlayingAudioKey] = useState<string | null>(null);

  const [lookupTarget, setLookupTarget] = useState<{
    word: string;
    contextSentence: string;
  } | null>(null);

  const handleSpeakWord = async (text: string, accent: 'en-US' | 'en-GB' = 'en-US', key?: string) => {
    if (key) setPlayingAudioKey(key);
    try {
      await playNaturalAudio({ text, accent });
    } finally {
      if (key) setPlayingAudioKey(null);
    }
  };

  const handleSpeakContext = async (item: SavedWord) => {
    const key = `ctx-${item.id}`;
    setPlayingAudioKey(key);
    try {
      await playNaturalAudio({
        text: item.context_sentence,
        accent: 'en-US',
        videoId: item.source_video_id || null,
        startSec: item.clip_start ?? null,
        endSec: item.clip_end ?? null,
      });
    } finally {
      setPlayingAudioKey(null);
    }
  };

  const enrichWordMetadata = async (wordList: SavedWord[]) => {
    const uniqueWords = Array.from(
      new Set(
        wordList
          .filter((w) => classifyEntry(w) === 'word')
          .map((w) => w.word.trim().toLowerCase())
          .filter(Boolean)
      )
    ).slice(0, 25);

    const token = await AsyncStorage.getItem('userToken');
    if (!token) return;

    await Promise.all(
      uniqueWords.map(async (w) => {
        if (phoneticsMap[w] && posMap[w]) return;
        const sample = wordList.find((item) => item.word.trim().toLowerCase() === w);
        try {
          const res = await fetch(`${API_URL}/api/word-lookup/`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              word: w,
              context: sample?.context_sentence || '',
            }),
          });
          if (res.ok) {
            const data = await res.json();
            if (data.fonetik) {
              setPhoneticsMap((prev) => ({ ...prev, [w]: data.fonetik }));
            }
            if (data.tur) {
              setPosMap((prev) => ({ ...prev, [w]: data.tur }));
            }
          }
        } catch {
          // Sessiz geç
        }
      })
    );
  };

  const fetchWords = async () => {
    try {
      const token = await AsyncStorage.getItem('userToken');
      const wordsRes = await fetch(`${API_URL}/api/contextual-words/`, {
        headers: { Authorization: `Bearer ${token}` },
      });

      if (wordsRes.ok) {
        const data: SavedWord[] = await wordsRes.json();
        setWords(data);
        enrichWordMetadata(data);
      }
    } catch {
      Alert.alert('Hata', 'Sözlük yüklenirken sunucuya ulaşılamadı.');
    } finally {
      setIsLoading(false);
      setRefreshing(false);
    }
  };

  useFocusEffect(
    useCallback(() => {
      fetchWords();
      return () => {
        stopNaturalAudio();
      };
    }, [])
  );

  const handleToggleContextTranslation = async (item: SavedWord) => {
    const currentlyVisible = !!visibleContextTrIds[item.id];
    if (currentlyVisible) {
      setVisibleContextTrIds((prev) => ({ ...prev, [item.id]: false }));
      return;
    }

    setVisibleContextTrIds((prev) => ({ ...prev, [item.id]: true }));
    if (item.context_translation || !item.context_sentence) return;

    setLoadingContextTrIds((prev) => ({ ...prev, [item.id]: true }));
    try {
      const token = await AsyncStorage.getItem('userToken');
      const res = await fetch(`${API_URL}/api/dictionary/translate-contexts/`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
      });
      if (res.ok) {
        const data = await res.json();
        const savedTr = data.translations?.[String(item.id)] || data.translations?.[item.id];
        if (savedTr) {
          setWords((prev) =>
            prev.map((w) => (w.id === item.id ? { ...w, context_translation: savedTr } : w))
          );
        }
      }
    } catch {
      // Sessiz geç
    } finally {
      setLoadingContextTrIds((prev) => ({ ...prev, [item.id]: false }));
    }
  };

  const handleSentenceWordTap = (rawToken: string, contextSentence: string) => {
    const cleanWord = rawToken.replace(/[^a-zA-Z'-]/g, '').toLowerCase();
    if (!cleanWord || cleanWord.length < 2) return;
    setLookupTarget({ word: cleanWord, contextSentence });
  };

  const deleteWord = async (id: number) => {
    try {
      const token = await AsyncStorage.getItem('userToken');
      const response = await fetch(`${API_URL}/api/contextual-words/${id}/`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      if (response.ok) {
        setWords((prev) => prev.filter((item) => item.id !== id));
      } else {
        Alert.alert('Hata', 'Kayıt silinemedi.');
      }
    } catch {
      Alert.alert('Hata', 'Kayıt silinemedi.');
    }
  };

  const confirmDeleteWord = (item: SavedWord) => {
    Alert.alert(
      'Kaydı Sil',
      `"${item.word}" sözlüğünden ve Notion'dan kalıcı olarak silinecek. Emin misin?`,
      [
        { text: 'Vazgeç', style: 'cancel' },
        {
          text: 'Sil',
          style: 'destructive',
          onPress: () => deleteWord(item.id),
        },
      ]
    );
  };

  const counts = useMemo(() => {
    let wordCount = 0;
    let phrasalCount = 0;
    let idiomCount = 0;
    const today = new Date();
    const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(
      today.getDate()
    ).padStart(2, '0')}`;
    let todayCount = 0;

    for (const item of words) {
      const cat = classifyEntry(item);
      if (cat === 'word') wordCount++;
      else if (cat === 'phrasal_verb') phrasalCount++;
      else idiomCount++;

      if (item.created_at) {
        const d = new Date(item.created_at);
        const key = Number.isNaN(d.getTime())
          ? item.created_at.slice(0, 10)
          : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
              d.getDate()
            ).padStart(2, '0')}`;
        if (key === todayKey) todayCount++;
      }
    }

    return { wordCount, phrasalCount, idiomCount, todayCount };
  }, [words]);

  const groupedWords = useMemo(() => {
    if (activeView === 'hub') return [];

    const byCategory = words.filter((item) => classifyEntry(item) === activeView);
    const filtered =
      selectedLevel === 'Tümü'
        ? byCategory
        : byCategory.filter((item) => (item.cefr_level || 'B2').toUpperCase() === selectedLevel);

    const sorted = [...filtered].sort((a, b) =>
      a.word.toLowerCase().localeCompare(b.word.toLowerCase(), 'en')
    );

    const groups: { letter: string; items: SavedWord[] }[] = [];
    for (const item of sorted) {
      const letter = item.word.trim().charAt(0).toUpperCase() || '#';
      const existingGroup = groups.find((g) => g.letter === letter);
      if (existingGroup) {
        existingGroup.items.push(item);
      } else {
        groups.push({ letter, items: [item] });
      }
    }
    return groups;
  }, [words, activeView, selectedLevel]);

  // 4 KARTLI ANA SÖZLÜĞÜM MENÜSÜ
  if (activeView === 'hub') {
    return (
      <ImageBackground source={bgSource} style={styles.backgroundImage}>
        <LinearGradient
          colors={['rgba(26, 11, 46, 0.6)', 'rgba(26, 11, 46, 0.9)', 'rgba(26, 11, 46, 1)']}
          style={styles.overlay}
        >
          <SafeAreaView style={styles.container}>
            <View style={styles.header}>
              <TouchableOpacity
                onPress={() => navigation.navigate('Home')}
                style={styles.iconButton}
                activeOpacity={0.7}
              >
                <Ionicons name="arrow-back" size={22} color="#C4B5FD" />
              </TouchableOpacity>

              <Text style={styles.title}>Sözlüğüm</Text>

              <View style={styles.totalBadge}>
                <Text style={styles.totalBadgeText}>{words.length}</Text>
              </View>
            </View>

            {isLoading ? (
              <View style={styles.centerState}>
                <ActivityIndicator size="large" color="#FEF08A" />
                <Text style={styles.stateSubtitle}>Sözlüğün hazırlanıyor...</Text>
              </View>
            ) : (
              <ScrollView
                contentContainerStyle={styles.hubScroll}
                showsVerticalScrollIndicator={false}
                refreshControl={
                  <RefreshControl
                    refreshing={refreshing}
                    onRefresh={() => {
                      setRefreshing(true);
                      fetchWords();
                    }}
                    tintColor="#FEF08A"
                  />
                }
              >
                <Text style={styles.hubIntro}>
                  Öğrendiğin ifadeleri kategorilerine göre incele veya son 7 günün kayıtlarına göz at.
                </Text>

                <View style={styles.hubGrid}>
                  <TouchableOpacity
                    style={styles.hubCardWrap}
                    activeOpacity={0.85}
                    onPress={() => {
                      setSelectedLevel('Tümü');
                      setActiveView('word');
                    }}
                  >
                    <BlurView intensity={40} tint="dark" style={[styles.hubCard, styles.hubCardYellow]}>
                      <View style={[styles.hubIconCircle, { backgroundColor: 'rgba(254, 240, 138, 0.16)' }]}>
                        <Ionicons name="book-outline" size={26} color="#FEF08A" />
                      </View>
                      <Text style={styles.hubCardTitle}>Kelimeler</Text>
                      <Text style={styles.hubCardDesc}>CEFR seviyeli tekil kelimeler</Text>
                      <View style={styles.hubCountRow}>
                        <Text style={[styles.hubCountNum, { color: '#FEF08A' }]}>{counts.wordCount}</Text>
                        <Ionicons name="chevron-forward" size={16} color="#FEF08A" />
                      </View>
                    </BlurView>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.hubCardWrap}
                    activeOpacity={0.85}
                    onPress={() => {
                      setSelectedLevel('Tümü');
                      setActiveView('phrasal_verb');
                    }}
                  >
                    <BlurView intensity={40} tint="dark" style={[styles.hubCard, styles.hubCardTeal]}>
                      <View style={[styles.hubIconCircle, { backgroundColor: 'rgba(45, 212, 191, 0.16)' }]}>
                        <Ionicons name="git-merge-outline" size={26} color="#2DD4BF" />
                      </View>
                      <Text style={styles.hubCardTitle}>Phrasal Verbs</Text>
                      <Text style={styles.hubCardDesc}>Fiil + edat birleşimleri</Text>
                      <View style={styles.hubCountRow}>
                        <Text style={[styles.hubCountNum, { color: '#2DD4BF' }]}>{counts.phrasalCount}</Text>
                        <Ionicons name="chevron-forward" size={16} color="#2DD4BF" />
                      </View>
                    </BlurView>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.hubCardWrap}
                    activeOpacity={0.85}
                    onPress={() => {
                      setSelectedLevel('Tümü');
                      setActiveView('idiom');
                    }}
                  >
                    <BlurView intensity={40} tint="dark" style={[styles.hubCard, styles.hubCardPink]}>
                      <View style={[styles.hubIconCircle, { backgroundColor: 'rgba(244, 114, 182, 0.16)' }]}>
                        <Ionicons name="sparkles-outline" size={26} color="#F472B6" />
                      </View>
                      <Text style={styles.hubCardTitle}>Deyimler</Text>
                      <Text style={styles.hubCardDesc}>Günlük İngilizce kalıplar</Text>
                      <View style={styles.hubCountRow}>
                        <Text style={[styles.hubCountNum, { color: '#F472B6' }]}>{counts.idiomCount}</Text>
                        <Ionicons name="chevron-forward" size={16} color="#F472B6" />
                      </View>
                    </BlurView>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.hubCardWrap}
                    activeOpacity={0.85}
                    onPress={() => navigation.navigate('DailyRecords')}
                  >
                    <BlurView intensity={40} tint="dark" style={[styles.hubCard, styles.hubCardPurple]}>
                      <View style={[styles.hubIconCircle, { backgroundColor: 'rgba(196, 181, 253, 0.18)' }]}>
                        <Ionicons name="calendar-outline" size={26} color="#C4B5FD" />
                      </View>
                      <Text style={styles.hubCardTitle}>Günlük Kayıtlar</Text>
                      <Text style={styles.hubCardDesc}>Son 7 günün özet akışı</Text>
                      <View style={styles.hubCountRow}>
                        <Text style={[styles.hubCountNum, { color: '#C4B5FD' }]}>
                          Bugün {counts.todayCount}
                        </Text>
                        <Ionicons name="chevron-forward" size={16} color="#C4B5FD" />
                      </View>
                    </BlurView>
                  </TouchableOpacity>
                </View>
              </ScrollView>
            )}
          </SafeAreaView>
        </LinearGradient>
      </ImageBackground>
    );
  }

  // SEÇİLEN KATEGORİ LİSTESİ (KELİMELER / PHRASAL VERBS / DEYİMLER)
  const meta = VIEW_META[activeView];

  return (
    <ImageBackground source={bgSource} style={styles.backgroundImage}>
      <LinearGradient
        colors={['rgba(26, 11, 46, 0.6)', 'rgba(26, 11, 46, 0.9)', 'rgba(26, 11, 46, 1)']}
        style={styles.overlay}
      >
        <SafeAreaView style={styles.container}>
          <View style={styles.header}>
            <TouchableOpacity
              onPress={() => {
                stopNaturalAudio();
                setActiveView('hub');
              }}
              style={styles.iconButton}
              activeOpacity={0.7}
            >
              <Ionicons name="arrow-back" size={22} color="#C4B5FD" />
            </TouchableOpacity>

            <Text style={styles.title}>{meta.title}</Text>

            <TouchableOpacity
              onPress={() => navigation.navigate('DailyRecords')}
              style={styles.dailyRecordsButton}
              activeOpacity={0.8}
            >
              <Ionicons name="calendar-outline" size={15} color="#FEF08A" />
              <Text style={styles.dailyRecordsText}>Günlük</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.levelBarWrap}>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.levelBar}
            >
              {LEVELS.map((lvl) => {
                const isActive = selectedLevel === lvl;
                return (
                  <TouchableOpacity
                    key={lvl}
                    style={[styles.levelChip, isActive && styles.levelChipActive]}
                    onPress={() => setSelectedLevel(lvl)}
                    activeOpacity={0.8}
                  >
                    <Text style={[styles.levelChipText, isActive && styles.levelChipTextActive]}>
                      {lvl}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>

          {isLoading ? (
            <View style={styles.centerState}>
              <ActivityIndicator size="large" color="#FEF08A" />
              <Text style={styles.stateSubtitle}>Kayıtlar yükleniyor...</Text>
            </View>
          ) : groupedWords.length === 0 ? (
            <View style={styles.centerState}>
              <Ionicons name="book-outline" size={52} color="#C4B5FD" />
              <Text style={styles.stateTitle}>
                {selectedLevel === 'Tümü'
                  ? meta.emptyTitle
                  : `${selectedLevel} Seviyesinde Kayıt Yok`}
              </Text>
              <Text style={styles.stateSubtitle}>{meta.emptySub}</Text>
            </View>
          ) : (
            <ScrollView
              contentContainerStyle={styles.scroll}
              showsVerticalScrollIndicator={false}
              refreshControl={
                <RefreshControl
                  refreshing={refreshing}
                  onRefresh={() => {
                    setRefreshing(true);
                    fetchWords();
                  }}
                  tintColor="#FEF08A"
                />
              }
            >
              {groupedWords.map((group) => (
                <View key={group.letter} style={styles.letterSection}>
                  <View style={styles.letterHeader}>
                    <Text style={styles.letterText}>{group.letter}</Text>
                    <View style={styles.letterLine} />
                  </View>

                  {group.items.map((item) => {
                    const cleanKey = item.word.trim().toLowerCase();
                    const phonetic = phoneticsMap[cleanKey];
                    const posLabel = posMap[cleanKey];
                    const isTrOpen = !!visibleContextTrIds[item.id];
                    const isTrLoading = !!loadingContextTrIds[item.id];
                    const trText = item.context_translation || '';
                    const isCtxPlaying = playingAudioKey === `ctx-${item.id}`;

                    return (
                      <BlurView key={item.id} intensity={35} tint="dark" style={styles.wordCard}>
                        <View style={styles.wordHeader}>
                          <View style={styles.wordTitleWrap}>
                            <Text style={styles.wordTitle}>{item.word}</Text>
                            <View style={styles.levelBadge}>
                              <Text style={styles.levelBadgeText}>{item.cefr_level || 'B2'}</Text>
                            </View>
                            {posLabel ? (
                              <View style={styles.posBadge}>
                                <Text style={styles.posBadgeText}>{posLabel}</Text>
                              </View>
                            ) : activeView !== 'word' ? (
                              <View style={[styles.posBadge, { borderColor: meta.accent }]}>
                                <Text style={[styles.posBadgeText, { color: meta.accent }]}>
                                  {meta.badge}
                                </Text>
                              </View>
                            ) : null}
                          </View>
                          <TouchableOpacity
                            onPress={() => confirmDeleteWord(item)}
                            style={styles.deleteButton}
                          >
                            <Ionicons name="trash-outline" size={18} color="#F43F5E" />
                          </TouchableOpacity>
                        </View>

                        <View style={styles.pronunciationRow}>
                          <TouchableOpacity
                            style={styles.accentChip}
                            onPress={() => handleSpeakWord(item.word, 'en-GB', `gb-${item.id}`)}
                            activeOpacity={0.75}
                          >
                            <Text style={styles.accentLabel}>UK</Text>
                            {playingAudioKey === `gb-${item.id}` ? (
                              <ActivityIndicator
                                size="small"
                                color="#FEF08A"
                                style={{ transform: [{ scale: 0.7 }] }}
                              />
                            ) : (
                              <Ionicons name="volume-medium" size={14} color="#FEF08A" />
                            )}
                          </TouchableOpacity>

                          {phonetic ? <Text style={styles.ipaText}>{phonetic}</Text> : null}

                          <TouchableOpacity
                            style={styles.accentChip}
                            onPress={() => handleSpeakWord(item.word, 'en-US', `us-${item.id}`)}
                            activeOpacity={0.75}
                          >
                            <Text style={styles.accentLabel}>US</Text>
                            {playingAudioKey === `us-${item.id}` ? (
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

                        <Text style={styles.wordTranslation}>{item.translation}</Text>
                        {item.definition ? (
                          <Text style={styles.wordDefinition}>{item.definition}</Text>
                        ) : null}

                        {item.context_sentence ? (
                          <View style={styles.contextBox}>
                            <View style={styles.boxHeaderRow}>
                              <Text style={styles.contextLabel}>Bağlam</Text>
                              <TouchableOpacity
                                style={styles.sentenceSpeakBtn}
                                onPress={() => handleSpeakContext(item)}
                                disabled={isCtxPlaying}
                                activeOpacity={0.7}
                              >
                                {isCtxPlaying ? (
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
                              {item.context_sentence.split(/\s+/).map((tok, idx) => (
                                <TouchableOpacity
                                  key={`${item.id}-${idx}-${tok}`}
                                  onPress={() => handleSentenceWordTap(tok, item.context_sentence)}
                                  activeOpacity={0.65}
                                >
                                  <Text style={styles.contextText}>{tok} </Text>
                                </TouchableOpacity>
                              ))}
                            </View>

                            <TouchableOpacity
                              style={styles.trToggleBtn}
                              onPress={() => handleToggleContextTranslation(item)}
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
                                <Text style={styles.contextTrText}>
                                  {trText || 'Çeviri bulunamadı.'}
                                </Text>
                              )
                            ) : null}
                          </View>
                        ) : null}
                      </BlurView>
                    );
                  })}
                </View>
              ))}
            </ScrollView>
          )}

          <WordLookupModal
            visible={!!lookupTarget}
            word={lookupTarget?.word || ''}
            contextSentence={lookupTarget?.contextSentence || ''}
            onClose={() => setLookupTarget(null)}
            onWordSaved={() => fetchWords()}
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
    paddingHorizontal: 18,
    paddingVertical: 12,
  },
  iconButton: {
    padding: 8,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(196, 181, 253, 0.2)',
  },
  title: { fontSize: 20, fontWeight: 'bold', color: '#FDF4FF', letterSpacing: 0.3 },
  totalBadge: {
    backgroundColor: 'rgba(254, 240, 138, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(254, 240, 138, 0.4)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
  },
  totalBadgeText: { color: '#FEF08A', fontSize: 13, fontWeight: 'bold' },
  dailyRecordsButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: 'rgba(254, 240, 138, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(254, 240, 138, 0.4)',
  },
  dailyRecordsText: {
    color: '#FEF08A',
    fontSize: 12,
    fontWeight: '700',
  },

  // 4 KARTLI HUB STİLLERİ
  hubScroll: { paddingHorizontal: 20, paddingTop: 6, paddingBottom: 30 },
  hubIntro: {
    color: '#C4B5FD',
    fontSize: 14,
    lineHeight: 20,
    marginBottom: 18,
  },
  hubGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 14,
  },
  hubCardWrap: {
    width: '47.5%',
  },
  hubCard: {
    backgroundColor: 'rgba(30, 15, 50, 0.5)',
    borderRadius: 24,
    padding: 18,
    minHeight: 182,
    justifyContent: 'space-between',
    borderWidth: 1.2,
    overflow: 'hidden',
  },
  hubCardYellow: { borderColor: 'rgba(254, 240, 138, 0.38)' },
  hubCardTeal: { borderColor: 'rgba(45, 212, 191, 0.38)' },
  hubCardPink: { borderColor: 'rgba(244, 114, 182, 0.38)' },
  hubCardPurple: { borderColor: 'rgba(196, 181, 253, 0.38)' },
  hubIconCircle: {
    width: 48,
    height: 48,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  hubCardTitle: {
    color: '#FDF4FF',
    fontSize: 17,
    fontWeight: 'bold',
    marginBottom: 4,
  },
  hubCardDesc: {
    color: '#C4B5FD',
    fontSize: 12,
    lineHeight: 17,
    marginBottom: 14,
  },
  hubCountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.08)',
  },
  hubCountNum: {
    fontSize: 14,
    fontWeight: 'bold',
  },

  levelBarWrap: { marginBottom: 12 },
  levelBar: { paddingHorizontal: 20, gap: 10 },
  levelChip: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 14,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    borderWidth: 1,
    borderColor: 'rgba(196, 181, 253, 0.2)',
  },
  levelChipActive: {
    backgroundColor: '#FEF08A',
    borderColor: '#FEF08A',
  },
  levelChipText: { color: '#C4B5FD', fontSize: 14, fontWeight: '600' },
  levelChipTextActive: { color: '#1E1B4B', fontWeight: 'bold' },
  centerState: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32 },
  stateTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#FDF4FF',
    marginTop: 14,
    marginBottom: 8,
    textAlign: 'center',
  },
  stateSubtitle: {
    fontSize: 14,
    color: '#C4B5FD',
    textAlign: 'center',
    lineHeight: 21,
    marginTop: 8,
  },
  scroll: { paddingHorizontal: 20, paddingBottom: 24 },
  letterSection: { marginBottom: 12 },
  letterHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 10, gap: 10 },
  letterText: { color: '#FEF08A', fontSize: 18, fontWeight: 'bold' },
  letterLine: { flex: 1, height: 1, backgroundColor: 'rgba(254, 240, 138, 0.2)' },
  wordCard: {
    backgroundColor: 'rgba(30, 15, 50, 0.42)',
    padding: 18,
    borderRadius: 22,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: 'rgba(254, 240, 138, 0.22)',
    overflow: 'hidden',
  },
  wordHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  wordTitleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    flex: 1,
  },
  wordTitle: {
    color: '#FDF4FF',
    fontSize: 22,
    fontWeight: 'bold',
    textTransform: 'capitalize',
  },
  levelBadge: {
    backgroundColor: 'rgba(254, 240, 138, 0.18)',
    borderWidth: 1,
    borderColor: 'rgba(254, 240, 138, 0.45)',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
  },
  levelBadgeText: { color: '#FEF08A', fontSize: 12, fontWeight: 'bold' },
  posBadge: {
    backgroundColor: 'rgba(196, 181, 253, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(196, 181, 253, 0.4)',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
  },
  posBadgeText: { color: '#DDD6FE', fontSize: 11, fontWeight: '600' },
  deleteButton: {
    backgroundColor: 'rgba(244, 63, 94, 0.12)',
    padding: 8,
    borderRadius: 10,
  },
  pronunciationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 10,
  },
  accentChip: {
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
  ipaText: { color: '#C4B5FD', fontSize: 13, fontStyle: 'italic' },
  wordTranslation: { color: '#FEF08A', fontSize: 16, fontWeight: '600', marginBottom: 6 },
  wordDefinition: { color: '#C4B5FD', fontSize: 14, marginBottom: 12, lineHeight: 20 },
  contextBox: {
    backgroundColor: 'rgba(0, 0, 0, 0.28)',
    padding: 12,
    borderRadius: 12,
    borderLeftWidth: 2,
    borderLeftColor: '#FEF08A',
  },
  boxHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  sentenceSpeakBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    padding: 6,
    borderRadius: 50,
  },
  contextLabel: {
    color: '#94A3B8',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.6,
  },
  clickableSentenceWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
  },
  contextText: { color: '#E2E8F0', fontSize: 13, fontStyle: 'italic', lineHeight: 20 },
  trToggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 5,
    marginTop: 8,
    backgroundColor: 'rgba(196, 181, 253, 0.12)',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 8,
  },
  trToggleText: { color: '#DDD6FE', fontSize: 11, fontWeight: '600' },
  contextTrText: {
    color: '#FEF08A',
    fontSize: 13,
    fontStyle: 'italic',
    lineHeight: 19,
    marginTop: 7,
  },
});