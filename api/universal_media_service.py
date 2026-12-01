import os
import tempfile
import time
import ipaddress
import socket
import hashlib
import re

from pathlib import Path
from urllib.parse import urlsplit

import av
import requests

from django.conf import settings

from .universal_video_service import (
    detect_video_source,
)

from .universal_transcription_service import (
    transcribe_media,
)

from .universal_video_cache import (
    is_cacheable,
    get_cached_video_analysis,
    save_video_analysis,
    CACHE_VERSION,
)


# ======================================================
# LEXIFY UNIVERSAL MEDIA SERVICE
# Global video cache entegrasyonu
# ======================================================

MAX_DOWNLOAD_SIZE = 500 * 1024 * 1024
DOWNLOAD_TIMEOUT = 600

MEDIA_VERSION = "universal_media_v2"

TEST_VIDEO_URL = (
    "https://interactive-examples.mdn.mozilla.net"
    "/media/cc0-videos/flower.mp4"
)

SINTEL_TRAILER_URL = (
    "https://download.blender.org"
    "/durian/trailer/sintel_trailer-480p.mp4"
)

APPROVED_MEDIA_HOSTS = {
    "interactive-examples.mdn.mozilla.net",
    "download.blender.org",
    "media.xiph.org",
}

VERIFIED_ENGLISH_URLS = {
    SINTEL_TRAILER_URL,
}

SUPPORTED_EXTENSIONS = {
    ".mp4",
    ".m4v",
    ".webm",
    ".mov",
    ".mkv",
}

SUPPORTED_CONTENT_TYPES = {
    "video/mp4",
    "video/webm",
    "video/quicktime",
    "video/x-m4v",
    "video/x-matroska",
    "application/octet-stream",
}

ENGLISH_LANGUAGE_CODES = {
    "en",
    "eng",
    "english",
    "en-us",
    "en-gb",
    "en-au",
    "en-ca",
}

UNKNOWN_LANGUAGE_CODES = {
    "",
    "und",
    "unknown",
    "undefined",
    "none",
}


class UniversalMediaError(Exception):
    pass


# ======================================================
# ONAYLI KAYNAKLAR
# ======================================================

def get_approved_hosts():

    hosts = set(APPROVED_MEDIA_HOSTS)

    configured_hosts = getattr(
        settings,
        "UNIVERSAL_VIDEO_APPROVED_HOSTS",
        [],
    ) or []

    if isinstance(configured_hosts, str):
        configured_hosts = configured_hosts.split(",")

    for host in configured_hosts:

        if isinstance(host, str):

            clean_host = (
                host.strip()
                .lower()
                .rstrip(".")
            )

            if clean_host:
                hosts.add(clean_host)

    return hosts


def get_verified_english_urls():

    urls = set(VERIFIED_ENGLISH_URLS)

    configured_urls = getattr(
        settings,
        "UNIVERSAL_VIDEO_VERIFIED_ENGLISH_URLS",
        [],
    ) or []

    if isinstance(configured_urls, str):
        configured_urls = [configured_urls]

    for url in configured_urls:

        if isinstance(url, str) and url.strip():
            urls.add(url.strip())

    return urls


# ======================================================
# IZINLI WEB VIDEO SAGLAYICILARI
# ======================================================

def get_approved_page_sources():

    sources = getattr(
        settings,
        "UNIVERSAL_VIDEO_PAGE_SOURCES",
        {},
    )

    if not isinstance(sources, dict):
        return {}

    return {
        key.strip(): value.strip()

        for key, value in sources.items()

        if isinstance(key, str)
        and isinstance(value, str)
        and key.strip()
        and value.strip()
    }


def resolve_video_source(raw_url):

    source = detect_video_source(raw_url)

    if not source.get("basarili"):
        return source

    source_type = source.get("source_type")

    if source_type == "youtube":
        return source

    if source_type == "direct_video":
        return source

    if source_type in ("web_page", "vimeo"):

        page_url = source.get("source_url", "")

        resolved_url = get_approved_page_sources().get(
            page_url
        )

        if not resolved_url:

            if source_type == "web_page":
                from .universal_web_video_service import resolve_web_video

                return resolve_web_video(page_url)

            return {
                "basarili": False,
                "source_type": source_type,
                "source_url": page_url,
                "hata": (
                    "Bu web sayfasi icin izinli "
                    "video saglayicisi tanimlanmadi."
                ),
            }

        direct_source = detect_video_source(
            resolved_url
        )

        if (
            not direct_source.get("basarili")
            or direct_source.get("source_type")
            != "direct_video"
        ):

            return {
                "basarili": False,
                "hata": (
                    "Saglayici gecersiz bir "
                    "video adresi dondurdu."
                ),
            }

        return {
            **direct_source,
            "source_url": page_url,
            "video_url": resolved_url,
            "resolved_from_web_page": True,
        }

    return {
        "basarili": False,
        "source_type": source_type,
        "hata": (
            "Bu video kaynak turu "
            "henuz desteklenmiyor."
        ),
    }


# ======================================================
# AG GUVENLIGI
# ======================================================

def validate_public_hostname(hostname):

    try:

        records = socket.getaddrinfo(
            hostname,
            443,
            type=socket.SOCK_STREAM,
        )

        if not records:

            raise UniversalMediaError(
                "Video sunucusu bulunamadi."
            )

        for record in records:

            address = record[4][0]

            ip = ipaddress.ip_address(
                address.split("%")[0]
            )

            if not ip.is_global:

                raise UniversalMediaError(
                    "Ozel ag adreslerine erisim yasak."
                )

    except socket.gaierror as error:

        raise UniversalMediaError(
            "Video sunucusuna ulasilamadi."
        ) from error


# ======================================================
# VIDEO BAGLANTISINI DOGRULA
# ======================================================

def validate_media_url(raw_url):

    source = resolve_video_source(raw_url)

    if not source.get("basarili"):
        return source

    source_type = source.get("source_type")

    if source_type == "youtube":

        return {
            "basarili": True,
            "source_type": "youtube",
            "use_existing_system": True,
        }

    if source_type != "direct_video":

        return {
            "basarili": False,
            "hata": (
                "Izinli dogrudan video "
                "baglantisi gerekli."
            ),
        }

    try:

        url = source["video_url"]

        parsed = urlsplit(url)

        hostname = (
            parsed.hostname or ""
        ).lower().rstrip(".")

        if parsed.scheme != "https":

            raise UniversalMediaError(
                "HTTPS baglantisi gerekli."
            )

        if parsed.username or parsed.password:

            raise UniversalMediaError(
                "Kimlik bilgisi iceren "
                "URL desteklenmiyor."
            )

        if parsed.port not in (None, 443):

            raise UniversalMediaError(
                "Bu baglanti noktasi desteklenmiyor."
            )

        if hostname not in get_approved_hosts():

            raise UniversalMediaError(
                "Video saglayicisi onayli degil."
            )

        extension = Path(
            parsed.path
        ).suffix.lower()

        if extension not in SUPPORTED_EXTENSIONS:

            raise UniversalMediaError(
                "Desteklenmeyen video formati."
            )

        validate_public_hostname(hostname)

        return {
            "basarili": True,
            "source_type": "direct_video",

            "source_url": source.get(
                "source_url",
                raw_url,
            ),

            "video_url": url,
            "hostname": hostname,
            "extension": extension,

            "resolved_from_web_page": bool(
                source.get(
                    "resolved_from_web_page",
                    False,
                )
            ),

            "use_existing_system": False,
        }

    except (
        UniversalMediaError,
        ValueError,
        KeyError,
    ) as error:

        return {
            "basarili": False,
            "hata": str(error),
        }


# ======================================================
# SES DILI NORMALIZASYONU
# ======================================================

def normalize_audio_language(value):

    return (
        str(value or "")
        .strip()
        .lower()
        .replace("_", "-")
    )


def is_english_language(value):

    language = normalize_audio_language(value)

    return (
        language in ENGLISH_LANGUAGE_CODES
        or language.startswith("en-")
    )


# ======================================================
# VIDEO SES KANALLARINI INCELE
# ======================================================

def inspect_audio_tracks(file_path):

    tracks = []

    try:

        with av.open(
            str(file_path),
            mode="r",
        ) as container:

            for position, stream in enumerate(
                container.streams.audio
            ):

                metadata = dict(
                    stream.metadata or {}
                )

                language = normalize_audio_language(
                    metadata.get("language")
                    or getattr(
                        stream,
                        "language",
                        "",
                    )
                )

                codec_context = stream.codec_context

                tracks.append({
                    "position": position,

                    "stream_index": int(
                        stream.index
                    ),

                    "language": language or "und",

                    "is_english": (
                        is_english_language(language)
                    ),

                    "title": str(
                        metadata.get("title", "")
                    ),

                    "codec": str(
                        getattr(
                            codec_context,
                            "name",
                            "",
                        )
                    ),
                })

        return tracks

    except Exception as error:

        raise UniversalMediaError(
            "Videonun ses kanallari okunamadi."
        ) from error


# ======================================================
# ORIJINAL INGILIZCE SESI DOGRULA
# ======================================================

def validate_english_audio(
    file_path,
    video_url,
):

    tracks = inspect_audio_tracks(file_path)

    if not tracks:

        raise UniversalMediaError(
            "Videoda ses kanali bulunamadi."
        )

    english_tracks = [
        track
        for track in tracks
        if track["is_english"]
    ]

    if len(tracks) > 1:

        if not english_tracks:

            raise UniversalMediaError(
                "Videoda dogrulanmis "
                "Ingilizce ses kanali bulunamadi."
            )

        raise UniversalMediaError(
            "Videoda birden fazla ses kanali var. "
            "Ingilizce ses kanalli tekil video "
            "kaynak adresi gerekli."
        )

    track = tracks[0]

    if track["is_english"]:

        verification_method = (
            "audio_language_metadata"
        )

    elif (
        track["language"]
        in UNKNOWN_LANGUAGE_CODES

        and video_url
        in get_verified_english_urls()
    ):

        verification_method = (
            "verified_english_source"
        )

    else:

        raise UniversalMediaError(
            "Videonun orijinal Ingilizce "
            "ses kanali dogrulanamadi."
        )

    return {
        "audio_language": "en",
        "audio_language_verified": True,

        "audio_verification_method": (
            verification_method
        ),

        "audio_track_index": (
            track["stream_index"]
        ),

        "audio_track_count": len(tracks),
        "audio_tracks": tracks,
        "audio_mode": "original_video",
        "tts_enabled": False,
    }


# ======================================================
# HTTP ICERIK KONTROLU
# ======================================================

def get_content_type(response):

    return (
        response.headers.get(
            "Content-Type",
            "",
        )
        .split(";")[0]
        .strip()
        .lower()
    )


def validate_content_type(response):

    content_type = get_content_type(response)

    if content_type not in SUPPORTED_CONTENT_TYPES:

        raise UniversalMediaError(
            "Baglanti gecerli video "
            "icerigi dondurmedi."
        )

    return content_type


def get_content_length(response):

    try:

        return max(
            0,
            int(
                response.headers.get(
                    "Content-Length",
                    "0",
                )
            ),
        )

    except (ValueError, TypeError):

        return 0


# ======================================================
# KAYNAK PARMAK IZI
# ======================================================

def get_total_content_length(response):

    if response.status_code == 206:

        content_range = response.headers.get(
            "Content-Range",
            "",
        )

        match = re.fullmatch(
            r"bytes\s+\d+-\d+/(\d+)",
            content_range.strip(),
            flags=re.IGNORECASE,
        )

        if match:

            return int(match.group(1))

        return 0

    if response.status_code == 200:

        return get_content_length(response)

    return 0


def build_source_fingerprint(response):

    etag = response.headers.get(
        "ETag",
        "",
    ).strip()

    # Weak ETag kullanilmaz.

    if (
        etag.startswith("W/")
        or not etag.startswith('"')
        or not etag.endswith('"')
        or len(etag) > 512
    ):

        etag = ""

    last_modified = response.headers.get(
        "Last-Modified",
        "",
    ).strip()

    content_encoding = response.headers.get(
        "Content-Encoding",
        "identity",
    ).strip().lower()

    content_length = get_total_content_length(
        response
    )

    if content_encoding not in ("", "identity"):

        etag = ""
        content_length = 0

    return {
        "etag": etag,

        "last_modified": last_modified[:255],

        "content_length": content_length,
    }


# ======================================================
# VIDEO ERISIM TESTI
# ======================================================

def probe_video_source(raw_url):

    validation = validate_media_url(raw_url)

    if not validation.get("basarili"):
        return validation

    if validation.get("use_existing_system"):
        return validation

    try:

        with requests.Session() as session:

            session.trust_env = False

            with session.get(
                validation["video_url"],
                stream=True,
                timeout=(10, 20),
                allow_redirects=False,

                headers={
                    "Range": "bytes=0-1023",
                    "Accept-Encoding": "identity",
                    "Cache-Control": "no-cache",
                },

            ) as response:

                if response.status_code not in (
                    200,
                    206,
                ):

                    raise UniversalMediaError(
                        f"HTTP {response.status_code}"
                    )

                content_type = validate_content_type(
                    response
                )

                first_bytes = next(
                    response.iter_content(
                        chunk_size=1024
                    ),
                    b"",
                )

                if not first_bytes:

                    raise UniversalMediaError(
                        "Video icerigi bos."
                    )

                fingerprint = build_source_fingerprint(
                    response
                )

                return {
                    **validation,

                    "accessible": True,

                    "content_type": content_type,

                    "http_status": (
                        response.status_code
                    ),

                    "supports_range": (
                        response.status_code == 206
                    ),

                    "provider": (
                        validation["hostname"]
                    ),

                    "required_audio_language": "en",

                    "audio_language_verified": False,

                    "media_version": MEDIA_VERSION,

                    "source_fingerprint": fingerprint,
                }

    except (
        requests.RequestException,
        UniversalMediaError,
    ):

        return {
            "basarili": False,
            "accessible": False,
            "hata": (
                "Video kaynagina erisilemedi "
                "veya icerik desteklenmiyor."
            ),
        }


# ======================================================
# VIDEOYU GECICI DOSYAYA INDIR
# ======================================================

def download_media(
    raw_url,
    fingerprint_out=None,
):

    validation = validate_media_url(raw_url)

    if (
        not validation.get("basarili")
        or validation.get("use_existing_system")
    ):

        raise UniversalMediaError(
            validation.get(
                "hata",
                "Bu kaynak ayri sistem kullaniyor.",
            )
        )

    file_descriptor, file_path = tempfile.mkstemp(
        prefix="lexify_video_",
        suffix=validation["extension"],
    )

    os.close(file_descriptor)

    downloaded_bytes = 0

    content_length = 0

    content_hash = hashlib.sha256()

    fingerprint = {}

    start_time = time.monotonic()

    try:

        with requests.Session() as session:

            session.trust_env = False

            with session.get(
                validation["video_url"],
                stream=True,
                timeout=(10, 30),
                allow_redirects=False,

                headers={
                    "Accept-Encoding": "identity",
                    "Cache-Control": "no-cache",
                },

            ) as response:

                if response.status_code != 200:

                    raise UniversalMediaError(
                        f"Video indirme hatasi: "
                        f"HTTP {response.status_code}"
                    )

                validate_content_type(response)

                content_length = get_content_length(
                    response
                )

                fingerprint = build_source_fingerprint(
                    response
                )

                if content_length > MAX_DOWNLOAD_SIZE:

                    raise UniversalMediaError(
                        "Video 500 MB sinirini asiyor."
                    )

                with open(
                    file_path,
                    "wb",
                ) as output:

                    for chunk in response.iter_content(
                        chunk_size=65536
                    ):

                        if (
                            time.monotonic() - start_time
                            > DOWNLOAD_TIMEOUT
                        ):

                            raise UniversalMediaError(
                                "Video indirme "
                                "suresi asildi."
                            )

                        if not chunk:
                            continue

                        downloaded_bytes += len(chunk)

                        if downloaded_bytes > MAX_DOWNLOAD_SIZE:

                            raise UniversalMediaError(
                                "Video boyutu "
                                "siniri asildi."
                            )

                        output.write(chunk)

                        content_hash.update(chunk)

        if downloaded_bytes <= 0:

            raise UniversalMediaError(
                "Video dosyasi bos."
            )

        if (
            content_length > 0
            and downloaded_bytes != content_length
        ):

            raise UniversalMediaError(
                "Video dosyasi eksik indirildi."
            )

        fingerprint["content_hash"] = (
            content_hash.hexdigest()
        )

        if (
            fingerprint.get("content_length")
            != downloaded_bytes
        ):

            fingerprint["etag"] = ""

        if isinstance(fingerprint_out, dict):

            fingerprint_out.clear()

            fingerprint_out.update(fingerprint)

        print(
            "[Lexify Universal Media] "
            f"Video indirildi: "
            f"{downloaded_bytes / 1024 / 1024:.2f} MB"
        )

        return file_path

    except Exception:

        Path(file_path).unlink(
            missing_ok=True
        )

        raise


# ======================================================
# VIDEO ANALIZI + GLOBAL CACHE
# ======================================================

def analyze_video_url(raw_url):

    file_path = None

    total_started = time.perf_counter()

    validation = validate_media_url(raw_url)

    if (
        not validation.get("basarili")
        or validation.get("use_existing_system")
    ):

        return validation

    try:

        # ==============================================
        # 1. GLOBAL ONBELLEK KONTROLU
        # ==============================================

        cache_allowed = is_cacheable(validation)

        if cache_allowed:

            print(
                "[Lexify Video Cache] "
                "Global onbellek kontrol ediliyor..."
            )

            probe = probe_video_source(validation["video_url"])

            if probe.get("basarili"):

                fingerprint = probe.get(
                    "source_fingerprint",
                    {},
                )

                if (
                    probe.get("video_url")
                    == validation["video_url"]
                ):

                    cached_result = (
                        get_cached_video_analysis(
                            validation=validation,

                            fingerprint=fingerprint,

                            media_version=MEDIA_VERSION,
                        )
                    )

                    if cached_result is not None:

                        cached_result[
                            "total_processing_seconds"
                        ] = round(
                            time.perf_counter()
                            - total_started,
                            4,
                        )

                        print(
                            "[Lexify Video Cache] "
                            "Hazir analiz kullanildi. "
                            "Whisper tekrar calistirilmadi."
                        )

                        return cached_result

            print(
                "[Lexify Video Cache] "
                "CACHE MISS: Yeni analiz gerekli."
            )

        # ==============================================
        # 2. VIDEOYU INDIR
        # ==============================================

        downloaded_fingerprint = {}

        download_started = time.perf_counter()

        # Cozumlenmis dogrudan adres kullanilir.

        file_path = download_media(
            validation["video_url"],

            fingerprint_out=downloaded_fingerprint,
        )

        download_seconds = round(
            time.perf_counter() - download_started,
            2,
        )

        # ==============================================
        # 3. INGILIZCE SES KONTROLU
        # ==============================================

        print(
            "[Lexify Universal Media] "
            "Ses kanallari kontrol ediliyor..."
        )

        audio_information = validate_english_audio(
            file_path,
            validation["video_url"],
        )

        print(
            "[Lexify Universal Media] "
            "Ingilizce ses kanali dogrulandi."
        )

        # ==============================================
        # 4. MEVCUT WHISPER V4 ANALIZI
        # ==============================================

        result = transcribe_media(file_path)

        result = {
            **result,

            **audio_information,

            "source_type": "direct_video",

            "source_url": (
                validation["source_url"]
            ),

            "video_url": (
                validation["video_url"]
            ),

            "provider": (
                validation["hostname"]
            ),

            "resolved_from_web_page": (
                validation[
                    "resolved_from_web_page"
                ]
            ),

            "media_version": MEDIA_VERSION,

            "audio_mode": "original_video",

            "tts_enabled": False,

            "cache_hit": False,

            "cache_version": CACHE_VERSION,

            "cache_saved": False,

            "download_seconds": download_seconds,
        }

        # ==============================================
        # 5. BASARILI ANALIZI GLOBAL CACHE'E KAYDET
        # ==============================================

        if (
            result.get("basarili")
            and cache_allowed
        ):

            saved = save_video_analysis(
                validation=validation,

                result=result,

                fingerprint=downloaded_fingerprint,

                media_version=MEDIA_VERSION,
            )

            result["cache_saved"] = saved

            if not saved:

                print(
                    "[Lexify Video Cache] "
                    "Kaynak surumu dogrulanamadi "
                    "veya cache kaydi basarisiz. "
                    "Analiz normal sekilde devam ediyor."
                )

        result["total_processing_seconds"] = round(
            time.perf_counter() - total_started,
            4,
        )

        print(
            "[Lexify Universal Media] "
            f"Toplam islem suresi: "
            f"{result['total_processing_seconds']} sn"
        )

        return result

    except UniversalMediaError as error:

        return {
            "basarili": False,
            "hata": str(error),
            "tts_enabled": False,
        }

    except Exception as error:

        print(
            "[Lexify Universal Media] "
            f"Analiz hatasi: {error}"
        )

        return {
            "basarili": False,

            "hata": (
                "Video indirilemedi veya "
                "konusma analizi tamamlanamadi."
            ),
        }

    finally:

        if file_path:

            Path(file_path).unlink(
                missing_ok=True
            )