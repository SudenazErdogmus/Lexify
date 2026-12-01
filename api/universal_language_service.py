import logging

from .views import (
    analyze_text_hybrid,
    metni_analiz_et,
    translate_words_with_fallback,
    _clean_turkish_meaning,
    _prepare_video_words,
)

logger = logging.getLogger(__name__)

VALID_LEVELS = {
    "A1",
    "A2",
    "B1",
    "B2",
    "C1",
    "C2",
}

MAX_TEXT_LENGTH = 250000


def analyze_universal_language(
    transcript,
    user_level="B1",
):
    """
    Universal Video konuşma metnini analiz eder.

    Mevcut Lexify analiz motorunu kullanır.

    - CEFR
    - Phrasal verbs
    - Idioms
    - Türkçe anlamlar
    - İngilizce tanımlar
    - Bağlam cümleleri

    Yapay seslendirme üretmez.
    """

    if not isinstance(transcript, str):
        return {
            "basarili": False,
            "hata": "Geçersiz konuşma metni.",
        }

    text = transcript.strip()

    if not text:
        return {
            "basarili": False,
            "hata": "Konuşma metni bulunamadı.",
        }

    if len(text) > MAX_TEXT_LENGTH:
        return {
            "basarili": False,
            "hata": "Konuşma metni çok uzun.",
        }

    level = str(
        user_level or "B1"
    ).strip().upper()

    if level not in VALID_LEVELS:
        level = "B1"

    def ai_fallback(metin, seviye):

        result = metni_analiz_et(
            metin,
            kullanici_seviyesi=seviye,
        )

        if result.get("basarili"):
            return result.get("veri", [])

        return []

    try:

        analyzed_words = analyze_text_hybrid(
            text,
            user_level=level,
            ai_fallback_fn=ai_fallback,
        )

        analyzed_words = [
            dict(item)
            for item in (analyzed_words or [])
            if isinstance(item, dict)
        ]

        contexts = list({
            (item.get("baglam") or "").strip()
            for item in analyzed_words
            if (item.get("baglam") or "").strip()
            and not (
                item.get("baglam_ceviri") or ""
            ).strip()
        })

        if contexts:

            translation_map = (
                translate_words_with_fallback(
                    contexts
                )
            )

            for item in analyzed_words:

                context = (
                    item.get("baglam") or ""
                ).strip()

                if (
                    context
                    and not item.get("baglam_ceviri")
                ):

                    item["baglam_ceviri"] = (
                        _clean_turkish_meaning(
                            translation_map.get(
                                context.lower(),
                                "",
                            )
                        )
                    )

        lexical_words = _prepare_video_words(
            analyzed_words,
            None,
            [],
        )

        level_counts = {
            "A1": 0,
            "A2": 0,
            "B1": 0,
            "B2": 0,
            "C1": 0,
            "C2": 0,
        }

        for item in lexical_words:

            word_level = str(
                item.get("seviye") or ""
            ).upper()

            if word_level in level_counts:
                level_counts[word_level] += 1

        return {
            "basarili": True,
            "ham_metin": text,
            "kullanici_seviyesi": level,
            "bulunan_kelimeler": lexical_words,
            "kelime_sayisi": len(lexical_words),
            "cefr_dagilimi": level_counts,
            "audio_mode": "original_video",
            "tts_enabled": False,
            "analysis_version": "universal_v1",
        }

    except Exception:

        logger.exception(
            "Universal Video dil analizi hatası."
        )

        return {
            "basarili": False,
            "hata": "Video dil analizi tamamlanamadı.",
        }