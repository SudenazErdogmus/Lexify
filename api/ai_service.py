# api/ai_service.py
import re
import json
import requests

OLLAMA_URL = "http://localhost:11434/api/generate"
OLLAMA_MODEL = "qwen2.5:3b"

YEDEK_SOZLUK = {
    "fundamentally": ("temelden, esaslı bir şekilde", "in a central or primary respect"),
    "reshaped": ("yeniden şekillendirdi", "shaped or formed differently again"),
    "fosters": ("teşvik eder, besler", "encourages the development of something"),
    "undermine": ("zayıflatmak, baltalamak", "to make someone or something weaker or less effective"),
    "thrive": ("gelişmek, serpilmek", "to grow, develop, or be successful"),
    "cultivate": ("geliştirmek, yetiştirmek", "to try to acquire or develop a quality or skill"),
    "deliberate": ("kasıtlı, bilinçli", "done consciously and intentionally"),
    "prioritize": ("öncelik vermek", "to designate or treat something as more important"),
    "comprehension": ("kavrama, anlama", "the ability to understand something"),
    "superficial": ("yüzeysel", "existing or occurring at or on the surface; not deep"),
    "ubiquitous": ("her yerde bulunan", "present, appearing, or found everywhere"),
    "paradigm": ("paradigma, model", "a typical example or pattern of something"),
}


def _ollama_json_cagir(prompt: str, timeout: int = 45):
    payload = {
        "model": OLLAMA_MODEL,
        "prompt": prompt,
        "stream": False,
        "format": "json",
        "options": {
            "temperature": 0.3,
        },
    }
    res = requests.post(OLLAMA_URL, json=payload, timeout=timeout)
    res.raise_for_status()
    raw_text = res.json().get("response", "").strip()
    return json.loads(raw_text)


def _extract_examples_from_json(data) -> dict:
    """Ollama'nın döndürebileceği tüm olası JSON yapılarını (liste, iç içe dict, düz dict) eksiksiz okur."""
    extracted = {}

    if isinstance(data, list):
        for item in data:
            if isinstance(item, dict):
                w = str(item.get("word") or item.get("kelime") or "").lower().strip()
                s = str(item.get("sentence") or item.get("example") or item.get("ornek_cumle") or "").strip()
                if w and s:
                    extracted[w] = s
        return extracted

    if isinstance(data, dict):
        # 1) {"examples": [...]} veya {"words": [...]} gibi sarmalanmış listeler
        for wrapper_key in ("examples", "words", "results", "items", "data"):
            val = data.get(wrapper_key)
            if isinstance(val, (list, dict)):
                extracted.update(_extract_examples_from_json(val))

        # 2) Doğrudan {"spark": "sentence..."} veya {"spark": {"sentence": "..."}} yapısı
        for k, v in data.items():
            k_low = str(k).lower().strip()
            if k_low in ("examples", "words", "results", "items", "data"):
                continue
            if isinstance(v, str) and v.strip():
                extracted[k_low] = v.strip()
            elif isinstance(v, dict):
                s = str(v.get("sentence") or v.get("example") or v.get("ornek_cumle") or "").strip()
                if s:
                    extracted[k_low] = s

    return extracted


def ollama_toplu_baglam_ornek_uret(kelime_listesi: list[dict]) -> dict:
    """
    Kelimeleri 5'erli gruplar hâlinde Ollama'ya gönderir.
    Her kelime için bağlamdaki anlama uygun yepyeni bir İngilizce örnek cümle üretir.
    """
    if not kelime_listesi:
        return {}

    final_result = {}
    batch_size = 5

    for i in range(0, len(kelime_listesi), batch_size):
        batch = kelime_listesi[i:i + batch_size]
        lines = []
        for item in batch:
            w = item["kelime"]
            ctx = item.get("baglam", "").replace("\n", " ").strip()
            lines.append(f'- word: "{w}" | context: "{ctx}"')

        items_block = "\n".join(lines)
        prompt = f"""
You are an expert English teacher.
For EVERY word listed below, read its context sentence to understand its exact meaning, then write ONE brand-new, short, natural English example sentence using that word with the SAME meaning.
Do NOT copy the context sentence. Do NOT skip any word.

Return ONLY valid JSON in this exact format:
{{
  "examples": [
    {{"word": "example_word", "sentence": "Your brand-new English sentence here."}}
  ]
}}

Words to process ({len(batch)} words):
{items_block}
"""
        try:
            print(f"🤖 Ollama bağlamsal örnek üretiyor ({i + 1}-{i + len(batch)}/{len(kelime_listesi)})...")
            data = _ollama_json_cagir(prompt, timeout=60)
            parsed = _extract_examples_from_json(data)
            final_result.update(parsed)
        except Exception as e:
            print(f"⚠️ Ollama toplu bağlam örnek üretimi hatası (grup {i}): {e}")
            continue

    print(f"✅ Ollama toplam {len(final_result)}/{len(kelime_listesi)} kelime için bağlamsal örnek üretti.")
    return final_result


def ollama_kelime_analiz_et(kelime: str, baglam: str = "") -> dict | None:
    prompt = f"""
You are an expert English-Turkish dictionary assistant.
Analyze the English word "{kelime}" in the context of this sentence:
"{baglam}"

Return ONLY a valid JSON object with these exact keys:
- "turkce_ceviri": Short, natural Turkish translation matching the context (1-4 words).
- "ingilizce_tanim": Simple, clear English definition (1 short sentence).
- "ornek_cumle": One short, natural English example sentence using "{kelime}".
"""
    try:
        data = _ollama_json_cagir(prompt, timeout=45)
        if isinstance(data, dict) and data.get("turkce_ceviri"):
            return {
                "turkce_ceviri": str(data.get("turkce_ceviri", "")).strip(),
                "ingilizce_tanim": str(data.get("ingilizce_tanim", "")).strip(),
                "ornek_cumle": str(data.get("ornek_cumle", "")).strip(),
            }
    except Exception as e:
        print(f"⚠️ Ollama kelime analizi hatası ({kelime}): {e}")
    return None


def yedek_analiz_et(metin):
    cumleler = re.split(r'(?<=[.!?])\s+', metin.strip())
    bulunanlar = []
    eklenen_kelimeler = set()

    for cumle in cumleler:
        kelimeler = re.findall(r'\b[a-zA-Z]{6,}\b', cumle)
        for k in kelimeler:
            k_lower = k.lower()
            if k_lower in eklenen_kelimeler:
                continue
            if k_lower in YEDEK_SOZLUK:
                tr, en = YEDEK_SOZLUK[k_lower]
                bulunanlar.append({
                    "kelime": k_lower,
                    "baglam": cumle.strip(),
                    "ingilizce_tanim": en,
                    "turkce_ceviri": tr,
                })
                eklenen_kelimeler.add(k_lower)

    if not bulunanlar:
        for cumle in cumleler:
            kelimeler = re.findall(r'\b[a-zA-Z]{8,}\b', cumle)
            for k in kelimeler:
                k_lower = k.lower()
                if k_lower not in eklenen_kelimeler:
                    bulunanlar.append({
                        "kelime": k_lower,
                        "baglam": cumle.strip(),
                        "ingilizce_tanim": "Advanced vocabulary extracted from context.",
                        "turkce_ceviri": "Bağlamdan çıkarılan ileri seviye kelime",
                    })
                    eklenen_kelimeler.add(k_lower)
                if len(bulunanlar) >= 5:
                    break
            if len(bulunanlar) >= 5:
                break

    return bulunanlar[:6]


def metni_analiz_et(metin, kullanici_seviyesi="B1"):
    print(f"🚀 Ollama analiz başladı. Seviye: {kullanici_seviyesi}, Metin uzunluğu: {len(metin)}")

    prompt = f"""
You are an expert English teacher for Turkish students.
Analyze the text below for a student at CEFR level {kullanici_seviyesi}.
Find up to 6 difficult words ABOVE {kullanici_seviyesi} (e.g. B2, C1, C2).

Return ONLY a JSON object with a single key "words" containing a list of objects, each with:
- "kelime": the English word
- "baglam": the exact sentence from the text where it appears
- "ingilizce_tanim": simple English definition
- "turkce_ceviri": natural Turkish translation in that context

Text:
{metin[:2500]}
"""
    try:
        data = _ollama_json_cagir(prompt, timeout=25)
        kelimeler = data.get("words", []) if isinstance(data, dict) else data
        if isinstance(kelimeler, list) and kelimeler:
            print(f"✅ Ollama'dan {len(kelimeler)} kelime alındı!")
            return {"basarili": True, "veri": kelimeler}
    except Exception as e:
        print(f"⚠️ Ollama hatası ({e}), yerel yedek analiz devreye alındı.")

    return {"basarili": True, "veri": yedek_analiz_et(metin)}