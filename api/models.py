import hashlib
from datetime import timedelta
from django.db import models
from django.contrib.auth.models import AbstractUser
from django.conf import settings
from django.utils import timezone


class User(AbstractUser):
    email = models.EmailField(unique=True)
    native_language = models.CharField(max_length=50, blank=True)
    target_language = models.CharField(max_length=50, blank=True)
    current_level = models.CharField(max_length=10, blank=True, default='')
    notion_api_key = models.CharField(max_length=255, blank=True)
    notion_database_id = models.CharField(max_length=255, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return self.username


class MediaSource(models.Model):
    SOURCE_TYPES = [
        ('article', 'Article'),
        ('book', 'Book'),
        ('paper', 'Academic Paper'),
        ('web', 'Web Page'),
        ('other', 'Other'),
    ]

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='media_sources'
    )
    title = models.CharField(max_length=255)
    source_type = models.CharField(
        max_length=20,
        choices=SOURCE_TYPES,
        default='article'
    )
    url = models.URLField(blank=True)
    content = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return self.title


class ContextualWord(models.Model):
    STATUS_CHOICES = [
        ('new', 'New'),
        ('learning', 'Learning'),
        ('known', 'Known'),
    ]

    CATEGORY_CHOICES = [
        ('word', 'Word'),
        ('phrasal_verb', 'Phrasal Verb'),
        ('idiom', 'Idiom'),
    ]

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='contextual_words'
    )
    media_source = models.ForeignKey(
        MediaSource,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='contextual_words'
    )
    word = models.CharField(max_length=255)
    lemma = models.CharField(max_length=255, blank=True)
    category = models.CharField(
        max_length=20,
        choices=CATEGORY_CHOICES,
        default='word',
        blank=True
    )
    context_sentence = models.TextField(blank=True, null=True)
    context_translation = models.TextField(blank=True, null=True)
    source_video_id = models.CharField(
        max_length=32,
        blank=True,
        default=''
    )
    clip_start = models.FloatField(null=True, blank=True)
    clip_end = models.FloatField(null=True, blank=True)
    definition = models.TextField(blank=True)
    translation = models.CharField(max_length=255, blank=True)
    status = models.CharField(
        max_length=20,
        choices=STATUS_CHOICES,
        default='new'
    )
    notion_page_id = models.CharField(max_length=255, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    cefr_level = models.CharField(
        max_length=10,
        default='B2',
        blank=True
    )

    # SM-2 Aralıklı Tekrar Alanları
    repetitions = models.PositiveIntegerField(default=0)
    easiness_factor = models.FloatField(default=2.5)
    interval_days = models.PositiveIntegerField(default=1)
    lapse_count = models.PositiveIntegerField(default=0)
    next_review_at = models.DateTimeField(
        default=timezone.now,
        db_index=True
    )
    last_reviewed_at = models.DateTimeField(
        null=True,
        blank=True
    )

    def priority_score(self) -> float:
        """
        Özelleştirilmiş sınav öncelik skoru:
        P(w) = 2.0 * Gecikme(w)
               + 1.5 * ((e + 1) / (n + 1))
               + 1.0 * (2.5 - EF)
        """
        now = timezone.now()

        if self.next_review_at and now > self.next_review_at:
            overdue_days = (
                now - self.next_review_at
            ).total_seconds() / 86400.0

            delay_ratio = overdue_days / max(1, self.interval_days)
        else:
            delay_ratio = 0.0

        error_pressure = (
            self.lapse_count + 1
        ) / (
            self.repetitions + 1
        )

        difficulty_pressure = max(
            0.0,
            2.5 - self.easiness_factor
        )

        return round(
            2.0 * delay_ratio
            + 1.5 * error_pressure
            + 1.0 * difficulty_pressure,
            4
        )

    def apply_sm2(self, quality: int):
        """
        Nesnel performans skoru q (0-5) ile
        SM-2 güncellemesi yapar.
        """
        q = max(0, min(5, int(quality)))

        if q >= 3:
            if self.repetitions == 0:
                self.interval_days = 1
            elif self.repetitions == 1:
                self.interval_days = 6
            else:
                self.interval_days = max(
                    1,
                    round(
                        self.interval_days
                        * self.easiness_factor
                    )
                )

            self.repetitions += 1
        else:
            self.repetitions = 0
            self.interval_days = 1
            self.lapse_count += 1

        new_ef = self.easiness_factor + (
            0.1 - (5 - q) * (
                0.08 + (5 - q) * 0.02
            )
        )

        self.easiness_factor = round(
            max(1.3, new_ef),
            3
        )

        now = timezone.now()

        self.last_reviewed_at = now
        self.next_review_at = now + timedelta(
            days=self.interval_days
        )

        if self.repetitions >= 3 and self.easiness_factor >= 2.2:
            self.status = 'known'
        elif self.repetitions >= 1:
            self.status = 'learning'
        else:
            self.status = 'new'

        self.save(
            update_fields=[
                'repetitions',
                'easiness_factor',
                'interval_days',
                'lapse_count',
                'last_reviewed_at',
                'next_review_at',
                'status',
            ]
        )

    def __str__(self):
        return self.word


class PracticeCard(models.Model):
    """
    Arka planda Ollama ile üretilen,
    daha önce görülmemiş boşluk doldurma sınav kartları.
    """

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='practice_cards'
    )
    contextual_word = models.ForeignKey(
        ContextualWord,
        on_delete=models.CASCADE,
        related_name='practice_cards'
    )
    sentence_with_blank = models.TextField()
    full_sentence = models.TextField()
    expected_answer = models.CharField(max_length=100)
    turkish_hint = models.TextField(blank=True, default='')
    is_completed = models.BooleanField(
        default=False,
        db_index=True
    )
    quality_score = models.PositiveSmallIntegerField(
        null=True,
        blank=True
    )
    created_at = models.DateTimeField(auto_now_add=True)
    completed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ['is_completed', '-created_at']

    def __str__(self):
        state = "Tamamlandı" if self.is_completed else "Hazır"
        return f"{self.contextual_word.word} [{state}]"


class NotionSyncLog(models.Model):
    STATUS_CHOICES = [
        ('success', 'Success'),
        ('failed', 'Failed'),
        ('partial', 'Partial'),
    ]

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='notion_sync_logs'
    )
    status = models.CharField(
        max_length=20,
        choices=STATUS_CHOICES
    )
    message = models.TextField(blank=True)
    items_synced = models.PositiveIntegerField(default=0)
    started_at = models.DateTimeField(auto_now_add=True)
    finished_at = models.DateTimeField(null=True, blank=True)

    def __str__(self):
        return (
            f"{self.user.username} - "
            f"{self.status} - {self.started_at}"
        )


class FlashcardSession(models.Model):
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='flashcard_sessions'
    )
    contextual_word = models.ForeignKey(
        ContextualWord,
        on_delete=models.CASCADE,
        related_name='flashcard_sessions'
    )
    correct_count = models.PositiveIntegerField(default=0)
    incorrect_count = models.PositiveIntegerField(default=0)
    total_cards = models.PositiveIntegerField(default=0)
    duration_seconds = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return (
            f"{self.user.username} - "
            f"{self.contextual_word.word} - "
            f"{self.created_at}"
        )


class CEFRWord(models.Model):
    LEVEL_CHOICES = [
        ('A1', 'A1'),
        ('A2', 'A2'),
        ('B1', 'B1'),
        ('B2', 'B2'),
        ('C1', 'C1'),
        ('C2', 'C2'),
    ]

    word = models.CharField(
        max_length=100,
        unique=True,
        db_index=True
    )
    cefr_level = models.CharField(
        max_length=5,
        choices=LEVEL_CHOICES,
        db_index=True
    )
    turkish_translation = models.CharField(
        max_length=255,
        blank=True,
        default=''
    )
    english_definition = models.TextField(
        blank=True,
        default=''
    )
    example_sentence = models.TextField(
        blank=True,
        default=''
    )

    def __str__(self):
        return f"{self.word} ({self.cefr_level})"


class PhraseEntry(models.Model):
    """
    Lexify genel Phrasal Verb ve Idiom kütüphanesi.

    Kullanıcılardan bağımsızdır.
    Türkçe çeviriler ilk analizden sonra kalıcı olarak saklanır.
    """

    CATEGORY_CHOICES = [
        ('phrasal_verb', 'Phrasal Verb'),
        ('idiom', 'Idiom'),
    ]

    LEVEL_CHOICES = [
        ('A2', 'A2'),
        ('B1', 'B1'),
        ('B2', 'B2'),
        ('C1', 'C1'),
        ('C2', 'C2'),
    ]

    SOURCE_CHOICES = [
        ('wordnet', 'Princeton WordNet'),
        ('curated', 'Lexify Curated Dictionary'),
        ('external', 'External Dictionary'),
    ]

    SEPARABILITY_CHOICES = [
        ('unknown', 'Unknown'),
        ('yes', 'Separable'),
        ('no', 'Inseparable'),
    ]

    phrase = models.CharField(
        max_length=255,
        unique=True,
        db_index=True
    )

    category = models.CharField(
        max_length=20,
        choices=CATEGORY_CHOICES,
        db_index=True
    )

    cefr_level = models.CharField(
        max_length=5,
        choices=LEVEL_CHOICES,
        default='B2',
        db_index=True
    )

    turkish_translation = models.CharField(
        max_length=255,
        blank=True,
        default=''
    )

    english_definition = models.TextField(
        blank=True,
        default=''
    )

    phonetic = models.CharField(
        max_length=255,
        blank=True,
        default=''
    )

    example_sentence = models.TextField(
        blank=True,
        default=''
    )

    first_word = models.CharField(
        max_length=100,
        blank=True,
        default='',
        db_index=True
    )

    word_count = models.PositiveSmallIntegerField(default=2)

    is_verb_led = models.BooleanField(default=False)

    separability = models.CharField(
        max_length=10,
        choices=SEPARABILITY_CHOICES,
        default='unknown'
    )

    source = models.CharField(
        max_length=20,
        choices=SOURCE_CHOICES,
        default='wordnet'
    )

    level_is_estimated = models.BooleanField(default=True)

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['phrase']

        indexes = [
            models.Index(
                fields=['category', 'cefr_level'],
                name='phrase_cat_level_idx'
            ),
            models.Index(
                fields=['first_word', 'word_count'],
                name='phrase_first_count_idx'
            ),
        ]

    @staticmethod
    def normalize_phrase(value: str) -> str:
        value = (value or "").replace("_", " ")
        value = value.replace("’", "'").replace("‘", "'")
        return " ".join(value.lower().strip().split())

    def save(self, *args, **kwargs):
        self.phrase = self.normalize_phrase(self.phrase)

        parts = self.phrase.split()

        self.first_word = parts[0] if parts else ''
        self.word_count = len(parts)

        update_fields = kwargs.get('update_fields')

        if update_fields is not None and 'phrase' in update_fields:
            kwargs['update_fields'] = set(update_fields) | {
                'first_word',
                'word_count',
            }

        super().save(*args, **kwargs)

    def __str__(self):
        return (
            f"{self.phrase} "
            f"({self.category} - {self.cefr_level})"
        )


class GlobalAnalyzedText(models.Model):
    content_hash = models.CharField(
        max_length=64,
        unique=True,
        db_index=True
    )
    source_url = models.URLField(
        max_length=500,
        blank=True,
        null=True
    )
    original_text = models.TextField()
    analyzed_words = models.JSONField(default=list)
    hit_count = models.PositiveIntegerField(default=1)
    created_at = models.DateTimeField(auto_now_add=True)

    @staticmethod
    def generate_hash(text: str) -> str:
        normalized = " ".join(
            text.strip().split()
        ).lower()

        return hashlib.sha256(
            normalized.encode("utf-8")
        ).hexdigest()

    def __str__(self):
        return (
            f"{self.content_hash[:10]}... "
            f"(Hits: {self.hit_count})"
        )