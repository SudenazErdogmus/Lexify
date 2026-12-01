from django.contrib.auth import password_validation
from django.core.exceptions import ValidationError

from rest_framework import serializers
from rest_framework_simplejwt.serializers import TokenObtainPairSerializer

from .models import (
    User,
    MediaSource,
    ContextualWord,
    NotionSyncLog,
    FlashcardSession,
)


class EmailOrUsernameTokenObtainPairSerializer(TokenObtainPairSerializer):
    """
    Kullanıcı adı VEYA e-posta adresi ile giriş yapılmasını sağlar
    ve yanıt içinde temel profil bilgilerini döner.
    """

    def validate(self, attrs):

        identifier = (
            attrs.get(self.username_field) or ''
        ).strip()

        if '@' in identifier:

            matched_user = User.objects.filter(
                email__iexact=identifier
            ).first()

            if matched_user:
                attrs[self.username_field] = (
                    matched_user.username
                )

        else:

            matched_user = User.objects.filter(
                username__iexact=identifier
            ).first()

            if matched_user:
                attrs[self.username_field] = (
                    matched_user.username
                )

        data = super().validate(attrs)

        data['user'] = {
            'id': self.user.id,
            'username': self.user.username,
            'email': self.user.email,
            'first_name': self.user.first_name or '',
            'last_name': self.user.last_name or '',
            'current_level': self.user.current_level or '',
        }

        return data


class UserSerializer(serializers.ModelSerializer):

    password = serializers.CharField(
        write_only=True,
        required=True,
        trim_whitespace=False,
        max_length=4096,
    )

    class Meta:

        model = User

        fields = [
            'id',
            'username',
            'email',
            'first_name',
            'last_name',
            'password',
            'native_language',
            'target_language',
            'current_level',
        ]

        read_only_fields = ['id']

    def validate_username(self, value):

        value = value.strip()

        if not value:
            raise serializers.ValidationError(
                'Kullanıcı adı boş olamaz.'
            )

        if '@' in value:
            raise serializers.ValidationError(
                'Kullanıcı adı @ karakteri içeremez.'
            )

        queryset = User.objects.filter(
            username__iexact=value
        )

        if self.instance:
            queryset = queryset.exclude(
                pk=self.instance.pk
            )

        if queryset.exists():
            raise serializers.ValidationError(
                'Bu kullanıcı adı zaten kullanılıyor.'
            )

        return value

    def validate_email(self, value):

        value = value.strip().lower()

        if not value:
            raise serializers.ValidationError(
                'E-posta adresi zorunludur.'
            )

        queryset = User.objects.filter(
            email__iexact=value
        )

        if self.instance:
            queryset = queryset.exclude(
                pk=self.instance.pk
            )

        if queryset.exists():
            raise serializers.ValidationError(
                'Bu e-posta adresi zaten kullanılıyor.'
            )

        return value

    def validate(self, attrs):

        forbidden_fields = {
            'is_staff',
            'is_superuser',
            'is_active',
            'groups',
            'user_permissions',
            'new_password',
        }

        if forbidden_fields.intersection(
            self.initial_data.keys()
        ):
            raise serializers.ValidationError({
                'detail':
                    'Bu alanların değiştirilmesine izin verilmiyor.'
            })

        if self.instance and 'password' in attrs:
            raise serializers.ValidationError({
                'password':
                    'Şifreni değiştirmek için Hesap Güvenliği bölümünü kullan.'
            })

        if self.instance is None:

            password = attrs.get('password', '')

            if len(password) < 8:
                raise serializers.ValidationError({
                    'password':
                        'Şifre en az 8 karakter olmalıdır.'
                })

            candidate = User(
                username=attrs.get('username', ''),
                email=attrs.get('email', ''),
                first_name=attrs.get('first_name', ''),
                last_name=attrs.get('last_name', ''),
            )

            try:
                password_validation.validate_password(
                    password,
                    user=candidate,
                )

            except ValidationError as exc:
                raise serializers.ValidationError({
                    'password': exc.messages
                })

        return attrs

    def create(self, validated_data):

        password = validated_data.pop('password')

        user = User(**validated_data)

        user.is_staff = False
        user.is_superuser = False
        user.set_password(password)
        user.save()

        return user


class MediaSourceSerializer(serializers.ModelSerializer):

    class Meta:

        model = MediaSource

        fields = [
            'id',
            'user',
            'title',
            'source_type',
            'url',
            'content',
            'created_at',
        ]

        read_only_fields = ['user', 'created_at']


class ContextualWordSerializer(serializers.ModelSerializer):

    class Meta:

        model = ContextualWord

        fields = [
            'id',
            'user',
            'media_source',
            'word',
            'category',
            'cefr_level',
            'translation',
            'definition',
            'context_sentence',
            'context_translation',
            'source_video_id',
            'clip_start',
            'clip_end',
            'status',
            'repetitions',
            'interval_days',
            'easiness_factor',
            'lapse_count',
            'last_reviewed_at',
            'next_review_at',
            'created_at',
        ]

        read_only_fields = ['user', 'created_at']

    def validate_media_source(self, value):

        request = self.context.get('request')

        if (
            value is not None
            and request is not None
            and value.user_id != request.user.id
        ):
            raise serializers.ValidationError(
                'Başka bir kullanıcının içeriğine erişilemez.'
            )

        return value


class NotionSyncLogSerializer(serializers.ModelSerializer):

    class Meta:

        model = NotionSyncLog

        fields = [
            'id',
            'user',
            'status',
            'message',
            'items_synced',
            'started_at',
            'finished_at',
        ]

        read_only_fields = ['user', 'started_at']


class FlashcardSessionSerializer(serializers.ModelSerializer):

    class Meta:

        model = FlashcardSession

        fields = [
            'id',
            'user',
            'contextual_word',
            'correct_count',
            'incorrect_count',
            'total_cards',
            'duration_seconds',
            'created_at',
        ]

        read_only_fields = ['user', 'created_at']

    def validate_contextual_word(self, value):

        request = self.context.get('request')

        if (
            value is not None
            and request is not None
            and value.user_id != request.user.id
        ):
            raise serializers.ValidationError(
                'Başka bir kullanıcının kelimesine erişilemez.'
            )

        return value