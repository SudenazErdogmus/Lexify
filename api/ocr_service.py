import io
import re
import hashlib
import threading
import time

from collections import OrderedDict
from PIL import Image, ImageOps, ImageEnhance, ImageFilter


_OCR_ENGINE = None
_OCR_LOCK = threading.Lock()
_OCR_RUN_LOCK = threading.Lock()
_CACHE_LOCK = threading.Lock()

MAX_IMAGE_SIDE = 3200
MIN_CONFIDENCE = 0.35

OCR_CACHE_LIMIT = 100
_OCR_CACHE = OrderedDict()


def _get_ocr_engine():
    global _OCR_ENGINE

    if _OCR_ENGINE is None:
        with _OCR_LOCK:
            if _OCR_ENGINE is None:
                from rapidocr_onnxruntime import RapidOCR
                _OCR_ENGINE = RapidOCR()

    return _OCR_ENGINE


def _get_cached_text(key):
    with _CACHE_LOCK:
        if key not in _OCR_CACHE:
            return None

        _OCR_CACHE.move_to_end(key)
        return _OCR_CACHE[key]


def _store_cached_text(key, text):
    with _CACHE_LOCK:
        _OCR_CACHE[key] = text
        _OCR_CACHE.move_to_end(key)

        while len(_OCR_CACHE) > OCR_CACHE_LIMIT:
            _OCR_CACHE.popitem(last=False)


def _clean_book_lines(lines: list[str]) -> str:
    cleaned_lines = []

    for raw in lines:
        line = re.sub(
            r"\s+",
            " ",
            raw or ""
        ).strip()

        if not line:
            continue

        if re.fullmatch(
            r"[-–—\s]*(?:page\s*)?\d{1,4}[-–—\s]*",
            line,
            re.IGNORECASE,
        ):
            continue

        cleaned_lines.append(line)

    if not cleaned_lines:
        return ""

    merged = cleaned_lines[0]

    for nxt in cleaned_lines[1:]:
        if (
            merged.endswith("-")
            and nxt
            and nxt[0].islower()
        ):
            merged = merged[:-1] + nxt
        else:
            merged = f"{merged} {nxt}"

    merged = re.sub(
        r"\s+([.,!?;:])",
        r"\1",
        merged,
    )

    merged = re.sub(
        r"\s{2,}",
        " ",
        merged,
    ).strip()

    return merged


def _prepare_image(img):
    img = ImageOps.exif_transpose(img)
    img = img.convert("RGB")

    if max(img.size) > MAX_IMAGE_SIDE:
        img.thumbnail(
            (MAX_IMAGE_SIDE, MAX_IMAGE_SIDE),
            Image.Resampling.LANCZOS,
        )

    return img


def _enhance_image(img):
    gray = ImageOps.grayscale(img)

    gray = ImageOps.autocontrast(
        gray,
        cutoff=1,
    )

    gray = ImageEnhance.Contrast(
        gray
    ).enhance(1.35)

    gray = gray.filter(
        ImageFilter.UnsharpMask(
            radius=1.5,
            percent=140,
            threshold=3,
        )
    )

    return gray.convert("RGB")


def _run_ocr(img):
    import numpy as np

    engine = _get_ocr_engine()

    # Görseli yeniden PNG olarak kodlamak yerine
    # doğrudan BGR piksel dizisine dönüştür.
    pixels = np.ascontiguousarray(
        np.asarray(img.convert("RGB"))[:, :, ::-1]
    )

    with _OCR_RUN_LOCK:
        result, _ = engine(pixels)

    if not result:
        return []

    items = []

    for entry in result:
        if not entry or len(entry) < 2:
            continue

        box = entry[0]
        text = str(entry[1] or "").strip()

        try:
            score = (
                float(entry[2])
                if len(entry) > 2
                and entry[2] is not None
                else 1.0
            )
        except (TypeError, ValueError):
            score = 0.0

        if not text or score < MIN_CONFIDENCE:
            continue

        try:
            xs = [
                float(pt[0])
                for pt in box
            ]

            ys = [
                float(pt[1])
                for pt in box
            ]

            left = min(xs)
            right = max(xs)
            top = min(ys)
            bottom = max(ys)

        except Exception:
            continue

        items.append({
            "text": text,
            "score": score,
            "left": left,
            "right": right,
            "top": top,
            "bottom": bottom,
            "height": max(
                8.0,
                bottom - top,
            ),
        })

    return items


def _normalize_line(text):
    return re.sub(
        r"[^a-z0-9]+",
        "",
        (text or "").lower(),
    )


def _remove_duplicates(items):
    ordered = sorted(
        items,
        key=lambda item: item["score"],
        reverse=True,
    )

    unique = []

    for item in ordered:
        duplicate = False

        normalized = _normalize_line(
            item["text"]
        )

        for previous in unique:
            overlap_x = max(
                0.0,
                min(
                    item["right"],
                    previous["right"],
                )
                - max(
                    item["left"],
                    previous["left"],
                ),
            )

            overlap_y = max(
                0.0,
                min(
                    item["bottom"],
                    previous["bottom"],
                )
                - max(
                    item["top"],
                    previous["top"],
                ),
            )

            area = max(
                1.0,
                (
                    item["right"]
                    - item["left"]
                )
                * (
                    item["bottom"]
                    - item["top"]
                ),
            )

            previous_area = max(
                1.0,
                (
                    previous["right"]
                    - previous["left"]
                )
                * (
                    previous["bottom"]
                    - previous["top"]
                ),
            )

            overlap_ratio = (
                overlap_x * overlap_y
            ) / min(
                area,
                previous_area,
            )

            previous_text = _normalize_line(
                previous["text"]
            )

            if (
                overlap_ratio >= 0.65
                and (
                    normalized == previous_text
                    or normalized in previous_text
                    or previous_text in normalized
                )
            ):
                duplicate = True
                break

            if (
                normalized
                and normalized == previous_text
                and abs(
                    item["top"]
                    - previous["top"]
                ) < item["height"]
                and overlap_x > 0
            ):
                duplicate = True
                break

        if not duplicate:
            unique.append(item)

    return unique


def _ocr_in_sections(img):
    width, height = img.size

    section_height = max(
        300,
        int(height * 0.42),
    )

    overlap = max(
        40,
        int(section_height * 0.15),
    )

    step = section_height - overlap
    collected = []
    top = 0

    while top < height:
        bottom = min(
            height,
            top + section_height,
        )

        crop = img.crop(
            (0, top, width, bottom)
        )

        scale = 1.0

        if crop.width < 1500:
            scale = min(
                2.0,
                1500 / crop.width,
            )

            crop = crop.resize(
                (
                    round(crop.width * scale),
                    round(crop.height * scale),
                ),
                Image.Resampling.LANCZOS,
            )

        section_items = _run_ocr(crop)

        for item in section_items:
            item["top"] = (
                item["top"] / scale + top
            )

            item["bottom"] = (
                item["bottom"] / scale + top
            )

            item["left"] /= scale
            item["right"] /= scale
            item["height"] /= scale

            collected.append(item)

        if bottom >= height:
            break

        top += step

    return _remove_duplicates(
        collected
    )


def _order_lines(items):
    if not items:
        return []

    items = sorted(
        items,
        key=lambda item: (
            item["top"],
            item["left"],
        ),
    )

    rows = []
    current_row = [items[0]]

    for item in items[1:]:
        reference = current_row[0]

        tolerance = max(
            5.0,
            min(
                reference["height"],
                item["height"],
            ) * 0.45,
        )

        if abs(
            item["top"] - reference["top"]
        ) <= tolerance:
            current_row.append(item)

        else:
            current_row.sort(
                key=lambda value: value["left"]
            )

            rows.append(
                " ".join(
                    value["text"]
                    for value in current_row
                )
            )

            current_row = [item]

    current_row.sort(
        key=lambda value: value["left"]
    )

    rows.append(
        " ".join(
            value["text"]
            for value in current_row
        )
    )

    return rows


def _count_words(items):
    text = " ".join(
        item["text"]
        for item in items
    )

    return len(
        re.findall(
            r"[A-Za-z]+(?:['’-][A-Za-z]+)*",
            text,
        )
    )


def _average_confidence(items):
    if not items:
        return 0.0

    return sum(
        item["score"]
        for item in items
    ) / len(items)


def _candidate_quality(items):
    return (
        _count_words(items)
        * _average_confidence(items)
    )


def _vertical_coverage(items, image_height):
    if not items or image_height <= 0:
        return 0.0

    first_y = min(
        item["top"]
        for item in items
    )

    last_y = max(
        item["bottom"]
        for item in items
    )

    return max(
        0.0,
        min(
            1.0,
            (last_y - first_y) / image_height,
        ),
    )


def _has_large_vertical_gap(items):
    if len(items) < 3:
        return True

    ordered = sorted(
        items,
        key=lambda item: item["top"],
    )

    heights = sorted(
        item["height"]
        for item in ordered
    )

    typical_height = heights[
        len(heights) // 2
    ]

    previous_bottom = ordered[0]["bottom"]

    for item in ordered[1:]:
        gap = item["top"] - previous_bottom

        if gap > typical_height * 4.5:
            return True

        previous_bottom = max(
            previous_bottom,
            item["bottom"],
        )

    return False


def _is_good_book_scan(items, img):
    if not items:
        return False

    word_count = _count_words(items)

    confidence = _average_confidence(
        items
    )

    coverage = _vertical_coverage(
        items,
        img.height,
    )

    line_count = len(
        _order_lines(items)
    )

    # Bunlar kesin doğruluk ölçümü değil,
    # kitap sayfalarına yönelik erken çıkış kriterleridir.
    return (
        word_count >= 140
        and confidence >= 0.87
        and coverage >= 0.52
        and line_count >= 14
        and not _has_large_vertical_gap(items)
    )


def extract_text_from_image_bytes(
    image_bytes: bytes
) -> dict:

    started_at = time.perf_counter()

    if not image_bytes:
        return {
            "basarili": False,
            "hata": "Fotoğraf verisi boş.",
        }

    cache_key = hashlib.sha256(
        image_bytes
    ).hexdigest()

    cached_text = _get_cached_text(
        cache_key
    )

    if cached_text is not None:
        print(
            "[Lexify OCR] Önceki OCR sonucu "
            "bellekten getirildi."
        )

        return {
            "basarili": True,
            "metin": cached_text,
            "kaynak": "ocr_cache",
        }

    try:
        img = Image.open(
            io.BytesIO(image_bytes)
        )

        img = _prepare_image(img)

        print(
            f"[Lexify OCR] Görsel çözünürlüğü: "
            f"{img.width}x{img.height}"
        )

    except Exception as exc:
        return {
            "basarili": False,
            "hata": f"Fotoğraf okunamadı: {exc}",
        }

    try:
        # AŞAMA 1:
        # Orijinal görüntüyü yalnızca bir kez tara.

        original_items = _run_ocr(img)

        best_items = original_items

        scan_mode = "fast"

        print(
            f"[Lexify OCR] İlk tarama: "
            f"{_count_words(original_items)} kelime, "
            f"güven={_average_confidence(original_items):.2f}"
        )

        # İlk tarama başarılıysa diğer taramalar yapılmaz.

        if not _is_good_book_scan(
            original_items,
            img,
        ):
            # AŞAMA 2:
            # Sadece gerektiğinde kontrastı artır.

            scan_mode = "enhanced"

            enhanced = _enhance_image(
                img
            )

            enhanced_items = _run_ocr(
                enhanced
            )

            if (
                _candidate_quality(enhanced_items)
                > _candidate_quality(best_items)
            ):
                best_items = enhanced_items

            print(
                f"[Lexify OCR] İkinci tarama: "
                f"{_count_words(enhanced_items)} kelime"
            )

            # AŞAMA 3:
            # İlk iki tarama yetersizse
            # detaylı bölümlü taramayı çalıştır.

            if not _is_good_book_scan(
                best_items,
                img,
            ):
                scan_mode = "detailed"

                section_items = _ocr_in_sections(
                    enhanced
                )

                if (
                    _candidate_quality(section_items)
                    > _candidate_quality(best_items)
                ):
                    best_items = section_items

                print(
                    f"[Lexify OCR] Detaylı tarama: "
                    f"{_count_words(section_items)} kelime"
                )

        best_items = _remove_duplicates(
            best_items
        )

        ordered_lines = _order_lines(
            best_items
        )

        final_text = _clean_book_lines(
            ordered_lines
        )

    except ImportError:
        return {
            "basarili": False,
            "hata": (
                "OCR paketi kurulu değil. "
                "Terminalde pip install "
                "rapidocr-onnxruntime pillow "
                "komutunu çalıştırın."
            ),
        }

    except Exception as exc:
        print(
            f"[Lexify OCR] İşlem hatası: {exc}"
        )

        return {
            "basarili": False,
            "hata": f"Metin okuma hatası: {exc}",
        }

    if len(final_text) < 5:
        return {
            "basarili": False,
            "hata": (
                "Fotoğraftan yeterli metin çıkarılamadı. "
                "Sayfayı daha net ve yakından çek."
            ),
        }

    elapsed = (
        time.perf_counter()
        - started_at
    )

    _store_cached_text(
        cache_key,
        final_text,
    )

    print(
        f"[Lexify OCR] Tamamlandı | "
        f"Mod: {scan_mode} | "
        f"Kelime: {len(final_text.split())} | "
        f"Süre: {elapsed:.2f} saniye"
    )

    return {
        "basarili": True,
        "metin": final_text,
        "kaynak": scan_mode,
        "sure": round(elapsed, 2),
    }