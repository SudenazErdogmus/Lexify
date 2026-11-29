import React, { useState, useEffect } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  Modal,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import * as Speech from 'expo-speech';
import { setAudioModeAsync } from 'expo-audio';
import AsyncStorage from '@react-native-async-storage/async-storage';

const API_URL = 'http://192.168.1.107:8000';

interface WordLookupModalProps {
  visible: boolean;
  word: string;
  contextSentence?: string;
  initialTranslation?: string;
  initialDefinition?: string;
  initialLevel?: string;
  onClose: () => void;
  onWordSaved?: () => void;
}

export default function WordLookupModal({
  visible,
  word,
  contextSentence = '',
  initialTranslation = '',
  initialDefinition = '',
  initialLevel = 'B2',
  onClose,
  onWordSaved,
}: WordLookupModalProps) {
  const [level, setLevel] = useState(initialLevel || 'B2');
  const [pos, setPos] = useState('');
  const [phonetic, setPhonetic] = useState('');
  const [translation, setTranslation] = useState(initialTranslation);
  const [definition, setDefinition] = useState(initialDefinition);
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isSaved, setIsSaved] = useState(false);
  const [voices, setVoices] = useState<{ us?: string; gb?: string }>({});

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
      } catch {
        // Sessiz geç
      }
    };
    loadVoices();
  }, []);

  useEffect(() => {
    if (!visible || !word) return;
    let cancelled = false;

    const cleanWord = word.trim().toLowerCase();
    setLevel(initialLevel || 'B2');
    setPos('');
    setPhonetic('');
    setTranslation(initialTranslation || '');
    setDefinition(initialDefinition || '');
    setIsSaved(false);
    setIsLoading(true);

    (async () => {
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
            context: contextSentence,
          }),
        });
        const data = await res.json();
        if (cancelled) return;
        if (res.ok) {
          setLevel(data.seviye || initialLevel || 'B2');
          setPos(data.tur || '');
          setPhonetic(data.fonetik || '');
          setTranslation(data.turkce_ceviri || initialTranslation || 'Çeviri bulunamadı');
          setDefinition(data.ingilizce_tanim || initialDefinition || '');
        } else if (!initialTranslation) {
          setTranslation('Anlam getirilemedi');
        }
      } catch {
        if (!cancelled && !initialTranslation) {
          setTranslation('Sunucuya ulaşılamadı');
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [visible, word, contextSentence, initialLevel, initialTranslation, initialDefinition]);

  const speakWord = async (accent: 'en-US' | 'en-GB') => {
    if (!word) return;
    try {
      await setAudioModeAsync({
        allowsRecording: false,
        playsInSilentMode: true,
      });
      const speaking = await Speech.isSpeakingAsync();
      if (speaking) {
        await Speech.stop();
      }
      const voiceId = accent === 'en-GB' ? voices.gb : voices.us;
      Speech.speak(word, {
        language: accent,
        voice: voiceId,
        rate: 0.9,
        pitch: 1.0,
        onError: () => {
          Speech.speak(word, { language: 'en', rate: 0.9 });
        },
      });
    } catch {
      // Sessiz geç
    }
  };

  const handleSave = async () => {
    if (!word || isSaving || isSaved) return;
    setIsSaving(true);
    try {
      const token = await AsyncStorage.getItem('userToken');
      const res = await fetch(`${API_URL}/api/contextual-words/`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          word: word.trim().toLowerCase(),
          cefr_level: level || 'B2',
          translation,
          definition,
          context_sentence: contextSentence,
          status: 'new',
        }),
      });
      if (res.ok) {
        setIsSaved(true);
        onWordSaved?.();
      }
    } catch {
      // Sessiz geç
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <BlurView intensity={65} tint="dark" style={styles.card}>
          <View style={styles.headerRow}>
            <View style={styles.titleWrap}>
              <Text style={styles.wordTitle}>{word}</Text>
              {!isLoading && level ? (
                <View style={styles.levelBadge}>
                  <Text style={styles.levelBadgeText}>{level}</Text>
                </View>
              ) : null}
              {!isLoading && pos ? (
                <View style={styles.posBadge}>
                  <Text style={styles.posBadgeText}>{pos}</Text>
                </View>
              ) : null}
            </View>
          </View>

          {isLoading ? (
            <View style={styles.loadingWrap}>
              <ActivityIndicator size="small" color="#FEF08A" />
              <Text style={styles.loadingText}>Anlamı getiriliyor...</Text>
            </View>
          ) : (
            <>
              <View style={styles.pronunciationRow}>
                <TouchableOpacity
                  style={styles.accentButton}
                  onPress={() => speakWord('en-GB')}
                  activeOpacity={0.75}
                >
                  <Text style={styles.accentLabel}>UK</Text>
                  <Ionicons name="volume-medium" size={14} color="#FEF08A" />
                </TouchableOpacity>

                {phonetic ? <Text style={styles.phoneticText}>{phonetic}</Text> : null}

                <TouchableOpacity
                  style={styles.accentButton}
                  onPress={() => speakWord('en-US')}
                  activeOpacity={0.75}
                >
                  <Text style={styles.accentLabel}>US</Text>
                  <Ionicons name="volume-medium" size={14} color="#FEF08A" />
                </TouchableOpacity>
              </View>

              <Text style={styles.translationText}>{translation}</Text>

              <View style={styles.actions}>
                <TouchableOpacity
                  style={[styles.saveBtn, isSaved && styles.savedBtn]}
                  onPress={handleSave}
                  disabled={isSaving || isSaved}
                  activeOpacity={0.85}
                >
                  {isSaving ? (
                    <ActivityIndicator size="small" color="#1E1B4B" />
                  ) : (
                    <>
                      <Ionicons
                        name={isSaved ? 'checkmark-circle' : 'add-circle-outline'}
                        size={18}
                        color="#1E1B4B"
                      />
                      <Text style={styles.saveBtnText}>
                        {isSaved ? 'Sözlüğe Eklendi' : 'Sözlüğüme Ekle'}
                      </Text>
                    </>
                  )}
                </TouchableOpacity>

                <TouchableOpacity style={styles.closeBtn} onPress={onClose} activeOpacity={0.8}>
                  <Text style={styles.closeBtnText}>Kapat</Text>
                </TouchableOpacity>
              </View>
            </>
          )}
        </BlurView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(12, 5, 24, 0.72)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 28,
  },
  card: {
    width: '100%',
    backgroundColor: 'rgba(30, 15, 55, 0.94)',
    borderRadius: 24,
    padding: 24,
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: 'rgba(254, 240, 138, 0.35)',
    overflow: 'hidden',
  },
  headerRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  titleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  wordTitle: {
    color: '#FDF4FF',
    fontSize: 24,
    fontWeight: 'bold',
    textTransform: 'capitalize',
  },
  levelBadge: {
    backgroundColor: 'rgba(254, 240, 138, 0.18)',
    borderWidth: 1,
    borderColor: 'rgba(254, 240, 138, 0.45)',
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 10,
  },
  levelBadgeText: { color: '#FEF08A', fontSize: 12, fontWeight: 'bold' },
  posBadge: {
    backgroundColor: 'rgba(196, 181, 253, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(196, 181, 253, 0.4)',
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 10,
  },
  posBadgeText: { color: '#DDD6FE', fontSize: 11, fontWeight: '600' },
  loadingWrap: { paddingVertical: 20, alignItems: 'center' },
  loadingText: { color: '#C4B5FD', fontSize: 14, marginTop: 10 },
  pronunciationRow: {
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
  translationText: {
    width: '100%',
    color: '#FEF08A',
    fontSize: 19,
    fontWeight: '700',
    marginBottom: 20,
  },
  actions: { width: '100%', gap: 10 },
  saveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#FEF08A',
    paddingVertical: 13,
    borderRadius: 14,
  },
  savedBtn: { backgroundColor: '#86EFAC' },
  saveBtnText: { color: '#1E1B4B', fontSize: 15, fontWeight: 'bold' },
  closeBtn: { alignItems: 'center', paddingVertical: 10 },
  closeBtnText: { color: '#C4B5FD', fontSize: 14, fontWeight: '600' },
});