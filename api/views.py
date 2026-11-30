import re
import base64
import random
import requests
import nltk

from datetime import timedelta

from django.http import FileResponse
from django.utils import timezone
from django.db.models import Count
from django.db.models.functions import Lower

from rest_framework_simplejwt.views import TokenObtainPairView
from rest_framework_simplejwt.tokens import RefreshToken

from .analyzer import (
    analyze_text_hybrid,
    fetch_contextual_details,
    get_lemma_candidates,
    translate_words_with_fallback,
    lookup_phrase_entry,
    hydrate_phrase_entries,
    _map_pos_to_turkish,
    _get_ipa,
)

from .practice_service import (
    evaluate_user_answer,
    trigger_extra_set_generation,
    is_generating_for_user,
    pop_ready_notification_for_user,
    transcribe_audio_file,
    transcribe_audio_bytes,
    _clean_turkish_meaning,
)

from .tts_service import (
    get_audio_file_for_sentence,
    prewarm_audio_for_analysis_async,
)

from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework import viewsets, generics, permissions

from .utils import (
    icerik_cek,
    cumle_zaman_araligi_bul,
)

from .ai_service import (
    metni_analiz_et,
    ollama_toplu_baglam_ornek_uret,
)

from .notion_service import (
    add_word_to_notion,
    remove_word_from_notion,
)

from .models import (
    User,
    MediaSource,
    ContextualWord,
    PracticeCard,
    NotionSyncLog,
    FlashcardSession,
    CEFRWord,
    PhraseEntry,
    GlobalAnalyzedText,
)

from .serializers import (
    EmailOrUsernameTokenObtainPairSerializer,
    UserSerializer,
    MediaSourceSerializer,
    ContextualWordSerializer,
    NotionSyncLogSerializer,
    FlashcardSessionSerializer,
)


def _detect_word_pos(
    sentence: str,
    target_word: str
) -> str:
    try:
        tokens = re.findall(
            r"[A-Za-z]+",
            sentence or ""
        )

        if not tokens:
            return "Kelime"

        tagged = nltk.pos_tag(tokens)

        target_lower = (
            target_word or ""
        ).strip().lower()

        for token, tag in tagged:
            if token.lower() == target_lower:
                return _map_pos_to_turkish(tag)

        if target_lower:
            single_tag = nltk.pos_tag(
                [target_lower]
            )[0][1]

            return _map_pos_to_turkish(
                single_tag
            )

    except Exception:
        pass

    return "Kelime"


def _get_next_daily_refresh(now):
    next_midnight = (
        now + timedelta(days=1)
    ).replace(
        hour=0,
        minute=0,
        second=0,
        microsecond=0
    )

    remaining = max(
        0,
        int(
            (next_midnight - now).total_seconds()
        )
    )

    return next_midnight.isoformat(), remaining


def _prepare_video_words(words, video_id, segments):
    """
    Global analiz önbelleğini videodan bağımsız tutar.
    Zaman bilgilerini mevcut video için yeniden oluşturur.
    """
    prepared_words = []

    timing_fields = (
        "source_video_id",
        "clip_start",
        "clip_end",
    )

    for item in words:
        if not isinstance(item, dict):
            prepared_words.append(item)
            continue

        prepared = dict(item)

        for field in timing_fields:
            prepared.pop(field, None)

        if video_id and segments:
            context = (
                prepared.get("baglam") or ""
            ).strip()

            start_sec, end_sec = (
                cumle_zaman_araligi_bul(
                    context,
                    segments
                )
            )

            prepared["source_video_id"] = video_id
            prepared["clip_start"] = start_sec
            prepared["clip_end"] = end_sec

        prepared_words.append(prepared)

    return prepared_words


def _backfill_cached_phrase_data(words):
    """
    İlk analizde çeviri sağlayıcısı başarısız olmuşsa,
    global cache üzerinden gelen boş ifade anlamlarını
    yeniden doldurmayı dener.
    """
    phrase_names = set()

    for item in words:
        if not isinstance(item, dict):
            continue

        if item.get("kategori") not in (
            "phrasal_verb",
            "idiom",
        ):
            continue

        needs_translation = not (
            item.get("turkce_ceviri") or ""
        ).strip()

        needs_phonetic = not (
            item.get("fonetik") or ""
        ).strip()

        if needs_translation or needs_phonetic:
            phrase = (
                item.get("kok")
                or item.get("kelime")
                or ""
            )

            phrase = PhraseEntry.normalize_phrase(
                phrase
            )

            if phrase:
                phrase_names.add(phrase)

    if not phrase_names:
        return False

    names = sorted(phrase_names)
    entries = []

    for index in range(0, len(names), 400):
        entries.extend(
            PhraseEntry.objects.filter(
                phrase__in=names[index:index + 400]
            )
        )

    hydrate_phrase_entries(entries)

    phrase_map = {
        entry.phrase: entry
        for entry in entries
    }

    changed = False

    for item in words:
        if not isinstance(item, dict):
            continue

        if item.get("kategori") not in (
            "phrasal_verb",
            "idiom",
        ):
            continue

        key = PhraseEntry.normalize_phrase(
            item.get("kok")
            or item.get("kelime")
            or ""
        )

        entry = phrase_map.get(key)

        if entry is None:
            continue

        if (
            not (item.get("turkce_ceviri") or "").strip()
            and entry.turkish_translation
        ):
            item["turkce_ceviri"] = (
                entry.turkish_translation
            )
            changed = True

        if (
            not (item.get("fonetik") or "").strip()
            and entry.phonetic
        ):
            item["fonetik"] = entry.phonetic
            changed = True

        if (
            not (item.get("ingilizce_tanim") or "").strip()
            and entry.english_definition
        ):
            item["ingilizce_tanim"] = (
                entry.english_definition
            )
            changed = True

    return changed


class CustomTokenObtainPairView(
    TokenObtainPairView
):
    serializer_class = (
        EmailOrUsernameTokenObtainPairSerializer
    )


class GoogleAuthView(APIView):
    """
    Mobil uygulamadan gelen Google access_token'ı doğrular.
    Kullanıcı varsa giriş yaptırır.
    Yoksa yeni hesap oluşturup JWT döner.
    """

    permission_classes = [
        permissions.AllowAny
    ]

    def post(self, request):
        access_token = (
            request.data.get("access_token") or ""
        ).strip()

        if not access_token:
            return Response({
                "hata": (
                    "Google erişim anahtarı "
                    "(access_token) gerekli."
                )
            }, status=400)

        try:
            google_res = requests.get(
                "https://www.googleapis.com/oauth2/v3/userinfo",
                headers={
                    "Authorization": (
                        f"Bearer {access_token}"
                    )
                },
                timeout=10,
            )

            if google_res.status_code != 200:
                return Response({
                    "hata": "Google hesabı doğrulanamadı."
                }, status=400)

            info = google_res.json()

        except Exception:
            return Response({
                "hata": "Google sunucusuna ulaşılamadı."
            }, status=502)

        email = (
            info.get("email") or ""
        ).strip().lower()

        if not email:
            return Response({
                "hata": (
                    "Google hesabından e-posta "
                    "bilgisi alınamadı."
                )
            }, status=400)

        first_name = (
            info.get("given_name") or ""
        ).strip()

        last_name = (
            info.get("family_name") or ""
        ).strip()

        user = User.objects.filter(
            email__iexact=email
        ).first()

        if not user:
            base_username = re.sub(
                r"[^a-zA-Z0-9_]",
                "",
                email.split("@")[0].lower()
            ) or "lexifyuser"

            candidate = base_username
            counter = 1

            while User.objects.filter(
                username__iexact=candidate
            ).exists():
                candidate = (
                    f"{base_username}{counter}"
                )
                counter += 1

            user = User(
                username=candidate,
                email=email,
                first_name=first_name,
                last_name=last_name,
            )

            user.set_unusable_password()
            user.save()

        refresh = RefreshToken.for_user(user)

        return Response({
            "access": str(refresh.access_token),
            "refresh": str(refresh),
            "user": {
                "id": user.id,
                "username": user.username,
                "email": user.email,
                "first_name": user.first_name or "",
                "last_name": user.last_name or "",
                "current_level": user.current_level or "",
            },
        }, status=200)


class CurrentUserProfileView(APIView):
    permission_classes = [
        permissions.IsAuthenticated
    ]

    def get(self, request):
        user = request.user

        return Response({
            "id": user.id,
            "username": user.username,
            "email": user.email,
            "first_name": user.first_name or "",
            "last_name": user.last_name or "",
            "current_level": user.current_level or "",
            "has_password": user.has_usable_password(),
        }, status=200)

    def patch(self, request):
        user = request.user
        data = request.data

        if "first_name" in data:
            new_first = (
                data.get("first_name") or ""
            ).strip()

            if not new_first:
                return Response({
                    "hata": "İsim alanı zorunludur."
                }, status=400)

            user.first_name = new_first

        if "last_name" in data:
            new_last = (
                data.get("last_name") or ""
            ).strip()

            if not new_last:
                return Response({
                    "hata": "Soyisim alanı zorunludur."
                }, status=400)

            user.last_name = new_last

        if "username" in data:
            new_username = (
                data.get("username") or ""
            ).strip()

            if not new_username:
                return Response({
                    "hata": (
                        "Kullanıcı adı zorunludur."
                    )
                }, status=400)

            if User.objects.filter(
                username__iexact=new_username
            ).exclude(id=user.id).exists():
                return Response({
                    "hata": (
                        "Bu kullanıcı adı zaten kullanılıyor."
                    )
                }, status=400)

            user.username = new_username

        if "email" in data:
            new_email = (
                data.get("email") or ""
            ).strip().lower()

            if not new_email or "@" not in new_email:
                return Response({
                    "hata": (
                        "Lütfen geçerli bir e-posta "
                        "adresi girin."
                    )
                }, status=400)

            if User.objects.filter(
                email__iexact=new_email
            ).exclude(id=user.id).exists():
                return Response({
                    "hata": (
                        "Bu e-posta adresi başka bir "
                        "hesapta kayıtlı."
                    )
                }, status=400)

            user.email = new_email

        if "new_password" in data:
            new_password = (
                data.get("new_password") or ""
            ).strip()

            if new_password:
                if len(new_password) < 6:
                    return Response({
                        "hata": (
                            "Yeni şifre en az "
                            "6 karakter olmalıdır."
                        )
                    }, status=400)

                user.set_password(new_password)

        if "current_level" in data:
            level = (
                data.get("current_level") or ""
            ).strip().upper()

            if level in (
                "A1", "A2", "B1",
                "B2", "C1", "C2",
            ):
                user.current_level = level

        user.save()

        return Response({
            "id": user.id,
            "username": user.username,
            "email": user.email,
            "first_name": user.first_name or "",
            "last_name": user.last_name or "",
            "current_level": user.current_level or "",
            "has_password": user.has_usable_password(),
        }, status=200)


class RegisterView(generics.CreateAPIView):
    queryset = User.objects.all()
    serializer_class = UserSerializer

    permission_classes = [
        permissions.AllowAny
    ]


class UserViewSet(viewsets.ModelViewSet):
    queryset = User.objects.all()
    serializer_class = UserSerializer

    permission_classes = [
        permissions.IsAuthenticated
    ]

    def get_queryset(self):
        return User.objects.filter(
            id=self.request.user.id
        )


class MediaSourceViewSet(
    viewsets.ModelViewSet
):
    queryset = MediaSource.objects.all()
    serializer_class = MediaSourceSerializer

    permission_classes = [
        permissions.IsAuthenticated
    ]

    def get_queryset(self):
        return self.request.user.media_sources.all()

    def perform_create(self, serializer):
        serializer.save(
            user=self.request.user
        )

    @action(detail=False, methods=["post"])
    def process_url(self, request):
        url = (
            request.data.get("url") or ""
        ).strip()

        text = (
            request.data.get("text") or ""
        ).strip()

        level = (
            request.data.get("level")
            or request.user.current_level
            or "B1"
        ).strip().upper()

        video_id = None
        segments = []

        if url:
            cekim_sonucu = icerik_cek(url)

            if not cekim_sonucu["basarili"]:
                return Response({
                    "hata": cekim_sonucu["hata"]
                }, status=400)

            ham_metin = cekim_sonucu["metin"]

            video_id = cekim_sonucu.get(
                "video_id"
            )

            segments = (
                cekim_sonucu.get("segments")
                or []
            )

        elif text:
            ham_metin = text

        else:
            return Response({
                "hata": (
                    "Lütfen bir 'url' veya 'text' gönderin."
                )
            }, status=400)

        # V5: veritabanı destekli phrasal verb
        # ve idiom analiz sistemi.
        content_hash = GlobalAnalyzedText.generate_hash(
            f"v5::{level}::{ham_metin}"
        )

        cached_entry = (
            GlobalAnalyzedText.objects
            .filter(content_hash=content_hash)
            .first()
        )

        if cached_entry:
            cached_entry.hit_count += 1

            cached_words = (
                cached_entry.analyzed_words or []
            )

            cache_dirty = (
                _backfill_cached_phrase_data(
                    cached_words
                )
            )

            missing_ctx = list({
                (item.get("baglam") or "").strip()
                for item in cached_words
                if isinstance(item, dict)
                and (item.get("baglam") or "").strip()
                and not (
                    item.get("baglam_ceviri") or ""
                ).strip()
            })

            if missing_ctx:
                translation_map = (
                    translate_words_with_fallback(
                        missing_ctx
                    )
                )

                for item in cached_words:
                    if not isinstance(item, dict):
                        continue

                    context = (
                        item.get("baglam") or ""
                    ).strip()

                    if context and not (
                        item.get("baglam_ceviri") or ""
                    ).strip():
                        clean_translation = (
                            _clean_turkish_meaning(
                                translation_map.get(
                                    context.lower(),
                                    ""
                                )
                            )
                        )

                        if clean_translation:
                            item["baglam_ceviri"] = (
                                clean_translation
                            )
                            cache_dirty = True

            if cache_dirty:
                cached_entry.analyzed_words = (
                    cached_words
                )

                cached_entry.save(
                    update_fields=[
                        "hit_count",
                        "analyzed_words",
                    ]
                )

            else:
                cached_entry.save(
                    update_fields=["hit_count"]
                )

            response_words = _prepare_video_words(
                cached_words,
                video_id,
                segments,
            )

            prewarm_audio_for_analysis_async(
                video_id=video_id,
                words_list=response_words
            )

            return Response({
                "mesaj": (
                    "Metin global önbellekten anında getirildi."
                ),
                "kaynak": "global_cache",
                "hit_count": cached_entry.hit_count,
                "orijinal_metin_uzunlugu": len(
                    cached_entry.original_text
                ),
                "ham_metin": cached_entry.original_text,
                "bulunan_kelimeler": response_words,
                "video_id": video_id,
                "segments": segments,
            }, status=200)

        def ai_yedek(metin, seviye):
            sonuc = metni_analiz_et(
                metin,
                kullanici_seviyesi=seviye
            )

            if sonuc.get("basarili"):
                return sonuc.get("veri", [])

            return []

        bulunan_kelimeler = analyze_text_hybrid(
            ham_metin,
            user_level=level,
            ai_fallback_fn=ai_yedek,
        )

        baglam_list = list({
            (item.get("baglam") or "").strip()
            for item in bulunan_kelimeler
            if isinstance(item, dict)
            and (item.get("baglam") or "").strip()
        })

        if baglam_list:
            translation_map = (
                translate_words_with_fallback(
                    baglam_list
                )
            )

            for item in bulunan_kelimeler:
                if not isinstance(item, dict):
                    continue

                context = (
                    item.get("baglam") or ""
                ).strip()

                if context and not item.get(
                    "baglam_ceviri"
                ):
                    item["baglam_ceviri"] = (
                        _clean_turkish_meaning(
                            translation_map.get(
                                context.lower(),
                                ""
                            )
                        )
                    )

        # Cache'e yalnızca sözcük ve bağlam verileri girer.
        # Video ID ve zaman bilgisi response aşamasında eklenir.
        lexical_words = _prepare_video_words(
            bulunan_kelimeler,
            None,
            [],
        )

        cached_entry, created = (
            GlobalAnalyzedText.objects.get_or_create(
                content_hash=content_hash,
                defaults={
                    "source_url": url if url else None,
                    "original_text": ham_metin,
                    "analyzed_words": lexical_words,
                    "hit_count": 1,
                }
            )
        )

        response_words = _prepare_video_words(
            bulunan_kelimeler,
            video_id,
            segments,
        )

        prewarm_audio_for_analysis_async(
            video_id=video_id,
            words_list=response_words,
        )

        return Response({
            "mesaj": (
                "Metin başarıyla analiz edildi."
            ),
            "kaynak": "fresh",
            "hit_count": 1,
            "orijinal_metin_uzunlugu": len(
                ham_metin
            ),
            "ham_metin": ham_metin,
            "bulunan_kelimeler": response_words,
            "video_id": video_id,
            "segments": segments,
        }, status=200)


class ContextualWordViewSet(
    viewsets.ModelViewSet
):
    queryset = ContextualWord.objects.all()
    serializer_class = ContextualWordSerializer

    permission_classes = [
        permissions.IsAuthenticated
    ]

    def get_queryset(self):
        return (
            self.request.user
            .contextual_words
            .all()
            .order_by("-created_at")
        )

    def perform_create(self, serializer):
        word_obj = serializer.save(
            user=self.request.user
        )

        context = (
            word_obj.context_sentence or ""
        ).strip()

        existing_tr = _clean_turkish_meaning(
            word_obj.context_translation or ""
        )

        if context and not existing_tr:
            translation_map = (
                translate_words_with_fallback(
                    [context]
                )
            )

            clean_translation = (
                _clean_turkish_meaning(
                    translation_map.get(
                        context.lower(),
                        ""
                    )
                )
            )

            if clean_translation:
                word_obj.context_translation = (
                    clean_translation
                )

                word_obj.save(
                    update_fields=[
                        "context_translation"
                    ]
                )

        add_word_to_notion(
            self.request.user,
            word_obj
        )

    def perform_destroy(self, instance):
        remove_word_from_notion(
            self.request.user,
            instance
        )

        instance.delete()


class BatchContextTranslateView(APIView):
    permission_classes = [
        permissions.IsAuthenticated
    ]

    def post(self, request):
        user_words = list(
            ContextualWord.objects
            .filter(user=request.user)
            .exclude(context_sentence__isnull=True)
            .exclude(context_sentence="")
        )

        missing = [
            word
            for word in user_words
            if not (
                word.context_translation
                and word.context_translation.strip()
            )
        ]

        updated_map = {}

        if missing:
            sentences = [
                word.context_sentence.strip()
                for word in missing
            ]

            translation_map = (
                translate_words_with_fallback(
                    sentences
                )
            )

            for word in missing:
                clean_translation = (
                    _clean_turkish_meaning(
                        translation_map.get(
                            word.context_sentence
                            .strip()
                            .lower(),
                            ""
                        )
                    )
                )

                if clean_translation:
                    word.context_translation = (
                        clean_translation
                    )

                    word.save(
                        update_fields=[
                            "context_translation"
                        ]
                    )

                    updated_map[word.id] = (
                        clean_translation
                    )

        return Response({
            "updated_count": len(updated_map),
            "translations": updated_map,
        }, status=200)


class NotionSyncLogViewSet(
    viewsets.ModelViewSet
):
    queryset = NotionSyncLog.objects.all()
    serializer_class = NotionSyncLogSerializer

    permission_classes = [
        permissions.IsAuthenticated
    ]

    def get_queryset(self):
        return (
            self.request.user
            .notion_sync_logs
            .all()
        )

    def perform_create(self, serializer):
        serializer.save(
            user=self.request.user
        )


class FlashcardSessionViewSet(
    viewsets.ModelViewSet
):
    queryset = FlashcardSession.objects.all()
    serializer_class = FlashcardSessionSerializer

    permission_classes = [
        permissions.IsAuthenticated
    ]

    def get_queryset(self):
        return (
            self.request.user
            .flashcard_sessions
            .all()
        )

    def perform_create(self, serializer):
        serializer.save(
            user=self.request.user
        )


class WordLookupView(APIView):
    def post(self, request):
        word = (
            request.data.get("word")
            or request.data.get("kelime")
            or ""
        ).strip().lower()

        context = (
            request.data.get("context")
            or request.data.get("baglam")
            or ""
        ).strip()

        mode = (
            request.data.get("mode") or ""
        ).strip().lower()

        if mode == "translate_batch":
            raw_sentences = (
                request.data.get("sentences")
                or []
            )

            clean_sentences = [
                str(sentence).strip()
                for sentence in raw_sentences
                if isinstance(sentence, str)
                and sentence.strip()
            ][:60]

            if not clean_sentences:
                return Response({
                    "translations": {}
                }, status=200)

            translation_map = (
                translate_words_with_fallback(
                    clean_sentences
                )
            )

            result = {}

            for sentence in clean_sentences:
                result[sentence] = (
                    _clean_turkish_meaning(
                        translation_map.get(
                            sentence.lower(),
                            ""
                        )
                    )
                )

            return Response({
                "translations": result
            }, status=200)

        if mode == "translate_sentence":
            if not context:
                return Response({
                    "ornek_ceviri": ""
                }, status=200)

            translation_map = (
                translate_words_with_fallback(
                    [context]
                )
            )

            clean_translation = (
                _clean_turkish_meaning(
                    translation_map.get(
                        context.lower(),
                        ""
                    )
                )
            )

            return Response({
                "ornek_ceviri": clean_translation
            }, status=200)

        if not word:
            return Response({
                "error": "Kelime gerekli"
            }, status=400)

        if mode == "example":
            ai_map = (
                ollama_toplu_baglam_ornek_uret(
                    [{
                        "kelime": word,
                        "baglam": context,
                    }]
                )
            )

            ornek_cumle = ai_map.get(word, "")

            if not ornek_cumle:
                _, _, ornek_cumle = (
                    fetch_contextual_details(
                        word,
                        context,
                        use_ollama=True,
                    )
                )

            ornek_ceviri = ""

            if ornek_cumle:
                translation_map = (
                    translate_words_with_fallback(
                        [ornek_cumle]
                    )
                )

                ornek_ceviri = (
                    _clean_turkish_meaning(
                        translation_map.get(
                            ornek_cumle.lower(),
                            ""
                        )
                    )
                )

            return Response({
                "kelime": word,
                "ornek_cumle": ornek_cumle,
                "ornek_ceviri": ornek_ceviri,
            }, status=200)

        # Yeni PhraseEntry desteği.
        # Mevcut tek kelimelik lookup sistemi aşağıda korunur.
        if " " in word or "-" in word:
            phrase_entry = lookup_phrase_entry(word)

            if phrase_entry:
                return Response({
                    "kelime": word,
                    "kok": phrase_entry.phrase,
                    "kategori": phrase_entry.category,
                    "seviye": phrase_entry.cefr_level,
                    "tur": (
                        "Phrasal Verb"
                        if phrase_entry.category
                        == "phrasal_verb"
                        else "Deyim"
                    ),
                    "fonetik": (
                        phrase_entry.phonetic or ""
                    ),
                    "turkce_ceviri": (
                        _clean_turkish_meaning(
                            phrase_entry.turkish_translation
                        )
                    ),
                    "ingilizce_tanim": (
                        phrase_entry.english_definition
                        or ""
                    ),
                    "ornek_cumle": (
                        phrase_entry.example_sentence
                        or ""
                    ),
                    "kaynak": "phrase_database",
                    "seviye_tahmini": (
                        phrase_entry.level_is_estimated
                    ),
                }, status=200)

        candidates = get_lemma_candidates(word)

        cefr_entry = CEFRWord.objects.filter(
            word__in=candidates
        ).first()

        pos_tr = _detect_word_pos(
            context,
            word
        )

        phonetic = _get_ipa(word)

        if (
            cefr_entry
            and cefr_entry.turkish_translation
        ):
            clean_translation = (
                _clean_turkish_meaning(
                    cefr_entry.turkish_translation
                )
            )

            if clean_translation:
                return Response({
                    "kelime": word,
                    "seviye": cefr_entry.cefr_level,
                    "tur": pos_tr,
                    "fonetik": phonetic,
                    "turkce_ceviri": clean_translation,
                    "ingilizce_tanim": (
                        cefr_entry.english_definition
                        or ""
                    ),
                    "ornek_cumle": (
                        cefr_entry.example_sentence
                        or ""
                    ),
                    "kaynak": "cache",
                })

        lemma = (
            cefr_entry.word
            if cefr_entry
            else candidates[0]
        )

        translation, en_def, example = (
            fetch_contextual_details(
                lemma,
                context,
                use_ollama=False,
            )
        )

        clean_translation = (
            _clean_turkish_meaning(
                translation
            )
        )

        if cefr_entry and clean_translation:
            cefr_entry.turkish_translation = (
                clean_translation
            )

            cefr_entry.english_definition = (
                en_def
                or cefr_entry.english_definition
            )

            cefr_entry.example_sentence = (
                example
                or cefr_entry.example_sentence
            )

            cefr_entry.save()

        return Response({
            "kelime": word,
            "seviye": (
                cefr_entry.cefr_level
                if cefr_entry
                else "B2"
            ),
            "tur": pos_tr,
            "fonetik": phonetic,
            "turkce_ceviri": clean_translation,
            "ingilizce_tanim": en_def,
            "ornek_cumle": example,
            "kaynak": "fast_lookup",
        })


class PopularWordsView(APIView):
    permission_classes = [
        permissions.IsAuthenticated
    ]

    def get(self, request):
        seven_days_ago = (
            timezone.now() - timedelta(days=7)
        )

        popular_qs = (
            ContextualWord.objects
            .filter(created_at__gte=seven_days_ago)
            .annotate(word_lower=Lower("word"))
            .values("word_lower")
            .annotate(count=Count("id"))
            .order_by("-count")[:10]
        )

        if not popular_qs:
            popular_qs = (
                ContextualWord.objects.all()
                .annotate(word_lower=Lower("word"))
                .values("word_lower")
                .annotate(count=Count("id"))
                .order_by("-count")[:10]
            )

        results = []

        for item in popular_qs:
            word = item["word_lower"]

            sample = (
                ContextualWord.objects
                .filter(word__iexact=word)
                .exclude(translation="")
                .order_by("-created_at")
                .first()
                or ContextualWord.objects
                .filter(word__iexact=word)
                .order_by("-created_at")
                .first()
            )

            results.append({
                "word": word,
                "count": item["count"],
                "translation": (
                    _clean_turkish_meaning(
                        sample.translation
                    )
                    if sample else ""
                ),
                "definition": (
                    sample.definition if sample else ""
                ),
                "context_sentence": (
                    sample.context_sentence
                    if sample else ""
                ),
                "cefr_level": (
                    sample.cefr_level
                    if sample else "B2"
                ),
            })

        return Response(
            results,
            status=200
        )


class PracticeDeckView(APIView):
    permission_classes = [
        permissions.IsAuthenticated
    ]

    def get(self, request):
        user = request.user
        now = timezone.now()

        user_words = list(
            ContextualWord.objects.filter(
                user=user
            )
        )

        total_words = len(user_words)

        user_word_ids = {
            word.id
            for word in user_words
        }

        all_cards = list(
            PracticeCard.objects.filter(
                user=user,
                contextual_word_id__in=user_word_ids,
            )
            .select_related("contextual_word")
            .order_by("id")
        )

        uncompleted = [
            card
            for card in all_cards
            if not card.is_completed
        ]

        completed = [
            card
            for card in all_cards
            if card.is_completed
        ]

        due_uncompleted = [
            card
            for card in uncompleted
            if card.contextual_word.last_reviewed_at is None
            or (
                card.contextual_word.next_review_at
                and card.contextual_word.next_review_at <= now
            )
        ]

        future_uncompleted = [
            card
            for card in uncompleted
            if card not in due_uncompleted
        ]

        due_uncompleted.sort(
            key=lambda card: (
                card.contextual_word.priority_score()
                + random.uniform(0, 0.2)
            ),
            reverse=True,
        )

        ordered_pool = (
            due_uncompleted
            + future_uncompleted
            + completed
        )

        set_size = (
            min(10, total_words)
            if total_words > 0
            else 0
        )

        sets_payload = []

        if set_size > 0 and len(ordered_pool) > 0:
            max_sets = max(
                3,
                (
                    len(ordered_pool)
                    + set_size - 1
                ) // set_size
            )

            for set_idx in range(max_sets):
                start = set_idx * set_size
                end = start + set_size

                chunk = ordered_pool[start:end]

                if not chunk:
                    break

                formatted_cards = []

                for card in chunk:
                    word = card.contextual_word

                    if word.category == "phrasal_verb":
                        pos_tr = "Phrasal Verb"

                    elif word.category == "idiom":
                        pos_tr = "Deyim"

                    else:
                        pos_tr = _detect_word_pos(
                            card.full_sentence,
                            card.expected_answer or word.word
                        )

                    clean_translation = (
                        _clean_turkish_meaning(
                            word.translation
                        )
                    )

                    clean_hint = (
                        _clean_turkish_meaning(
                            card.turkish_hint
                        )
                    )

                    formatted_cards.append({
                        "id": card.id,
                        "word_id": word.id,
                        "word": word.word,
                        "cefr_level": word.cefr_level,
                        "part_of_speech": pos_tr,
                        "translation": clean_translation,
                        "sentence_with_blank": (
                            card.sentence_with_blank
                        ),
                        "full_sentence": card.full_sentence,
                        "expected_answer": card.expected_answer,
                        "turkish_hint": clean_hint,
                        "priority_score": (
                            word.priority_score()
                        ),
                        "repetitions": word.repetitions,
                        "easiness_factor": (
                            word.easiness_factor
                        ),
                        "lapse_count": word.lapse_count,
                    })

                sets_payload.append({
                    "set_number": set_idx + 1,
                    "title": f"Set {set_idx + 1}",
                    "card_count": len(formatted_cards),
                    "cards": formatted_cards,
                })

        next_refresh_iso, seconds_until_refresh = (
            _get_next_daily_refresh(now)
        )

        first_cards = (
            sets_payload[0]["cards"]
            if sets_payload
            else []
        )

        ready_notif = (
            pop_ready_notification_for_user(
                user.id
            )
        )

        return Response({
            "total_words": total_words,
            "ready_count": len(first_cards),
            "is_generating": (
                is_generating_for_user(user.id)
            ),
            "ready_notification": ready_notif,
            "next_refresh_at": next_refresh_iso,
            "seconds_until_refresh": seconds_until_refresh,
            "sets": sets_payload,
            "cards": first_cards,
        }, status=200)


class PracticeExtraSetView(APIView):
    permission_classes = [
        permissions.IsAuthenticated
    ]

    def post(self, request):
        cards_count = int(
            request.data.get("cards_count", 10)
        )

        started = trigger_extra_set_generation(
            request.user,
            cards_count=cards_count
        )

        return Response({
            "started": started,
            "is_generating": (
                is_generating_for_user(
                    request.user.id
                )
            ),
            "mesaj": (
                "Ekstra set arka planda hazırlanıyor; "
                "bitince bildirim gönderilecek."
            ),
        }, status=202)


class PracticeSubmitView(APIView):
    permission_classes = [
        permissions.IsAuthenticated
    ]

    def post(self, request):
        card_id = request.data.get("card_id")

        user_answer = request.data.get(
            "user_answer",
            ""
        )

        used_hint = bool(
            request.data.get("used_hint", False)
        )

        attempt_number = int(
            request.data.get("attempt_number", 1)
        )

        gave_up = bool(
            request.data.get("gave_up", False)
        )

        card = (
            PracticeCard.objects
            .select_related("contextual_word")
            .filter(
                id=card_id,
                user=request.user
            )
            .first()
        )

        if not card:
            return Response({
                "error": "Kart bulunamadı."
            }, status=404)

        word = card.contextual_word

        eval_res = evaluate_user_answer(
            user_input=user_answer,
            expected_answer=card.expected_answer,
            base_word=word.word,
            used_hint=used_hint,
            attempt_number=attempt_number,
            gave_up=gave_up,
        )

        if eval_res["is_correct"] or gave_up:
            card.is_completed = True
            card.quality_score = eval_res["quality"]
            card.completed_at = timezone.now()

            card.save(
                update_fields=[
                    "is_completed",
                    "quality_score",
                    "completed_at",
                ]
            )

            word.apply_sm2(
                eval_res["quality"]
            )

        return Response({
            "is_correct": eval_res["is_correct"],
            "quality": eval_res["quality"],
            "feedback": eval_res["feedback"],
            "expected_answer": card.expected_answer,
            "full_sentence": card.full_sentence,
            "next_review_days": word.interval_days,
            "easiness_factor": word.easiness_factor,
            "status": word.status,
        }, status=200)


class PracticeAbandonView(APIView):
    permission_classes = [
        permissions.IsAuthenticated
    ]

    def post(self, request):
        return Response({
            "mesaj": (
                "Oturum kapatıldı, set listede korundu."
            )
        }, status=200)


class SpeechToTextView(APIView):
    permission_classes = [
        permissions.IsAuthenticated
    ]

    def post(self, request):
        audio_b64 = request.data.get(
            "audio_base64"
        )

        if audio_b64:
            try:
                if "," in audio_b64:
                    audio_b64 = audio_b64.split(
                        ",",
                        1
                    )[1]

                audio_bytes = base64.b64decode(
                    audio_b64
                )

                text = transcribe_audio_bytes(
                    audio_bytes,
                    suffix=".m4a"
                )

                return Response({
                    "text": text
                }, status=200)

            except Exception as exc:
                return Response({
                    "error": (
                        f"Ses çözümlenemedi: {exc}"
                    )
                }, status=500)

        audio_file = request.FILES.get("audio")

        if not audio_file:
            return Response({
                "error": "Ses verisi gerekli."
            }, status=400)

        try:
            text = transcribe_audio_file(
                audio_file
            )

            return Response({
                "text": text
            }, status=200)

        except Exception as exc:
            return Response({
                "error": (
                    f"Ses çözümlenemedi: {exc}"
                )
            }, status=500)


class TTSAudioView(APIView):
    permission_classes = [
        permissions.IsAuthenticated
    ]

    def get(self, request):
        text = (
            request.query_params.get("text")
            or ""
        ).strip()

        accent = (
            request.query_params.get("accent")
            or "en-US"
        ).strip()

        video_id = (
            request.query_params.get("video_id")
            or ""
        ).strip() or None

        raw_start = request.query_params.get(
            "start_sec"
        )

        raw_end = request.query_params.get(
            "end_sec"
        )

        start_sec = (
            float(raw_start)
            if raw_start not in (
                None,
                "",
                "null",
                "undefined",
            )
            else None
        )

        end_sec = (
            float(raw_end)
            if raw_end not in (
                None,
                "",
                "null",
                "undefined",
            )
            else None
        )

        if not text and not video_id:
            return Response({
                "error": (
                    "Metin veya video bilgisi gerekli."
                )
            }, status=400)

        audio_path, source_kind = (
            get_audio_file_for_sentence(
                text=text,
                accent=accent,
                video_id=video_id,
                start_sec=start_sec,
                end_sec=end_sec,
            )
        )

        if (
            not audio_path
            or not audio_path.exists()
        ):
            return Response({
                "error": "Ses üretilemedi."
            }, status=500)

        response = FileResponse(
            open(audio_path, "rb"),
            content_type="audio/mpeg"
        )

        response["X-Audio-Source"] = (
            source_kind
        )

        return response