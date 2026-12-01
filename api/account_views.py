from django.contrib.auth import password_validation
from django.core.exceptions import ValidationError
from django.db import transaction

from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework.permissions import IsAuthenticated
from rest_framework import status

from rest_framework_simplejwt.tokens import RefreshToken

from .models import User
from .views import CurrentUserProfileView


# ==================================================
# GUVENLI PROFIL API
# ==================================================

class SecureCurrentUserProfileView(CurrentUserProfileView):

    permission_classes = [IsAuthenticated]

    ALLOWED_PROFILE_FIELDS = {
        "first_name",
        "last_name",
        "username",
        "email",
        "current_level",
    }

    def patch(self, request):

        if "new_password" in request.data:
            return Response(
                {
                    "hata": (
                        "Şifreni değiştirmek için "
                        "Hesap Güvenliği bölümünü kullan."
                    )
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        invalid_fields = (
            set(request.data.keys())
            - self.ALLOWED_PROFILE_FIELDS
        )

        if invalid_fields:
            return Response(
                {
                    "hata": (
                        "Bu alanların değiştirilmesine "
                        "izin verilmiyor."
                    )
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        for field in request.data:

            if not isinstance(request.data[field], str):
                return Response(
                    {"hata": "Geçersiz profil bilgisi."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

        return super().patch(request)


# ==================================================
# GUVENLI SIFRE DEGISTIRME
# ==================================================

class ChangePasswordView(APIView):

    permission_classes = [IsAuthenticated]

    @transaction.atomic
    def post(self, request):

        current_password = request.data.get(
            "current_password", ""
        )

        new_password = request.data.get(
            "new_password", ""
        )

        confirm_password = request.data.get(
            "confirm_password", ""
        )

        if not all(
            isinstance(value, str)
            for value in [
                current_password,
                new_password,
                confirm_password,
            ]
        ):
            return Response(
                {"hata": "Geçersiz şifre bilgileri."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if any(
            len(value) > 4096
            for value in [
                current_password,
                new_password,
                confirm_password,
            ]
        ):
            return Response(
                {"hata": "Şifre çok uzun."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        user = User.objects.select_for_update().get(
            pk=request.user.pk
        )

        if not user.is_active:
            return Response(
                {"hata": "Hesabınız etkin değil."},
                status=status.HTTP_403_FORBIDDEN,
            )

        if not user.check_password(current_password):
            return Response(
                {"hata": "Mevcut şifren hatalı."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if len(new_password) < 8:
            return Response(
                {
                    "hata": (
                        "Yeni şifren en az "
                        "8 karakter olmalıdır."
                    )
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        if new_password != confirm_password:
            return Response(
                {
                    "hata": (
                        "Yeni şifreler birbiriyle "
                        "uyuşmuyor."
                    )
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        if current_password == new_password:
            return Response(
                {
                    "hata": (
                        "Yeni şifren mevcut şifrenden "
                        "farklı olmalıdır."
                    )
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:

            password_validation.validate_password(
                new_password,
                user=user,
            )

        except ValidationError as exc:

            return Response(
                {"hata": " ".join(exc.messages)},
                status=status.HTTP_400_BAD_REQUEST,
            )

        user.set_password(new_password)

        user.save(
            update_fields=["password"]
        )

        refresh = RefreshToken.for_user(user)

        return Response({
            "success": True,
            "message": "Şifren başarıyla güncellendi.",
            "access": str(refresh.access_token),
            "refresh": str(refresh),
        })