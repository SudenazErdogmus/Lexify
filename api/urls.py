from django.urls import path, include
from rest_framework.routers import DefaultRouter
from rest_framework_simplejwt.views import TokenRefreshView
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
    TTSTimingsView,
)

router = DefaultRouter()
router.register(r'users', UserViewSet)
router.register(r'media-sources', MediaSourceViewSet)
router.register(r'contextual-words', ContextualWordViewSet)
router.register(r'notion-sync-logs', NotionSyncLogViewSet)
router.register(r'flashcard-sessions', FlashcardSessionViewSet)

urlpatterns = [
    path('', include(router.urls)),
    path('register/', RegisterView.as_view(), name='register'),
    path('token/', CustomTokenObtainPairView.as_view(), name='token_obtain_pair'),
    path('token/refresh/', TokenRefreshView.as_view(), name='token_refresh'),
    path('auth/google/', GoogleAuthView.as_view(), name='google_auth'),
    path('me/', CurrentUserProfileView.as_view(), name='current_user_profile'),
    path('word-lookup/', WordLookupView.as_view(), name='word_lookup'),
    path('popular-words/', PopularWordsView.as_view(), name='popular_words'),
    path('dictionary/translate-contexts/', BatchContextTranslateView.as_view(), name='batch_context_translate'),
    # Doğal Seslendirme, Sesli Kitap Zaman Damgaları & YouTube Ses Kesiti
    path('audio/speak/', TTSAudioView.as_view(), name='audio_speak'),
    path('audio/timings/', TTSTimingsView.as_view(), name='audio_timings'),
    # SM-2 Pratik & Sesli Dikte
    path('practice/deck/', PracticeDeckView.as_view(), name='practice_deck'),
    path('practice/extra-set/', PracticeExtraSetView.as_view(), name='practice_extra_set'),
    path('practice/submit/', PracticeSubmitView.as_view(), name='practice_submit'),
    path('practice/abandon/', PracticeAbandonView.as_view(), name='practice_abandon'),
    path('practice/transcribe/', SpeechToTextView.as_view(), name='practice_transcribe'),
]