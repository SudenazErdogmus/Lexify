import hashlib
import logging
import random
import re
from datetime import datetime, time, timedelta
from zoneinfo import ZoneInfo

from django.core import signing
from django.db import transaction
from django.db.models.functions import Lower, Trim
from django.utils import timezone
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import (
    ContextualWord, PracticeCard, PaytakWallet,
    PaytakDailyTask, PaytakGoldTransaction,
)
from .views import MediaSourceViewSet
from .reader_views import PhotoOCRView
from .universal_video_views import UniversalVideoAnalyzeView

logger = logging.getLogger(__name__)
ISTANBUL = ZoneInfo('Europe/Istanbul')
OCR_SALT = 'paytak-image-analysis-v1'
TASKS = {
    'login': ("Bugün Lexify'a giriş yap", 1, 5),
    'text': ('1 metin analiz et', 1, 5),
    'image': ('1 görsel analiz et', 1, 5),
    'video': ('1 video analiz et', 1, 10),
    'words': ('5 yeni kelime veya ifade kaydet', 5, 5),
    'cards': ('10 Flashcard tamamla', 10, 5),
}
POOL = ('text', 'image', 'video', 'words', 'cards')


def today():
    return timezone.localdate(timezone=ISTANBUL)


def eligible(user):
    return bool(user and user.is_authenticated and user.is_active and not user.is_superuser and not user.is_staff)


def digest(text):
    return hashlib.sha256(' '.join(str(text).split()).encode('utf-8')).hexdigest()


def locked_wallet(user):
    wallet, _ = PaytakWallet.objects.get_or_create(user=user)
    return PaytakWallet.objects.select_for_update().get(pk=wallet.pk)


def ensure_tasks(user, day):
    seed = int(hashlib.sha256(f'{user.pk}:{day.isoformat()}:v1'.encode()).hexdigest(), 16)
    keys = ['login', *random.Random(seed).sample(POOL, 3)]
    for key in keys:
        _, target, reward = TASKS[key]
        PaytakDailyTask.objects.get_or_create(
            user=user, day=day, task_key=key,
            defaults={'target': target, 'reward': reward},
        )
    return list(PaytakDailyTask.objects.select_for_update().filter(user=user, day=day).order_by('id'))


def grant(wallet, reference, amount, reason):
    _, created = PaytakGoldTransaction.objects.get_or_create(
        user=wallet.user, reference=reference,
        defaults={'amount': amount, 'reason': reason},
    )
    if created:
        wallet.gold += amount
        wallet.save(update_fields=['gold', 'updated_at'])
    return created


def apply_progress(wallet, task, value):
    if task.completed:
        return
    task.progress = max(task.progress, min(task.target, int(value)))
    if task.progress >= task.target:
        grant(wallet, f'daily:{task.day.isoformat()}:{task.task_key}', task.reward, task.task_key)
        task.completed = True
    task.save(update_fields=['progress', 'completed'])


def streak_count(user, day):
    dates = set(PaytakDailyTask.objects.filter(
        user=user, task_key='login', completed=True, day__lte=day,
    ).values_list('day', flat=True))
    cursor = day if day in dates else day - timedelta(days=1)
    count = 0
    while cursor in dates:
        count += 1
        cursor -= timedelta(days=1)
    return count


def refresh_database_progress(wallet, tasks, day):
    user = wallet.user
    for task in tasks:
        if task.completed:
            continue
        if task.task_key == 'words':
            start = datetime.combine(day, time.min, tzinfo=ISTANBUL)
            end = start + timedelta(days=1)
            count = ContextualWord.objects.filter(user=user, created_at__gte=start, created_at__lt=end).annotate(
                normalized=Lower(Trim('word')),
            ).exclude(normalized='').values('normalized').distinct().count()
            apply_progress(wallet, task, count)
        elif task.task_key == 'cards':
            start = datetime.combine(day, time.min, tzinfo=ISTANBUL)
            end = start + timedelta(days=1)
            count = PracticeCard.objects.filter(user=user, is_completed=True, completed_at__gte=start, completed_at__lt=end).count()
            apply_progress(wallet, task, count)


@transaction.atomic
def record_success(user, task_key):
    if not eligible(user):
        return
    day = today()
    wallet = locked_wallet(user)
    tasks = ensure_tasks(user, day)
    for task in tasks:
        if task.task_key == task_key:
            apply_progress(wallet, task, task.target)
    refresh_database_progress(wallet, tasks, day)


def safe_record(user, key):
    try:
        record_success(user, key)
    except Exception:
        # A failed reward write must not break a successful learning operation.
        logger.exception('Paytak reward write failed for %s', key)


class PaytakTasksView(APIView):
    permission_classes = [IsAuthenticated]

    @transaction.atomic
    def post(self, request):
        if not eligible(request.user):
            return Response({'detail': 'Oyuncu hesabı gerekli.'}, status=403)
        day = today()
        wallet = locked_wallet(request.user)
        tasks = ensure_tasks(request.user, day)
        for task in tasks:
            if task.task_key == 'login':
                apply_progress(wallet, task, 1)
        refresh_database_progress(wallet, tasks, day)
        streak = streak_count(request.user, day)
        if streak and streak % 7 == 0:
            grant(wallet, f'streak:{day.isoformat()}', 10, 'weekly_streak')
        earned = sum(wallet.user.paytak_transactions.filter(
            reference__startswith=f'daily:{day.isoformat()}:', amount__gt=0,
        ).values_list('amount', flat=True))
        earned += sum(wallet.user.paytak_transactions.filter(
            reference=f'streak:{day.isoformat()}', amount__gt=0,
        ).values_list('amount', flat=True))
        return Response({
            'gold': wallet.gold,
            'day': day.isoformat(),
            'streak': streak,
            'streak_target': 7,
            'streak_reward': 10,
            'earned_today': earned,
            'tasks': [
                {'key': t.task_key, 'title': TASKS[t.task_key][0], 'target': t.target,
                 'progress': t.progress, 'reward': t.reward, 'completed': t.completed}
                for t in tasks if t.task_key in TASKS
            ],
        })


class PaytakPhotoOCRView(PhotoOCRView):
    def post(self, request):
        response = super().post(request)
        data = getattr(response, 'data', None)
        if eligible(request.user) and response.status_code == 200 and isinstance(data, dict) and data.get('basarili') is True and data.get('metin'):
            data['paytak_image_proof'] = signing.dumps({'user': request.user.pk, 'digest': digest(data['metin'])}, salt=OCR_SALT)
        return response


class PaytakMediaSourceViewSet(MediaSourceViewSet):
    def process_url(self, request):
        response = super().process_url(request)
        data = getattr(response, 'data', None)
        if not eligible(request.user) or response.status_code != 200 or not isinstance(data, dict) or not data.get('ham_metin') or not isinstance(data.get('bulunan_kelimeler'), list):
            return response
        if data.get('video_id'):
            safe_record(request.user, 'video')
        elif not request.data.get('url'):
            pages = request.data.get('paytak_image_pages')
            if pages is not None:
                try:
                    if not isinstance(pages, list) or not 1 <= len(pages) <= 10:
                        return response
                    verified = []
                    for page in pages:
                        text = page['text'].strip()
                        decoded = signing.loads(page['proof'], salt=OCR_SALT, max_age=3600)
                        if not text or decoded != {'user': request.user.pk, 'digest': digest(text)}:
                            return response
                        verified.append(text)
                    merged = verified[0]
                    for text in verified[1:]:
                        merged = merged[:-1] + text if merged.endswith('-') and re.match(r'^[a-z]', text) else merged + ' ' + text
                    if digest(merged) == digest(data['ham_metin']):
                        safe_record(request.user, 'image')
                except (signing.BadSignature, TypeError, ValueError, KeyError, AttributeError):
                    pass
                return response
            proof = request.data.get('paytak_image_proof')
            if proof:
                try:
                    decoded = signing.loads(proof, salt=OCR_SALT, max_age=3600)
                    if decoded == {'user': request.user.pk, 'digest': digest(data['ham_metin'])}:
                        safe_record(request.user, 'image')
                except (signing.BadSignature, TypeError, ValueError):
                    pass
            else:
                safe_record(request.user, 'text')
        else:
            safe_record(request.user, 'text')
        return response


class PaytakUniversalVideoAnalyzeView(UniversalVideoAnalyzeView):
    def post(self, request, *args, **kwargs):
        response = super().post(request, *args, **kwargs)
        data = getattr(response, 'data', None)
        if eligible(request.user) and response.status_code == 200 and isinstance(data, dict) and data.get('basarili') is True and data.get('language_analysis_success') is True:
            safe_record(request.user, 'video')
        return response
