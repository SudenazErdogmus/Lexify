import os
import math
import time
import threading
import re

from pathlib import Path
from faster_whisper import WhisperModel


# ======================================================
# LEXIFY UNIVERSAL TRANSCRIPTION SERVICE V4
# Akilli konusma ve halusinasyon filtresi
# ======================================================

MODEL_NAME = "small.en"

DEVICE = "cpu"

COMPUTE_TYPE = "int8"

CPU_THREADS = max(
    1,
    min(8, (os.cpu_count() or 4) - 1)
)

MAX_FILE_SIZE = 500 * 1024 * 1024

TRANSCRIPTION_VERSION = "whisper_v4"

SUPPORTED_EXTENSIONS = {
    ".mp4",
    ".m4v",
    ".webm",
    ".mov",
    ".mkv",
    ".mp3",
    ".wav",
    ".m4a",
    ".aac",
    ".ogg",
    ".flac",
}


# ======================================================
# KONUSMA GUVEN ESİKLERİ
# ======================================================

HIGH_NO_SPEECH_THRESHOLD = 0.80

LOW_WORD_CONFIDENCE_THRESHOLD = 0.40

SHORT_SEGMENT_MAX_WORDS = 2

SHORT_SEGMENT_CONFIDENCE_THRESHOLD = 0.30

SHORT_SEGMENT_NO_SPEECH_THRESHOLD = 0.60

HALLUCINATION_SILENCE_THRESHOLD = 2.0


_model = None

_model_lock = threading.Lock()

_transcription_lock = threading.Lock()


# ======================================================
# WHISPER MODELINI YUKLE
# ======================================================

def get_whisper_model():

    global _model

    if _model is not None:
        return _model

    with _model_lock:

        if _model is None:

            print(
                "[Lexify Universal Video] "
                f"{MODEL_NAME} modeli yukleniyor..."
            )

            _model = WhisperModel(
                MODEL_NAME,
                device=DEVICE,
                compute_type=COMPUTE_TYPE,
                cpu_threads=CPU_THREADS,
                num_workers=1,
            )

            print(
                "[Lexify Universal Video] "
                "Whisper modeli hazir."
            )

    return _model


# ======================================================
# MODEL DURUMU
# ======================================================

def get_transcription_status():

    return {
        "basarili": True,

        "model": MODEL_NAME,

        "device": DEVICE,

        "compute_type": COMPUTE_TYPE,

        "cpu_threads": CPU_THREADS,

        "model_loaded": _model is not None,

        "word_timestamps": True,

        "language": "en",

        "transcription_version": (
            TRANSCRIPTION_VERSION
        ),

        "vad_filter": False,

        "full_audio_scan": True,

        "hallucination_filter": True,

        "hallucination_silence_threshold": (
            HALLUCINATION_SILENCE_THRESHOLD
        ),
    }


# ======================================================
# GUVENLI SAYISAL DEGER
# ======================================================

def safe_float(value, default=None):

    try:

        number = float(value)

        if not math.isfinite(number):
            return default

        return number

    except (
        TypeError,
        ValueError,
        OverflowError,
    ):

        return default


# ======================================================
# GUVENLI ZAMAN DAMGASI
# ======================================================

def normalize_timestamp(value):

    number = safe_float(value)

    if number is None:
        return None

    if number < 0:
        return None

    return round(number, 3)


# ======================================================
# MEDYA DOSYASINI DOGRULA
# ======================================================

def validate_media_file(file_path):

    try:

        path = Path(file_path).resolve()

        if not path.is_file():

            return {
                "basarili": False,
                "hata": "Medya dosyasi bulunamadi.",
            }

        if (
            path.suffix.lower()
            not in SUPPORTED_EXTENSIONS
        ):

            return {
                "basarili": False,
                "hata": (
                    "Medya formati desteklenmiyor."
                ),
            }

        file_size = path.stat().st_size

        if file_size <= 0:

            return {
                "basarili": False,
                "hata": "Medya dosyasi bos.",
            }

        if file_size > MAX_FILE_SIZE:

            return {
                "basarili": False,
                "hata": (
                    "Medya dosyasi 500 MB "
                    "sinirini asiyor."
                ),
            }

        return {
            "basarili": True,
            "path": str(path),
            "file_size": file_size,
        }

    except (
        TypeError,
        ValueError,
        OSError,
    ):

        return {
            "basarili": False,
            "hata": "Gecersiz medya dosyasi.",
        }


# ======================================================
# KELIME GUVEN SKORLARI
# ======================================================

def get_segment_confidence(segment):

    probabilities = []

    for word in (segment.words or []):

        probability = safe_float(
            getattr(
                word,
                "probability",
                None,
            )
        )

        if probability is None:
            continue

        if 0 <= probability <= 1:
            probabilities.append(
                probability
            )

    average_confidence = (
        sum(probabilities)
        / len(probabilities)
        if probabilities
        else None
    )

    no_speech_probability = safe_float(
        getattr(
            segment,
            "no_speech_prob",
            None,
        )
    )

    average_log_probability = safe_float(
        getattr(
            segment,
            "avg_logprob",
            None,
        )
    )

    return {
        "average_word_confidence": (
            average_confidence
        ),

        "no_speech_probability": (
            no_speech_probability
        ),

        "average_log_probability": (
            average_log_probability
        ),
    }


# ======================================================
# AKILLI HALUSINASYON FILTRESI
# ======================================================

def is_suspicious_segment(segment):

    text = (
        segment.text or ""
    ).strip()

    if not text:

        return True, "empty_segment"

    lexical_words = re.findall(
        r"[A-Za-z]+(?:['’\-][A-Za-z]+)*",
        text,
    )

    word_count = len(
        lexical_words
    )

    if word_count == 0:

        return True, "no_lexical_words"

    confidence = get_segment_confidence(
        segment
    )

    average_confidence = confidence[
        "average_word_confidence"
    ]

    no_speech_probability = confidence[
        "no_speech_probability"
    ]

    # Guven bilgisi eksikse gercek konusmayi
    # yanlislikla silmemek icin segmenti koru.

    if (
        average_confidence is None
        or no_speech_probability is None
    ):

        return False, None

    # KURAL 1:
    # Konusma olmama ihtimali yuksek
    # VE kelime guveni dusukse.

    if (
        no_speech_probability
        >= HIGH_NO_SPEECH_THRESHOLD

        and average_confidence
        < LOW_WORD_CONFIDENCE_THRESHOLD
    ):

        return True, (
            "high_no_speech_low_confidence"
        )

    # KURAL 2:
    # Bir veya iki kelimelik supheli
    # konusmalari daha dikkatli kontrol et.
    #
    # Gercek "Yes", "No", "Stop", "Hello"
    # gibi tek kelimeler otomatik silinmez.

    if (
        word_count
        <= SHORT_SEGMENT_MAX_WORDS

        and average_confidence
        < SHORT_SEGMENT_CONFIDENCE_THRESHOLD

        and no_speech_probability
        >= SHORT_SEGMENT_NO_SPEECH_THRESHOLD
    ):

        return True, (
            "short_low_confidence_segment"
        )

    return False, None


# ======================================================
# SEGMENTLERI ISLE
# ======================================================

def process_segments(
    segments,
    filtered_segments=None,
):

    result_segments = []

    for segment in segments:

        text = (
            segment.text or ""
        ).strip()

        if not text:
            continue

        suspicious, reason = (
            is_suspicious_segment(segment)
        )

        confidence = get_segment_confidence(
            segment
        )

        if suspicious:

            rejected = {
                "text": text,

                "start": normalize_timestamp(
                    segment.start
                ),

                "end": normalize_timestamp(
                    segment.end
                ),

                "reason": reason,

                **confidence,
            }

            if filtered_segments is not None:

                filtered_segments.append(
                    rejected
                )

            print(
                "[Lexify Speech Filter] "
                f"Supheli segment kaldirildi: "
                f"{text!r} | "
                f"Guven: "
                f"{confidence['average_word_confidence']} "
                f"| No speech: "
                f"{confidence['no_speech_probability']}"
            )

            continue

        segment_start = normalize_timestamp(
            segment.start
        )

        segment_end = normalize_timestamp(
            segment.end
        )

        if (
            segment_start is None
            or segment_end is None
            or segment_end <= segment_start
        ):

            continue

        words = []

        for word in (segment.words or []):

            word_text = (
                word.word or ""
            ).strip()

            if not word_text:
                continue

            word_start = normalize_timestamp(
                word.start
            )

            word_end = normalize_timestamp(
                word.end
            )

            if (
                word_start is None
                or word_end is None
                or word_end <= word_start
            ):

                continue

            word_data = {
                "text": word_text,

                "start": word_start,

                "end": word_end,
            }

            probability = safe_float(
                getattr(
                    word,
                    "probability",
                    None,
                )
            )

            if (
                probability is not None
                and 0 <= probability <= 1
            ):

                word_data["probability"] = round(
                    probability,
                    4,
                )

            words.append(
                word_data
            )

        result_segments.append({

            "text": text,

            "start": segment_start,

            "end": segment_end,

            "words": words,

        })

    return result_segments


# ======================================================
# WHISPER ANALIZI
# ======================================================

def run_whisper(
    model,
    media_path,
    use_vad=False,
    filtered_segments=None,
):

    options = {

        "language": "en",

        "task": "transcribe",

        "beam_size": 5,

        "word_timestamps": True,

        "vad_filter": use_vad,

        "condition_on_previous_text": False,

        "temperature": 0.0,

        "compression_ratio_threshold": 2.4,

        "log_prob_threshold": -1.0,

        "no_speech_threshold": 0.6,

        "hallucination_silence_threshold": (
            HALLUCINATION_SILENCE_THRESHOLD
        ),
    }

    if use_vad:

        options["vad_parameters"] = {

            "threshold": 0.30,

            "min_speech_duration_ms": 150,

            "min_silence_duration_ms": 500,

            "speech_pad_ms": 600,
        }

    segments, info = model.transcribe(
        media_path,
        **options,
    )

    processed_segments = process_segments(
        segments,
        filtered_segments=filtered_segments,
    )

    return processed_segments, info


# ======================================================
# INGILIZCE KONUSMALARI ANALIZ ET
# ======================================================

def transcribe_media(file_path):

    validation = validate_media_file(
        file_path
    )

    if not validation["basarili"]:

        return validation

    start_time = time.perf_counter()

    media_path = validation["path"]

    filtered_segments = []

    try:

        model = get_whisper_model()

        print(
            "[Lexify Universal Video] "
            "Akilli tam ses taramasi baslatildi."
        )

        analysis_mode = (
            "full_audio_scan"
        )

        with _transcription_lock:

            result_segments, info = run_whisper(
                model,
                media_path,
                use_vad=False,
                filtered_segments=filtered_segments,
            )

            # Ilk taramada hic guvenilir konusma
            # bulunamazsa hassas VAD ile tekrar dene.

            if not result_segments:

                print(
                    "[Lexify Universal Video] "
                    "Alternatif hassas VAD taramasi..."
                )

                filtered_segments = []

                result_segments, info = (
                    run_whisper(
                        model,
                        media_path,
                        use_vad=True,
                        filtered_segments=filtered_segments,
                    )
                )

                analysis_mode = (
                    "sensitive_vad_fallback"
                )

        if not result_segments:

            return {
                "basarili": False,

                "hata": (
                    "Videoda guvenilir Ingilizce "
                    "konusma bulunamadi."
                ),

                "segments": [],

                "word_timings": [],

                "filtered_segment_count": len(
                    filtered_segments
                ),
            }

        result_segments.sort(
            key=lambda item: item["start"]
        )

        all_words = []

        for segment in result_segments:

            all_words.extend(
                segment["words"]
            )

        all_words.sort(
            key=lambda item: item["start"]
        )

        full_text = " ".join(
            item["text"]
            for item in result_segments
        ).strip()

        elapsed_time = round(
            time.perf_counter() - start_time,
            2,
        )

        duration = safe_float(
            getattr(info, "duration", 0),
            0,
        )

        if duration <= 0:

            duration = max(
                item["end"]
                for item in result_segments
            )

        print(
            "[Lexify Universal Video] "
            f"Analiz tamamlandi: "
            f"{elapsed_time} saniye"
        )

        print(
            "[Lexify Universal Video] "
            f"{len(result_segments)} segment, "
            f"{len(all_words)} zaman damgali kelime."
        )

        print(
            "[Lexify Speech Filter] "
            f"{len(filtered_segments)} "
            "supheli segment filtrelendi."
        )

        return {

            "basarili": True,

            "ham_metin": full_text,

            "segments": result_segments,

            "word_timings": all_words,

            "has_word_timings": bool(
                all_words
            ),

            "duration": round(
                duration,
                3,
            ),

            "language": "en",

            "segment_count": len(
                result_segments
            ),

            "kelime_sayisi": len(
                full_text.split()
            ),

            "timing_type": "whisper_word",

            "model": MODEL_NAME,

            "processing_seconds": elapsed_time,

            "source": "faster_whisper",

            "transcription_version": (
                TRANSCRIPTION_VERSION
            ),

            "analysis_mode": analysis_mode,

            "hallucination_filter": True,

            "filtered_segment_count": len(
                filtered_segments
            ),
        }

    except Exception as error:

        print(
            "[Lexify Universal Video] "
            f"Analiz hatasi: {error}"
        )

        return {

            "basarili": False,

            "hata": (
                "Video konusma analizi "
                "tamamlanamadi."
            ),

            "segments": [],

            "word_timings": [],
        }