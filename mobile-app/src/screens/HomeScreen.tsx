import React, {
  useState,
  useRef,
  useCallback,
} from 'react';

import {
  StyleSheet,
  Text,
  View,
  TextInput,
  TouchableOpacity,
  SafeAreaView,
  ScrollView,
  Image,
  Dimensions,
  ImageBackground,
  Platform,
  ActivityIndicator,
} from 'react-native';

import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';

import * as ImagePicker from 'expo-image-picker';
import AsyncStorage from '@react-native-async-storage/async-storage';

import LexifyAlertModal, {
  LexifyAlertVariant,
} from '../components/LexifyAlertModal';

import {
  classifyLexifyLink,
  resolveLexifyLink,
  probeUniversalVideo,
  analyzeUniversalVideo,
  getUniversalVideoTitle,
} from '../utils/universalVideoApi';

const { width } = Dimensions.get('window');

const API_URL = 'http://192.168.1.107:8000';

const bgSource = require('../../assets/login-bg.jpeg');

const MAX_PHOTOS = 10;

const MAX_IMAGE_SIZE = 15 * 1024 * 1024;

const MAX_BASE64_SIZE =
  Math.ceil(MAX_IMAGE_SIZE / 3) * 4;

type ContentType = 'link' | 'text' | 'image';

interface BookPhoto {
  id: string;
  asset: ImagePicker.ImagePickerAsset;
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

export default function HomeScreen({
  route,
  navigation,
  onLogout,
}: any) {

  const [activeTab, setActiveTab] =
    useState<ContentType>('link');

  const [inputValue, setInputValue] =
    useState('');

  const [photos, setPhotos] =
    useState<BookPhoto[]>([]);

  const [isReadingPhoto, setIsReadingPhoto] =
    useState(false);

  const [isAnalyzingVideo, setIsAnalyzingVideo] =
    useState(false);

  const [videoLoadingMessage, setVideoLoadingMessage] =
    useState('Video kontrol ediliyor...');

  const [processingPage, setProcessingPage] =
    useState(0);

  const [processingTotal, setProcessingTotal] =
    useState(0);

  const uploadLockRef = useRef(false);
  const pickerLockRef = useRef(false);
  const photoSequenceRef = useRef(0);

  const ocrCacheRef = useRef(
    new Map<string, string>()
  );

  const isBusy =
    isReadingPhoto || isAnalyzingVideo;

  const username =
    route?.params?.username || 'ladypadme';


  // ====================================================
  // LEXIFY ÖZEL UYARI PANELİ
  // ====================================================

  const [alertState, setAlertState] =
    useState<CustomAlertState>({
      visible: false,
      title: '',
      message: '',
      onConfirm: () => {},
    });

  const closeAlert = useCallback(() => {
    setAlertState(prev => ({
      ...prev,
      visible: false,
    }));
  }, []);

  const showAlert = useCallback(
    (
      config: Omit<
        CustomAlertState,
        'visible'
      >
    ) => {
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


  // ====================================================
  // SEKME DEĞİŞTİRME
  // ====================================================

  const selectTab = (tab: ContentType) => {
    if (
      uploadLockRef.current ||
      pickerLockRef.current
    ) {
      return;
    }

    setActiveTab(tab);
  };


  // ====================================================
  // FOTOĞRAFLARI DOĞRULA VE EKLE
  // ====================================================

  const addPhotos = (
    assets: ImagePicker.ImagePickerAsset[]
  ) => {
    const validAssets = assets.filter(
      asset =>
        !!asset.base64 &&
        asset.base64.length <= MAX_BASE64_SIZE
    );

    const remaining = Math.max(
      0,
      MAX_PHOTOS - photos.length
    );

    const accepted = validAssets.slice(
      0,
      remaining
    );

    const newPhotos = accepted.map(
      (asset): BookPhoto => {
        photoSequenceRef.current += 1;

        return {
          id: `photo-${Date.now()}-${photoSequenceRef.current}`,
          asset,
        };
      }
    );

    if (newPhotos.length > 0) {
      setPhotos(prev =>
        [...prev, ...newPhotos].slice(
          0,
          MAX_PHOTOS
        )
      );
    }

    if (validAssets.length !== assets.length) {
      showAlert({
        title: 'Bazı Fotoğraflar Eklenemedi',
        message:
          'Bazı fotoğraflar okunamadı veya boyut sınırını aştı. Uygun fotoğraflar listeye eklendi.',
        variant: 'warning',
        icon: 'images-outline',
        confirmText: 'Tamam',
        onConfirm: () => {},
      });

    } else if (validAssets.length > remaining) {

      showAlert({
        title: 'Sayfa Sınırı',
        message:
          `Tek analizde en fazla ${MAX_PHOTOS} sayfa kullanabilirsin.`,
        variant: 'info',
        icon: 'document-text-outline',
        confirmText: 'Tamam',
        onConfirm: () => {},
      });
    }
  };

  const showPhotoLimitAlert = () => {
    showAlert({
      title: 'Sayfa Sınırına Ulaştın',
      message:
        `Tek seferde en fazla ${MAX_PHOTOS} sayfa analiz edebilirsin. Yeni sayfa eklemek için mevcut sayfalardan birini kaldır.`,
      variant: 'info',
      icon: 'images-outline',
      confirmText: 'Tamam',
      onConfirm: () => {},
    });
  };


  // ====================================================
  // GALERİDEN ÇOKLU FOTOĞRAF SEÇ
  // ====================================================

  const pickImages = async () => {
    if (
      uploadLockRef.current ||
      pickerLockRef.current
    ) {
      return;
    }

    const remaining =
      MAX_PHOTOS - photos.length;

    if (remaining <= 0) {
      showPhotoLimitAlert();
      return;
    }

    pickerLockRef.current = true;

    try {
      const result =
        await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ['images'],
          allowsEditing: false,
          quality: 0.85,
          base64: true,
          allowsMultipleSelection: true,
          selectionLimit: remaining,
        });

      if (
        !result.canceled &&
        result.assets.length > 0
      ) {
        addPhotos(result.assets);
      }

    } catch (error) {

      console.log(
        '[Lexify] Galeri hatası:',
        error
      );

      showAlert({
        title: 'Fotoğraflar Seçilemedi',
        message:
          'Galeriden fotoğraf seçilirken bir hata oluştu. Lütfen tekrar dene.',
        variant: 'danger',
        icon: 'images-outline',
        confirmText: 'Tamam',
        onConfirm: () => {},
      });

    } finally {
      pickerLockRef.current = false;
    }
  };


  // ====================================================
  // KAMERADAN YENİ SAYFA EKLE
  // ====================================================

  const takePhoto = async () => {
    if (
      uploadLockRef.current ||
      pickerLockRef.current
    ) {
      return;
    }

    if (photos.length >= MAX_PHOTOS) {
      showPhotoLimitAlert();
      return;
    }

    pickerLockRef.current = true;

    try {
      const permission =
        await ImagePicker.requestCameraPermissionsAsync();

      if (!permission.granted) {
        showAlert({
          title: 'Kamera İzni Gerekli',
          message:
            'Kitap sayfasının fotoğrafını çekebilmek için telefonunun ayarlarından Lexify uygulamasına kamera izni vermelisin.',
          variant: 'warning',
          icon: 'camera-outline',
          confirmText: 'Tamam',
          onConfirm: () => {},
        });

        return;
      }

      const result =
        await ImagePicker.launchCameraAsync({
          mediaTypes: ['images'],
          allowsEditing: false,
          quality: 0.85,
          base64: true,
        });

      if (
        !result.canceled &&
        result.assets.length > 0
      ) {
        addPhotos(result.assets);
      }

    } catch (error) {

      console.log(
        '[Lexify] Kamera hatası:',
        error
      );

      showAlert({
        title: 'Kamera Açılamadı',
        message:
          'Fotoğraf çekilirken bir hata oluştu. Lütfen tekrar dene.',
        variant: 'danger',
        icon: 'camera-outline',
        confirmText: 'Tamam',
        onConfirm: () => {},
      });

    } finally {
      pickerLockRef.current = false;
    }
  };


  // ====================================================
  // TEK FOTOĞRAF SİL
  // ====================================================

  const removePhoto = (photoId: string) => {
    if (
      uploadLockRef.current ||
      pickerLockRef.current
    ) {
      return;
    }

    ocrCacheRef.current.delete(photoId);

    setPhotos(prev =>
      prev.filter(
        photo => photo.id !== photoId
      )
    );
  };


  // ====================================================
  // TÜM FOTOĞRAFLARI TEMİZLE
  // ====================================================

  const clearPhotos = () => {
    if (
      uploadLockRef.current ||
      pickerLockRef.current
    ) {
      return;
    }

    showAlert({
      title: 'Fotoğrafları Temizle',
      message:
        'Seçtiğin bütün kitap sayfalarını kaldırmak istediğine emin misin?',
      variant: 'warning',
      icon: 'trash-outline',

      cancelText: 'Vazgeç',
      confirmText: 'Temizle',
      confirmDestructive: true,

      onConfirm: () => {
        setPhotos([]);
        ocrCacheRef.current.clear();
        setProcessingPage(0);
        setProcessingTotal(0);
      },
    });
  };


  // ====================================================
  // SAYFA SIRASINI DEĞİŞTİR
  // ====================================================

  const movePhoto = (
    index: number,
    direction: -1 | 1
  ) => {
    if (
      uploadLockRef.current ||
      pickerLockRef.current
    ) {
      return;
    }

    setPhotos(prev => {
      const targetIndex = index + direction;

      if (
        targetIndex < 0 ||
        targetIndex >= prev.length
      ) {
        return prev;
      }

      const updated = [...prev];

      const currentPhoto = updated[index];

      updated[index] = updated[targetIndex];

      updated[targetIndex] = currentPhoto;

      return updated;
    });
  };


  // ====================================================
  // BASE64 JSON İLE OCR İSTEĞİ
  // ====================================================

  const extractPhotoText = async (
    photo: BookPhoto
  ): Promise<string> => {

    const cached =
      ocrCacheRef.current.get(photo.id);

    if (cached) {
      return cached;
    }

    const token =
      await AsyncStorage.getItem('userToken');

    if (!token) {
      throw new Error(
        'Oturumun bulunamadı. Lütfen yeniden giriş yap.'
      );
    }

    const imageBase64 =
      photo.asset.base64 || '';

    if (!imageBase64) {
      throw new Error(
        'Fotoğraf verisi bulunamadı. Lütfen fotoğrafı yeniden seç.'
      );
    }

    if (imageBase64.length > MAX_BASE64_SIZE) {
      throw new Error(
        'Fotoğraf boyutu çok büyük.'
      );
    }

    const controller = new AbortController();

    const timeout = setTimeout(
      () => controller.abort(),
      120000
    );

    try {
      const response = await fetch(
        `${API_URL}/api/ocr/extract/`,
        {
          method: 'POST',

          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },

          body: JSON.stringify({
            image_base64: imageBase64,
          }),

          signal: controller.signal,
        }
      );

      let data: any = null;

      try {
        data = await response.json();

      } catch {

        if (response.status === 413) {
          throw new Error(
            'Fotoğraf sunucunun yükleme boyutu sınırını aşıyor.'
          );
        }

        throw new Error(
          `OCR sunucusundan geçersiz yanıt alındı (${response.status}).`
        );
      }

      if (response.status === 401) {
        throw new Error(
          'Oturum süren dolmuş olabilir. Lütfen tekrar giriş yap.'
        );
      }

      if (!response.ok || !data?.basarili) {
        throw new Error(
          data?.hata ||
          data?.detail ||
          'Fotoğraftaki metin okunamadı.'
        );
      }

      const extractedText = String(
        data.metin ||
        data.ham_metin ||
        ''
      ).trim();

      if (!extractedText) {
        throw new Error(
          'Fotoğrafta okunabilir İngilizce metin bulunamadı.'
        );
      }

      ocrCacheRef.current.set(
        photo.id,
        extractedText
      );

      return extractedText;

    } catch (error) {

      if (
        error instanceof Error &&
        error.name === 'AbortError'
      ) {
        throw new Error(
          'Fotoğraf okuma işlemi zaman aşımına uğradı. Django sunucusunu kontrol edip tekrar dene.'
        );
      }

      throw error;

    } finally {
      clearTimeout(timeout);
    }
  };


  // ====================================================
  // SAYFALARDAN ÇIKARILAN METİNLERİ BİRLEŞTİR
  // ====================================================

  const mergePageTexts = (
    pageTexts: string[]
  ): string => {

    const cleaned = pageTexts
      .map(text => text.trim())
      .filter(Boolean);

    if (cleaned.length === 0) {
      return '';
    }

    let merged = cleaned[0];

    for (let i = 1; i < cleaned.length; i++) {
      const next = cleaned[i];

      if (
        merged.endsWith('-') &&
        /^[a-z]/.test(next)
      ) {
        merged = merged.slice(0, -1) + next;

      } else {
        merged += ` ${next}`;
      }
    }

    return merged
      .replace(/\s+/g, ' ')
      .trim();
  };


  // ====================================================
  // UNIVERSAL VIDEO ANALİZİ
  // ====================================================

  const handleUniversalVideo = async (
    videoUrl: string,
    alreadyProbed = false
  ) => {
    if (
      uploadLockRef.current ||
      pickerLockRef.current
    ) {
      return;
    }

    uploadLockRef.current = true;

    setIsAnalyzingVideo(true);

    setVideoLoadingMessage(
      'Video kontrol ediliyor...'
    );

    try {

      if (!alreadyProbed) {
        const probe = await probeUniversalVideo(videoUrl);

        if (!probe.basarili || !probe.accessible) {
          throw new Error(
            'Bu video kaynağına erişilemiyor.'
          );
        }
      }

      setVideoLoadingMessage(
        'Orijinal konuşmalar analiz ediliyor...'
      );

      const videoData =
        await analyzeUniversalVideo(
          videoUrl,
          true
        );

      console.log(
        '[Lexify Universal Video] Analiz tamamlandı.'
      );

      navigation.navigate(
        'Result',
        {
          contentType: 'universal_video',
          content: videoUrl,
          videoData,
          title: getUniversalVideoTitle(videoUrl),
        }
      );

    } catch (error) {

      console.log(
        '[Lexify Universal Video] Hata:',
        error
      );

      const rawMessage =
        error instanceof Error
          ? error.message
          : '';

      const isNetworkError =
        /network request failed|failed to fetch|network error/i
          .test(rawMessage);

      showAlert({
        title: 'Video Analiz Edilemedi',

        message: isNetworkError
          ? 'Django sunucusuna ulaşılamadı. Telefonunun ve bilgisayarının aynı Wi-Fi ağına bağlı olduğundan emin ol.'
          : (
              rawMessage ||
              'Video analiz edilirken bir hata oluştu.'
            ),

        variant: 'danger',
        icon: 'videocam-outline',
        confirmText: 'Tamam',
        onConfirm: () => {},
      });

    } finally {

      uploadLockRef.current = false;

      setIsAnalyzingVideo(false);

      setVideoLoadingMessage(
        'Video kontrol ediliyor...'
      );
    }
  };


  // ====================================================
  // VIDEO ANALİZ İZNİ
  // ====================================================

  const confirmUniversalVideo = (
    videoUrl: string,
    alreadyProbed = false
  ) => {
    showAlert({
      title: 'Video Analizi',

      message:
        'Lexify, videonun orijinal İngilizce konuşmalarını analiz edecek ve kelime zamanlamalarını oluşturacak.\n\n' +
        'Videoyu erişme ve analiz etme iznine sahipsen devam edebilirsin.',

      variant: 'info',

      icon: 'film-outline',

      confirmText: 'Analiz Et',

      cancelText: 'Vazgeç',

      onConfirm: () => {
        void handleUniversalVideo(videoUrl, alreadyProbed);
      },
    });
  };


  // ====================================================
  // ANALİZ BAŞLAT
  // ====================================================

  const handleAnalyze = async () => {

    if (
      uploadLockRef.current ||
      pickerLockRef.current
    ) {
      return;
    }

    if (
      activeTab === 'image' &&
      photos.length === 0
    ) {
      showAlert({
        title: 'Eksik İçerik',
        message:
          'Lütfen analiz etmek istediğin kitap sayfalarının fotoğraflarını çek veya galeriden seç.',
        variant: 'info',
        icon: 'camera-outline',
        confirmText: 'Tamam',
        onConfirm: () => {},
      });

      return;
    }

    if (
      activeTab !== 'image' &&
      !inputValue.trim()
    ) {
      showAlert({
        title: 'Eksik İçerik',

        message:
          activeTab === 'link'
            ? 'Lütfen analiz etmek istediğin YouTube veya web bağlantısını gir.'
            : 'Lütfen analiz etmek istediğin İngilizce metni gir.',

        variant: 'info',

        icon:
          activeTab === 'link'
            ? 'link-outline'
            : 'document-text-outline',

        confirmText: 'Tamam',
        onConfirm: () => {},
      });

      return;
    }


    // --------------------------------------------------
    // LINK: YOUTUBE / UNIVERSAL VIDEO / MAKALE
    // --------------------------------------------------

    if (activeTab === 'link') {

      const content = inputValue.trim();
      const linkKind = classifyLexifyLink(content);

      if (linkKind === 'video') {
        confirmUniversalVideo(content);
        return;
      }

      if (linkKind === 'youtube') {
        navigation.navigate('Result', {
          contentType: 'link',
          content,
        });
        return;
      }

      uploadLockRef.current = true;
      setIsAnalyzingVideo(true);
      setVideoLoadingMessage('Bağlantı kontrol ediliyor...');

      try {
        const resolved = await resolveLexifyLink(content);

        if (resolved.kind === 'video') {
          confirmUniversalVideo(content, true);
          return;
        }

        navigation.navigate('Result', {
          contentType: 'link',
          content,
        });

      } catch (error) {
        showAlert({
          title: 'Bağlantı Kontrol Edilemedi',
          message: error instanceof Error
            ? error.message
            : 'Bağlantı kontrol edilirken bir hata oluştu.',
          variant: 'danger',
          icon: 'link-outline',
          confirmText: 'Tamam',
          onConfirm: () => {},
        });
      } finally {
        uploadLockRef.current = false;
        setIsAnalyzingVideo(false);
        setVideoLoadingMessage('Video kontrol ediliyor...');
      }

      return;
    }


    // --------------------------------------------------
    // NORMAL METİN: MEVCUT SİSTEM
    // --------------------------------------------------

    if (activeTab === 'text') {

      navigation.navigate(
        'Result',
        {
          contentType: 'text',
          content: inputValue.trim(),
        }
      );

      return;
    }


    // --------------------------------------------------
    // ÇOKLU FOTOĞRAF OCR: MEVCUT SİSTEM
    // --------------------------------------------------

    uploadLockRef.current = true;

    const selectedPhotos = [...photos];

    const total = selectedPhotos.length;

    setIsReadingPhoto(true);

    setProcessingPage(1);
    setProcessingTotal(total);

    let currentPage = 1;

    try {

      const pageTexts: string[] = [];

      // Sayfaları sırasıyla işle.
      // Başarıyla okunan sayfaları tekrar işleme.

      for (
        let index = 0;
        index < total;
        index++
      ) {

        currentPage = index + 1;

        setProcessingPage(currentPage);

        const text =
          await extractPhotoText(
            selectedPhotos[index]
          );

        pageTexts.push(text);
      }

      const combinedText =
        mergePageTexts(pageTexts);

      if (!combinedText) {
        throw new Error(
          'Fotoğraflardan okunabilir metin çıkarılamadı.'
        );
      }

      console.log(
        '[Lexify OCR] Tamamlanan sayfa:',
        total
      );

      console.log(
        '[Lexify OCR] Toplam kelime:',
        combinedText.split(/\s+/).length
      );

      navigation.navigate(
        'Result',
        {
          contentType: 'text',
          content: combinedText,
          sourceType: 'image',
          pageCount: total,
        }
      );

      // Başarılı OCR sonrası ana sayfayı temizle.

      setPhotos([]);

      setInputValue('');

      ocrCacheRef.current.clear();

    } catch (error) {

      console.log(
        '[Lexify OCR] Hata:',
        error
      );

      const rawMessage =
        error instanceof Error
          ? error.message
          : '';

      const isNetworkError =
        /network request failed|failed to fetch|network error/i
          .test(rawMessage);

      const message = isNetworkError
        ? 'Django sunucusuna ulaşılamadı. Telefonunun ve bilgisayarının aynı Wi-Fi ağına bağlı olduğundan emin ol.'
        : (
            rawMessage ||
            'Fotoğraf okunurken bir hata oluştu.'
          );

      showAlert({
        title: 'Sayfa Okunamadı',

        message:
          `${currentPage}. sayfa işlenirken bir sorun oluştu.\n\n` +
          `${message}\n\n` +
          'Fotoğrafların korunuyor. Daha önce başarıyla okunan sayfalar yeniden işlenmeyecek.',

        variant: 'danger',
        icon: 'scan-outline',
        confirmText: 'Tamam',
        onConfirm: () => {},
      });

    } finally {

      uploadLockRef.current = false;

      setIsReadingPhoto(false);

      setProcessingPage(0);
      setProcessingTotal(0);
    }
  };


  // ====================================================
  // ÖZEL TASARIMLI ÇIKIŞ ONAYI
  // ====================================================

  const handleLogout = () => {

    showAlert({
      title: 'Çıkış Yap',

      message:
        'Hesabından çıkış yapmak istediğine emin misin?',

      variant: 'warning',

      icon: 'log-out-outline',

      cancelText: 'Vazgeç',

      confirmText: 'Evet, Çıkış Yap',

      confirmDestructive: true,

      onConfirm: async () => {
        try {

          ocrCacheRef.current.clear();

          setPhotos([]);

          if (onLogout) {
            await onLogout();
            return;
          }

          await AsyncStorage.removeItem(
            'userToken'
          );

          navigation.replace('Welcome');

        } catch {

          showAlert({
            title: 'Çıkış Yapılamadı',

            message:
              'Çıkış sırasında bir hata oluştu. Lütfen tekrar dene.',

            variant: 'danger',

            icon: 'alert-circle-outline',

            confirmText: 'Tamam',

            onConfirm: () => {},
          });
        }
      },
    });
  };


  // ====================================================
  // BUTON METİNLERİ
  // ====================================================

  const analyzeButtonText =
    activeTab !== 'image'
      ? 'AI ile Analiz Et'
      : photos.length > 1
        ? `${photos.length} Sayfayı Analiz Et`
        : 'Fotoğrafı Analiz Et';

  const loadingButtonText =
    isAnalyzingVideo
      ? videoLoadingMessage
      : processingTotal > 1
        ? `Sayfa Okunuyor (${processingPage}/${processingTotal})...`
        : 'Fotoğraf İşleniyor...';


  // ====================================================
  // ANA SAYFA TASARIMI
  // ====================================================

  return (
    <ImageBackground
      source={bgSource}
      style={styles.backgroundImage}
    >
      <LinearGradient
        colors={[
          'rgba(26, 11, 46, 0.6)',
          'rgba(26, 11, 46, 0.9)',
          'rgba(26, 11, 46, 1)',
        ]}
        style={styles.overlay}
      >
        <SafeAreaView style={styles.container}>

          <ScrollView
            contentContainerStyle={styles.scroll}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
          >

            {/* HEADER */}

            <View style={styles.header}>

              <View style={styles.headerTextContainer}>

                <Text style={styles.greeting}>
                  Merhaba, {username}
                </Text>

                <Text style={styles.subGreeting}>
                  İçeriklerini kişisel sözlüğüne
                  dönüştür.
                </Text>

              </View>

              <View style={styles.headerIcons}>

                <TouchableOpacity
                  style={styles.iconButton}
                >
                  <Ionicons
                    name="notifications-outline"
                    size={26}
                    color="#C4B5FD"
                  />
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.iconButton}
                  onPress={handleLogout}
                  disabled={isBusy}
                >
                  <Ionicons
                    name="log-out-outline"
                    size={26}
                    color="#F43F5E"
                  />
                </TouchableOpacity>

              </View>

            </View>


            {/* İSTATİSTİK KARTLARI */}

            <View style={styles.statsContainer}>

              <BlurView
                intensity={40}
                tint="dark"
                style={styles.statBox}
              >

                <View style={styles.statIconWrapper}>
                  <Ionicons
                    name="flame"
                    size={22}
                    color="#FEF08A"
                  />
                </View>

                <View style={styles.statTextWrapper}>

                  <Text style={styles.statValue}>
                    3 Gün
                  </Text>

                  <Text style={styles.statLabel}>
                    Çalışma Serisi
                  </Text>

                </View>

              </BlurView>

              <BlurView
                intensity={40}
                tint="dark"
                style={styles.statBox}
              >

                <View style={styles.statIconWrapper}>
                  <Ionicons
                    name="library"
                    size={22}
                    color="#FEF08A"
                  />
                </View>

                <View style={styles.statTextWrapper}>

                  <Text style={styles.statValue}>
                    142
                  </Text>

                  <Text style={styles.statLabel}>
                    Öğrenilen Kelime
                  </Text>

                </View>

              </BlurView>

            </View>


            {/* ANA KART */}

            <BlurView
              intensity={40}
              tint="dark"
              style={styles.glassCard}
            >

              {/* SEKMELER */}

              <View style={styles.tabContainer}>

                <TouchableOpacity
                  style={[
                    styles.tabButton,
                    activeTab === 'link' &&
                      styles.activeTab,
                  ]}
                  onPress={() => selectTab('link')}
                  disabled={isBusy}
                >
                  <Ionicons
                    name="link"
                    size={20}
                    color={
                      activeTab === 'link'
                        ? '#FEF08A'
                        : '#C4B5FD'
                    }
                  />

                  <Text
                    style={[
                      styles.tabText,
                      activeTab === 'link' &&
                        styles.activeTabText,
                    ]}
                  >
                    Link
                  </Text>

                </TouchableOpacity>


                <TouchableOpacity
                  style={[
                    styles.tabButton,
                    activeTab === 'text' &&
                      styles.activeTab,
                  ]}
                  onPress={() => selectTab('text')}
                  disabled={isBusy}
                >
                  <Ionicons
                    name="document-text"
                    size={20}
                    color={
                      activeTab === 'text'
                        ? '#FEF08A'
                        : '#C4B5FD'
                    }
                  />

                  <Text
                    style={[
                      styles.tabText,
                      activeTab === 'text' &&
                        styles.activeTabText,
                    ]}
                  >
                    Metin
                  </Text>

                </TouchableOpacity>


                <TouchableOpacity
                  style={[
                    styles.tabButton,
                    activeTab === 'image' &&
                      styles.activeTab,
                  ]}
                  onPress={() => selectTab('image')}
                  disabled={isBusy}
                >
                  <Ionicons
                    name="camera"
                    size={20}
                    color={
                      activeTab === 'image'
                        ? '#FEF08A'
                        : '#C4B5FD'
                    }
                  />

                  <Text
                    style={[
                      styles.tabText,
                      activeTab === 'image' &&
                        styles.activeTabText,
                    ]}
                  >
                    Fotoğraf
                  </Text>

                </TouchableOpacity>

              </View>


              {/* İÇERİK ALANI */}

              <View style={styles.inputArea}>

                {activeTab === 'link' && (
                  <TextInput
                    style={styles.input}

                    placeholder="YouTube, video veya blog linki yapıştırın..."

                    placeholderTextColor="#94A3B8"

                    value={inputValue}

                    onChangeText={setInputValue}

                    autoCapitalize="none"

                    autoCorrect={false}

                    editable={!isBusy}
                  />
                )}


                {activeTab === 'text' && (
                  <TextInput
                    style={[
                      styles.input,
                      {
                        height: 120,
                        textAlignVertical: 'top',
                      },
                    ]}

                    placeholder="Analiz edilecek metni buraya yapıştırın..."

                    placeholderTextColor="#94A3B8"

                    multiline

                    value={inputValue}

                    onChangeText={setInputValue}

                    editable={!isBusy}
                  />
                )}


                {/* ÇOKLU FOTOĞRAF ALANI */}

                {activeTab === 'image' && (

                  <View style={styles.photoContainer}>

                    {photos.length === 0 ? (

                      <TouchableOpacity
                        style={styles.imagePicker}
                        onPress={pickImages}
                        disabled={isBusy}
                        activeOpacity={0.8}
                      >
                        <Ionicons
                          name="scan-outline"
                          size={44}
                          color="#FEF08A"
                        />

                        <Text style={styles.imageText}>
                          Kitap sayfalarını tara
                        </Text>

                        <Text style={styles.imageSubText}>
                          Tek seferde 10 sayfaya kadar
                          İngilizce okuma metni oluştur.
                        </Text>

                      </TouchableOpacity>

                    ) : (

                      <>

                        {/* SEÇİLEN SAYFA SAYISI */}

                        <View style={styles.photoListHeader}>

                          <View style={styles.photoCountRow}>

                            <Ionicons
                              name="document-text-outline"
                              size={17}
                              color="#FEF08A"
                            />

                            <Text style={styles.photoCountText}>
                              {photos.length} sayfa seçildi
                            </Text>

                          </View>

                          <TouchableOpacity
                            style={styles.clearPhotosButton}
                            onPress={clearPhotos}
                            disabled={isBusy}
                          >

                            <Ionicons
                              name="trash-outline"
                              size={14}
                              color="#C4B5FD"
                            />

                            <Text style={styles.clearPhotosText}>
                              Temizle
                            </Text>

                          </TouchableOpacity>

                        </View>


                        {/* FOTOĞRAF ÖNİZLEMELERİ */}

                        <View style={styles.photoGrid}>

                          {photos.map((photo, index) => {

                            const single =
                              photos.length === 1;

                            const isDone =
                              isReadingPhoto &&
                              index + 1 < processingPage;

                            const isCurrent =
                              isReadingPhoto &&
                              index + 1 === processingPage;

                            return (

                              <View
                                key={photo.id}

                                style={[
                                  styles.photoCard,

                                  single
                                    ? styles.singlePhotoCard
                                    : styles.multiPhotoCard,

                                  isCurrent &&
                                    styles.photoCardProcessing,

                                  isDone &&
                                    styles.photoCardDone,
                                ]}
                              >

                                <View
                                  style={[
                                    styles.imagePreviewContainer,

                                    single
                                      ? styles.singlePreview
                                      : styles.multiPreview,
                                  ]}
                                >

                                  <Image
                                    source={{
                                      uri: photo.asset.uri,
                                    }}
                                    style={styles.previewImage}
                                  />

                                  <View style={styles.pageNumberBadge}>

                                    <Text style={styles.pageNumberText}>
                                      Sayfa {index + 1}
                                    </Text>

                                  </View>


                                  {!isBusy && (

                                    <TouchableOpacity
                                      style={styles.removeImageButton}

                                      onPress={() =>
                                        removePhoto(photo.id)
                                      }
                                    >

                                      <Ionicons
                                        name="close"
                                        size={18}
                                        color="#FFFFFF"
                                      />

                                    </TouchableOpacity>

                                  )}


                                  {isDone && (

                                    <View style={styles.imageReadyBadge}>

                                      <Ionicons
                                        name="checkmark-circle"
                                        size={14}
                                        color="#86EFAC"
                                      />

                                      <Text style={styles.imageReadyText}>
                                        Okundu
                                      </Text>

                                    </View>

                                  )}


                                  {isCurrent && (

                                    <View style={styles.imageReadyBadge}>

                                      <Ionicons
                                        name="scan-outline"
                                        size={14}
                                        color="#FEF08A"
                                      />

                                      <Text style={styles.processingBadgeText}>
                                        Okunuyor
                                      </Text>

                                    </View>

                                  )}

                                </View>


                                {photos.length > 1 &&
                                  !isBusy && (

                                    <View style={styles.reorderRow}>

                                      <TouchableOpacity
                                        style={[
                                          styles.reorderButton,

                                          index === 0 &&
                                            styles.reorderButtonDisabled,
                                        ]}

                                        onPress={() =>
                                          movePhoto(index, -1)
                                        }

                                        disabled={index === 0}
                                      >

                                        <Ionicons
                                          name="arrow-back"
                                          size={16}
                                          color="#C4B5FD"
                                        />

                                      </TouchableOpacity>

                                      <Text style={styles.reorderText}>
                                        {index + 1}
                                      </Text>

                                      <TouchableOpacity
                                        style={[
                                          styles.reorderButton,

                                          index === photos.length - 1 &&
                                            styles.reorderButtonDisabled,
                                        ]}

                                        onPress={() =>
                                          movePhoto(index, 1)
                                        }

                                        disabled={
                                          index === photos.length - 1
                                        }
                                      >

                                        <Ionicons
                                          name="arrow-forward"
                                          size={16}
                                          color="#C4B5FD"
                                        />

                                      </TouchableOpacity>

                                    </View>

                                  )}

                              </View>

                            );
                          })}

                        </View>


                        {photos.length > 1 &&
                          !isBusy && (

                            <View style={styles.orderHint}>

                              <Ionicons
                                name="swap-horizontal-outline"
                                size={16}
                                color="#C4B5FD"
                              />

                              <Text style={styles.orderHintText}>
                                Oklarla sayfaları kitap sırasına
                                göre düzenleyebilirsin.
                              </Text>

                            </View>

                          )}

                      </>

                    )}


                    {/* KAMERA VE GALERİ */}

                    <View style={styles.photoActions}>

                      <TouchableOpacity
                        style={[
                          styles.photoActionButton,

                          photos.length >= MAX_PHOTOS &&
                            styles.photoActionDisabled,
                        ]}

                        onPress={takePhoto}

                        disabled={
                          isBusy ||
                          photos.length >= MAX_PHOTOS
                        }

                        activeOpacity={0.75}
                      >

                        <Ionicons
                          name="camera-outline"
                          size={21}
                          color="#FEF08A"
                        />

                        <Text style={styles.photoActionText}>
                          Fotoğraf Çek
                        </Text>

                      </TouchableOpacity>


                      <TouchableOpacity
                        style={[
                          styles.photoActionButton,

                          photos.length >= MAX_PHOTOS &&
                            styles.photoActionDisabled,
                        ]}

                        onPress={pickImages}

                        disabled={
                          isBusy ||
                          photos.length >= MAX_PHOTOS
                        }

                        activeOpacity={0.75}
                      >

                        <Ionicons
                          name="images-outline"
                          size={21}
                          color="#FEF08A"
                        />

                        <Text style={styles.photoActionText}>
                          {photos.length > 0
                            ? 'Galeriden Ekle'
                            : 'Galeriden Seç'}
                        </Text>

                      </TouchableOpacity>

                    </View>


                    {/* FOTOĞRAF İPUCU */}

                    <View style={styles.photoHintBox}>

                      <Ionicons
                        name="information-circle-outline"
                        size={18}
                        color="#C4B5FD"
                      />

                      <Text style={styles.photoHintText}>
                        Sayfaları net ve aydınlık çek.
                        Birden fazla sayfa seçebilirsin.
                        Bütün sayfalar tek bir metin
                        olarak analiz edilecektir.
                      </Text>

                    </View>

                  </View>

                )}

              </View>


              {/* TEK YÜKLEME GÖSTERGESİ */}

              <TouchableOpacity
                style={[
                  styles.primaryButton,

                  isBusy &&
                    styles.primaryButtonDisabled,
                ]}

                onPress={handleAnalyze}

                disabled={isBusy}

                activeOpacity={0.85}
              >

                {isBusy ? (

                  <>

                    <ActivityIndicator
                      size="small"
                      color="#1E1B4B"
                      style={styles.buttonLoader}
                    />

                    <Text
                      style={[
                        styles.primaryButtonText,

                        (
                          processingTotal > 1 ||
                          isAnalyzingVideo
                        ) &&
                          styles.processingButtonText,
                      ]}

                      numberOfLines={1}

                      adjustsFontSizeToFit
                    >
                      {loadingButtonText}
                    </Text>

                  </>

                ) : (

                  <>

                    <Ionicons
                      name={
                        activeTab === 'image'
                          ? 'scan-outline'
                          : 'sparkles'
                      }

                      size={20}

                      color="#1E1B4B"

                      style={{ marginRight: 8 }}
                    />

                    <Text
                      style={styles.primaryButtonText}

                      numberOfLines={1}

                      adjustsFontSizeToFit
                    >
                      {analyzeButtonText}
                    </Text>

                  </>

                )}

              </TouchableOpacity>

            </BlurView>

          </ScrollView>


          {/* LEXIFY ÖZEL UYARI PANELİ */}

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


// ======================================================
// MEVCUT TASARIM STİLLERİ
// ======================================================

const styles = StyleSheet.create({

  backgroundImage: {
    flex: 1,
    width: '100%',
    height: '100%',
  },

  overlay: {
    flex: 1,
  },

  container: {
    flex: 1,
  },

  scroll: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: 20,
    paddingTop:
      Platform.OS === 'android' ? 50 : 20,
    paddingBottom: 20,
  },

  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 25,
  },

  headerTextContainer: {
    flex: 1,
    paddingRight: 10,
  },

  greeting: {
    fontSize: 26,
    fontWeight: 'bold',
    color: '#FDF4FF',
    letterSpacing: 0.5,
  },

  subGreeting: {
    fontSize: 14,
    color: '#C4B5FD',
    marginTop: 6,
    lineHeight: 20,
  },

  headerIcons: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },

  iconButton: {
    padding: 4,
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderRadius: 12,
  },

  statsContainer: {
    flexDirection: 'row',
    gap: 15,
    marginBottom: 25,
  },

  statBox: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(30, 15, 50, 0.4)',
    padding: 16,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(254, 240, 138, 0.15)',
    overflow: 'hidden',
  },

  statIconWrapper: {
    backgroundColor: 'rgba(254, 240, 138, 0.1)',
    padding: 10,
    borderRadius: 12,
    marginRight: 12,
  },

  statTextWrapper: {
    flex: 1,
  },

  statValue: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#FDF4FF',
  },

  statLabel: {
    fontSize: 12,
    color: '#94A3B8',
    marginTop: 2,
  },

  glassCard: {
    backgroundColor: 'rgba(30, 15, 50, 0.4)',
    borderRadius: 30,
    padding: 24,
    borderWidth: 1,
    borderColor: 'rgba(254, 240, 138, 0.3)',
    overflow: 'hidden',
  },

  tabContainer: {
    flexDirection: 'row',
    backgroundColor: 'rgba(0, 0, 0, 0.3)',
    borderRadius: 16,
    padding: 6,
    marginBottom: 24,
  },

  tabButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    borderRadius: 12,
    gap: 6,
  },

  activeTab: {
    backgroundColor: 'rgba(254, 240, 138, 0.15)',
  },

  tabText: {
    color: '#C4B5FD',
    fontWeight: '600',
    fontSize: 15,
  },

  activeTabText: {
    color: '#FEF08A',
    fontWeight: 'bold',
  },

  inputArea: {
    marginBottom: 24,
  },

  input: {
    backgroundColor: 'rgba(0, 0, 0, 0.3)',
    borderRadius: 16,
    padding: 16,
    color: '#FFF',
    fontSize: 15,
    borderWidth: 1,
    borderColor: 'rgba(167, 139, 250, 0.3)',
  },

  photoContainer: {
    gap: 12,
  },

  imagePicker: {
    height: 170,
    backgroundColor: 'rgba(0, 0, 0, 0.3)',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(254, 240, 138, 0.4)',
    borderStyle: 'dashed',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    paddingHorizontal: 16,
  },

  imageText: {
    color: '#FDF4FF',
    marginTop: 12,
    fontSize: 16,
    fontWeight: '600',
    textAlign: 'center',
  },

  imageSubText: {
    color: '#C4B5FD',
    fontSize: 12,
    marginTop: 6,
    lineHeight: 18,
    textAlign: 'center',
  },

  photoListHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
    marginBottom: 2,
  },

  photoCountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
  },

  photoCountText: {
    color: '#FEF08A',
    fontSize: 13,
    fontWeight: '600',
  },

  clearPhotosButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 5,
    paddingHorizontal: 6,
  },

  clearPhotosText: {
    color: '#C4B5FD',
    fontSize: 11,
  },

  photoGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: 10,
  },

  photoCard: {
    borderRadius: 13,
    borderWidth: 1,
    borderColor: 'rgba(254, 240, 138, 0.25)',
    backgroundColor: 'rgba(0, 0, 0, 0.22)',
    overflow: 'hidden',
  },

  singlePhotoCard: {
    width: '100%',
  },

  multiPhotoCard: {
    width: '48%',
  },

  photoCardProcessing: {
    borderColor: '#FEF08A',
  },

  photoCardDone: {
    borderColor: 'rgba(134, 239, 172, 0.65)',
  },

  imagePreviewContainer: {
    backgroundColor: 'rgba(0, 0, 0, 0.32)',
    overflow: 'hidden',
  },

  singlePreview: {
    height: Math.min(width * 0.65, 270),
  },

  multiPreview: {
    height: 155,
  },

  previewImage: {
    width: '100%',
    height: '100%',
    resizeMode: 'contain',
  },

  pageNumberBadge: {
    position: 'absolute',
    top: 7,
    left: 7,
    backgroundColor: 'rgba(0, 0, 0, 0.76)',
    paddingHorizontal: 7,
    paddingVertical: 5,
    borderRadius: 7,
  },

  pageNumberText: {
    color: '#FEF08A',
    fontSize: 10,
    fontWeight: '600',
  },

  removeImageButton: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 27,
    height: 27,
    borderRadius: 14,
    backgroundColor: 'rgba(0, 0, 0, 0.75)',
    alignItems: 'center',
    justifyContent: 'center',
  },

  imageReadyBadge: {
    position: 'absolute',
    bottom: 7,
    left: 7,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(0, 0, 0, 0.78)',
    paddingHorizontal: 7,
    paddingVertical: 5,
    borderRadius: 8,
  },

  imageReadyText: {
    color: '#86EFAC',
    fontSize: 11,
    fontWeight: '600',
  },

  processingBadgeText: {
    color: '#FEF08A',
    fontSize: 10,
    fontWeight: '600',
  },

  reorderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: 'rgba(196,181,253,0.06)',
    paddingHorizontal: 6,
    paddingVertical: 5,
  },

  reorderButton: {
    width: 30,
    height: 28,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(196,181,253,0.08)',
  },

  reorderButtonDisabled: {
    opacity: 0.25,
  },

  reorderText: {
    color: '#C4B5FD',
    fontSize: 11,
  },

  orderHint: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },

  orderHintText: {
    flex: 1,
    color: '#C4B5FD',
    fontSize: 11,
    lineHeight: 16,
  },

  photoActions: {
    flexDirection: 'row',
    gap: 10,
  },

  photoActionButton: {
    flex: 1,
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(254, 240, 138, 0.25)',
    backgroundColor: 'rgba(254, 240, 138, 0.08)',
    paddingHorizontal: 6,
    paddingVertical: 12,
  },

  photoActionDisabled: {
    opacity: 0.4,
  },

  photoActionText: {
    color: '#FEF08A',
    fontSize: 12,
    fontWeight: '600',
    flexShrink: 1,
    textAlign: 'center',
  },

  photoHintBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    padding: 10,
    backgroundColor: 'rgba(196, 181, 253, 0.08)',
    borderRadius: 10,
  },

  photoHintText: {
    flex: 1,
    color: '#C4B5FD',
    fontSize: 12,
    lineHeight: 18,
  },

  primaryButton: {
    flexDirection: 'row',
    backgroundColor: '#FEF08A',
    padding: 16,
    minHeight: 56,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },

  primaryButtonDisabled: {
    opacity: 0.85,
  },

  primaryButtonText: {
    color: '#1E1B4B',
    fontSize: 18,
    fontWeight: 'bold',
    flexShrink: 1,
  },

  processingButtonText: {
    fontSize: 15,
  },

  buttonLoader: {
    marginRight: 10,
  },

});