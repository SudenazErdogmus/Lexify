import logging
import threading

from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework.permissions import IsAuthenticated
from rest_framework.parsers import JSONParser

from .universal_video_service import (
    detect_video_source,
    build_video_transcript,
)

from .universal_media_service import (
    probe_video_source,
    analyze_video_url,
)

from .universal_transcription_service import (
    get_transcription_status,
)

from .universal_language_service import (
    analyze_universal_language,
)


logger = logging.getLogger(__name__)

MAX_SUBTITLE_LENGTH = 2_000_000

VALID_LEVELS = {
    "A1", "A2", "B1",
    "B2", "C1", "C2",
}

_analysis_lock = threading.Lock()


# ======================================================
# YARDIMCI FONKSİYONLAR
# ======================================================

def error_response(message, status_code=400):

    return Response({
        "basarili": False,
        "hata": message,
    }, status=status_code)


def get_request_url(request):

    value = request.data.get("url")

    return (
        value.strip()
        if isinstance(value, str)
        else ""
    )


def get_user_level(request):

    level = str(
        request.data.get("level")
        or getattr(
            request.user,
            "current_level",
            "B1",
        )
        or "B1"
    ).strip().upper()

    if level not in VALID_LEVELS:
        return "B1"

    return level


def attach_language_analysis(
    result,
    user_level,
):

    transcript = result.get(
        "ham_metin",
        "",
    )

    try:

        language_result = (
            analyze_universal_language(
                transcript,
                user_level,
            )
        )

        if not language_result.get(
            "basarili"
        ):

            return {
                **result,

                "language_analysis_success": False,

                "language_analysis_error": (
                    language_result.get("hata")
                    or "Dil analizi tamamlanamadı."
                ),

                "bulunan_kelimeler": [],

                "cefr_dagilimi": {},

                "audio_mode": "original_video",

                "tts_enabled": False,
            }

        return {
            **result,

            "language_analysis_success": True,

            "kullanici_seviyesi": user_level,

            "bulunan_kelimeler": (
                language_result.get(
                    "bulunan_kelimeler",
                    [],
                )
            ),

            "analyzed_word_count": (
                language_result.get(
                    "kelime_sayisi",
                    0,
                )
            ),

            "cefr_dagilimi": (
                language_result.get(
                    "cefr_dagilimi",
                    {},
                )
            ),

            "analysis_version": (
                language_result.get(
                    "analysis_version",
                    "universal_v1",
                )
            ),

            "audio_mode": "original_video",

            "tts_enabled": False,
        }

    except Exception:

        logger.exception(
            "Universal Video dil analizi başarısız."
        )

        return {
            **result,

            "language_analysis_success": False,

            "language_analysis_error": (
                "Dil analizi tamamlanamadı."
            ),

            "bulunan_kelimeler": [],

            "cefr_dagilimi": {},

            "audio_mode": "original_video",

            "tts_enabled": False,
        }


# ======================================================
# SERVİS DURUMU
# ======================================================

class UniversalVideoStatusView(APIView):

    permission_classes = [IsAuthenticated]

    def get(self, request):

        return Response({
            "basarili": True,

            "enabled": True,

            "supported_sources": [
                "approved_direct_video",
            ],

            "supported_subtitles": [
                "srt",
                "vtt",
            ],

            "word_timestamps": True,

            "language_analysis": True,

            "supported_levels": [
                "A1", "A2", "B1",
                "B2", "C1", "C2",
            ],

            "phrasal_verbs": True,

            "idioms": True,

            "audio_mode": "original_video",

            "tts_enabled": False,

            "analysis_busy": (
                _analysis_lock.locked()
            ),

            "transcription": (
                get_transcription_status()
            ),

        }, status=200)


# ======================================================
# VİDEO BAĞLANTISINI TANIMLA
# ======================================================

class UniversalVideoDetectView(APIView):

    permission_classes = [IsAuthenticated]

    parser_classes = [JSONParser]

    def post(self, request):

        url = get_request_url(request)

        if not url:

            return error_response(
                "Video bağlantısı gerekli."
            )

        try:

            result = detect_video_source(url)

            return Response(
                result,
                status=(
                    200
                    if result.get("basarili")
                    else 400
                ),
            )

        except Exception:

            logger.exception(
                "Video bağlantısı tanımlanamadı."
            )

            return error_response(
                "Video bağlantısı kontrol edilemedi.",
                500,
            )


# ======================================================
# VİDEO ERİŞİM KONTROLÜ
# ======================================================

class UniversalVideoProbeView(APIView):

    permission_classes = [IsAuthenticated]

    parser_classes = [JSONParser]

    def post(self, request):

        url = get_request_url(request)

        if not url:

            return error_response(
                "Video bağlantısı gerekli."
            )

        try:

            result = probe_video_source(url)

            if not result.get("basarili"):

                return error_response(
                    result.get("hata")
                    or "Video kaynağı desteklenmiyor."
                )

            return Response(
                result,
                status=200,
            )

        except Exception:

            logger.exception(
                "Video erişim kontrolü başarısız."
            )

            return error_response(
                "Video kaynağı kontrol edilemedi.",
                500,
            )


# ======================================================
# VİDEO + WHISPER + CEFR ANALİZİ
# ======================================================

class UniversalVideoAnalyzeView(APIView):

    permission_classes = [IsAuthenticated]

    parser_classes = [JSONParser]

    def post(self, request):

        url = get_request_url(request)

        if not url:

            return error_response(
                "Video bağlantısı gerekli."
            )

        try:

            source = detect_video_source(url)

        except Exception:

            logger.exception(
                "Video türü belirlenemedi."
            )

            return error_response(
                "Geçersiz video bağlantısı."
            )

        if not source.get("basarili"):

            return error_response(
                source.get("hata")
                or "Geçersiz video bağlantısı."
            )

        if source.get("source_type") == "youtube":

            return Response({
                "basarili": False,

                "hata": (
                    "YouTube bağlantıları mevcut "
                    "YouTube sistemiyle analiz edilir."
                ),

                "use_existing_system": True,

                "source_type": "youtube",

            }, status=400)

        if request.data.get(
            "rights_confirmed"
        ) is not True:

            return error_response(
                "Video analiz izni doğrulanmadı."
            )

        if not _analysis_lock.acquire(
            blocking=False
        ):

            return error_response(
                "Başka bir video analizi devam ediyor.",
                429,
            )

        try:

            user_level = get_user_level(
                request
            )

            # 1. İzinli video kaynağından
            # konuşma metni çıkar.

            result = analyze_video_url(url)

            if not result.get("basarili"):

                return error_response(
                    result.get("hata")
                    or (
                        "Video analiz edilemedi. "
                        "Kaynak desteklenmiyor veya "
                        "konuşma bulunamadı."
                    )
                )

            # 2. Orijinal video bilgilerini
            # ve kelime zamanlamalarını koru.

            media_type = result.get(
                "source_type",
                "direct_video",
            )

            # İzinli doğrudan video adresi.
            # Backend video_url döndürmüyorsa
            # doğrulanmış kaynak URL kullanılır.

            video_url = (
                result.get("video_url")
                or url
            )

            response_data = {
                **result,

                "basarili": True,

                "source_type": "universal_video",

                "media_type": media_type,

                "source_url": url,

                "video_url": video_url,

                "reader_type": "universal",

                "use_existing_system": False,

                "video_id": None,

                "audio_mode": "original_video",

                "tts_enabled": False,
            }

            # 3. Mevcut Lexify dil motorunu kullan.
            # Orijinal konuşma metni değiştirilmez.

            response_data = (
                attach_language_analysis(
                    response_data,
                    user_level,
                )
            )

            return Response(
                response_data,
                status=200,
            )

        except Exception:

            logger.exception(
                "Universal Video analiz hatası."
            )

            return error_response(
                "Video analizi tamamlanamadı.",
                500,
            )

        finally:

            _analysis_lock.release()


# ======================================================
# ALTYAZI ANALİZİ
# ======================================================

class UniversalVideoSubtitleView(APIView):

    permission_classes = [IsAuthenticated]

    parser_classes = [JSONParser]

    def post(self, request):

        subtitles = request.data.get(
            "subtitles"
        )

        if not isinstance(subtitles, str):

            return error_response(
                "Geçerli bir altyazı gerekli."
            )

        if not subtitles.strip():

            return error_response(
                "Altyazı boş olamaz."
            )

        if len(subtitles) > MAX_SUBTITLE_LENGTH:

            return error_response(
                "Altyazı dosyası çok büyük."
            )

        if request.data.get(
            "rights_confirmed"
        ) is not True:

            return error_response(
                "Altyazı analiz izni doğrulanmadı."
            )

        try:

            result = build_video_transcript(
                subtitles
            )

            if not result.get("basarili"):

                return error_response(
                    result.get("hata")
                    or "Altyazı okunamadı."
                )

            response_data = {
                **result,

                "source_type": "subtitle",

                "reader_type": "universal",

                "has_word_timings": False,

                "word_timings": [],
            }

            return Response(
                response_data,
                status=200,
            )

        except Exception:

            logger.exception(
                "Altyazı analiz hatası."
            )

            return error_response(
                "Altyazı analiz edilemedi.",
                500,
            )