import io
import os
import re
import wave
import random
import tempfile
import threading
from datetime import timedelta
from collections import Counter
import numpy as np
import speech_recognition as sr
from django.db import close_old_connections
from django.utils import timezone
from .models import User, ContextualWord, PracticeCard
from .ai_service import _ollama_json_cagir
from .analyzer import translate_words_with_fallback

_GENERATING_USERS = set()
_READY_NOTIFICATIONS = {}
_GEN_LOCK = threading.Lock()
_WHISPER_MODEL = None

_SCENARIOS = [
    "cooking dinner in a busy kitchen",
    "planning a weekend road trip with friends",
    "preparing for a job interview at a startup",
    "working out at a gym or swimming pool",
    "visiting an art museum or music concert",
    "gardening in a backyard on a sunny morning",
    "having a casual chat at a neighborhood coffee shop",
    "moving into a new apartment in a different city",
    "organizing a local community festival",
    "conducting a small experiment in a university lab",
    "watching a documentary on a rainy evening",
    "traveling through an airport before an international flight",
    "learning to play a musical instrument",
    "volunteering at an animal shelter",
    "starting a small handmade craft business",
    "hiking on a mountain trail during autumn",
    "managing a tight deadline with a team at the office",
    "exploring a historic old town while on vacation",
]

_STOP_WORDS = {
    "the", "a", "an", "to", "in", "on", "at", "of", "for", "with", "and",
    "or", "but", "is", "are", "was", "were", "be", "been", "being", "we",
    "you", "they", "he", "she", "it", "i", "my", "our", "your", "their",
    "that", "this", "these", "those", "as", "by", "from", "about", "into",
    "must", "need", "should", "can", "could", "will", "would", "have", "has",
}

_TURKISH_CHARS_RE = re.compile(r"[çğıöşüÇĞİÖŞÜ]")
_TURKISH_COMMON_WORDS = {"bir", "ve", "ile", "için", "ama", "çok", "daha", "gibi", "kadar", "olan", "olarak"}
_NON_LATIN_RE = re.compile(r"[^\x00-\x7FçğıöşüÇĞİÖŞÜ\s.,!?;:'\"()\-—…’“”]")


def _is_non_english_sentence(sentence: str) -> bool:
    if _TURKISH_CHARS_RE.search(sentence or ""):
        return True
    words = set(re.findall(r"[a-z]+", (sentence or "").lower()))
    if len(words & _TURKISH_COMMON_WORDS) >= 2:
        return True
    return False


def _clean_turkish_meaning(text: str) -> str:
    cleaned = (text or "").strip()
    if not cleaned:
        return ""
    cleaned = _NON_LATIN_RE.sub("", cleaned).strip()
    return cleaned


def _content_tokens(sentence: str) -> set[str]:
    tokens = re.findall(r"[a-z]+", (sentence or "").lower())
    return {t for t in tokens if len(t) > 2 and t not in _STOP_WORDS}


def _is_too_similar(new_sentence: str, past_sentences: list[str], threshold: float = 0.35) -> bool:
    new_tokens = _content_tokens(new_sentence)
    if not new_tokens:
        return True
    for old in past_sentences:
        old_tokens = _content_tokens(old)
        if not old_tokens:
            continue
        intersection = len(new_tokens & old_tokens)
        union = len(new_tokens | old_tokens)
        if union > 0 and (intersection / union) >= threshold:
            return True
    return False


def levenshtein_distance(s1: str, s2: str) -> int:
    s1, s2 = s1.lower().strip(), s2.lower().strip()
    if len(s1) < len(s2):
        return levenshtein_distance(s2, s1)
    if len(s2) == 0:
        return len(s1)

    prev_row = range(len(s2) + 1)
    for i, c1 in enumerate(s1):
        curr_row = [i + 1]
        for j, c2 in enumerate(s2):
            insertions = prev_row[j + 1] + 1
            deletions = curr_row[j] + 1
            substitutions = prev_row[j] + (c1 != c2)
            curr_row.append(min(insertions, deletions, substitutions))
        prev_row = curr_row
    return prev_row[-1]


def evaluate_user_answer(
    user_input: str,
    expected_answer: str,
    base_word: str,
    used_hint: bool = False,
    attempt_number: int = 1,
    gave_up: bool = False,
) -> dict:
    if gave_up:
        return {
            "is_correct": False,
            "quality": 0,
            "feedback": f"Doğru cevap: {expected_answer}",
        }

    clean_user = re.sub(r"[^a-zA-Z'-]", "", (user_input or "").strip().lower())
    clean_expected = re.sub(r"[^a-zA-Z'-]", "", (expected_answer or "").strip().lower())
    clean_base = re.sub(r"[^a-zA-Z'-]", "", (base_word or "").strip().lower())

    if not clean_user:
        return {
            "is_correct": False,
            "quality": 0,
            "feedback": "Lütfen bir cevap yazın veya söyleyin.",
        }

    if clean_user == clean_expected:
        if attempt_number > 1:
            return {"is_correct": True, "quality": 1, "feedback": "İkinci denemede doğru!"}
        if used_hint:
            return {"is_correct": True, "quality": 3, "feedback": "İpucuyla doğru bildin!"}
        return {"is_correct": True, "quality": 5, "feedback": "Mükemmel! Tam isabet."}

    if clean_user == clean_base:
        q = 3 if used_hint else (1 if attempt_number > 1 else 4)
        return {
            "is_correct": True,
            "quality": q,
            "feedback": f"Doğru! Cümledeki çekimli hali: '{expected_answer}'",
        }

    if len(clean_expected) >= 4 and levenshtein_distance(clean_user, clean_expected) <= 1:
        q = 3 if used_hint else (1 if attempt_number > 1 else 4)
        return {
            "is_correct": True,
            "quality": q,
            "feedback": f"Doğru! Ufak yazım farkı: '{expected_answer}'",
        }

    return {
        "is_correct": False,
        "quality": 0,
        "feedback": "Tam tutmadı, tekrar dene veya ipucu al.",
    }


def generate_single_card_ollama(word_obj: ContextualWord, scenario: str) -> PracticeCard | None:
    past_sentences = list(
        PracticeCard.objects.filter(contextual_word=word_obj).values_list("full_sentence", flat=True)
    )
    if word_obj.context_sentence:
        past_sentences.append(word_obj.context_sentence)

    clean_meaning = _clean_turkish_meaning(word_obj.translation)

    prompt = (
        f'You are an English teacher creating ONE fill-in-the-blank flashcard.\n'
        f'Target word from student vocabulary: "{word_obj.word}"\n'
        f'Mandatory scenario: "{scenario}"\n'
        f'Rules:\n'
        f'1. Write ONE original, natural English sentence (8-15 words) in the scenario "{scenario}".\n'
        f'2. The sentence MUST be 100% in English.\n'
        f'3. Include "{word_obj.word}" (or a natural English form of "{word_obj.word}").\n'
        f'Return ONLY valid JSON: {{"full_sentence": "...", "used_word": "..."}}\n'
    )

    try:
        data = _ollama_json_cagir(prompt, timeout=60)
        if not isinstance(data, dict):
            return None

        full_sentence = str(data.get("full_sentence", "")).strip()
        used_word = str(data.get("used_word", "")).strip() or word_obj.word

        if not full_sentence or _is_non_english_sentence(full_sentence):
            return None

        if _is_too_similar(full_sentence, past_sentences):
            return None

        pattern = re.compile(rf"\b{re.escape(used_word)}\b", re.IGNORECASE)
        if pattern.search(full_sentence):
            sentence_with_blank = pattern.sub("_______", full_sentence, count=1)
        else:
            base_pattern = re.compile(rf"\b{re.escape(word_obj.word)}[a-z]*\b", re.IGNORECASE)
            match = base_pattern.search(full_sentence)
            if not match:
                return None
            used_word = match.group(0)
            sentence_with_blank = base_pattern.sub("_______", full_sentence, count=1)

        tr_map = translate_words_with_fallback([full_sentence])
        turkish_hint = _clean_turkish_meaning(tr_map.get(full_sentence.lower(), ""))

        if not clean_meaning:
            w_tr_map = translate_words_with_fallback([word_obj.word])
            clean_meaning = _clean_turkish_meaning(w_tr_map.get(word_obj.word.lower(), ""))
            if clean_meaning:
                word_obj.translation = clean_meaning
                word_obj.save(update_fields=["translation"])

        card = PracticeCard.objects.create(
            user=word_obj.user,
            contextual_word=word_obj,
            sentence_with_blank=sentence_with_blank,
            full_sentence=full_sentence,
            expected_answer=used_word,
            turkish_hint=turkish_hint,
        )
        return card
    except Exception as e:
        print(f"⚠️ Ollama kart üretimi hatası ({word_obj.word}): {e}")
        return None


def _build_prioritized_words(user_id: int) -> list[ContextualWord]:
    now = timezone.now()
    words = list(ContextualWord.objects.filter(user_id=user_id))
    if not words:
        return []

    due_words = [
        w for w in words
        if w.last_reviewed_at is None or (w.next_review_at and w.next_review_at <= now)
    ]
    future_words = [w for w in words if w not in due_words]

    due_words.sort(key=lambda w: w.priority_score(), reverse=True)
    future_words.sort(key=lambda w: w.next_review_at or (now + timedelta(days=365)))
    return due_words + future_words


def generate_extra_set_for_user(user_id: int, cards_count: int = 10) -> int:
    """
    Kullanıcı ekstra set istediğinde arka planda yeni bir 10 kartlık set üretir.
    """
    prioritized = _build_prioritized_words(user_id)
    if not prioritized:
        return 0

    existing_cards = list(PracticeCard.objects.filter(user_id=user_id))
    counts = Counter(c.contextual_word_id for c in existing_cards)

    created = 0
    attempts = 0
    max_attempts = cards_count * 4

    while created < cards_count and attempts < max_attempts:
        attempts += 1
        prioritized.sort(key=lambda w: (counts[w.id], -w.priority_score()))
        chosen = prioritized[0]
        scenario = random.choice(_SCENARIOS)

        card = generate_single_card_ollama(chosen, scenario)
        if card:
            counts[chosen.id] += 1
            created += 1
            print(f"✨ Ekstra set kartı [{created}/{cards_count}]: {chosen.word}")

    return created


def prepare_daily_practice_sets_for_user(
    user_id: int,
    sets_count: int = 3,
    cards_per_set: int = 10,
) -> int:
    target_total = sets_count * cards_per_set
    prioritized = _build_prioritized_words(user_id)
    if not prioritized:
        return 0

    existing_ready = list(
        PracticeCard.objects.filter(user_id=user_id, is_completed=False)
        .select_related("contextual_word")
    )
    if len(existing_ready) >= target_total:
        return 0

    card_counts_per_word = Counter(c.contextual_word_id for c in existing_ready)
    total_ready = len(existing_ready)
    created_count = 0
    max_attempts = (target_total - total_ready) * 3
    attempts = 0

    while total_ready < target_total and attempts < max_attempts:
        attempts += 1
        prioritized.sort(key=lambda w: (card_counts_per_word[w.id], -w.priority_score()))
        chosen_word = prioritized[0]
        scenario = random.choice(_SCENARIOS)

        card = generate_single_card_ollama(chosen_word, scenario)
        if card:
            card_counts_per_word[chosen_word.id] += 1
            total_ready += 1
            created_count += 1
            print(f"📦 Günlük set kartı [{total_ready}/{target_total}]: {chosen_word.word}")

    return created_count


def prepare_all_users_next_day_sets(sets_count: int = 3, cards_per_set: int = 10):
    try:
        close_old_connections()
        user_ids = list(User.objects.filter(is_active=True).values_list("id", flat=True))
        for uid in user_ids:
            prepare_daily_practice_sets_for_user(uid, sets_count=sets_count, cards_per_set=cards_per_set)
    finally:
        close_old_connections()


def _extra_set_worker(user_id: int, cards_count: int):
    try:
        close_old_connections()
        created = generate_extra_set_for_user(user_id, cards_count=cards_count)
        with _GEN_LOCK:
            _READY_NOTIFICATIONS[user_id] = {
                "ready": True,
                "created_count": created,
                "message": f"Ekstra {created} soruluk flashcard setin hazır!",
                "updated_at": timezone.now().isoformat(),
            }
    finally:
        with _GEN_LOCK:
            _GENERATING_USERS.discard(user_id)
        close_old_connections()


def trigger_extra_set_generation(user, cards_count: int = 10) -> bool:
    with _GEN_LOCK:
        if user.id in _GENERATING_USERS:
            return False
        _GENERATING_USERS.add(user.id)
        _READY_NOTIFICATIONS[user.id] = {
            "ready": False,
            "created_count": 0,
            "message": "",
            "updated_at": timezone.now().isoformat(),
        }

    t = threading.Thread(
        target=_extra_set_worker,
        args=(user.id, cards_count),
        daemon=True,
    )
    t.start()
    return True


def trigger_background_practice_generation(user, target_ready_count: int = 30) -> bool:
    with _GEN_LOCK:
        if user.id in _GENERATING_USERS:
            return False
        _GENERATING_USERS.add(user.id)

    def _daily_worker():
        try:
            close_old_connections()
            prepare_daily_practice_sets_for_user(user.id, sets_count=3, cards_per_set=10)
        finally:
            with _GEN_LOCK:
                _GENERATING_USERS.discard(user.id)
            close_old_connections()

    t = threading.Thread(target=_daily_worker, daemon=True)
    t.start()
    return True


def is_generating_for_user(user_id: int) -> bool:
    with _GEN_LOCK:
        return user_id in _GENERATING_USERS


def pop_ready_notification_for_user(user_id: int) -> dict | None:
    with _GEN_LOCK:
        info = _READY_NOTIFICATIONS.get(user_id)
        if info and info.get("ready"):
            _READY_NOTIFICATIONS.pop(user_id, None)
            return info
        return None


def _transcribe_path_with_google_or_whisper(tmp_path: str) -> str:
    from faster_whisper.audio import decode_audio

    try:
        audio_np = decode_audio(tmp_path, sampling_rate=16000)
        pcm16 = (np.clip(audio_np, -1.0, 1.0) * 32767).astype(np.int16)

        wav_io = io.BytesIO()
        with wave.open(wav_io, "wb") as wf:
            wf.setnchannels(1)
            wf.setsampwidth(2)
            wf.setframerate(16000)
            wf.writeframes(pcm16.tobytes())
        wav_io.seek(0)

        recognizer = sr.Recognizer()
        with sr.AudioFile(wav_io) as source:
            audio_data = recognizer.record(source)

        text = recognizer.recognize_google(audio_data, language="en-US").strip()
        if text:
            print(f"🎙️ Google STT sonucu: '{text}'")
            return text
    except sr.UnknownValueError:
        print("⚠️ Google STT sesi anlayamadı, Whisper yedeği deneniyor...")
    except Exception as e:
        print(f"⚠️ Google STT hatası ({e}), Whisper yedeği deneniyor...")

    global _WHISPER_MODEL
    from faster_whisper import WhisperModel

    if _WHISPER_MODEL is None:
        print("🎙️ Whisper (base.en) yedek modeli yükleniyor...")
        _WHISPER_MODEL = WhisperModel("base.en", device="cpu", compute_type="int8")

    segments, _ = _WHISPER_MODEL.transcribe(tmp_path, language="en", beam_size=5)
    text = " ".join(seg.text.strip() for seg in segments).strip()
    print(f"🎙️ Whisper yedek sonucu: '{text}'")
    return text


def transcribe_audio_file(uploaded_file) -> str:
    suffix = os.path.splitext(uploaded_file.name)[1] or ".m4a"
    with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tmp:
        for chunk in uploaded_file.chunks():
            tmp.write(chunk)
        tmp_path = tmp.name

    try:
        return _transcribe_path_with_google_or_whisper(tmp_path)
    finally:
        if os.path.exists(tmp_path):
            os.remove(tmp_path)


def transcribe_audio_bytes(audio_bytes: bytes, suffix: str = ".m4a") -> str:
    with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tmp:
        tmp.write(audio_bytes)
        tmp_path = tmp.name

    try:
        return _transcribe_path_with_google_or_whisper(tmp_path)
    finally:
        if os.path.exists(tmp_path):
            os.remove(tmp_path)