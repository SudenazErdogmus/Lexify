import React, {
  useState,
  useCallback,
  useRef,
  useEffect,
} from 'react';

import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  RefreshControl,
  SafeAreaView,
  Modal,
  Platform,
  KeyboardAvoidingView,
  useWindowDimensions,
} from 'react-native';

import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect } from '@react-navigation/native';
import AsyncStorage from '@react-native-async-storage/async-storage';


const API_URL = 'http://192.168.1.107:8000/api/admin-panel';

const COLORS = {
  background: '#130B29',
  card: '#291940',
  border: '#493460',
  purple: '#A78BFA',
  lavender: '#C4B5FD',
  yellow: '#FEF08A',
  white: '#FDF4FF',
  muted: '#A9A0BD',
  green: '#86EFAC',
  red: '#FDA4AF',
};

const LEVELS = [
  'A1', 'A2', 'B1', 'B2', 'C1', 'C2',
];

type IconName = keyof typeof Ionicons.glyphMap;

type Section =
  | 'dashboard'
  | 'users'
  | 'words'
  | 'phrases'
  | 'contents'
  | 'videos'
  | 'reports'
  | 'logs';

const SECTIONS: {
  key: Section;
  label: string;
  icon: IconName;
}[] = [
  {
    key: 'dashboard',
    label: 'Genel Bakış',
    icon: 'grid-outline',
  },
  {
    key: 'users',
    label: 'Kullanıcılar',
    icon: 'people-outline',
  },
  {
    key: 'words',
    label: 'Sözlük',
    icon: 'book-outline',
  },
  {
    key: 'phrases',
    label: 'İfadeler',
    icon: 'chatbubbles-outline',
  },
  {
    key: 'contents',
    label: 'İçerikler',
    icon: 'documents-outline',
  },
  {
    key: 'videos',
    label: 'Videolar',
    icon: 'film-outline',
  },
  {
    key: 'reports',
    label: 'Haftalık Analiz',
    icon: 'stats-chart-outline',
  },
  {
    key: 'logs',
    label: 'İşlem Geçmişi',
    icon: 'time-outline',
  },
];


// ======================================================
// API
// ======================================================

async function adminRequest(
  endpoint: string,
  method = 'GET',
  body?: Record<string, unknown>
): Promise<any> {

  const token = await AsyncStorage.getItem(
    'userToken'
  );

  if (!token) {
    throw new Error('Oturum bulunamadı.');
  }

  const controller = new AbortController();

  const timer = setTimeout(
    () => controller.abort(),
    30000
  );

  try {

    const response = await fetch(
      `${API_URL}/${endpoint}`,
      {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: body
          ? JSON.stringify(body)
          : undefined,
        signal: controller.signal,
      }
    );

    if (response.status === 204) {
      return null;
    }

    const data = await response.json();

    if (
      response.status === 401 ||
      response.status === 403
    ) {
      throw new Error(
        'Bu işlem için yönetici yetkisi gerekiyor veya oturum süren doldu.'
      );
    }

    if (!response.ok) {

      const message = data?.detail ||
        data?.hata ||
        Object.entries(data || {})
          .map(([key, value]) =>
            `${key}: ${String(value)}`
          ).join('\n');

      throw new Error(
        message || 'İşlem tamamlanamadı.'
      );
    }

    return data;

  } finally {
    clearTimeout(timer);
  }
}


function number(value: any): string {
  return Number(value ?? 0).toLocaleString('tr-TR');
}


function date(value: any): string {

  if (!value) return '—';

  const result = new Date(value);

  return Number.isNaN(result.getTime())
    ? '—'
    : result.toLocaleString('tr-TR', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
}


// ======================================================
// UI COMPONENTS
// ======================================================

function ActionButton({
  label,
  icon,
  onPress,
  danger = false,
  primary = false,
  disabled = false,
}: {
  label: string;
  icon?: IconName;
  onPress: () => void;
  danger?: boolean;
  primary?: boolean;
  disabled?: boolean;
}) {

  const color = primary
    ? COLORS.background
    : danger
      ? COLORS.red
      : COLORS.lavender;

  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={disabled}
      activeOpacity={0.75}
      style={[
        styles.actionButton,
        primary && styles.primaryButton,
        danger && styles.dangerButton,
        disabled && { opacity: 0.4 },
      ]}
    >
      {icon && (
        <Ionicons
          name={icon}
          size={16}
          color={color}
        />
      )}

      <Text style={[
        styles.actionText,
        { color },
      ]}>
        {label}
      </Text>
    </TouchableOpacity>
  );
}


function Panel({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  return (
    <View style={styles.panel}>
      <Text style={styles.panelTitle}>
        {title}
      </Text>

      {!!subtitle && (
        <Text style={styles.muted}>
          {subtitle}
        </Text>
      )}

      {children}
    </View>
  );
}


function Metric({
  label,
  value,
  icon,
  detail,
  wide,
}: {
  label: string;
  value: any;
  icon: IconName;
  detail?: string;
  wide?: boolean;
}) {

  return (
    <View style={[
      styles.metric,
      { width: wide ? '23.5%' : '48.5%' },
    ]}>

      <View style={styles.metricIcon}>
        <Ionicons
          name={icon}
          size={21}
          color={COLORS.yellow}
        />
      </View>

      <Text style={styles.metricLabel}>
        {label}
      </Text>

      <Text
        style={styles.metricValue}
        adjustsFontSizeToFit
        numberOfLines={1}
      >
        {number(value)}
      </Text>

      {!!detail && (
        <Text style={styles.metricDetail}>
          {detail}
        </Text>
      )}

    </View>
  );
}


function BarRow({
  label,
  value,
  max,
  color = COLORS.purple,
}: {
  label: string;
  value: number;
  max: number;
  color?: string;
}) {

  const percent = max
    ? Math.min(100, value / max * 100)
    : 0;

  return (
    <View style={styles.barRow}>

      <Text
        style={styles.barLabel}
        numberOfLines={1}
      >
        {label}
      </Text>

      <View style={styles.barTrack}>
        <View
          style={{
            width: `${percent}%`,
            height: 9,
            borderRadius: 10,
            backgroundColor: color,
          }}
        />
      </View>

      <Text style={styles.barValue}>
        {number(value)}
      </Text>

    </View>
  );
}


// ======================================================
// ADMIN SCREEN
// ======================================================

export default function AdminDashboardScreen({
  navigation,
}: any) {

  const { width } = useWindowDimensions();

  const wide = width >= 900;

  const [section, setSection] =
    useState<Section>('dashboard');

  const [admin, setAdmin] =
    useState<any>(null);

  const [dashboard, setDashboard] =
    useState<any>(null);

  const [rows, setRows] =
    useState<any[]>([]);

  const [loading, setLoading] =
    useState(true);

  const [authorized, setAuthorized] =
    useState(false);

  const [busy, setBusy] =
    useState(false);

  const [error, setError] =
    useState('');

  const [notice, setNotice] =
    useState('');

  const [search, setSearch] =
    useState('');

  const [weekly, setWeekly] = useState<any>(null);
  const requestId = useRef(0);
  const [querySearch, setQuerySearch] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setQuerySearch(search), 350);
    return () => clearTimeout(timer);
  }, [search]);

  const [level, setLevel] =
    useState('');

  const [page, setPage] =
    useState(1);

  const [total, setTotal] =
    useState(0);

  const [hasNext, setHasNext] =
    useState(false);

  const [editor, setEditor] =
    useState<{
      type: 'users' | 'words' | 'phrases';
      id?: number;
      data: any;
    } | null>(null);

  const [confirmation, setConfirmation] =
    useState<{
      title: string;
      message: string;
      action: () => Promise<void>;
    } | null>(null);


  // ====================================================
  // DATA LOADING
  // ====================================================

  const load = useCallback(async () => {
    const id = ++requestId.current;
    const current = () => id === requestId.current;
    setLoading(true);
    setError('');
    try {
      const access = await adminRequest('access/');
      if (!current()) return;
      if (!access.is_admin) {
        setAuthorized(false);
        throw new Error('Yönetici yetkin bulunmuyor.');
      }
      setAdmin(access);
      setAuthorized(true);
      if (section === 'dashboard') {
        const [result, library] = await Promise.all([adminRequest('dashboard/'), adminRequest('library-contents/?page_size=1')]);
        if (current()) setDashboard({ ...result, library_summary: library.summary });
      } else if (section === 'reports') {
        const result = await adminRequest('weekly/');
        if (current()) setWeekly(result);
      } else {
        const query = [
          `page=${page}`, 'page_size=20',
          `search=${encodeURIComponent(querySearch)}`,
          `level=${encodeURIComponent(level)}`,
        ].join('&');
        const endpoint = section === 'contents' ? 'library-contents' : section;
        const result = await adminRequest(`${endpoint}/?${query}`);
        if (!current()) return;
        if (section === 'users') {
          const library = await adminRequest('library-contents/?page_size=1');
          if (!current()) return;
          setRows((result.results || []).map((row: any) => ({ ...row, media_count: library.summary?.users?.[String(row.id)] || 0 })));
        } else setRows(result.results || []);
        setTotal(result.count || 0);
        setHasNext(!!result.next);
      }
    } catch (e) {
      if (!current()) return;
      const message = e instanceof Error ? e.message : 'Veriler yüklenemedi.';
      if (message.includes('yetki') || message.includes('oturum')) setAuthorized(false);
      setRows([]);
      setDashboard(null);
      setWeekly(null);
      setTotal(0);
      setHasNext(false);
      setError(message);
    } finally {
      if (current()) setLoading(false);
    }
  }, [section, page, querySearch, level]);

  useFocusEffect(useCallback(() => {
    void load();
    return () => { requestId.current += 1; };
  }, [load]));

  function selectSection(key: Section) {

    if (key === section) return;
    requestId.current += 1;
    setLoading(true);
    setSearch('');
    setQuerySearch('');
    setTotal(0);
    setHasNext(false);
    setLevel('');
    setPage(1);
    setRows([]);
    setError('');
    setNotice('');
    setSection(key);
  }


  // ====================================================
  // ADMIN MUTATIONS
  // ====================================================

  async function mutate(
    endpoint: string,
    method: string,
    body?: Record<string, unknown>
  ) {

    if (busy) return;

    setBusy(true);
    setError('');

    try {

      await adminRequest(
        endpoint,
        method,
        body
      );

      setEditor(null);
      setConfirmation(null);
      setNotice('İşlem başarıyla tamamlandı.');

      await load();

    } catch (e) {

      setError(
        e instanceof Error
          ? e.message
          : 'İşlem başarısız.'
      );

    } finally {

      setBusy(false);
    }
  }


  function openWordEditor(row?: any) {

    setError('');

    setEditor({
      type: 'words',
      id: row?.id,
      data: row
        ? { ...row }
        : {
            word: '',
            cefr_level: 'A1',
            turkish_translation: '',
            english_definition: '',
            example_sentence: '',
          },
    });
  }


  function updateField(
    field: string,
    value: any
  ) {

    setEditor(previous =>
      previous
        ? {
            ...previous,
            data: {
              ...previous.data,
              [field]: value,
            },
          }
        : null
    );
  }


  function saveEditor() {

    if (!editor) return;

    const { type, id, data } = editor;

    let body: Record<string, unknown>;

    if (type === 'users') {

      body = {
        current_level: data.current_level,
      };

    } else if (type === 'phrases') {

      body = {
        cefr_level: data.cefr_level,
        turkish_translation:
          data.turkish_translation,
        english_definition:
          data.english_definition,
        example_sentence:
          data.example_sentence,
        phonetic: data.phonetic,
      };

    } else {

      if (!data.word?.trim()) {
        setError('Kelime alanı boş olamaz.');
        return;
      }

      body = {
        word: data.word.trim(),
        cefr_level: data.cefr_level,
        turkish_translation:
          data.turkish_translation,
        english_definition:
          data.english_definition,
        example_sentence:
          data.example_sentence,
      };
    }

    void mutate(
      id
        ? `${type}/${id}/`
        : `${type}/`,
      id ? 'PATCH' : 'POST',
      body
    );
  }


  function confirmUserStatus(row: any) {

    setConfirmation({
      title: row.is_active
        ? 'Hesabı askıya al'
        : 'Hesabı etkinleştir',
      message: row.is_active
        ? `${row.username} hesabının erişimi kapatılacak. Verileri silinmeyecek.`
        : `${row.username} yeniden giriş yapabilecek.`,
      action: () => mutate(
        `users/${row.id}/`,
        'PATCH',
        { is_active: !row.is_active }
      ),
    });
  }


  function confirmDeleteWord(row: any) {

    setConfirmation({
      title: 'Kelime silinsin mi?',
      message:
        `"${row.word}" genel CEFR sözlüğünden kaldırılacak.`,
      action: () => mutate(
        `words/${row.id}/`,
        'DELETE'
      ),
    });
  }


  // ====================================================
  // DASHBOARD
  // ====================================================

  function renderDashboard() {

    if (!dashboard) return null;

    const stats = dashboard.stats || {};

    const activity =
      dashboard.weekly_activity || [];

    const maxActivity = Math.max(
      1,
      ...activity.map((item: any) =>
        item.texts + item.videos
      )
    );

    const levels =
      dashboard.cefr_distribution || [];

    const maxLevel = Math.max(
      1,
      ...levels.map((item: any) =>
        item.count
      ),
      dashboard.unspecified_level_users || 0
    );

    return (
      <>
        <View style={styles.hero}>

          <View style={styles.heroText}>

            <Text style={styles.eyebrow}>
              LEXIFY MANAGEMENT CENTER
            </Text>

            <Text style={styles.heroTitle}>
              Merhaba, {admin?.username}
            </Text>

            <Text style={styles.muted}>
              Uygulamanın güncel durumunu
              tek ekrandan takip et.
            </Text>

            <View style={styles.liveBadge}>
              <View style={styles.greenDot} />
              <Text style={styles.liveText}>
                Veritabanına bağlı
              </Text>
            </View>

          </View>

          <Ionicons
            name="shield-checkmark-outline"
            size={55}
            color={COLORS.yellow}
          />

        </View>

        <View style={styles.metricsGrid}>

          <Metric
            label="Toplam Kullanıcı"
            value={stats.total_users}
            icon="people-outline"
            detail={`+${number(stats.new_users_week)} son 7 gün`}
            wide={wide}
          />

          <Metric
            label="Etkin Hesaplar"
            value={stats.active_users}
            icon="person-circle-outline"
            detail={`${number(stats.suspended_users)} askıda`}
            wide={wide}
          />

          <Metric
            label="Bilinen Kelimeler"
            value={stats.known_words}
            icon="school-outline"
            detail={`${number(stats.learning_words)} öğreniliyor`}
            wide={wide}
          />

          <Metric
            label="Video Önbelleği"
            value={stats.video_analyses}
            icon="film-outline"
            detail={`${number(stats.video_cache_hits)} önbellek kullanımı`}
            wide={wide}
          />

          <Metric
            label="CEFR Sözlüğü"
            value={stats.dictionary_words}
            icon="book-outline"
            detail="Genel kelime kütüphanesi"
            wide={wide}
          />

          <Metric
            label="Metin Önbelleği"
            value={stats.text_analyses}
            icon="documents-outline"
            detail="Benzersiz kayıtlar"
            wide={wide}
          />

          <Metric
            label="Flashcard Oturumları"
            value={stats.flashcard_sessions}
            icon="layers-outline"
            detail={`%${stats.flashcard_accuracy || 0} doğruluk`}
            wide={wide}
          />

          <Metric
            label="Notion Senkronizasyonu"
            value={stats.notion_success}
            icon="sync-outline"
            detail={`${number(stats.notion_failed)} başarısız kayıt`}
            wide={wide}
          />

        </View>

        <Panel title="Kayıtlı İçerikler" subtitle="Sunucuya senkronize edilen kişisel kütüphaneler">
          <Text style={styles.rowTitle}>Toplam: {number(dashboard.library_summary?.total)}</Text>
          {Object.entries(dashboard.library_summary?.types || {}).map(([kind, count]) => (
            <BarRow key={kind} label={kind} value={Number(count)} max={Math.max(1, Number(dashboard.library_summary?.total || 0))} />
          ))}
          {!dashboard.library_summary?.total && <Text style={styles.muted}>Henüz senkronize edilmiş içerik yok.</Text>}
          <ActionButton label="İçerikleri Gör" icon="documents-outline" onPress={() => selectSection('contents')} />
        </Panel>

        <Panel
          title="Haftalık Analiz Aktivitesi"
          subtitle="Son 7 günde oluşturulan önbellek kayıtları"
        >

          <View style={styles.chart}>

            {activity.map((item: any) => {

              const height =
                (item.texts + item.videos) /
                maxActivity * 110;

              return (
                <View
                  key={item.date}
                  style={styles.chartColumn}
                >
                  <Text style={styles.chartNumber}>
                    {item.texts + item.videos}
                  </Text>

                  <View style={styles.chartBarArea}>

                    <View style={{
                      height: Math.max(3, height),
                      width: '65%',
                      maxWidth: 40,
                      borderRadius: 7,
                      overflow: 'hidden',
                    }}>

                      <View style={{
                        flex: item.videos || 0,
                        backgroundColor: COLORS.yellow,
                      }} />

                      <View style={{
                        flex: item.texts || 0,
                        backgroundColor: COLORS.purple,
                      }} />

                      {!item.texts && !item.videos && (
                        <View style={{
                          flex: 1,
                          backgroundColor: COLORS.border,
                        }} />
                      )}

                    </View>
                  </View>

                  <Text style={styles.chartLabel}>
                    {new Date(
                      `${item.date}T12:00:00`
                    ).toLocaleDateString(
                      'tr-TR',
                      { weekday: 'short' }
                    )}
                  </Text>
                </View>
              );
            })}

          </View>

          <View style={styles.legend}>
            <Text style={{ color: COLORS.purple }}>
              ● Metin
            </Text>
            <Text style={{ color: COLORS.yellow }}>
              ● Video
            </Text>
          </View>

        </Panel>

        <Panel
          title="CEFR Seviye Dağılımı"
          subtitle="Kullanıcıların mevcut İngilizce seviyeleri"
        >

          {levels.map((item: any) => (
            <BarRow
              key={item.level}
              label={item.level}
              value={item.count}
              max={maxLevel}
            />
          ))}

          <BarRow
            label="Belirsiz"
            value={
              dashboard.unspecified_level_users || 0
            }
            max={maxLevel}
            color={COLORS.muted}
          />

        </Panel>

        <Panel title="Son Kayıt Olan Kullanıcılar">

          {(dashboard.recent_users || [])
            .map((user: any) => (

              <View
                key={user.id}
                style={styles.listRow}
              >

                <View style={styles.avatar}>
                  <Text style={styles.avatarText}>
                    {user.username
                      ?.slice(0, 1)
                      .toUpperCase()}
                  </Text>
                </View>

                <View style={{ flex: 1 }}>
                  <Text style={styles.rowTitle}>
                    {user.username}
                  </Text>
                  <Text style={styles.muted}>
                    {date(user.date_joined)}
                  </Text>
                </View>

                <Text style={styles.tag}>
                  {user.current_level || '—'}
                </Text>

              </View>
            ))}

          <ActionButton
            label="Tüm kullanıcıları gör"
            icon="arrow-forward"
            onPress={() =>
              selectSection('users')
            }
          />

        </Panel>
      </>
    );
  }


  // ====================================================
  // REPORTS
  // ====================================================

  function renderReports() {
    if (!weekly) return null;
    const words: any[] = weekly.top_items || [];
    const max = Math.max(1, ...words.map(item => Number(item.count) || 0));
    const labels: Record<string, string> = {
      word: 'Kelime', phrasal_verb: 'Phrasal verb', idiom: 'Idiom',
    };
    return (<>
      <Panel title="Haftalık Analiz" subtitle="Son 7 gün • Sunucudaki gerçek kayıtlar">
        <View style={styles.metricsGrid}>
          <Metric label="Sözlüğe eklenenler" value={weekly.total_added} icon="book-outline" />
          <Metric label="Sözlüğe ekleme yapan kullanıcı" value={weekly.contributing_users} icon="people-outline" />
          <Metric label="Yeni metin önbelleği" value={weekly.text_cache_records} icon="documents-outline" />
          <Metric label="Yeni video önbelleği" value={weekly.video_cache_records} icon="film-outline" />
        </View>
      </Panel>
      <Panel title="Haftanın En Popüler 10 Kelime ve İfadesi" subtitle="Sözlüğe eklenme sayısına göre • Son 7 gün">
        {words.length === 0 && <Text style={styles.muted}>Bu dönemde sözlüğe eklenen kayıt yok.</Text>}
        {words.map((item, index) => (
          <View key={`${item.category}-${item.word}`} style={{ gap: 7 }}>
            <View style={styles.horizontal}>
              <Text style={{ color: COLORS.yellow, fontWeight: '700' }}>{index + 1}.</Text>
              <Text style={[styles.rowTitle, { flex: 1 }]}>{item.word}</Text>
              <Text style={styles.tag}>{labels[item.category] || 'Diğer'}</Text>
              <Text style={styles.rowTitle}>{number(item.count)}</Text>
            </View>
            <View style={styles.barTrack}><View style={{ height: 9, width: `${Number(item.count) / max * 100}%`, backgroundColor: COLORS.purple, borderRadius: 10 }} /></View>
          </View>
        ))}
        <Text style={styles.muted}>Silinmiş sözlük kayıtları dahil değildir. Önbellek sayıları toplam analiz isteklerini değil, yeni oluşturulan kayıtları gösterir.</Text>
      </Panel>
    </>);
  }


  // ====================================================
  // LIST SECTIONS
  // ====================================================

  function renderRow(row: any) {

    if (section === 'users') {

      const protectedAccount =
        row.is_superuser || row.is_staff ||
        row.id === admin?.id;

      return (
        <View
          key={row.id}
          style={styles.recordCard}
        >

          <View style={styles.horizontal}>

            <View style={styles.avatar}>
              <Text style={styles.avatarText}>
                {row.username
                  ?.slice(0, 1)
                  .toUpperCase()}
              </Text>
            </View>

            <View style={{ flex: 1 }}>

              <Text style={styles.rowTitle}>
                {row.username}
              </Text>

              <Text
                style={styles.muted}
                numberOfLines={2}
              >
                {row.email}
              </Text>

            </View>

            <Text style={[
              styles.statusTag,
              {
                color: row.is_active
                  ? COLORS.green
                  : COLORS.red,
              },
            ]}>
              {row.is_active
                ? 'Etkin'
                : 'Askıda'}
            </Text>

          </View>

          <View style={styles.tags}>
            <Text style={styles.tag}>
              {row.current_level || 'Seviye yok'}
            </Text>
            <Text style={styles.tag}>
              {row.word_count} kelime
            </Text>
            <Text style={styles.tag}>
              {row.media_count} içerik
            </Text>

            {protectedAccount && (
              <Text style={styles.tag}>
                Yönetici
              </Text>
            )}
          </View>

          <Text style={styles.muted}>
            Kayıt: {date(row.date_joined)}
          </Text>

          {!protectedAccount && (
            <View style={styles.actions}>

              <ActionButton
                label="Seviye Düzenle"
                icon="create-outline"
                disabled={busy}
                onPress={() => setEditor({
                  type: 'users',
                  id: row.id,
                  data: { ...row },
                })}
              />

              <ActionButton
                label={row.is_active
                  ? 'Askıya Al'
                  : 'Etkinleştir'}
                danger={row.is_active}
                disabled={busy}
                icon={row.is_active
                  ? 'lock-closed-outline'
                  : 'lock-open-outline'}
                onPress={() =>
                  confirmUserStatus(row)
                }
              />

            </View>
          )}

        </View>
      );
    }


    if (
      section === 'words' ||
      section === 'phrases'
    ) {

      return (
        <View
          key={row.id}
          style={styles.recordCard}
        >

          <View style={styles.horizontal}>

            <Text style={[
              styles.rowTitle,
              { flex: 1, fontSize: 18 },
            ]}>
              {row.word || row.phrase}
            </Text>

            <Text style={styles.tag}>
              {row.cefr_level}
            </Text>

          </View>

          <Text style={styles.translation}>
            {row.turkish_translation ||
              'Çeviri eklenmemiş'}
          </Text>

          {!!row.category && (
            <Text style={styles.muted}>
              {row.category === 'idiom'
                ? 'Idiom'
                : 'Phrasal Verb'}
            </Text>
          )}

          {!!row.english_definition && (
            <Text
              style={styles.muted}
              numberOfLines={3}
            >
              {row.english_definition}
            </Text>
          )}

          <View style={styles.actions}>

            <ActionButton
              label="Düzenle"
              icon="create-outline"
              disabled={busy}
              onPress={() => {
                setError('');

                if (section === 'words') {
                  openWordEditor(row);
                } else {
                  setEditor({
                    type: 'phrases',
                    id: row.id,
                    data: { ...row },
                  });
                }
              }}
            />

            {section === 'words' && (
              <ActionButton
                label="Sil"
                icon="trash-outline"
                danger
                disabled={busy}
                onPress={() =>
                  confirmDeleteWord(row)
                }
              />
            )}

          </View>

        </View>
      );
    }


    if (section === 'videos') {

      return (
        <View
          key={row.id}
          style={styles.recordCard}
        >

          <View style={styles.horizontal}>

            <Ionicons
              name="film-outline"
              size={25}
              color={COLORS.yellow}
            />

            <Text style={[
              styles.rowTitle,
              { flex: 1 },
            ]}>
              {row.provider || 'Video'}
            </Text>

            <Text style={styles.tag}>
              {row.is_expired
                ? 'Süresi dolmuş'
                : row.is_active
                  ? 'Aktif'
                  : 'Pasif'}
            </Text>

          </View>

          <Text style={styles.muted}>
            Model: {row.transcription_model}
          </Text>

          <View style={styles.tags}>

            <Text style={styles.tag}>
              {number(row.word_count)} kelime
            </Text>

            <Text style={styles.tag}>
              {number(row.hit_count)} kullanım
            </Text>

            <Text style={styles.tag}>
              {Math.round(row.duration || 0)} sn
            </Text>

            <Text style={styles.tag}>
              {row.audio_language_verified
                ? 'Ses dili doğrulanmış'
                : 'Ses dili belirsiz'}
            </Text>

          </View>

          <Text style={styles.muted}>
            Son erişim: {date(row.last_accessed_at)}
          </Text>

          <ActionButton
            label={row.is_active
              ? 'Önbelleği Pasifleştir'
              : 'Önbelleği Etkinleştir'}
            icon="server-outline"
            disabled={busy}
            onPress={() =>
              setConfirmation({
                title: 'Önbellek durumu',
                message:
                  'Video önbelleğinin etkinlik durumu değiştirilecek.',
                action: () => mutate(
                  `videos/${row.id}/`,
                  'PATCH',
                  { is_active: !row.is_active }
                ),
              })
            }
          />

        </View>
      );
    }


    if (section === 'contents') {

      return (
        <View
          key={row.id}
          style={styles.recordCard}
        >
          <Text style={styles.rowTitle}>
            {row.title}
          </Text>

          <Text style={styles.muted}>
            Kullanıcı: {row.username}
          </Text>

          <View style={styles.tags}>
            <Text style={styles.tag}>
              {row.source_type}
            </Text>
          </View>

          <Text style={styles.muted}>
            {row.saved_date || date(row.created_at)}
          </Text>

        </View>
      );
    }


    return (
      <View
        key={row.id}
        style={styles.recordCard}
      >

        <View style={styles.horizontal}>

          <Ionicons
            name="time-outline"
            size={23}
            color={COLORS.purple}
          />

          <Text style={[
            styles.rowTitle,
            { flex: 1 },
          ]}>
            {row.object_repr}
          </Text>

          <Text style={styles.tag}>
            {row.action}
          </Text>

        </View>

        <Text style={styles.muted}>
          Yönetici: {row.username}
        </Text>

        <Text style={styles.translation}>
          {row.change_message}
        </Text>

        <Text style={styles.muted}>
          {date(row.action_time)}
        </Text>

      </View>
    );
  }


  function renderList() {

    const supportsLevel = [
      'words', 'phrases',
    ].includes(section);

    return (
      <>

        <View style={styles.horizontal}>

          <Text style={[
            styles.sectionHeading,
            { flex: 1 },
          ]}>
            {number(total)} kayıt
          </Text>

          {section === 'words' && (
            <ActionButton
              label="Kelime Ekle"
              icon="add-circle-outline"
              primary
              disabled={busy}
              onPress={() => openWordEditor()}
            />
          )}

        </View>

        {section !== 'logs' && (
          <View style={styles.searchBox}>

            <Ionicons
              name="search-outline"
              size={20}
              color={COLORS.lavender}
            />

            <TextInput
              value={search}
              onChangeText={value => {
                setSearch(value);
                setPage(1);
              }}
              placeholder={section === 'users' ? 'Kullanıcı adı veya e-posta ara...' : 'Kayıtlarda ara...'}
              placeholderTextColor={COLORS.muted}
              style={styles.searchInput}
              autoCorrect={false}
            />

          </View>
        )}

        {supportsLevel && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.filters}
          >

            {['', ...LEVELS].map(item => (
              <TouchableOpacity
                key={item || 'all'}
                onPress={() => {
                  setLevel(item);
                  setPage(1);
                }}
                style={[
                  styles.filter,
                  level === item &&
                    styles.filterActive,
                ]}
              >

                <Text style={[
                  styles.filterText,
                  level === item && {
                    color: COLORS.yellow,
                  },
                ]}>
                  {item || 'Tümü'}
                </Text>

              </TouchableOpacity>
            ))}

          </ScrollView>
        )}

        {loading ? (
          <View style={styles.loading}><ActivityIndicator color={COLORS.yellow} /></View>
        ) : rows.map(renderRow)}

        {!loading && rows.length === 0 && (
          <Panel title="Kayıt Bulunamadı">
            <Text style={styles.muted}>
              Bu bölümde görüntülenecek kayıt yok.
            </Text>
          </Panel>
        )}

        <View style={styles.pagination}>

          <ActionButton
            label="Önceki"
            icon="chevron-back"
            disabled={page <= 1 || loading}
            onPress={() =>
              setPage(value => value - 1)
            }
          />

          <Text style={styles.rowTitle}>
            {page} / {Math.max(
              1, Math.ceil(total / 20)
            )}
          </Text>

          <ActionButton
            label="Sonraki"
            icon="chevron-forward"
            disabled={!hasNext || loading}
            onPress={() =>
              setPage(value => value + 1)
            }
          />

        </View>

      </>
    );
  }


  // ====================================================
  // FORM FIELDS
  // ====================================================

  function renderField(
    name: string,
    label: string,
    multiline = false
  ) {

    return (
      <View style={styles.fieldGroup}>

        <Text style={styles.fieldLabel}>
          {label}
        </Text>

        <TextInput
          value={String(
            editor?.data[name] || ''
          )}
          onChangeText={value =>
            updateField(name, value)
          }
          multiline={multiline}
          editable={!busy}
          style={[
            styles.input,
            multiline && styles.multiline,
          ]}
          placeholderTextColor={COLORS.muted}
          autoCapitalize="none"
        />

      </View>
    );
  }


  // ====================================================
  // MAIN RENDER
  // ====================================================

  const currentTitle =
    SECTIONS.find(item =>
      item.key === section
    )?.label || 'Genel Bakış';


  return (
    <LinearGradient
      colors={[
        '#1A0B2E',
        '#130B29',
        '#1E1034',
      ]}
      style={styles.root}
    >

      <SafeAreaView style={styles.root}>

        <View style={styles.header}>

          <View style={styles.brandIcon}>
            <Ionicons
              name="shield-checkmark"
              color={COLORS.yellow}
              size={27}
            />
          </View>

          <View style={{ flex: 1 }}>
            <Text style={styles.brand}>
              Lexify Admin
            </Text>
            <Text style={styles.muted}>
              Yönetim Merkezi
            </Text>
          </View>

          <TouchableOpacity
            style={styles.iconButton}
            disabled={loading || busy}
            onPress={() => void load()}
          >
            <Ionicons
              name="refresh-outline"
              size={23}
              color={COLORS.lavender}
            />
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.iconButton}
            onPress={() =>
              navigation.navigate('Home')
            }
          >
            <Ionicons
              name="person-circle-outline"
              size={23}
              color={COLORS.yellow}
            />
          </TouchableOpacity>

        </View>

        {authorized && (
          <View style={styles.navContainer}>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.navScroll}
            >

              {SECTIONS.map(item => (

                <TouchableOpacity
                  key={item.key}
                  disabled={busy}
                  onPress={() =>
                    selectSection(item.key)
                  }
                  style={[
                    styles.navItem,
                    section === item.key &&
                      styles.navActive,
                  ]}
                >

                  <Ionicons
                    name={item.icon}
                    size={18}
                    color={section === item.key
                      ? COLORS.yellow
                      : COLORS.lavender}
                  />

                  <Text style={[
                    styles.navText,
                    section === item.key && {
                      color: COLORS.yellow,
                    },
                  ]}>
                    {item.label}
                  </Text>

                </TouchableOpacity>
              ))}

            </ScrollView>
          </View>
        )}

        <ScrollView
          style={styles.root}
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={loading}
              onRefresh={() => void load()}
              tintColor={COLORS.yellow}
              colors={[COLORS.purple]}
            />
          }
        >

          {!!error && (
            <View style={styles.errorBox}>

              <Ionicons
                name="alert-circle-outline"
                size={23}
                color={COLORS.red}
              />

              <Text style={styles.errorText}>
                {error}
              </Text>

            </View>
          )}

          {!!notice && (
            <TouchableOpacity
              onPress={() => setNotice('')}
              style={styles.noticeBox}
            >
              <Ionicons
                name="checkmark-circle"
                size={20}
                color={COLORS.green}
              />
              <Text style={styles.noticeText}>
                {notice}
              </Text>
              <Ionicons
                name="close"
                size={16}
                color={COLORS.green}
              />
            </TouchableOpacity>
          )}

          {authorized && (
            <View style={styles.pageHeading}>

              <Text style={styles.pageTitle}>
                {currentTitle}
              </Text>

              <Text style={styles.muted}>
                Lexify yönetim paneli
              </Text>

            </View>
          )}

          {loading && (!authorized || section === 'dashboard' || section === 'reports') ? (

            <View style={styles.loading}>
              <ActivityIndicator
                size="large"
                color={COLORS.yellow}
              />
              <Text style={styles.muted}>
                Veriler yükleniyor...
              </Text>
            </View>

          ) : !authorized ? (

            <Panel title="Erişim Kontrolü">

              <Text style={styles.muted}>
                Yönetici yetkisi doğrulanmadan
                panel görüntülenemez.
              </Text>

              <ActionButton
                label="Tekrar Dene"
                icon="refresh-outline"
                onPress={() => void load()}
              />

            </Panel>

          ) : section === 'dashboard'
            ? renderDashboard()
            : section === 'reports'
              ? renderReports()
              : renderList()}

          <Text style={styles.footer}>
            Lexify Admin • Özel Yönetim Sistemi
          </Text>

        </ScrollView>

        {/* EDITOR */}

        <Modal
          visible={!!editor}
          transparent
          animationType="fade"
          onRequestClose={() => {
            if (!busy) setEditor(null);
          }}
        >

          <KeyboardAvoidingView
            behavior={
              Platform.OS === 'ios'
                ? 'padding'
                : undefined
            }
            style={styles.modalBackdrop}
          >

            <View style={styles.modalCard}>

              <ScrollView
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={{
                  gap: 15,
                }}
              >

                <View style={styles.horizontal}>

                  <Text style={[
                    styles.panelTitle,
                    { flex: 1 },
                  ]}>

                    {editor?.type === 'users'
                      ? 'Kullanıcı Seviyesi'
                      : editor?.id
                        ? 'Kaydı Düzenle'
                        : 'Yeni Kelime Ekle'}

                  </Text>

                  <TouchableOpacity
                    disabled={busy}
                    onPress={() => setEditor(null)}
                  >
                    <Ionicons
                      name="close"
                      size={26}
                      color={COLORS.lavender}
                    />
                  </TouchableOpacity>

                </View>

                {editor?.type === 'users' ? (

                  <Text style={styles.rowTitle}>
                    {editor.data.username}
                  </Text>

                ) : editor?.type === 'phrases' ? (

                  <Text style={styles.rowTitle}>
                    {editor.data.phrase}
                  </Text>

                ) : renderField(
                  'word',
                  'İngilizce Kelime'
                )}

                <Text style={styles.fieldLabel}>
                  CEFR Seviyesi
                </Text>

                <View style={styles.tags}>

                  {LEVELS.filter(item =>
                    editor?.type !== 'phrases' ||
                    item !== 'A1'
                  ).map(item => {

                    const field =
                      editor?.type === 'users'
                        ? 'current_level'
                        : 'cefr_level';

                    const selected =
                      editor?.data[field] === item;

                    return (
                      <TouchableOpacity
                        key={item}
                        disabled={busy}
                        style={[
                          styles.filter,
                          selected &&
                            styles.filterActive,
                        ]}
                        onPress={() =>
                          updateField(field, item)
                        }
                      >
                        <Text style={{
                          color: selected
                            ? COLORS.yellow
                            : COLORS.lavender,
                        }}>
                          {item}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}

                </View>

                {editor?.type !== 'users' && (
                  <>
                    {renderField(
                      'turkish_translation',
                      'Türkçe Anlam'
                    )}

                    {renderField(
                      'english_definition',
                      'İngilizce Tanım',
                      true
                    )}

                    {renderField(
                      'example_sentence',
                      'Örnek Cümle',
                      true
                    )}
                  </>
                )}

                {editor?.type === 'phrases' &&
                  renderField(
                    'phonetic',
                    'Fonetik'
                  )}

                {!!error && (
                  <Text style={styles.errorText}>
                    {error}
                  </Text>
                )}

                <ActionButton
                  label={busy
                    ? 'Kaydediliyor...'
                    : 'Değişiklikleri Kaydet'}
                  icon="checkmark-circle-outline"
                  primary
                  disabled={busy}
                  onPress={saveEditor}
                />

              </ScrollView>

            </View>

          </KeyboardAvoidingView>
        </Modal>

        {/* CONFIRMATION */}

        <Modal
          visible={!!confirmation}
          transparent
          animationType="fade"
          onRequestClose={() => {
            if (!busy) setConfirmation(null);
          }}
        >

          <View style={styles.modalBackdrop}>

            <View style={styles.modalCard}>

              <Ionicons
                name="warning-outline"
                size={34}
                color={COLORS.yellow}
              />

              <Text style={styles.panelTitle}>
                {confirmation?.title}
              </Text>

              <Text style={styles.muted}>
                {confirmation?.message}
              </Text>

              {!!error && (
                <Text style={styles.errorText}>
                  {error}
                </Text>
              )}

              <View style={styles.actions}>

                <ActionButton
                  label="Vazgeç"
                  disabled={busy}
                  onPress={() =>
                    setConfirmation(null)
                  }
                />

                <ActionButton
                  label={busy
                    ? 'İşleniyor...'
                    : 'Onayla'}
                  primary
                  disabled={busy}
                  onPress={() =>
                    void confirmation?.action()
                  }
                />

              </View>

            </View>

          </View>

        </Modal>

      </SafeAreaView>

    </LinearGradient>
  );
}


// ======================================================
// DESIGN SYSTEM
// ======================================================

const styles = StyleSheet.create({

  root: {
    flex: 1,
  },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingTop: Platform.OS === 'android'
      ? 38 : 10,
    paddingBottom: 16,
    gap: 12,
  },

  brandIcon: {
    width: 48,
    height: 48,
    borderRadius: 16,
    backgroundColor: '#3B2757',
    alignItems: 'center',
    justifyContent: 'center',
  },

  brand: {
    color: COLORS.yellow,
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: 0.3,
  },

  iconButton: {
    padding: 10,
    borderRadius: 13,
    backgroundColor: COLORS.card,
  },

  navContainer: {
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },

  navScroll: {
    paddingHorizontal: 16,
    paddingBottom: 12,
    gap: 8,
  },

  navItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 12,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
  },

  navActive: {
    borderColor: COLORS.yellow,
    backgroundColor: '#443653',
  },

  navText: {
    color: COLORS.lavender,
    fontSize: 13,
    fontWeight: '600',
  },

  content: {
    padding: 16,
    gap: 15,
    paddingBottom: 35,
    width: '100%',
    maxWidth: 1200,
    alignSelf: 'center',
  },

  pageHeading: {
    gap: 3,
    marginBottom: 3,
  },

  pageTitle: {
    color: COLORS.white,
    fontWeight: '800',
    fontSize: 26,
  },

  hero: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 15,
    padding: 20,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: '#6D5286',
    backgroundColor: '#35204E',
  },

  heroText: {
    flex: 1,
    gap: 9,
  },

  eyebrow: {
    color: COLORS.yellow,
    fontSize: 10,
    letterSpacing: 1.4,
    fontWeight: '700',
  },

  heroTitle: {
    fontSize: 23,
    fontWeight: '800',
    color: COLORS.white,
  },

  muted: {
    color: COLORS.muted,
    fontSize: 12,
    lineHeight: 19,
  },

  liveBadge: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#244136',
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: 9,
  },

  greenDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: COLORS.green,
  },

  liveText: {
    fontSize: 10,
    color: COLORS.green,
    fontWeight: '600',
  },

  metricsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: 11,
  },

  metric: {
    backgroundColor: COLORS.card,
    padding: 14,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: 8,
    minHeight: 155,
  },

  metricIcon: {
    backgroundColor: '#493853',
    width: 37,
    height: 37,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },

  metricLabel: {
    color: COLORS.lavender,
    fontSize: 12,
    fontWeight: '600',
  },

  metricValue: {
    color: COLORS.white,
    fontSize: 29,
    fontWeight: '800',
  },

  metricDetail: {
    color: COLORS.muted,
    fontSize: 10,
    lineHeight: 15,
  },

  panel: {
    backgroundColor: COLORS.card,
    padding: 18,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: 15,
  },

  panelTitle: {
    color: COLORS.white,
    fontSize: 17,
    fontWeight: '700',
  },

  chart: {
    flexDirection: 'row',
    height: 165,
    justifyContent: 'space-around',
  },

  chartColumn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 7,
  },

  chartBarArea: {
    height: 112,
    width: '100%',
    alignItems: 'center',
    justifyContent: 'flex-end',
  },

  chartNumber: {
    color: COLORS.white,
    fontSize: 11,
  },

  chartLabel: {
    color: COLORS.muted,
    fontSize: 10,
  },

  legend: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 20,
  },

  barRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },

  barLabel: {
    width: 90,
    color: COLORS.lavender,
    fontSize: 12,
  },

  barTrack: {
    flex: 1,
    height: 9,
    backgroundColor: '#49345D',
    borderRadius: 10,
    overflow: 'hidden',
  },

  barValue: {
    width: 43,
    textAlign: 'right',
    color: COLORS.white,
    fontSize: 12,
    fontWeight: '600',
  },

  horizontal: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },

  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },

  avatar: {
    height: 42,
    width: 42,
    borderRadius: 15,
    backgroundColor: '#533B79',
    alignItems: 'center',
    justifyContent: 'center',
  },

  avatarText: {
    color: COLORS.yellow,
    fontSize: 18,
    fontWeight: '800',
  },

  rowTitle: {
    color: COLORS.white,
    fontSize: 15,
    fontWeight: '700',
  },

  tag: {
    color: COLORS.lavender,
    backgroundColor: '#3D2B55',
    fontSize: 11,
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: 8,
  },

  tags: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },

  statusTag: {
    fontSize: 11,
    fontWeight: '700',
  },

  recordCard: {
    padding: 16,
    borderRadius: 17,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: 12,
  },

  translation: {
    color: COLORS.lavender,
    fontSize: 14,
    lineHeight: 20,
  },

  sectionHeading: {
    color: COLORS.lavender,
    fontSize: 14,
    fontWeight: '600',
  },

  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.card,
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: 10,
  },

  searchInput: {
    flex: 1,
    color: COLORS.white,
    fontSize: 14,
    paddingVertical: 14,
  },

  filters: {
    gap: 8,
    paddingVertical: 3,
  },

  filter: {
    paddingHorizontal: 15,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    backgroundColor: COLORS.card,
  },

  filterActive: {
    borderColor: COLORS.yellow,
    backgroundColor: '#493853',
  },

  filterText: {
    color: COLORS.lavender,
    fontSize: 12,
    fontWeight: '600',
  },

  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },

  actionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 42,
    paddingHorizontal: 13,
    paddingVertical: 11,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: '#66507F',
    backgroundColor: '#38264E',
  },

  primaryButton: {
    backgroundColor: COLORS.yellow,
    borderColor: COLORS.yellow,
  },

  dangerButton: {
    backgroundColor: '#50283F',
    borderColor: '#87516A',
  },

  actionText: {
    fontSize: 12,
    fontWeight: '700',
  },

  pagination: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 10,
  },

  reportBig: {
    color: COLORS.yellow,
    fontSize: 34,
    fontWeight: '800',
  },

  loading: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 75,
    gap: 15,
  },

  errorBox: {
    padding: 14,
    borderRadius: 12,
    backgroundColor: '#50283F',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },

  errorText: {
    color: COLORS.red,
    fontSize: 13,
    lineHeight: 20,
    flexShrink: 1,
  },

  noticeBox: {
    backgroundColor: '#244136',
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
    borderRadius: 12,
    gap: 8,
  },

  noticeText: {
    flex: 1,
    color: COLORS.green,
    fontSize: 13,
  },

  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(5, 2, 15, 0.85)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },

  modalCard: {
    width: '100%',
    maxWidth: 520,
    maxHeight: '88%',
    backgroundColor: COLORS.card,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 22,
    gap: 16,
  },

  fieldGroup: {
    gap: 7,
  },

  fieldLabel: {
    fontSize: 13,
    color: COLORS.lavender,
    fontWeight: '600',
  },

  input: {
    backgroundColor: COLORS.background,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    color: COLORS.white,
    padding: 13,
    fontSize: 14,
  },

  multiline: {
    minHeight: 85,
    textAlignVertical: 'top',
  },

  footer: {
    textAlign: 'center',
    color: COLORS.muted,
    fontSize: 11,
    paddingVertical: 15,
  },

});