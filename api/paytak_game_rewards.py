import json
import random

from django.core import signing
from django.db import transaction
from django.utils.crypto import (
    salted_hmac,
    constant_time_compare,
)

from rest_framework.permissions import IsAuthenticated
from rest_framework.views import APIView

from .models import (
    ContextualWord,
    PaytakGoldTransaction,
)

from .paytak_views import (
    today,
    locked_wallet,
    grant,
)

from .paytak_game_views import (
    PaytakGameAuthentication,
    wallet_response,
)


REWARDS = {
    "forest": 10,
    "reading": 10,
    "quiz": 25,
}

ITEM_COUNT = 3

QUIZ_SALT = "lexify.paytak.quiz.v2"
ANSWER_SALT = "lexify.paytak.quiz.answer.v2"


SAMPLE_QUESTIONS = (
    (
        "curious",
        ["Yorgun", "Meraklı", "Mutlu"],
        1,
    ),
    (
        "forest",
        ["Orman", "Pencere", "Nehir"],
        0,
    ),
    (
        "cozy",
        ["Soğuk", "Gürültülü", "Rahat ve sıcak"],
        2,
    ),
)


def normalize(value):
    import unicodedata

    text = unicodedata.normalize(
        "NFC",
        " ".join(str(value or "").split()),
    )

    for char in text:
        if char.isalpha():
            if "LATIN" not in unicodedata.name(char, ""):
                return ""

    return text


def answer_proof(payload, answer):

    content = json.dumps(
        [
            payload["user_id"],
            payload["day"],
            payload["index"],
            payload["word"],
            payload["choices"],
            answer,
        ],
        ensure_ascii=False,
        separators=(",", ":"),
    )

    return salted_hmac(
        ANSWER_SALT,
        content,
        algorithm="sha256",
    ).hexdigest()


def make_question(
    user,
    day,
    index,
    word,
    choices,
    correct,
    source,
):

    payload = {
        "user_id": str(user.pk),
        "day": day,
        "index": index,
        "word": word,
        "choices": list(choices),
    }

    payload["proof"] = answer_proof(
        payload,
        correct,
    )

    token = signing.dumps(
        payload,
        salt=QUIZ_SALT,
        compress=True,
    )

    return {
        "index": index,
        "word": word,
        "choices": list(choices),
        "question_token": token,
        "source": source,
    }


def build_quiz(user, day):

    records = (
        ContextualWord.objects
        .filter(user_id=user.pk)
        .exclude(translation="")
        .order_by("-created_at", "-pk")
        .values_list("word", "translation")[:1000]
    )

    pool = []

    seen_words = set()
    seen_translations = set()

    for raw_word, raw_translation in records:

        word = normalize(raw_word)
        translation = normalize(raw_translation)

        if not word or not translation:
            continue

        # Keep mobile question cards readable.
        if len(word) > 60 or len(translation) > 120:
            continue

        word_key = word.casefold()
        translation_key = translation.casefold()

        if word_key in seen_words:
            continue

        if translation_key in seen_translations:
            continue

        seen_words.add(word_key)
        seen_translations.add(translation_key)

        pool.append((word, translation))

    questions = []

    # New accounts can still play sample questions.
    if len(pool) < 3:

        for index, sample in enumerate(
            SAMPLE_QUESTIONS
        ):

            word, choices, correct = sample

            questions.append(
                make_question(
                    user,
                    day,
                    index,
                    word,
                    choices,
                    correct,
                    "sample",
                )
            )

        return questions

    rng = random.Random(
        f"{user.pk}:{day}:paytak-quiz-v2"
    )

    selected = rng.sample(pool, ITEM_COUNT)

    for index, selected_word in enumerate(
        selected
    ):

        word, translation = selected_word

        alternatives = [
            meaning
            for other_word, meaning in pool
            if other_word.casefold()
            != word.casefold()
            and meaning.casefold()
            != translation.casefold()
        ]

        choices = [
            translation,
            *rng.sample(alternatives, 2),
        ]

        rng.shuffle(choices)

        correct = choices.index(translation)

        questions.append(
            make_question(
                user,
                day,
                index,
                word,
                choices,
                correct,
                "lexify",
            )
        )

    return questions


def validate_quiz_answer(
    user,
    day,
    index,
    answer,
    token,
):

    if (
        type(answer) is not int
        or answer < 0
        or answer >= 3
        or not isinstance(token, str)
        or not token
        or len(token) > 8192
    ):
        return False

    try:

        payload = signing.loads(
            token,
            salt=QUIZ_SALT,
            max_age=86400,
        )

        if not isinstance(payload, dict):
            return False

        if (
            payload.get("user_id") != str(user.pk)
            or payload.get("day") != day
            or payload.get("index") != index
        ):
            return False

        choices = payload.get("choices")

        if (
            not isinstance(choices, list)
            or len(choices) != 3
        ):
            return False

        expected = answer_proof(
            payload,
            answer,
        )

        return constant_time_compare(
            payload.get("proof", ""),
            expected,
        )

    except (
        signing.BadSignature,
        KeyError,
        ValueError,
        TypeError,
    ):
        return False


def reward_reference(kind, index, day):

    if kind == "forest":
        return f"game:forest:{index}"

    return f"game:{kind}:{day}:{index}"


def reward_state(wallet, day):

    expected = [
        reward_reference(kind, index, day)
        for kind in REWARDS
        for index in range(ITEM_COUNT)
    ]

    references = set(
        PaytakGoldTransaction.objects.filter(
            user=wallet.user,
            reference__in=expected,
            amount__gt=0,
        ).values_list(
            "reference",
            flat=True,
        )
    )

    masks = {
        "forest": 0,
        "reading": 0,
        "quiz": 0,
    }

    for kind in masks:

        for index in range(ITEM_COUNT):

            reference = reward_reference(
                kind,
                index,
                day,
            )

            if reference in references:
                masks[kind] |= 1 << index

    return {
        "user_id": str(wallet.user_id),
        "gold": wallet.gold,
        "day": day,
        "forest_mask": masks["forest"],
        "reading_mask": masks["reading"],
        "quiz_mask": masks["quiz"],
        "questions": build_quiz(
            wallet.user,
            day,
        ),
    }


class PaytakGameRewardView(APIView):

    authentication_classes = [
        PaytakGameAuthentication,
    ]

    permission_classes = [
        IsAuthenticated,
    ]

    @transaction.atomic
    def get(self, request):

        wallet = locked_wallet(
            request.user
        )

        day = today().isoformat()

        return wallet_response(
            reward_state(wallet, day)
        )

    @transaction.atomic
    def post(self, request):

        kind = request.data.get("kind")
        index = request.data.get("index")

        if (
            not isinstance(kind, str)
            or kind not in REWARDS
        ):
            return wallet_response(
                {
                    "detail": "Geçersiz ödül türü."
                },
                status=400,
            )

        if (
            type(index) is not int
            or index < 0
            or index >= ITEM_COUNT
        ):
            return wallet_response(
                {
                    "detail": "Geçersiz ödül numarası."
                },
                status=400,
            )

        day = today().isoformat()

        if kind != "forest":

            if request.data.get("day") != day:

                return wallet_response(
                    {
                        "detail": "Yeni gün başladı.",
                        "day": day,
                    },
                    status=409,
                )

        if kind == "quiz":

            answer = request.data.get("answer")

            token = request.data.get(
                "question_token"
            )

            correct = validate_quiz_answer(
                request.user,
                day,
                index,
                answer,
                token,
            )

            if not correct:

                return wallet_response(
                    {
                        "detail": (
                            "Yanlış cevap veya "
                            "geçersiz soru."
                        ),
                        "correct": False,
                    },
                    status=400,
                )

        wallet = locked_wallet(
            request.user
        )

        reference = reward_reference(
            kind,
            index,
            day,
        )

        amount = REWARDS[kind]

        created = grant(
            wallet,
            reference,
            amount,
            f"game_reward:{kind}",
        )

        result = reward_state(
            wallet,
            day,
        )

        result.update({
            "success": True,
            "kind": kind,
            "index": index,
            "awarded": amount if created else 0,
            "already_claimed": not created,
        })

        return wallet_response(result)