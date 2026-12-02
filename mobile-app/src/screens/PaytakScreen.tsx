import React, {
  useCallback,
  useMemo,
  useState,
  useEffect,
  useRef,
} from 'react';

import {
  ActivityIndicator,
  AppState,
  Image,
  useWindowDimensions,
  NativeModules,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  Alert,
} from 'react-native';

import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { createAccountStorage } from '../utils/accountStorage';

type Task = {
  key: string;
  title: string;
  target: number;
  progress: number;
  reward: number;
  completed: boolean;
};

type Report = {
  gold: number;
  day: string;
  streak: number;
  earned_today: number;
  tasks: Task[];
};

type GameSession = {
  user_id: string;
  username: string;
  gold: number;
  game_token: string;
  expires_in: number;
};

const API_BASE = 'http://127.0.0.1:8000/api';
const API = `${API_BASE}/paytak/tasks/`;
const GAME_SESSION_API = `${API_BASE}/paytak/game/session/`;

const cover = require('../../assets/images/PaytakWorld_Cover.png');

const taskIcons: Record<string, keyof typeof Ionicons.glyphMap> = {
  login: 'log-in-outline',
  text: 'document-text-outline',
  image: 'image-outline',
  video: 'film-outline',
  words: 'book-outline',
  cards: 'layers-outline',
  set: 'layers-outline',
};

function Coin({ size = 23 }: { size?: number }) {
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: '#F5BE42',
        borderWidth: 2,
        borderColor: '#FFEBA0',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <View
        style={{
          width: size - 8,
          height: size - 8,
          borderRadius: size / 2,
          borderWidth: 1,
          borderColor: '#B77A16',
          backgroundColor: '#E5A426',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Text
          style={{
            fontSize: size * 0.48,
            color: '#FFF4BA',
            fontWeight: '900',
            includeFontPadding: false,
          }}
        >
          ★
        </Text>
      </View>
    </View>
  );
}

function countdown(day: string, now: number) {
  const end = Date.parse(day + 'T00:00:00+03:00') + 86400000;
  const minutes = Math.max(0, Math.ceil((end - now) / 60000));

  return `${Math.floor(minutes / 60)} sa ${minutes % 60} dk`;
}

export function usePaytakTasks() {
  const storage = useMemo(() => createAccountStorage(), []);

  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      let running = false;
      let controller: AbortController | undefined;

      const load = async () => {
        if (
          !active ||
          running ||
          AppState.currentState !== 'active'
        ) {
          return;
        }

        running = true;

        const current = new AbortController();
        controller = current;

        const timeout = setTimeout(
          () => current.abort(),
          12000
        );

        try {
          const token = await storage.getItem('userToken');

          if (!token || !active) {
            throw new Error('Oturum bulunamadı.');
          }

          const res = await fetch(API, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': 'application/json',
            },
            signal: current.signal,
          });

          if (!res.ok) {
            throw new Error(
              `Görevler yüklenemedi (${res.status}).`
            );
          }

          const data = await res.json();

          if (
            !Array.isArray(data.tasks) ||
            !Number.isFinite(data.gold) ||
            !/^\d{4}-\d{2}-\d{2}$/.test(data.day)
          ) {
            throw new Error('Geçersiz görev yanıtı.');
          }

          if (active) {
            setReport(data);
            setError('');
          }
        } catch (e) {
          if (active) {
            setError(
              e instanceof Error
                ? e.message
                : 'Bağlantı hatası.'
            );
          }
        } finally {
          clearTimeout(timeout);
          running = false;
        }
      };

      void load();

      const timer = setInterval(
        () => void load(),
        15000
      );

      const subscription = AppState.addEventListener(
        'change',
        state => {
          if (state === 'active') {
            void load();
          }
        }
      );

      return () => {
        active = false;
        clearInterval(timer);
        subscription.remove();
        controller?.abort();
      };
    }, [storage, retry])
  );

  return {
    report,
    error,
    refresh: () => setRetry(v => v + 1),
  };
}

function Tasks({
  report,
  error,
  refresh,
}: {
  report: Report | null;
  error: string;
  refresh: () => void;
}) {
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const id = setInterval(
      () => setNow(Date.now()),
      1000
    );

    return () => clearInterval(id);
  }, []);

  const done =
    report?.tasks.filter(t => t.completed).length ?? 0;

  const streak = report?.streak ?? 0;

  const cycle =
    streak === 0 ? 0 : ((streak - 1) % 7) + 1;

  return (
    <View style={s.panel}>
      <View style={s.row}>
        <Ionicons
          name="calendar-outline"
          size={25}
          color="#FEF08A"
        />

        <Text style={[s.title, { flex: 1 }]}>
          Günlük Görevler
        </Text>
      </View>

      {error ? (
        <View style={s.task}>
          <Text style={s.muted}>
            {report
              ? 'Son alınan bilgiler gösteriliyor. '
              : ''}
            {error}
          </Text>

          <TouchableOpacity onPress={refresh}>
            <Text style={s.gold}>Tekrar dene</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {!report ? (
        !error ? (
          <ActivityIndicator color="#FEF08A" />
        ) : null
      ) : (
        <>
          <View style={s.inline}>
            <Ionicons
              name="time-outline"
              size={16}
              color="#C4B5FD"
            />

            <Text style={s.muted}>
              Yeni görevlere {countdown(report.day, now)}
            </Text>
          </View>

          <View style={s.streak}>
            <View style={s.row}>
              <Ionicons
                name="flame"
                size={32}
                color="#FB923C"
              />

              <View style={{ flex: 1 }}>
                <Text style={s.gold}>
                  {streak} günlük seri
                </Text>

                <Text style={s.muted}>
                  Her 7 günde +10 ödül
                </Text>
              </View>

              <Coin />
            </View>

            <View style={s.days}>
              {Array.from({ length: 7 }, (_, i) => (
                <View key={i} style={s.day}>
                  <View
                    style={[
                      s.dayCircle,
                      i < cycle && s.dayDone,
                    ]}
                  >
                    <Ionicons
                      name={
                        i < cycle
                          ? 'checkmark'
                          : i === 6
                          ? 'gift-outline'
                          : 'flame-outline'
                      }
                      size={16}
                      color={
                        i < cycle
                          ? '#352044'
                          : i === 6
                          ? '#FEF08A'
                          : '#A99ABB'
                      }
                    />
                  </View>

                  <Text style={s.dayText}>
                    {i + 1}. gün
                  </Text>
                </View>
              ))}
            </View>
          </View>

          <View style={s.row}>
            <Text style={s.muted}>
              {done} / {report.tasks.length} görev tamamlandı
            </Text>

            <View style={s.inline}>
              <Text style={s.gold}>
                Bugün +{report.earned_today}
              </Text>

              <Coin size={18} />
            </View>
          </View>

          {report.tasks.map(t => (
            <View key={t.key} style={s.task}>
              <View style={s.row}>
                <Ionicons
                  name={
                    t.completed
                      ? 'checkmark-circle'
                      : taskIcons[t.key] || 'ellipse-outline'
                  }
                  size={23}
                  color={
                    t.completed ? '#86EFAC' : '#C4B5FD'
                  }
                />

                <Text style={[s.body, { flex: 1 }]}>
                  {t.title}
                </Text>

                <View style={s.inline}>
                  <Text style={s.gold}>+{t.reward}</Text>
                  <Coin size={18} />
                </View>
              </View>

              <View style={s.track}>
                <View
                  style={[
                    s.fill,
                    {
                      width: `${Math.max(
                        0,
                        Math.min(
                          100,
                          (t.progress / Math.max(1, t.target)) * 100
                        )
                      )}%`,
                      backgroundColor: t.completed
                        ? '#86EFAC'
                        : '#A78BFA',
                    },
                  ]}
                />
              </View>

              <Text
                style={[
                  s.muted,
                  t.completed && { color: '#86EFAC' },
                ]}
              >
                {t.completed
                  ? 'Ödül kazanıldı'
                  : `${t.progress} / ${t.target}`}
              </Text>
            </View>
          ))}
        </>
      )}
    </View>
  );
}

export function PaytakTasksPanel() {
  const props = usePaytakTasks();

  return <Tasks {...props} />;
}

export default function PaytakScreen() {
  const { width: screenWidth } = useWindowDimensions();

  const bannerWidth = Math.max(1, screenWidth - 36);

  const storage = useMemo(() => createAccountStorage(), []);

  const props = usePaytakTasks();

  const native = NativeModules.PaytakGame;

  const available =
    typeof native?.openGameWithSession === 'function';

  const [opening, setOpening] = useState(false);

  const openingRef = useRef(false);

  const open = async () => {
    if (!available || openingRef.current) {
      return;
    }

    openingRef.current = true;
    setOpening(true);

    const controller = new AbortController();

    const timeout = setTimeout(
      () => controller.abort(),
      15000
    );

    try {
      const token = await storage.getItem('userToken');

      if (!token) {
        throw new Error(
          'Lütfen önce hesabına giriş yap.'
        );
      }

      const response = await fetch(GAME_SESSION_API, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        signal: controller.signal,
      });

      if (response.status === 401) {
        throw new Error(
          'Oturum süren dolmuş. Yeniden giriş yap.'
        );
      }

      if (!response.ok) {
        throw new Error(
          `Oyun oturumu oluşturulamadı (${response.status}).`
        );
      }

      const session: GameSession = await response.json();

      if (
        typeof session.user_id !== 'string' ||
        !session.user_id ||
        typeof session.game_token !== 'string' ||
        !session.game_token ||
        !Number.isSafeInteger(session.gold) ||
        session.gold < 0
      ) {
        throw new Error('Geçersiz oyun oturumu.');
      }

      const currentToken = await storage.getItem('userToken');

      if (currentToken !== token) {
        throw new Error(
          'Hesap değişti. Lütfen tekrar dene.'
        );
      }

      await native.openGameWithSession(
        session.user_id,
        session.game_token,
        API_BASE
      );
    } catch (error) {
      Alert.alert(
        'PaytakWorld',
        error instanceof Error
          ? error.message
          : 'Oyun açılamadı.'
      );
    } finally {
      clearTimeout(timeout);
      openingRef.current = false;
      setOpening(false);
    }
  };

  return (
    <SafeAreaView style={s.root}>
      <LinearGradient
        colors={['#251340', '#1A0B2E', '#160A27']}
        style={{ flex: 1 }}
      >
        <ScrollView
          contentContainerStyle={s.content}
          showsVerticalScrollIndicator={false}
        >
          <View style={s.row}>
            <Text style={s.heading}>PaytakWorld</Text>

            <View style={s.balance}>
              <Coin size={28} />

              <Text style={s.balanceText}>
                {props.report?.gold ?? '—'}
              </Text>
            </View>
          </View>

          <View
            style={[
              s.hero,
              {
                width: bannerWidth,
                height: (bannerWidth * 941) / 1672,
              },
            ]}
          >
            <Image
              source={cover}
              style={s.cover}
              resizeMode="contain"
            />
          </View>

          <TouchableOpacity
            disabled={!available || opening}
            onPress={open}
            activeOpacity={0.8}
            accessibilityRole="button"
            style={
              !available || opening
                ? { opacity: 0.65 }
                : undefined
            }
          >
            <LinearGradient
              colors={['#FFF0B0', '#F4C96C']}
              style={s.play}
            >
              {opening ? (
                <ActivityIndicator color="#352044" />
              ) : (
                <Ionicons
                  name="play"
                  size={23}
                  color="#352044"
                />
              )}

              <Text style={s.playText}>
                {opening
                  ? 'PAYTAK HAZIRLANIYOR...'
                  : 'OYUNA GİR'}
              </Text>
            </LinearGradient>
          </TouchableOpacity>

          {!available && (
            <Text style={s.muted}>
              Güncel Android oyun sürümü gerekli.
            </Text>
          )}

          <Tasks {...props} />
        </ScrollView>
      </LinearGradient>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#1A0B2E',
  },

  content: {
    padding: 18,
    paddingTop: 38,
    paddingBottom: 24,
    gap: 15,
  },

  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },

  inline: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },

  heading: {
    color: '#FEF08A',
    fontSize: 24,
    fontWeight: '800',
    flexShrink: 1,
  },

  balance: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: '#80643B',
    backgroundColor: '#38264E',
    paddingHorizontal: 12,
    paddingVertical: 7,
  },

  balanceText: {
    color: '#FEF08A',
    fontSize: 22,
    fontWeight: '800',
  },

  hero: {
    borderRadius: 20,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#775591',
    backgroundColor: '#251340',
  },

  cover: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    width: '100%',
    height: '100%',
  },

  play: {
    padding: 16,
    borderRadius: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 9,
  },

  playText: {
    color: '#352044',
    fontSize: 19,
    fontWeight: '800',
  },

  panel: {
    backgroundColor: '#2D1C47',
    borderRadius: 20,
    padding: 14,
    gap: 12,
    borderWidth: 1,
    borderColor: '#60467D',
  },

  title: {
    color: '#FEF08A',
    fontSize: 19,
    fontWeight: '700',
  },

  gold: {
    color: '#FEF08A',
    fontSize: 14,
    fontWeight: '700',
  },

  muted: {
    color: '#C4B5FD',
    fontSize: 12,
    lineHeight: 18,
  },

  body: {
    color: '#FDF4FF',
    fontSize: 14,
    lineHeight: 20,
  },

  streak: {
    backgroundColor: '#3A2852',
    borderRadius: 15,
    padding: 12,
    gap: 12,
  },

  days: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 2,
  },

  day: {
    flex: 1,
    alignItems: 'center',
    gap: 4,
  },

  dayCircle: {
    width: 27,
    height: 27,
    borderRadius: 14,
    backgroundColor: '#49365F',
    alignItems: 'center',
    justifyContent: 'center',
  },

  dayDone: {
    backgroundColor: '#E6BD65',
  },

  dayText: {
    fontSize: 9,
    color: '#C4B5FD',
  },

  task: {
    backgroundColor: '#39274F',
    padding: 12,
    borderRadius: 13,
    gap: 7,
  },

  track: {
    height: 6,
    backgroundColor: '#58436D',
    borderRadius: 4,
    overflow: 'hidden',
  },

  fill: {
    height: 6,
    borderRadius: 4,
  },
});