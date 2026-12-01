export type CEFRLevel =
  | 'A1'
  | 'A2'
  | 'B1'
  | 'B2'
  | 'C1'
  | 'C2';

export type VocabularyCategory =
  | 'word'
  | 'phrasal_verb'
  | 'idiom';

export interface UniversalWordTiming {
  text: string;
  start: number;
  end: number;
  probability?: number;
}

export interface UniversalVideoSegment {
  text: string;
  start: number;
  end: number;
  words?: UniversalWordTiming[];
  translation?: string;
}

export interface UniversalAnalyzedWord {
  kelime: string;
  kok?: string;
  kategori?: VocabularyCategory;
  seviye?: CEFRLevel;
  tur?: string;
  fonetik?: string;
  turkce_ceviri?: string;
  ingilizce_tanim?: string;
  ornek_cumle?: string;
  ornek_ceviri?: string;
  baglam?: string;
  baglam_ceviri?: string;
  seviye_tahmini?: boolean;
  veri_kaynagi?: string;
}

export interface UniversalVideoData {
  basarili: boolean;
  source_type: string;
  source_url: string;
  video_url: string;
  provider?: string;
  ham_metin: string;
  duration: number;
  segments: UniversalVideoSegment[];
  word_timings: UniversalWordTiming[];
  has_word_timings: boolean;
  kelime_sayisi?: number;
  hata?: string;

  language_analysis_success?: boolean;
  language_analysis_error?: string;

  kullanici_seviyesi?: CEFRLevel;

  bulunan_kelimeler?: UniversalAnalyzedWord[];

  analyzed_word_count?: number;

  cefr_dagilimi?: Partial<
    Record<CEFRLevel, number>
  >;

  analysis_version?: string;

  audio_mode?: 'original_video';

  tts_enabled?: boolean;
}

export interface VocabularyMatch {
  startIndex: number;
  endIndex: number;
  entry: UniversalAnalyzedWord;
}


// ======================================================
// CEFR RENKLERİ
// ======================================================

export const CEFR_COLORS: Record<
  CEFRLevel,
  string
> = {
  A1: '#86EFAC',
  A2: '#4ADE80',
  B1: '#FDE047',
  B2: '#FB923C',
  C1: '#C084FC',
  C2: '#F472B6',
};

export function getCEFRColor(
  level?: string
): string {
  return (
    CEFR_COLORS[level as CEFRLevel] ||
    '#C4B5FD'
  );
}

export function getVocabularyCategoryLabel(
  category?: string
): string {
  if (category === 'phrasal_verb') {
    return 'Phrasal Verb';
  }

  if (category === 'idiom') {
    return 'Deyim';
  }

  return 'Kelime';
}


// ======================================================
// VİDEO ZAMAN FORMATI
// ======================================================

export function formatVideoTime(
  seconds: number
): string {

  const safeSeconds =
    Number.isFinite(seconds)
      ? Math.max(0, Math.floor(seconds))
      : 0;

  const hours =
    Math.floor(safeSeconds / 3600);

  const minutes =
    Math.floor((safeSeconds % 3600) / 60);

  const remaining = safeSeconds % 60;

  const mm =
    String(minutes).padStart(2, '0');

  const ss =
    String(remaining).padStart(2, '0');

  return hours > 0
    ? `${hours}:${mm}:${ss}`
    : `${mm}:${ss}`;
}


// ======================================================
// AKTİF CÜMLE
// ======================================================

export function findActiveSegment(
  segments: UniversalVideoSegment[],
  currentTime: number
): number {

  if (!Number.isFinite(currentTime)) {
    return -1;
  }

  for (
    let index = segments.length - 1;
    index >= 0;
    index--
  ) {

    const segment = segments[index];

    if (
      currentTime >= segment.start &&
      currentTime < segment.end
    ) {
      return index;
    }
  }

  return -1;
}


// ======================================================
// AKTİF KELİME
// ======================================================

export function findActiveWord(
  words: UniversalWordTiming[],
  currentTime: number
): number {

  if (!Number.isFinite(currentTime)) {
    return -1;
  }

  for (
    let index = 0;
    index < words.length;
    index++
  ) {

    const word = words[index];

    if (
      currentTime >= word.start &&
      currentTime < word.end
    ) {
      return index;
    }
  }

  return -1;
}


// ======================================================
// CÜMLELERİ AYIR
// ======================================================

export function splitVideoSentences(
  segments: UniversalVideoSegment[]
): UniversalVideoSegment[] {

  const result: UniversalVideoSegment[] = [];

  for (const segment of segments) {

    const words = segment.words || [];

    if (words.length === 0) {

      result.push(segment);

      continue;
    }

    let sentenceWords:
      UniversalWordTiming[] = [];

    const localSentences:
      UniversalVideoSegment[] = [];

    const flush = () => {

      if (sentenceWords.length === 0) {
        return;
      }

      const firstWord = sentenceWords[0];

      const lastWord =
        sentenceWords[sentenceWords.length - 1];

      localSentences.push({
        text: sentenceWords
          .map(word => word.text.trim())
          .join(' '),

        start: firstWord.start,
        end: lastWord.end,

        words: [...sentenceWords],
      });

      sentenceWords = [];
    };

    for (const word of words) {

      sentenceWords.push(word);

      const text = word.text.trim();

      const endsSentence =
        /[.!?]["'”’)]*$/.test(text);

      const isAbbreviation =
        /^(Mr|Mrs|Ms|Dr|Prof|Sr|Jr|St|vs|etc)\.$/i
          .test(text) ||
        /^(?:[A-Za-z]\.)+$/.test(text);

      if (
        endsSentence &&
        !isAbbreviation
      ) {
        flush();
      }
    }

    flush();

    if (
      localSentences.length === 1 &&
      segment.translation
    ) {
      localSentences[0].translation =
        segment.translation;
    }

    result.push(...localSentences);
  }

  return result;
}


// ======================================================
// KELİME NORMALİZASYONU
// ======================================================

export function normalizeVocabularyWord(
  value: string
): string {

  return String(value || '')
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/^[^a-z0-9]+/, '')
    .replace(/[^a-z0-9]+$/, '')
    .trim();
}

export function normalizeVocabularyPhrase(
  value: string
): string {

  return String(value || '')
    .split(/\s+/)
    .map(normalizeVocabularyWord)
    .filter(Boolean)
    .join(' ');
}


// ======================================================
// PHRASAL VERB VE DEYİMLERİ EŞLEŞTİR
// ======================================================

export function findVocabularyMatches(
  words: string[],
  entries: UniversalAnalyzedWord[],
  sentence?: string
): VocabularyMatch[] {

  const normalizedWords = words.map(
    normalizeVocabularyWord
  );

  const normalizedSentence =
    normalizeVocabularyPhrase(sentence || '');

  const candidates = (entries || [])
    .filter(entry => !!entry.kelime)

    .map(entry => ({
      entry,

      tokens: normalizeVocabularyPhrase(
        entry.kelime
      ).split(' ').filter(Boolean),

      contextMatches:
        !!normalizedSentence &&
        normalizeVocabularyPhrase(
          entry.baglam || ''
        ) === normalizedSentence,
    }))

    .filter(item => item.tokens.length > 0)

    .sort((a, b) => {

      const lengthDifference =
        b.tokens.length - a.tokens.length;

      if (lengthDifference !== 0) {
        return lengthDifference;
      }

      return (
        Number(b.contextMatches) -
        Number(a.contextMatches)
      );
    });

  const matches: VocabularyMatch[] = [];

  let index = 0;

  while (index < normalizedWords.length) {

    let matched = false;

    for (const candidate of candidates) {

      const length = candidate.tokens.length;

      if (
        index + length >
        normalizedWords.length
      ) {
        continue;
      }

      let same = true;

      for (
        let offset = 0;
        offset < length;
        offset++
      ) {

        if (
          normalizedWords[index + offset] !==
          candidate.tokens[offset]
        ) {
          same = false;
          break;
        }
      }

      if (!same) continue;

      matches.push({
        startIndex: index,

        endIndex: index + length - 1,

        entry: candidate.entry,
      });

      index += length;

      matched = true;

      break;
    }

    if (!matched) {
      index++;
    }
  }

  return matches;
}


// ======================================================
// KELİMENİN ANALİZ BİLGİSİNİ BUL
// ======================================================

export function findVocabularyEntry(
  word: string,
  entries: UniversalAnalyzedWord[]
): UniversalAnalyzedWord | undefined {

  const normalized =
    normalizeVocabularyPhrase(word);

  return (entries || []).find(entry =>
    normalizeVocabularyPhrase(
      entry.kelime
    ) === normalized
  );
}


// ======================================================
// KELİME ANALİZİ İSTATİSTİKLERİ
// ======================================================

export function getVocabularyStatistics(
  entries: UniversalAnalyzedWord[]
) {

  const validEntries = entries || [];

  const levels: Record<CEFRLevel, number> = {
    A1: 0,
    A2: 0,
    B1: 0,
    B2: 0,
    C1: 0,
    C2: 0,
  };

  let words = 0;
  let phrasalVerbs = 0;
  let idioms = 0;

  for (const entry of validEntries) {

    if (
      entry.kategori === 'phrasal_verb'
    ) {
      phrasalVerbs++;

    } else if (
      entry.kategori === 'idiom'
    ) {
      idioms++;

    } else {
      words++;
    }

    const level = entry.seviye;

    if (
      level &&
      Object.prototype.hasOwnProperty.call(
        levels,
        level
      )
    ) {
      levels[level]++;
    }
  }

  return {
    total: validEntries.length,
    words,
    phrasalVerbs,
    idioms,
    levels,
  };
}