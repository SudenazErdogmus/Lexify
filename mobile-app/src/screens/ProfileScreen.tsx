import React, { useState, useCallback } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  SafeAreaView,
  ScrollView,
  ImageBackground,
  Platform,
  TextInput,
  Modal,
  ActivityIndicator,
  KeyboardAvoidingView,
} from 'react-native';

import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import { createAccountStorage } from '../utils/accountStorage';
import { useFocusEffect } from '@react-navigation/native';
import { WebView } from 'react-native-webview';

import LexifyAlertModal, {
  LexifyAlertVariant,
} from '../components/LexifyAlertModal';

const API_URL = 'http://192.168.1.107:8000';
const bgSource = require('../../assets/login-bg.jpeg');

const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];

const YOUTUBE_LOGIN_URL =
  'https://accounts.google.com/ServiceLogin?service=youtube&continue=https%3A%2F%2Fm.youtube.com%2F';

type IconName = keyof typeof Ionicons.glyphMap;

type AccountData = {
  first_name: string;
  last_name: string;
  username: string;
  email: string;
};

type AlertData = {
  title: string;
  message: string;
  variant?: LexifyAlertVariant;
  icon?: IconName;
  confirmText?: string;
  cancelText?: string;
  destructive?: boolean;
  onConfirm?: () => void | Promise<void>;
};

const EMPTY_ACCOUNT: AccountData = {
  first_name: '',
  last_name: '',
  username: '',
  email: '',
};

const C = {
  white: '#FDF4FF',
  yellow: '#FEF08A',
  lavender: '#C4B5FD',
  muted: '#94A3B8',
  purple: '#A78BFA',
  green: '#86EFAC',
  red: '#FDA4AF',
  dark: '#1E1B4B',
};


// ======================================================
// ORTAK BILESENLER
// ======================================================

function InfoRow({
  icon,
  label,
  value,
}: {
  icon: IconName;
  label: string;
  value: string;
}) {
  return (
    <View style={styles.infoRow}>
      <View style={styles.infoIcon}>
        <Ionicons name={icon} size={21} color={C.purple} />
      </View>

      <View style={{ flex: 1 }}>
        <Text style={styles.infoLabel}>{label}</Text>
        <Text style={styles.infoValue}>
          {value || 'Henüz eklenmedi'}
        </Text>
      </View>
    </View>
  );
}


function FormField({
  icon,
  label,
  value,
  onChangeText,
  placeholder,
  email = false,
  password = false,
  noCapital = false,
  editable = true,
}: {
  icon: IconName;
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  placeholder?: string;
  email?: boolean;
  password?: boolean;
  noCapital?: boolean;
  editable?: boolean;
}) {

  const [visible, setVisible] = useState(false);

  return (
    <View style={styles.fieldGroup}>

      <Text style={styles.fieldLabel}>{label}</Text>

      <View style={styles.inputWrap}>

        <Ionicons name={icon} size={19} color={C.lavender} />

        <TextInput
          style={styles.input}
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={C.muted}
          keyboardType={email ? 'email-address' : 'default'}
          autoCapitalize={
            email || password || noCapital ? 'none' : 'words'
          }
          autoCorrect={false}
          secureTextEntry={password && !visible}
          editable={editable}
        />

        {password && (
          <TouchableOpacity
            onPress={() => setVisible(prev => !prev)}
            style={styles.eyeButton}
          >
            <Ionicons
              name={visible ? 'eye-off-outline' : 'eye-outline'}
              size={20}
              color={C.lavender}
            />
          </TouchableOpacity>
        )}

      </View>

    </View>
  );
}


function PrimaryButton({
  title,
  onPress,
  loading = false,
  disabled = false,
  icon,
}: {
  title: string;
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
  icon?: IconName;
}) {

  return (
    <TouchableOpacity
      style={[
        styles.primaryButton,
        (loading || disabled) && { opacity: 0.5 },
      ]}
      onPress={onPress}
      disabled={loading || disabled}
      activeOpacity={0.85}
    >
      {loading ? (
        <ActivityIndicator color={C.dark} />
      ) : (
        <>
          {!!icon && (
            <Ionicons name={icon} size={20} color={C.dark} />
          )}
          <Text style={styles.primaryButtonText}>{title}</Text>
        </>
      )}
    </TouchableOpacity>
  );
}


async function profileRequest(
  AsyncStorage: ReturnType<typeof createAccountStorage>,
  endpoint: string,
  method = 'GET',
  body?: Record<string, string>
) {

  const token = await AsyncStorage.getItem('userToken');

  if (!token) {
    throw new Error(
      'Oturum bulunamadı. Lütfen yeniden giriş yap.'
    );
  }

  const response = await fetch(`${API_URL}${endpoint}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {

    const message =
      data.hata ||
      data.detail ||
      Object.values(data)
        .map(value => String(value))
        .join('\n');

    throw new Error(message || 'İşlem tamamlanamadı.');
  }

  return data;
}


// ======================================================
// PROFILE SCREEN
// ======================================================

export default function ProfileScreen({ onLogout }: any) {
  const AsyncStorage = React.useMemo(() => createAccountStorage(), []);


  const [account, setAccount] =
    useState<AccountData>(EMPTY_ACCOUNT);

  const [draft, setDraft] =
    useState<AccountData>(EMPTY_ACCOUNT);

  const [showAccount, setShowAccount] = useState(false);
  const [editing, setEditing] = useState(false);
  const [showSecurity, setShowSecurity] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [saving, setSaving] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);

  const [alert, setAlert] = useState<AlertData | null>(null);

  const [level, setLevel] = useState('B1');
  const [totalWords, setTotalWords] = useState(0);
  const [masteredWords, setMasteredWords] = useState(0);

  const [isPro, setIsPro] = useState(false);
  const [showProModal, setShowProModal] = useState(false);

  const [selectedPlan, setSelectedPlan] =
    useState<'monthly' | 'yearly'>('yearly');

  const [ytConnected, setYtConnected] = useState(false);
  const [showYoutubeModal, setShowYoutubeModal] = useState(false);

  const [notionConnected, setNotionConnected] =
    useState<boolean | null>(null);


  // ====================================================
  // MEVCUT UYARI BILESENI
  // ====================================================

  const showAlert = (
    title: string,
    message: string,
    variant: LexifyAlertVariant = 'warning'
  ) => {
    setAlert({ title, message, variant });
  };

  const confirmAlert = () => {

    const action = alert?.onConfirm;

    setAlert(null);

    if (action) {
      void Promise.resolve()
        .then(action)
        .catch(() => {
          showAlert(
            'İşlem Başarısız',
            'Lütfen tekrar dene.',
            'danger'
          );
        });
    }
  };

  const renderAlert = (insideAccount: boolean) => (
    <LexifyAlertModal
      visible={!!alert && showAccount === insideAccount}
      title={alert?.title || ''}
      message={alert?.message || ''}
      variant={alert?.variant || 'info'}
      icon={alert?.icon}
      confirmText={alert?.confirmText || 'Tamam'}
      cancelText={alert?.cancelText}
      confirmDestructive={alert?.destructive || false}
      onConfirm={confirmAlert}
      onCancel={() => setAlert(null)}
    />
  );


  // ====================================================
  // PROFIL VERILERI
  // ====================================================

  const cacheAccount = async (value: AccountData) => {

    await AsyncStorage.multiSet([
      ['username', value.username],
      ['userEmail', value.email],
      ['userFirstName', value.first_name],
      ['userLastName', value.last_name],
    ]);
  };

  const loadProfileData = async () => {

    try {

      const [
        savedLevel,
        savedEmail,
        savedUser,
        savedFirst,
        savedLast,
        savedPro,
        savedYt,
        token,
      ] = await Promise.all([
        AsyncStorage.getItem('userLevel'),
        AsyncStorage.getItem('userEmail'),
        AsyncStorage.getItem('username'),
        AsyncStorage.getItem('userFirstName'),
        AsyncStorage.getItem('userLastName'),
        AsyncStorage.getItem('isPro'),
        AsyncStorage.getItem('ytPremiumConnected'),
        AsyncStorage.getItem('userToken'),
      ]);

      setAccount({
        username: savedUser || '',
        email: savedEmail || '',
        first_name: savedFirst || '',
        last_name: savedLast || '',
      });

      if (savedLevel) setLevel(savedLevel);

      setIsPro(savedPro === 'true');
      setYtConnected(savedYt === 'true');

      if (!token) return;

      const [meRes, wordsRes] = await Promise.all([

        fetch(`${API_URL}/api/me/`, {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }),

        fetch(`${API_URL}/api/contextual-words/`, {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }),

      ]);

      if (meRes.ok) {

        const me = await meRes.json();

        const updated: AccountData = {
          username: me.username || '',
          email: me.email || '',
          first_name: me.first_name || '',
          last_name: me.last_name || '',
        };

        setAccount(updated);
        await cacheAccount(updated);

        if (me.current_level) {
          setLevel(me.current_level);
          await AsyncStorage.setItem(
            'userLevel',
            me.current_level
          );
        }

        if (typeof me.notion_connected === 'boolean') {
          setNotionConnected(me.notion_connected);
        } else if (
          typeof me.notion_database_id === 'string' &&
          typeof me.notion_api_key === 'string'
        ) {
          setNotionConnected(
            Boolean(me.notion_database_id && me.notion_api_key)
          );
        } else {
          setNotionConnected(null);
        }
      }

      if (wordsRes.ok) {

        const data = await wordsRes.json();

        const words = Array.isArray(data)
          ? data
          : data.results || [];

        setTotalWords(
          Array.isArray(data)
            ? words.length
            : data.count || words.length
        );

        setMasteredWords(
          words.filter(
            (word: any) =>
              word.status === 'known' ||
              word.status === 'mastered'
          ).length
        );
      }

    } catch {
      // Sunucuya ulasilamazsa yerel profil korunur.
    }
  };

  useFocusEffect(
    useCallback(() => {
      void loadProfileData();
    }, [])
  );


  // ====================================================
  // HESABIM EKRANI
  // ====================================================

  const resetPasswords = () => {
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
  };

  const openAccount = () => {
    setDraft({ ...account });
    setEditing(false);
    setShowSecurity(false);
    resetPasswords();
    setShowAccount(true);
  };

  const discardAndClose = () => {
    setDraft({ ...account });
    setEditing(false);
    setShowSecurity(false);
    resetPasswords();
    setShowAccount(false);
  };

  const closeAccount = () => {

    if (saving || changingPassword) return;

    const changed =
      (editing &&
        JSON.stringify(draft) !== JSON.stringify(account)) ||
      Boolean(currentPassword || newPassword || confirmPassword);

    if (changed) {
      setAlert({
        title: 'Kaydedilmemiş Değişiklikler',
        message: 'Değişikliklerden vazgeçmek istediğine emin misin?',
        variant: 'warning',
        cancelText: 'Devam Et',
        confirmText: 'Vazgeç',
        onConfirm: discardAndClose,
      });
      return;
    }

    discardAndClose();
  };

  const updateDraft = (
    field: keyof AccountData,
    value: string
  ) => {
    setDraft(prev => ({
      ...prev,
      [field]: value,
    }));
  };

  const toggleEditing = () => {

    if (saving) return;

    if (!editing) {
      setDraft({ ...account });
      setEditing(true);
      return;
    }

    if (JSON.stringify(draft) !== JSON.stringify(account)) {

      setAlert({
        title: 'Değişikliklerden Vazgeç',
        message: 'Kaydedilmeyen değişiklikler kaldırılacak.',
        variant: 'warning',
        cancelText: 'Devam Et',
        confirmText: 'Vazgeç',
        onConfirm: () => {
          setDraft({ ...account });
          setEditing(false);
        },
      });

      return;
    }

    setEditing(false);
  };


  // ====================================================
  // KISISEL BILGILERI KAYDET
  // ====================================================

  const saveProfile = async () => {

    if (saving || changingPassword) return;

    const clean = {
      first_name: draft.first_name.trim(),
      last_name: draft.last_name.trim(),
      username: draft.username.trim(),
      email: draft.email.trim().toLowerCase(),
    };

    if (
      !clean.first_name ||
      !clean.last_name ||
      !clean.username
    ) {
      showAlert(
        'Eksik Bilgi',
        'Ad, soyad ve kullanıcı adı alanlarını doldur.'
      );
      return;
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean.email)) {
      showAlert(
        'Geçersiz E-posta',
        'Geçerli bir e-posta adresi gir.'
      );
      return;
    }

    setSaving(true);

    try {

      const data = await profileRequest(
        AsyncStorage,
        '/api/me/',
        'PATCH',
        clean
      );

      const updated: AccountData = {
        first_name: data.first_name ?? clean.first_name,
        last_name: data.last_name ?? clean.last_name,
        username: data.username ?? clean.username,
        email: data.email ?? clean.email,
      };

      setAccount(updated);
      setDraft(updated);
      setEditing(false);

      await cacheAccount(updated);

      showAlert(
        'Bilgilerin Güncellendi!',
        'Kişisel bilgilerin başarıyla kaydedildi.',
        'success'
      );

    } catch (e) {
      showAlert(
        'Güncellenemedi',
        e instanceof Error
          ? e.message
          : 'Bilgiler kaydedilemedi.',
        'danger'
      );
    } finally {
      setSaving(false);
    }
  };


  // ====================================================
  // SIFRE GUNCELLEME
  // ====================================================

  const savePassword = async () => {

    if (changingPassword || saving) return;

    if (!currentPassword) {
      showAlert(
        'Mevcut Şifren Gerekli',
        'Güvenliğin için önce mevcut şifreni gir.'
      );
      return;
    }

    if (newPassword.length < 8) {
      showAlert(
        'Zayıf Şifre',
        'Yeni şifren en az 8 karakter olmalıdır.'
      );
      return;
    }

    if (newPassword !== confirmPassword) {
      showAlert(
        'Şifreler Uyuşmuyor',
        'Yeni şifre ve tekrar alanı aynı olmalıdır.'
      );
      return;
    }

    if (currentPassword === newPassword) {
      showAlert(
        'Farklı Bir Şifre Seç',
        'Yeni şifren mevcut şifrenden farklı olmalıdır.'
      );
      return;
    }

    setChangingPassword(true);

    try {

      const result = await profileRequest(
        AsyncStorage,
        '/api/account/change-password/',
        'POST',
        {
          current_password: currentPassword,
          new_password: newPassword,
          confirm_password: confirmPassword,
        }
      );

      if (result.success !== true) {
        throw new Error('Şifre güncellemesi doğrulanamadı.');
      }

      if (result.access && result.refresh) {
        await AsyncStorage.multiSet([
          ['userToken', result.access],
          ['refreshToken', result.refresh],
        ]);
      }

      resetPasswords();
      setShowSecurity(false);

      showAlert(
        'Şifren Güncellendi!',
        'Yeni şifren başarıyla kaydedildi.',
        'success'
      );

    } catch (e) {

      showAlert(
        'Şifre Güncellenemedi',
        e instanceof Error
          ? e.message
          : 'Şifre değiştirme işlemi tamamlanamadı.',
        'danger'
      );

    } finally {
      setChangingPassword(false);
    }
  };


  // ====================================================
  // SEVIYE GUNCELLEME
  // ====================================================

  const handleSelectLevel = (lvl: string) => {

    if (lvl === level) return;

    setAlert({
      title: 'Seviye Değişikliği',
      message:
        `İngilizce seviyeni ${lvl} olarak güncellemek ister misin? Analiz sonuçları yeni seviyene göre belirlenecek.`,
      variant: 'warning',
      icon: 'school-outline',
      cancelText: 'Vazgeç',
      confirmText: 'Güncelle',

      onConfirm: async () => {
        try {

          await profileRequest(
        AsyncStorage,
            '/api/me/',
            'PATCH',
            { current_level: lvl }
          );

          setLevel(lvl);
          await AsyncStorage.setItem('userLevel', lvl);

          showAlert(
            'Seviyen Güncellendi',
            `İngilizce seviyen ${lvl} olarak kaydedildi.`,
            'success'
          );

        } catch {
          showAlert(
            'Güncellenemedi',
            'Sunucu bağlantısını kontrol edip tekrar dene.',
            'danger'
          );
        }
      },
    });
  };


  // ====================================================
  // PRO VE YOUTUBE
  // ====================================================

  const handleActivatePro = async () => {

    try {

      await AsyncStorage.setItem('isPro', 'true');

      setIsPro(true);
      setShowProModal(false);

      showAlert(
        'Lexify Pro',
        'Demo Pro özellikleri bu cihazda etkinleştirildi.',
        'success'
      );

    } catch {
      showAlert(
        'İşlem Başarısız',
        'Pro durumu kaydedilemedi.',
        'danger'
      );
    }
  };

  const handleConfirmYoutubeConnected = async () => {

    try {

      await AsyncStorage.setItem(
        'ytPremiumConnected',
        'true'
      );

      setYtConnected(true);
      setShowYoutubeModal(false);

      showAlert(
        'Oturum Kaydedildi',
        'YouTube bağlantı tercihin kaydedildi. Premium durumu otomatik doğrulanmaz.',
        'success'
      );

    } catch {
      showAlert(
        'İşlem Başarısız',
        'YouTube bağlantısı kaydedilemedi.',
        'danger'
      );
    }
  };

  const confirmLogout = () => {

    setAlert({
      title: 'Çıkış Yap',
      message:
        'Hesabından çıkış yapmak istediğine emin misin? Kayıtların bu cihazda hesabına özel olarak korunur.',
      variant: 'danger',
      icon: 'log-out-outline',
      confirmText: 'Çıkış Yap',
      cancelText: 'Vazgeç',
      destructive: true,
      onConfirm: async () => {
        await onLogout?.();
      },
    });
  };

  const fullName =
    `${account.first_name} ${account.last_name}`.trim();

  const displayName =
    fullName || account.username || 'Kullanıcı';

  const avatarInitial =
    displayName.charAt(0).toUpperCase();


  // ====================================================
  // PROFIL ANA EKRANI
  // ====================================================

  return (
    <ImageBackground source={bgSource} style={styles.background}>
      <LinearGradient
        colors={[
          'rgba(26,11,46,0.6)',
          'rgba(26,11,46,0.9)',
          'rgba(26,11,46,1)',
        ]}
        style={styles.root}
      >
        <SafeAreaView style={styles.container}>

          <View style={styles.header}>
            <Text style={styles.title}>Profil</Text>
          </View>

          <ScrollView
            contentContainerStyle={styles.scroll}
            showsVerticalScrollIndicator={false}
          >

            <TouchableOpacity
              activeOpacity={0.85}
              onPress={openAccount}
            >
              <BlurView
                intensity={45}
                tint="dark"
                style={styles.profileCard}
              >

                <View style={styles.avatarCircle}>
                  <Text style={styles.avatarLetter}>
                    {avatarInitial}
                  </Text>
                </View>

                <View style={styles.profileInfo}>

                  <View style={styles.nameRow}>

                    <Text style={styles.username} numberOfLines={1}>
                      {displayName}
                    </Text>

                    <View style={[
                      styles.planBadge,
                      isPro && styles.planBadgePro,
                    ]}>
                      <Text style={[
                        styles.planBadgeText,
                        isPro && { color: C.dark },
                      ]}>
                        {isPro ? 'PRO' : 'ÜCRETSİZ'}
                      </Text>
                    </View>

                  </View>

                  {!!account.username && (
                    <Text style={styles.nickname}>
                      @{account.username}
                    </Text>
                  )}

                  <Text style={styles.smallMuted}>
                    Hesap ve kişisel bilgiler
                  </Text>

                </View>

                <Ionicons
                  name="chevron-forward"
                  size={21}
                  color={C.yellow}
                />

              </BlurView>
            </TouchableOpacity>


            {/* ISTATISTIKLER */}

            <View style={styles.statsRow}>

              {[
                {
                  icon: 'book-outline' as IconName,
                  value: totalWords,
                  label: 'Kayıtlı Kelime',
                  color: C.yellow,
                },
                {
                  icon: 'checkmark-done-circle-outline' as IconName,
                  value: masteredWords,
                  label: 'Öğrenilen',
                  color: C.green,
                },
                {
                  icon: 'school-outline' as IconName,
                  value: level,
                  label: 'Seviye',
                  color: C.lavender,
                },
              ].map(item => (

                <BlurView
                  key={item.label}
                  intensity={35}
                  tint="dark"
                  style={styles.statBox}
                >
                  <Ionicons
                    name={item.icon}
                    size={22}
                    color={item.color}
                  />

                  <Text style={styles.statValue}>
                    {item.value}
                  </Text>

                  <Text
                    style={styles.statLabel}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                  >
                    {item.label}
                  </Text>
                </BlurView>

              ))}

            </View>


            {/* PRO KARTI */}

            <TouchableOpacity
              activeOpacity={0.88}
              onPress={() => !isPro && setShowProModal(true)}
            >

              <LinearGradient
                colors={
                  isPro
                    ? [
                        'rgba(134,239,172,0.22)',
                        'rgba(30,15,50,0.6)',
                      ]
                    : [
                        'rgba(254,240,138,0.25)',
                        'rgba(167,139,250,0.18)',
                      ]
                }
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={styles.proBanner}
              >

                <View style={styles.proIcon}>
                  <Ionicons
                    name={isPro ? 'shield-checkmark' : 'sparkles'}
                    size={24}
                    color={C.yellow}
                  />
                </View>

                <View style={{ flex: 1 }}>

                  <Text style={styles.proTitle}>
                    {isPro
                      ? 'Lexify Pro Aktif'
                      : "Lexify Pro'ya Yükselt"}
                  </Text>

                  <Text style={styles.proSubtitle}>
                    {isPro
                      ? 'Pro demo özellikleri açık.'
                      : 'Sınırsız PDF/YouTube analizi, reklamsız kartlar ve özel raporlar.'}
                  </Text>

                </View>

                {!isPro && (
                  <Ionicons
                    name="chevron-forward"
                    size={20}
                    color={C.yellow}
                  />
                )}

              </LinearGradient>

            </TouchableOpacity>


            {/* INGILIZCE SEVIYESI */}

            <BlurView
              intensity={35}
              tint="dark"
              style={styles.sectionCard}
            >

              <Text style={styles.sectionTitle}>
                İngilizce Seviyem
              </Text>

              <View style={styles.levelRow}>

                {LEVELS.map(lvl => {

                  const active = level === lvl;

                  return (
                    <TouchableOpacity
                      key={lvl}
                      onPress={() => handleSelectLevel(lvl)}
                      activeOpacity={0.8}
                      style={[
                        styles.levelChip,
                        active && styles.levelActive,
                      ]}
                    >
                      <Text style={[
                        styles.levelText,
                        active && { color: C.dark },
                      ]}>
                        {lvl}
                      </Text>
                    </TouchableOpacity>
                  );
                })}

              </View>

            </BlurView>


            {/* YOUTUBE VE NOTION */}

            <BlurView
              intensity={35}
              tint="dark"
              style={styles.sectionCard}
            >

              <TouchableOpacity
                style={styles.menuRow}
                onPress={() => setShowYoutubeModal(true)}
                activeOpacity={0.75}
              >

                <View style={styles.menuIcon}>
                  <Ionicons
                    name="logo-youtube"
                    size={23}
                    color="#F43F5E"
                  />
                </View>

                <View style={styles.menuInfo}>
                  <Text style={styles.menuTitle}>
                    YouTube Hesabı
                  </Text>
                  <Text style={styles.smallMuted}>
                    Premium bağlantısı
                  </Text>
                </View>

                <View style={
                  ytConnected
                    ? styles.connectedPill
                    : styles.connectPill
                }>
                  <Text style={[
                    styles.pillText,
                    { color: ytConnected ? C.green : C.yellow },
                  ]}>
                    {ytConnected ? 'Kaydedildi' : 'Bağla'}
                  </Text>
                </View>

              </TouchableOpacity>

              <View style={styles.divider} />

              <View style={styles.menuRow}>

                <View style={styles.menuIcon}>
                  <Ionicons
                    name="sync-circle-outline"
                    size={23}
                    color={C.green}
                  />
                </View>

                <View style={styles.menuInfo}>
                  <Text style={styles.menuTitle}>
                    Notion Senkronizasyonu
                  </Text>
                  <Text style={styles.smallMuted}>
                    Kelime koleksiyonun
                  </Text>
                </View>

                <View style={
                  notionConnected
                    ? styles.connectedPill
                    : styles.neutralPill
                }>
                  <Text style={[
                    styles.pillText,
                    { color: notionConnected ? C.green : C.lavender },
                  ]}>
                    {notionConnected === null
                      ? 'Belirsiz'
                      : notionConnected
                        ? 'Yapılandırıldı'
                        : 'Bağlı değil'}
                  </Text>
                </View>

              </View>

            </BlurView>


            {/* CIKIS */}

            <TouchableOpacity
              style={styles.logoutButton}
              onPress={confirmLogout}
              activeOpacity={0.85}
            >
              <Ionicons
                name="log-out-outline"
                size={21}
                color={C.red}
              />
              <Text style={styles.logoutText}>
                Çıkış Yap
              </Text>
            </TouchableOpacity>

          </ScrollView>


          {/* ============================================
              HESABIM EKRANI
              ============================================ */}

          <Modal
            visible={showAccount}
            animationType="slide"
            onRequestClose={closeAccount}
          >

            <ImageBackground source={bgSource} style={styles.background}>
              <LinearGradient
                colors={[
                  'rgba(26,11,46,0.65)',
                  'rgba(26,11,46,0.9)',
                  'rgba(26,11,46,1)',
                ]}
                style={styles.root}
              >

                <SafeAreaView style={styles.container}>

                  <View style={styles.accountHeader}>

                    <TouchableOpacity
                      onPress={closeAccount}
                      style={styles.backButton}
                    >
                      <Ionicons
                        name="arrow-back"
                        size={22}
                        color={C.lavender}
                      />
                    </TouchableOpacity>

                    <Text style={styles.title}>Hesabım</Text>

                    <View style={styles.headerShield}>
                      <Ionicons
                        name="shield-checkmark-outline"
                        size={24}
                        color={C.yellow}
                      />
                    </View>

                  </View>

                  <KeyboardAvoidingView
                    style={styles.root}
                    behavior={Platform.OS === 'ios' ? 'padding' : undefined}
                  >

                    <ScrollView
                      contentContainerStyle={styles.accountScroll}
                      keyboardShouldPersistTaps="handled"
                      showsVerticalScrollIndicator={false}
                    >

                      <View style={styles.accountHero}>

                        <View style={styles.largeAvatar}>
                          <Text style={styles.largeAvatarText}>
                            {avatarInitial}
                          </Text>
                        </View>

                        <Text style={styles.accountName}>
                          {displayName}
                        </Text>

                        {!!account.username && (
                          <Text style={styles.accountUsername}>
                            @{account.username}
                          </Text>
                        )}

                        <Text style={styles.smallMuted}>
                          Lexify üyesi
                        </Text>

                      </View>


                      {/* KISISEL BILGILER */}

                      <BlurView
                        intensity={40}
                        tint="dark"
                        style={styles.sectionCard}
                      >

                        <View style={styles.cardHeader}>

                          <Ionicons
                            name="person-circle-outline"
                            size={22}
                            color={C.yellow}
                          />

                          <Text style={styles.cardTitle}>
                            Kişisel Bilgiler
                          </Text>

                          <TouchableOpacity
                            disabled={saving || changingPassword}
                            style={styles.editButton}
                            onPress={toggleEditing}
                          >
                            <Ionicons
                              name={editing ? 'close-outline' : 'pencil-outline'}
                              size={15}
                              color={C.yellow}
                            />

                            <Text style={styles.editText}>
                              {editing ? 'Vazgeç' : 'Düzenle'}
                            </Text>
                          </TouchableOpacity>

                        </View>

                        {editing ? (

                          <>

                            <FormField
                              icon="person-outline"
                              label="Ad"
                              value={draft.first_name}
                              onChangeText={value =>
                                updateDraft('first_name', value)
                              }
                              placeholder="Adınız"
                              editable={!saving}
                            />

                            <FormField
                              icon="person-outline"
                              label="Soyad"
                              value={draft.last_name}
                              onChangeText={value =>
                                updateDraft('last_name', value)
                              }
                              placeholder="Soyadınız"
                              editable={!saving}
                            />

                            <FormField
                              icon="at-outline"
                              label="Kullanıcı adı"
                              value={draft.username}
                              onChangeText={value =>
                                updateDraft('username', value)
                              }
                              noCapital
                              editable={!saving}
                            />

                            <FormField
                              icon="mail-outline"
                              label="E-posta adresi"
                              value={draft.email}
                              onChangeText={value =>
                                updateDraft('email', value)
                              }
                              email
                              editable={!saving}
                            />

                            <PrimaryButton
                              title="Bilgileri Kaydet"
                              icon="checkmark-circle-outline"
                              loading={saving}
                              disabled={changingPassword}
                              onPress={() => void saveProfile()}
                            />

                          </>

                        ) : (

                          <>

                            <InfoRow
                              icon="person-outline"
                              label="Ad"
                              value={account.first_name}
                            />

                            <View style={styles.infoDivider} />

                            <InfoRow
                              icon="person-outline"
                              label="Soyad"
                              value={account.last_name}
                            />

                            <View style={styles.infoDivider} />

                            <InfoRow
                              icon="at-outline"
                              label="Kullanıcı adı"
                              value={account.username}
                            />

                            <View style={styles.infoDivider} />

                            <InfoRow
                              icon="mail-outline"
                              label="E-posta adresi"
                              value={account.email}
                            />

                          </>

                        )}

                      </BlurView>


                      {/* HESAP GUVENLIGI */}

                      <BlurView
                        intensity={40}
                        tint="dark"
                        style={styles.sectionCard}
                      >

                        <View style={styles.cardHeader}>

                          <Ionicons
                            name="shield-checkmark-outline"
                            size={22}
                            color={C.yellow}
                          />

                          <Text style={styles.cardTitle}>
                            Hesap Güvenliği
                          </Text>

                        </View>

                        <TouchableOpacity
                          activeOpacity={0.8}
                          disabled={changingPassword || saving}
                          style={styles.securityRow}
                          onPress={() => {

                            if (showSecurity) {
                              resetPasswords();
                            }

                            setShowSecurity(!showSecurity);
                          }}
                        >

                          <View style={styles.infoIcon}>
                            <Ionicons
                              name="lock-closed-outline"
                              size={21}
                              color={C.lavender}
                            />
                          </View>

                          <View style={{ flex: 1 }}>
                            <Text style={styles.infoLabel}>Şifre</Text>
                            <Text style={styles.maskedPassword}>
                              ••••••••••
                            </Text>
                          </View>

                          <Text style={styles.editText}>
                            {showSecurity ? 'Kapat' : 'Değiştir'}
                          </Text>

                          <Ionicons
                            name={showSecurity ? 'chevron-up' : 'chevron-forward'}
                            size={18}
                            color={C.yellow}
                          />

                        </TouchableOpacity>

                        {showSecurity && (

                          <>

                            <FormField
                              icon="lock-closed-outline"
                              label="Mevcut şifre"
                              value={currentPassword}
                              onChangeText={setCurrentPassword}
                              placeholder="Mevcut şifren"
                              password
                              editable={!changingPassword}
                            />

                            <FormField
                              icon="lock-closed-outline"
                              label="Yeni şifre"
                              value={newPassword}
                              onChangeText={setNewPassword}
                              placeholder="En az 8 karakter"
                              password
                              editable={!changingPassword}
                            />

                            <FormField
                              icon="lock-closed-outline"
                              label="Yeni şifre (tekrar)"
                              value={confirmPassword}
                              onChangeText={setConfirmPassword}
                              placeholder="Yeni şifreni doğrula"
                              password
                              editable={!changingPassword}
                            />

                            <PrimaryButton
                              title="Şifreyi Güncelle"
                              icon="shield-checkmark-outline"
                              loading={changingPassword}
                              disabled={saving}
                              onPress={() => void savePassword()}
                            />

                          </>

                        )}

                        <View style={styles.securityHint}>

                          <Ionicons
                            name="information-circle-outline"
                            size={17}
                            color={C.muted}
                          />

                          <Text style={styles.hintText}>
                            Şifren güvenliğin için görüntülenmez.
                          </Text>

                        </View>

                      </BlurView>

                      <Text style={styles.footer}>
                        Lexify · Hesap ve Gizlilik
                      </Text>

                    </ScrollView>

                  </KeyboardAvoidingView>

                  {renderAlert(true)}

                </SafeAreaView>
              </LinearGradient>
            </ImageBackground>
          </Modal>


          {/* ABONELIK MODALI */}

          <Modal
            visible={showProModal}
            transparent
            animationType="slide"
            onRequestClose={() => setShowProModal(false)}
          >

            <View style={styles.modalBackdrop}>

              <BlurView
                intensity={60}
                tint="dark"
                style={styles.modalCard}
              >

                <View style={styles.modalHeader}>

                  <Text style={styles.modalTitle}>
                    Lexify Pro
                  </Text>

                  <TouchableOpacity onPress={() => setShowProModal(false)}>
                    <Ionicons name="close" size={24} color={C.lavender} />
                  </TouchableOpacity>

                </View>

                <Text style={styles.modalSubtitle}>
                  Yapay zeka destekli kelime öğrenimini sınırsız hale getir.
                </Text>

                <TouchableOpacity
                  style={[
                    styles.planOption,
                    selectedPlan === 'yearly' && styles.planOptionActive,
                  ]}
                  onPress={() => setSelectedPlan('yearly')}
                >

                  <View style={{ flex: 1 }}>
                    <Text style={styles.planName}>Yıllık Plan</Text>
                    <Text style={styles.smallMuted}>
                      %40 İndirim • Aylık ₺59,90
                    </Text>
                  </View>

                  <Text style={styles.planPrice}>₺719 / yıl</Text>

                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.planOption,
                    selectedPlan === 'monthly' && styles.planOptionActive,
                  ]}
                  onPress={() => setSelectedPlan('monthly')}
                >

                  <View style={{ flex: 1 }}>
                    <Text style={styles.planName}>Aylık Plan</Text>
                    <Text style={styles.smallMuted}>
                      İstediğin zaman iptal et
                    </Text>
                  </View>

                  <Text style={styles.planPrice}>₺99 / ay</Text>

                </TouchableOpacity>

                <PrimaryButton
                  title="Pro Demoyu Etkinleştir"
                  icon="sparkles-outline"
                  onPress={() => void handleActivatePro()}
                />

                <Text style={styles.footer}>
                  Demo sürümü · Ödeme alınmaz
                </Text>

              </BlurView>

            </View>

          </Modal>


          {/* YOUTUBE MODALI */}

          <Modal
            visible={showYoutubeModal}
            animationType="slide"
            onRequestClose={() => setShowYoutubeModal(false)}
          >

            <SafeAreaView style={styles.ytContainer}>

              <View style={styles.ytHeader}>

                <TouchableOpacity onPress={() => setShowYoutubeModal(false)}>
                  <Ionicons name="close" size={23} color={C.white} />
                </TouchableOpacity>

                <Text style={styles.ytTitle}>
                  YouTube Hesabına Giriş
                </Text>

                <TouchableOpacity
                  style={styles.ytDoneButton}
                  onPress={() => void handleConfirmYoutubeConnected()}
                >
                  <Text style={styles.ytDoneText}>Tamam</Text>
                </TouchableOpacity>

              </View>

              <WebView
                source={{ uri: YOUTUBE_LOGIN_URL }}
                incognito
                sharedCookiesEnabled={false}
                thirdPartyCookiesEnabled={false}
                javaScriptEnabled
                domStorageEnabled
                userAgent="Mozilla/5.0 (Linux; Android 13; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36"
                style={{ flex: 1 }}
              />

            </SafeAreaView>

          </Modal>

          {renderAlert(false)}

        </SafeAreaView>
      </LinearGradient>
    </ImageBackground>
  );
}


// ======================================================
// TASARIM
// ======================================================

const styles = StyleSheet.create({

  root: { flex: 1 },

  background: {
    flex: 1,
    width: '100%',
    height: '100%',
  },

  container: {
    flex: 1,
    paddingTop: Platform.OS === 'android' ? 36 : 8,
  },

  header: {
    alignItems: 'center',
    paddingVertical: 14,
  },

  title: {
    fontSize: 20,
    fontWeight: 'bold',
    color: C.white,
    letterSpacing: 0.3,
  },

  scroll: {
    paddingHorizontal: 20,
    paddingBottom: 32,
  },

  profileCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(30,15,50,0.5)',
    padding: 17,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: 'rgba(254,240,138,0.25)',
    overflow: 'hidden',
    marginBottom: 16,
  },

  avatarCircle: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: 'rgba(254,240,138,0.2)',
    borderWidth: 1.5,
    borderColor: C.yellow,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 14,
  },

  avatarLetter: {
    color: C.yellow,
    fontSize: 26,
    fontWeight: 'bold',
  },

  profileInfo: {
    flex: 1,
    paddingRight: 8,
    gap: 4,
  },

  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    flexWrap: 'wrap',
  },

  username: {
    fontSize: 20,
    fontWeight: 'bold',
    color: C.white,
    flexShrink: 1,
  },

  nickname: {
    fontSize: 13,
    fontWeight: '600',
    color: C.lavender,
  },

  smallMuted: {
    fontSize: 11,
    lineHeight: 17,
    color: C.muted,
  },

  planBadge: {
    backgroundColor: 'rgba(196,181,253,0.18)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },

  planBadgePro: {
    backgroundColor: C.yellow,
  },

  planBadgeText: {
    color: C.lavender,
    fontSize: 9,
    fontWeight: 'bold',
  },

  statsRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 16,
  },

  statBox: {
    flex: 1,
    alignItems: 'center',
    backgroundColor: 'rgba(30,15,50,0.45)',
    paddingVertical: 14,
    paddingHorizontal: 4,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: 'rgba(254,240,138,0.15)',
    overflow: 'hidden',
  },

  statValue: {
    color: C.white,
    fontSize: 18,
    fontWeight: 'bold',
    marginTop: 7,
  },

  statLabel: {
    color: C.muted,
    fontSize: 11,
    marginTop: 4,
  },

  proBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(254,240,138,0.4)',
    marginBottom: 16,
    gap: 12,
  },

  proIcon: {
    backgroundColor: 'rgba(254,240,138,0.15)',
    padding: 10,
    borderRadius: 14,
  },

  proTitle: {
    color: C.yellow,
    fontSize: 16,
    fontWeight: 'bold',
  },

  proSubtitle: {
    color: '#E2E8F0',
    fontSize: 12,
    marginTop: 3,
    lineHeight: 17,
  },

  sectionCard: {
    backgroundColor: 'rgba(30,15,50,0.45)',
    padding: 18,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: 'rgba(196,181,253,0.2)',
    overflow: 'hidden',
    marginBottom: 16,
  },

  sectionTitle: {
    color: C.lavender,
    fontSize: 13,
    fontWeight: '700',
    marginBottom: 14,
  },

  levelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 6,
  },

  levelChip: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: 1,
    borderColor: 'rgba(196,181,253,0.2)',
  },

  levelActive: {
    backgroundColor: C.yellow,
    borderColor: C.yellow,
  },

  levelText: {
    color: C.lavender,
    fontSize: 13,
    fontWeight: '600',
  },

  menuRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 6,
    gap: 10,
  },

  menuIcon: {
    width: 34,
    height: 34,
    borderRadius: 11,
    backgroundColor: 'rgba(196,181,253,0.08)',
    justifyContent: 'center',
    alignItems: 'center',
  },

  menuInfo: {
    flex: 1,
    gap: 3,
  },

  menuTitle: {
    color: C.white,
    fontSize: 14,
    fontWeight: '600',
  },

  divider: {
    height: 1,
    backgroundColor: 'rgba(255,255,255,0.08)',
    marginVertical: 13,
  },

  connectedPill: {
    backgroundColor: 'rgba(134,239,172,0.16)',
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: 10,
  },

  connectPill: {
    backgroundColor: 'rgba(254,240,138,0.18)',
    borderWidth: 1,
    borderColor: 'rgba(254,240,138,0.35)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 10,
  },

  neutralPill: {
    backgroundColor: 'rgba(196,181,253,0.12)',
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 10,
  },

  pillText: {
    fontSize: 10,
    fontWeight: 'bold',
  },

  logoutButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: 'rgba(244,63,94,0.14)',
    borderWidth: 1,
    borderColor: 'rgba(244,63,94,0.4)',
    paddingVertical: 15,
    borderRadius: 16,
  },

  logoutText: {
    color: C.red,
    fontSize: 16,
    fontWeight: 'bold',
  },


  // HESABIM

  accountHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 12,
  },

  backButton: {
    width: 40,
    height: 40,
    borderRadius: 13,
    backgroundColor: 'rgba(196,181,253,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(196,181,253,0.2)',
    alignItems: 'center',
    justifyContent: 'center',
  },

  headerShield: {
    width: 40,
    alignItems: 'center',
  },

  accountScroll: {
    paddingHorizontal: 20,
    paddingBottom: 35,
  },

  accountHero: {
    alignItems: 'center',
    paddingTop: 14,
    paddingBottom: 27,
    gap: 7,
  },

  largeAvatar: {
    width: 90,
    height: 90,
    borderRadius: 45,
    backgroundColor: 'rgba(254,240,138,0.2)',
    borderWidth: 2,
    borderColor: C.yellow,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 5,
  },

  largeAvatarText: {
    color: C.yellow,
    fontSize: 39,
    fontWeight: 'bold',
  },

  accountName: {
    color: C.white,
    fontSize: 23,
    fontWeight: 'bold',
  },

  accountUsername: {
    color: C.lavender,
    fontSize: 14,
  },

  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    marginBottom: 17,
  },

  cardTitle: {
    flex: 1,
    color: C.white,
    fontSize: 15,
    fontWeight: 'bold',
  },

  editButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(254,240,138,0.1)',
    paddingHorizontal: 9,
    paddingVertical: 7,
    borderRadius: 9,
  },

  editText: {
    color: C.yellow,
    fontSize: 12,
    fontWeight: '600',
  },

  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 7,
  },

  infoIcon: {
    width: 39,
    height: 39,
    borderRadius: 12,
    backgroundColor: 'rgba(167,139,250,0.1)',
    alignItems: 'center',
    justifyContent: 'center',
  },

  infoLabel: {
    color: C.muted,
    fontSize: 11,
    marginBottom: 5,
  },

  infoValue: {
    color: C.white,
    fontSize: 15,
    fontWeight: '500',
  },

  infoDivider: {
    height: 1,
    backgroundColor: 'rgba(196,181,253,0.12)',
    marginVertical: 8,
  },

  fieldGroup: {
    marginBottom: 13,
    gap: 7,
  },

  fieldLabel: {
    color: C.lavender,
    fontSize: 12,
    fontWeight: '600',
  },

  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingHorizontal: 12,
    backgroundColor: 'rgba(0,0,0,0.35)',
    borderWidth: 1,
    borderColor: 'rgba(167,139,250,0.35)',
    borderRadius: 12,
  },

  input: {
    flex: 1,
    fontSize: 14,
    paddingVertical: 13,
    color: C.white,
  },

  eyeButton: {
    paddingVertical: 10,
    paddingLeft: 4,
  },

  primaryButton: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
    backgroundColor: C.yellow,
    paddingVertical: 14,
    borderRadius: 14,
    marginTop: 8,
  },

  primaryButtonText: {
    fontSize: 15,
    fontWeight: 'bold',
    color: C.dark,
  },

  securityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
    marginBottom: 12,
  },

  maskedPassword: {
    color: C.white,
    fontSize: 16,
    letterSpacing: 3,
  },

  securityHint: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: 'rgba(196,181,253,0.12)',
    marginTop: 6,
  },

  hintText: {
    color: C.muted,
    fontSize: 11,
    lineHeight: 17,
    flex: 1,
  },

  footer: {
    color: C.muted,
    fontSize: 11,
    textAlign: 'center',
    marginTop: 10,
  },


  // ABONELIK

  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.7)',
    justifyContent: 'flex-end',
    padding: 16,
  },

  modalCard: {
    backgroundColor: 'rgba(26,11,46,0.95)',
    borderRadius: 28,
    padding: 22,
    borderWidth: 1.5,
    borderColor: 'rgba(254,240,138,0.35)',
    overflow: 'hidden',
  },

  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },

  modalTitle: {
    color: C.yellow,
    fontSize: 22,
    fontWeight: 'bold',
  },

  modalSubtitle: {
    color: C.lavender,
    fontSize: 14,
    lineHeight: 20,
    marginBottom: 18,
  },

  planOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 16,
    borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderWidth: 1.5,
    borderColor: 'rgba(196,181,253,0.2)',
    marginBottom: 12,
  },

  planOptionActive: {
    borderColor: C.yellow,
    backgroundColor: 'rgba(254,240,138,0.12)',
  },

  planName: {
    color: C.white,
    fontSize: 16,
    fontWeight: 'bold',
    marginBottom: 4,
  },

  planPrice: {
    color: C.yellow,
    fontSize: 16,
    fontWeight: 'bold',
  },


  // YOUTUBE

  ytContainer: {
    flex: 1,
    backgroundColor: '#130B29',
    paddingTop: Platform.OS === 'android' ? 30 : 0,
  },

  ytHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 8,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(196,181,253,0.2)',
  },

  ytTitle: {
    color: C.white,
    fontSize: 15,
    fontWeight: 'bold',
    flex: 1,
    textAlign: 'center',
  },

  ytDoneButton: {
    backgroundColor: C.yellow,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 10,
  },

  ytDoneText: {
    color: C.dark,
    fontSize: 13,
    fontWeight: 'bold',
  },

});