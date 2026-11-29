import os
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

VOICE_MAP = {
    "en-US": "en-US-AriaNeural",
    "en-GB": "en-GB-SoniaNeural",
}

_VIDEO_LOCKS: dict[str, threading.Lock] = {}
_GLOBAL_LOCK = threading.Lock()


def _get_video_lock(video_id: str) -> threading.Lock:
    with _GLOBAL_LOCK:
        if video_id not in _VIDEO_LOCKS:
            _VIDEO_LOCKS[video_id] = threading.Lock()
        return _VIDEO_LOCKS[video_id]


def _hash_key(raw: str) -> str:
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()[:24]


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
    """
    YouTube videosunun sadece ses akışını tek seferde sunucu önbelleğine indirir.
    Kullanıcıdan bağımsızdır; tüm kullanıcılar aynı önbellekten yararlanır.
    """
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
                "format": "bestaudio[ext=m4a]/bestaudio/best",
                "outtmpl": out_template,
                "quiet": True,
                "no_warnings": True,
                "noplaylist": True,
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
    """
    Önbelleğe indirilmiş YouTube ses dosyasından sadece [start_sec, end_sec]
    aralığını yerel diskten ~0.05 sn içinde MP3 olarak keser.
    """
    if not video_id or start_sec is None or end_sec is None:
        return None

    start_val = max(0.0, float(start_sec))
    end_val = max(start_val + 0.8, float(end_sec))
    if end_val - start_val > 25.0:
        end_val = start_val + 25.0

    key = _hash_key(f"yt::{video_id}::{start_val:.2f}::{end_val:.2f}")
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
        cmd = [
            ffmpeg_bin,
            "-y",
            "-ss", f"{start_val:.2f}",
            "-i", str(full_audio),
            "-t", f"{duration:.2f}",
            "-vn",
            "-acodec", "libmp3lame",
            "-ab", "128k",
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


async def _save_edge_tts(text: str, voice: str, out_path: Path):
    import edge_tts

    communicate = edge_tts.Communicate(text=text, voice=voice, rate="+0%")
    await communicate.save(str(out_path))


def generate_edge_tts_audio(text: str, accent: str = "en-US") -> Path | None:
    """
    Microsoft Neural (edge-tts) ile doğal vurgulu İngilizce MP3 üretir ve önbelleğe alır.
    """
    clean_text = (text or "").strip()
    if not clean_text:
        return None

    voice = VOICE_MAP.get(accent, VOICE_MAP["en-US"])
    key = _hash_key(f"tts::{voice}::{clean_text.lower()}")
    out_path = CACHE_DIR / f"tts_{key}.mp3"

    if out_path.exists() and out_path.stat().st_size > 500:
        return out_path

    try:
        asyncio.run(_save_edge_tts(clean_text, voice, out_path))
        if out_path.exists() and out_path.stat().st_size > 500:
            return out_path
    except Exception as e:
        print(f"⚠️ edge-tts ses üretimi hatası: {e}")

    return None


def get_audio_file_for_sentence(
    text: str,
    accent: str = "en-US",
    video_id: str | None = None,
    start_sec: float | None = None,
    end_sec: float | None = None,
) -> tuple[Path | None, str]:
    """
    Önce YouTube orijinal ses kesitini dener; yoksa veya başarısız olursa
    doğal edge-tts sesini döner.
    """
    if video_id and start_sec is not None and end_sec is not None:
        yt_path = extract_youtube_audio_clip(video_id, start_sec, end_sec)
        if yt_path:
            return yt_path, "youtube_clip"

    tts_path = generate_edge_tts_audio(text, accent=accent)
    if tts_path:
        return tts_path, "edge_tts"

    return None, "none"


def prewarm_audio_for_analysis_async(video_id: str | None = None, words_list: list | None = None):
    """
    Analiz biter bitmez arka planda:
    1) İlk kelimelerin US/UK telaffuzlarını paralel olarak önbelleğe alır (0 ms tepki için).
    2) YouTube tam sesini ve bağlam kesitlerini önceden hazırlar.
    """
    def _worker():
        try:
            tts_tasks: list[tuple[str, str]] = []
            if words_list:
                for item in words_list[:12]:
                    if not isinstance(item, dict):
                        continue
                    w = (item.get("kelime") or "").strip()
                    if w:
                        tts_tasks.append((w, "en-US"))
                        tts_tasks.append((w, "en-GB"))
                    ctx = (item.get("baglam") or "").strip()
                    if ctx and not video_id:
                        tts_tasks.append((ctx, "en-US"))

            if tts_tasks:
                with ThreadPoolExecutor(max_workers=4) as executor:
                    futures = [
                        executor.submit(generate_edge_tts_audio, text_val, acc)
                        for text_val, acc in tts_tasks
                    ]
                    for f in futures:
                        try:
                            f.result(timeout=15)
                        except Exception:
                            pass

            if video_id:
                download_youtube_full_audio(video_id)
                if words_list:
                    for item in words_list[:15]:
                        if not isinstance(item, dict):
                            continue
                        v_id = item.get("source_video_id") or video_id
                        s_sec = item.get("clip_start")
                        e_sec = item.get("clip_end")
                        if v_id and s_sec is not None and e_sec is not None:
                            extract_youtube_audio_clip(v_id, s_sec, e_sec)
        except Exception as e:
            print(f"⚠️ Arka plan ses ön-hazırlama hatası: {e}")

    threading.Thread(target=_worker, daemon=True).start()