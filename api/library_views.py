import json
import re

from django.db import transaction
from django.db.models import Q
from rest_framework.permissions import IsAuthenticated, BasePermission
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import PersonalLibrary


MAX_SNAPSHOT_BYTES = 2_000_000
VIDEO_KEY = re.compile(r'lexify_universal_video_v1_[A-Za-z0-9_-]{1,200}\Z')


def allowed_key(key):
    return key in ('savedTexts', 'lexify_text_library_v1') or bool(VIDEO_KEY.fullmatch(key))


class PersonalLibraryView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        library = PersonalLibrary.objects.filter(user=request.user).first()
        return Response({
            'revision': library.revision if library else 0,
            'records': library.records if library else {},
        })

    @transaction.atomic
    def put(self, request):
        records = request.data.get('records')
        revision = request.data.get('revision')
        if type(revision) is not int or revision < 0 or not isinstance(records, dict):
            return Response({'detail': 'Invalid library snapshot.'}, status=400)
        if len(records) > 10000:
            return Response({'detail': 'Too many records.'}, status=400)
        for key, value in records.items():
            if not isinstance(key, str) or not allowed_key(key) or not isinstance(value, str):
                return Response({'detail': 'Invalid library key or value.'}, status=400)
        if len(json.dumps(records, ensure_ascii=False).encode('utf-8')) > MAX_SNAPSHOT_BYTES:
            return Response({'detail': 'Library snapshot exceeds 2 MB.'}, status=413)
        try:
            texts = json.loads(records.get('savedTexts', '[]'))
            organization = json.loads(records.get('lexify_text_library_v1', '{}'))
        except (ValueError, TypeError):
            return Response({'detail': 'Invalid library JSON.'}, status=400)
        if not isinstance(texts, list) or not isinstance(organization, dict) or any(not isinstance(item, dict) for item in texts):
            return Response({'detail': 'Invalid library structure.'}, status=400)
        ids = [item.get('id') for item in texts]
        if any(not isinstance(i, str) or not i or len(i) > 255 for i in ids) or len(set(ids)) != len(ids):
            return Response({'detail': 'Invalid or duplicate content ID.'}, status=400)
        library, _ = PersonalLibrary.objects.select_for_update().get_or_create(user=request.user)
        if library.revision != revision:
            return Response({'detail': 'Library revision conflict.', 'revision': library.revision}, status=409)
        library.records = records
        library.revision += 1
        library.save(update_fields=['records', 'revision', 'updated_at'])
        return Response({'revision': library.revision})


class IsActiveSuperuser(BasePermission):
    def has_permission(self, request, view):
        user = request.user
        return bool(user and user.is_authenticated and user.is_active and user.is_superuser)


class AdminLibraryContentsView(APIView):
    permission_classes = [IsActiveSuperuser]

    def get(self, request):
        try:
            page = max(1, int(request.query_params.get('page', '1')))
            size = min(100, max(1, int(request.query_params.get('page_size', '20'))))
        except ValueError:
            return Response({'detail': 'Invalid pagination.'}, status=400)
        search = request.query_params.get('search', '').strip().casefold()[:255]
        rows = []
        summary = {"total": 0, "types": {}, "users": {}}
        libraries = PersonalLibrary.objects.select_related('user').order_by('-updated_at', 'pk')
        for library in libraries.iterator():
            try:
                texts = json.loads(library.records.get('savedTexts', '[]'))
            except (ValueError, TypeError):
                continue
            for item in texts if isinstance(texts, list) else []:
                if not isinstance(item, dict):
                    continue
                title = str(item.get('title') or 'Untitled')[:255]
                username = library.user.username
                kind = 'Video' if item.get('sourceType') == 'universal_video' else 'YouTube' if item.get('videoId') else 'Link' if item.get('type') == 'link' else 'Metin'
                summary['total'] += 1
                summary['types'][kind] = summary['types'].get(kind, 0) + 1
                owner = str(library.user_id)
                summary['users'][owner] = summary['users'].get(owner, 0) + 1
                if search and search not in title.casefold() and search not in username.casefold():
                    continue
                rows.append({'id': f'{library.user_id}:{item.get("id")}', 'title': title, 'username': username, 'source_type': kind, 'created_at': None, 'saved_date': str(item.get('date') or '')[:64], 'synced_at': library.updated_at.isoformat()})
        start = (page - 1) * size
        return Response({'count': len(rows), 'next': start + size < len(rows), 'results': rows[start:start + size], 'summary': summary})
