import base64
import binascii

from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework.permissions import IsAuthenticated
from rest_framework.parsers import (
    JSONParser,
    MultiPartParser,
    FormParser,
)

from .ocr_service import extract_text_from_image_bytes
from .tts_service import generate_edge_tts_with_timings


MAX_IMAGE_SIZE = 15 * 1024 * 1024
MAX_BASE64_SIZE = ((MAX_IMAGE_SIZE + 2) // 3) * 4
MAX_TTS_TEXT_LENGTH = 5000


class PhotoOCRView(APIView):
    """
    Fotoğrafı Base64 JSON veya multipart olarak alır.
    RapidOCR ile İngilizce metne dönüştürür.
    """

    permission_classes = [IsAuthenticated]

    parser_classes = [
        JSONParser,
        MultiPartParser,
        FormParser,
    ]

    def post(self, request):
        image_bytes = None

        try:
            image_base64 = request.data.get(
                "image_base64"
            )

            if image_base64 is not None:
                if not isinstance(image_base64, str):
                    return Response(
                        {
                            "basarili": False,
                            "hata": "Fotoğraf verisi geçersiz.",
                        },
                        status=400,
                    )

                image_base64 = image_base64.strip()

                if image_base64.startswith("data:"):
                    if "," not in image_base64:
                        return Response(
                            {
                                "basarili": False,
                                "hata": "Fotoğraf formatı geçersiz.",
                            },
                            status=400,
                        )

                    image_base64 = image_base64.split(
                        ",",
                        1,
                    )[1]

                if not image_base64:
                    return Response(
                        {
                            "basarili": False,
                            "hata": "Fotoğraf verisi boş.",
                        },
                        status=400,
                    )

                if len(image_base64) > MAX_BASE64_SIZE:
                    return Response(
                        {
                            "basarili": False,
                            "hata": "Fotoğraf boyutu 15 MB sınırını aşıyor.",
                        },
                        status=413,
                    )

                try:
                    image_bytes = base64.b64decode(
                        image_base64,
                        validate=True,
                    )

                except (
                    binascii.Error,
                    ValueError,
                    TypeError,
                ):
                    return Response(
                        {
                            "basarili": False,
                            "hata": "Fotoğraf verisi çözümlenemedi. Fotoğrafı yeniden seçin.",
                        },
                        status=400,
                    )

            else:
                # Eski multipart yöntemine uyumluluk.
                image_file = request.FILES.get(
                    "image"
                )

                if image_file is not None:
                    if image_file.size > MAX_IMAGE_SIZE:
                        return Response(
                            {
                                "basarili": False,
                                "hata": "Fotoğraf boyutu 15 MB sınırını aşıyor.",
                            },
                            status=413,
                        )

                    image_bytes = image_file.read()

            if not image_bytes:
                return Response(
                    {
                        "basarili": False,
                        "hata": "Lütfen bir kitap veya ekran fotoğrafı yükleyin.",
                    },
                    status=400,
                )

            if len(image_bytes) > MAX_IMAGE_SIZE:
                return Response(
                    {
                        "basarili": False,
                        "hata": "Fotoğraf boyutu 15 MB sınırını aşıyor.",
                    },
                    status=413,
                )

            print(
                f"[Lexify OCR] Fotoğraf alındı: "
                f"{len(image_bytes)} byte"
            )

            result = extract_text_from_image_bytes(
                image_bytes
            )

            if not result.get("basarili"):
                error_message = result.get(
                    "hata",
                    "Fotoğraftan İngilizce metin çıkarılamadı.",
                )

                print(
                    f"[Lexify OCR] Hata: {error_message}"
                )

                return Response(
                    {
                        "basarili": False,
                        "hata": error_message,
                    },
                    status=400,
                )

            extracted_text = (
                result.get("metin") or ""
            ).strip()

            if not extracted_text:
                return Response(
                    {
                        "basarili": False,
                        "hata": "Fotoğrafta okunabilir metin bulunamadı.",
                    },
                    status=400,
                )

            word_count = len(
                extracted_text.split()
            )

            print(
                f"[Lexify OCR] Başarılı: "
                f"{word_count} kelime, "
                f"{len(extracted_text)} karakter."
            )

            return Response(
                {
                    "basarili": True,
                    "metin": extracted_text,
                    "ham_metin": extracted_text,
                    "kelime_sayisi": word_count,
                    "karakter_sayisi": len(
                        extracted_text
                    ),
                    "kaynak": "photo_ocr",
                },
                status=200,
            )

        except Exception as exc:
            print(
                f"[Lexify OCR] Beklenmeyen hata: {exc}"
            )

            return Response(
                {
                    "basarili": False,
                    "hata": (
                        "Fotoğraf işlenirken bir hata oluştu. "
                        "Lütfen tekrar deneyin."
                    ),
                },
                status=500,
            )


class ReaderTimingsView(APIView):
    """
    Edge TTS doğal İngilizce seslendirmesinin
    kelime başlangıç ve bitiş zamanlarını döndürür.
    """

    permission_classes = [IsAuthenticated]

    def get(self, request):
        return self._generate(
            request.query_params
        )

    def post(self, request):
        return self._generate(
            request.data
        )

    def _generate(self, params):
        text = str(
            params.get("text") or ""
        ).strip()

        accent = str(
            params.get("accent") or "en-US"
        ).strip()

        rate = str(
            params.get("rate") or "+0%"
        ).strip()

        if not text:
            return Response(
                {
                    "basarili": False,
                    "hata": "Seslendirilecek metin gerekli.",
                },
                status=400,
            )

        if len(text) > MAX_TTS_TEXT_LENGTH:
            return Response(
                {
                    "basarili": False,
                    "hata": "Seslendirilecek metin çok uzun.",
                },
                status=400,
            )

        if accent not in (
            "en-US",
            "en-GB",
        ):
            accent = "en-US"

        allowed_rates = {
            "-20%",
            "-15%",
            "-10%",
            "+0%",
            "+10%",
            "+15%",
            "+20%",
        }

        if rate not in allowed_rates:
            rate = "+0%"

        try:
            audio_path, raw_timings = (
                generate_edge_tts_with_timings(
                    text=text,
                    accent=accent,
                    rate=rate,
                )
            )

            if (
                not audio_path
                or not audio_path.exists()
            ):
                return Response(
                    {
                        "basarili": False,
                        "hata": "Doğal seslendirme oluşturulamadı.",
                    },
                    status=502,
                )

            timings = []

            for item in raw_timings or []:
                if not isinstance(item, dict):
                    continue

                word = str(
                    item.get("text") or ""
                ).strip()

                if not word:
                    continue

                try:
                    start = float(
                        item.get("start", 0)
                    )

                    end = float(
                        item.get("end", start)
                    )

                except (
                    TypeError,
                    ValueError,
                ):
                    continue

                timings.append(
                    {
                        "text": word,
                        "start": max(
                            0.0,
                            start,
                        ),
                        "end": max(
                            0.0,
                            start,
                            end,
                        ),
                    }
                )

            timings.sort(
                key=lambda item: item["start"]
            )

            duration = max(
                (
                    item["end"]
                    for item in timings
                ),
                default=0.0,
            )

            return Response(
                {
                    "basarili": True,
                    "text": text,
                    "accent": accent,
                    "rate": rate,
                    "timings": timings,
                    "word_timings": timings,
                    "has_word_timings": bool(timings),
                    "duration": duration,
                    "source": "edge_tts",
                },
                status=200,
            )

        except Exception as exc:
            print(
                f"[Lexify Reader TTS] Hata: {exc}"
            )

            return Response(
                {
                    "basarili": False,
                    "hata": "Kelime zaman damgaları oluşturulamadı.",
                },
                status=502,
            )