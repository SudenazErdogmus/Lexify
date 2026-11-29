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

        segments = []
        parcalar = []
        for snippet in fetched_transcript:
            temiz_parca = snippet.text.replace('\n', ' ').strip()
            if not temiz_parca:
                continue
            start_sec = float(getattr(snippet, 'start', 0.0) or 0.0)
            dur_sec = float(getattr(snippet, 'duration', 0.0) or 0.0)
            segments.append({
                "text": temiz_parca,
                "start": round(start_sec, 2),
                "end": round(start_sec + max(dur_sec, 0.5), 2),
            })
            parcalar.append(temiz_parca)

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
    (start_sec, end_sec) aralığını bulur. Eşleşme yoksa (None, None) döner.
    """
    if not sentence or not segments:
        return None, None

    target_tokens = re.findall(r"[a-z0-9']+", sentence.lower())
    if len(target_tokens) < 2:
        return None, None

    # Her kelimenin hangi segmente ait olduğunu haritala
    flat_tokens = []
    for idx, seg in enumerate(segments):
        seg_tokens = re.findall(r"[a-z0-9']+", (seg.get("text") or "").lower())
        for tok in seg_tokens:
            flat_tokens.append((tok, idx))

    if not flat_tokens:
        return None, None

    words_only = [t[0] for t in flat_tokens]
    n = len(target_tokens)
    m = len(words_only)

    # 1) Birebir ardışık eşleşme dene
    for i in range(0, m - n + 1):
        if words_only[i:i + n] == target_tokens:
            start_idx = flat_tokens[i][1]
            end_idx = flat_tokens[i + n - 1][1]
            start_s = max(0.0, float(segments[start_idx]["start"]) - 0.25)
            end_s = float(segments[end_idx]["end"]) + 0.35
            return round(start_s, 2), round(end_s, 2)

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
        start_idx = flat_tokens[best_range[0]][1]
        end_idx = flat_tokens[best_range[1]][1]
        start_s = max(0.0, float(segments[start_idx]["start"]) - 0.25)
        end_s = float(segments[end_idx]["end"]) + 0.35
        return round(start_s, 2), round(end_s, 2)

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
    test_url = "https://www.youtube.com/watch?v=arj7oStGLkU"  # İngilizce bir video
    print(f"Test ediliyor: {test_url}\n")

    sonuc = icerik_cek(test_url)
    if sonuc["basarili"]:
        print("✅ BAŞARILI! Çekilen Metin (İlk 300 karakter):")
        print(sonuc['metin'][:300] + "...")
        print(f"Segment sayısı: {len(sonuc.get('segments', []))}")
    else:
        print(f"❌ HATA: {sonuc['hata']}")