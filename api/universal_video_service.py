import re
import html
import math

from urllib.parse import urlsplit, unquote


# ======================================================
# LEXIFY UNIVERSAL VIDEO SERVICE
# Mevcut YouTube sisteminden bağımsız çalışır.
# ======================================================


VIDEO_EXTENSIONS = {
    ".mp4",
    ".m4v",
    ".webm",
    ".mov",
    ".m3u8",
}

SUBTITLE_EXTENSIONS = {
    ".srt",
    ".vtt",
}

YOUTUBE_DOMAINS = {
    "youtube.com",
    "youtu.be",
    "youtube-nocookie.com",
}

VIMEO_DOMAINS = {
    "vimeo.com",
}

RESTRICTED_DOMAINS = {
    "netflix.com",
    "disneyplus.com",
    "primevideo.com",
    "max.com",
    "hulu.com",
}


# ======================================================
# DOMAIN KONTROLÜ
# ======================================================

def matches_domain(hostname, domains):
    hostname = hostname.lower().rstrip(".")

    return any(
        hostname == domain
        or hostname.endswith("." + domain)
        for domain in domains
    )


# ======================================================
# BAĞLANTI TÜRÜNÜ ALGILA
# ======================================================

def detect_video_source(raw_url):

    url = str(raw_url or "").strip()

    if not url:
        return {
            "basarili": False,
            "hata": "Lütfen bir bağlantı girin.",
        }

    if len(url) > 8192:
        return {
            "basarili": False,
            "hata": "Bağlantı çok uzun.",
        }

    if any(ord(char) < 32 for char in url):
        return {
            "basarili": False,
            "hata": "Geçersiz bağlantı.",
        }

    try:
        parsed = urlsplit(url)

        hostname = (
            parsed.hostname or ""
        ).lower().rstrip(".")

        if (
            parsed.scheme not in ("http", "https")
            or not hostname
            or parsed.username
            or parsed.password
        ):
            raise ValueError("Geçersiz URL")

    except ValueError:
        return {
            "basarili": False,
            "hata": "Geçerli bir HTTP veya HTTPS bağlantısı girin.",
        }

    path = unquote(
        parsed.path or ""
    ).lower()

    # --------------------------------------------------
    # YOUTUBE
    # Mevcut analiz sistemine yönlendirilecek.
    # --------------------------------------------------

    if matches_domain(
        hostname,
        YOUTUBE_DOMAINS,
    ):
        return {
            "basarili": True,
            "source_type": "youtube",
            "provider": "YouTube",
            "source_url": url,
            "hostname": hostname,
            "use_existing_system": True,
        }

    # --------------------------------------------------
    # KISITLI YAYIN PLATFORMLARI
    # --------------------------------------------------

    if matches_domain(
        hostname,
        RESTRICTED_DOMAINS,
    ):
        return {
            "basarili": False,
            "source_type": "restricted",
            "source_url": url,
            "hostname": hostname,
            "hata": (
                "Bu yayın platformu doğrudan "
                "video entegrasyonu için desteklenmiyor."
            ),
        }

    # --------------------------------------------------
    # DOĞRUDAN VİDEO BAĞLANTISI
    # --------------------------------------------------

    for extension in VIDEO_EXTENSIONS:

        if path.endswith(extension):

            is_hls = extension == ".m3u8"

            return {
                "basarili": True,
                "source_type": (
                    "hls" if is_hls else "direct_video"
                ),
                "provider": (
                    "HLS Video"
                    if is_hls
                    else "Direct Video"
                ),
                "source_url": url,
                "video_url": url,
                "hostname": hostname,
                "extension": extension,
                "requires_validation": True,
                "use_existing_system": False,
            }

    # --------------------------------------------------
    # ALTYAZI BAĞLANTISI
    # --------------------------------------------------

    for extension in SUBTITLE_EXTENSIONS:

        if path.endswith(extension):
            return {
                "basarili": True,
                "source_type": "subtitle",
                "source_url": url,
                "hostname": hostname,
                "extension": extension,
                "use_existing_system": False,
            }

    # --------------------------------------------------
    # VIMEO
    # --------------------------------------------------

    if matches_domain(
        hostname,
        VIMEO_DOMAINS,
    ):
        return {
            "basarili": True,
            "source_type": "vimeo",
            "provider": "Vimeo",
            "source_url": url,
            "hostname": hostname,
            "requires_validation": True,
            "use_existing_system": False,
        }

    # --------------------------------------------------
    # DİĞER WEB SAYFALARI
    # Henüz video olduğu doğrulanmamıştır.
    # --------------------------------------------------

    return {
        "basarili": True,
        "source_type": "web_page",
        "provider": hostname,
        "source_url": url,
        "hostname": hostname,
        "requires_validation": True,
        "use_existing_system": False,
    }


# ======================================================
# ALTYAZI ZAMAN DAMGASINI SANİYEYE ÇEVİR
# ======================================================

def subtitle_time_to_seconds(value):

    value = str(value).strip()

    value = value.replace(",", ".")

    parts = value.split(":")

    try:

        if len(parts) == 3:

            hours = int(parts[0])
            minutes = int(parts[1])
            seconds = float(parts[2])

        elif len(parts) == 2:

            hours = 0
            minutes = int(parts[0])
            seconds = float(parts[1])

        else:
            return None

        if (
            hours < 0
            or minutes < 0
            or minutes >= 60
            or not math.isfinite(seconds)
            or seconds < 0
            or seconds >= 60
        ):
            return None

        return round(
            hours * 3600
            + minutes * 60
            + seconds,
            3,
        )

    except (
        ValueError,
        TypeError,
        OverflowError,
    ):
        return None


# ======================================================
# ALTYAZI METNİNİ TEMİZLE
# ======================================================

def clean_subtitle_text(text):

    text = str(text or "")

    text = re.sub(
        r"<[^>]*>",
        "",
        text,
    )

    text = html.unescape(text)

    text = re.sub(
        r"\{\\[^}]*\}",
        "",
        text,
    )

    text = re.sub(
        r"\s+",
        " ",
        text,
    ).strip()

    return text


# ======================================================
# SRT / VTT ALTYAZI AYRIŞTIRICI
# ======================================================

def parse_subtitles(raw_text):

    raw_text = str(raw_text or "")

    raw_text = (
        raw_text
        .replace("\ufeff", "")
        .replace("\r\n", "\n")
        .replace("\r", "\n")
    )

    blocks = re.split(
        r"\n[ \t]*\n+",
        raw_text.strip(),
    )

    segments = []

    timestamp_pattern = re.compile(
        r"^\s*(\d{1,}:\d{2}(?::\d{2})?[.,]\d{3})"
        r"\s*-->\s*"
        r"(\d{1,}:\d{2}(?::\d{2})?[.,]\d{3})"
    )

    for block in blocks:

        lines = block.splitlines()

        if not lines:
            continue

        first_line = lines[0].strip()

        if first_line.startswith(
            ("WEBVTT", "NOTE", "STYLE", "REGION")
        ):
            continue

        timing_index = None
        timing_match = None

        for index, line in enumerate(lines):

            match = timestamp_pattern.match(line)

            if match:
                timing_index = index
                timing_match = match
                break

        if timing_match is None:
            continue

        start = subtitle_time_to_seconds(
            timing_match.group(1)
        )

        end = subtitle_time_to_seconds(
            timing_match.group(2)
        )

        if (
            start is None
            or end is None
            or end <= start
        ):
            continue

        subtitle_text = clean_subtitle_text(
            " ".join(
                lines[timing_index + 1:]
            )
        )

        if not subtitle_text:
            continue

        segments.append({
            "text": subtitle_text,
            "start": start,
            "end": end,
        })

    segments.sort(
        key=lambda item: item["start"]
    )

    return segments


# ======================================================
# LEXIFY ANALİZ FORMATINA DÖNÜŞTÜR
# ======================================================

def build_video_transcript(raw_subtitles):

    segments = parse_subtitles(
        raw_subtitles
    )

    if not segments:
        return {
            "basarili": False,
            "hata": (
                "Altyazıdan okunabilir "
                "metin elde edilemedi."
            ),
            "segments": [],
        }

    full_text = " ".join(
        item["text"]
        for item in segments
    ).strip()

    duration = max(
        item["end"]
        for item in segments
    )

    return {
        "basarili": True,
        "ham_metin": full_text,
        "segments": segments,
        "duration": duration,
        "segment_count": len(segments),
        "kelime_sayisi": len(
            full_text.split()
        ),
        "timing_type": "subtitle_cue",
    }