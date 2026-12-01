from urllib.parse import urlsplit

import shutil

from django.conf import settings

from .universal_web_video_service import (
    resolve_web_video,
    get_approved_page_hosts,
    get_approved_media_hosts,
    validate_https_url,
    validate_public_hostname,
    WebVideoError,
)


EXTRACTOR_VERSION = "universal_extractor_v2"

SUPPORTED_EXTENSIONS = (
    ".mp4",
    ".m4v",
    ".webm",
    ".mov",
)


def error_result(page_url, message):

    return {
        "basarili": False,
        "source_type": "web_page",
        "source_url": page_url,
        "hata": message,
        "extractor_version": EXTRACTOR_VERSION,
    }


# ======================================================
# GELISMIS VIDEO COZUMLEME
# ======================================================

def extract_advanced_video(page_url):

    proxy = getattr(
        settings,
        "UNIVERSAL_VIDEO_EXTRACTOR_PROXY",
        "",
    )

    if not proxy:

        return error_result(
            page_url,
            "Gelismis video motoru icin "
            "guvenli ag gecidi yapilandirilmadi.",
        )

    try:

        import yt_dlp

        options = {

            "quiet": True,

            "no_warnings": True,

            "skip_download": True,

            "noplaylist": True,

            "socket_timeout": 15,

            "retries": 0,

            "extractor_retries": 0,

            "cachedir": False,

            "enable_file_urls": False,

            "allow_unplayable_formats": False,

            "proxy": proxy,

            "geo_bypass": False,

            "format": (
                "best[ext=mp4]/best[ext=webm]"
            ),
        }

        with yt_dlp.YoutubeDL(options) as downloader:

            information = downloader.extract_info(
                page_url,
                download=False,
            )

        if not isinstance(information, dict):

            return error_result(
                page_url,
                "Video bilgileri alinamadi.",
            )

        if information.get("entries"):

            return error_result(
                page_url,
                "Birden fazla video bulundu.",
            )

        if (
            information.get("is_live")
            or information.get("has_drm")
        ):

            return error_result(
                page_url,
                "Canli veya korumali yayin "
                "desteklenmiyor.",
            )

        candidates = [
            information,
            *(information.get("formats") or []),
        ]

        valid_formats = []

        for candidate in candidates:

            if not isinstance(candidate, dict):
                continue

            if candidate.get("has_drm"):
                continue

            if candidate.get("protocol") != "https":
                continue

            if candidate.get("vcodec") in (
                None, "", "none"
            ):
                continue

            if candidate.get("acodec") in (
                None, "", "none"
            ):
                continue

            video_url = candidate.get("url", "")

            try:

                hostname = validate_https_url(
                    video_url,
                    get_approved_media_hosts(),
                )

                parsed = urlsplit(video_url)

                if parsed.query or parsed.fragment:
                    continue

                if not parsed.path.lower().endswith(
                    SUPPORTED_EXTENSIONS
                ):
                    continue

                validate_public_hostname(hostname)

                valid_formats.append(candidate)

            except (WebVideoError, ValueError):

                continue

        if not valid_formats:

            return error_result(
                page_url,
                "Onayli ve oynatilabilir video "
                "formati bulunamadi.",
            )

        valid_formats.sort(
            key=lambda item: (
                item.get("ext") == "mp4",
                item.get("height") or 0,
                item.get("tbr") or 0,
            ),
            reverse=True,
        )

        selected = valid_formats[0]

        video_url = selected["url"]

        hostname = urlsplit(
            video_url
        ).hostname

        extension = "." + urlsplit(
            video_url
        ).path.rsplit(".", 1)[-1].lower()

        return {

            "basarili": True,

            "source_type": "direct_video",

            "source_url": page_url,

            "video_url": video_url,

            "hostname": hostname,

            "provider": hostname,

            "extension": extension,

            "title": (
                information.get("title")
                or "Web Video"
            ),

            "resolved_from_web_page": True,

            "requires_validation": True,

            "required_audio_language": "en",

            "audio_language_verified": False,

            "use_existing_system": False,

            "tts_enabled": False,

            "extraction_method": "yt_dlp",

            "extractor_version": EXTRACTOR_VERSION,
        }

    except Exception as error:

        print(
            "[Lexify Video Extractor]",
            type(error).__name__,
        )

        return error_result(
            page_url,
            "Gelismis video cozumleme "
            "tamamlanamadi.",
        )


# ======================================================
# GENEL VIDEO COZUMLEYICI
# ======================================================

def resolve_video_page(page_url):

    page_url = str(page_url or "").strip()

    try:

        hostname = validate_https_url(
            page_url,
            get_approved_page_hosts(),
        )

        if urlsplit(page_url).fragment:

            return error_result(
                page_url,
                "Gecersiz web video baglantisi.",
            )

        validate_public_hostname(hostname)

        result = resolve_web_video(page_url)

        if result.get("basarili"):

            return {

                **result,

                "extractor_version":
                    EXTRACTOR_VERSION,

                "extraction_method": "html5",
            }

        return extract_advanced_video(page_url)

    except (WebVideoError, ValueError) as error:

        return error_result(
            page_url,
            str(error),
        )


# ======================================================
# SERVIS DURUMU
# ======================================================

def get_extractor_status():

    import yt_dlp

    return {

        "basarili": True,

        "extractor_version": EXTRACTOR_VERSION,

        "html5_ready": True,

        "yt_dlp_installed": True,

        "yt_dlp_version":
            yt_dlp.version.__version__,

        "ffmpeg_ready":
            bool(shutil.which("ffmpeg")),

        "ffprobe_ready":
            bool(shutil.which("ffprobe")),

        "advanced_extraction_enabled": bool(
            getattr(
                settings,
                "UNIVERSAL_VIDEO_EXTRACTOR_PROXY",
                "",
            )
        ),

        "approved_page_hosts": sorted(
            get_approved_page_hosts()
        ),
    }