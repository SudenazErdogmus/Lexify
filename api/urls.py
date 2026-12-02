from django.urls import path, include
from rest_framework.routers import DefaultRouter
from rest_framework_simplejwt.views import TokenRefreshView

from . import views as existing_views

from .views import (
    CustomTokenObtainPairView,
    GoogleAuthView,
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

from .account_views import (
    ChangePasswordView,
    SecureCurrentUserProfileView,
)

from .weekly_admin_views import WeeklyAdminReportView

from .library_views import (
    PersonalLibraryView,
    AdminLibraryContentsView,
)

from .paytak_views import (
    PaytakTasksView,
    PaytakPhotoOCRView,
    PaytakMediaSourceViewSet,
    PaytakUniversalVideoAnalyzeView,
)

from .paytak_game_views import (
    PaytakGameSessionView,
    PaytakGameWalletView,
)

from .paytak_game_rewards import (
    PaytakGameRewardView,
)


TTSTimingsView = getattr(
    existing_views,
    "TTSTimingsView",
    ReaderTimingsView,
)


router = DefaultRouter()

router.register(r"users", UserViewSet)
router.register(r"media-sources", MediaSourceViewSet)
router.register(r"contextual-words", ContextualWordViewSet)
router.register(r"notion-sync-logs", NotionSyncLogViewSet)
router.register(r"flashcard-sessions", FlashcardSessionViewSet)


urlpatterns = [

    # PAYTAKWORLD

    path(
        "paytak/tasks/",
        PaytakTasksView.as_view(),
        name="paytak-tasks",
    ),

    path(
        "paytak/game/session/",
        PaytakGameSessionView.as_view(),
        name="paytak-game-session",
    ),

    path(
        "paytak/game/wallet/",
        PaytakGameWalletView.as_view(),
        name="paytak-game-wallet",
    ),

    path(
        "paytak/game/rewards/",
        PaytakGameRewardView.as_view(),
        name="paytak-game-rewards",
    ),

    path(
        "ocr/extract/",
        PaytakPhotoOCRView.as_view(),
    ),

    path(
        "media-sources/process_url/",
        PaytakMediaSourceViewSet.as_view({
            "post": "process_url",
        }),
    ),

    path(
        "universal-video/analyze/",
        PaytakUniversalVideoAnalyzeView.as_view(),
    ),

    # ADMIN PANEL

    path(
        "admin-panel/",
        include("api.admin_views"),
    ),

    # ACCOUNT SECURITY

    path(
        "account/change-password/",
        ChangePasswordView.as_view(),
        name="account_change_password",
    ),

    # EXISTING API

    path("", include(router.urls)),

    path(
        "register/",
        RegisterView.as_view(),
        name="register",
    ),

    path(
        "token/",
        CustomTokenObtainPairView.as_view(),
        name="token_obtain_pair",
    ),

    path(
        "token/refresh/",
        TokenRefreshView.as_view(),
        name="token_refresh",
    ),

    path(
        "auth/google/",
        GoogleAuthView.as_view(),
        name="google_auth",
    ),

    path(
        "me/",
        SecureCurrentUserProfileView.as_view(),
        name="current_user_profile",
    ),

    path(
        "word-lookup/",
        WordLookupView.as_view(),
        name="word_lookup",
    ),

    path(
        "popular-words/",
        PopularWordsView.as_view(),
        name="popular_words",
    ),

    path(
        "dictionary/translate-contexts/",
        BatchContextTranslateView.as_view(),
        name="batch_context_translate",
    ),

    # OCR

    path(
        "ocr/extract/",
        PhotoOCRView.as_view(),
        name="photo_ocr_extract",
    ),

    # AUDIO

    path(
        "audio/speak/",
        TTSAudioView.as_view(),
        name="audio_speak",
    ),

    path(
        "audio/timings/",
        TTSTimingsView.as_view(),
        name="audio_timings",
    ),

    path(
        "audio/reader-timings/",
        ReaderTimingsView.as_view(),
        name="reader_timings",
    ),

    # PRACTICE

    path(
        "practice/deck/",
        PracticeDeckView.as_view(),
        name="practice_deck",
    ),

    path(
        "practice/extra-set/",
        PracticeExtraSetView.as_view(),
        name="practice_extra_set",
    ),

    path(
        "practice/submit/",
        PracticeSubmitView.as_view(),
        name="practice_submit",
    ),

    path(
        "practice/abandon/",
        PracticeAbandonView.as_view(),
        name="practice_abandon",
    ),

    path(
        "practice/transcribe/",
        SpeechToTextView.as_view(),
        name="practice_transcribe",
    ),

    # UNIVERSAL VIDEO

    path(
        "universal-video/",
        include("api.universal_video_urls"),
    ),

    # WEEKLY ADMIN REPORT

    path(
        "admin-panel/weekly/",
        WeeklyAdminReportView.as_view(),
        name="admin-weekly-report",
    ),

    # PERSONAL LIBRARY

    path(
        "library/",
        PersonalLibraryView.as_view(),
        name="personal-library",
    ),

    path(
        "admin-panel/library-contents/",
        AdminLibraryContentsView.as_view(),
        name="admin-library-contents",
    ),
]