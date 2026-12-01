import React, {
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  SafeAreaView,
  FlatList,
  ActivityIndicator,
  Platform,
  Pressable,
  ImageBackground,
  StatusBar,
  BackHandler,
} from 'react-native';

import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useEvent, useEventListener } from 'expo';
import { VideoView, useVideoPlayer } from 'expo-video';
import { useIsFocused } from '@react-navigation/native';

import WordLookupModal from '../components/WordLookupModal';

import {
  UniversalVideoData,
  UniversalVideoSegment,
  UniversalAnalyzedWord,
  formatVideoTime,
  findActiveSegment,
  findActiveWord,
  splitVideoSentences,
  findVocabularyMatches,
  normalizeVocabularyPhrase,
} from '../utils/universalVideoPlayer';

import {
  translateVideoSentence,
  getCachedVideoTranslation,
} from '../utils/universalVideoTranslation';

const bgSource = require('../../assets/login-bg.jpeg');

const YELLOW = '#FEF08A';
const PURPLE = '#C4B5FD';
const TURQUOISE = '#2DD4BF';

interface Props {
  navigation: {
    goBack: () => void;
  };
  route: {
    params?: {
      videoData?: UniversalVideoData;
      title?: string;
    };
  };
}

interface LookupTarget {
  word: string;
  contextSentence: string;
  entry?: UniversalAnalyzedWord;
}

function VideoReader({
  navigation,
  videoData,
  title,
}: {
  navigation: Props['navigation'];
  videoData: UniversalVideoData;
  title: string;
}) {
  const isFocused = useIsFocused();

  const listRef =
    useRef<FlatList<UniversalVideoSegment>>(null);

  const mountedRef = useRef(true);

  const selectedSentenceRef =
    useRef<number>(-1);

  const translationLoadingRef =
    useRef(new Set<string>());

  const [fontSize, setFontSize] =
    useState(17);

  const [controlsVisible, setControlsVisible] =
    useState(true);

  const [fullscreen, setFullscreen] =
    useState(false);

  const [progressWidth, setProgressWidth] =
    useState(0);

  const [selectedSentence, setSelectedSentence] =
    useState(-1);

  const [lookupTarget, setLookupTarget] =
    useState<LookupTarget | null>(null);

  const [savedWords, setSavedWords] =
    useState<Record<string, boolean>>({});

  const [
    sentenceTranslations,
    setSentenceTranslations,
  ] = useState<Record<string, string>>({});

  const [
    translationOpen,
    setTranslationOpen,
  ] = useState<Record<string, boolean>>({});

  const [
    translationLoading,
    setTranslationLoading,
  ] = useState<Record<string, boolean>>({});

  const [
    translationErrors,
    setTranslationErrors,
  ] = useState<Record<string, string>>({});


  // ====================================================
  // EKRAN YAŞAM DÖNGÜSÜ
  // ====================================================

  useEffect(() => {
    mountedRef.current = true;

    return () => {
      mountedRef.current = false;
    };
  }, []);


  // ====================================================
  // ORİJİNAL VİDEO OYNATICISI
  // ====================================================

  const player = useVideoPlayer(
    videoData.video_url,
    instance => {
      instance.loop = false;
      instance.muted = false;
      instance.volume = 1;
      instance.playbackRate = 1;
      instance.timeUpdateEventInterval = 0.05;
      instance.staysActiveInBackground = false;
    }
  );

  const { currentTime } = useEvent(
    player,
    'timeUpdate',
    {
      currentTime: 0,
      bufferedPosition: 0,
      currentLiveTimestamp: null,
      currentOffsetFromLive: null,
    }
  );

  const { isPlaying } = useEvent(
    player,
    'playingChange',
    {
      isPlaying: player.playing,
    }
  );

  const { status, error } = useEvent(
    player,
    'statusChange',
    {
      status: player.status,
    }
  );

  const isReady =
    status === 'readyToPlay';

  const duration =
    player.duration ||
    videoData.duration ||
    0;

  const progress =
    duration > 0
      ? Math.max(
          0,
          Math.min(
            100,
            currentTime / duration * 100
          )
        )
      : 0;


  // ====================================================
  // VİDEO KONTROLLERİNİ OTOMATİK GİZLE
  // ====================================================

  useEffect(() => {

    if (!isPlaying) {
      setControlsVisible(true);
      return;
    }

    if (!controlsVisible) return;

    const timeout = setTimeout(() => {
      setControlsVisible(false);
    }, 3000);

    return () => clearTimeout(timeout);

  }, [
    isPlaying,
    controlsVisible,
    fullscreen,
  ]);


  // ====================================================
  // ANDROID TAM EKRAN GERİ TUŞU
  // ====================================================

  useEffect(() => {

    if (!fullscreen || !isFocused) return;

    const subscription =
      BackHandler.addEventListener(
        'hardwareBackPress',
        () => {
          setFullscreen(false);
          setControlsVisible(true);
          return true;
        }
      );

    return () => subscription.remove();

  }, [fullscreen, isFocused]);


  // ====================================================
  // CÜMLELER
  // ====================================================

  const segments = useMemo(
    () =>
      splitVideoSentences(
        videoData.segments || []
      ),
    [videoData.segments]
  );

  const vocabulary = useMemo(
    () =>
      (videoData.bulunan_kelimeler || [])
        .filter(item => !!item?.kelime),
    [videoData.bulunan_kelimeler]
  );

  const preparedSentences = useMemo(() => {

    return segments.map(segment => {

      const tokens =
        segment.words?.length
          ? segment.words.map(word => word.text)
          : segment.text
              .trim()
              .split(/\s+/)
              .filter(Boolean);

      const matches = findVocabularyMatches(
        tokens,
        vocabulary,
        segment.text
      );

      const wordMap: Record<
        number,
        UniversalAnalyzedWord
      > = {};

      for (const match of matches) {

        for (
          let index = match.startIndex;
          index <= match.endIndex;
          index++
        ) {
          wordMap[index] = match.entry;
        }
      }

      return {
        tokens,
        wordMap,
      };
    });

  }, [segments, vocabulary]);


  // ====================================================
  // AKTİF CÜMLEYİ VİDEO ZAMANINDAN BUL
  // ====================================================

  const activeSegmentIndex = useMemo(
    () =>
      findActiveSegment(
        segments,
        currentTime
      ),
    [segments, currentTime]
  );

  const updateSelectedSentence = (
    index: number
  ) => {

    selectedSentenceRef.current = index;

    setSelectedSentence(index);
  };


  // ====================================================
  // KESİNTİSİZ CÜMLE TAKİBİ
  // Cümle sonunda video ASLA durdurulmaz.
  // ====================================================

  useEffect(() => {

    if (
      isPlaying &&
      activeSegmentIndex >= 0 &&
      selectedSentenceRef.current !==
        activeSegmentIndex
    ) {

      selectedSentenceRef.current =
        activeSegmentIndex;

      setSelectedSentence(
        activeSegmentIndex
      );
    }

  }, [activeSegmentIndex, isPlaying]);


  // ====================================================
  // YALNIZCA VİDEONUN TAMAMI BİTİNCE
  // ====================================================

  useEventListener(
    player,
    'playToEnd',
    () => {

      selectedSentenceRef.current = -1;

      setSelectedSentence(-1);

      setControlsVisible(true);
    }
  );


  // ====================================================
  // EKRANDAN AYRILINCA VİDEOYU DURDUR
  // ====================================================

  useEffect(() => {

    if (!isFocused) {

      player.pause();

      setFullscreen(false);

      setControlsVisible(true);
    }

  }, [isFocused, player]);


  // ====================================================
  // OTOMATİK CÜMLE KAYDIRMA
  // ====================================================

  useEffect(() => {

    if (
      fullscreen ||
      activeSegmentIndex < 0 ||
      !!lookupTarget ||
      !isPlaying
    ) {
      return;
    }

    listRef.current?.scrollToIndex({
      index: activeSegmentIndex,
      animated: true,
      viewPosition: 0,
    });

  }, [
    activeSegmentIndex,
    lookupTarget,
    fullscreen,
    isPlaying,
  ]);


  // ====================================================
  // NORMAL OYNAT / DURAKLAT
  // ====================================================

  const togglePlayback = () => {

    if (!isReady) return;

    if (player.playing) {

      player.pause();

      setControlsVisible(true);

      return;
    }

    if (
      duration > 0 &&
      player.currentTime >= duration - 0.1
    ) {

      player.currentTime = 0;

      updateSelectedSentence(-1);
    }

    player.muted = false;

    player.volume = 1;

    player.play();
  };


  // ====================================================
  // 5 SANİYE GERİ / İLERİ
  // ====================================================

  const seekRelative = (
    seconds: number
  ) => {

    if (!isReady) return;

    const target = Math.max(
      0,
      player.currentTime + seconds
    );

    const nextTime =
      duration > 0
        ? Math.min(duration, target)
        : target;

    player.currentTime = nextTime;

    updateSelectedSentence(
      findActiveSegment(
        segments,
        nextTime
      )
    );

    setControlsVisible(true);
  };


  // ====================================================
  // VİDEO İLERLEME ÇUBUĞU
  // ====================================================

  const seekToPosition = (
    position: number
  ) => {

    if (
      !isReady ||
      duration <= 0 ||
      progressWidth <= 0
    ) {
      return;
    }

    const ratio = Math.max(
      0,
      Math.min(
        1,
        position / progressWidth
      )
    );

    const nextTime =
      duration * ratio;

    player.currentTime = nextTime;

    updateSelectedSentence(
      findActiveSegment(
        segments,
        nextTime
      )
    );
  };


  // ====================================================
  // CÜMLEDEN BAŞLA VE KESİNTİSİZ DEVAM ET
  // ====================================================

  const playOriginalSentence = (
    segment: UniversalVideoSegment,
    index: number
  ) => {

    if (!isReady) return;

    if (
      !Number.isFinite(segment.start) ||
      !Number.isFinite(segment.end) ||
      segment.start < 0 ||
      segment.end <= segment.start
    ) {
      return;
    }

    const actualTime =
      player.currentTime;

    const actualActiveIndex =
      findActiveSegment(
        segments,
        actualTime
      );

    const isSameSentence =
      actualActiveIndex === index ||
      (
        actualActiveIndex < 0 &&
        selectedSentenceRef.current === index
      );

    // Aynı cümlede oynuyorsa duraklat.

    if (
      isSameSentence &&
      player.playing
    ) {

      player.pause();

      updateSelectedSentence(index);

      setControlsVisible(true);

      return;
    }

    // Aynı cümlede duraklatılmışsa kaldığı yerden devam et.

    if (
      isSameSentence &&
      !player.playing &&
      actualTime >= segment.start &&
      actualTime < segment.end
    ) {

      updateSelectedSentence(index);

      player.muted = false;
      player.volume = 1;

      player.play();

      setControlsVisible(false);

      return;
    }

    // Başka cümle seçildiyse doğrudan o ana atla.
    // Cümle sonunda durdurma YOK.

    updateSelectedSentence(index);

    player.currentTime =
      segment.start;

    player.muted = false;

    player.volume = 1;

    setControlsVisible(false);

    player.play();
  };


  // ====================================================
  // SÖZLÜK PANELİ
  // ====================================================

  const handleWordPress = (
    rawWord: string,
    sentence: string,
    entry?: UniversalAnalyzedWord
  ) => {

    const cleaned =
      normalizeVocabularyPhrase(
        entry?.kelime || rawWord
      );

    if (!/[a-z]/i.test(cleaned)) {
      return;
    }

    player.pause();

    setLookupTarget({
      word: cleaned,
      contextSentence: sentence,
      entry,
    });
  };


  // ====================================================
  // TÜRKÇE ÇEVİRİ
  // ====================================================

  const handleToggleTranslation = async (
    key: string,
    sentence: string,
    existingTranslation?: string
  ) => {

    if (translationOpen[key]) {

      setTranslationOpen(prev => ({
        ...prev,
        [key]: false,
      }));

      return;
    }

    setTranslationOpen(prev => ({
      ...prev,
      [key]: true,
    }));

    const cached =
      sentenceTranslations[key] ||
      existingTranslation ||
      getCachedVideoTranslation(sentence);

    if (cached) {

      setSentenceTranslations(prev => ({
        ...prev,
        [key]: cached,
      }));

      setTranslationErrors(prev => ({
        ...prev,
        [key]: '',
      }));

      return;
    }

    if (
      translationLoadingRef.current.has(key)
    ) {
      return;
    }

    translationLoadingRef.current.add(key);

    setTranslationLoading(prev => ({
      ...prev,
      [key]: true,
    }));

    setTranslationErrors(prev => ({
      ...prev,
      [key]: '',
    }));

    try {

      const translated =
        await translateVideoSentence(sentence);

      if (!mountedRef.current) return;

      setSentenceTranslations(prev => ({
        ...prev,
        [key]: translated,
      }));

    } catch (err) {

      if (!mountedRef.current) return;

      setTranslationErrors(prev => ({
        ...prev,
        [key]:
          err instanceof Error
            ? err.message
            : 'Çeviri alınamadı.',
      }));

    } finally {

      translationLoadingRef.current.delete(key);

      if (mountedRef.current) {

        setTranslationLoading(prev => ({
          ...prev,
          [key]: false,
        }));
      }
    }
  };


  // ====================================================
  // GERİ DÖN
  // ====================================================

  const goBack = () => {

    if (fullscreen) {

      setFullscreen(false);

      setControlsVisible(true);

      return;
    }

    player.pause();

    navigation.goBack();
  };


  // ====================================================
  // VİDEO OYNATICISI
  // ====================================================

  const renderVideo = () => (

    <View
      style={
        fullscreen
          ? styles.fullscreenVideo
          : styles.videoContainer
      }
    >

      <VideoView
        player={player}
        style={styles.video}
        nativeControls={false}
        contentFit="contain"
        surfaceType="textureView"
      />

      <Pressable
        style={styles.absoluteFill}
        onPress={() =>
          setControlsVisible(value => !value)
        }
        accessibilityLabel="Video kontrollerini göster veya gizle"
      />

      {status === 'loading' && (

        <View
          pointerEvents="none"
          style={styles.loadingOverlay}
        >

          <ActivityIndicator
            size="large"
            color={YELLOW}
          />

        </View>
      )}

      {controlsVisible && (

        <View
          pointerEvents="box-none"
          style={styles.videoControlsOverlay}
        >

          <View
            pointerEvents="box-none"
            style={styles.centerControls}
          >

            {/* 5 SANİYE GERİ */}

            <TouchableOpacity
              style={styles.skipControl}
              onPress={() => seekRelative(-5)}
              disabled={!isReady}
              accessibilityLabel="5 saniye geri"
            >

              <Ionicons
                name="refresh-outline"
                size={30}
                color="#FFFFFF"
                style={{
                  transform: [
                    { scaleX: -1 },
                  ],
                }}
              />

              <Text style={styles.skipNumber}>
                5
              </Text>

            </TouchableOpacity>


            {/* OYNAT / DURAKLAT */}

            <TouchableOpacity
              style={styles.mainPlayButton}
              onPress={togglePlayback}
              disabled={!isReady}
              accessibilityLabel={
                isPlaying
                  ? 'Duraklat'
                  : 'Oynat'
              }
            >

              <Ionicons
                name={
                  isPlaying
                    ? 'pause'
                    : 'play'
                }
                size={26}
                color="#111111"
              />

            </TouchableOpacity>


            {/* 5 SANİYE İLERİ */}

            <TouchableOpacity
              style={styles.skipControl}
              onPress={() => seekRelative(5)}
              disabled={!isReady}
              accessibilityLabel="5 saniye ileri"
            >

              <Ionicons
                name="refresh-outline"
                size={30}
                color="#FFFFFF"
              />

              <Text style={styles.skipNumber}>
                5
              </Text>

            </TouchableOpacity>

          </View>


          {/* BEYAZ İLERLEME ÇUBUĞU */}

          <View style={styles.videoBottomControls}>

            <Pressable
              style={styles.progressTouchArea}
              onLayout={event =>
                setProgressWidth(
                  event.nativeEvent.layout.width
                )
              }
              onPress={event =>
                seekToPosition(
                  event.nativeEvent.locationX
                )
              }
              accessibilityLabel="Video ilerleme çubuğu"
            >

              <View
                pointerEvents="none"
                style={styles.progressTrack}
              >

                <View
                  style={[
                    styles.progressFill,
                    {
                      width: `${progress}%`,
                    },
                  ]}
                />

                <View
                  style={[
                    styles.progressThumb,
                    {
                      left: `${progress}%`,
                    },
                  ]}
                />

              </View>

            </Pressable>


            <View style={styles.videoBottomRow}>

              <Text style={styles.videoTime}>

                {formatVideoTime(currentTime)}

                {' / '}

                {formatVideoTime(duration)}

              </Text>

              <TouchableOpacity
                onPress={() => {

                  setFullscreen(value => !value);

                  setControlsVisible(true);
                }}
                style={styles.fullscreenButton}
                accessibilityLabel={
                  fullscreen
                    ? 'Tam ekrandan çık'
                    : 'Tam ekran'
                }
              >

                <Ionicons
                  name={
                    fullscreen
                      ? 'contract-outline'
                      : 'expand-outline'
                  }
                  size={22}
                  color="#FFFFFF"
                />

              </TouchableOpacity>

            </View>

          </View>

        </View>

      )}

    </View>
  );


  // ====================================================
  // CÜMLE KARTLARI
  // ====================================================

  const renderSentence = ({
    item,
    index,
  }: {
    item: UniversalVideoSegment;
    index: number;
  }) => {

    const key =
      `${item.start}-${index}`;

    const isActive =
      index === activeSegmentIndex;

    const isSentencePlaying =
      isPlaying &&
      (
        isActive ||
        (
          activeSegmentIndex < 0 &&
          selectedSentence === index
        )
      );

    const words =
      item.words || [];

    const activeWordIndex =
      isActive && isPlaying
        ? findActiveWord(
            words,
            currentTime
          )
        : -1;

    const prepared =
      preparedSentences[index];

    const tokens =
      prepared?.tokens || [];

    const wordMap =
      prepared?.wordMap || {};

    const isTrOpen =
      !!translationOpen[key];

    const isTrLoading =
      !!translationLoading[key];

    const translation =
      sentenceTranslations[key] ||
      item.translation ||
      '';

    const translationError =
      translationErrors[key] || '';

    return (

      <View
        style={[
          styles.sentenceCard,
          isActive &&
          isPlaying &&
            styles.sentenceCardActive,
        ]}
      >

        <View style={styles.sentenceContentRow}>

          <Text
            style={[
              styles.sentenceText,
              {
                fontSize,
                lineHeight: fontSize * 1.6,
              },
            ]}
          >

            {tokens.map((token, wordIndex) => {

              const entry =
                wordMap[wordIndex];

              const cleanWord =
                normalizeVocabularyPhrase(
                  entry?.kelime || token
                );

              const isSaved =
                !!savedWords[cleanWord];

              const isSpoken =
                wordIndex === activeWordIndex;

              return (

                <Text
                  key={`${key}-${wordIndex}`}
                  onPress={() =>
                    handleWordPress(
                      token,
                      item.text,
                      entry
                    )
                  }
                  style={[
                    styles.normalWord,
                    isSaved &&
                      styles.savedWord,
                    isSpoken &&
                      styles.activeWord,
                  ]}
                >

                  {wordIndex > 0 ? ' ' : ''}

                  {token.trim()}

                </Text>
              );
            })}

          </Text>


          {/* CÜMLEDEN OYNAT / DURAKLAT */}

          <TouchableOpacity
            style={[
              styles.sentencePlayButton,
              isSentencePlaying &&
                styles.sentencePlayButtonActive,
              !isReady &&
                styles.disabledButton,
            ]}
            onPress={() =>
              playOriginalSentence(
                item,
                index
              )
            }
            disabled={!isReady}
            activeOpacity={0.75}
            accessibilityLabel={
              isSentencePlaying
                ? 'Videoyu duraklat'
                : 'Bu cümleden oynat'
            }
          >

            <Ionicons
              name={
                isSentencePlaying
                  ? 'pause'
                  : 'play'
              }
              size={19}
              color={YELLOW}
            />

          </TouchableOpacity>

        </View>


        {/* TÜRKÇE ÇEVİRİ */}

        <View style={styles.translationSection}>

          <TouchableOpacity
            style={styles.translationToggle}
            onPress={() =>
              void handleToggleTranslation(
                key,
                item.text,
                item.translation
              )
            }
            activeOpacity={0.75}
          >

            <Ionicons
              name={
                isTrOpen
                  ? 'eye-off-outline'
                  : 'language-outline'
              }
              size={13}
              color={PURPLE}
            />

            <Text
              style={styles.translationToggleText}
            >

              {isTrOpen
                ? 'Türkçe Çeviriyi Gizle'
                : 'Türkçe Çeviri'}

            </Text>

            <Ionicons
              name={
                isTrOpen
                  ? 'chevron-up'
                  : 'chevron-down'
              }
              size={13}
              color={PURPLE}
            />

          </TouchableOpacity>

          {isTrOpen && (

            isTrLoading ? (

              <ActivityIndicator
                size="small"
                color={YELLOW}
                style={styles.translationLoader}
              />

            ) : translationError ? (

              <Text style={styles.translationError}>

                {translationError}

                {'\n'}

                Tekrar denemek için çeviriyi
                kapatıp yeniden aç.

              </Text>

            ) : (

              <Text
                style={[
                  styles.translation,
                  {
                    fontSize: Math.max(
                      12,
                      fontSize - 2
                    ),
                    lineHeight:
                      Math.max(
                        12,
                        fontSize - 2
                      ) * 1.6,
                  },
                ]}
              >

                {translation ||
                  'Çeviri bulunamadı.'}

              </Text>

            )
          )}

        </View>

      </View>
    );
  };


  // ====================================================
  // TAM EKRAN
  // ====================================================

  if (fullscreen) {

    return (

      <View style={styles.fullscreenContainer}>

        <StatusBar hidden />

        {renderVideo()}

      </View>
    );
  }


  // ====================================================
  // YOUTUBE TARZI ANA OKUYUCU
  // ====================================================

  return (

    <ImageBackground
      source={bgSource}
      style={styles.background}
    >

      <LinearGradient
        colors={[
          'rgba(26,11,46,0.6)',
          'rgba(26,11,46,0.9)',
          'rgba(26,11,46,1)',
        ]}
        style={styles.overlay}
      >

        <SafeAreaView style={styles.container}>

          {/* ÜST BAŞLIK */}

          <View style={styles.readerHeader}>

            <TouchableOpacity
              style={styles.backButton}
              onPress={goBack}
              activeOpacity={0.75}
            >

              <Ionicons
                name="arrow-back"
                size={22}
                color="#FFFFFF"
              />

            </TouchableOpacity>

            <Text
              style={styles.readerTitle}
              numberOfLines={1}
            >

              {title}

            </Text>

            <View style={styles.fontControls}>

              <TouchableOpacity
                style={styles.fontButton}
                onPress={() =>
                  setFontSize(value =>
                    Math.max(13, value - 1)
                  )
                }
                accessibilityLabel="Yazıyı küçült"
              >

                <Text style={styles.fontButtonText}>
                  A−
                </Text>

              </TouchableOpacity>

              <TouchableOpacity
                style={styles.fontButton}
                onPress={() =>
                  setFontSize(value =>
                    Math.min(27, value + 1)
                  )
                }
                accessibilityLabel="Yazıyı büyüt"
              >

                <Text style={styles.fontButtonText}>
                  A+
                </Text>

              </TouchableOpacity>

            </View>

          </View>


          {/* YOUTUBE İLE UYUMLU VİDEO ALANI */}

          <View style={styles.videoWrapper}>

            {renderVideo()}

          </View>

          {status === 'error' && (

            <Text style={styles.errorText}>

              {error?.message ||
                'Video oynatılamadı.'}

            </Text>
          )}


          {/* OKUYUCU İPUCU */}

          <View style={styles.readerHint}>

            <Ionicons
              name="hand-left-outline"
              size={17}
              color={YELLOW}
            />

            <Text style={styles.hintText}>

              Cümledeki oynat ikonuna dokunup o
              ana atla · Kelimeye dokunup anlamını gör.

            </Text>

          </View>


          {/* CÜMLELER */}

          <FlatList
            ref={listRef}
            style={styles.list}
            data={segments}
            renderItem={renderSentence}
            extraData={{
              fontSize,
              currentTime,
              activeSegmentIndex,
              selectedSentence,
              isPlaying,
              isReady,
              savedWords,
              translationOpen,
              sentenceTranslations,
              translationLoading,
              translationErrors,
              preparedSentences,
            }}
            keyExtractor={(item, index) =>
              `${item.start}-${index}`
            }
            contentContainerStyle={
              styles.sentenceList
            }
            showsVerticalScrollIndicator={false}
            onScrollToIndexFailed={info => {

              listRef.current?.scrollToOffset({
                offset:
                  info.averageItemLength *
                  info.index,
                animated: true,
              });
            }}
            ListEmptyComponent={

              <View style={styles.emptyState}>

                <Ionicons
                  name="document-text-outline"
                  size={46}
                  color={PURPLE}
                />

                <Text style={styles.emptyTitle}>
                  Henüz konuşma metni yok
                </Text>

              </View>
            }
          />


          {/* MEVCUT SÖZLÜK PANELİ */}

          <WordLookupModal
            visible={!!lookupTarget}
            word={lookupTarget?.word || ''}
            contextSentence={
              lookupTarget?.contextSentence || ''
            }
            initialLevel={
              lookupTarget?.entry?.seviye || 'B2'
            }
            initialTranslation={
              lookupTarget?.entry
                ?.turkce_ceviri || ''
            }
            initialDefinition={
              lookupTarget?.entry
                ?.ingilizce_tanim || ''
            }
            onClose={() =>
              setLookupTarget(null)
            }
            onWordSaved={() => {

              if (lookupTarget?.word) {

                const key =
                  normalizeVocabularyPhrase(
                    lookupTarget.word
                  );

                setSavedWords(prev => ({
                  ...prev,
                  [key]: true,
                }));
              }
            }}
          />

        </SafeAreaView>

      </LinearGradient>

    </ImageBackground>
  );
}


// ======================================================
// EKRAN GİRİŞİ
// ======================================================

export default function UniversalVideoScreen({
  navigation,
  route,
}: Props) {

  const videoData =
    route.params?.videoData;

  const title =
    route.params?.title ||
    'Universal Video';

  if (!videoData?.video_url) {

    return (

      <LinearGradient
        colors={[
          '#160E28',
          '#24163D',
        ]}
        style={styles.background}
      >

        <SafeAreaView style={styles.container}>

          <View style={styles.readerHeader}>

            <TouchableOpacity
              style={styles.backButton}
              onPress={() =>
                navigation.goBack()
              }
            >

              <Ionicons
                name="arrow-back"
                size={24}
                color="#FFFFFF"
              />

            </TouchableOpacity>

            <Text style={styles.readerTitle}>
              Universal Video
            </Text>

          </View>

          <View style={styles.emptyState}>

            <Ionicons
              name="videocam-outline"
              size={52}
              color={PURPLE}
            />

            <Text style={styles.emptyTitle}>
              Video bilgisi bulunamadı
            </Text>

          </View>

        </SafeAreaView>

      </LinearGradient>
    );
  }

  return (

    <VideoReader
      key={videoData.video_url}
      navigation={navigation}
      videoData={videoData}
      title={title}
    />

  );
}


// ======================================================
// YOUTUBE OKUYUCUYLA UYUMLU TASARIM
// ======================================================

const styles = StyleSheet.create({

  background: {
    flex: 1,
    width: '100%',
    height: '100%',
  },

  overlay: {
    flex: 1,
  },

  container: {
    flex: 1,
    paddingTop:
      Platform.OS === 'android'
        ? 36
        : 8,
  },

  readerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 10,
    gap: 10,
  },

  readerTitle: {
    flex: 1,
    color: '#FDF4FF',
    fontSize: 18,
    fontWeight: 'bold',
  },

  backButton: {
    padding: 8,
    backgroundColor:
      'rgba(255,255,255,0.08)',
    borderRadius: 12,
  },

  fontControls: {
    flexDirection: 'row',
    gap: 6,
  },

  fontButton: {
    backgroundColor:
      'rgba(254,240,138,0.14)',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 1,
    borderColor:
      'rgba(254,240,138,0.3)',
  },

  fontButtonText: {
    color: YELLOW,
    fontSize: 13,
    fontWeight: 'bold',
  },


  // VİDEO KONUMU

  videoWrapper: {
    paddingHorizontal: 18,
    marginBottom: 10,
  },

  videoContainer: {
    width: '100%',
    aspectRatio: 16 / 9,
    borderRadius: 15,
    borderWidth: 1,
    borderColor:
      'rgba(45,212,191,0.45)',
    overflow: 'hidden',
    backgroundColor: '#000000',
  },

  video: {
    width: '100%',
    height: '100%',
  },

  absoluteFill: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
  },

  loadingOverlay: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor:
      'rgba(0,0,0,0.25)',
  },

  videoControlsOverlay: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor:
      'rgba(0,0,0,0.20)',
  },

  centerControls: {
    position: 'absolute',
    top: 0,
    bottom: 30,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 30,
  },

  skipControl: {
    width: 42,
    height: 42,
    justifyContent: 'center',
    alignItems: 'center',
  },

  skipNumber: {
    position: 'absolute',
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '800',
    top: 15,
  },

  mainPlayButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },

  videoBottomControls: {
    position: 'absolute',
    bottom: 4,
    left: 12,
    right: 12,
  },

  progressTouchArea: {
    height: 22,
    justifyContent: 'center',
  },

  progressTrack: {
    height: 3,
    borderRadius: 3,
    backgroundColor:
      'rgba(255,255,255,0.42)',
  },

  progressFill: {
    height: 3,
    borderRadius: 3,
    backgroundColor: '#FFFFFF',
  },

  progressThumb: {
    position: 'absolute',
    top: -3,
    width: 9,
    height: 9,
    marginLeft: -4.5,
    borderRadius: 5,
    backgroundColor: '#FFFFFF',
  },

  videoBottomRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },

  videoTime: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },

  fullscreenButton: {
    padding: 5,
  },

  fullscreenContainer: {
    flex: 1,
    backgroundColor: '#000000',
    justifyContent: 'center',
  },

  fullscreenVideo: {
    flex: 1,
    backgroundColor: '#000000',
  },


  // OKUYUCU İPUCU

  readerHint: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 18,
    marginBottom: 12,
    gap: 8,
  },

  hintText: {
    flex: 1,
    color: PURPLE,
    fontSize: 11,
    lineHeight: 17,
    textAlign: 'center',
  },


  // CÜMLE LİSTESİ

  list: {
    flex: 1,
  },

  sentenceList: {
    paddingHorizontal: 18,
    paddingBottom: 30,
    gap: 12,
  },

  sentenceCard: {
    backgroundColor:
      'rgba(25,17,42,0.92)',
    borderRadius: 22,
    padding: 17,
    borderWidth: 1,
    borderColor:
      'rgba(254,240,138,0.24)',
  },

  sentenceCardActive: {
    borderColor:
      'rgba(45,212,191,0.75)',
  },

  sentenceContentRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },

  sentenceText: {
    flex: 1,
    color: '#FDF4FF',
  },

  sentencePlayButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor:
      'rgba(255,255,255,0.08)',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },

  sentencePlayButtonActive: {
    backgroundColor:
      'rgba(254,240,138,0.22)',
  },

  disabledButton: {
    opacity: 0.45,
  },

  normalWord: {
    color: '#FDF4FF',
  },

  savedWord: {
    color: YELLOW,
    fontWeight: '700',
    textDecorationLine: 'underline',
  },

  activeWord: {
    color: TURQUOISE,
    fontWeight: '800',
  },


  // TÜRKÇE ÇEVİRİ

  translationSection: {
    marginTop: 12,
    paddingTop: 9,
    borderTopWidth: 1,
    borderTopColor:
      'rgba(196,181,253,0.16)',
  },

  translationToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 5,
    paddingVertical: 5,
    paddingHorizontal: 9,
    borderRadius: 8,
    backgroundColor:
      'rgba(196,181,253,0.13)',
  },

  translationToggleText: {
    color: PURPLE,
    fontSize: 11,
    fontWeight: '600',
  },

  translationLoader: {
    marginTop: 10,
    alignSelf: 'flex-start',
  },

  translation: {
    color: YELLOW,
    marginTop: 10,
  },

  translationError: {
    color: '#FCA5A5',
    fontSize: 12,
    lineHeight: 19,
    marginTop: 8,
  },

  errorText: {
    color: '#FCA5A5',
    padding: 12,
    fontSize: 13,
  },

  emptyState: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: 36,
    gap: 14,
  },

  emptyTitle: {
    color: '#DDD6FE',
    fontSize: 16,
    textAlign: 'center',
  },

});