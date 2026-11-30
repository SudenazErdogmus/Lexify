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

type EntryCategory = 'word' | 'phrasal_verb' | 'idiom';
type CategoryFilter = 'all' | EntryCategory;

const PHRASAL_PARTICLES = new Set([
  'up', 'down', 'in', 'out', 'on', 'off', 'away', 'back', 'over',
  'through', 'around', 'about', 'into', 'onto', 'after', 'for',
  'with', 'by', 'across', 'along', 'apart', 'aside', 'forward',
  'together', 'under', 'without',
]);

const CATEGORY_TABS: { key: CategoryFilter; label: string }[] = [
  { key: 'all', label: 'Tümü' },
  { key: 'word', label: 'Kelimeler' },
  { key: 'phrasal_verb', label: 'Phrasal Verbs' },
  { key: 'idiom', label: 'Deyimler' },
];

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

interface DaySlot {
  dateKey: string;
  shortLabel: string;
  fullLabel: string;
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

function buildRollingSevenDays(): DaySlot[] {
  const dayNamesShort = ['Paz', 'Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt'];
  const dayNamesFull = [
    'Pazar',
    'Pazartesi',
    'Salı',
    'Çarşamba',
    'Perşembe',
    'Cuma',
    'Cumartesi',
  ];
  const slots: DaySlot[] = [];
  const now = new Date();

  for (let offset = 6; offset >= 0; offset--) {
    const d = new Date(now);
    d.setDate(now.getDate() - offset);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    slots.push({
      dateKey: `${yyyy}-${mm}-${dd}`,
      shortLabel: dayNamesShort[d.getDay()],
      fullLabel: `${dayNamesFull[d.getDay()]} (${dd}.${mm})`,
    });
  }
  return slots;
}

function getLocalDateKey(isoStr?: string): string {
  if (!isoStr) return '';
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return isoStr.slice(0, 10);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export default function DailyRecordsScreen({ navigation }: any) {
  const daySlots = useMemo(() => buildRollingSevenDays(), []);
  const todayKey = daySlots[daySlots.length - 1]?.dateKey || '';

  const [words, setWords] = useState<SavedWord[]>([]);
  const [selectedDayKey, setSelectedDayKey] = useState<string>(todayKey);
  const [selectedCategory, setSelectedCategory] = useState<CategoryFilter>('all');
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
      const res = await fetch(`${API_URL}/api/contextual-words/`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data: SavedWord[] = await res.json();
        setWords(data);
        enrichWordMetadata(data);
      }
    } catch {
      Alert.alert('Hata', 'Günlük kayıtlar yüklenirken sunucuya ulaşılamadı.');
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

  const activeDaySlot = useMemo(
    () => daySlots.find((d) => d.dateKey === selectedDayKey) || daySlots[daySlots.length - 1],
    [daySlots, selectedDayKey]
  );

  const allDayWords = useMemo(() => {
    return words
      .filter((item) => getLocalDateKey(item.created_at) === activeDaySlot.dateKey)
      .sort((a, b) => a.word.toLowerCase().localeCompare(b.word.toLowerCase(), 'en'));
  }, [words, activeDaySlot]);

  const filteredDayWords = useMemo(() => {
    if (selectedCategory === 'all') return allDayWords;
    return allDayWords.filter((item) => classifyEntry(item) === selectedCategory);
  }, [allDayWords, selectedCategory]);

  return (
    <ImageBackground source={bgSource} style={styles.backgroundImage}>
      <LinearGradient
        colors={['rgba(26, 11, 46, 0.6)', 'rgba(26, 11, 46, 0.9)', 'rgba(26, 11, 46, 1)']}
        style={styles.overlay}
      >
        <SafeAreaView style={styles.container}>
          <View style={styles.header}>
            <TouchableOpacity
              onPress={() => navigation.goBack()}
              style={styles.iconButton}
              activeOpacity={0.7}
            >
              <Ionicons name="arrow-back" size={22} color="#C4B5FD" />
            </TouchableOpacity>

            <Text style={styles.title}>Günlük Kayıtlar</Text>

            <View style={styles.countBadge}>
              <Text style={styles.countBadgeText}>{filteredDayWords.length}</Text>
            </View>
          </View>

          <View style={styles.dayBarWrap}>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.dayBar}
            >
              {daySlots.map((slot) => {
                const isSelected = slot.dateKey === activeDaySlot.dateKey;
                const isToday = slot.dateKey === todayKey;
                const count = words.filter(
                  (w) => getLocalDateKey(w.created_at) === slot.dateKey
                ).length;

                return (
                  <TouchableOpacity
                    key={slot.dateKey}
                    style={[styles.dayChip, isSelected && styles.dayChipActive]}
                    onPress={() => setSelectedDayKey(slot.dateKey)}
                    activeOpacity={0.8}
                  >
                    <Text style={[styles.dayChipText, isSelected && styles.dayChipTextActive]}>
                      {slot.shortLabel}
                      {isToday ? ' • Bugün' : ''}
                    </Text>
                    <View style={[styles.dayPill, isSelected && styles.dayPillActive]}>
                      <Text style={[styles.dayPillText, isSelected && styles.dayPillTextActive]}>
                        {count}
                      </Text>
                    </View>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>

          <View style={styles.catBarWrap}>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.dayBar}
            >
              {CATEGORY_TABS.map((tab) => {
                const isActive = selectedCategory === tab.key;
                const catCount =
                  tab.key === 'all'
                    ? allDayWords.length
                    : allDayWords.filter((w) => classifyEntry(w) === tab.key).length;

                return (
                  <TouchableOpacity
                    key={tab.key}
                    style={[styles.catChip, isActive && styles.catChipActive]}
                    onPress={() => setSelectedCategory(tab.key)}
                    activeOpacity={0.8}
                  >
                    <Text style={[styles.catChipText, isActive && styles.catChipTextActive]}>
                      {tab.label} ({catCount})
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>

          <View style={styles.infoBanner}>
            <Ionicons name="refresh-circle-outline" size={16} color="#FEF08A" />
            <Text style={styles.infoBannerText}>
              {activeDaySlot.fullLabel} • Liste her gün kayan 7 günlük pencereyle güncellenir
            </Text>
          </View>

          {isLoading ? (
            <View style={styles.centerState}>
              <ActivityIndicator size="large" color="#FEF08A" />
              <Text style={styles.stateSubtitle}>Günlük kayıtlar yükleniyor...</Text>
            </View>
          ) : filteredDayWords.length === 0 ? (
            <View style={styles.centerState}>
              <Ionicons name="calendar-clear-outline" size={52} color="#C4B5FD" />
              <Text style={styles.stateTitle}>Bu Kategoride Kayıt Yok</Text>
              <Text style={styles.stateSubtitle}>
                {activeDaySlot.fullLabel} tarihinde bu kategoriye eklenen ifade olduğunda burada listelenir.
              </Text>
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
              {filteredDayWords.map((item) => {
                const cleanKey = item.word.trim().toLowerCase();
                const cat = classifyEntry(item);
                const phonetic = phoneticsMap[cleanKey];
                const posLabel =
                  cat === 'phrasal_verb'
                    ? 'Phrasal Verb'
                    : cat === 'idiom'
                    ? 'Deyim'
                    : posMap[cleanKey];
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
                        ) : null}
                      </View>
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
  countBadge: {
    backgroundColor: 'rgba(254, 240, 138, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(254, 240, 138, 0.4)',
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 12,
  },
  countBadgeText: { color: '#FEF08A', fontSize: 13, fontWeight: 'bold' },
  dayBarWrap: { marginBottom: 8 },
  catBarWrap: { marginBottom: 10 },
  dayBar: { paddingHorizontal: 20, gap: 8 },
  dayChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: 14,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    borderWidth: 1,
    borderColor: 'rgba(196, 181, 253, 0.22)',
  },
  dayChipActive: {
    backgroundColor: '#FEF08A',
    borderColor: '#FEF08A',
  },
  dayChipText: { color: '#C4B5FD', fontSize: 13, fontWeight: '600' },
  dayChipTextActive: { color: '#1E1B4B', fontWeight: 'bold' },
  dayPill: {
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 8,
  },
  dayPillActive: {
    backgroundColor: 'rgba(30, 27, 75, 0.18)',
  },
  dayPillText: { color: '#FDF4FF', fontSize: 11, fontWeight: '700' },
  dayPillTextActive: { color: '#1E1B4B' },
  catChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    borderWidth: 1,
    borderColor: 'rgba(196, 181, 253, 0.2)',
  },
  catChipActive: {
    backgroundColor: 'rgba(45, 212, 191, 0.2)',
    borderColor: '#2DD4BF',
  },
  catChipText: { color: '#C4B5FD', fontSize: 12, fontWeight: '600' },
  catChipTextActive: { color: '#2DD4BF', fontWeight: 'bold' },
  infoBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    marginHorizontal: 20,
    marginBottom: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 12,
    backgroundColor: 'rgba(254, 240, 138, 0.09)',
    borderWidth: 1,
    borderColor: 'rgba(254, 240, 138, 0.22)',
  },
  infoBannerText: { color: '#DDD6FE', fontSize: 12, flex: 1 },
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