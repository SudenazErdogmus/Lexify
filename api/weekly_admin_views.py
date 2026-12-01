from datetime import timedelta

from django.db.models import Count, F, Value, CharField
from django.db.models.functions import Lower, Trim, Coalesce, NullIf
from django.utils import timezone
from rest_framework.permissions import BasePermission
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import ContextualWord, GlobalAnalyzedText, GlobalVideoAnalysis


class IsActiveSuperuser(BasePermission):
    def has_permission(self, request, view):
        user = request.user
        return bool(user and user.is_authenticated and user.is_active and user.is_superuser)


class WeeklyAdminReportView(APIView):
    permission_classes = [IsActiveSuperuser]

    def get(self, request):
        now = timezone.now()
        start = now - timedelta(days=7)
        period = {"created_at__gte": start, "created_at__lte": now}
        words = ContextualWord.objects.filter(**period)
        ranked = (
            words.annotate(
                normalized_word=Lower(Trim(F("word"))),
                normalized_category=Coalesce(
                    NullIf(F("category"), Value("")),
                    Value("word"),
                    output_field=CharField(),
                ),
            )
            .exclude(normalized_word="")
            .values("normalized_word", "normalized_category")
            .annotate(count=Count("pk"))
            .order_by("-count", "normalized_word", "normalized_category")[:10]
        )
        return Response({
            "period_start": start.isoformat(),
            "period_end": now.isoformat(),
            "total_added": words.count(),
            "contributing_users": words.values("user_id").distinct().count(),
            "text_cache_records": GlobalAnalyzedText.objects.filter(**period).count(),
            "video_cache_records": GlobalVideoAnalysis.objects.filter(**period).count(),
            "top_items": [
                {"word": item["normalized_word"], "category": item["normalized_category"], "count": item["count"]}
                for item in ranked
            ],
        })
