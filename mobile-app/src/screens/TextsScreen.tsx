import React, {
  useState,
  useCallback,
  useEffect,
  useMemo,
  useRef,
} from 'react';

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
  Modal,
  TextInput,
  KeyboardAvoidingView,
} from 'react-native';

import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import { createAccountStorage } from '../utils/accountStorage';
import { useFocusEffect } from '@react-navigation/native';
import { loadUniversalVideo, removeUniversalVideoPayload } from '../utils/universalVideoLibrary';

import YoutubePlayer from 'react-native-youtube-iframe';

import WordLookupModal from '../components/WordLookupModal';

import LexifyAlertModal, {
  LexifyAlertVariant,
} from '../components/LexifyAlertModal';

import {
  playNaturalAudio,
  stopNaturalAudio,
  prefetchNaturalAudio,
} from '../utils/audioPlayer';


const YoutubePlayerView = YoutubePlayer as any;

const API_URL = 'http://192.168.1.107:8000';

const bgSource = require('../../assets/login-bg.jpeg');

const DOT_TOKEN = '\uE000';
const SPLIT_MARKER = '\uE001';

const SYNC_LEAD_SEC = 0.38;

const TEXTS_STORAGE_KEY = 'savedTexts';

const LIBRARY_STORAGE_KEY = 'lexify_text_library_v1';

const YOUTUBE_WEBVIEW_STYLE = {
  opacity: 0.99,
};

const YOUTUBE_INITIAL_PARAMS = {
  controls: true,
  modestbranding: true,
  rel: false,
};


// ======================================================
// MEVCUT YOUTUBE OYNATICI SİSTEMİ
// ======================================================

function buildPlayerPatchScript(
  fallbackVideoId: string
): string {
  const safeId = JSON.stringify(
    fallbackVideoId || ''
  );

  return `
    (function() {
      var fallbackVideoId = ${safeId};
      var attempts = 0;

      function patchPlayer() {
        attempts += 1;
        var p = null;

        try {
          if (typeof player !== 'undefined' && player) {
            p = player;
          } else if (window.player) {
            p = window.player;
          }
        } catch (e) {}

        if (
          !p ||
          typeof p.seekTo !== 'function' ||
          typeof p.loadVideoById !== 'function'
        ) {
          if (attempts < 80) {
            setTimeout(patchPlayer, 150);
          }
          return;
        }

        if (p.__lexifyPatched) return;

        p.__lexifyPatched = true;

        var origSeekTo = p.seekTo.bind(p);

        var origPlayVideo = p.playVideo
          ? p.playVideo.bind(p)
          : null;

        var origLoadVideoById =
          p.loadVideoById.bind(p);

        p.seekTo = function(sec, allowSeekAhead) {
          var target = Number(sec);

          if (isNaN(target) || target < 0) {
            target = 0;
          }

          var st = -1;

          try {
            st = p.getPlayerState();
          } catch (e) {}

          if (st === 2 || st === 0 || st === 5) {
            var vid = fallbackVideoId;

            try {
              var vd = p.getVideoData
                ? p.getVideoData()
                : null;

              if (vd && vd.video_id) {
                vid = vd.video_id;
              }
            } catch (e) {}

            if (vid) {
              try {
                origLoadVideoById({
                  videoId: vid,
                  startSeconds: target
                });

                setTimeout(function() {
                  try {
                    var afterSt = p.getPlayerState();

                    if (
                      (afterSt === 2 || afterSt === 5) &&
                      origPlayVideo
                    ) {
                      origPlayVideo();
                    }
                  } catch (e) {}
                }, 350);

                return;
              } catch (e) {}
            }
          }

          origSeekTo(
            target,
            allowSeekAhead !== false
          );

          if (st !== 1 && origPlayVideo) {
            try {
              origPlayVideo();
            } catch (e) {}
          }
        };
      }

      patchPlayer();
    })();

    true;
  `;
}


const MemoYoutubePlayer = React.memo(
  ({
    playerRef,
    videoId,
    play,
    onChangeState,
  }: {
    playerRef: any;
    videoId: string;
    play: boolean;
    onChangeState: (state: string) => void;
  }) => {
    const webViewProps = useMemo(
      () => ({
        mediaPlaybackRequiresUserAction: false,
        allowsInlineMediaPlayback: true,
        sharedCookiesEnabled: true,
        thirdPartyCookiesEnabled: true,
        injectedJavaScript:
          buildPlayerPatchScript(videoId),
      }),
      [videoId]
    );

    return (
      <YoutubePlayerView
        ref={playerRef}
        height={202}
        play={play}
        videoId={videoId}
        forceAndroidAutoplay={true}
        webViewProps={webViewProps}
        webViewStyle={YOUTUBE_WEBVIEW_STYLE}
        initialPlayerParams={YOUTUBE_INITIAL_PARAMS}
        onChangeState={onChangeState}
      />
    );
  }
);


// ======================================================
// VERİ TİPLERİ
// ======================================================

interface TranscriptSegment {
  text: string;
  start: number;
  end: number;
}


interface SavedText {
  id: string;
  title: string;
  content: string;
  type: 'text' | 'link';
  date: string;
  videoId?: string | null;
  segments?: TranscriptSegment[];
  sourceType?: string;
  sourceUrl?: string;
  universalVideoKey?: string;
}


interface TextFolder {
  id: string;
  name: string;
  createdAt: string;
}


interface TextOrganization {
  customTitle?: string;
  folderId?: string | null;
}


interface LibraryData {
  folders: TextFolder[];
  organization: Record<string, TextOrganization>;
}


type LibraryDialog =
  | {
      kind: 'createFolder';
    }
  | {
      kind: 'renameFolder';
      folderId: string;
    }
  | {
      kind: 'renameText';
      textId: string;
    }
  | {
      kind: 'textMenu';
      textId: string;
    }
  | {
      kind: 'folderMenu';
      folderId: string;
    }
  | {
      kind: 'moveText';
      textId: string;
    }
  | null;


interface WordTiming {
  start: number;
  end: number;
}


interface SentenceTiming {
  start: number | null;
  end: number | null;
  wordTimings: Record<number, WordTiming>;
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


// ======================================================
// KÜTÜPHANE YARDIMCI FONKSİYONLARI
// ======================================================

function createEmptyLibrary(): LibraryData {
  return {
    folders: [],
    organization: {},
  };
}


function createLibraryId(prefix: string): string {
  return (
    `${prefix}-${Date.now()}-` +
    Math.random().toString(36).slice(2, 10)
  );
}


function parseLibraryData(
  raw: string | null
): LibraryData {
  if (!raw) {
    return createEmptyLibrary();
  }

  const parsed = JSON.parse(raw);

  const folders: TextFolder[] = Array.isArray(
    parsed?.folders
  )
    ? parsed.folders.filter(
        (folder: any) =>
          folder &&
          typeof folder.id === 'string' &&
          typeof folder.name === 'string'
      )
    : [];

  const organization =
    parsed?.organization &&
    typeof parsed.organization === 'object' &&
    !Array.isArray(parsed.organization)
      ? parsed.organization
      : {};

  return {
    folders,
    organization,
  };
}


function parseSavedTexts(
  raw: string | null
): SavedText[] {
  if (!raw) {
    return [];
  }

  const parsed = JSON.parse(raw);

  if (!Array.isArray(parsed)) {
    throw new Error(
      'Kayıtlı metin verisi geçersiz.'
    );
  }

  return parsed;
}


function getTextDisplayName(
  item: SavedText,
  library: LibraryData
): string {
  const customTitle =
    library.organization[item.id]?.customTitle;

  if (
    typeof customTitle === 'string' &&
    customTitle.trim()
  ) {
    return customTitle.trim();
  }

  if (item.title?.trim()) {
    return item.title.trim();
  }

  return item.videoId
    ? 'YouTube Metni'
    : 'İsimsiz Metin';
}


function getTextFolderId(
  textId: string,
  library: LibraryData
): string | null {
  const folderId =
    library.organization[textId]?.folderId;

  if (!folderId) {
    return null;
  }

  const exists = library.folders.some(
    (folder) => folder.id === folderId
  );

  return exists ? folderId : null;
}


// ======================================================
// MEVCUT CÜMLE BÖLME SİSTEMİ
// ======================================================

function splitIntoSentences(
  text: string
): string[] {
  const normalized = (text || '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!normalized) {
    return [];
  }

  const protectedText = normalized
    .replace(
      /\b(a\.m|p\.m|e\.g|i\.e|ph\.d)\./gi,
      (m) => m.replace(/\./g, DOT_TOKEN)
    )
    .replace(
      /\b(u\.s|u\.k|u\.n)\.(?=\s+[a-z0-9])/gi,
      (m) => m.replace(/\./g, DOT_TOKEN)
    )
    .replace(
      /\b(mr|mrs|ms|dr|prof|sr|jr|st|vs|etc|inc|ltd|co|fig|no|approx)\./gi,
      (m) => m.replace(/\./g, DOT_TOKEN)
    )
    .replace(
      /(\d)\.(\d)/g,
      `$1${DOT_TOKEN}$2`
    );

  const marked = protectedText.replace(
    /([.!?]+["”’'\)\]]*)\s+/g,
    `$1${SPLIT_MARKER}`
  );

  return marked
    .split(SPLIT_MARKER)
    .map((s) =>
      s
        .replace(
          new RegExp(DOT_TOKEN, 'g'),
          '.'
        )
        .trim()
    )
    .filter(Boolean);
}


// ======================================================
// MEVCUT YOUTUBE KELİME ZAMANLAMALARI
// ======================================================

function distributeWordTimings(
  sentence: string,
  startSec: number,
  endSec: number
): Record<number, WordTiming> {
  const tokens = sentence.split(/(\s+)/);

  const wordEntries: {
    tIdx: number;
    weight: number;
  }[] = [];

  tokens.forEach((tok, tIdx) => {
    if (/^\s+$/.test(tok)) {
      return;
    }

    const cleaned = tok.replace(
      /[^a-zA-Z0-9']/g,
      ''
    );

    if (!cleaned) {
      return;
    }

    wordEntries.push({
      tIdx,
      weight:
        Math.max(
          1.8,
          Math.pow(cleaned.length, 0.85)
        ) + 0.6,
    });
  });

  const totalWeight = wordEntries.reduce(
    (acc, item) => acc + item.weight,
    0
  );

  const totalDur = Math.max(
    0.35,
    endSec - startSec
  );

  const map: Record<number, WordTiming> = {};

  let cur = startSec;

  wordEntries.forEach((entry) => {
    const dur =
      (
        entry.weight /
        Math.max(totalWeight, 1)
      ) * totalDur;

    map[entry.tIdx] = {
      start: cur,
      end: cur + dur,
    };

    cur += dur;
  });

  return map;
}


function buildSentenceTimings(
  sentences: string[],
  segments?: TranscriptSegment[]
): SentenceTiming[] {
  if (
    !sentences.length ||
    !segments ||
    segments.length === 0
  ) {
    return sentences.map(() => ({
      start: null,
      end: null,
      wordTimings: {},
    }));
  }

  const clampedSegments = segments.map(
    (seg, idx) => {
      const segStart =
        Number(seg.start) || 0;

      const rawEnd = Math.max(
        segStart + 0.18,
        Number(seg.end) || segStart + 1
      );

      let segEnd = rawEnd;

      if (idx + 1 < segments.length) {
        const nextStart =
          Number(segments[idx + 1].start) ||
          0;

        if (nextStart > segStart + 0.05) {
          segEnd = Math.min(
            rawEnd,
            nextStart
          );
        }
      }

      return {
        text: seg.text || '',
        start: segStart,
        end: Math.max(
          segStart + 0.12,
          segEnd
        ),
      };
    }
  );

  const flatTokens: {
    tok: string;
    segIdx: number;
    wStart: number;
    wEnd: number;
  }[] = [];

  clampedSegments.forEach((seg, idx) => {
    const rawText = seg.text || '';

    const segWords =
      rawText
        .toLowerCase()
        .match(/[a-z0-9']+/g) || [];

    if (!segWords.length) {
      return;
    }

    const rawSegDur = Math.max(
      0.15,
      seg.end - seg.start
    );

    const totalChars = segWords.reduce(
      (sum, w) => sum + w.length,
      0
    );

    const punctCount = (
      rawText.match(/[,.;:!?]/g) || []
    ).length;

    const estimatedSpeechDur = Math.max(
      0.42,
      totalChars / 16.0 +
        segWords.length * 0.05 +
        punctCount * 0.14
    );

    const effectiveDur = Math.min(
      rawSegDur,
      estimatedSpeechDur
    );

    const weights = segWords.map(
      (w) =>
        Math.max(
          1.8,
          Math.pow(w.length, 0.85)
        ) + 0.6
    );

    const totalW = weights.reduce(
      (a, b) => a + b,
      0
    );

    let tCursor = seg.start;

    segWords.forEach((tok, wIdx) => {
      const wDur =
        (
          weights[wIdx] /
          Math.max(totalW, 1)
        ) * effectiveDur;

      flatTokens.push({
        tok,
        segIdx: idx,
        wStart: tCursor,
        wEnd: tCursor + wDur,
      });

      tCursor += wDur;
    });
  });

  if (flatTokens.length === 0) {
    return sentences.map(() => ({
      start: null,
      end: null,
      wordTimings: {},
    }));
  }

  const wordsOnly = flatTokens.map(
    (x) => x.tok
  );

  const m = wordsOnly.length;

  let cursor = 0;

  return sentences.map((sentence) => {
    const tokens = sentence.split(/(\s+)/);

    const tokenSubwords: {
      tIdx: number;
      subwords: string[];
    }[] = [];

    const targetTokens: string[] = [];

    tokens.forEach((tok, tIdx) => {
      if (/^\s+$/.test(tok)) {
        return;
      }

      const subwords =
        tok
          .toLowerCase()
          .match(/[a-z0-9']+/g) || [];

      if (subwords.length > 0) {
        tokenSubwords.push({
          tIdx,
          subwords,
        });

        subwords.forEach((sw) =>
          targetTokens.push(sw)
        );
      }
    });

    const n = targetTokens.length;

    if (n === 0) {
      return {
        start: null,
        end: null,
        wordTimings: {},
      };
    }

    const searchFrom = Math.max(
      0,
      cursor - 4
    );

    const searchLimit = Math.min(
      m,
      cursor + 160
    );

    for (
      let i = searchFrom;
      i <= searchLimit - n;
      i++
    ) {
      let matched = true;

      for (let j = 0; j < n; j++) {
        if (
          wordsOnly[i + j] !==
          targetTokens[j]
        ) {
          matched = false;
          break;
        }
      }

      if (matched) {
        const wordTimings: Record<
          number,
          WordTiming
        > = {};

        let subOffset = 0;

        tokenSubwords.forEach(
          ({ tIdx, subwords }) => {
            const firstFlat =
              flatTokens[i + subOffset];

            const lastFlat =
              flatTokens[
                i +
                  subOffset +
                  subwords.length -
                  1
              ];

            wordTimings[tIdx] = {
              start: firstFlat.wStart,
              end: lastFlat.wEnd,
            };

            subOffset += subwords.length;
          }
        );

        const startSec =
          flatTokens[i].wStart;

        const endSec =
          flatTokens[i + n - 1].wEnd;

        cursor = i + n;

        return {
          start: startSec,
          end: endSec,
          wordTimings,
        };
      }
    }

    const targetSet = new Set(
      targetTokens
    );

    let bestScore = 0;

    let bestRange:
      | [number, number]
      | null = null;

    const win = Math.min(
      n,
      m - searchFrom
    );

    if (win > 0) {
      for (
        let i = searchFrom;
        i <= Math.min(m, searchLimit) - win;
        i++
      ) {
        const windowSet = new Set(
          wordsOnly.slice(i, i + win)
        );

        let common = 0;

        targetSet.forEach((t) => {
          if (windowSet.has(t)) {
            common++;
          }
        });

        const score =
          common /
          Math.max(targetSet.size, 1);

        if (score > bestScore) {
          bestScore = score;

          bestRange = [
            i,
            i + win - 1,
          ];
        }
      }
    }

    if (
      bestRange &&
      bestScore >= 0.65
    ) {
      const startSec =
        flatTokens[bestRange[0]].wStart;

      const endSec =
        flatTokens[bestRange[1]].wEnd;

      cursor = bestRange[1] + 1;

      return {
        start: startSec,
        end: endSec,

        wordTimings: distributeWordTimings(
          sentence,
          startSec,
          endSec
        ),
      };
    }

    return {
      start: null,
      end: null,
      wordTimings: {},
    };
  });
}


function findPositionForTime(
  t: number,
  sentenceTimings: SentenceTiming[]
): {
  sentIdx: number;
  wordIdx: number;
} {
  let foundSentIdx = -1;

  for (
    let i = 0;
    i < sentenceTimings.length;
    i++
  ) {
    const item = sentenceTimings[i];

    if (
      item.start == null ||
      item.end == null
    ) {
      continue;
    }

    if (t >= item.start) {
      foundSentIdx = i;
    } else {
      break;
    }
  }

  let foundWordIdx = -1;

  if (foundSentIdx >= 0) {
    const wtMap =
      sentenceTimings[foundSentIdx]
        .wordTimings;

    const entries = Object.entries(
      wtMap
    ).sort(
      (a, b) =>
        Number(a[0]) - Number(b[0])
    );

    for (
      let k = 0;
      k < entries.length;
      k++
    ) {
      const tIdx = Number(
        entries[k][0]
      );

      const wt = entries[k][1];

      if (t >= wt.start) {
        foundWordIdx = tIdx;
      } else {
        break;
      }
    }

    if (
      foundWordIdx === -1 &&
      entries.length > 0
    ) {
      foundWordIdx = Number(
        entries[0][0]
      );
    }
  }

  return {
    sentIdx: foundSentIdx,
    wordIdx: foundWordIdx,
  };
}


// ======================================================
// ANA EKRAN
// ======================================================

export default function TextsScreen({ navigation }: any) {
  const AsyncStorage = React.useMemo(() => createAccountStorage(), []);

  const [texts, setTexts] =
    useState<SavedText[]>([]);

  const [savedWordsMap, setSavedWordsMap] =
    useState<Record<string, any>>({});

  const [selectedText, setSelectedText] =
    useState<SavedText | null>(null);

  const [fontSize, setFontSize] =
    useState(17);


  // KÜTÜPHANE VE KLASÖR DURUMLARI

  const [library, setLibrary] =
    useState<LibraryData>(
      createEmptyLibrary
    );

  const libraryRef = useRef<LibraryData>(
    createEmptyLibrary()
  );

  const [libraryReady, setLibraryReady] =
    useState(false);

  const [libraryBusy, setLibraryBusy] =
    useState(false);

  const libraryLockRef =
    useRef(false);

  const [activeFolderId, setActiveFolderId] =
    useState<string | null>(null);

  const [libraryDialog, setLibraryDialog] =
    useState<LibraryDialog>(null);

  const [dialogInput, setDialogInput] =
    useState('');

  const [dialogError, setDialogError] =
    useState('');


  // YENİ METİN EKLEME

  const [showAddModal, setShowAddModal] =
    useState(false);

  const [newTitle, setNewTitle] =
    useState('');

  const [newContent, setNewContent] =
    useState('');

  const [addTextError, setAddTextError] =
    useState('');


  // ÖZEL LEXIFY UYARI MODALI

  const [alertState, setAlertState] =
    useState<CustomAlertState>({
      visible: false,
      title: '',
      message: '',
      onConfirm: () => {},
    });

  const closeAlert = useCallback(() => {
    setAlertState((prev) => ({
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


  // MEVCUT CÜMLE ÇEVİRİ VE SES DURUMLARI

  const [
    sentenceTranslations,
    setSentenceTranslations,
  ] = useState<Record<string, string>>({});

  const [
    openSentenceKeys,
    setOpenSentenceKeys,
  ] = useState<Record<string, boolean>>({});

  const [
    loadingSentenceKeys,
    setLoadingSentenceKeys,
  ] = useState<Record<string, boolean>>({});

  const [
    playingSentenceKey,
    setPlayingSentenceKey,
  ] = useState<string | null>(null);


  // MEVCUT YOUTUBE DURUMLARI

  const playerRef = useRef<any>(null);

  const scrollViewRef = useRef<any>(null);

  const sentenceYMap = useRef<
    Record<number, number>
  >({});

  const syncAnchorRef = useRef<{
    videoTime: number;
    wallMs: number;
  }>({
    videoTime: 0,
    wallMs: 0,
  });

  const ytPlayPropRef =
    useRef(false);

  const isVideoAdvancingRef =
    useRef(false);

  const manualPauseUntilRef =
    useRef(0);

  const seekGraceUntilRef =
    useRef(0);

  const pendingSeekTargetRef =
    useRef<number | null>(null);

  const lastPolledTimeRef =
    useRef(0);

  const stalePollCountRef =
    useRef(0);

  const [ytPlayProp, setYtPlayProp] =
    useState(false);

  const [
    isVideoAdvancing,
    setIsVideoAdvancing,
  ] = useState(false);

  const [
    activeSentenceIdx,
    setActiveSentenceIdx,
  ] = useState<number>(-1);

  const [
    activeWordTokenIdx,
    setActiveWordTokenIdx,
  ] = useState<number>(-1);


  const setYtPlayPropSafe = useCallback(
    (next: boolean) => {
      ytPlayPropRef.current = next;

      setYtPlayProp(next);
    },
    []
  );


  const setVideoAdvancingSafe =
    useCallback(
      (next: boolean) => {
        isVideoAdvancingRef.current =
          next;

        setIsVideoAdvancing(next);
      },
      []
    );


  // MEVCUT KELİME ANLAMI MODALI

  const [lookupTarget, setLookupTarget] =
    useState<{
      word: string;
      contextSentence: string;
      level?: string;
      translation?: string;
      definition?: string;
    } | null>(null);


  const isYouTubeText =
    !!selectedText?.videoId;


  const sentences = useMemo(
    () =>
      splitIntoSentences(
        selectedText?.content || ''
      ),
    [selectedText?.content]
  );


  const sentenceTimings = useMemo(
    () =>
      buildSentenceTimings(
        sentences,
        selectedText?.segments
      ),
    [
      sentences,
      selectedText?.segments,
    ]
  );


  // KÜTÜPHANE GÖRÜNÜMLERİ

  const activeFolder = useMemo(
    () =>
      library.folders.find(
        (folder) =>
          folder.id === activeFolderId
      ) || null,
    [library.folders, activeFolderId]
  );


  const visibleTexts = useMemo(
    () =>
      texts.filter(
        (item) =>
          getTextFolderId(
            item.id,
            library
          ) === (
            activeFolder?.id || null
          )
      ),
    [
      texts,
      library,
      activeFolder,
    ]
  );


  const folderCounts = useMemo(() => {
    const counts: Record<string, number> =
      {};

    texts.forEach((item) => {
      const folderId = getTextFolderId(
        item.id,
        library
      );

      if (folderId) {
        counts[folderId] =
          (counts[folderId] || 0) + 1;
      }
    });

    return counts;
  }, [texts, library]);


  const dialogText = useMemo(() => {
    if (
      !libraryDialog ||
      !('textId' in libraryDialog)
    ) {
      return null;
    }

    return (
      texts.find(
        (item) =>
          item.id === libraryDialog.textId
      ) || null
    );
  }, [libraryDialog, texts]);


  const dialogFolder = useMemo(() => {
    if (
      !libraryDialog ||
      !('folderId' in libraryDialog)
    ) {
      return null;
    }

    return (
      library.folders.find(
        (folder) =>
          folder.id === libraryDialog.folderId
      ) || null
    );
  }, [libraryDialog, library.folders]);


  // ====================================================
  // MEVCUT YOUTUBE STATE TAKİBİ
  // ====================================================

  const handlePlayerStateChange =
    useCallback(
      (state: string) => {
        if (state === 'playing') {
          if (
            Date.now() <
            manualPauseUntilRef.current
          ) {
            return;
          }

          setYtPlayPropSafe(true);

          playerRef.current
            ?.getCurrentTime?.()
            .then((t: number) => {
              if (
                typeof t !== 'number' ||
                Number.isNaN(t)
              ) {
                return;
              }

              const pendingTarget =
                pendingSeekTargetRef.current;

              if (
                pendingTarget !== null &&
                Math.abs(
                  t - pendingTarget
                ) > 2.5
              ) {
                playerRef.current?.seekTo?.(
                  pendingTarget,
                  true
                );

                return;
              }

              pendingSeekTargetRef.current =
                null;

              seekGraceUntilRef.current = 0;

              stalePollCountRef.current = 0;

              lastPolledTimeRef.current = t;

              syncAnchorRef.current = {
                videoTime: t,
                wallMs: Date.now(),
              };

              setVideoAdvancingSafe(true);
            })
            .catch(() => {});

        } else if (
          state === 'paused' ||
          state === 'ended' ||
          state === 'cued' ||
          state === 'unstarted'
        ) {
          setVideoAdvancingSafe(false);

          stalePollCountRef.current = 0;

          if (
            Date.now() >=
            seekGraceUntilRef.current
          ) {
            setYtPlayPropSafe(false);
          }

        } else if (state === 'buffering') {
          setVideoAdvancingSafe(false);
        }
      },
      [
        setYtPlayPropSafe,
        setVideoAdvancingSafe,
      ]
    );


  // ====================================================
  // KAYITLI VERİLERİ YÜKLE
  // ====================================================

  const loadData = async () => {
    try {
      const stored =
        await AsyncStorage.multiGet([
          TEXTS_STORAGE_KEY,
          LIBRARY_STORAGE_KEY,
        ]);

      const rawTexts =
        stored.find(
          ([key]) =>
            key === TEXTS_STORAGE_KEY
        )?.[1] || null;

      const rawLibrary =
        stored.find(
          ([key]) =>
            key === LIBRARY_STORAGE_KEY
        )?.[1] || null;

      const loadedTexts =
        parseSavedTexts(rawTexts);

      const loadedLibrary =
        parseLibraryData(rawLibrary);

      if (!libraryLockRef.current) {
        setTexts(loadedTexts);

        libraryRef.current =
          loadedLibrary;

        setLibrary(loadedLibrary);

        setActiveFolderId((current) => {
          if (!current) {
            return null;
          }

          const exists =
            loadedLibrary.folders.some(
              (folder) =>
                folder.id === current
            );

          return exists ? current : null;
        });
      }

      setLibraryReady(true);

    } catch (error) {
      console.log(
        '[Lexify Library] Yükleme hatası:',
        error
      );

      setLibraryReady(false);

      showAlert({
        title: 'Kütüphane Yüklenemedi',
        message:
          'Kayıtlı metinler okunamadı. Metinlerin silinmedi. Lütfen ekranı yeniden açmayı dene.',
        variant: 'danger',
        icon: 'folder-outline',
        confirmText: 'Tamam',
        onConfirm: () => {},
      });
    }

    // Mevcut sözlük kelimelerini yükle.

    try {
      const token =
        await AsyncStorage.getItem(
          'userToken'
        );

      if (token) {
        const res = await fetch(
          `${API_URL}/api/contextual-words/`,
          {
            headers: {
              Authorization:
                `Bearer ${token}`,
            },
          }
        );

        if (res.ok) {
          const data = await res.json();

          const map: Record<
            string,
            any
          > = {};

          data.forEach((item: any) => {
            map[item.word.toLowerCase()] =
              item;
          });

          setSavedWordsMap(map);
        }
      }
    } catch {
      // Mevcut davranış korunur.
    }
  };


  useFocusEffect(
    useCallback(() => {
      loadData();

      return () => {
        setVideoAdvancingSafe(false);

        setYtPlayPropSafe(false);

        stopNaturalAudio();
      };
    }, [
      setVideoAdvancingSafe,
      setYtPlayPropSafe,
    ])
  );


  // ====================================================
  // MEVCUT ÇEVİRİ VE SES ÖN HAZIRLIĞI
  // ====================================================

  useEffect(() => {
    sentenceYMap.current = {};

    syncAnchorRef.current = {
      videoTime: 0,
      wallMs: 0,
    };

    lastPolledTimeRef.current = 0;

    stalePollCountRef.current = 0;

    manualPauseUntilRef.current = 0;

    seekGraceUntilRef.current = 0;

    pendingSeekTargetRef.current = null;

    setVideoAdvancingSafe(false);

    setYtPlayPropSafe(false);

    setActiveSentenceIdx(-1);

    setActiveWordTokenIdx(-1);

    if (!selectedText) {
      return;
    }

    let cancelled = false;

    const allSentences =
      splitIntoSentences(
        selectedText.content
      );

    (async () => {
      try {
        const token =
          await AsyncStorage.getItem(
            'userToken'
          );

        if (
          token &&
          allSentences.length > 0
        ) {
          const chunkSize = 40;

          for (
            let offset = 0;
            offset < allSentences.length;
            offset += chunkSize
          ) {
            if (cancelled) {
              break;
            }

            const chunk =
              allSentences.slice(
                offset,
                offset + chunkSize
              );

            const res = await fetch(
              `${API_URL}/api/word-lookup/`,
              {
                method: 'POST',

                headers: {
                  'Content-Type':
                    'application/json',

                  Authorization:
                    `Bearer ${token}`,
                },

                body: JSON.stringify({
                  sentences: chunk,
                  mode: 'translate_batch',
                }),
              }
            );

            if (
              res.ok &&
              !cancelled
            ) {
              const data =
                await res.json();

              const trMap =
                data.translations || {};

              setSentenceTranslations(
                (prev) => {
                  const next = {
                    ...prev,
                  };

                  chunk.forEach(
                    (s, localIdx) => {
                      const key =
                        `${selectedText.id}-` +
                        `${offset + localIdx}`;

                      if (trMap[s]) {
                        next[key] =
                          trMap[s];
                      }
                    }
                  );

                  return next;
                }
              );
            }
          }
        }
      } catch {
        // Sessiz geç.
      }

      // Mevcut doğal seslendirme korunur.

      if (!selectedText.videoId) {
        for (
          const sentence of
          allSentences.slice(0, 5)
        ) {
          if (cancelled) {
            break;
          }

          await prefetchNaturalAudio({
            text: sentence,
            accent: 'en-US',
          });
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    selectedText,
    setVideoAdvancingSafe,
    setYtPlayPropSafe,
  ]);


  // ====================================================
  // MEVCUT YOUTUBE GERÇEK ZAMAN SENKRONİZASYONU
  // ====================================================

  useEffect(() => {
    if (!isYouTubeText) {
      return;
    }

    const syncTimer = setInterval(
      async () => {
        try {
          const reqStart =
            Date.now();

          const t =
            await playerRef.current
              ?.getCurrentTime?.();

          const rttSec =
            (Date.now() - reqStart) /
            2000;

          if (
            typeof t !== 'number' ||
            Number.isNaN(t)
          ) {
            return;
          }

          const pendingTarget =
            pendingSeekTargetRef.current;

          if (pendingTarget !== null) {
            if (
              Math.abs(
                t - pendingTarget
              ) <= 2.5
            ) {
              const prevT =
                lastPolledTimeRef.current;

              const movedForward =
                t > prevT + 0.04 &&
                t - prevT < 3.0;

              lastPolledTimeRef.current =
                t;

              if (movedForward) {
                pendingSeekTargetRef.current =
                  null;

                seekGraceUntilRef.current =
                  0;

                stalePollCountRef.current =
                  0;

                syncAnchorRef.current = {
                  videoTime: t + rttSec,
                  wallMs: Date.now(),
                };

                setVideoAdvancingSafe(true);

                setYtPlayPropSafe(true);
              }

              return;
            }

            if (
              Date.now() >
              seekGraceUntilRef.current
            ) {
              pendingSeekTargetRef.current =
                null;
            } else {
              return;
            }
          }

          const prevT =
            lastPolledTimeRef.current;

          const delta = t - prevT;

          lastPolledTimeRef.current = t;

          if (
            delta > 0.03 &&
            delta < 3.0
          ) {
            stalePollCountRef.current = 0;

            syncAnchorRef.current = {
              videoTime: t + rttSec,
              wallMs: Date.now(),
            };

            if (
              !isVideoAdvancingRef.current &&
              Date.now() >=
                manualPauseUntilRef.current
            ) {
              setVideoAdvancingSafe(true);

              setYtPlayPropSafe(true);
            }

          } else if (
            Math.abs(delta) >= 3.0
          ) {
            stalePollCountRef.current = 0;

            syncAnchorRef.current = {
              videoTime: t,
              wallMs: Date.now(),
            };

            if (
              isVideoAdvancingRef.current
            ) {
              const pos =
                findPositionForTime(
                  t + SYNC_LEAD_SEC,
                  sentenceTimings
                );

              setActiveSentenceIdx(
                pos.sentIdx
              );

              setActiveWordTokenIdx(
                pos.wordIdx
              );
            }

          } else {
            stalePollCountRef.current += 1;

            if (
              stalePollCountRef.current >= 2 &&
              isVideoAdvancingRef.current
            ) {
              setVideoAdvancingSafe(false);
            }

            if (
              stalePollCountRef.current >= 4 &&
              ytPlayPropRef.current &&
              Date.now() >=
                seekGraceUntilRef.current
            ) {
              setYtPlayPropSafe(false);
            }
          }
        } catch {
          // Sessiz geç.
        }
      },
      300
    );

    return () =>
      clearInterval(syncTimer);

  }, [
    isYouTubeText,
    sentenceTimings,
    setVideoAdvancingSafe,
    setYtPlayPropSafe,
  ]);


  useEffect(() => {
    if (
      !isYouTubeText ||
      !isVideoAdvancing
    ) {
      return;
    }

    const tickTimer = setInterval(() => {
      const anchor =
        syncAnchorRef.current;

      if (anchor.wallMs === 0) {
        return;
      }

      const elapsed = Math.min(
        0.42,

        Math.max(
          0,
          (
            Date.now() -
            anchor.wallMs
          ) / 1000
        )
      );

      const t =
        anchor.videoTime +
        elapsed +
        SYNC_LEAD_SEC;

      const {
        sentIdx,
        wordIdx,
      } = findPositionForTime(
        t,
        sentenceTimings
      );

      setActiveSentenceIdx(
        (prev) =>
          prev !== sentIdx
            ? sentIdx
            : prev
      );

      setActiveWordTokenIdx(
        (prev) =>
          prev !== wordIdx
            ? wordIdx
            : prev
      );
    }, 60);

    return () =>
      clearInterval(tickTimer);

  }, [
    isYouTubeText,
    isVideoAdvancing,
    sentenceTimings,
  ]);


  // MEVCUT OTOMATİK KAYDIRMA

  useEffect(() => {
    if (
      !isYouTubeText ||
      !isVideoAdvancing ||
      activeSentenceIdx < 0
    ) {
      return;
    }

    const targetY =
      sentenceYMap.current[
        activeSentenceIdx
      ];

    if (typeof targetY === 'number') {
      scrollViewRef.current
        ?.scrollTo?.({
          y: Math.max(
            0,
            targetY - 14
          ),
          animated: true,
        });
    }
  }, [
    activeSentenceIdx,
    isVideoAdvancing,
    isYouTubeText,
  ]);


  // ====================================================
  // KÜTÜPHANE KAYDETME VE MODAL İŞLEMLERİ
  // ====================================================

  const closeLibraryDialog = () => {
    if (libraryLockRef.current) {
      return;
    }

    setLibraryDialog(null);

    setDialogInput('');

    setDialogError('');
  };


  const openCreateFolder = () => {
    if (
      !libraryReady ||
      libraryLockRef.current
    ) {
      return;
    }

    setDialogInput('');

    setDialogError('');

    setLibraryDialog({
      kind: 'createFolder',
    });
  };


  const openTextMenu = (
    textId: string
  ) => {
    if (libraryLockRef.current) {
      return;
    }

    setDialogError('');

    setLibraryDialog({
      kind: 'textMenu',
      textId,
    });
  };


  const openFolderMenu = (
    folderId: string
  ) => {
    if (libraryLockRef.current) {
      return;
    }

    setDialogError('');

    setLibraryDialog({
      kind: 'folderMenu',
      folderId,
    });
  };


  const openRenameText = (
    item: SavedText
  ) => {
    setDialogInput(
      getTextDisplayName(
        item,
        libraryRef.current
      )
    );

    setDialogError('');

    setLibraryDialog({
      kind: 'renameText',
      textId: item.id,
    });
  };


  const openRenameFolder = (
    folder: TextFolder
  ) => {
    setDialogInput(folder.name);

    setDialogError('');

    setLibraryDialog({
      kind: 'renameFolder',
      folderId: folder.id,
    });
  };


  const openMoveText = (
    textId: string
  ) => {
    setDialogError('');

    setLibraryDialog({
      kind: 'moveText',
      textId,
    });
  };


  const persistLibrary = async (
    next: LibraryData
  ) => {
    await AsyncStorage.setItem(
      LIBRARY_STORAGE_KEY,
      JSON.stringify(next)
    );

    libraryRef.current = next;

    setLibrary(next);
  };


  const runLibraryMutation = async (
    operation: () => Promise<void>,
    onError?: (message: string) => void
  ) => {
    if (
      !libraryReady ||
      libraryLockRef.current
    ) {
      return false;
    }

    libraryLockRef.current = true;

    setLibraryBusy(true);

    try {
      await operation();

      return true;

    } catch (error) {
      console.log(
        '[Lexify Library] Kayıt hatası:',
        error
      );

      const message =
        'Değişiklik kaydedilemedi. ' +
        'Lütfen tekrar dene.';

      if (onError) {
        onError(message);
      } else {
        showAlert({
          title: 'İşlem Başarısız',
          message,
          variant: 'danger',
          icon: 'alert-circle-outline',
          confirmText: 'Tamam',
          onConfirm: () => {},
        });
      }

      return false;

    } finally {
      libraryLockRef.current = false;

      setLibraryBusy(false);
    }
  };


  // ====================================================
  // KLASÖR OLUŞTUR / YENİDEN ADLANDIR / METNİ ADLANDIR
  // ====================================================

  const handleSaveDialog = async () => {
    if (!libraryDialog) {
      return;
    }

    const cleanName =
      dialogInput.trim();

    if (!cleanName) {
      setDialogError(
        'Lütfen bir isim gir.'
      );

      return;
    }

    if (cleanName.length > 120) {
      setDialogError(
        'İsim en fazla 120 karakter olabilir.'
      );

      return;
    }

    const currentLibrary =
      libraryRef.current;

    const dialog = libraryDialog;

    if (
      dialog.kind === 'createFolder' ||
      dialog.kind === 'renameFolder'
    ) {
      const normalizedName =
        cleanName.toLocaleLowerCase(
          'tr-TR'
        );

      const existing =
        currentLibrary.folders.some(
          (folder) =>
            folder.name
              .trim()
              .toLocaleLowerCase(
                'tr-TR'
              ) === normalizedName &&
            (
              dialog.kind !==
                'renameFolder' ||
              folder.id !==
                dialog.folderId
            )
        );

      if (existing) {
        setDialogError(
          'Bu isimde bir klasör zaten var.'
        );

        return;
      }
    }

    const success =
      await runLibraryMutation(
        async () => {
          const latest =
            libraryRef.current;

          if (
            dialog.kind ===
            'createFolder'
          ) {
            const newFolder: TextFolder =
              {
                id: createLibraryId(
                  'folder'
                ),

                name: cleanName,

                createdAt:
                  new Date().toISOString(),
              };

            await persistLibrary({
              ...latest,

              folders: [
                ...latest.folders,
                newFolder,
              ],
            });

          } else if (
            dialog.kind ===
            'renameFolder'
          ) {
            await persistLibrary({
              ...latest,

              folders: latest.folders.map(
                (folder) =>
                  folder.id ===
                  dialog.folderId
                    ? {
                        ...folder,
                        name: cleanName,
                      }
                    : folder
              ),
            });

          } else if (
            dialog.kind ===
            'renameText'
          ) {
            const previous =
              latest.organization[
                dialog.textId
              ] || {};

            await persistLibrary({
              ...latest,

              organization: {
                ...latest.organization,

                [dialog.textId]: {
                  ...previous,

                  customTitle: cleanName,
                },
              },
            });
          }
        },
        setDialogError
      );

    if (success) {
      setLibraryDialog(null);

      setDialogInput('');

      setDialogError('');
    }
  };


  // ====================================================
  // METNİ KLASÖRE TAŞI
  // ====================================================

  const handleMoveText = async (
    textId: string,
    folderId: string | null
  ) => {
    const success =
      await runLibraryMutation(
        async () => {
          const latest =
            libraryRef.current;

          if (
            folderId &&
            !latest.folders.some(
              (folder) =>
                folder.id === folderId
            )
          ) {
            throw new Error(
              'Klasör bulunamadı.'
            );
          }

          const previous =
            latest.organization[
              textId
            ] || {};

          await persistLibrary({
            ...latest,

            organization: {
              ...latest.organization,

              [textId]: {
                ...previous,

                folderId,
              },
            },
          });
        },
        setDialogError
      );

    if (success) {
      setLibraryDialog(null);

      setDialogError('');
    }
  };


  // ====================================================
  // KLASÖR SİL
  // METİNLER SİLİNMEZ, ANA LİSTEYE DÖNER
  // ====================================================

  const handleDeleteFolder = (
    folder: TextFolder
  ) => {
    setLibraryDialog(null);

    showAlert({
      title: 'Klasörü Sil',

      message:
        `"${folder.name}" klasörünü silmek ` +
        'istediğine emin misin?\n\n' +
        'İçindeki metinler silinmeyecek. ' +
        'Metinlerim ana ekranına taşınacak.',

      variant: 'warning',

      icon: 'folder-outline',

      cancelText: 'Vazgeç',

      confirmText: 'Klasörü Sil',

      confirmDestructive: true,

      onConfirm: async () => {
        const success =
          await runLibraryMutation(
            async () => {
              const latest =
                libraryRef.current;

              const organization = {
                ...latest.organization,
              };

              Object.keys(
                organization
              ).forEach((textId) => {
                if (
                  organization[textId]
                    ?.folderId === folder.id
                ) {
                  organization[textId] =
                    {
                      ...organization[
                        textId
                      ],

                      folderId: null,
                    };
                }
              });

              await persistLibrary({
                folders:
                  latest.folders.filter(
                    (item) =>
                      item.id !==
                      folder.id
                  ),

                organization,
              });
            }
          );

        if (success) {
          setActiveFolderId(
            (current) =>
              current === folder.id
                ? null
                : current
          );
        }
      },
    });
  };


  // ====================================================
  // YENİ METİN EKLEME
  // ====================================================

  const handleAddText = async () => {
    if (!newContent.trim()) {
      setAddTextError(
        'Lütfen kaydetmek istediğin İngilizce metni yapıştır.'
      );

      return;
    }

    const title =
      newTitle.trim() ||
      newContent
        .trim()
        .split(/\s+/)
        .slice(0, 5)
        .join(' ') + '...';

    const newItem: SavedText = {
      id: createLibraryId('text'),

      title,

      content: newContent.trim(),

      type: 'text',

      date:
        new Date().toLocaleDateString(
          'tr-TR'
        ),
    };

    const success =
      await runLibraryMutation(
        async () => {
          const raw =
            await AsyncStorage.getItem(
              TEXTS_STORAGE_KEY
            );

          const currentTexts =
            parseSavedTexts(raw);

          const updated = [
            newItem,
            ...currentTexts,
          ];

          if (activeFolder?.id) {
            const latest =
              libraryRef.current;

            const nextLibrary: LibraryData =
              {
                ...latest,

                organization: {
                  ...latest.organization,

                  [newItem.id]: {
                    folderId:
                      activeFolder.id,
                  },
                },
              };

            await AsyncStorage.multiSet([
              [
                TEXTS_STORAGE_KEY,
                JSON.stringify(updated),
              ],
              [
                LIBRARY_STORAGE_KEY,
                JSON.stringify(
                  nextLibrary
                ),
              ],
            ]);

            libraryRef.current =
              nextLibrary;

            setLibrary(nextLibrary);

          } else {
            await AsyncStorage.setItem(
              TEXTS_STORAGE_KEY,
              JSON.stringify(updated)
            );
          }

          setTexts(updated);
        },
        setAddTextError
      );

    if (success) {
      setNewTitle('');

      setNewContent('');

      setAddTextError('');

      setShowAddModal(false);
    }
  };


  // ====================================================
  // METİN SİL
  // ====================================================

  const handleDeleteText = (
    id: string
  ) => {
    setLibraryDialog(null);

    showAlert({
      title: 'Metni Sil',

      message:
        'Bu metni kütüphanenden kalıcı olarak ' +
        'silmek istediğine emin misin?\n\n' +
        'Sözlüğüne kaydettiğin kelimeler silinmeyecek.',

      variant: 'danger',

      icon: 'trash-outline',

      cancelText: 'Vazgeç',

      confirmText: 'Evet, Sil',

      confirmDestructive: true,

      onConfirm: async () => {
        await runLibraryMutation(
          async () => {
            const raw =
              await AsyncStorage.getItem(
                TEXTS_STORAGE_KEY
              );

            const latestTexts =
              parseSavedTexts(raw);

            const removed = latestTexts.find(item => item.id === id);

            const updated =
              latestTexts.filter(
                (item) =>
                  item.id !== id
              );

            const latest =
              libraryRef.current;

            const organization = {
              ...latest.organization,
            };

            delete organization[id];

            const nextLibrary: LibraryData =
              {
                ...latest,

                organization,
              };

            await AsyncStorage.multiSet([
              [
                TEXTS_STORAGE_KEY,
                JSON.stringify(updated),
              ],
              [
                LIBRARY_STORAGE_KEY,
                JSON.stringify(
                  nextLibrary
                ),
              ],
            ]);

            if (removed?.sourceType === 'universal_video' && removed.universalVideoKey) {
              await removeUniversalVideoPayload(removed.universalVideoKey, AsyncStorage).catch(error => {
                console.log('[Lexify] Video temizleme hatası:', error);
              });
            }

            setTexts(updated);

            libraryRef.current =
              nextLibrary;

            setLibrary(nextLibrary);
          }
        );
      },
    });
  };


  // ====================================================
  // OKUYUCUYU AÇ
  // ====================================================

  const openReader = async (
    item: SavedText
  ) => {
    if (libraryLockRef.current) {
      return;
    }

    if (item.sourceType === 'universal_video') {
      libraryLockRef.current = true;
      setLibraryBusy(true);
      try {
        if (!item.universalVideoKey) {
          throw new Error('Video kayit anahtari bulunamadi.');
        }
        const videoData = await loadUniversalVideo(item.universalVideoKey, AsyncStorage);
        stopNaturalAudio();
        setVideoAdvancingSafe(false);
        setYtPlayPropSafe(false);
        navigation.navigate('UniversalVideo', {
          videoData,
          title: getTextDisplayName(item, libraryRef.current),
        });
      } catch (error) {
        showAlert({
          title: 'Video Açılamadı',
          message: error instanceof Error ? error.message : 'Kayıtlı video okunamadı.',
          variant: 'danger',
          icon: 'videocam-outline',
          confirmText: 'Tamam',
          onConfirm: () => {},
        });
      } finally {
        libraryLockRef.current = false;
        setLibraryBusy(false);
      }
      return;
    }

    setSelectedText({
      ...item,

      title: getTextDisplayName(
        item,
        libraryRef.current
      ),
    });
  };


  // ====================================================
  // MEVCUT KELİME ANLAMI SİSTEMİ
  // ====================================================

  const handleWordPress = (
    rawToken: string,
    contextSentence: string
  ) => {
    const cleaned = rawToken
      .replace(
        /[^a-zA-Z'-]/g,
        ''
      )
      .trim();

    if (
      !cleaned ||
      cleaned.length < 2
    ) {
      return;
    }

    if (
      isYouTubeText &&
      (
        isVideoAdvancingRef.current ||
        ytPlayPropRef.current
      )
    ) {
      manualPauseUntilRef.current =
        Date.now() + 900;

      pendingSeekTargetRef.current =
        null;

      setVideoAdvancingSafe(false);

      setYtPlayPropSafe(false);
    }

    const lower =
      cleaned.toLowerCase();

    const existing =
      savedWordsMap[lower];

    setLookupTarget({
      word: cleaned,

      contextSentence,

      level:
        existing?.cefr_level ||
        'B2',

      translation:
        existing?.translation ||
        '',

      definition:
        existing?.definition ||
        '',
    });
  };


  // ====================================================
  // MEVCUT DOĞAL SESLENDİRME
  // ====================================================

  const handleSpeakOrSeekSentence =
    async (
      idx: number,
      sKey: string,
      sentence: string
    ) => {
      const timing =
        sentenceTimings[idx];

      if (
        isYouTubeText &&
        timing &&
        timing.start != null
      ) {
        const targetSec = Math.max(
          0,
          timing.start - 0.08
        );

        const wordIndices =
          Object.keys(
            timing.wordTimings
          )
            .map(Number)
            .sort(
              (a, b) => a - b
            );

        const firstWordIdx =
          wordIndices.length > 0
            ? wordIndices[0]
            : 0;

        manualPauseUntilRef.current = 0;

        seekGraceUntilRef.current =
          Date.now() + 2800;

        pendingSeekTargetRef.current =
          targetSec;

        stalePollCountRef.current = 0;

        lastPolledTimeRef.current =
          targetSec;

        syncAnchorRef.current = {
          videoTime: targetSec,
          wallMs: Date.now(),
        };

        setActiveSentenceIdx(idx);

        setActiveWordTokenIdx(
          firstWordIdx
        );

        if (
          !isVideoAdvancingRef.current
        ) {
          setVideoAdvancingSafe(false);
        }

        playerRef.current?.seekTo?.(
          targetSec,
          true
        );

        return;
      }

      setPlayingSentenceKey(sKey);

      try {
        await playNaturalAudio({
          text: sentence,
          accent: 'en-US',
        });

      } finally {
        setPlayingSentenceKey(null);
      }
    };


  // ====================================================
  // MEVCUT TÜRKÇE CÜMLE ÇEVİRİSİ
  // ====================================================

  const handleToggleSentenceTranslation =
    async (
      key: string,
      sentence: string
    ) => {
      const isOpen =
        !!openSentenceKeys[key];

      if (isOpen) {
        setOpenSentenceKeys(
          (prev) => ({
            ...prev,

            [key]: false,
          })
        );

        return;
      }

      setOpenSentenceKeys(
        (prev) => ({
          ...prev,

          [key]: true,
        })
      );

      if (
        sentenceTranslations[key]
      ) {
        return;
      }

      setLoadingSentenceKeys(
        (prev) => ({
          ...prev,

          [key]: true,
        })
      );

      try {
        const token =
          await AsyncStorage.getItem(
            'userToken'
          );

        const res = await fetch(
          `${API_URL}/api/word-lookup/`,
          {
            method: 'POST',

            headers: {
              'Content-Type':
                'application/json',

              Authorization:
                `Bearer ${token}`,
            },

            body: JSON.stringify({
              context: sentence,

              mode:
                'translate_sentence',
            }),
          }
        );

        if (res.ok) {
          const data =
            await res.json();

          setSentenceTranslations(
            (prev) => ({
              ...prev,

              [key]:
                data.ornek_ceviri ||
                'Çeviri bulunamadı.',
            })
          );
        }

      } catch {
        setSentenceTranslations(
          (prev) => ({
            ...prev,

            [key]:
              'Çeviri getirilemedi.',
          })
        );

      } finally {
        setLoadingSentenceKeys(
          (prev) => ({
            ...prev,

            [key]: false,
          })
        );
      }
    };


  // ====================================================
  // MEVCUT OKUMA MODU
  // ====================================================

  if (selectedText) {
    return (
      <ImageBackground
        source={bgSource}
        style={styles.backgroundImage}
      >
        <LinearGradient
          colors={[
            'rgba(26, 11, 46, 0.72)',
            'rgba(19, 11, 41, 0.94)',
            'rgba(19, 11, 41, 1)',
          ]}
          style={styles.overlay}
        >
          <SafeAreaView
            style={styles.container}
          >
            <View
              style={styles.readerHeader}
            >
              <TouchableOpacity
                onPress={() => {
                  manualPauseUntilRef.current =
                    Date.now() + 900;

                  pendingSeekTargetRef.current =
                    null;

                  setVideoAdvancingSafe(
                    false
                  );

                  setYtPlayPropSafe(
                    false
                  );

                  stopNaturalAudio();

                  setSelectedText(null);

                  setOpenSentenceKeys({});
                }}
                style={styles.iconButton}
              >
                <Ionicons
                  name="arrow-back"
                  size={22}
                  color="#C4B5FD"
                />
              </TouchableOpacity>

              <Text
                style={styles.readerTitle}
                numberOfLines={1}
              >
                {selectedText.title}
              </Text>

              <View
                style={styles.fontControls}
              >
                <TouchableOpacity
                  onPress={() =>
                    setFontSize((s) =>
                      Math.max(
                        14,
                        s - 2
                      )
                    )
                  }
                  style={styles.fontBtn}
                >
                  <Text
                    style={styles.fontBtnText}
                  >
                    A-
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={() =>
                    setFontSize((s) =>
                      Math.min(
                        24,
                        s + 2
                      )
                    )
                  }
                  style={styles.fontBtn}
                >
                  <Text
                    style={styles.fontBtnText}
                  >
                    A+
                  </Text>
                </TouchableOpacity>
              </View>
            </View>

            {isYouTubeText &&
            selectedText.videoId ? (
              <View
                style={styles.youtubeWrapper}
              >
                <View
                  style={styles.youtubeFrame}
                >
                  <MemoYoutubePlayer
                    playerRef={playerRef}
                    videoId={
                      selectedText.videoId
                    }
                    play={ytPlayProp}
                    onChangeState={
                      handlePlayerStateChange
                    }
                  />
                </View>
              </View>
            ) : null}

            <View
              style={styles.readerHintBar}
            >
              <Ionicons
                name="hand-left-outline"
                size={14}
                color="#FEF08A"
              />

              <Text
                style={styles.readerHintText}
              >
                {isYouTubeText
                  ? 'Cümledeki oynat ikonuna dokunup o ana atla • Kelimeye dokunup anlamını gör'
                  : 'Kelimeye dokunup anlamını gör • Alttan cümle çevirisini aç'}
              </Text>
            </View>

            <ScrollView
              ref={scrollViewRef}
              contentContainerStyle={
                styles.readerScroll
              }
              showsVerticalScrollIndicator={
                false
              }
            >
              {sentences.map(
                (sentence, idx) => {
                  const sKey =
                    `${selectedText.id}-${idx}`;

                  const isTrOpen =
                    !!openSentenceKeys[sKey];

                  const isTrLoading =
                    !!loadingSentenceKeys[sKey];

                  const isPlayingEdge =
                    playingSentenceKey === sKey;

                  const isActiveSentence =
                    isYouTubeText &&
                    activeSentenceIdx === idx;

                  const tokens =
                    sentence.split(
                      /(\s+)/
                    );

                  return (
                    <View
                      key={sKey}
                      onLayout={(e) => {
                        sentenceYMap.current[
                          idx
                        ] =
                          e.nativeEvent
                            .layout.y;
                      }}
                    >
                      <BlurView
                        intensity={
                          isActiveSentence
                            ? 52
                            : 40
                        }
                        tint="dark"
                        style={[
                          styles.sentenceCard,

                          isActiveSentence &&
                            styles.sentenceCardActive,
                        ]}
                      >
                        <View
                          style={
                            styles.sentenceTopRow
                          }
                        >
                          <Text
                            style={[
                              styles.readerText,

                              {
                                fontSize,

                                lineHeight:
                                  fontSize *
                                  1.65,

                                flex: 1,
                              },
                            ]}
                          >
                            {tokens.map(
                              (
                                token,
                                tIdx
                              ) => {
                                if (
                                  /^\s+$/.test(
                                    token
                                  )
                                ) {
                                  return token;
                                }

                                const clean =
                                  token
                                    .replace(
                                      /[^a-zA-Z'-]/g,
                                      ''
                                    )
                                    .toLowerCase();

                                const isSaved =
                                  !!savedWordsMap[
                                    clean
                                  ];

                                const isSpokenWord =
                                  isActiveSentence &&
                                  activeWordTokenIdx ===
                                    tIdx;

                                return (
                                  <Text
                                    key={
                                      `${sKey}-${tIdx}`
                                    }
                                    onPress={() =>
                                      handleWordPress(
                                        token,
                                        sentence
                                      )
                                    }
                                    style={[
                                      isSaved &&
                                        styles.highlightedWord,

                                      isSpokenWord &&
                                        styles.spokenWord,
                                    ]}
                                  >
                                    {token}
                                  </Text>
                                );
                              }
                            )}
                          </Text>

                          <TouchableOpacity
                            style={[
                              styles.sentenceSpeakBtn,

                              isActiveSentence &&
                                styles.sentenceSpeakBtnActive,
                            ]}
                            onPress={() =>
                              handleSpeakOrSeekSentence(
                                idx,
                                sKey,
                                sentence
                              )
                            }
                            disabled={
                              isPlayingEdge
                            }
                            activeOpacity={0.7}
                          >
                            {isPlayingEdge ? (
                              <ActivityIndicator
                                size="small"
                                color="#FEF08A"
                                style={{
                                  transform: [
                                    {
                                      scale: 0.75,
                                    },
                                  ],
                                }}
                              />
                            ) : (
                              <Ionicons
                                name={
                                  isYouTubeText
                                    ? 'play'
                                    : 'volume-medium'
                                }
                                size={17}
                                color={
                                  isActiveSentence
                                    ? '#2DD4BF'
                                    : '#FEF08A'
                                }
                              />
                            )}
                          </TouchableOpacity>
                        </View>

                        <View
                          style={
                            styles.trSection
                          }
                        >
                          <TouchableOpacity
                            style={
                              styles.trToggleBtn
                            }
                            onPress={() =>
                              handleToggleSentenceTranslation(
                                sKey,
                                sentence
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
                              color="#C4B5FD"
                            />

                            <Text
                              style={
                                styles.trToggleText
                              }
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
                              color="#C4B5FD"
                            />
                          </TouchableOpacity>

                          {isTrOpen ? (
                            isTrLoading ? (
                              <ActivityIndicator
                                size="small"
                                color="#FEF08A"
                                style={{
                                  marginTop: 8,

                                  alignSelf:
                                    'flex-start',
                                }}
                              />
                            ) : (
                              <Text
                                style={
                                  styles.sentenceTrText
                                }
                              >
                                {sentenceTranslations[
                                  sKey
                                ] ||
                                  'Çeviri bulunamadı.'}
                              </Text>
                            )
                          ) : null}
                        </View>
                      </BlurView>
                    </View>
                  );
                }
              )}
            </ScrollView>

            <WordLookupModal
              visible={!!lookupTarget}
              word={
                lookupTarget?.word || ''
              }
              contextSentence={
                lookupTarget
                  ?.contextSentence || ''
              }
              initialLevel={
                lookupTarget?.level ||
                'B2'
              }
              initialTranslation={
                lookupTarget
                  ?.translation || ''
              }
              initialDefinition={
                lookupTarget
                  ?.definition || ''
              }
              onClose={() =>
                setLookupTarget(null)
              }
              onWordSaved={() => {
                if (lookupTarget?.word) {
                  const key =
                    lookupTarget.word
                      .toLowerCase();

                  setSavedWordsMap(
                    (prev) => ({
                      ...prev,

                      [key]: {
                        word:
                          lookupTarget.word,
                      },
                    })
                  );
                }
              }}
            />
          </SafeAreaView>
        </LinearGradient>
      </ImageBackground>
    );
  }


  // ====================================================
  // YENİ METİNLERİM KÜTÜPHANE EKRANI
  // ====================================================

  const isNameDialog =
    libraryDialog?.kind ===
      'createFolder' ||
    libraryDialog?.kind ===
      'renameFolder' ||
    libraryDialog?.kind ===
      'renameText';


  const dialogTitle =
    libraryDialog?.kind ===
      'createFolder'
      ? 'Yeni Klasör'
      : libraryDialog?.kind ===
          'renameFolder'
        ? 'Klasörü Yeniden Adlandır'
        : libraryDialog?.kind ===
            'renameText'
          ? 'Metni Yeniden Adlandır'
          : libraryDialog?.kind ===
              'moveText'
            ? 'Klasöre Taşı'
            : libraryDialog?.kind ===
                'folderMenu'
              ? 'Klasör İşlemleri'
              : 'Metin İşlemleri';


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
        <SafeAreaView
          style={styles.container}
        >

          {/* ÜST BAŞLIK */}

          <View style={styles.header}>
            {activeFolder ? (
              <TouchableOpacity
                style={styles.iconButton}
                onPress={() =>
                  setActiveFolderId(null)
                }
                disabled={libraryBusy}
              >
                <Ionicons
                  name="arrow-back"
                  size={22}
                  color="#C4B5FD"
                />
              </TouchableOpacity>
            ) : (
              <View
                style={
                  styles.iconButtonPlaceholder
                }
              />
            )}

            <Text
              style={styles.title}
              numberOfLines={1}
            >
              {activeFolder
                ? activeFolder.name
                : 'Metinlerim'}
            </Text>

            <TouchableOpacity
              style={styles.addHeaderBtn}
              disabled={
                !libraryReady ||
                libraryBusy
              }
              onPress={() => {
                setAddTextError('');

                setShowAddModal(true);
              }}
              accessibilityLabel="Yeni metin ekle"
            >
              <Ionicons
                name="add"
                size={22}
                color="#1E1B4B"
              />
            </TouchableOpacity>
          </View>


          {!libraryReady ? (
            <View
              style={styles.centerState}
            >
              <Ionicons
                name="folder-open-outline"
                size={48}
                color="#C4B5FD"
              />

              <Text
                style={styles.stateTitle}
              >
                Kütüphanem
              </Text>

              <TouchableOpacity
                style={styles.retryButton}
                onPress={loadData}
              >
                <Text
                  style={styles.readPillText}
                >
                  Kütüphaneyi Yenile
                </Text>
              </TouchableOpacity>
            </View>
          ) : (
            <ScrollView
              contentContainerStyle={
                styles.scroll
              }
              showsVerticalScrollIndicator={
                false
              }
            >

              {/* ANA KLASÖR GÖRÜNÜMÜ */}

              {!activeFolder && (
                <>
                  <View
                    style={
                      styles.librarySummary
                    }
                  >
                    <View
                      style={
                        styles.librarySummaryItem
                      }
                    >
                      <Ionicons
                        name="folder-outline"
                        size={17}
                        color="#FEF08A"
                      />

                      <Text
                        style={
                          styles.librarySummaryText
                        }
                      >
                        {library.folders.length}
                        {' '}klasör
                      </Text>
                    </View>

                    <View
                      style={
                        styles.summaryDivider
                      }
                    />

                    <View
                      style={
                        styles.librarySummaryItem
                      }
                    >
                      <Ionicons
                        name="document-text-outline"
                        size={17}
                        color="#FEF08A"
                      />

                      <Text
                        style={
                          styles.librarySummaryText
                        }
                      >
                        {texts.length} metin
                      </Text>
                    </View>
                  </View>

                  <View
                    style={
                      styles.sectionHeader
                    }
                  >
                    <Text
                      style={
                        styles.sectionTitle
                      }
                    >
                      Klasörlerim
                    </Text>

                    <TouchableOpacity
                      style={
                        styles.newFolderBtn
                      }
                      onPress={
                        openCreateFolder
                      }
                      disabled={libraryBusy}
                      activeOpacity={0.75}
                    >
                      <Ionicons
                        name="folder-open-outline"
                        size={17}
                        color="#FEF08A"
                      />

                      <Text
                        style={
                          styles.newFolderText
                        }
                      >
                        Yeni Klasör
                      </Text>
                    </TouchableOpacity>
                  </View>

                  {library.folders.length === 0 ? (
                    <TouchableOpacity
                      style={
                        styles.emptyFolderCard
                      }
                      onPress={
                        openCreateFolder
                      }
                      disabled={libraryBusy}
                      activeOpacity={0.8}
                    >
                      <Ionicons
                        name="folder-outline"
                        size={30}
                        color="#FEF08A"
                      />

                      <Text
                        style={
                          styles.emptyFolderTitle
                        }
                      >
                        İlk klasörünü oluştur
                      </Text>

                      <Text
                        style={
                          styles.emptyFolderSubtitle
                        }
                      >
                        Kitaplarını ve okuma
                        metinlerini düzenle.
                      </Text>
                    </TouchableOpacity>
                  ) : (
                    library.folders.map(
                      (folder) => (
                        <BlurView
                          key={folder.id}
                          intensity={35}
                          tint="dark"
                          style={
                            styles.folderCard
                          }
                        >
                          <TouchableOpacity
                            style={
                              styles.folderMain
                            }
                            onPress={() =>
                              setActiveFolderId(
                                folder.id
                              )
                            }
                            disabled={
                              libraryBusy
                            }
                            activeOpacity={0.75}
                          >
                            <View
                              style={
                                styles.folderIconBox
                              }
                            >
                              <Ionicons
                                name="folder"
                                size={27}
                                color="#FEF08A"
                              />
                            </View>

                            <View
                              style={
                                styles.folderInfo
                              }
                            >
                              <Text
                                style={
                                  styles.folderName
                                }
                                numberOfLines={2}
                              >
                                {folder.name}
                              </Text>

                              <Text
                                style={
                                  styles.folderCount
                                }
                              >
                                {folderCounts[
                                  folder.id
                                ] || 0}
                                {' '}metin
                              </Text>
                            </View>

                            <Ionicons
                              name="chevron-forward"
                              size={18}
                              color="#FEF08A"
                            />
                          </TouchableOpacity>

                          <TouchableOpacity
                            style={
                              styles.moreButton
                            }
                            onPress={() =>
                              openFolderMenu(
                                folder.id
                              )
                            }
                            disabled={
                              libraryBusy
                            }
                            accessibilityLabel={
                              `${folder.name} klasör işlemleri`
                            }
                          >
                            <Ionicons
                              name="ellipsis-vertical"
                              size={21}
                              color="#C4B5FD"
                            />
                          </TouchableOpacity>
                        </BlurView>
                      )
                    )
                  )}
                </>
              )}


              {/* AÇIK KLASÖRÜN ÜST ALANI */}

              {activeFolder && (
                <View
                  style={
                    styles.activeFolderBanner
                  }
                >
                  <View
                    style={
                      styles.activeFolderIcon
                    }
                  >
                    <Ionicons
                      name="folder-open"
                      size={28}
                      color="#FEF08A"
                    />
                  </View>

                  <View
                    style={
                      styles.folderInfo
                    }
                  >
                    <Text
                      style={
                        styles.activeFolderName
                      }
                      numberOfLines={2}
                    >
                      {activeFolder.name}
                    </Text>

                    <Text
                      style={
                        styles.folderCount
                      }
                    >
                      {visibleTexts.length}
                      {' '}kayıtlı metin
                    </Text>
                  </View>

                  <TouchableOpacity
                    style={
                      styles.moreButton
                    }
                    onPress={() =>
                      openFolderMenu(
                        activeFolder.id
                      )
                    }
                    disabled={libraryBusy}
                    accessibilityLabel="Klasör işlemleri"
                  >
                    <Ionicons
                      name="ellipsis-vertical"
                      size={22}
                      color="#C4B5FD"
                    />
                  </TouchableOpacity>
                </View>
              )}


              {/* METİN BAŞLIĞI */}

              <View
                style={
                  styles.sectionHeader
                }
              >
                <Text
                  style={
                    styles.sectionTitle
                  }
                >
                  {activeFolder
                    ? 'Klasördeki Metinler'
                    : 'Klasörlenmemiş Metinler'}
                </Text>

                <Text
                  style={
                    styles.sectionCount
                  }
                >
                  {visibleTexts.length}
                </Text>
              </View>


              {/* SADE METİN KARTLARI */}

              {visibleTexts.length === 0 ? (
                <View
                  style={
                    styles.emptyTextsCard
                  }
                >
                  <Ionicons
                    name={
                      activeFolder
                        ? 'folder-open-outline'
                        : 'document-text-outline'
                    }
                    size={42}
                    color="#C4B5FD"
                  />

                  <Text
                    style={
                      styles.emptyTextsTitle
                    }
                  >
                    {activeFolder
                      ? 'Bu klasör henüz boş'
                      : texts.length > 0
                        ? 'Tüm metinlerin düzenli'
                        : 'Henüz kayıtlı metin yok'}
                  </Text>

                  <Text
                    style={
                      styles.emptyTextsSubtitle
                    }
                  >
                    {activeFolder
                      ? 'Metinlerin üç nokta menüsünden bu klasöre taşıyabilirsin.'
                      : texts.length > 0
                        ? 'Yeni analizlerin otomatik olarak burada görünecek.'
                        : 'Ana sayfada analiz ettiğin metinler burada otomatik olarak birikir.'}
                  </Text>

                  {activeFolder && (
                    <TouchableOpacity
                      style={
                        styles.emptyBackBtn
                      }
                      onPress={() =>
                        setActiveFolderId(
                          null
                        )
                      }
                    >
                      <Text
                        style={
                          styles.readPillText
                        }
                      >
                        Metinlerime Dön
                      </Text>
                    </TouchableOpacity>
                  )}
                </View>
              ) : (
                visibleTexts.map(
                  (item) => (
                    <BlurView
                      key={item.id}
                      intensity={35}
                      tint="dark"
                      style={
                        styles.textCard
                      }
                    >
                      <TouchableOpacity
                        style={
                          styles.textMain
                        }
                        activeOpacity={0.75}
                        onPress={() =>
                          openReader(item)
                        }
                        disabled={
                          libraryBusy
                        }
                      >
                        <View
                          style={
                            styles.textIconBox
                          }
                        >
                          <Ionicons
                            name={
                              item.sourceType === 'universal_video'
                                ? 'film-outline'
                                : item.videoId
                                ? 'logo-youtube'
                                : item.type ===
                                    'link'
                                  ? 'link'
                                  : 'document-text'
                            }
                            size={21}
                            color={
                              (item.videoId || item.sourceType === 'universal_video')
                                ? '#2DD4BF'
                                : '#FEF08A'
                            }
                          />
                        </View>

                        <Text
                          style={
                            styles.textTitle
                          }
                          numberOfLines={2}
                        >
                          {getTextDisplayName(
                            item,
                            library
                          )}
                        </Text>
                      </TouchableOpacity>

                      <TouchableOpacity
                        style={
                          styles.readPill
                        }
                        onPress={() =>
                          openReader(item)
                        }
                        disabled={
                          libraryBusy
                        }
                        activeOpacity={0.75}
                      >
                        <Text
                          style={
                            styles.readPillText
                          }
                        >
                          {(item.videoId || item.sourceType === 'universal_video')
                            ? 'İzle'
                            : 'Oku'}
                        </Text>

                        <Ionicons
                          name="chevron-forward"
                          size={13}
                          color="#FEF08A"
                        />
                      </TouchableOpacity>

                      <TouchableOpacity
                        style={
                          styles.moreButton
                        }
                        onPress={() =>
                          openTextMenu(
                            item.id
                          )
                        }
                        disabled={
                          libraryBusy
                        }
                        accessibilityLabel={
                          'Metin işlemleri'
                        }
                      >
                        <Ionicons
                          name="ellipsis-vertical"
                          size={20}
                          color="#C4B5FD"
                        />
                      </TouchableOpacity>
                    </BlurView>
                  )
                )
              )}

            </ScrollView>
          )}


          {/* ============================================
              YENİ METİN EKLEME MODALI
          ============================================ */}

          <Modal
            visible={showAddModal}
            transparent
            animationType="slide"
            onRequestClose={() => {
              if (
                !libraryLockRef.current
              ) {
                setShowAddModal(false);
              }
            }}
          >
            <KeyboardAvoidingView
              style={
                styles.modalBackdrop
              }
              behavior={
                Platform.OS === 'ios'
                  ? 'padding'
                  : undefined
              }
            >
              <BlurView
                intensity={65}
                tint="dark"
                style={
                  styles.lookupCard
                }
              >
                <View
                  style={
                    styles.lookupHeader
                  }
                >
                  <Text
                    style={
                      styles.lookupWordTitle
                    }
                  >
                    Yeni Metin Ekle
                  </Text>

                  <TouchableOpacity
                    onPress={() =>
                      setShowAddModal(
                        false
                      )
                    }
                    disabled={
                      libraryBusy
                    }
                  >
                    <Ionicons
                      name="close"
                      size={24}
                      color="#C4B5FD"
                    />
                  </TouchableOpacity>
                </View>

                {activeFolder && (
                  <View
                    style={
                      styles.destinationInfo
                    }
                  >
                    <Ionicons
                      name="folder-outline"
                      size={17}
                      color="#FEF08A"
                    />

                    <Text
                      style={
                        styles.destinationText
                      }
                    >
                      {activeFolder.name}
                      {' '}klasörüne kaydedilecek
                    </Text>
                  </View>
                )}

                <TextInput
                  style={styles.input}
                  placeholder="Başlık (isteğe bağlı)..."
                  placeholderTextColor="#94A3B8"
                  value={newTitle}
                  maxLength={120}
                  onChangeText={
                    setNewTitle
                  }
                  editable={
                    !libraryBusy
                  }
                />

                <TextInput
                  style={[
                    styles.input,
                    {
                      height: 140,

                      textAlignVertical:
                        'top',

                      marginTop: 12,
                    },
                  ]}
                  placeholder="Okumak istediğin İngilizce metni buraya yapıştır..."
                  placeholderTextColor="#94A3B8"
                  multiline
                  value={newContent}
                  onChangeText={(value) => {
                    setNewContent(value);

                    setAddTextError('');
                  }}
                  editable={
                    !libraryBusy
                  }
                />

                {!!addTextError && (
                  <Text
                    style={
                      styles.formError
                    }
                  >
                    {addTextError}
                  </Text>
                )}

                <TouchableOpacity
                  style={[
                    styles.addWordBtn,

                    libraryBusy &&
                      styles.disabledButton,
                  ]}
                  onPress={
                    handleAddText
                  }
                  disabled={
                    libraryBusy
                  }
                >
                  {libraryBusy ? (
                    <ActivityIndicator
                      size="small"
                      color="#1E1B4B"
                    />
                  ) : (
                    <Ionicons
                      name="bookmark-outline"
                      size={20}
                      color="#1E1B4B"
                    />
                  )}

                  <Text
                    style={
                      styles.addWordBtnText
                    }
                  >
                    Metinlerime Kaydet
                  </Text>
                </TouchableOpacity>
              </BlurView>
            </KeyboardAvoidingView>
          </Modal>


          {/* ============================================
              KÜTÜPHANE İŞLEM MODALI
          ============================================ */}

          <Modal
            visible={!!libraryDialog}
            transparent
            animationType="fade"
            onRequestClose={
              closeLibraryDialog
            }
          >
            <KeyboardAvoidingView
              style={
                styles.libraryModalBackdrop
              }
              behavior={
                Platform.OS === 'ios'
                  ? 'padding'
                  : undefined
              }
            >
              <BlurView
                intensity={65}
                tint="dark"
                style={
                  styles.libraryModalCard
                }
              >
                <View
                  style={
                    styles.modalHandle
                  }
                />

                <View
                  style={
                    styles.lookupHeader
                  }
                >
                  <Text
                    style={
                      styles.libraryModalTitle
                    }
                  >
                    {dialogTitle}
                  </Text>

                  <TouchableOpacity
                    onPress={
                      closeLibraryDialog
                    }
                    disabled={
                      libraryBusy
                    }
                    style={
                      styles.modalCloseButton
                    }
                  >
                    <Ionicons
                      name="close"
                      size={23}
                      color="#C4B5FD"
                    />
                  </TouchableOpacity>
                </View>


                {/* İSİM GİRME PANELİ */}

                {isNameDialog && (
                  <>
                    <View
                      style={
                        styles.dialogIconCircle
                      }
                    >
                      <Ionicons
                        name={
                          libraryDialog?.kind ===
                            'renameText'
                            ? 'create-outline'
                            : 'folder-outline'
                        }
                        size={29}
                        color="#FEF08A"
                      />
                    </View>

                    <Text
                      style={
                        styles.dialogDescription
                      }
                    >
                      {libraryDialog?.kind ===
                        'createFolder'
                        ? 'Kitaplarını, bölümlerini ve okuma metinlerini düzenlemek için bir klasör oluştur.'
                        : libraryDialog?.kind ===
                            'renameFolder'
                          ? 'Klasörüne yeni bir isim ver. İçindeki metinler korunacak.'
                          : 'Bu metni kütüphanende görmek istediğin şekilde isimlendir.'}
                    </Text>

                    <TextInput
                      style={
                        styles.input
                      }
                      value={
                        dialogInput
                      }
                      onChangeText={(
                        value
                      ) => {
                        setDialogInput(
                          value
                        );

                        setDialogError(
                          ''
                        );
                      }}
                      placeholder={
                        libraryDialog?.kind ===
                          'renameText'
                          ? 'Örn. Bölüm 1'
                          : 'Örn. Liar Liar'
                      }
                      placeholderTextColor="#94A3B8"
                      maxLength={120}
                      editable={
                        !libraryBusy
                      }
                      selectTextOnFocus
                      returnKeyType="done"
                      onSubmitEditing={
                        handleSaveDialog
                      }
                    />

                    {!!dialogError && (
                      <Text
                        style={
                          styles.formError
                        }
                      >
                        {dialogError}
                      </Text>
                    )}

                    <View
                      style={
                        styles.modalActionRow
                      }
                    >
                      <TouchableOpacity
                        style={
                          styles.secondaryModalButton
                        }
                        onPress={
                          closeLibraryDialog
                        }
                        disabled={
                          libraryBusy
                        }
                      >
                        <Text
                          style={
                            styles.secondaryModalButtonText
                          }
                        >
                          Vazgeç
                        </Text>
                      </TouchableOpacity>

                      <TouchableOpacity
                        style={[
                          styles.primaryModalButton,

                          libraryBusy &&
                            styles.disabledButton,
                        ]}
                        onPress={
                          handleSaveDialog
                        }
                        disabled={
                          libraryBusy
                        }
                      >
                        {libraryBusy ? (
                          <ActivityIndicator
                            size="small"
                            color="#1E1B4B"
                          />
                        ) : (
                          <Ionicons
                            name="checkmark"
                            size={20}
                            color="#1E1B4B"
                          />
                        )}

                        <Text
                          style={
                            styles.addWordBtnText
                          }
                        >
                          {libraryDialog?.kind ===
                            'createFolder'
                            ? 'Oluştur'
                            : 'Kaydet'}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </>
                )}


                {/* METİN İŞLEMLERİ MENÜSÜ */}

                {libraryDialog?.kind ===
                  'textMenu' &&
                  dialogText && (
                    <>
                      <View
                        style={
                          styles.menuTargetCard
                        }
                      >
                        <Ionicons
                          name={
                            dialogText.sourceType === 'universal_video'
                              ? 'film-outline'
                              : dialogText.videoId
                              ? 'logo-youtube'
                              : 'document-text'
                          }
                          size={25}
                          color={
                            (dialogText.videoId || dialogText.sourceType === 'universal_video')
                              ? '#2DD4BF'
                              : '#FEF08A'
                          }
                        />

                        <Text
                          style={
                            styles.menuTargetTitle
                          }
                          numberOfLines={3}
                        >
                          {getTextDisplayName(
                            dialogText,
                            library
                          )}
                        </Text>
                      </View>

                      <TouchableOpacity
                        style={
                          styles.menuRow
                        }
                        onPress={() =>
                          openRenameText(
                            dialogText
                          )
                        }
                      >
                        <View
                          style={
                            styles.menuIconBox
                          }
                        >
                          <Ionicons
                            name="create-outline"
                            size={21}
                            color="#FEF08A"
                          />
                        </View>

                        <View
                          style={
                            styles.menuTextWrap
                          }
                        >
                          <Text
                            style={
                              styles.menuTitle
                            }
                          >
                            Yeniden Adlandır
                          </Text>

                          <Text
                            style={
                              styles.menuSubtitle
                            }
                          >
                            Metnin görünen
                            ismini değiştir
                          </Text>
                        </View>

                        <Ionicons
                          name="chevron-forward"
                          size={17}
                          color="#C4B5FD"
                        />
                      </TouchableOpacity>

                      <TouchableOpacity
                        style={
                          styles.menuRow
                        }
                        onPress={() =>
                          openMoveText(
                            dialogText.id
                          )
                        }
                      >
                        <View
                          style={
                            styles.menuIconBox
                          }
                        >
                          <Ionicons
                            name="folder-open-outline"
                            size={21}
                            color="#FEF08A"
                          />
                        </View>

                        <View
                          style={
                            styles.menuTextWrap
                          }
                        >
                          <Text
                            style={
                              styles.menuTitle
                            }
                          >
                            Klasöre Taşı
                          </Text>

                          <Text
                            style={
                              styles.menuSubtitle
                            }
                          >
                            Metni istediğin
                            klasöre yerleştir
                          </Text>
                        </View>

                        <Ionicons
                          name="chevron-forward"
                          size={17}
                          color="#C4B5FD"
                        />
                      </TouchableOpacity>

                      <TouchableOpacity
                        style={[
                          styles.menuRow,
                          styles.dangerMenuRow,
                        ]}
                        onPress={() =>
                          handleDeleteText(
                            dialogText.id
                          )
                        }
                      >
                        <View
                          style={
                            styles.dangerMenuIcon
                          }
                        >
                          <Ionicons
                            name="trash-outline"
                            size={21}
                            color="#FB7185"
                          />
                        </View>

                        <View
                          style={
                            styles.menuTextWrap
                          }
                        >
                          <Text
                            style={
                              styles.dangerMenuTitle
                            }
                          >
                            Metni Sil
                          </Text>

                          <Text
                            style={
                              styles.menuSubtitle
                            }
                          >
                            Kütüphaneden kaldır
                          </Text>
                        </View>
                      </TouchableOpacity>
                    </>
                  )}


                {/* KLASÖR İŞLEMLERİ MENÜSÜ */}

                {libraryDialog?.kind ===
                  'folderMenu' &&
                  dialogFolder && (
                    <>
                      <View
                        style={
                          styles.menuTargetCard
                        }
                      >
                        <Ionicons
                          name="folder"
                          size={27}
                          color="#FEF08A"
                        />

                        <View
                          style={
                            styles.menuTextWrap
                          }
                        >
                          <Text
                            style={
                              styles.menuTargetTitle
                            }
                          >
                            {dialogFolder.name}
                          </Text>

                          <Text
                            style={
                              styles.menuSubtitle
                            }
                          >
                            {folderCounts[
                              dialogFolder.id
                            ] || 0}
                            {' '}metin
                          </Text>
                        </View>
                      </View>

                      <TouchableOpacity
                        style={
                          styles.menuRow
                        }
                        onPress={() =>
                          openRenameFolder(
                            dialogFolder
                          )
                        }
                      >
                        <View
                          style={
                            styles.menuIconBox
                          }
                        >
                          <Ionicons
                            name="create-outline"
                            size={21}
                            color="#FEF08A"
                          />
                        </View>

                        <View
                          style={
                            styles.menuTextWrap
                          }
                        >
                          <Text
                            style={
                              styles.menuTitle
                            }
                          >
                            Yeniden Adlandır
                          </Text>

                          <Text
                            style={
                              styles.menuSubtitle
                            }
                          >
                            Klasörün ismini
                            değiştir
                          </Text>
                        </View>

                        <Ionicons
                          name="chevron-forward"
                          size={17}
                          color="#C4B5FD"
                        />
                      </TouchableOpacity>

                      <TouchableOpacity
                        style={[
                          styles.menuRow,
                          styles.dangerMenuRow,
                        ]}
                        onPress={() =>
                          handleDeleteFolder(
                            dialogFolder
                          )
                        }
                      >
                        <View
                          style={
                            styles.dangerMenuIcon
                          }
                        >
                          <Ionicons
                            name="trash-outline"
                            size={21}
                            color="#FB7185"
                          />
                        </View>

                        <View
                          style={
                            styles.menuTextWrap
                          }
                        >
                          <Text
                            style={
                              styles.dangerMenuTitle
                            }
                          >
                            Klasörü Sil
                          </Text>

                          <Text
                            style={
                              styles.menuSubtitle
                            }
                          >
                            İçindeki metinler
                            korunacak
                          </Text>
                        </View>
                      </TouchableOpacity>
                    </>
                  )}


                {/* KLASÖRE TAŞIMA PANELİ */}

                {libraryDialog?.kind ===
                  'moveText' &&
                  dialogText && (
                    <>
                      <Text
                        style={
                          styles.dialogDescription
                        }
                      >
                        Metnin hangi klasörde
                        bulunmasını istiyorsun?
                      </Text>

                      <View
                        style={
                          styles.menuTargetCard
                        }
                      >
                        <Ionicons
                          name="document-text"
                          size={23}
                          color="#FEF08A"
                        />

                        <Text
                          style={
                            styles.menuTargetTitle
                          }
                          numberOfLines={2}
                        >
                          {getTextDisplayName(
                            dialogText,
                            library
                          )}
                        </Text>
                      </View>

                      <ScrollView
                        style={
                          styles.folderPickerScroll
                        }
                        showsVerticalScrollIndicator={
                          false
                        }
                        keyboardShouldPersistTaps="handled"
                      >
                        <TouchableOpacity
                          style={[
                            styles.folderChoice,

                            !getTextFolderId(
                              dialogText.id,
                              library
                            ) &&
                              styles.folderChoiceActive,
                          ]}
                          onPress={() =>
                            handleMoveText(
                              dialogText.id,
                              null
                            )
                          }
                          disabled={
                            libraryBusy
                          }
                        >
                          <Ionicons
                            name="home-outline"
                            size={23}
                            color="#C4B5FD"
                          />

                          <View
                            style={
                              styles.menuTextWrap
                            }
                          >
                            <Text
                              style={
                                styles.menuTitle
                              }
                            >
                              Metinlerim
                            </Text>

                            <Text
                              style={
                                styles.menuSubtitle
                              }
                            >
                              Klasörlenmemiş
                              ana liste
                            </Text>
                          </View>

                          {!getTextFolderId(
                            dialogText.id,
                            library
                          ) && (
                            <Ionicons
                              name="checkmark-circle"
                              size={21}
                              color="#FEF08A"
                            />
                          )}
                        </TouchableOpacity>

                        {library.folders.map(
                          (folder) => {
                            const isCurrent =
                              getTextFolderId(
                                dialogText.id,
                                library
                              ) === folder.id;

                            return (
                              <TouchableOpacity
                                key={folder.id}
                                style={[
                                  styles.folderChoice,

                                  isCurrent &&
                                    styles.folderChoiceActive,
                                ]}
                                onPress={() =>
                                  handleMoveText(
                                    dialogText.id,
                                    folder.id
                                  )
                                }
                                disabled={
                                  libraryBusy
                                }
                              >
                                <Ionicons
                                  name="folder"
                                  size={23}
                                  color="#FEF08A"
                                />

                                <View
                                  style={
                                    styles.menuTextWrap
                                  }
                                >
                                  <Text
                                    style={
                                      styles.menuTitle
                                    }
                                    numberOfLines={2}
                                  >
                                    {folder.name}
                                  </Text>

                                  <Text
                                    style={
                                      styles.menuSubtitle
                                    }
                                  >
                                    {folderCounts[
                                      folder.id
                                    ] || 0}
                                    {' '}metin
                                  </Text>
                                </View>

                                {isCurrent ? (
                                  <Ionicons
                                    name="checkmark-circle"
                                    size={21}
                                    color="#FEF08A"
                                  />
                                ) : (
                                  <Ionicons
                                    name="chevron-forward"
                                    size={16}
                                    color="#C4B5FD"
                                  />
                                )}
                              </TouchableOpacity>
                            );
                          }
                        )}

                        {library.folders.length ===
                          0 && (
                            <Text
                              style={
                                styles.noFoldersHint
                              }
                            >
                              Henüz klasörün yok.
                              Metinlerim ekranından
                              yeni bir klasör
                              oluşturabilirsin.
                            </Text>
                          )}
                      </ScrollView>

                      {!!dialogError && (
                        <Text
                          style={
                            styles.formError
                          }
                        >
                          {dialogError}
                        </Text>
                      )}

                      {libraryBusy && (
                        <ActivityIndicator
                          size="small"
                          color="#FEF08A"
                          style={{
                            marginTop: 12,
                          }}
                        />
                      )}
                    </>
                  )}

              </BlurView>
            </KeyboardAvoidingView>
          </Modal>


          {/* MEVCUT ÖZEL LEXIFY UYARI PANELİ */}

          <LexifyAlertModal
            visible={
              alertState.visible
            }
            title={
              alertState.title
            }
            message={
              alertState.message
            }
            variant={
              alertState.variant
            }
            icon={
              alertState.icon
            }
            confirmText={
              alertState.confirmText
            }
            cancelText={
              alertState.cancelText
            }
            confirmDestructive={
              alertState.confirmDestructive
            }
            onConfirm={
              alertState.onConfirm
            }
            onCancel={
              alertState.onCancel
            }
          />

        </SafeAreaView>
      </LinearGradient>
    </ImageBackground>
  );
}


// ======================================================
// STİLLER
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

    paddingTop:
      Platform.OS === 'android'
        ? 36
        : 8,
  },


  // ÜST BAŞLIK

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 12,
    gap: 10,
  },

  iconButtonPlaceholder: {
    width: 38,
  },

  title: {
    flex: 1,
    fontSize: 20,
    fontWeight: 'bold',
    color: '#FDF4FF',
    letterSpacing: 0.3,
    textAlign: 'center',
  },

  addHeaderBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: '#FEF08A',
    alignItems: 'center',
    justifyContent: 'center',
  },

  centerState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
  },

  stateTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#FDF4FF',
    marginTop: 14,
    marginBottom: 8,
  },

  stateSubtitle: {
    fontSize: 14,
    color: '#C4B5FD',
    textAlign: 'center',
    lineHeight: 21,
  },

  retryButton: {
    backgroundColor:
      'rgba(254,240,138,0.12)',
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderRadius: 12,
    marginTop: 14,
  },

  scroll: {
    paddingHorizontal: 20,
    paddingBottom: 32,
  },


  // KÜTÜPHANE ÖZETİ

  librarySummary: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',

    backgroundColor:
      'rgba(196,181,253,0.08)',

    borderRadius: 13,
    paddingVertical: 12,
    marginBottom: 18,

    borderWidth: 1,

    borderColor:
      'rgba(196,181,253,0.12)',
  },

  librarySummaryItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 15,
  },

  librarySummaryText: {
    fontSize: 13,
    color: '#DDD6FE',
    fontWeight: '600',
  },

  summaryDivider: {
    width: 1,
    height: 17,

    backgroundColor:
      'rgba(196,181,253,0.22)',
  },


  // BÖLÜM BAŞLIKLARI

  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 12,
    marginBottom: 12,
    gap: 8,
  },

  sectionTitle: {
    flex: 1,
    color: '#DDD6FE',
    fontSize: 15,
    fontWeight: '600',
  },

  sectionCount: {
    color: '#C4B5FD',
    fontSize: 12,

    backgroundColor:
      'rgba(196,181,253,0.12)',

    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 9,
  },

  newFolderBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,

    backgroundColor:
      'rgba(254,240,138,0.1)',

    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },

  newFolderText: {
    color: '#FEF08A',
    fontSize: 12,
    fontWeight: '600',
  },


  // KLASÖR KARTLARI

  folderCard: {
    flexDirection: 'row',
    alignItems: 'center',

    backgroundColor:
      'rgba(35,20,56,0.58)',

    paddingVertical: 12,
    paddingLeft: 13,
    paddingRight: 7,

    borderRadius: 18,
    marginBottom: 10,
    borderWidth: 1,

    borderColor:
      'rgba(254,240,138,0.24)',

    overflow: 'hidden',
  },

  folderMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },

  folderIconBox: {
    width: 46,
    height: 46,
    borderRadius: 13,

    backgroundColor:
      'rgba(254,240,138,0.1)',

    alignItems: 'center',
    justifyContent: 'center',
  },

  folderInfo: {
    flex: 1,
    gap: 5,
  },

  folderName: {
    color: '#FDF4FF',
    fontSize: 16,
    fontWeight: 'bold',
    lineHeight: 22,
  },

  folderCount: {
    color: '#C4B5FD',
    fontSize: 12,
  },

  moreButton: {
    width: 32,
    minHeight: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
    marginLeft: 4,
  },


  // BOŞ KLASÖR ALANI

  emptyFolderCard: {
    borderWidth: 1,
    borderStyle: 'dashed',

    borderColor:
      'rgba(254,240,138,0.28)',

    backgroundColor:
      'rgba(30,15,50,0.25)',

    borderRadius: 18,
    paddingVertical: 22,
    paddingHorizontal: 15,

    alignItems: 'center',
    marginBottom: 12,
  },

  emptyFolderTitle: {
    color: '#FEF08A',
    fontSize: 15,
    fontWeight: '600',
    marginTop: 10,
  },

  emptyFolderSubtitle: {
    color: '#C4B5FD',
    fontSize: 12,
    textAlign: 'center',
    lineHeight: 18,
    marginTop: 6,
  },


  // AÇIK KLASÖR

  activeFolderBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 13,

    backgroundColor:
      'rgba(254,240,138,0.07)',

    borderWidth: 1,

    borderColor:
      'rgba(254,240,138,0.2)',

    borderRadius: 18,
    padding: 15,
    marginBottom: 14,
  },

  activeFolderIcon: {
    width: 49,
    height: 49,
    borderRadius: 14,

    backgroundColor:
      'rgba(254,240,138,0.12)',

    justifyContent: 'center',
    alignItems: 'center',
  },

  activeFolderName: {
    color: '#FDF4FF',
    fontSize: 18,
    fontWeight: 'bold',
  },


  // YENİ SADE METİN KARTLARI

  textCard: {
    flexDirection: 'row',
    alignItems: 'center',

    backgroundColor:
      'rgba(30,15,50,0.45)',

    paddingVertical: 13,
    paddingLeft: 12,
    paddingRight: 6,

    minHeight: 72,

    borderRadius: 17,
    marginBottom: 10,
    borderWidth: 1,

    borderColor:
      'rgba(254,240,138,0.22)',

    overflow: 'hidden',
  },

  textMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingRight: 6,
  },

  textIconBox: {
    width: 32,
    height: 34,
    borderRadius: 9,

    backgroundColor:
      'rgba(254,240,138,0.07)',

    alignItems: 'center',
    justifyContent: 'center',
  },

  textTitle: {
    color: '#FDF4FF',
    fontSize: 15,
    fontWeight: 'bold',
    lineHeight: 21,
    flex: 1,
  },

  readPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,

    backgroundColor:
      'rgba(254,240,138,0.14)',

    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
  },

  readPillText: {
    color: '#FEF08A',
    fontSize: 12,
    fontWeight: 'bold',
  },


  // BOŞ METİN ALANI

  emptyTextsCard: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 35,
    paddingHorizontal: 20,
  },

  emptyTextsTitle: {
    color: '#FDF4FF',
    fontSize: 17,
    fontWeight: 'bold',
    textAlign: 'center',
    marginTop: 13,
  },

  emptyTextsSubtitle: {
    color: '#C4B5FD',
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 20,
    marginTop: 8,
  },

  emptyBackBtn: {
    marginTop: 16,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 10,

    backgroundColor:
      'rgba(254,240,138,0.1)',
  },


  // MEVCUT OKUYUCU STİLLERİ

  readerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 10,
    gap: 10,
  },

  iconButton: {
    padding: 8,

    backgroundColor:
      'rgba(255,255,255,0.08)',

    borderRadius: 12,
  },

  readerTitle: {
    flex: 1,
    color: '#FDF4FF',
    fontSize: 18,
    fontWeight: 'bold',
  },

  fontControls: {
    flexDirection: 'row',
    gap: 6,
  },

  fontBtn: {
    backgroundColor:
      'rgba(254,240,138,0.14)',

    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 1,

    borderColor:
      'rgba(254,240,138,0.3)',
  },

  fontBtnText: {
    color: '#FEF08A',
    fontSize: 13,
    fontWeight: 'bold',
  },


  // MEVCUT YOUTUBE OYNATICISI

  youtubeWrapper: {
    paddingHorizontal: 18,
    marginBottom: 10,
  },

  youtubeFrame: {
    borderRadius: 18,
    overflow: 'hidden',
    borderWidth: 1.5,

    borderColor:
      'rgba(45,212,191,0.45)',

    backgroundColor: '#000',
  },

  readerHintBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 18,
    marginBottom: 10,
  },

  readerHintText: {
    color: '#C4B5FD',
    fontSize: 12,
    textAlign: 'center',
  },

  readerScroll: {
    paddingHorizontal: 18,
    paddingBottom: 32,
    gap: 12,
  },

  sentenceCard: {
    backgroundColor:
      'rgba(30,15,50,0.55)',

    padding: 18,
    borderRadius: 22,
    borderWidth: 1,

    borderColor:
      'rgba(254,240,138,0.22)',

    overflow: 'hidden',
  },

  sentenceCardActive: {
    backgroundColor:
      'rgba(45,212,191,0.09)',

    borderWidth: 1.5,

    borderColor:
      'rgba(45,212,191,0.55)',
  },

  sentenceTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },

  sentenceSpeakBtn: {
    alignItems: 'center',
    justifyContent: 'center',

    backgroundColor:
      'rgba(255,255,255,0.08)',

    padding: 7,
    borderRadius: 50,
    marginTop: 2,
  },

  sentenceSpeakBtnActive: {
    backgroundColor:
      'rgba(45,212,191,0.2)',

    borderWidth: 1,

    borderColor:
      'rgba(45,212,191,0.5)',
  },

  readerText: {
    color: '#F8FAFC',
    letterSpacing: 0.2,
  },

  highlightedWord: {
    color: '#FEF08A',
    fontWeight: 'bold',
    textDecorationLine: 'underline',
  },

  spokenWord: {
    color: '#2DD4BF',
    fontWeight: 'bold',
  },

  trSection: {
    marginTop: 10,
    borderTopWidth: 1,

    borderTopColor:
      'rgba(196,181,253,0.16)',

    paddingTop: 8,
  },

  trToggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 5,

    backgroundColor:
      'rgba(196,181,253,0.12)',

    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 8,
  },

  trToggleText: {
    color: '#DDD6FE',
    fontSize: 11,
    fontWeight: '600',
  },

  sentenceTrText: {
    color: '#FEF08A',
    fontSize: 14,
    fontStyle: 'italic',
    lineHeight: 20,
    marginTop: 8,
  },


  // MEVCUT YENİ METİN MODALI

  modalBackdrop: {
    flex: 1,

    backgroundColor:
      'rgba(0,0,0,0.65)',

    justifyContent: 'flex-end',
    padding: 16,
  },

  lookupCard: {
    backgroundColor:
      'rgba(26,11,46,0.96)',

    borderRadius: 28,
    padding: 22,
    borderWidth: 1.5,

    borderColor:
      'rgba(254,240,138,0.35)',

    overflow: 'hidden',
  },

  lookupHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
    gap: 10,
  },

  lookupWordTitle: {
    flex: 1,
    color: '#FDF4FF',
    fontSize: 22,
    fontWeight: 'bold',
    textTransform: 'capitalize',
  },

  addWordBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,

    backgroundColor: '#FEF08A',

    paddingVertical: 14,
    borderRadius: 14,
    marginTop: 14,
  },

  addWordBtnText: {
    color: '#1E1B4B',
    fontSize: 15,
    fontWeight: 'bold',
  },

  input: {
    backgroundColor:
      'rgba(0,0,0,0.35)',

    borderRadius: 14,
    padding: 14,
    color: '#FDF4FF',
    fontSize: 15,
    borderWidth: 1,

    borderColor:
      'rgba(167,139,250,0.35)',
  },

  destinationInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,

    backgroundColor:
      'rgba(254,240,138,0.08)',

    padding: 10,
    borderRadius: 10,
    marginBottom: 12,
  },

  destinationText: {
    flex: 1,
    color: '#FEF08A',
    fontSize: 12,
    lineHeight: 17,
  },


  // YENİ KÜTÜPHANE MODALLARI

  libraryModalBackdrop: {
    flex: 1,

    backgroundColor:
      'rgba(0,0,0,0.65)',

    justifyContent: 'flex-end',
    padding: 16,
  },

  libraryModalCard: {
    backgroundColor:
      'rgba(26,11,46,0.97)',

    borderRadius: 26,
    padding: 20,
    borderWidth: 1.5,

    borderColor:
      'rgba(254,240,138,0.32)',

    maxHeight: '85%',
    overflow: 'hidden',
  },

  modalHandle: {
    alignSelf: 'center',
    width: 34,
    height: 4,
    borderRadius: 3,

    backgroundColor:
      'rgba(196,181,253,0.35)',

    marginBottom: 17,
  },

  libraryModalTitle: {
    color: '#FDF4FF',
    fontSize: 19,
    fontWeight: 'bold',
    flex: 1,
  },

  modalCloseButton: {
    width: 34,
    height: 34,
    borderRadius: 10,

    backgroundColor:
      'rgba(196,181,253,0.1)',

    justifyContent: 'center',
    alignItems: 'center',
  },

  dialogIconCircle: {
    width: 58,
    height: 58,
    borderRadius: 19,

    backgroundColor:
      'rgba(254,240,138,0.1)',

    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
    marginVertical: 8,
  },

  dialogDescription: {
    color: '#C4B5FD',
    fontSize: 13,
    lineHeight: 21,
    textAlign: 'center',
    marginBottom: 18,
    marginTop: 4,
  },

  formError: {
    color: '#FDA4AF',
    fontSize: 12,
    lineHeight: 18,
    marginTop: 9,
  },

  modalActionRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 18,
  },

  secondaryModalButton: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 48,

    backgroundColor:
      'rgba(196,181,253,0.09)',

    borderWidth: 1,

    borderColor:
      'rgba(196,181,253,0.23)',

    borderRadius: 13,
  },

  secondaryModalButtonText: {
    color: '#DDD6FE',
    fontSize: 14,
    fontWeight: '600',
  },

  primaryModalButton: {
    flex: 1,
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,

    backgroundColor: '#FEF08A',

    borderRadius: 13,
  },

  disabledButton: {
    opacity: 0.6,
  },


  // ÜÇ NOKTA MENÜSÜ

  menuTargetCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,

    backgroundColor:
      'rgba(254,240,138,0.07)',

    borderRadius: 13,
    padding: 14,
    marginBottom: 13,
  },

  menuTargetTitle: {
    flex: 1,
    color: '#FEF08A',
    fontSize: 15,
    fontWeight: '600',
    lineHeight: 21,
  },

  menuRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,

    backgroundColor:
      'rgba(196,181,253,0.06)',

    borderWidth: 1,

    borderColor:
      'rgba(196,181,253,0.1)',

    padding: 11,
    borderRadius: 14,
    marginBottom: 9,
    minHeight: 67,
  },

  menuIconBox: {
    width: 39,
    height: 39,
    borderRadius: 11,

    backgroundColor:
      'rgba(254,240,138,0.1)',

    alignItems: 'center',
    justifyContent: 'center',
  },

  menuTextWrap: {
    flex: 1,
    gap: 4,
  },

  menuTitle: {
    color: '#FDF4FF',
    fontSize: 14,
    fontWeight: '600',
  },

  menuSubtitle: {
    color: '#C4B5FD',
    fontSize: 11,
    lineHeight: 16,
  },

  dangerMenuRow: {
    backgroundColor:
      'rgba(244,63,94,0.06)',

    borderColor:
      'rgba(244,63,94,0.14)',
  },

  dangerMenuIcon: {
    width: 39,
    height: 39,
    borderRadius: 11,

    backgroundColor:
      'rgba(244,63,94,0.12)',

    alignItems: 'center',
    justifyContent: 'center',
  },

  dangerMenuTitle: {
    color: '#FB7185',
    fontSize: 14,
    fontWeight: '600',
  },


  // KLASÖR SEÇİMİ

  folderPickerScroll: {
    maxHeight: 340,
  },

  folderChoice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 13,
    marginBottom: 8,
    borderRadius: 13,

    backgroundColor:
      'rgba(196,181,253,0.06)',

    borderWidth: 1,

    borderColor:
      'rgba(196,181,253,0.12)',
  },

  folderChoiceActive: {
    backgroundColor:
      'rgba(254,240,138,0.1)',

    borderColor:
      'rgba(254,240,138,0.4)',
  },

  noFoldersHint: {
    color: '#C4B5FD',
    fontSize: 12,
    lineHeight: 19,
    textAlign: 'center',
    paddingVertical: 16,
    paddingHorizontal: 10,
  },
});