# api/utils.py
import re
from urllib.parse import urlparse, parse_qs
from youtube_transcript_api import YouTubeTranscriptApi
import trafilatura


def youtube_video_id_cikar(url):
    query = urlparse(url)
    if query.hostname == 'youtu.be':
        return query.path.lstrip('/').split('/')[0]
    if query.hostname in ('www.youtube.com', 'youtube.com', 'm.youtube.com'):
        if query.path == '/watch':
            p = parse_qs(query.query)
            return p.get('v', [None])[0]
        if query.path.startswith('/embed/'):
            return query.path.split('/')[2]
        if query.path.startswith('/v/'):
            return query.path.split('/')[2]
        if query.path.startswith('/shorts/'):
            return query.path.split('/')[2]
    return None


def _clamp_segments(raw_segments):
    """
    YouTube altyazılarında bir segmentin bitiş süresi (start + duration)
    çoğunlukla bir sonraki segmentin başlangıcıyla çakışır.
    Bu fonksiyon her segmentin bitişini sonraki segmentin başlangıcıyla sınırlar.
    """
    clamped = []
    total = len(raw_segments)
    for i, seg in enumerate(raw_segments):
        start_s = float(seg.get("start", 0.0) or 0.0)
        raw_end = float(seg.get("end", start_s + 0.5) or (start_s + 0.5))
        end_s = max(start_s + 0.15, raw_end)

        if i + 1 < total:
            next_start = float(raw_segments[i + 1].get("start", 0.0) or 0.0)
            if next_start > start_s + 0.05:
                end_s = min(end_s, next_start)

        clamped.append({
            "text": seg.get("text", ""),
            "start": round(start_s, 2),
            "end": round(max(start_s + 0.12, end_s), 2),
        })
    return clamped


def youtube_metni_cek(url, diller=None):
    if diller is None:
        diller = ['en', 'en-US', 'en-GB', 'en-CA', 'en-AU', 'en-IE', 'en-NZ', 'en-IN', 'tr']

    video_id = youtube_video_id_cikar(url)
    if not video_id:
        return {"basarili": False, "hata": "Geçersiz YouTube linki."}

    try:
        ytt_api = YouTubeTranscriptApi()
        fetched_transcript = None

        # 1) Öncelikli dil listesinden doğrudan çekmeyi dene
        try:
            fetched_transcript = ytt_api.fetch(video_id, languages=diller)
        except Exception:
            # 2) Bulunamazsa videodaki tüm altyazıları listele, herhangi bir 'en' ile başlayanı seç
            transcript_list = ytt_api.list(video_id)
            secilen = None
            for t in transcript_list:
                if t.language_code.lower().startswith('en'):
                    secilen = t
                    break
            if secilen is None:
                for t in transcript_list:
                    secilen = t
                    break
            if secilen is not None:
                fetched_transcript = secilen.fetch()

        if not fetched_transcript:
            return {"basarili": False, "hata": "Bu video için uygun bir altyazı bulunamadı."}

        raw_segments = []
        parcalar = []
        for snippet in fetched_transcript:
            temiz_parca = snippet.text.replace('\n', ' ').strip()
            if not temiz_parca:
                continue
            start_sec = float(getattr(snippet, 'start', 0.0) or 0.0)
            dur_sec = float(getattr(snippet, 'duration', 0.0) or 0.0)
            raw_segments.append({
                "text": temiz_parca,
                "start": start_sec,
                "end": start_sec + max(dur_sec, 0.3),
            })
            parcalar.append(temiz_parca)

        segments = _clamp_segments(raw_segments)
        tam_metin = " ".join(parcalar)
        return {
            "basarili": True,
            "metin": tam_metin,
            "video_id": video_id,
            "segments": segments,
        }
    except Exception as e:
        return {"basarili": False, "hata": f"Altyazı çekilemedi: {str(e)}"}


def cumle_zaman_araligi_bul(sentence, segments):
    """
    Verilen İngilizce cümlenin YouTube altyazı segmentleri içindeki
    kelime bazlı hassas (start_sec, end_sec) aralığını bulur.
    Bir sonraki cümlenin başlangıcına taşmayı engeller.
    """
    if not sentence or not segments:
        return None, None

    target_tokens = re.findall(r"[a-z0-9']+", sentence.lower())
    if len(target_tokens) < 2:
        return None, None

    clean_segments = _clamp_segments(segments)

    # Her kelime için segment içi ağırlıklı (w_start, w_end) zamanı hesapla
    flat_tokens = []
    for seg in clean_segments:
        seg_tokens = re.findall(r"[a-z0-9']+", (seg.get("text") or "").lower())
        if not seg_tokens:
            continue

        seg_start = float(seg["start"])
        seg_end = max(seg_start + 0.15, float(seg["end"]))
        seg_dur = seg_end - seg_start
        weights = [max(1.5, (len(tok) ** 0.85)) for tok in seg_tokens]
        total_w = sum(weights) or 1.0

        cursor_t = seg_start
        for tok, w in zip(seg_tokens, weights):
            w_dur = (w / total_w) * seg_dur
            flat_tokens.append((tok, cursor_t, cursor_t + w_dur))
            cursor_t += w_dur

    if not flat_tokens:
        return None, None

    words_only = [t[0] for t in flat_tokens]
    n = len(target_tokens)
    m = len(words_only)

    def _build_tight_range(start_idx: int, end_idx: int):
        first_start = flat_tokens[start_idx][1]
        last_end = flat_tokens[end_idx][2]

        start_s = max(0.0, first_start - 0.10)
        end_s = last_end + 0.08

        # Bir sonraki kelime hemen geliyorsa onun başlangıcından önce kes
        if end_idx + 1 < m:
            next_word_start = flat_tokens[end_idx + 1][1]
            if next_word_start > first_start + 0.25:
                end_s = min(end_s, max(last_end, next_word_start - 0.04))

        return round(start_s, 2), round(max(start_s + 0.35, end_s), 2)

    # 1) Birebir ardışık eşleşme dene
    for i in range(0, m - n + 1):
        if words_only[i:i + n] == target_tokens:
            return _build_tight_range(i, i + n - 1)

    # 2) Ufak noktalama/kelime farkı varsa en yüksek örtüşen pencereyi bul
    target_set = set(target_tokens)
    best_score = 0.0
    best_range = None
    win = min(n, m)
    for i in range(0, m - win + 1):
        window_set = set(words_only[i:i + win])
        score = len(target_set & window_set) / max(len(target_set), 1)
        if score > best_score:
            best_score = score
            best_range = (i, i + win - 1)

    if best_range and best_score >= 0.7:
        return _build_tight_range(best_range[0], best_range[1])

    return None, None


def makale_metni_cek(url):
    try:
        indirilen_icerik = trafilatura.fetch_url(url)
        if indirilen_icerik:
            metin = trafilatura.extract(indirilen_icerik, include_comments=False, include_tables=False)
            if metin:
                return {"basarili": True, "metin": metin, "video_id": None, "segments": []}
            return {"basarili": False, "hata": "Sitede ana metin bulunamadı."}
        return {"basarili": False, "hata": "Siteye ulaşılamadı."}
    except Exception as e:
        return {"basarili": False, "hata": f"Hata: {str(e)}"}


def icerik_cek(url):
    if "youtube.com" in url or "youtu.be" in url:
        return youtube_metni_cek(url)
    else:
        return makale_metni_cek(url)


# --- TEST KISMI ---
if __name__ == "__main__":
    test_url = "https://www.youtube.com/watch?v=arj7oStGLkU"
    print(f"Test ediliyor: {test_url}\n")

    sonuc = icerik_cek(test_url)
    if sonuc["basarili"]:
        print("✅ BAŞARILI! Çekilen Metin (İlk 300 karakter):")
        print(sonuc['metin'][:300] + "...")
        print(f"Segment sayısı: {len(sonuc.get('segments', []))}")
    else:
        print(f"❌ HATA: {sonuc['hata']}")