import io
import re
import threading
from PIL import Image, ImageOps

_OCR_ENGINE = None
_OCR_LOCK = threading.Lock()


def _get_ocr_engine():
    global _OCR_ENGINE
    if _OCR_ENGINE is None:
        with _OCR_LOCK:
            if _OCR_ENGINE is None:
                from rapidocr_onnxruntime import RapidOCR
                _OCR_ENGINE = RapidOCR()
    return _OCR_ENGINE


def _clean_book_lines(lines: list[str]) -> str:
    """
    Kitap sayfasından okunan satırları temizler:
    - Tek başına duran sayfa numaralarını atar
    - Satır sonu tireyle bölünmüş kelimeleri (impor- / tant -> important) birleştirir
    - Boşluk ve noktalama düzenini toparlar
    """
    cleaned_lines = []
    for raw in lines:
        line = re.sub(r"\s+", " ", (raw or "")).strip()
        if not line:
            continue
        # Tek başına sayfa numarası (ör. "42", "- 42 -", "Page 12")
        if re.fullmatch(r"[-–—\s]*(?:page\s*)?\d{1,4}[-–—\s]*", line, re.IGNORECASE):
            continue
        cleaned_lines.append(line)

    if not cleaned_lines:
        return ""

    merged = cleaned_lines[0]
    for nxt in cleaned_lines[1:]:
        # Satır sonu tireyle bölünmüş kelimeyi birleştir
        if merged.endswith("-") and nxt and nxt[0].islower():
            merged = merged[:-1] + nxt
        else:
            merged = f"{merged} {nxt}"

    merged = re.sub(r"\s+([.,!?;:])", r"\1", merged)
    merged = re.sub(r"\s{2,}", " ", merged).strip()
    return merged


def extract_text_from_image_bytes(image_bytes: bytes) -> dict:
    """
    Fiziksel kitap veya ekran fotoğrafından (bytes) İngilizce metni çıkarır.
    """
    if not image_bytes:
        return {"basarili": False, "hata": "Fotoğraf verisi boş."}

    try:
        img = Image.open(io.BytesIO(image_bytes))
        img = ImageOps.exif_transpose(img).convert("RGB")

        # Çok büyük kamera fotoğraflarını OCR hızı için optimize et (maks 1800px)
        max_side = 1800
        if max(img.size) > max_side:
            img.thumbnail((max_side, max_side), Image.Resampling.LANCZOS)

        buf = io.BytesIO()
        img.save(buf, format="PNG")
        png_bytes = buf.getvalue()
    except Exception as exc:
        return {"basarili": False, "hata": f"Fotoğraf okunamadı: {exc}"}

    try:
        engine = _get_ocr_engine()
        result, _ = engine(png_bytes)
    except ImportError:
        return {
            "basarili": False,
            "hata": "OCR paketi kurulu değil. Terminalde 'pip install rapidocr-onnxruntime pillow' çalıştırın.",
        }
    except Exception as exc:
        return {"basarili": False, "hata": f"Metin okuma (OCR) hatası: {exc}"}

    if not result:
        return {
            "basarili": False,
            "hata": "Fotoğrafta okunabilir bir İngilizce metin bulunamadı. Daha net ve aydınlık bir fotoğraf deneyin.",
        }

    # Satırları yukarıdan aşağıya, aynı satırdakileri soldan sağa sırala
    items = []
    for entry in result:
        if not entry or len(entry) < 2:
            continue
        box = entry[0]
        text = str(entry[1] or "").strip()
        score = float(entry[2]) if len(entry) > 2 and entry[2] is not None else 1.0
        if not text or score < 0.35:
            continue

        try:
            ys = [pt[1] for pt in box]
            xs = [pt[0] for pt in box]
            top_y = min(ys)
            left_x = min(xs)
            line_h = max(10.0, max(ys) - top_y)
        except Exception:
            top_y, left_x, line_h = 0.0, 0.0, 20.0

        items.append((top_y, left_x, line_h, text))

    if not items:
        return {
            "basarili": False,
            "hata": "Fotoğraftaki metin yeterince net okunamadı. Sayfayı biraz daha yakından çekin.",
        }

    # Yakın Y koordinatlarını aynı satır bandında grupla
    items.sort(key=lambda x: (x[0], x[1]))
    ordered_texts = []
    current_row = [items[0]]

    for item in items[1:]:
        ref_y = current_row[0][0]
        ref_h = current_row[0][2]
        if abs(item[0] - ref_y) <= ref_h * 0.6:
            current_row.append(item)
        else:
            current_row.sort(key=lambda x: x[1])
            ordered_texts.append(" ".join(x[3] for x in current_row))
            current_row = [item]

    current_row.sort(key=lambda x: x[1])
    ordered_texts.append(" ".join(x[3] for x in current_row))

    final_text = _clean_book_lines(ordered_texts)
    if len(final_text) < 5:
        return {
            "basarili": False,
            "hata": "Fotoğraftan yeterli metin çıkarılamadı.",
        }

    return {"basarili": True, "metin": final_text}