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
        identifier = (attrs.get(self.username_field) or '').strip()
        if '@' in identifier:
            matched_user = User.objects.filter(email__iexact=identifier).first()
            if matched_user:
                attrs[self.username_field] = matched_user.username
        else:
            matched_user = User.objects.filter(username__iexact=identifier).first()
            if matched_user:
                attrs[self.username_field] = matched_user.username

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
    password = serializers.CharField(write_only=True, required=True)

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

    def create(self, validated_data):
        password = validated_data.pop('password')
        user = User(**validated_data)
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