from django.urls import path

from .universal_video_views import (
    UniversalVideoStatusView,
    UniversalVideoDetectView,
    UniversalVideoProbeView,
    UniversalVideoAnalyzeView,
    UniversalVideoSubtitleView,
)


app_name = "universal_video"


urlpatterns = [

    path(
        "status/",
        UniversalVideoStatusView.as_view(),
        name="status",
    ),

    path(
        "detect/",
        UniversalVideoDetectView.as_view(),
        name="detect",
    ),

    path(
        "probe/",
        UniversalVideoProbeView.as_view(),
        name="probe",
    ),

    path(
        "analyze/",
        UniversalVideoAnalyzeView.as_view(),
        name="analyze",
    ),

    path(
        "subtitles/",
        UniversalVideoSubtitleView.as_view(),
        name="subtitles",
    ),

]