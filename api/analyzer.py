import os
import re
import time
import unicodedata
from collections import defaultdict
from functools import lru_cache
from urllib.parse import quote

import requests
import nltk

from nltk.stem import WordNetLemmatizer
from nltk.corpus import wordnet as wn
from nltk.wsd import lesk
from deep_translator import GoogleTranslator

from api.models import CEFRWord, PhraseEntry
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


for pkg in (
    "averaged_perceptron_tagger_eng",
    "averaged_perceptron_tagger",
):
    try:
        nltk.data.find(f"taggers/{pkg}")
        break
    except LookupError:
        try:
            if nltk.download(pkg, quiet=True):
                break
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
    "isn", "aren", "wasn", "weren", "don", "doesn",
    "didn", "haven", "hasn", "hadn", "won", "wouldn",
    "couldn", "shouldn", "mustn", "needn", "shan",
    "mightn", "ain", "ll", "ve", "re",
}

SEPARABLE_PRONOUNS = {
    "it", "them", "him", "her", "me", "us", "you",
    "this", "that", "these", "those", "myself",
    "yourself", "himself", "herself", "itself",
    "ourselves", "yourselves", "themselves",
    "someone", "somebody", "something",
}

POSSESSIVE_PRONOUNS = {
    "my", "your", "his", "her", "its",
    "our", "their", "one's",
}

REFLEXIVE_PRONOUNS = {
    "myself", "yourself", "himself", "herself",
    "itself", "ourselves", "yourselves", "themselves",
    "oneself",
}

PERSON_PRONOUNS = {
    "me", "you", "him", "her", "us", "them",
    "someone", "somebody",
}

SEPARABLE_PARTICLES = {
    "about", "along", "apart", "around", "aside",
    "away", "back", "down", "forth", "forward",
    "in", "off", "on", "out", "over", "round",
    "through", "together", "up",
}

PHRASE_TOKEN_PATTERN = re.compile(
    r"[a-z]+(?:'[a-z]+)*"
)

SENTENCE_SPLIT_PATTERN = re.compile(
    r"""(?<=[.!?])\s+|(?<=[.!?]["”’')\]])\s+"""
)

HARD_BOUNDARY_PATTERN = re.compile(
    r"[.!?;:\n\r]"
)

PHRASAL_BOUNDARY_PATTERN = re.compile(
    r"""[.!?;:,\n\r]"""
)

_CIRCUIT_OPEN_UNTIL = {}
CIRCUIT_COOLDOWN_SECONDS = 300

DB_BATCH_SIZE = 400
TRANSLATION_BATCH_SIZE = 30


def _chunks(values, size=DB_BATCH_SIZE):
    values = list(values)

    for start in range(0, len(values), size):
        yield values[start:start + size]


@lru_cache(maxsize=20000)
def _get_ipa(word: str) -> str:
    if not ipa or not word:
        return ""

    try:
        phonetic = ipa.convert(word.lower())

        if phonetic and "*" not in phonetic:
            phonetic = phonetic.strip("/ ")

            if phonetic:
                return f"/{phonetic}/"[:255]

    except Exception:
        pass

    return ""


def _normalize_text(text: str) -> str:
    text = (text or "").replace("’", "'").replace("‘", "'")

    normalized = unicodedata.normalize(
        "NFKD",
        text
    )

    return normalized.encode(
        "ascii",
        "ignore"
    ).decode("ascii")


def _normalize_phrase_text(text: str) -> str:
    return " ".join(
        PHRASE_TOKEN_PATTERN.findall(
            _normalize_text(text).lower()
        )
    )


def _extract_clean_tokens(sentence: str) -> list[str]:
    raw_tokens = re.findall(
        r"[A-Za-z]+(?:'[A-Za-z]+)*",
        sentence
    )

    cleaned = []

    for token in raw_tokens:
        if "'" in token:
            if (
                token.lower().endswith("'s")
                and len(token) > 4
            ):
                cleaned.append(token[:-2])

            continue

        cleaned.append(token)

    return cleaned


@lru_cache(maxsize=50000)
def _safe_lemma(word: str, pos: str = "n") -> str:
    try:
        return lemmatizer.lemmatize(
            word.lower(),
            pos=pos
        )
    except LookupError:
        return word.lower()


@lru_cache(maxsize=40000)
def _verb_forms(word: str) -> tuple[str, ...]:
    word = word.lower()

    forms = [
        word,
        _safe_lemma(word, "v"),
    ]

    try:
        morphy = wn.morphy(
            word,
            wn.VERB
        )

        if morphy:
            forms.append(morphy)

    except LookupError:
        pass

    # WordNet'in eksik olduğu durumlarda da en sık
    # karşılaşılan bazı düzensiz çekimler korunur.
    irregular_forms = {
        "gave": "give",
        "given": "give",
        "got": "get",
        "gotten": "get",
        "went": "go",
        "gone": "go",
        "took": "take",
        "taken": "take",
        "made": "make",
        "came": "come",
        "ran": "run",
        "broke": "break",
        "broken": "break",
        "brought": "bring",
        "caught": "catch",
        "found": "find",
        "held": "hold",
        "kept": "keep",
        "left": "leave",
        "lost": "lose",
        "paid": "pay",
        "stood": "stand",
        "thought": "think",
        "threw": "throw",
        "thrown": "throw",
        "wore": "wear",
        "worn": "wear",
        "woke": "wake",
        "woken": "wake",
        "wrote": "write",
        "written": "write",
        "said": "say",
        "did": "do",
        "done": "do",
        "was": "be",
        "were": "be",
        "been": "be",
        "shutting": "shut",
        "lining": "line",
    }

    if word in irregular_forms:
        forms.append(irregular_forms[word])

    return tuple(dict.fromkeys(forms))


def _make_phrase_tokens(sentence):
    normalized = (
        _normalize_text(sentence)
        .lower()
    )

    matches = list(
        PHRASE_TOKEN_PATTERN.finditer(normalized)
    )

    tokens = [
        match.group(0)
        for match in matches
    ]

    return normalized, matches, tokens


def _fetch_phrase_index(sentences):
    """
    Metindeki kelimelerin olası başlangıç köklerini toplar.
    İndeksli first_word alanından toplu SQL sorguları yapar.
    Bütün ifade tablosu her cümle için tekrar taranmaz.
    """
    possible_heads = set()

    for sentence in sentences:
        _, _, tokens = _make_phrase_tokens(sentence)

        for token in tokens:
            possible_heads.update(
                _verb_forms(token)
            )

    phrase_index = defaultdict(list)

    if not possible_heads:
        return phrase_index

    for batch in _chunks(sorted(possible_heads)):
        queryset = (
            PhraseEntry.objects
            .filter(first_word__in=batch)
            .order_by()
        )

        for entry in queryset.iterator(
            chunk_size=1000
        ):
            parts = tuple(entry.phrase.split())

            if len(parts) < 2:
                continue

            phrase_index[entry.first_word].append(
                (parts, entry)
            )

    for entries in phrase_index.values():
        entries.sort(
            key=lambda item: (
                -len(item[0]),
                item[1].source == "wordnet",
                item[1].phrase,
            )
        )

    return phrase_index


def _tail_token_matches(expected, actual, category):
    if expected == actual:
        return True

    if category != "idiom":
        return False

    # keep your cool -> kept his cool
    if expected in {"your", "one's"}:
        return actual in POSSESSIVE_PRONOUNS

    # pull yourself together -> pulled herself together
    if expected in {"yourself", "oneself"}:
        return actual in REFLEXIVE_PRONOUNS

    # give someone the benefit of the doubt
    if expected in {"someone", "somebody"}:
        return actual in PERSON_PRONOUNS

    if expected in {"someone's", "somebody's"}:
        return (
            actual in POSSESSIVE_PRONOUNS
            or actual.endswith("'s")
        )

    if expected == "something":
        return actual in {
            "something",
            "it",
            "this",
            "that",
        }

    return False


def _has_crossed_boundary(
    normalized,
    matches,
    start,
    end,
    category,
):
    """
    end exclusive.

    Nokta veya cümle sınırı üzerinden
    yanlış ifade eşleşmesini engeller.
    """
    pattern = (
        PHRASAL_BOUNDARY_PATTERN
        if category == "phrasal_verb"
        else HARD_BOUNDARY_PATTERN
    )

    for idx in range(start, end - 1):
        gap = normalized[
            matches[idx].end():
            matches[idx + 1].start()
        ]

        if pattern.search(gap):
            return True

    return False


def _can_separate(entry, parts):
    if entry.category != "phrasal_verb":
        return False

    if entry.separability == "yes":
        return True

    if entry.separability == "no":
        return False

    # WordNet kayıtlarında ayrılabilirlik kesin değilse,
    # yalnızca olası iki kelimeli particle yapısını dene.
    return (
        len(parts) == 2
        and parts[1] in SEPARABLE_PARTICLES
    )


def _match_entry_at(
    tokens,
    normalized,
    matches,
    start,
    parts,
    entry,
):
    raw_head = tokens[start]

    if entry.is_verb_led:
        if parts[0] not in _verb_forms(raw_head):
            return None
    elif parts[0] != raw_head:
        return None

    total = len(tokens)
    length = len(parts)

    # 1. Bitişik ifade eşleşmesi.
    # lining up -> line up
    # shutting down -> shut down
    # gave up -> give up
    direct_end = start + length

    if direct_end <= total:
        direct_match = all(
            _tail_token_matches(
                expected=parts[offset],
                actual=tokens[start + offset],
                category=entry.category,
            )
            for offset in range(1, length)
        )

        if direct_match and not _has_crossed_boundary(
            normalized,
            matches,
            start,
            direct_end,
            entry.category,
        ):
            return direct_end

    # 2. Zamirle ayrılmış phrasal verb.
    # shut it down
    # figure them out
    # lined us up
    # gave it up
    separated_end = start + length + 1

    if (
        separated_end <= total
        and _can_separate(entry, parts)
        and tokens[start + 1] in SEPARABLE_PRONOUNS
    ):
        separated_match = all(
            _tail_token_matches(
                expected=parts[offset],
                actual=tokens[start + offset + 1],
                category=entry.category,
            )
            for offset in range(1, length)
        )

        if separated_match and not _has_crossed_boundary(
            normalized,
            matches,
            start,
            separated_end,
            entry.category,
        ):
            return separated_end

    return None


def _match_phrases_in_sentence(
    sentence,
    phrase_index,
    user_rank=3,
):
    normalized, matches, tokens = (
        _make_phrase_tokens(sentence)
    )

    if len(tokens) < 2:
        return []

    detected = []
    index = 0

    while index < len(tokens) - 1:
        possible_heads = _verb_forms(tokens[index])

        matches_at_position = []
        processed_ids = set()

        for head in possible_heads:
            for parts, entry in phrase_index.get(head, ()):
                if entry.pk in processed_ids:
                    continue

                processed_ids.add(entry.pk)

                end = _match_entry_at(
                    tokens=tokens,
                    normalized=normalized,
                    matches=matches,
                    start=index,
                    parts=parts,
                    entry=entry,
                )

                if end is None:
                    continue

                matches_at_position.append(
                    (
                        len(parts),
                        entry.source != "wordnet",
                        end,
                        entry,
                    )
                )

        if not matches_at_position:
            index += 1
            continue

        # En uzun gerçek ifade öncelikli.
        # Aynı konumdaki kısa alt ifadeleri tekrar döndürme.
        best = max(
            matches_at_position,
            key=lambda item: (
                item[0],
                item[1],
                item[2],
            )
        )

        end = best[2]
        entry = best[3]

        rank = LEVEL_ORDER.get(
            entry.cefr_level.upper(),
            4
        )

        if rank >= user_rank:
            detected.append(
                (entry, sentence.strip())
            )

        index = end

    return detected


def _clean_phrase_translation(value, phrase=""):
    if not isinstance(value, str):
        return ""

    translation = " ".join(
        value.strip().split()
    )

    if not translation:
        return ""

    if translation.casefold() == phrase.casefold():
        return ""

    rejected_fragments = (
        "mymemory warning",
        "query length limit",
        "too many requests",
        "translation unavailable",
        "quota exceeded",
    )

    lowered = translation.lower()

    if any(
        fragment in lowered
        for fragment in rejected_fragments
    ):
        return ""

    return translation[:255]


def hydrate_phrase_entries(entries):
    """
    Yalnızca eksik çeviriler için dış sağlayıcıya gider.
    Başarılı sonuçları kalıcı olarak veritabanına yazar.

    Daha sonraki analizlerde çeviri hazırsa
    yeni bir çeviri API isteği oluşturulmaz.
    """
    unique_entries = {
        entry.pk: entry
        for entry in entries
        if entry.pk is not None
    }

    missing_translations = [
        entry
        for entry in unique_entries.values()
        if not (entry.turkish_translation or "").strip()
    ]

    for batch in _chunks(
        missing_translations,
        TRANSLATION_BATCH_SIZE
    ):
        phrases = [
            entry.phrase
            for entry in batch
        ]

        try:
            translated = translate_words_with_fallback(
                phrases
            )
        except Exception:
            translated = {}

        updated_entries = []

        for entry in batch:
            translation = _clean_phrase_translation(
                translated.get(
                    entry.phrase.lower(),
                    ""
                ),
                entry.phrase,
            )

            if not translation:
                continue

            entry.turkish_translation = translation
            updated_entries.append(entry)

        if updated_entries:
            PhraseEntry.objects.bulk_update(
                updated_entries,
                ["turkish_translation"],
                batch_size=100,
            )

    missing_phonetics = [
        entry
        for entry in unique_entries.values()
        if not entry.phonetic
    ]

    phonetic_updates = []

    for entry in missing_phonetics:
        phonetic = _get_ipa(entry.phrase)

        if phonetic:
            entry.phonetic = phonetic
            phonetic_updates.append(entry)

    if phonetic_updates:
        PhraseEntry.objects.bulk_update(
            phonetic_updates,
            ["phonetic"],
            batch_size=100,
        )


def _format_phrase_entry(entry, sentence):
    return {
        "kelime": entry.phrase,
        "kok": entry.phrase,
        "kategori": entry.category,
        "seviye": entry.cefr_level,
        "tur": (
            "Phrasal Verb"
            if entry.category == "phrasal_verb"
            else "Deyim"
        ),
        "fonetik": entry.phonetic or "",
        "turkce_ceviri": entry.turkish_translation or "",
        "ingilizce_tanim": entry.english_definition or "",
        "ornek_cumle": "",
        "ornek_ceviri": "",
        "baglam": sentence.strip(),
        "seviye_tahmini": entry.level_is_estimated,
        "veri_kaynagi": entry.source,
    }


def _detect_phrases_in_sentence(
    sentence: str,
    user_rank: int = 3,
) -> list[dict]:
    """
    Eski yardımcı fonksiyonun arayüzünü korur.
    Veriler artık PhraseEntry tablosundan alınır.
    """
    phrase_index = _fetch_phrase_index(
        [sentence]
    )

    matched = _match_phrases_in_sentence(
        sentence,
        phrase_index,
        user_rank,
    )

    hydrate_phrase_entries(
        [entry for entry, _ in matched]
    )

    return [
        _format_phrase_entry(entry, context)
        for entry, context in matched
    ]


def lookup_phrase_entry(value):
    """
    WordLookupModal gibi tek ifade sorgularında
    canonical PhraseEntry kaydını bulur.

    Örneğin:
        gave up -> give up
        shut it down -> shut down
        fight-or-flight -> fight or flight
    """
    normalized = _normalize_phrase_text(value)

    if len(normalized.split()) < 2:
        return None

    direct = PhraseEntry.objects.filter(
        phrase=normalized
    ).first()

    if direct:
        hydrate_phrase_entries([direct])
        return direct

    phrase_index = _fetch_phrase_index(
        [value]
    )

    matched = _match_phrases_in_sentence(
        value,
        phrase_index,
        user_rank=1,
    )

    if not matched:
        return None

    entry = max(
        (item[0] for item in matched),
        key=lambda item: item.word_count
    )

    hydrate_phrase_entries([entry])

    return entry


def _is_circuit_open(provider: str) -> bool:
    return time.time() < _CIRCUIT_OPEN_UNTIL.get(
        provider,
        0
    )


def _trip_circuit(provider: str, reason: str):
    _CIRCUIT_OPEN_UNTIL[provider] = (
        time.time() + CIRCUIT_COOLDOWN_SECONDS
    )

    print(
        f"⚡ Circuit Breaker [{provider}] "
        f"açıldı ({CIRCUIT_COOLDOWN_SECONDS}s): "
        f"{reason}"
    )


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


def _translate_batch_azure(
    words: list[str]
) -> dict[str, str]:
    key = os.getenv(
        "AZURE_TRANSLATOR_KEY",
        ""
    ).strip()

    region = os.getenv(
        "AZURE_TRANSLATOR_REGION",
        "westeurope"
    ).strip()

    if not key or _is_circuit_open("azure"):
        return {}

    try:
        url = (
            "https://api.cognitive.microsofttranslator.com"
            "/translate"
        )

        params = {
            "api-version": "3.0",
            "from": "en",
            "to": "tr",
        }

        headers = {
            "Ocp-Apim-Subscription-Key": key,
            "Ocp-Apim-Subscription-Region": region,
            "Content-Type": "application/json",
        }

        body = [
            {"text": word}
            for word in words
        ]

        response = requests.post(
            url,
            params=params,
            headers=headers,
            json=body,
            timeout=10,
        )

        if response.status_code == 200:
            data = response.json()
            result = {}

            for word, item in zip(words, data):
                translations = item.get(
                    "translations",
                    []
                )

                if (
                    translations
                    and translations[0].get("text")
                ):
                    result[word.lower()] = (
                        translations[0]["text"].strip()
                    )

            return result

        _trip_circuit(
            "azure",
            f"HTTP {response.status_code}"
        )

    except Exception as exc:
        _trip_circuit("azure", str(exc))

    return {}


def _translate_batch_deepl(
    words: list[str]
) -> dict[str, str]:
    key = os.getenv(
        "DEEPL_API_KEY",
        ""
    ).strip()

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

        response = requests.post(
            base_url,
            headers=headers,
            json=body,
            timeout=10,
        )

        if response.status_code == 200:
            translations = response.json().get(
                "translations",
                []
            )

            result = {}

            for word, item in zip(
                words,
                translations
            ):
                translation = item.get(
                    "text",
                    ""
                ).strip()

                if translation:
                    result[word.lower()] = translation

            return result

        _trip_circuit(
            "deepl",
            f"HTTP {response.status_code}: "
            f"{response.text[:120]}"
        )

    except Exception as exc:
        _trip_circuit("deepl", str(exc))

    return {}


def _translate_batch_mymemory(
    words: list[str]
) -> dict[str, str]:
    if _is_circuit_open("mymemory"):
        return {}

    result = {}

    for word in words:
        try:
            response = requests.get(
                "https://api.mymemory.translated.net/get",
                params={
                    "q": word,
                    "langpair": "en|tr",
                },
                timeout=5,
            )

            if response.status_code == 200:
                translation = (
                    response.json()
                    .get("responseData", {})
                    .get("translatedText", "")
                    .strip()
                )

                if (
                    translation
                    and translation.lower() != word.lower()
                ):
                    result[word.lower()] = translation

            elif response.status_code == 429:
                _trip_circuit(
                    "mymemory",
                    "HTTP 429 rate limit"
                )
                break

        except Exception as exc:
            _trip_circuit("mymemory", str(exc))
            break

    return result


def _translate_batch_ollama(
    words: list[str]
) -> dict[str, str]:
    if _is_circuit_open("ollama"):
        return {}

    prompt = (
        "Translate these English words, phrasal verbs, "
        "idioms and sentences into natural Turkish. "
        "For individual words and phrases, give concise "
        "dictionary meanings. Translate complete sentences "
        "as complete sentences. Do not translate idioms "
        "word by word. Return ONLY a JSON object where "
        "each key is the exact English input and its "
        "value is the Turkish translation.\n"
        f"Words: {words}"
    )

    try:
        translation_map = _ollama_json_cagir(
            prompt,
            timeout=20
        )

        if isinstance(translation_map, dict):
            return {
                str(key).lower(): value.strip()
                for key, value in translation_map.items()
                if isinstance(value, str) and value.strip()
            }

    except Exception as exc:
        _trip_circuit("ollama", str(exc))

    return {}


def translate_words_with_fallback(
    words: list[str]
) -> dict[str, str]:
    translated = {}

    remaining = list(
        dict.fromkeys(
            word.strip()
            for word in words
            if isinstance(word, str)
            and word.strip()
        )
    )

    providers = [
        ("azure", _translate_batch_azure),
        ("deepl", _translate_batch_deepl),
        ("mymemory", _translate_batch_mymemory),
        ("ollama", _translate_batch_ollama),
    ]

    for name, provider in providers:
        if not remaining:
            break

        try:
            response = provider(remaining)
        except Exception as exc:
            _trip_circuit(name, str(exc))
            continue

        if not response:
            continue

        accepted = {}

        for word in remaining:
            value = response.get(
                word.lower(),
                ""
            )

            if (
                isinstance(value, str)
                and value.strip()
            ):
                accepted[word.lower()] = value.strip()

        translated.update(accepted)

        remaining = [
            word
            for word in remaining
            if word.lower() not in translated
        ]

    return translated


def get_lemma_candidates(
    word: str,
    pos_tag: str = "NN",
) -> list[str]:
    word = word.lower()

    primary_pos = _map_pos_to_wordnet(
        pos_tag
    )

    primary_lemma = _safe_lemma(
        word,
        primary_pos
    )

    candidates = [
        primary_lemma,
        _safe_lemma(word, "v"),
        _safe_lemma(word, "n"),
        _safe_lemma(word, "a"),
        word,
    ]

    return list(
        dict.fromkeys(candidates)
    )


def fetch_contextual_details(
    lemma: str,
    context_sentence: str,
    use_ollama: bool = True,
) -> tuple[str, str, str]:
    tr_trans = ""
    en_def = ""
    example = ""

    if " " in lemma or "-" in lemma:
        phrase_entry = lookup_phrase_entry(lemma)

        if phrase_entry:
            tr_trans = (
                phrase_entry.turkish_translation or ""
            )
            en_def = (
                phrase_entry.english_definition or ""
            )
            example = (
                phrase_entry.example_sentence or ""
            )

            if tr_trans and en_def and (
                example or not use_ollama
            ):
                return tr_trans, en_def, example

            lemma = phrase_entry.phrase

    if use_ollama and not _is_circuit_open("ollama"):
        try:
            ollama_res = ollama_kelime_analiz_et(
                lemma,
                context_sentence
            )

            if ollama_res:
                tr_trans = (
                    tr_trans
                    or ollama_res.get(
                        "turkce_ceviri",
                        ""
                    )
                )

                en_def = (
                    en_def
                    or ollama_res.get(
                        "ingilizce_tanim",
                        ""
                    )
                )

                example = (
                    example
                    or ollama_res.get(
                        "ornek_cumle",
                        ""
                    )
                )

                if tr_trans and en_def and example:
                    return tr_trans, en_def, example

        except Exception as exc:
            _trip_circuit("ollama", str(exc))

    if not en_def or not example:
        try:
            tokens = re.findall(
                r"[A-Za-z]+",
                (context_sentence or "").lower()
            )

            wordnet_lemma = lemma.replace(
                " ",
                "_"
            )

            synset = lesk(
                tokens,
                wordnet_lemma
            )

            if synset:
                if not en_def:
                    en_def = synset.definition()

                if not example and synset.examples():
                    example = synset.examples()[0]

        except Exception:
            pass

    if not en_def or not example:
        try:
            encoded_lemma = quote(
                lemma,
                safe=""
            )

            response = requests.get(
                "https://api.dictionaryapi.dev"
                f"/api/v2/entries/en/{encoded_lemma}",
                timeout=3,
            )

            if response.status_code == 200:
                data = response.json()

                for meaning in data[0].get(
                    "meanings",
                    []
                ):
                    for definition in meaning.get(
                        "definitions",
                        []
                    ):
                        if (
                            not en_def
                            and definition.get("definition")
                        ):
                            en_def = definition["definition"]

                        if (
                            not example
                            and definition.get("example")
                        ):
                            example = definition["example"]

                        if en_def and example:
                            break

                    if en_def and example:
                        break

        except Exception:
            pass

    if not tr_trans:
        response = translate_words_with_fallback(
            [lemma]
        )

        tr_trans = response.get(
            lemma.lower(),
            ""
        )

    if not tr_trans:
        try:
            tr_trans = (
                GoogleTranslator(
                    source="en",
                    target="tr"
                ).translate(lemma)
                or ""
            )

        except Exception:
            tr_trans = ""

    return tr_trans, en_def, example


def _is_ignored_word(
    token,
    tag,
    index,
):
    if (
        len(token) < 3
        or token.isupper()
        or token.lower() in IGNORED_TOKENS
        or tag in ("NNP", "NNPS")
    ):
        return True

    if index > 0 and token[0].isupper():
        return True

    return False


def _fetch_cefr_map(candidates):
    cefr_map = {}

    for batch in _chunks(sorted(candidates)):
        entries = CEFRWord.objects.filter(
            word__in=batch
        )

        for entry in entries:
            cefr_map[entry.word.lower()] = entry

    return cefr_map


def analyze_text_hybrid(
    text: str,
    user_level: str = "B1",
    ai_fallback_fn=None,
) -> list[dict]:
    text = (text or "").strip()

    if not text:
        return []

    user_rank = LEVEL_ORDER.get(
        (user_level or "B1").upper(),
        3
    )

    sentences = [
        sentence.strip()
        for sentence in SENTENCE_SPLIT_PATTERN.split(text)
        if sentence.strip()
    ]

    # AŞAMA 1:
    # İndeksli veritabanından bütün ifade adaylarını
    # tek analiz kapsamında toplu olarak getir.
    phrase_index = _fetch_phrase_index(
        sentences
    )

    phrase_matches = []
    seen_phrases = set()

    tagged_sentences = []
    all_candidates = set()

    # AŞAMA 2:
    # Phrasal verb ve idiom eşleştirmesi.
    # Tek kelimelik CEFR analizi için POS hazırlığı.
    for sentence in sentences:
        sentence_matches = _match_phrases_in_sentence(
            sentence=sentence,
            phrase_index=phrase_index,
            user_rank=user_rank,
        )

        for entry, context in sentence_matches:
            key = entry.phrase.lower()

            if key in seen_phrases:
                continue

            seen_phrases.add(key)

            phrase_matches.append(
                (entry, context)
            )

        normalized_sentence = _normalize_text(
            sentence
        )

        tokens = _extract_clean_tokens(
            normalized_sentence
        )

        if not tokens:
            continue

        try:
            tagged = nltk.pos_tag(tokens)

        except Exception:
            tagged = [
                (token, "NN")
                for token in tokens
            ]

        tagged_sentences.append(
            (sentence, tagged)
        )

        for index, (token, tag) in enumerate(tagged):
            if _is_ignored_word(
                token,
                tag,
                index
            ):
                continue

            all_candidates.update(
                get_lemma_candidates(
                    token,
                    tag
                )
            )

    # AŞAMA 3:
    # Sadece Türkçe anlamı eksik ifadeleri çevir.
    hydrate_phrase_entries(
        [
            entry
            for entry, _ in phrase_matches
        ]
    )

    phrase_results = [
        _format_phrase_entry(
            entry,
            context
        )
        for entry, context in phrase_matches
    ]

    # AŞAMA 4:
    # Mevcut tek kelimelik CEFR analizini koru.
    cefr_map = _fetch_cefr_map(
        all_candidates
    )

    matched_items = []
    seen_lemmas = set()
    missing_tr_entries = []

    for sentence_text, tagged in tagged_sentences:
        for index, (token, tag) in enumerate(tagged):
            if _is_ignored_word(
                token,
                tag,
                index
            ):
                continue

            matched_entry = None

            for candidate in get_lemma_candidates(
                token,
                tag
            ):
                if candidate in cefr_map:
                    matched_entry = cefr_map[candidate]
                    break

            if not matched_entry:
                continue

            lemma = matched_entry.word.lower()

            if lemma in seen_lemmas:
                continue

            # PhraseEntry tarafından zaten döndürülen
            # çok kelimeli bir kaydı tekrar ekleme.
            if lemma in seen_phrases:
                continue

            word_rank = LEVEL_ORDER.get(
                matched_entry.cefr_level.upper(),
                4
            )

            # Eski tek kelimelik filtreleme davranışı:
            # Kullanıcının seviyesinden daha ileri kelimeler.
            if word_rank > user_rank:
                seen_lemmas.add(lemma)

                pos_tr = _map_pos_to_turkish(tag)

                matched_items.append(
                    (
                        lemma,
                        matched_entry,
                        sentence_text,
                        pos_tr,
                    )
                )

                if not (
                    matched_entry.turkish_translation or ""
                ).strip():
                    missing_tr_entries.append(
                        matched_entry
                    )

    # AŞAMA 5:
    # Eksik tek kelime çevirileri.
    for batch in _chunks(
        missing_tr_entries,
        TRANSLATION_BATCH_SIZE
    ):
        words_list = [
            entry.word
            for entry in batch
        ]

        translation_map = translate_words_with_fallback(
            words_list
        )

        updated_words = []

        for entry in batch:
            translation = translation_map.get(
                entry.word.lower(),
                ""
            )

            if translation:
                entry.turkish_translation = (
                    translation[:255]
                )

                updated_words.append(entry)

        if updated_words:
            CEFRWord.objects.bulk_update(
                updated_words,
                ["turkish_translation"],
                batch_size=100,
            )

    # AŞAMA 6:
    # React Native uygulamasının mevcut JSON
    # sözleşmesini değiştirmeden sonuç oluştur.
    found_words = list(phrase_results)

    for lemma, entry, context, pos_tr in matched_items:
        found_words.append({
            "kelime": lemma,
            "kok": entry.word.lower(),
            "kategori": "word",
            "seviye": entry.cefr_level,
            "tur": pos_tr,
            "fonetik": _get_ipa(lemma),
            "turkce_ceviri": (
                entry.turkish_translation or ""
            ),
            "ingilizce_tanim": (
                entry.english_definition or ""
            ),
            "ornek_cumle": "",
            "ornek_ceviri": "",
            "baglam": context,
        })

    return found_words