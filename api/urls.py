from django.urls import path, include
from rest_framework.routers import DefaultRouter
from rest_framework_simplejwt.views import TokenRefreshView

from . import views as existing_views

from .views import (
    CustomTokenObtainPairView,
    GoogleAuthView,
    CurrentUserProfileView,
    UserViewSet,
    MediaSourceViewSet,
    ContextualWordViewSet,
    NotionSyncLogViewSet,
    FlashcardSessionViewSet,
    RegisterView,
    WordLookupView,
    PopularWordsView,
    BatchContextTranslateView,
    PracticeDeckView,
    PracticeExtraSetView,
    PracticeSubmitView,
    PracticeAbandonView,
    SpeechToTextView,
    TTSAudioView,
)

from .reader_views import (
    PhotoOCRView,
    ReaderTimingsView,
)


TTSTimingsView = getattr(
    existing_views,
    "TTSTimingsView",
    ReaderTimingsView,
)


router = DefaultRouter()

router.register(
    r'users',
    UserViewSet,
)

router.register(
    r'media-sources',
    MediaSourceViewSet,
)

router.register(
    r'contextual-words',
    ContextualWordViewSet,
)

router.register(
    r'notion-sync-logs',
    NotionSyncLogViewSet,
)

router.register(
    r'flashcard-sessions',
    FlashcardSessionViewSet,
)


urlpatterns = [
    path(
        '',
        include(router.urls),
    ),

    path(
        'register/',
        RegisterView.as_view(),
        name='register',
    ),

    path(
        'token/',
        CustomTokenObtainPairView.as_view(),
        name='token_obtain_pair',
    ),

    path(
        'token/refresh/',
        TokenRefreshView.as_view(),
        name='token_refresh',
    ),

    path(
        'auth/google/',
        GoogleAuthView.as_view(),
        name='google_auth',
    ),

    path(
        'me/',
        CurrentUserProfileView.as_view(),
        name='current_user_profile',
    ),

    path(
        'word-lookup/',
        WordLookupView.as_view(),
        name='word_lookup',
    ),

    path(
        'popular-words/',
        PopularWordsView.as_view(),
        name='popular_words',
    ),

    path(
        'dictionary/translate-contexts/',
        BatchContextTranslateView.as_view(),
        name='batch_context_translate',
    ),

    # Fotoğraftan İngilizce metin çıkarma
    path(
        'ocr/extract/',
        PhotoOCRView.as_view(),
        name='photo_ocr_extract',
    ),

    # Mevcut doğal seslendirme ve YouTube ses kesitleri
    path(
        'audio/speak/',
        TTSAudioView.as_view(),
        name='audio_speak',
    ),

    # Mevcut TTS zaman damgası endpoint'i
    path(
        'audio/timings/',
        TTSTimingsView.as_view(),
        name='audio_timings',
    ),

    # Metin okuyucu için gerçek kelime zaman damgaları
    path(
        'audio/reader-timings/',
        ReaderTimingsView.as_view(),
        name='reader_timings',
    ),

    # SM-2 Pratik ve Sesli Dikte
    path(
        'practice/deck/',
        PracticeDeckView.as_view(),
        name='practice_deck',
    ),

    path(
        'practice/extra-set/',
        PracticeExtraSetView.as_view(),
        name='practice_extra_set',
    ),

    path(
        'practice/submit/',
        PracticeSubmitView.as_view(),
        name='practice_submit',
    ),

    path(
        'practice/abandon/',
        PracticeAbandonView.as_view(),
        name='practice_abandon',
    ),

    path(
        'practice/transcribe/',
        SpeechToTextView.as_view(),
        name='practice_transcribe',
    ),

    # ==================================================
    # UNIVERSAL VIDEO
    # Mevcut YouTube sisteminden bağımsız API
    # ==================================================

    path(
        'universal-video/',
        include('api.universal_video_urls'),
    ),
]