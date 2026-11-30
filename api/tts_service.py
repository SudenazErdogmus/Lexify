import os
import json
import shutil
import hashlib
import asyncio
import threading
import subprocess
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from django.conf import settings

CACHE_DIR = Path(settings.BASE_DIR) / "media" / "audio_cache"
CACHE_DIR.mkdir(parents=True, exist_ok=True)

# Sesli kitap / podcast ritmine en yakın doğal neural sesler
VOICE_MAP = {
    "en-US": "en-US-AvaMultilingualNeural",
    "en-GB": "en-GB-LibbyNeural",
}

ALLOWED_RATES = {"-20%", "-15%", "-10%", "+0%", "+10%", "+15%", "+20%"}

_VIDEO_LOCKS: dict[str, threading.Lock] = {}
_GLOBAL_LOCK = threading.Lock()


def _get_video_lock(video_id: str) -> threading.Lock:
    with _GLOBAL_LOCK:
        if video_id not in _VIDEO_LOCKS:
            _VIDEO_LOCKS[video_id] = threading.Lock()
        return _VIDEO_LOCKS[video_id]


def _hash_key(raw: str) -> str:
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()[:24]


def _normalize_rate(rate: str | None) -> str:
    clean = (rate or "+0%").strip()
    if clean in ALLOWED_RATES:
        return clean
    return "+0%"


def _find_ffmpeg() -> str | None:
    path = shutil.which("ffmpeg")
    if path:
        return path
    try:
        import imageio_ffmpeg
        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:
        return None


def _find_cached_full_audio(video_id: str) -> Path | None:
    for p in CACHE_DIR.glob(f"yt_full_{video_id}.*"):
        if p.suffix != ".part" and p.is_file() and p.stat().st_size > 10_000:
            return p
    return None


def download_youtube_full_audio(video_id: str) -> Path | None:
    if not video_id:
        return None

    existing = _find_cached_full_audio(video_id)
    if existing:
        return existing

    lock = _get_video_lock(video_id)
    with lock:
        existing = _find_cached_full_audio(video_id)
        if existing:
            return existing

        try:
            import yt_dlp

            out_template = str(CACHE_DIR / f"yt_full_{video_id}.%(ext)s")
            ydl_opts = {
                "format": "bestaudio[abr<=128][ext=m4a]/bestaudio[ext=m4a]/bestaudio/best",
                "outtmpl": out_template,
                "quiet": True,
                "no_warnings": True,
                "noplaylist": True,
                "socket_timeout": 12,
            }
            url = f"https://www.youtube.com/watch?v={video_id}"
            with yt_dlp.YoutubeDL(ydl_opts) as ydl:
                ydl.download([url])

            downloaded = _find_cached_full_audio(video_id)
            if downloaded:
                print(f"✅ YouTube tam ses önbelleğe alındı: {downloaded.name}")
                return downloaded
        except Exception as e:
            print(f"⚠️ YouTube tam ses indirilemedi ({video_id}): {e}")

    return None


def extract_youtube_audio_clip(
    video_id: str,
    start_sec: float,
    end_sec: float,
) -> Path | None:
    if not video_id or start_sec is None or end_sec is None:
        return None

    start_val = max(0.0, float(start_sec))
    end_val = max(start_val + 0.45, float(end_sec))
    if end_val - start_val > 25.0:
        end_val = start_val + 25.0

    key = _hash_key(f"yt2::{video_id}::{start_val:.2f}::{end_val:.2f}")
    out_path = CACHE_DIR / f"yt_clip_{key}.mp3"
    if out_path.exists() and out_path.stat().st_size > 1000:
        return out_path

    ffmpeg_bin = _find_ffmpeg()
    if not ffmpeg_bin:
        print("⚠️ ffmpeg bulunamadı (pip install imageio-ffmpeg kurun).")
        return None

    full_audio = download_youtube_full_audio(video_id)
    if not full_audio:
        return None

    try:
        duration = end_val - start_val
        fade_out_start = max(0.05, duration - 0.05)
        af_filter = f"afade=t=in:st=0:d=0.02,afade=t=out:st={fade_out_start:.2f}:d=0.05"
        cmd = [
            ffmpeg_bin,
            "-y",
            "-ss", f"{start_val:.2f}",
            "-i", str(full_audio),
            "-t", f"{duration:.2f}",
            "-vn",
            "-af", af_filter,
            "-ar", "24000",
            "-ac", "1",
            "-acodec", "libmp3lame",
            "-b:a", "64k",
            str(out_path),
        ]
        result = subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=15)
        if result.returncode == 0 and out_path.exists() and out_path.stat().st_size > 1000:
            return out_path
    except Exception as e:
        print(f"⚠️ YouTube ses kesiti kesilemedi ({video_id}): {e}")

    if out_path.exists():
        try:
            out_path.unlink()
        except Exception:
            pass
    return None


async def _save_edge_tts_with_boundaries(
    text: str,
    voice: str,
    rate: str,
    out_path: Path,
    timings_path: Path,
) -> list[dict]:
    import edge_tts

    try:
        communicate = edge_tts.Communicate(
            text=text,
            voice=voice,
            rate=rate,
            boundary="WordBoundary",
        )
    except TypeError:
        communicate = edge_tts.Communicate(text=text, voice=voice, rate=rate)

    word_timings: list[dict] = []
    tmp_path = out_path.with_suffix(".tmp.mp3")

    with open(tmp_path, "wb") as audio_file:
        async for chunk in communicate.stream():
            ctype = chunk.get("type")
            if ctype == "audio":
                audio_file.write(chunk["data"])
            elif ctype == "WordBoundary":
                offset_sec = round(float(chunk.get("offset", 0)) / 10_000_000.0, 3)
                dur_sec = round(float(chunk.get("duration", 0)) / 10_000_000.0, 3)
                word_text = str(chunk.get("text") or "").strip()
                if word_text:
                    word_timings.append({
                        "text": word_text,
                        "start": offset_sec,
                        "end": round(offset_sec + max(0.05, dur_sec), 3),
                    })

    if tmp_path.exists() and tmp_path.stat().st_size > 500:
        tmp_path.replace(out_path)
        try:
            timings_path.write_text(json.dumps(word_timings, ensure_ascii=False), encoding="utf-8")
        except Exception:
            pass
        return word_timings

    if tmp_path.exists():
        try:
            tmp_path.unlink()
        except Exception:
            pass
    return []


def generate_edge_tts_with_timings(
    text: str,
    accent: str = "en-US",
    rate: str = "+0%",
) -> tuple[Path | None, list[dict]]:
    """
    Doğal sesli kitap kalitesinde MP3 ve milisaniye hassasiyetli WordBoundary
    kelime zaman damgalarını tek seferde üretip önbelleğe alır.
    """
    clean_text = (text or "").strip()
    if not clean_text:
        return None, []

    voice = VOICE_MAP.get(accent, VOICE_MAP["en-US"])
    safe_rate = _normalize_rate(rate)
    key = _hash_key(f"tts2::{voice}::{safe_rate}::{clean_text.lower()}")
    out_path = CACHE_DIR / f"tts_{key}.mp3"
    timings_path = CACHE_DIR / f"tts_{key}.json"

    if out_path.exists() and out_path.stat().st_size > 500 and timings_path.exists():
        try:
            cached_timings = json.loads(timings_path.read_text(encoding="utf-8"))
            if isinstance(cached_timings, list):
                return out_path, cached_timings
        except Exception:
            pass

    try:
        timings = asyncio.run(
            _save_edge_tts_with_boundaries(clean_text, voice, safe_rate, out_path, timings_path)
        )
        if out_path.exists() and out_path.stat().st_size > 500:
            return out_path, timings
    except Exception as e:
        print(f"⚠️ edge-tts ses üretimi hatası: {e}")

    return None, []


def generate_edge_tts_audio(
    text: str,
    accent: str = "en-US",
    rate: str = "+0%",
) -> Path | None:
    audio_path, _ = generate_edge_tts_with_timings(text, accent=accent, rate=rate)
    return audio_path


def get_audio_file_for_sentence(
    text: str,
    accent: str = "en-US",
    video_id: str | None = None,
    start_sec: float | None = None,
    end_sec: float | None = None,
    rate: str = "+0%",
) -> tuple[Path | None, str]:
    if video_id and start_sec is not None and end_sec is not None:
        yt_path = extract_youtube_audio_clip(video_id, start_sec, end_sec)
        if yt_path:
            return yt_path, "youtube_clip"

    tts_path = generate_edge_tts_audio(text, accent=accent, rate=rate)
    if tts_path:
        return tts_path, "edge_tts"

    return None, "none"


def prewarm_audio_for_analysis_async(video_id: str | None = None, words_list: list | None = None):
    def _youtube_worker():
        if not video_id:
            return
        try:
            full_audio = download_youtube_full_audio(video_id)
            if not full_audio or not words_list:
                return

            clip_tasks: list[tuple[str, float, float]] = []
            seen_clips = set()
            for item in words_list[:45]:
                if not isinstance(item, dict):
                    continue
                v_id = item.get("source_video_id") or video_id
                s_sec = item.get("clip_start")
                e_sec = item.get("clip_end")
                if v_id and s_sec is not None and e_sec is not None:
                    clip_key = (v_id, round(float(s_sec), 2), round(float(e_sec), 2))
                    if clip_key not in seen_clips:
                        seen_clips.add(clip_key)
                        clip_tasks.append(clip_key)

            if clip_tasks:
                with ThreadPoolExecutor(max_workers=4) as executor:
                    futures = [
                        executor.submit(extract_youtube_audio_clip, v_id, s_sec, e_sec)
                        for v_id, s_sec, e_sec in clip_tasks
                    ]
                    for f in futures:
                        try:
                            f.result(timeout=15)
                        except Exception:
                            pass
        except Exception as e:
            print(f"⚠️ YouTube ön-hazırlama hatası: {e}")

    def _tts_worker():
        if not words_list:
            return
        try:
            tts_tasks: list[tuple[str, str]] = []
            seen_tts = set()
            for item in words_list[:20]:
                if not isinstance(item, dict):
                    continue
                w = (item.get("kelime") or "").strip()
                if w:
                    for acc in ("en-US", "en-GB"):
                        k = (w.lower(), acc)
                        if k not in seen_tts:
                            seen_tts.add(k)
                            tts_tasks.append((w, acc))
                ctx = (item.get("baglam") or "").strip()
                if ctx and not video_id:
                    k = (ctx.lower(), "en-US")
                    if k not in seen_tts:
                        seen_tts.add(k)
                        tts_tasks.append((ctx, "en-US"))

            if tts_tasks:
                with ThreadPoolExecutor(max_workers=5) as executor:
                    futures = [
                        executor.submit(generate_edge_tts_audio, text_val, acc)
                        for text_val, acc in tts_tasks
                    ]
                    for f in futures:
                        try:
                            f.result(timeout=15)
                        except Exception:
                            pass
        except Exception as e:
            print(f"⚠️ TTS ön-hazırlama hatası: {e}")

    if video_id:
        threading.Thread(target=_youtube_worker, daemon=True).start()
    if words_list:
        threading.Thread(target=_tts_worker, daemon=True).start()