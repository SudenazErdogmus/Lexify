import ipaddress
import socket
import time

from urllib.parse import urlsplit, urljoin

import requests

from bs4 import BeautifulSoup
from django.conf import settings

from .universal_video_service import (
    detect_video_source,
)


# ======================================================
# LEXIFY UNIVERSAL WEB VIDEO ENGINE V1
# ======================================================

WEB_VIDEO_VERSION = "web_video_v1"

MAX_HTML_SIZE = 5 * 1024 * 1024

PAGE_TIMEOUT = 20

SUPPORTED_VIDEO_EXTENSIONS = (
    ".mp4",
    ".m4v",
    ".webm",
    ".mov",
)

DEFAULT_MEDIA_HOSTS = {
    "download.blender.org",
    "media.xiph.org",
    "interactive-examples.mdn.mozilla.net",
}


class WebVideoError(Exception):
    pass


# ======================================================
# ONAYLI SAGLAYICILAR
# ======================================================

def normalize_hosts(values):

    if isinstance(values, str):
        values = values.split(",")

    return {
        value.strip().lower().rstrip(".")

        for value in (values or [])

        if isinstance(value, str)
        and value.strip()
    }


def get_approved_page_hosts():

    return normalize_hosts(
        getattr(
            settings,
            "UNIVERSAL_VIDEO_APPROVED_PAGE_HOSTS",
            [],
        )
    )


def get_approved_media_hosts():

    return DEFAULT_MEDIA_HOSTS | normalize_hosts(
        getattr(
            settings,
            "UNIVERSAL_VIDEO_APPROVED_HOSTS",
            [],
        )
    )


# ======================================================
# URL VE AG GUVENLIGI
# ======================================================

def validate_https_url(url, approved_hosts):

    url = str(url or "").strip()

    if not url or len(url) > 8192:

        raise WebVideoError(
            "Gecersiz baglanti."
        )

    if any(ord(char) < 32 for char in url):

        raise WebVideoError(
            "Gecersiz baglanti."
        )

    try:

        parsed = urlsplit(url)

        hostname = (
            parsed.hostname or ""
        ).lower().rstrip(".")

        if (
            parsed.scheme != "https"

            or not hostname

            or parsed.username

            or parsed.password

            or parsed.port not in (None, 443)
        ):

            raise WebVideoError(
                "Guvenli HTTPS baglantisi gerekli."
            )

        if hostname not in approved_hosts:

            raise WebVideoError(
                "Bu kaynak henuz onayli degil."
            )

        return hostname

    except ValueError as error:

        raise WebVideoError(
            "Gecersiz URL."
        ) from error


def validate_public_hostname(hostname):

    try:

        records = socket.getaddrinfo(
            hostname,
            443,
            type=socket.SOCK_STREAM,
        )

        if not records:

            raise WebVideoError(
                "Video sunucusu bulunamadi."
            )

        for record in records:

            address = record[4][0]

            ip = ipaddress.ip_address(
                address.split("%")[0]
            )

            if not ip.is_global:

                raise WebVideoError(
                    "Ozel ag adreslerine erisim yasak."
                )

    except socket.gaierror as error:

        raise WebVideoError(
            "Video sunucusuna ulasilamadi."
        ) from error


# ======================================================
# HTML SAYFASINI OKU
# ======================================================

def fetch_web_page(page_url):

    hostname = validate_https_url(
        page_url,
        get_approved_page_hosts(),
    )

    validate_public_hostname(hostname)

    started = time.monotonic()

    try:

        with requests.Session() as session:

            session.trust_env = False

            with session.get(

                page_url,

                timeout=(8, 12),

                stream=True,

                allow_redirects=False,

                headers={
                    "Accept": (
                        "text/html,"
                        "application/xhtml+xml"
                    ),

                    "Accept-Encoding": "identity",
                },

            ) as response:

                if response.status_code != 200:

                    raise WebVideoError(
                        "Web sayfasina erisilemedi. "
                        f"HTTP {response.status_code}"
                    )

                content_type = (
                    response.headers
                    .get("Content-Type", "")
                    .lower()
                )

                if (
                    "text/html" not in content_type

                    and "application/xhtml+xml"
                    not in content_type
                ):

                    raise WebVideoError(
                        "Baglanti bir HTML sayfasi degil."
                    )

                data = bytearray()

                for chunk in response.iter_content(
                    chunk_size=32768
                ):

                    if (
                        time.monotonic() - started
                        > PAGE_TIMEOUT
                    ):

                        raise WebVideoError(
                            "Sayfa okuma suresi asildi."
                        )

                    if not chunk:
                        continue

                    data.extend(chunk)

                    if len(data) > MAX_HTML_SIZE:

                        raise WebVideoError(
                            "Web sayfasi cok buyuk."
                        )

                return bytes(data)

    except requests.RequestException as error:

        raise WebVideoError(
            "Web sayfasi okunamadi."
        ) from error


# ======================================================
# HTML5 VIDEO KAYNAKLARINI BUL
# ======================================================

def extract_video_candidates(
    html_content,
    page_url,
):

    soup = BeautifulSoup(
        html_content,
        "html.parser",
    )

    approved_hosts = (
        get_approved_media_hosts()
    )

    video_groups = []

    for video in soup.find_all("video"):

        raw_sources = []

        if video.get("src"):

            raw_sources.append(
                video.get("src")
            )

        for source in video.find_all("source"):

            if source.get("src"):

                raw_sources.append(
                    source.get("src")
                )

        candidates = []

        for raw_source in raw_sources:

            absolute_url = urljoin(
                page_url,
                str(raw_source).strip(),
            )

            try:

                hostname = validate_https_url(
                    absolute_url,
                    approved_hosts,
                )

                parsed = urlsplit(
                    absolute_url
                )

                # Gecici, imzali veya ozel
                # erisim adresleri kullanilmaz.

                if parsed.query or parsed.fragment:
                    continue

                path = parsed.path.lower()

                if not path.endswith(
                    SUPPORTED_VIDEO_EXTENSIONS
                ):
                    continue

                detected = detect_video_source(
                    absolute_url
                )

                if (
                    detected.get("basarili")
                    is not True

                    or detected.get("source_type")
                    != "direct_video"
                ):
                    continue

                if any(
                    item["video_url"] == absolute_url
                    for item in candidates
                ):
                    continue

                candidates.append({

                    "video_url": absolute_url,

                    "hostname": hostname,

                    "extension": (
                        detected.get("extension")
                    ),
                })

            except WebVideoError:

                continue

        if candidates:

            video_groups.append(
                candidates
            )

    return video_groups


# ======================================================
# UYGUN VIDEO FORMATINI SEC
# ======================================================

def select_video_candidate(video_groups):

    if not video_groups:

        raise WebVideoError(
            "Desteklenen ve onayli "
            "video kaynagi bulunamadi."
        )

    if len(video_groups) != 1:

        raise WebVideoError(
            "Sayfada birden fazla video var. "
            "Dogru video otomatik belirlenemedi."
        )

    candidates = video_groups[0]

    format_priority = {
        ".mp4": 0,
        ".m4v": 1,
        ".webm": 2,
        ".mov": 3,
    }

    candidates = sorted(

        candidates,

        key=lambda item: format_priority.get(
            item.get("extension"),
            99,
        ),
    )

    return candidates[0]


# ======================================================
# NORMAL WEB LINKINI VIDEOYA COZUMLE
# ======================================================

def resolve_web_video(page_url):

    started = time.perf_counter()

    try:

        source = detect_video_source(
            page_url
        )

        if not source.get("basarili"):

            return source

        if source.get("source_type") != "web_page":

            raise WebVideoError(
                "Bu baglanti web video sayfasi degil."
            )

        html_content = fetch_web_page(
            page_url
        )

        video_groups = extract_video_candidates(
            html_content,
            page_url,
        )

        selected = select_video_candidate(
            video_groups
        )

        validate_public_hostname(
            selected["hostname"]
        )

        soup = BeautifulSoup(
            html_content,
            "html.parser",
        )

        title = (
            soup.title.get_text(
                strip=True
            )

            if soup.title

            else "Web Video"
        )

        elapsed = round(
            time.perf_counter() - started,
            3,
        )

        return {

            "basarili": True,

            "source_type": "direct_video",

            "source_url": page_url,

            "video_url": (
                selected["video_url"]
            ),

            "hostname": (
                selected["hostname"]
            ),

            "extension": (
                selected["extension"]
            ),

            "title": title[:255],

            "provider": (
                selected["hostname"]
            ),

            "resolved_from_web_page": True,

            "requires_validation": True,

            "required_audio_language": "en",

            "audio_language_verified": False,

            "use_existing_system": False,

            "tts_enabled": False,

            "resolver": "html5",

            "web_video_version": (
                WEB_VIDEO_VERSION
            ),

            "resolution_seconds": elapsed,
        }

    except WebVideoError as error:

        return {

            "basarili": False,

            "source_type": "web_page",

            "source_url": page_url,

            "hata": str(error),
        }


# ======================================================
# SERVIS DURUMU
# ======================================================

def get_web_video_status():

    return {

        "basarili": True,

        "version": WEB_VIDEO_VERSION,

        "html5_supported": True,

        "javascript_execution": False,

        "protected_streams_supported": False,

        "approved_page_hosts": sorted(
            get_approved_page_hosts()
        ),

        "approved_media_hosts": sorted(
            get_approved_media_hosts()
        ),

        "required_audio_language": "en",
    }