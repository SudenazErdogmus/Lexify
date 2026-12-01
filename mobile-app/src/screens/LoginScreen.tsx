import React, { useState } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TextInput,
  TouchableOpacity,
  SafeAreaView,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Image,
  Dimensions,
  ImageBackground,
} from 'react-native';

import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons, AntDesign } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import { useVideoPlayer, VideoView } from 'expo-video';
import AsyncStorage from '@react-native-async-storage/async-storage';

import LexifyAlertModal, {
  LexifyAlertVariant,
} from '../components/LexifyAlertModal';

const { width } = Dimensions.get('window');
const API_URL = 'http://192.168.1.107:8000';

const logoSource = require('../../assets/lexify-logo.png');
const bgSource = require('../../assets/login-bg.jpeg');
const rabbitVideo = require('../../assets/welcome-bg.mp4');

type AlertData = {
  title: string;
  message: string;
  variant: LexifyAlertVariant;
  confirmText?: string;
};

export default function LoginScreen({ navigation }: any) {

  const [isLogin, setIsLogin] = useState(true);
  const [identifier, setIdentifier] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [registerEmail, setRegisterEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [alert, setAlert] = useState<AlertData | null>(null);

  const player = useVideoPlayer(rabbitVideo, (p) => {
    p.loop = true;
    p.muted = true;
    p.play();
  });

  const showAlert = (
    title: string,
    message: string,
    variant: LexifyAlertVariant = 'warning',
    confirmText = 'Tamam'
  ) => {
    setAlert({ title, message, variant, confirmText });
  };

  const completeLoginSession = async (
    loginIdentifier: string,
    loginPassword: string
  ) => {

    const response = await fetch(`${API_URL}/api/token/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: loginIdentifier.trim(),
        password: loginPassword,
      }),
    });

    const data = await response.json();

    if (!response.ok) {
      showAlert(
        'Giriş Başarısız',
        response.status === 400 || response.status === 401
          ? 'Kullanıcı adı, e-posta veya şifre hatalı. Lütfen tekrar dene.'
          : 'Giriş işlemi tamamlanamadı. Lütfen tekrar dene.',
        'danger',
        'Tekrar Dene'
      );
      return;
    }

    if (!data.access) {
      showAlert(
        'Oturum Hatası',
        'Sunucudan geçerli oturum bilgisi alınamadı.',
        'danger'
      );
      return;
    }

    const user = data.user || {};
    const savedUsername = user.username || loginIdentifier.trim();
    const savedEmail = user.email || '';
    const savedFirstName = user.first_name || '';
    const savedLastName = user.last_name || '';
    const savedLevel = (user.current_level || '').trim();

    await AsyncStorage.multiSet([
      ['userToken', data.access],
      ['username', savedUsername],
      ['userEmail', savedEmail],
      ['userFirstName', savedFirstName],
      ['userLastName', savedLastName],
    ]);

    if (data.refresh) {
      await AsyncStorage.setItem('refreshToken', data.refresh);
    } else {
      await AsyncStorage.removeItem('refreshToken');
    }

    if (savedLevel) {
      await AsyncStorage.setItem('userLevel', savedLevel);
      navigation.replace('MainApp');
      return;
    }

    await AsyncStorage.removeItem('userLevel');

    let isAdmin = false;

    try {
      const adminResponse = await fetch(
        `${API_URL}/api/admin-panel/access/`,
        {
          headers: {
            Authorization: `Bearer ${data.access}`,
          },
        }
      );

      if (adminResponse.ok) {
        const access = await adminResponse.json();
        isAdmin = access.is_admin === true;
      }

    } catch {
      // Yonetici yetkisi dogrulanamazsa normal giris akisi.
    }

    navigation.replace(
      isAdmin ? 'MainApp' : 'LevelSelection'
    );
  };

  const handleAuth = async () => {

    if (isLoading) return;

    if (isLogin) {

      if (!identifier.trim() || !password.trim()) {
        showAlert(
          'Eksik Bilgi',
          'Lütfen kullanıcı adını veya e-posta adresini ve şifreni gir.'
        );
        return;
      }

      setIsLoading(true);

      try {
        await completeLoginSession(identifier, password);
      } catch {
        showAlert(
          'Bağlantı Hatası',
          'Sunucuya ulaşılamadı. Bağlantını kontrol edip tekrar dene.',
          'danger',
          'Tekrar Dene'
        );
      } finally {
        setIsLoading(false);
      }

      return;
    }

    const cleanUsername = identifier.trim();
    const cleanEmail = registerEmail.trim().toLowerCase();
    const cleanFirst = firstName.trim();
    const cleanLast = lastName.trim();

    if (
      !cleanFirst ||
      !cleanLast ||
      !cleanUsername ||
      !cleanEmail ||
      !password.trim()
    ) {
      showAlert(
        'Eksik Bilgi',
        'Lütfen tüm alanları doldur.'
      );
      return;
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      showAlert(
        'Geçersiz E-posta',
        'Lütfen geçerli bir e-posta adresi gir.'
      );
      return;
    }

    if (password.length < 6) {
      showAlert(
        'Zayıf Şifre',
        'Şifren en az 6 karakter olmalıdır.'
      );
      return;
    }

    setIsLoading(true);

    try {

      const regRes = await fetch(`${API_URL}/api/register/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: cleanUsername,
          email: cleanEmail,
          first_name: cleanFirst,
          last_name: cleanLast,
          password,
        }),
      });

      const regData = await regRes.json();

      if (!regRes.ok) {
        const firstErr =
          regData.username?.[0] ||
          regData.email?.[0] ||
          regData.password?.[0] ||
          regData.detail ||
          'Kayıt sırasında bir hata oluştu.';

        showAlert(
          'Kayıt Başarısız',
          String(firstErr),
          'danger'
        );
        return;
      }

      await completeLoginSession(cleanUsername, password);

    } catch {
      showAlert(
        'Bağlantı Hatası',
        'Sunucuya ulaşılamadı.',
        'danger'
      );
    } finally {
      setIsLoading(false);
    }
  };

  const handleGoogleLogin = () => {
    showAlert(
      'Çok Yakında!',
      'Google ile tek tıkla giriş yakında aktif olacak. Şimdilik kullanıcı adın veya e-posta adresinle giriş yapabilirsin.',
      'info',
      'Anladım'
    );
  };

  return (
    <ImageBackground source={bgSource} style={styles.backgroundImage}>
      <LinearGradient
        colors={[
          'rgba(26, 11, 46, 0.4)',
          'rgba(26, 11, 46, 0.85)',
          'rgba(26, 11, 46, 0.95)',
        ]}
        style={styles.overlay}
      >
        <SafeAreaView style={styles.container}>

          <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
            style={{ flex: 1 }}
          >
            <ScrollView
              contentContainerStyle={styles.scrollContent}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
            >

              <View style={styles.headerContainer}>
                <View style={styles.videoCircle}>
                  <VideoView
                    style={styles.video}
                    player={player}
                    nativeControls={false}
                    contentFit="cover"
                  />
                </View>

                <Image
                  source={logoSource}
                  style={styles.logo}
                  resizeMode="contain"
                />
              </View>

              <BlurView intensity={40} tint="dark" style={styles.glassCard}>

                <Text style={styles.formTitle}>
                  {isLogin ? 'Tekrar Hoş Geldiniz' : 'Hesap Oluştur'}
                </Text>

                {!isLogin && (
                  <View style={styles.nameRow}>

                    <View style={[styles.inputContainer, { flex: 1 }]}>
                      <TextInput
                        style={styles.input}
                        placeholder="Adınız"
                        placeholderTextColor="#C4B5FD"
                        value={firstName}
                        onChangeText={setFirstName}
                      />
                    </View>

                    <View style={[styles.inputContainer, { flex: 1 }]}>
                      <TextInput
                        style={styles.input}
                        placeholder="Soyadınız"
                        placeholderTextColor="#C4B5FD"
                        value={lastName}
                        onChangeText={setLastName}
                      />
                    </View>

                  </View>
                )}

                <View style={styles.inputContainer}>
                  <Ionicons
                    name="person-outline"
                    size={20}
                    color="#FEF08A"
                    style={styles.inputIcon}
                  />

                  <TextInput
                    style={styles.input}
                    placeholder={
                      isLogin
                        ? 'Kullanıcı adı veya e-posta'
                        : 'Kullanıcı adı (herkese açık)'
                    }
                    placeholderTextColor="#C4B5FD"
                    value={identifier}
                    onChangeText={setIdentifier}
                    autoCapitalize="none"
                    autoCorrect={false}
                    keyboardType={isLogin ? 'email-address' : 'default'}
                  />
                </View>

                {!isLogin && (
                  <View style={styles.inputContainer}>
                    <Ionicons
                      name="mail-outline"
                      size={20}
                      color="#FEF08A"
                      style={styles.inputIcon}
                    />

                    <TextInput
                      style={styles.input}
                      placeholder="E-posta adresiniz"
                      placeholderTextColor="#C4B5FD"
                      value={registerEmail}
                      onChangeText={setRegisterEmail}
                      autoCapitalize="none"
                      autoCorrect={false}
                      keyboardType="email-address"
                    />
                  </View>
                )}

                <View style={styles.inputContainer}>

                  <Ionicons
                    name="lock-closed-outline"
                    size={20}
                    color="#FEF08A"
                    style={styles.inputIcon}
                  />

                  <TextInput
                    style={styles.input}
                    placeholder="Şifreniz"
                    placeholderTextColor="#C4B5FD"
                    value={password}
                    onChangeText={setPassword}
                    secureTextEntry={!showPassword}
                    autoCapitalize="none"
                    autoCorrect={false}
                  />

                  <TouchableOpacity
                    style={styles.eyeButton}
                    onPress={() => setShowPassword(prev => !prev)}
                  >
                    <Ionicons
                      name={showPassword ? 'eye-off-outline' : 'eye-outline'}
                      size={20}
                      color="#C4B5FD"
                    />
                  </TouchableOpacity>

                </View>

                <TouchableOpacity
                  style={[
                    styles.primaryButton,
                    isLoading && { opacity: 0.7 },
                  ]}
                  onPress={handleAuth}
                  disabled={isLoading}
                >
                  <Text style={styles.primaryButtonText}>
                    {isLoading
                      ? isLogin
                        ? 'Giriş Yapılıyor...'
                        : 'Kayıt Oluşturuluyor...'
                      : isLogin
                        ? 'Giriş Yap'
                        : 'Kayıt Ol'}
                  </Text>
                </TouchableOpacity>

                <View style={styles.dividerContainer}>
                  <View style={styles.dividerLine} />
                  <Text style={styles.dividerText}>veya</Text>
                  <View style={styles.dividerLine} />
                </View>

                <TouchableOpacity
                  style={styles.googleButton}
                  onPress={handleGoogleLogin}
                  disabled={isLoading}
                >
                  <AntDesign name="google" size={22} color="#DB4437" />
                  <Text style={styles.googleButtonText}>
                    Google ile Devam Et
                  </Text>
                </TouchableOpacity>

              </BlurView>

              <TouchableOpacity
                onPress={() => {
                  setIsLogin(!isLogin);
                  setShowPassword(false);
                }}
                disabled={isLoading}
                style={styles.switchTextContainer}
              >
                <Text style={styles.switchText}>
                  {isLogin
                    ? 'Hesabınız yok mu? '
                    : 'Zaten hesabınız var mı? '}
                  <Text style={styles.switchTextHighlight}>
                    {isLogin ? 'Kayıt Olun' : 'Giriş Yapın'}
                  </Text>
                </Text>
              </TouchableOpacity>

            </ScrollView>
          </KeyboardAvoidingView>

          <LexifyAlertModal
            visible={!!alert}
            title={alert?.title || ''}
            message={alert?.message || ''}
            variant={alert?.variant || 'info'}
            confirmText={alert?.confirmText || 'Tamam'}
            onConfirm={() => setAlert(null)}
            onCancel={() => setAlert(null)}
          />

        </SafeAreaView>
      </LinearGradient>
    </ImageBackground>
  );
}

const styles = StyleSheet.create({

  backgroundImage: {
    flex: 1,
    width: '100%',
    height: '100%',
  },

  overlay: { flex: 1 },
  container: { flex: 1 },

  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: 24,
    paddingTop: 40,
    paddingBottom: 20,
  },

  headerContainer: {
    alignItems: 'center',
    marginBottom: 20,
  },

  videoCircle: {
    width: 140,
    height: 140,
    borderRadius: 70,
    overflow: 'hidden',
    borderWidth: 2,
    borderColor: 'rgba(254, 240, 138, 0.4)',
    marginBottom: 10,
  },

  video: {
    width: '100%',
    height: '100%',
  },

  logo: {
    width: width * 0.9,
    height: undefined,
    aspectRatio: 2.5,
    marginTop: 5,
    marginBottom: 10,
    shadowColor: '#FFFFFF',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.9,
    shadowRadius: 20,
    transform: [{ scale: 1.4 }],
  },

  glassCard: {
    backgroundColor: 'rgba(30, 15, 50, 0.4)',
    padding: 24,
    borderRadius: 30,
    borderWidth: 1,
    borderColor: 'rgba(254, 240, 138, 0.3)',
    overflow: 'hidden',
  },

  formTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#FDF4FF',
    marginBottom: 20,
    textAlign: 'center',
    letterSpacing: 1,
  },

  nameRow: {
    flexDirection: 'row',
    gap: 10,
  },

  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.3)',
    borderRadius: 16,
    marginBottom: 16,
    paddingHorizontal: 16,
    borderWidth: 1,
    borderColor: 'rgba(167, 139, 250, 0.3)',
  },

  inputIcon: {
    marginRight: 12,
  },

  input: {
    flex: 1,
    color: '#FFF',
    paddingVertical: 16,
    fontSize: 16,
  },

  eyeButton: {
    paddingLeft: 10,
    paddingVertical: 10,
  },

  primaryButton: {
    backgroundColor: '#FEF08A',
    padding: 16,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 10,
  },

  primaryButtonText: {
    color: '#1E1B4B',
    fontSize: 18,
    fontWeight: 'bold',
  },

  dividerContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: 20,
  },

  dividerLine: {
    flex: 1,
    height: 1,
    backgroundColor: 'rgba(255,255,255,0.1)',
  },

  dividerText: {
    color: '#A78BFA',
    paddingHorizontal: 10,
    fontSize: 14,
  },

  googleButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFF',
    padding: 16,
    borderRadius: 16,
    gap: 10,
  },

  googleButtonText: {
    color: '#333',
    fontSize: 16,
    fontWeight: '600',
  },

  switchTextContainer: {
    marginTop: 20,
    alignItems: 'center',
  },

  switchText: {
    color: '#C4B5FD',
    fontSize: 14,
  },

  switchTextHighlight: {
    color: '#FEF08A',
    fontWeight: 'bold',
  },
});