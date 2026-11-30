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
  Alert,
  Modal,
  ActivityIndicator,
  KeyboardAvoidingView,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect } from '@react-navigation/native';
import { WebView } from 'react-native-webview';

const API_URL = 'http://192.168.1.107:8000';
const bgSource = require('../../assets/login-bg.jpeg');
const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
const YOUTUBE_LOGIN_URL =
  'https://accounts.google.com/ServiceLogin?service=youtube&continue=https%3A%2F%2Fm.youtube.com%2F';

export default function ProfileScreen({ onLogout }: any) {
  const [username, setUsername] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');

  // Ayrı Tam Sayfa Profil & Şifre Düzenleme Ekranı
  const [showEditModal, setShowEditModal] = useState(false);
  const [editFirstName, setEditFirstName] = useState('');
  const [editLastName, setEditLastName] = useState('');
  const [editUsername, setEditUsername] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [isSavingProfile, setIsSavingProfile] = useState(false);

  const [level, setLevel] = useState('B1');
  const [totalWords, setTotalWords] = useState(0);
  const [masteredWords, setMasteredWords] = useState(0);

  const [isPro, setIsPro] = useState(false);
  const [showProModal, setShowProModal] = useState(false);
  const [selectedPlan, setSelectedPlan] = useState<'monthly' | 'yearly'>('yearly');

  // YouTube Premium bağlantısı
  const [ytConnected, setYtConnected] = useState(false);
  const [showYoutubeModal, setShowYoutubeModal] = useState(false);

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

      if (savedLevel) setLevel(savedLevel);
      if (savedEmail) setEmail(savedEmail);
      if (savedUser) setUsername(savedUser);
      if (savedFirst) setFirstName(savedFirst);
      if (savedLast) setLastName(savedLast);
      if (savedPro === 'true') setIsPro(true);
      if (savedYt === 'true') setYtConnected(true);

      if (token) {
        const [meRes, wordsRes] = await Promise.all([
          fetch(`${API_URL}/api/me/`, {
            headers: { Authorization: `Bearer ${token}` },
          }),
          fetch(`${API_URL}/api/contextual-words/`, {
            headers: { Authorization: `Bearer ${token}` },
          }),
        ]);

        if (meRes.ok) {
          const me = await meRes.json();
          setUsername(me.username || '');
          setEmail(me.email || '');
          setFirstName(me.first_name || '');
          setLastName(me.last_name || '');
          if (me.current_level) {
            setLevel(me.current_level);
            await AsyncStorage.setItem('userLevel', me.current_level);
          }
          await AsyncStorage.setItem('username', me.username || '');
          await AsyncStorage.setItem('userEmail', me.email || '');
          await AsyncStorage.setItem('userFirstName', me.first_name || '');
          await AsyncStorage.setItem('userLastName', me.last_name || '');
        }

        if (wordsRes.ok) {
          const data = await wordsRes.json();
          setTotalWords(data.length);
          setMasteredWords(
            data.filter((w: any) => w.status === 'known' || w.status === 'mastered').length
          );
        }
      }
    } catch {
      // Sunucu kapalıysa yerel değerlerle devam et
    }
  };

  useFocusEffect(
    useCallback(() => {
      loadProfileData();
    }, [])
  );

  const openProfileEditor = () => {
    setEditFirstName(firstName);
    setEditLastName(lastName);
    setEditUsername(username);
    setEditEmail(email);
    setNewPassword('');
    setConfirmPassword('');
    setShowNewPassword(false);
    setShowEditModal(true);
  };

  const handleSaveProfile = async () => {
    const cleanFirst = editFirstName.trim();
    const cleanLast = editLastName.trim();
    const cleanUser = editUsername.trim();
    const cleanMail = editEmail.trim().toLowerCase();
    const cleanPass = newPassword.trim();
    const cleanConfirm = confirmPassword.trim();

    if (!cleanFirst) {
      Alert.alert('Zorunlu Alan', 'Lütfen isim alanını doldur.');
      return;
    }
    if (!cleanLast) {
      Alert.alert('Zorunlu Alan', 'Lütfen soyisim alanını doldur.');
      return;
    }
    if (!cleanUser) {
      Alert.alert('Zorunlu Alan', 'Lütfen kullanıcı adı alanını doldur.');
      return;
    }
    if (!cleanMail || !cleanMail.includes('@')) {
      Alert.alert('Zorunlu Alan', 'Lütfen geçerli bir e-posta (Gmail) adresi gir.');
      return;
    }
    if (cleanPass || cleanConfirm) {
      if (cleanPass.length < 6) {
        Alert.alert('Geçersiz Şifre', 'Yeni şifre en az 6 karakter olmalıdır.');
        return;
      }
      if (cleanPass !== cleanConfirm) {
        Alert.alert('Şifre Uyuşmuyor', 'Girdiğin yeni şifreler birbiriyle eşleşmiyor.');
        return;
      }
    }

    setIsSavingProfile(true);
    try {
      const token = await AsyncStorage.getItem('userToken');
      if (token) {
        const payload: Record<string, string> = {
          first_name: cleanFirst,
          last_name: cleanLast,
          username: cleanUser,
          email: cleanMail,
        };
        if (cleanPass) {
          payload.new_password = cleanPass;
        }

        const res = await fetch(`${API_URL}/api/me/`, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(payload),
        });
        const data = await res.json();
        if (!res.ok) {
          Alert.alert('Güncellenemedi', data.hata || 'Bilgiler kaydedilirken bir hata oluştu.');
          return;
        }
        setFirstName(data.first_name || cleanFirst);
        setLastName(data.last_name || cleanLast);
        setUsername(data.username || cleanUser);
        setEmail(data.email || cleanMail);
      } else {
        setFirstName(cleanFirst);
        setLastName(cleanLast);
        setUsername(cleanUser);
        setEmail(cleanMail);
      }

      await AsyncStorage.setItem('userFirstName', cleanFirst);
      await AsyncStorage.setItem('userLastName', cleanLast);
      await AsyncStorage.setItem('username', cleanUser);
      await AsyncStorage.setItem('userEmail', cleanMail);

      setShowEditModal(false);
      Alert.alert(
        'Kaydedildi',
        cleanPass
          ? 'Profil bilgilerin ve yeni şifren güncellendi.'
          : 'Profil bilgilerin başarıyla güncellendi.'
      );
    } catch {
      Alert.alert('Bağlantı Hatası', 'Sunucuya ulaşılamadı.');
    } finally {
      setIsSavingProfile(false);
    }
  };

  const handleSelectLevel = (lvl: string) => {
    if (lvl === level) return;

    Alert.alert(
      'Seviye Değişikliği',
      `İngilizce seviyeni ${lvl} olarak güncellemek istediğine emin misin? Analiz sonuçları bu seviyeye göre belirlenecek.`,
      [
        { text: 'İptal', style: 'cancel' },
        {
          text: 'Evet, Güncelle',
          onPress: async () => {
            setLevel(lvl);
            await AsyncStorage.setItem('userLevel', lvl);
            try {
              const token = await AsyncStorage.getItem('userToken');
              if (token) {
                await fetch(`${API_URL}/api/me/`, {
                  method: 'PATCH',
                  headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${token}`,
                  },
                  body: JSON.stringify({ current_level: lvl }),
                });
              }
            } catch {
              // Sessiz geç
            }
          },
        },
      ]
    );
  };

  const handleActivatePro = async () => {
    setIsPro(true);
    await AsyncStorage.setItem('isPro', 'true');
    setShowProModal(false);
    Alert.alert('Hoş Geldin!', 'Lexify Pro aboneliğin aktif edildi.');
  };

  const handleConfirmYoutubeConnected = async () => {
    setYtConnected(true);
    await AsyncStorage.setItem('ytPremiumConnected', 'true');
    setShowYoutubeModal(false);
    Alert.alert(
      'Bağlandı',
      'YouTube oturumun kaydedildi. Premium hesabın varsa videolar artık reklamsız oynatılacak.'
    );
  };

  const confirmLogout = () => {
    Alert.alert('Çıkış Yap', 'Hesabından çıkış yapmak istediğine emin misin?', [
      { text: 'İptal', style: 'cancel' },
      { text: 'Çıkış Yap', style: 'destructive', onPress: onLogout },
    ]);
  };

  const fullName = `${firstName} ${lastName}`.trim();
  const displayPrimaryName = fullName || username || 'Kullanıcı';
  const avatarInitial = displayPrimaryName.charAt(0).toUpperCase();

  const liveEditPreviewName =
    `${editFirstName} ${editLastName}`.trim() || editUsername.trim() || displayPrimaryName;
  const liveEditInitial = liveEditPreviewName.charAt(0).toUpperCase();

  return (
    <ImageBackground source={bgSource} style={styles.backgroundImage}>
      <LinearGradient
        colors={['rgba(26, 11, 46, 0.6)', 'rgba(26, 11, 46, 0.9)', 'rgba(26, 11, 46, 1)']}
        style={styles.overlay}
      >
        <SafeAreaView style={styles.container}>
          <View style={styles.header}>
            <Text style={styles.title}>Profil</Text>
          </View>

          <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
            {/* ÜST PROFİL KARTI — DOKUNUNCA HESAP & ŞİFRE DÜZENLEME EKRANINI AÇAR */}
            <TouchableOpacity activeOpacity={0.85} onPress={openProfileEditor}>
              <BlurView intensity={45} tint="dark" style={styles.profileCard}>
                <View style={styles.avatarCircle}>
                  <Text style={styles.avatarLetter}>{avatarInitial}</Text>
                  <View style={styles.avatarEditDot}>
                    <Ionicons name="pencil" size={11} color="#1E1B4B" />
                  </View>
                </View>

                <View style={styles.profileInfo}>
                  <View style={styles.nameRow}>
                    <Text style={styles.username} numberOfLines={1}>
                      {displayPrimaryName}
                    </Text>
                    <View style={[styles.planBadge, isPro && styles.planBadgePro]}>
                      <Text style={[styles.planBadgeText, isPro && styles.planBadgeTextPro]}>
                        {isPro ? 'PRO' : 'ÜCRETSİZ'}
                      </Text>
                    </View>
                  </View>
                  {username ? <Text style={styles.nicknameText}>@{username}</Text> : null}
                  <Text style={styles.emailText}>{email || 'E-posta eklenmedi'}</Text>
                </View>

                <Ionicons name="chevron-forward" size={20} color="#FEF08A" />
              </BlurView>
            </TouchableOpacity>

            {/* CANLI İSTATİSTİKLER */}
            <View style={styles.statsRow}>
              <BlurView intensity={35} tint="dark" style={styles.statBox}>
                <Ionicons name="book-outline" size={22} color="#FEF08A" />
                <Text style={styles.statValue}>{totalWords}</Text>
                <Text style={styles.statLabel}>Kayıtlı Kelime</Text>
              </BlurView>

              <BlurView intensity={35} tint="dark" style={styles.statBox}>
                <Ionicons name="checkmark-done-circle-outline" size={22} color="#86EFAC" />
                <Text style={styles.statValue}>{masteredWords}</Text>
                <Text style={styles.statLabel}>Öğrenilen</Text>
              </BlurView>

              <BlurView intensity={35} tint="dark" style={styles.statBox}>
                <Ionicons name="school-outline" size={22} color="#C4B5FD" />
                <Text style={styles.statValue}>{level}</Text>
                <Text style={styles.statLabel}>Seviye</Text>
              </BlurView>
            </View>

            {/* ABONELİK (LEXIFY PRO) KARTI */}
            <TouchableOpacity
              activeOpacity={0.88}
              onPress={() => !isPro && setShowProModal(true)}
            >
              <LinearGradient
                colors={
                  isPro
                    ? ['rgba(134, 239, 172, 0.22)', 'rgba(30, 15, 50, 0.6)']
                    : ['rgba(254, 240, 138, 0.25)', 'rgba(167, 139, 250, 0.18)']
                }
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={styles.proBanner}
              >
                <View style={styles.proIconWrap}>
                  <Ionicons
                    name={isPro ? 'shield-checkmark' : 'sparkles'}
                    size={24}
                    color="#FEF08A"
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.proTitle}>
                    {isPro ? 'Lexify Pro Aktif' : "Lexify Pro'ya Yükselt"}
                  </Text>
                  <Text style={styles.proSubtitle}>
                    {isPro
                      ? 'Sınırsız AI analiz ve Notion senkronizasyonu açık.'
                      : 'Sınırsız PDF/YouTube analizi, reklamsız kartlar ve özel raporlar.'}
                  </Text>
                </View>
                {!isPro && <Ionicons name="chevron-forward" size={20} color="#FEF08A" />}
              </LinearGradient>
            </TouchableOpacity>

            {/* SEVİYE GÜNCELLEME */}
            <BlurView intensity={35} tint="dark" style={styles.sectionCard}>
              <Text style={styles.sectionTitle}>İngilizce Seviyem</Text>
              <View style={styles.levelRow}>
                {LEVELS.map((lvl) => {
                  const active = level === lvl;
                  return (
                    <TouchableOpacity
                      key={lvl}
                      style={[styles.levelChip, active && styles.levelChipActive]}
                      onPress={() => handleSelectLevel(lvl)}
                      activeOpacity={0.8}
                    >
                      <Text style={[styles.levelChipText, active && styles.levelChipTextActive]}>
                        {lvl}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </BlurView>

            {/* HESAP AYARLARI */}
            <BlurView intensity={35} tint="dark" style={styles.sectionCard}>
              <Text style={styles.sectionTitle}>Hesap Ayarları</Text>

              {/* Ayrı Tam Sayfa Profil & Şifre Düzenleme Ekranını Açar */}
              <TouchableOpacity
                style={styles.menuRow}
                onPress={openProfileEditor}
                activeOpacity={0.75}
              >
                <View style={styles.menuLeft}>
                  <Ionicons name="person-circle-outline" size={20} color="#C4B5FD" />
                  <View>
                    <Text style={styles.menuText}>Profil Bilgilerini Düzenle</Text>
                    <Text style={styles.menuSubText}>Ad, soyad, kullanıcı adı, e-posta ve şifre</Text>
                  </View>
                </View>
                <Ionicons name="chevron-forward" size={18} color="#94A3B8" />
              </TouchableOpacity>

              <View style={styles.divider} />

              {/* YouTube Premium Hesap Bağlantısı */}
              <TouchableOpacity
                style={styles.menuRow}
                onPress={() => setShowYoutubeModal(true)}
                activeOpacity={0.75}
              >
                <View style={styles.menuLeft}>
                  <Ionicons name="logo-youtube" size={20} color="#F43F5E" />
                  <View>
                    <Text style={styles.menuText}>YouTube Hesabı (Premium)</Text>
                    <Text style={styles.menuSubText}>
                      Reklamsız video için tek seferlik giriş
                    </Text>
                  </View>
                </View>
                <View style={ytConnected ? styles.connectedPill : styles.connectActionPill}>
                  <Text style={ytConnected ? styles.connectedText : styles.connectActionText}>
                    {ytConnected ? 'Bağlı' : 'Bağla'}
                  </Text>
                </View>
              </TouchableOpacity>

              <View style={styles.divider} />

              {/* Notion Durumu */}
              <View style={styles.menuRow}>
                <View style={styles.menuLeft}>
                  <Ionicons name="sync-circle-outline" size={20} color="#86EFAC" />
                  <Text style={styles.menuText}>Notion Senkronizasyonu</Text>
                </View>
                <View style={styles.connectedPill}>
                  <Text style={styles.connectedText}>Bağlı</Text>
                </View>
              </View>
            </BlurView>

            {/* ÇIKIŞ YAP */}
            <TouchableOpacity
              style={styles.logoutButton}
              onPress={confirmLogout}
              activeOpacity={0.85}
            >
              <Ionicons name="log-out-outline" size={20} color="#FDA4AF" />
              <Text style={styles.logoutText}>Çıkış Yap</Text>
            </TouchableOpacity>
          </ScrollView>

          {/* TAM SAYFA PROFİL & ŞİFRE GÜNCELLEME EKRANI */}
          <Modal visible={showEditModal} animationType="slide">
            <ImageBackground source={bgSource} style={styles.backgroundImage}>
              <LinearGradient
                colors={['rgba(26, 11, 46, 0.75)', 'rgba(26, 11, 46, 0.96)', 'rgba(26, 11, 46, 1)']}
                style={styles.overlay}
              >
                <SafeAreaView style={styles.container}>
                  <View style={styles.editScreenHeader}>
                    <TouchableOpacity
                      onPress={() => setShowEditModal(false)}
                      style={styles.editBackBtn}
                      activeOpacity={0.75}
                    >
                      <Ionicons name="arrow-back" size={22} color="#C4B5FD" />
                    </TouchableOpacity>
                    <Text style={styles.editScreenTitle}>Hesap & Profil Düzenle</Text>
                    <TouchableOpacity
                      onPress={handleSaveProfile}
                      disabled={isSavingProfile}
                      style={styles.editTopSaveBtn}
                      activeOpacity={0.8}
                    >
                      {isSavingProfile ? (
                        <ActivityIndicator size="small" color="#1E1B4B" />
                      ) : (
                        <Text style={styles.editTopSaveText}>Kaydet</Text>
                      )}
                    </TouchableOpacity>
                  </View>

                  <KeyboardAvoidingView
                    behavior={Platform.OS === 'ios' ? 'padding' : undefined}
                    style={{ flex: 1 }}
                  >
                    <ScrollView
                      contentContainerStyle={styles.editScroll}
                      showsVerticalScrollIndicator={false}
                    >
                      {/* Büyük Sarı Avatar Önizleme */}
                      <View style={styles.editAvatarSection}>
                        <View style={styles.editLargeAvatar}>
                          <Text style={styles.editLargeAvatarText}>{liveEditInitial}</Text>
                        </View>
                        <Text style={styles.editPreviewName}>{liveEditPreviewName}</Text>
                        <Text style={styles.editRequiredHint}>
                          * ile işaretli alanlar zorunludur
                        </Text>
                      </View>

                      {/* ZORUNLU KİŞİSEL BİLGİLER KARTI */}
                      <BlurView intensity={40} tint="dark" style={styles.sectionCard}>
                        <Text style={styles.sectionTitle}>Kişisel Bilgiler</Text>

                        <View style={styles.editNameRow}>
                          <View style={{ flex: 1 }}>
                            <Text style={styles.fieldLabel}>
                              İsim <Text style={styles.requiredStar}>*</Text>
                            </Text>
                            <TextInput
                              style={styles.input}
                              value={editFirstName}
                              onChangeText={setEditFirstName}
                              placeholder="İsminiz"
                              placeholderTextColor="#94A3B8"
                            />
                          </View>

                          <View style={{ flex: 1 }}>
                            <Text style={styles.fieldLabel}>
                              Soyisim <Text style={styles.requiredStar}>*</Text>
                            </Text>
                            <TextInput
                              style={styles.input}
                              value={editLastName}
                              onChangeText={setEditLastName}
                              placeholder="Soyisminiz"
                              placeholderTextColor="#94A3B8"
                            />
                          </View>
                        </View>

                        <Text style={styles.fieldLabel}>
                          Kullanıcı Adı <Text style={styles.requiredStar}>*</Text>
                        </Text>
                        <TextInput
                          style={styles.input}
                          value={editUsername}
                          onChangeText={setEditUsername}
                          placeholder="Örn: ladypadme"
                          placeholderTextColor="#94A3B8"
                          autoCapitalize="none"
                        />

                        <Text style={styles.fieldLabel}>
                          Gmail / E-posta <Text style={styles.requiredStar}>*</Text>
                        </Text>
                        <TextInput
                          style={styles.input}
                          value={editEmail}
                          onChangeText={setEditEmail}
                          placeholder="ornek@gmail.com"
                          placeholderTextColor="#94A3B8"
                          keyboardType="email-address"
                          autoCapitalize="none"
                        />
                      </BlurView>

                      {/* GÜVENLİ ŞİFRE GÜNCELLEME KARTI */}
                      <BlurView intensity={40} tint="dark" style={styles.sectionCard}>
                        <View style={styles.passwordCardHeader}>
                          <Text style={[styles.sectionTitle, { marginBottom: 0 }]}>
                            Şifre Güncelleme
                          </Text>
                          <View style={styles.maskedPassPill}>
                            <Ionicons name="lock-closed" size={12} color="#FEF08A" />
                            <Text style={styles.maskedPassText}>••••••••</Text>
                          </View>
                        </View>

                        <Text style={styles.passwordHint}>
                          Mevcut şifren güvenlik nedeniyle gizlidir. Şifreni değiştirmek istemiyorsan aşağıdaki alanları boş bırak.
                        </Text>

                        <Text style={styles.fieldLabel}>Yeni Şifre</Text>
                        <View style={styles.passwordInputWrap}>
                          <TextInput
                            style={styles.passwordInput}
                            value={newPassword}
                            onChangeText={setNewPassword}
                            placeholder="En az 6 karakter"
                            placeholderTextColor="#94A3B8"
                            secureTextEntry={!showNewPassword}
                            autoCapitalize="none"
                          />
                          <TouchableOpacity
                            onPress={() => setShowNewPassword((prev) => !prev)}
                            style={styles.eyeButton}
                          >
                            <Ionicons
                              name={showNewPassword ? 'eye-off-outline' : 'eye-outline'}
                              size={19}
                              color="#C4B5FD"
                            />
                          </TouchableOpacity>
                        </View>

                        <Text style={styles.fieldLabel}>Yeni Şifre (Tekrar)</Text>
                        <TextInput
                          style={styles.input}
                          value={confirmPassword}
                          onChangeText={setConfirmPassword}
                          placeholder="Yeni şifreni tekrar gir"
                          placeholderTextColor="#94A3B8"
                          secureTextEntry={!showNewPassword}
                          autoCapitalize="none"
                        />
                      </BlurView>

                      <TouchableOpacity
                        style={[styles.saveFullBtn, isSavingProfile && { opacity: 0.7 }]}
                        onPress={handleSaveProfile}
                        disabled={isSavingProfile}
                        activeOpacity={0.85}
                      >
                        {isSavingProfile ? (
                          <ActivityIndicator size="small" color="#1E1B4B" />
                        ) : (
                          <Text style={styles.saveBtnText}>Değişiklikleri Kaydet</Text>
                        )}
                      </TouchableOpacity>
                    </ScrollView>
                  </KeyboardAvoidingView>
                </SafeAreaView>
              </LinearGradient>
            </ImageBackground>
          </Modal>

          {/* ABONELİK MODAL */}
          <Modal visible={showProModal} transparent animationType="slide">
            <View style={styles.modalBackdrop}>
              <BlurView intensity={60} tint="dark" style={styles.modalCard}>
                <View style={styles.modalHeader}>
                  <Text style={styles.modalTitle}>Lexify Pro</Text>
                  <TouchableOpacity onPress={() => setShowProModal(false)}>
                    <Ionicons name="close" size={24} color="#C4B5FD" />
                  </TouchableOpacity>
                </View>

                <Text style={styles.modalSubtitle}>
                  Yapay zeka destekli kelime öğrenimini sınırsız hale getir.
                </Text>

                <TouchableOpacity
                  style={[styles.planOption, selectedPlan === 'yearly' && styles.planOptionActive]}
                  onPress={() => setSelectedPlan('yearly')}
                >
                  <View>
                    <Text style={styles.planName}>Yıllık Plan</Text>
                    <Text style={styles.planDesc}>%40 İndirim • Aylık ₺59,90</Text>
                  </View>
                  <Text style={styles.planPrice}>₺719 / yıl</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.planOption, selectedPlan === 'monthly' && styles.planOptionActive]}
                  onPress={() => setSelectedPlan('monthly')}
                >
                  <View>
                    <Text style={styles.planName}>Aylık Plan</Text>
                    <Text style={styles.planDesc}>İstediğin zaman iptal et</Text>
                  </View>
                  <Text style={styles.planPrice}>₺99 / ay</Text>
                </TouchableOpacity>

                <TouchableOpacity style={styles.upgradeBtn} onPress={handleActivatePro}>
                  <Text style={styles.upgradeBtnText}>7 Gün Ücretsiz Dene</Text>
                </TouchableOpacity>
              </BlurView>
            </View>
          </Modal>

          {/* YOUTUBE PREMIUM GİRİŞ MODALI */}
          <Modal visible={showYoutubeModal} animationType="slide">
            <SafeAreaView style={styles.ytModalContainer}>
              <View style={styles.ytModalHeader}>
                <TouchableOpacity
                  onPress={() => setShowYoutubeModal(false)}
                  style={styles.ytCloseBtn}
                >
                  <Ionicons name="close" size={22} color="#FDF4FF" />
                </TouchableOpacity>
                <Text style={styles.ytModalTitle}>YouTube Hesabına Giriş</Text>
                <TouchableOpacity
                  onPress={handleConfirmYoutubeConnected}
                  style={styles.ytDoneBtn}
                >
                  <Text style={styles.ytDoneText}>Tamam</Text>
                </TouchableOpacity>
              </View>

              <WebView
                source={{ uri: YOUTUBE_LOGIN_URL }}
                sharedCookiesEnabled
                thirdPartyCookiesEnabled
                javaScriptEnabled
                domStorageEnabled
                userAgent="Mozilla/5.0 (Linux; Android 13; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36"
                style={{ flex: 1 }}
              />
            </SafeAreaView>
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
  header: { alignItems: 'center', paddingVertical: 14 },
  title: { fontSize: 20, fontWeight: 'bold', color: '#FDF4FF', letterSpacing: 0.3 },
  scroll: { paddingHorizontal: 20, paddingBottom: 32 },

  profileCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(30, 15, 50, 0.5)',
    padding: 18,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: 'rgba(254, 240, 138, 0.25)',
    overflow: 'hidden',
    marginBottom: 16,
  },
  avatarCircle: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: 'rgba(254, 240, 138, 0.2)',
    borderWidth: 1.5,
    borderColor: '#FEF08A',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 14,
  },
  avatarLetter: { color: '#FEF08A', fontSize: 26, fontWeight: 'bold' },
  avatarEditDot: {
    position: 'absolute',
    bottom: -2,
    right: -2,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: '#FEF08A',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: '#1E1B4B',
  },
  profileInfo: { flex: 1, paddingRight: 8 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  username: { color: '#FDF4FF', fontSize: 20, fontWeight: 'bold', flexShrink: 1 },
  nicknameText: { color: '#C4B5FD', fontSize: 13, fontWeight: '600', marginTop: 2 },
  planBadge: {
    backgroundColor: 'rgba(196, 181, 253, 0.18)',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
  },
  planBadgePro: { backgroundColor: '#FEF08A' },
  planBadgeText: { color: '#C4B5FD', fontSize: 10, fontWeight: 'bold' },
  planBadgeTextPro: { color: '#1E1B4B' },
  emailText: { color: '#94A3B8', fontSize: 12, marginTop: 3 },

  statsRow: { flexDirection: 'row', gap: 10, marginBottom: 16 },
  statBox: {
    flex: 1,
    alignItems: 'center',
    backgroundColor: 'rgba(30, 15, 50, 0.45)',
    paddingVertical: 14,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: 'rgba(254, 240, 138, 0.15)',
    overflow: 'hidden',
  },
  statValue: { color: '#FDF4FF', fontSize: 18, fontWeight: 'bold', marginTop: 6 },
  statLabel: { color: '#94A3B8', fontSize: 11, marginTop: 2 },

  proBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(254, 240, 138, 0.4)',
    marginBottom: 16,
    gap: 12,
  },
  proIconWrap: {
    backgroundColor: 'rgba(254, 240, 138, 0.15)',
    padding: 10,
    borderRadius: 14,
  },
  proTitle: { color: '#FEF08A', fontSize: 16, fontWeight: 'bold' },
  proSubtitle: { color: '#E2E8F0', fontSize: 12, marginTop: 3, lineHeight: 17 },

  sectionCard: {
    backgroundColor: 'rgba(30, 15, 50, 0.45)',
    padding: 18,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: 'rgba(196, 181, 253, 0.2)',
    overflow: 'hidden',
    marginBottom: 16,
  },
  sectionTitle: {
    color: '#C4B5FD',
    fontSize: 13,
    fontWeight: '700',
    marginBottom: 14,
    letterSpacing: 0.4,
  },
  levelRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 6 },
  levelChip: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    borderWidth: 1,
    borderColor: 'rgba(196, 181, 253, 0.2)',
  },
  levelChipActive: { backgroundColor: '#FEF08A', borderColor: '#FEF08A' },
  levelChipText: { color: '#C4B5FD', fontSize: 13, fontWeight: '600' },
  levelChipTextActive: { color: '#1E1B4B', fontWeight: 'bold' },

  menuRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 6,
  },
  menuLeft: { flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1, paddingRight: 10 },
  menuText: { color: '#FDF4FF', fontSize: 15, fontWeight: '500' },
  menuSubText: { color: '#94A3B8', fontSize: 11, marginTop: 2 },
  divider: { height: 1, backgroundColor: 'rgba(255, 255, 255, 0.08)', marginVertical: 14 },
  connectedPill: {
    backgroundColor: 'rgba(134, 239, 172, 0.16)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 10,
  },
  connectedText: { color: '#86EFAC', fontSize: 12, fontWeight: 'bold' },
  connectActionPill: {
    backgroundColor: 'rgba(254, 240, 138, 0.18)',
    borderWidth: 1,
    borderColor: 'rgba(254, 240, 138, 0.4)',
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 10,
  },
  connectActionText: { color: '#FEF08A', fontSize: 12, fontWeight: 'bold' },

  logoutButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: 'rgba(244, 63, 94, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(244, 63, 94, 0.4)',
    paddingVertical: 15,
    borderRadius: 16,
  },
  logoutText: { color: '#FDA4AF', fontSize: 16, fontWeight: 'bold' },

  // TAM SAYFA PROFİL & ŞİFRE DÜZENLEME EKRANI STİLLERİ
  editScreenHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 12,
  },
  editBackBtn: {
    padding: 8,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(196, 181, 253, 0.2)',
  },
  editScreenTitle: { fontSize: 18, fontWeight: 'bold', color: '#FDF4FF' },
  editTopSaveBtn: {
    backgroundColor: '#FEF08A',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 12,
  },
  editTopSaveText: { color: '#1E1B4B', fontSize: 13, fontWeight: 'bold' },
  editScroll: { paddingHorizontal: 20, paddingBottom: 36 },
  editAvatarSection: {
    alignItems: 'center',
    marginTop: 6,
    marginBottom: 20,
  },
  editLargeAvatar: {
    width: 82,
    height: 82,
    borderRadius: 41,
    backgroundColor: 'rgba(254, 240, 138, 0.22)',
    borderWidth: 2,
    borderColor: '#FEF08A',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  editLargeAvatarText: { color: '#FEF08A', fontSize: 36, fontWeight: 'bold' },
  editPreviewName: { color: '#FDF4FF', fontSize: 19, fontWeight: 'bold' },
  editRequiredHint: { color: '#94A3B8', fontSize: 12, marginTop: 4 },
  editNameRow: { flexDirection: 'row', gap: 10 },
  fieldLabel: { color: '#C4B5FD', fontSize: 12, fontWeight: '600', marginBottom: 5, marginTop: 10 },
  requiredStar: { color: '#FEF08A', fontWeight: 'bold' },
  input: {
    backgroundColor: 'rgba(0, 0, 0, 0.35)',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 11,
    color: '#FDF4FF',
    borderWidth: 1,
    borderColor: 'rgba(167, 139, 250, 0.35)',
  },
  passwordCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  maskedPassPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(254, 240, 138, 0.14)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 10,
  },
  maskedPassText: { color: '#FEF08A', fontSize: 12, fontWeight: 'bold', letterSpacing: 1 },
  passwordHint: { color: '#94A3B8', fontSize: 12, lineHeight: 17, marginBottom: 4 },
  passwordInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.35)',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(167, 139, 250, 0.35)',
  },
  passwordInput: {
    flex: 1,
    paddingHorizontal: 14,
    paddingVertical: 11,
    color: '#FDF4FF',
  },
  eyeButton: { paddingHorizontal: 12, paddingVertical: 10 },
  saveFullBtn: {
    backgroundColor: '#FEF08A',
    paddingVertical: 15,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  saveBtnText: { color: '#1E1B4B', fontWeight: 'bold', fontSize: 15 },

  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.7)',
    justifyContent: 'flex-end',
    padding: 16,
  },
  modalCard: {
    backgroundColor: 'rgba(26, 11, 46, 0.95)',
    borderRadius: 28,
    padding: 22,
    borderWidth: 1.5,
    borderColor: 'rgba(254, 240, 138, 0.35)',
    overflow: 'hidden',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  modalTitle: { color: '#FEF08A', fontSize: 22, fontWeight: 'bold' },
  modalSubtitle: { color: '#C4B5FD', fontSize: 14, marginBottom: 18, lineHeight: 20 },
  planOption: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
    borderRadius: 16,
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    borderWidth: 1.5,
    borderColor: 'rgba(196, 181, 253, 0.2)',
    marginBottom: 12,
  },
  planOptionActive: {
    borderColor: '#FEF08A',
    backgroundColor: 'rgba(254, 240, 138, 0.12)',
  },
  planName: { color: '#FDF4FF', fontSize: 16, fontWeight: 'bold' },
  planDesc: { color: '#94A3B8', fontSize: 12, marginTop: 3 },
  planPrice: { color: '#FEF08A', fontSize: 16, fontWeight: 'bold' },
  upgradeBtn: {
    backgroundColor: '#FEF08A',
    paddingVertical: 16,
    borderRadius: 16,
    alignItems: 'center',
    marginTop: 6,
  },
  upgradeBtnText: { color: '#1E1B4B', fontSize: 16, fontWeight: 'bold' },

  // YOUTUBE LOGIN MODAL
  ytModalContainer: {
    flex: 1,
    backgroundColor: '#130B29',
    paddingTop: Platform.OS === 'android' ? 30 : 0,
  },
  ytModalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(196, 181, 253, 0.2)',
  },
  ytCloseBtn: { padding: 6 },
  ytModalTitle: { color: '#FDF4FF', fontSize: 16, fontWeight: 'bold' },
  ytDoneBtn: {
    backgroundColor: '#FEF08A',
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 10,
  },
  ytDoneText: { color: '#1E1B4B', fontSize: 13, fontWeight: 'bold' },
});