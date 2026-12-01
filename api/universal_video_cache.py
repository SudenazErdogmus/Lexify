import time

from datetime import timedelta

from django.db import DatabaseError
from django.db.models import F
from django.utils import timezone

from .models import GlobalVideoAnalysis

from .universal_transcription_service import (
    MODEL_NAME,
    TRANSCRIPTION_VERSION,
)


# ======================================================
# LEXIFY GLOBAL VIDEO CACHE V1
# ======================================================

CACHE_VERSION = "video_cache_v1"

CACHE_EXPIRATION_DAYS = 30

CACHE_ALLOWED_HOSTS = {
    "download.blender.org",
    "media.xiph.org",
    "interactive-examples.mdn.mozilla.net",
}


def is_cacheable(validation):

    return (
        validation.get("basarili") is True

        and validation.get("hostname")
        in CACHE_ALLOWED_HOSTS

        and validation.get("source_type")
        == "direct_video"

        and not validation.get(
            "use_existing_system"
        )

        and "?" not in validation.get(
            "video_url", ""
        )

        and "#" not in validation.get(
            "video_url", ""
        )
    )


def get_cache_key(
    video_url,
    media_version="universal_media_v2",
):

    return GlobalVideoAnalysis.generate_cache_key(
        video_url=video_url,

        transcription_version=(
            TRANSCRIPTION_VERSION
        ),

        transcription_model=MODEL_NAME,

        audio_language="en",

        media_version=media_version,
    )


# ======================================================
# KAYNAK SURUMUNU KONTROL ET
# ======================================================

def source_matches(record, fingerprint):

    if not fingerprint:
        return False

    etag = fingerprint.get("etag", "")

    last_modified = fingerprint.get(
        "last_modified", ""
    )

    content_length = fingerprint.get(
        "content_length", 0
    )

    if (
        not etag

        or etag.startswith("W/")

        or not record.source_etag
    ):
        return False

    if etag != record.source_etag:
        return False

    if (
        not content_length

        or content_length
        != record.source_content_length
    ):
        return False

    if (
        record.source_last_modified
        != last_modified
    ):
        return False

    return True


# ======================================================
# GLOBAL CACHE OKU
# ======================================================

def get_cached_video_analysis(
    validation,
    fingerprint,
    media_version="universal_media_v2",
):

    if not is_cacheable(validation):
        return None

    started = time.perf_counter()

    try:

        cache_key = get_cache_key(
            validation["video_url"],
            media_version,
        )

        record = (
            GlobalVideoAnalysis.objects
            .filter(
                cache_key=cache_key,
                is_active=True,
                audio_language_verified=True,
                audio_language="en",
            )
            .first()
        )

        if record is None:
            return None

        if record.is_expired:
            return None

        if not source_matches(
            record,
            fingerprint,
        ):
            return None

        if (
            not record.original_text

            or not record.segments

            or not record.word_timings
        ):
            return None

        GlobalVideoAnalysis.objects.filter(
            pk=record.pk
        ).update(
            hit_count=F("hit_count") + 1,
            last_accessed_at=timezone.now(),
        )

        elapsed = round(
            time.perf_counter() - started,
            4,
        )

        print(
            "[Lexify Video Cache] "
            f"CACHE HIT: {elapsed} saniye"
        )

        return {

            **record.analysis_metadata,

            "basarili": True,

            "ham_metin": (
                record.original_text
            ),

            "segments": record.segments,

            "word_timings": (
                record.word_timings
            ),

            "has_word_timings": bool(
                record.word_timings
            ),

            "duration": record.duration,

            "segment_count": (
                record.segment_count
            ),

            "kelime_sayisi": (
                record.word_count
            ),

            "filtered_segment_count": (
                record.filtered_segment_count
            ),

            "language": "en",

            "timing_type": "whisper_word",

            "model": (
                record.transcription_model
            ),

            "transcription_version": (
                record.transcription_version
            ),

            "media_version": (
                record.media_version
            ),

            "source_type": "direct_video",

            "source_url": validation[
                "source_url"
            ],

            "video_url": validation[
                "video_url"
            ],

            "provider": record.provider,

            "resolved_from_web_page": bool(
                validation.get(
                    "resolved_from_web_page",
                    False,
                )
            ),

            "audio_language": "en",

            "audio_language_verified": True,

            "audio_track_index": (
                record.audio_track_index
            ),

            "audio_mode": "original_video",

            "tts_enabled": False,

            "cache_hit": True,

            "cache_version": CACHE_VERSION,

            "cache_lookup_seconds": elapsed,

            "original_processing_seconds": (
                record.processing_seconds
            ),

            "processing_seconds": elapsed,
        }

    except DatabaseError as error:

        print(
            "[Lexify Video Cache] "
            f"Okuma hatasi: {error}"
        )

        return None


# ======================================================
# GLOBAL CACHE KAYDET
# ======================================================

def save_video_analysis(
    validation,
    result,
    fingerprint,
    media_version="universal_media_v2",
):

    if not is_cacheable(validation):
        return False

    if not result.get("basarili"):
        return False

    if (
        result.get("audio_language_verified")
        is not True

        or result.get("audio_language") != "en"

        or result.get("transcription_version")
        != TRANSCRIPTION_VERSION

        or result.get("model") != MODEL_NAME
    ):
        return False

    if (
        not result.get("ham_metin")

        or not result.get("segments")

        or not result.get("word_timings")
    ):
        return False

    fingerprint = fingerprint or {}

    etag = fingerprint.get("etag", "")

    content_length = fingerprint.get(
        "content_length", 0
    )

    if (
        not etag

        or etag.startswith("W/")

        or not content_length
    ):
        return False

    cache_key = get_cache_key(
        validation["video_url"],
        media_version,
    )

    metadata_keys = (
        "source",
        "analysis_mode",
        "hallucination_filter",
        "audio_verification_method",
        "audio_track_count",
        "audio_tracks",
    )

    metadata = {
        key: result[key]

        for key in metadata_keys

        if key in result
    }

    now = timezone.now()

    try:

        record, created = (
            GlobalVideoAnalysis.objects
            .update_or_create(
                cache_key=cache_key,

                defaults={

                    "source_url": (
                        validation["video_url"]
                    ),

                    "video_url": (
                        validation["video_url"]
                    ),

                    "provider": validation[
                        "hostname"
                    ],

                    "audio_language": "en",

                    "audio_track_index": (
                        result.get(
                            "audio_track_index",
                            0,
                        )
                    ),

                    "audio_language_verified": True,

                    "transcription_model": (
                        MODEL_NAME
                    ),

                    "transcription_version": (
                        TRANSCRIPTION_VERSION
                    ),

                    "media_version": (
                        media_version
                    ),

                    "source_etag": etag,

                    "source_last_modified": (
                        fingerprint.get(
                            "last_modified",
                            "",
                        )
                    ),

                    "source_content_length": (
                        content_length
                    ),

                    "media_content_hash": (
                        fingerprint.get(
                            "content_hash",
                            "",
                        )
                    ),

                    "original_text": (
                        result["ham_metin"]
                    ),

                    "segments": (
                        result["segments"]
                    ),

                    "word_timings": (
                        result["word_timings"]
                    ),

                    "duration": (
                        result.get("duration", 0)
                    ),

                    "segment_count": (
                        result.get(
                            "segment_count", 0
                        )
                    ),

                    "word_count": (
                        result.get(
                            "kelime_sayisi", 0
                        )
                    ),

                    "filtered_segment_count": (
                        result.get(
                            "filtered_segment_count",
                            0,
                        )
                    ),

                    "processing_seconds": (
                        result.get(
                            "processing_seconds",
                            0,
                        )
                    ),

                    "analysis_metadata": metadata,

                    "is_active": True,

                    "last_accessed_at": now,

                    "expires_at": (
                        now + timedelta(
                            days=CACHE_EXPIRATION_DAYS
                        )
                    ),
                },
            )
        )

        print(
            "[Lexify Video Cache] "
            "Analiz veritabanina kaydedildi."
        )

        return True

    except DatabaseError as error:

        print(
            "[Lexify Video Cache] "
            f"Kayit hatasi: {error}"
        )

        return False