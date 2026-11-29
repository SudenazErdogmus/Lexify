import os
import re
import time
import unicodedata
import requests
import nltk
from nltk.stem import WordNetLemmatizer
from nltk.wsd import lesk
from deep_translator import GoogleTranslator
from api.models import CEFRWord
from api.ai_service import (
    ollama_kelime_analiz_et,
    _ollama_json_cagir,
)

try:
    import eng_to_ipa as ipa
except Exception:
    ipa = None

try:
    from dotenv import load_dotenv
    load_dotenv()
except Exception:
    pass

for pkg in ("averaged_perceptron_tagger_eng", "averaged_perceptron_tagger"):
    try:
        nltk.data.find(f"taggers/{pkg}")
        break
    except LookupError:
        try:
            nltk.download(pkg, quiet=True)
        except Exception:
            pass

lemmatizer = WordNetLemmatizer()

LEVEL_ORDER = {
    "A1": 1,
    "A2": 2,
    "B1": 3,
    "B2": 4,
    "C1": 5,
    "C2": 6,
}

IGNORED_TOKENS = {
    "isn", "aren", "wasn", "weren", "don", "doesn", "didn",
    "haven", "hasn", "hadn", "won", "wouldn", "couldn", "shouldn",
    "mustn", "needn", "shan", "mightn", "ain", "ll", "ve", "re",
}

_CIRCUIT_OPEN_UNTIL = {}
CIRCUIT_COOLDOWN_SECONDS = 300


def _get_ipa(word: str) -> str:
    if not ipa:
        return ""
    try:
        phonetic = ipa.convert(word.lower())
        if phonetic and "*" not in phonetic:
            return f"/{phonetic}/"
    except Exception:
        pass
    return ""


def _normalize_text(text: str) -> str:
    text = text.replace("’", "'").replace("‘", "'")
    normalized = unicodedata.normalize("NFKD", text)
    return normalized.encode("ascii", "ignore").decode("ascii")


def _extract_clean_tokens(sentence: str) -> list[str]:
    raw_tokens = re.findall(r"[A-Za-z]+(?:'[A-Za-z]+)*", sentence)
    cleaned = []
    for tok in raw_tokens:
        if "'" in tok:
            if tok.lower().endswith("'s") and len(tok) > 4:
                cleaned.append(tok[:-2])
            continue
        cleaned.append(tok)
    return cleaned


def _is_circuit_open(provider: str) -> bool:
    return time.time() < _CIRCUIT_OPEN_UNTIL.get(provider, 0)


def _trip_circuit(provider: str, reason: str):
    _CIRCUIT_OPEN_UNTIL[provider] = time.time() + CIRCUIT_COOLDOWN_SECONDS
    print(f"⚡ Circuit Breaker [{provider}] açıldı ({CIRCUIT_COOLDOWN_SECONDS}s): {reason}")


def _map_pos_to_turkish(tag: str) -> str:
    if tag.startswith("VB"):
        return "Fiil"
    if tag.startswith("NN"):
        return "İsim"
    if tag.startswith("JJ"):
        return "Sıfat"
    if tag.startswith("RB"):
        return "Zarf"
    if tag == "CC":
        return "Bağlaç"
    if tag == "IN":
        return "Edat / Bağlaç"
    if tag.startswith("PR") or tag.startswith("WP"):
        return "Zamir"
    if tag == "UH":
        return "Ünlem"
    return "Kelime"


def _map_pos_to_wordnet(tag: str) -> str:
    if tag.startswith("VB"):
        return "v"
    if tag.startswith("JJ"):
        return "a"
    if tag.startswith("RB"):
        return "r"
    return "n"


def _translate_batch_azure(words: list[str]) -> dict[str, str]:
    key = os.getenv("AZURE_TRANSLATOR_KEY", "").strip()
    region = os.getenv("AZURE_TRANSLATOR_REGION", "westeurope").strip()
    if not key or _is_circuit_open("azure"):
        return {}

    try:
        url = "https://api.cognitive.microsofttranslator.com/translate"
        params = {"api-version": "3.0", "from": "en", "to": "tr"}
        headers = {
            "Ocp-Apim-Subscription-Key": key,
            "Ocp-Apim-Subscription-Region": region,
            "Content-Type": "application/json",
        }
        body = [{"text": w} for w in words]
        resp = requests.post(url, params=params, headers=headers, json=body, timeout=10)
        if resp.status_code == 200:
            data = resp.json()
            result = {}
            for w, item in zip(words, data):
                translations = item.get("translations", [])
                if translations and translations[0].get("text"):
                    result[w.lower()] = translations[0]["text"].strip()
            return result
        _trip_circuit("azure", f"HTTP {resp.status_code}")
    except Exception as e:
        _trip_circuit("azure", str(e))
    return {}


def _translate_batch_deepl(words: list[str]) -> dict[str, str]:
    key = os.getenv("DEEPL_API_KEY", "").strip()
    if not key or _is_circuit_open("deepl"):
        return {}

    try:
        base_url = (
            "https://api-free.deepl.com/v2/translate"
            if key.endswith(":fx")
            else "https://api.deepl.com/v2/translate"
        )
        headers = {
            "Authorization": f"DeepL-Auth-Key {key}",
            "Content-Type": "application/json",
        }
        body = {
            "text": words,
            "source_lang": "EN",
            "target_lang": "TR",
        }
        resp = requests.post(base_url, headers=headers, json=body, timeout=10)
        if resp.status_code == 200:
            translations = resp.json().get("translations", [])
            result = {}
            for w, item in zip(words, translations):
                tr = item.get("text", "").strip()
                if tr:
                    result[w.lower()] = tr
            return result
        _trip_circuit("deepl", f"HTTP {resp.status_code}: {resp.text[:120]}")
    except Exception as e:
        _trip_circuit("deepl", str(e))
    return {}


def _translate_batch_mymemory(words: list[str]) -> dict[str, str]:
    if _is_circuit_open("mymemory"):
        return {}

    result = {}
    for w in words:
        try:
            resp = requests.get(
                "https://api.mymemory.translated.net/get",
                params={"q": w, "langpair": "en|tr"},
                timeout=5,
            )
            if resp.status_code == 200:
                tr = resp.json().get("responseData", {}).get("translatedText", "").strip()
                if tr and tr.lower() != w.lower():
                    result[w.lower()] = tr
            elif resp.status_code == 429:
                _trip_circuit("mymemory", "HTTP 429 rate limit")
                break
        except Exception as e:
            _trip_circuit("mymemory", str(e))
            break
    return result


def _translate_batch_ollama(words: list[str]) -> dict[str, str]:
    if _is_circuit_open("ollama"):
        return {}

    prompt = (
        "Translate these English words into short, natural Turkish meanings (1-3 words each). "
        "Return ONLY a JSON object where each key is the exact English word and the value is its Turkish translation.\n"
        f"Words: {words}"
    )
    try:
        tr_map = _ollama_json_cagir(prompt, timeout=20)
        if isinstance(tr_map, dict):
            return {str(k).lower(): str(v).strip() for k, v in tr_map.items() if str(v).strip()}
    except Exception as e:
        _trip_circuit("ollama", str(e))
    return {}


def translate_words_with_fallback(words: list[str]) -> dict[str, str]:
    translated: dict[str, str] = {}
    remaining = list(dict.fromkeys(words))

    providers = [
        ("azure", _translate_batch_azure),
        ("deepl", _translate_batch_deepl),
        ("mymemory", _translate_batch_mymemory),
        ("ollama", _translate_batch_ollama),
    ]

    for name, fn in providers:
        if not remaining:
            break
        res = fn(remaining)
        if res:
            translated.update(res)
            remaining = [w for w in remaining if w.lower() not in translated]

    return translated


def get_lemma_candidates(word: str, pos_tag: str = "NN") -> list[str]:
    w = word.lower()
    primary_pos = _map_pos_to_wordnet(pos_tag)
    primary_lemma = lemmatizer.lemmatize(w, pos=primary_pos)
    candidates = [
        primary_lemma,
        lemmatizer.lemmatize(w, pos="v"),
        lemmatizer.lemmatize(w, pos="n"),
        lemmatizer.lemmatize(w, pos="a"),
        w,
    ]
    return list(dict.fromkeys(candidates))


def fetch_contextual_details(lemma: str, context_sentence: str, use_ollama: bool = True) -> tuple[str, str, str]:
    tr_trans = ""
    en_def = ""
    example = ""

    if use_ollama and not _is_circuit_open("ollama"):
        try:
            ollama_res = ollama_kelime_analiz_et(lemma, context_sentence)
            if ollama_res:
                tr_trans = ollama_res.get("turkce_ceviri", "")
                en_def = ollama_res.get("ingilizce_tanim", "")
                example = ollama_res.get("ornek_cumle", "")
                if tr_trans and en_def and example:
                    return tr_trans, en_def, example
        except Exception as e:
            _trip_circuit("ollama", str(e))

    if not en_def or not example:
        try:
            tokens = re.findall(r"[A-Za-z]+", context_sentence.lower())
            synset = lesk(tokens, lemma)
            if synset:
                if not en_def:
                    en_def = synset.definition()
                if not example and synset.examples():
                    example = synset.examples()[0]
        except Exception:
            pass

    if not en_def or not example:
        try:
            resp = requests.get(
                f"https://api.dictionaryapi.dev/api/v2/entries/en/{lemma}",
                timeout=3,
            )
            if resp.status_code == 200:
                data = resp.json()
                for meaning in data[0].get("meanings", []):
                    for d in meaning.get("definitions", []):
                        if not en_def and d.get("definition"):
                            en_def = d["definition"]
                        if not example and d.get("example"):
                            example = d["example"]
                        if en_def and example:
                            break
                    if en_def and example:
                        break
        except Exception:
            pass

    if not tr_trans:
        res = translate_words_with_fallback([lemma])
        tr_trans = res.get(lemma.lower(), "")

    if not tr_trans:
        try:
            tr_trans = GoogleTranslator(source="en", target="tr").translate(lemma) or ""
        except Exception:
            tr_trans = ""

    return tr_trans, en_def, example


def analyze_text_hybrid(text: str, user_level: str = "B1", ai_fallback_fn=None) -> list[dict]:
    user_rank = LEVEL_ORDER.get(user_level.upper(), 3)
    sentences = re.split(r"(?<=[.!?])\s+", text.strip())

    tagged_sentences = []
    all_candidates = set()

    for sentence in sentences:
        normalized_sentence = _normalize_text(sentence)
        tokens = _extract_clean_tokens(normalized_sentence)
        if not tokens:
            continue
        try:
            tagged = nltk.pos_tag(tokens)
        except Exception:
            tagged = [(t, "NN") for t in tokens]

        tagged_sentences.append((sentence.strip(), tagged))
        for idx, (token, tag) in enumerate(tagged):
            if (
                len(token) < 3
                or token.isupper()
                or token.lower() in IGNORED_TOKENS
                or tag in ("NNP", "NNPS")
            ):
                continue
            if idx > 0 and token[0].isupper():
                continue
            all_candidates.update(get_lemma_candidates(token, tag))

    cefr_map = {
        item.word.lower(): item
        for item in CEFRWord.objects.filter(word__in=all_candidates)
    }

    matched_items = []
    seen_lemmas = set()
    missing_tr_entries = []

    for sentence_text, tagged in tagged_sentences:
        for idx, (token, tag) in enumerate(tagged):
            if (
                len(token) < 3
                or token.isupper()
                or token.lower() in IGNORED_TOKENS
                or tag in ("NNP", "NNPS")
            ):
                continue
            if idx > 0 and token[0].isupper():
                continue

            matched_entry = None
            for candidate in get_lemma_candidates(token, tag):
                if candidate in cefr_map:
                    matched_entry = cefr_map[candidate]
                    break

            if not matched_entry:
                continue

            lemma = matched_entry.word.lower()
            if lemma in seen_lemmas:
                continue

            word_rank = LEVEL_ORDER.get(matched_entry.cefr_level.upper(), 4)
            if word_rank > user_rank:
                seen_lemmas.add(lemma)
                pos_tr = _map_pos_to_turkish(tag)
                matched_items.append((lemma, matched_entry, sentence_text, pos_tr))
                if not matched_entry.turkish_translation:
                    missing_tr_entries.append(matched_entry)

    # Eksik Türkçe kelime çevirilerini DeepL / Fallback ile hızlıca doldur
    if missing_tr_entries:
        for i in range(0, len(missing_tr_entries), 30):
            batch = missing_tr_entries[i:i + 30]
            words_list = [entry.word for entry in batch]
            tr_map = translate_words_with_fallback(words_list)
            for entry in batch:
                tr = tr_map.get(entry.word.lower(), "")
                if tr:
                    entry.turkish_translation = tr
                    entry.save(update_fields=["turkish_translation"])

    found_words = []
    for lemma, entry, ctx, pos_tr in matched_items:
        found_words.append(
            {
                "kelime": lemma,
                "kok": entry.word.lower(),
                "seviye": entry.cefr_level,
                "tur": pos_tr,
                "fonetik": _get_ipa(lemma),
                "turkce_ceviri": entry.turkish_translation or "",
                "ingilizce_tanim": entry.english_definition or "",
                "ornek_cumle": "",
                "ornek_ceviri": "",
                "baglam": ctx,
            }
        )

    return found_words