from datetime import timedelta

from django.contrib.admin.models import (
    LogEntry,
    ADDITION,
    CHANGE,
    DELETION,
)
from django.contrib.contenttypes.models import ContentType
from django.db import transaction
from django.db.models import Count, Sum, Avg
from django.db.models.functions import TruncDate
from django.urls import path
from django.utils import timezone

from rest_framework import serializers, generics, filters
from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework.permissions import BasePermission
from rest_framework.pagination import PageNumberPagination
from rest_framework.exceptions import PermissionDenied

from .models import (
    User,
    CEFRWord,
    PhraseEntry,
    ContextualWord,
    MediaSource,
    PracticeCard,
    FlashcardSession,
    NotionSyncLog,
    GlobalAnalyzedText,
    GlobalVideoAnalysis,
)


LEVELS = ["A1", "A2", "B1", "B2", "C1", "C2"]


# ======================================================
# ADMIN GUVENLIK SISTEMI
# ======================================================

class IsLexifyAdmin(BasePermission):

    message = "Yonetici yetkiniz bulunmuyor."

    def has_permission(self, request, view):

        user = request.user

        return bool(
            user
            and user.is_authenticated
            and user.is_active
            and user.is_superuser
        )


class AdminPagination(PageNumberPagination):

    page_size = 20
    page_size_query_param = "page_size"
    max_page_size = 100


# ======================================================
# YONETICI ISLEM GECMISI
# ======================================================

def record_action(user, obj, action, message):

    LogEntry.objects.create(
        user_id=user.pk,
        content_type=ContentType.objects.get_for_model(obj),
        object_id=str(obj.pk),
        object_repr=str(obj)[:200],
        action_flag=action,
        change_message=message,
    )


# ======================================================
# ADMIN YETKI KONTROLU
# ======================================================

class AdminAccessView(APIView):

    permission_classes = [IsLexifyAdmin]

    def get(self, request):

        return Response({
            "basarili": True,
            "is_admin": True,
            "id": request.user.id,
            "username": request.user.username,
            "email": request.user.email,
        })


# ======================================================
# DASHBOARD YARDIMCI FONKSIYONLARI
# ======================================================

def daily_counts(model, date_field):

    today = timezone.localdate()
    first_day = today - timedelta(days=6)

    rows = (
        model.objects
        .filter(**{
            f"{date_field}__date__gte": first_day,
            f"{date_field}__date__lte": today,
        })
        .annotate(day=TruncDate(date_field))
        .values("day")
        .annotate(total=Count("id"))
    )

    return {
        row["day"].isoformat(): row["total"]
        for row in rows
    }


def sum_field(model, field):

    return model.objects.aggregate(
        total=Sum(field)
    )["total"] or 0


# ======================================================
# GERCEK VERITABANI DASHBOARD
# ======================================================

class AdminDashboardView(APIView):

    permission_classes = [IsLexifyAdmin]

    def get(self, request):

        now = timezone.now()
        week_ago = now - timedelta(days=7)
        today = timezone.localdate()

        users = User.objects.all()

        level_rows = users.values(
            "current_level"
        ).annotate(total=Count("id"))

        level_map = {
            row["current_level"]: row["total"]
            for row in level_rows
        }

        cefr_distribution = [
            {
                "level": level,
                "count": level_map.get(level, 0),
            }
            for level in LEVELS
        ]

        unspecified = sum(
            count
            for level, count in level_map.items()
            if level not in LEVELS
        )

        user_days = daily_counts(
            User, "date_joined"
        )

        text_days = daily_counts(
            GlobalAnalyzedText, "created_at"
        )

        video_days = daily_counts(
            GlobalVideoAnalysis, "created_at"
        )

        weekly_activity = []

        for index in range(7):

            day = today - timedelta(days=6-index)
            key = day.isoformat()

            weekly_activity.append({
                "date": key,
                "users": user_days.get(key, 0),
                "texts": text_days.get(key, 0),
                "videos": video_days.get(key, 0),
            })

        flashcards = FlashcardSession.objects.aggregate(
            correct=Sum("correct_count"),
            incorrect=Sum("incorrect_count"),
        )

        correct = flashcards["correct"] or 0
        incorrect = flashcards["incorrect"] or 0
        attempts = correct + incorrect

        recent_users = list(
            users.order_by("-date_joined")
            .values(
                "id",
                "username",
                "current_level",
                "date_joined",
                "is_active",
            )[:5]
        )

        top_words = list(
            ContextualWord.objects
            .values("word")
            .annotate(count=Count("id"))
            .order_by("-count", "word")[:10]
        )

        media_distribution = list(
            MediaSource.objects
            .values("source_type")
            .annotate(count=Count("id"))
            .order_by("-count")
        )

        video_average = (
            GlobalVideoAnalysis.objects.aggregate(
                average=Avg("processing_seconds")
            )["average"] or 0
        )

        return Response({

            "basarili": True,

            "stats": {
                "total_users": users.count(),

                "active_users": users.filter(
                    is_active=True
                ).count(),

                "suspended_users": users.filter(
                    is_active=False
                ).count(),

                "new_users_week": users.filter(
                    date_joined__gte=week_ago
                ).count(),

                "recent_login_users": users.filter(
                    last_login__gte=week_ago
                ).count(),

                "total_words": ContextualWord.objects.count(),

                "known_words": ContextualWord.objects.filter(
                    status="known"
                ).count(),

                "learning_words": ContextualWord.objects.filter(
                    status="learning"
                ).count(),

                "dictionary_words": CEFRWord.objects.count(),

                "phrasal_verbs": PhraseEntry.objects.filter(
                    category="phrasal_verb"
                ).count(),

                "idioms": PhraseEntry.objects.filter(
                    category="idiom"
                ).count(),

                "media_sources": MediaSource.objects.count(),

                "text_analyses": GlobalAnalyzedText.objects.count(),

                "video_analyses": GlobalVideoAnalysis.objects.count(),

                "text_cache_hits": sum_field(
                    GlobalAnalyzedText, "hit_count"
                ),

                "video_cache_hits": sum_field(
                    GlobalVideoAnalysis, "hit_count"
                ),

                "practice_cards": PracticeCard.objects.count(),

                "completed_practice_cards":
                    PracticeCard.objects.filter(
                        is_completed=True
                    ).count(),

                "flashcard_sessions":
                    FlashcardSession.objects.count(),

                "flashcard_accuracy": round(
                    correct / attempts * 100, 1
                ) if attempts else 0,

                "notion_success": NotionSyncLog.objects.filter(
                    status="success"
                ).count(),

                "notion_failed": NotionSyncLog.objects.filter(
                    status="failed"
                ).count(),

                "average_video_processing_seconds":
                    round(video_average, 2),
            },

            "cefr_distribution": cefr_distribution,
            "unspecified_level_users": unspecified,
            "weekly_activity": weekly_activity,
            "recent_users": recent_users,
            "top_words": top_words,
            "media_distribution": media_distribution,
            "generated_at": now,
        })


# ======================================================
# KULLANICI YONETIMI
# ======================================================

class AdminUserSerializer(serializers.ModelSerializer):

    word_count = serializers.IntegerField(
        read_only=True
    )

    media_count = serializers.IntegerField(
        read_only=True
    )

    current_level = serializers.ChoiceField(
        choices=LEVELS,
        allow_blank=True,
        required=False,
    )

    class Meta:

        model = User

        fields = [
            "id",
            "username",
            "email",
            "current_level",
            "native_language",
            "target_language",
            "is_active",
            "is_staff",
            "is_superuser",
            "date_joined",
            "last_login",
            "word_count",
            "media_count",
        ]

        read_only_fields = [
            "id",
            "username",
            "email",
            "native_language",
            "target_language",
            "is_staff",
            "is_superuser",
            "date_joined",
            "last_login",
            "word_count",
            "media_count",
        ]


def admin_user_queryset():

    return User.objects.annotate(
        word_count=Count(
            "contextual_words",
            distinct=True,
        ),

        media_count=Count(
            "media_sources",
            distinct=True,
        ),
    )


class AdminUserListView(generics.ListAPIView):

    permission_classes = [IsLexifyAdmin]

    serializer_class = AdminUserSerializer
    pagination_class = AdminPagination

    filter_backends = [
        filters.SearchFilter,
        filters.OrderingFilter,
    ]

    search_fields = [
        "username",
        "email",
    ]

    ordering_fields = [
        "username",
        "date_joined",
        "word_count",
    ]

    ordering = ["-date_joined"]

    def get_queryset(self):

        queryset = admin_user_queryset()

        level = self.request.query_params.get("level")

        state = self.request.query_params.get("state")

        if level in LEVELS:

            queryset = queryset.filter(
                current_level=level
            )

        if state == "active":

            queryset = queryset.filter(
                is_active=True
            )

        elif state == "suspended":

            queryset = queryset.filter(
                is_active=False
            )

        return queryset


class AdminUserDetailView(
    generics.RetrieveUpdateAPIView
):

    permission_classes = [IsLexifyAdmin]
    serializer_class = AdminUserSerializer

    http_method_names = [
        "get",
        "patch",
        "head",
        "options",
    ]

    def get_queryset(self):

        return admin_user_queryset()

    @transaction.atomic
    def perform_update(self, serializer):

        target = serializer.instance

        if (
            target.pk == self.request.user.pk
            or target.is_superuser
            or target.is_staff
        ):

            raise PermissionDenied(
                "Yonetici hesaplari buradan degistirilemez."
            )

        changed_fields = list(
            serializer.validated_data.keys()
        )

        obj = serializer.save()

        record_action(
            self.request.user,
            obj,
            CHANGE,
            "Kullanici guncellendi: "
            + ", ".join(changed_fields),
        )


# ======================================================
# CEFR SOZLUK YONETIMI
# ======================================================

class AdminWordSerializer(serializers.ModelSerializer):

    class Meta:

        model = CEFRWord

        fields = [
            "id",
            "word",
            "cefr_level",
            "turkish_translation",
            "english_definition",
            "example_sentence",
        ]

        read_only_fields = ["id"]

    def validate_word(self, value):

        value = value.strip().lower()

        if not value:

            raise serializers.ValidationError(
                "Kelime bos olamaz."
            )

        queryset = CEFRWord.objects.filter(
            word__iexact=value
        )

        if self.instance:

            queryset = queryset.exclude(
                pk=self.instance.pk
            )

        if queryset.exists():

            raise serializers.ValidationError(
                "Bu kelime zaten sozlukte bulunuyor."
            )

        return value


class AdminWordListView(
    generics.ListCreateAPIView
):

    permission_classes = [IsLexifyAdmin]

    serializer_class = AdminWordSerializer
    pagination_class = AdminPagination

    filter_backends = [
        filters.SearchFilter,
    ]

    search_fields = [
        "word",
        "turkish_translation",
    ]

    def get_queryset(self):

        queryset = CEFRWord.objects.order_by(
            "word"
        )

        level = self.request.query_params.get(
            "level"
        )

        if level in LEVELS:

            queryset = queryset.filter(
                cefr_level=level
            )

        return queryset

    @transaction.atomic
    def perform_create(self, serializer):

        obj = serializer.save()

        record_action(
            self.request.user,
            obj,
            ADDITION,
            "Sozluge yeni kelime eklendi.",
        )


class AdminWordDetailView(
    generics.RetrieveUpdateDestroyAPIView
):

    permission_classes = [IsLexifyAdmin]

    serializer_class = AdminWordSerializer

    queryset = CEFRWord.objects.all()

    @transaction.atomic
    def perform_update(self, serializer):

        obj = serializer.save()

        record_action(
            self.request.user,
            obj,
            CHANGE,
            "Sozluk kelimesi guncellendi.",
        )

    @transaction.atomic
    def perform_destroy(self, instance):

        record_action(
            self.request.user,
            instance,
            DELETION,
            "Sozluk kelimesi silindi.",
        )

        instance.delete()


# ======================================================
# PHRASAL VERB VE IDIOM YONETIMI
# ======================================================

class AdminPhraseSerializer(
    serializers.ModelSerializer
):

    class Meta:

        model = PhraseEntry

        fields = [
            "id",
            "phrase",
            "category",
            "cefr_level",
            "turkish_translation",
            "english_definition",
            "example_sentence",
            "phonetic",
            "source",
        ]

        read_only_fields = [
            "id",
            "phrase",
            "category",
            "source",
        ]


class AdminPhraseListView(
    generics.ListAPIView
):

    permission_classes = [IsLexifyAdmin]

    serializer_class = AdminPhraseSerializer
    pagination_class = AdminPagination

    filter_backends = [filters.SearchFilter]

    search_fields = [
        "phrase",
        "turkish_translation",
    ]

    def get_queryset(self):

        queryset = PhraseEntry.objects.order_by(
            "phrase"
        )

        category = self.request.query_params.get(
            "category"
        )

        level = self.request.query_params.get(
            "level"
        )

        if category in [
            "phrasal_verb", "idiom"
        ]:

            queryset = queryset.filter(
                category=category
            )

        if level in LEVELS:

            queryset = queryset.filter(
                cefr_level=level
            )

        return queryset


class AdminPhraseDetailView(
    generics.RetrieveUpdateAPIView
):

    permission_classes = [IsLexifyAdmin]

    serializer_class = AdminPhraseSerializer

    queryset = PhraseEntry.objects.all()

    http_method_names = [
        "get",
        "patch",
        "head",
        "options",
    ]

    @transaction.atomic
    def perform_update(self, serializer):

        obj = serializer.save()

        record_action(
            self.request.user,
            obj,
            CHANGE,
            "Ifade bilgileri guncellendi.",
        )


# ======================================================
# ICERIK YONETIMI
# ======================================================

class AdminContentSerializer(
    serializers.ModelSerializer
):

    username = serializers.CharField(
        source="user.username",
        read_only=True,
    )

    class Meta:

        model = MediaSource

        fields = [
            "id",
            "title",
            "source_type",
            "username",
            "created_at",
            "updated_at",
        ]


class AdminContentListView(
    generics.ListAPIView
):

    permission_classes = [IsLexifyAdmin]

    serializer_class = AdminContentSerializer

    pagination_class = AdminPagination

    filter_backends = [filters.SearchFilter]

    search_fields = [
        "title",
        "user__username",
    ]

    queryset = (
        MediaSource.objects
        .select_related("user")
        .order_by("-created_at")
    )


# ======================================================
# VIDEO ONBELLEK YONETIMI
# ======================================================

class AdminVideoSerializer(
    serializers.ModelSerializer
):

    is_expired = serializers.BooleanField(
        read_only=True
    )

    class Meta:

        model = GlobalVideoAnalysis

        fields = [
            "id",
            "provider",
            "audio_language",
            "audio_language_verified",
            "transcription_model",
            "duration",
            "word_count",
            "segment_count",
            "processing_seconds",
            "hit_count",
            "is_active",
            "is_expired",
            "created_at",
            "last_accessed_at",
        ]

        read_only_fields = [
            field for field in fields
            if field != "is_active"
        ]


class AdminVideoListView(
    generics.ListAPIView
):

    permission_classes = [IsLexifyAdmin]

    serializer_class = AdminVideoSerializer
    pagination_class = AdminPagination

    filter_backends = [filters.SearchFilter]

    search_fields = [
        "provider",
        "transcription_model",
    ]

    queryset = GlobalVideoAnalysis.objects.order_by(
        "-last_accessed_at"
    )


class AdminVideoDetailView(
    generics.RetrieveUpdateAPIView
):

    permission_classes = [IsLexifyAdmin]

    serializer_class = AdminVideoSerializer

    queryset = GlobalVideoAnalysis.objects.all()

    http_method_names = [
        "get",
        "patch",
        "head",
        "options",
    ]

    @transaction.atomic
    def perform_update(self, serializer):

        obj = serializer.save()

        record_action(
            self.request.user,
            obj,
            CHANGE,
            "Video onbellek durumu guncellendi.",
        )


# ======================================================
# ADMIN ISLEM GECMISI
# ======================================================

class AdminLogSerializer(
    serializers.ModelSerializer
):

    username = serializers.CharField(
        source="user.username",
        read_only=True,
    )

    action = serializers.SerializerMethodField()

    def get_action(self, obj):

        return {
            ADDITION: "Ekleme",
            CHANGE: "Guncelleme",
            DELETION: "Silme",
        }.get(obj.action_flag, "Islem")

    class Meta:

        model = LogEntry

        fields = [
            "id",
            "username",
            "action",
            "object_repr",
            "change_message",
            "action_time",
        ]


class AdminLogListView(
    generics.ListAPIView
):

    permission_classes = [IsLexifyAdmin]

    serializer_class = AdminLogSerializer

    pagination_class = AdminPagination

    queryset = (
        LogEntry.objects
        .select_related("user")
        .order_by("-action_time")
    )


# ======================================================
# LEXIFY ADMIN API ADRESLERI
# ======================================================

urlpatterns = [

    path(
        "access/",
        AdminAccessView.as_view(),
    ),

    path(
        "dashboard/",
        AdminDashboardView.as_view(),
    ),

    path(
        "users/",
        AdminUserListView.as_view(),
    ),

    path(
        "users/<int:pk>/",
        AdminUserDetailView.as_view(),
    ),

    path(
        "words/",
        AdminWordListView.as_view(),
    ),

    path(
        "words/<int:pk>/",
        AdminWordDetailView.as_view(),
    ),

    path(
        "phrases/",
        AdminPhraseListView.as_view(),
    ),

    path(
        "phrases/<int:pk>/",
        AdminPhraseDetailView.as_view(),
    ),

    path(
        "contents/",
        AdminContentListView.as_view(),
    ),

    path(
        "videos/",
        AdminVideoListView.as_view(),
    ),

    path(
        "videos/<int:pk>/",
        AdminVideoDetailView.as_view(),
    ),

    path(
        "logs/",
        AdminLogListView.as_view(),
    ),
]