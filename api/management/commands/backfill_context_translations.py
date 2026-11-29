from django.core.management.base import BaseCommand
from api.models import ContextualWord
from api.analyzer import translate_words_with_fallback
from api.practice_service import _clean_turkish_meaning


class Command(BaseCommand):
    help = "Sözlükteki tüm kelimelerin bağlam cümlelerini toplu çevirip veritabanına kaydeder."

    def handle(self, *args, **options):
        qs = ContextualWord.objects.exclude(context_sentence__isnull=True).exclude(context_sentence="")
        items = [
            w for w in qs
            if not (w.context_translation and w.context_translation.strip())
        ]

        if not items:
            self.stdout.write(self.style.SUCCESS("Tüm bağlam cümleleri zaten çevrilmiş ve kayıtlı."))
            return

        self.stdout.write(self.style.NOTICE(f"{len(items)} bağlam cümlesi toplu çevriliyor..."))

        batch_size = 20
        updated_total = 0

        for idx in range(0, len(items), batch_size):
            chunk = items[idx:idx + batch_size]
            sentences = [w.context_sentence.strip() for w in chunk]
            tr_map = translate_words_with_fallback(sentences)

            for w in chunk:
                key = w.context_sentence.strip().lower()
                raw_tr = tr_map.get(key, "")
                clean_tr = _clean_turkish_meaning(raw_tr)
                if clean_tr:
                    w.context_translation = clean_tr
                    w.save(update_fields=["context_translation"])
                    updated_total += 1

        self.stdout.write(
            self.style.SUCCESS(f"Tamamlandı: {updated_total}/{len(items)} bağlam çevirisi kaydedildi.")
        )