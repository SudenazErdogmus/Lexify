import csv
import os
from django.conf import settings
from django.core.management.base import BaseCommand
from api.models import CEFRWord, GlobalAnalyzedText

LEVEL_ORDER = {
    "A1": 1,
    "A2": 2,
    "B1": 3,
    "B2": 4,
    "C1": 5,
    "C2": 6,
}


class Command(BaseCommand):
    help = "Eski gürültülü CEFRWord tablosunu temizler ve oxford_5000.csv dosyasını yükler."

    def handle(self, *args, **kwargs):
        csv_path = os.path.join(settings.BASE_DIR, "oxford_5000.csv")

        if not os.path.exists(csv_path):
            self.stdout.write(
                self.style.ERROR(
                    "oxford_5000.csv bulunamadı! Dosyayı manage.py yanına koyun."
                )
            )
            return

        # 1) Mevcut Türkçe çevirileri yedekle (DeepL kotasını korumak için)
        self.stdout.write("1) Mevcut çeviriler yedekleniyor...")
        saved_translations = {
            w.lower(): tr
            for w, tr in CEFRWord.objects.exclude(turkish_translation="")
            .exclude(turkish_translation__isnull=True)
            .values_list("word", "turkish_translation")
        }

        # 2) oxford_5000.csv dosyasını oku
        self.stdout.write("2) oxford_5000.csv okunuyor...")
        word_levels = {}

        with open(csv_path, mode="r", encoding="utf-8-sig") as f:
            reader = csv.DictReader(f)
            if not reader.fieldnames:
                self.stdout.write(self.style.ERROR("CSV başlık satırı okunamadı."))
                return

            # Sütun adlarını otomatik bul
            headers = {h.strip().lower(): h for h in reader.fieldnames}
            word_col = (
                headers.get("word")
                or headers.get("headword")
                or headers.get("english")
                or reader.fieldnames[0]
            )
            level_col = (
                headers.get("cefr")
                or headers.get("level")
                or headers.get("cefr_level")
                or reader.fieldnames[1]
            )

            for row in reader:
                raw_word = (row.get(word_col) or "").strip().lower()
                raw_level = (row.get(level_col) or "").strip().upper()

                # Sadece tek parça, harflerden oluşan geçerli kelimeleri ve A1-C2 seviyelerini al
                if not raw_word.isalpha() or len(raw_word) < 2:
                    continue
                if raw_level not in LEVEL_ORDER:
                    continue

                # Aynı kelimenin birden fazla seviyesi varsa en düşük (temel) seviyesini tut
                if (
                    raw_word not in word_levels
                    or LEVEL_ORDER[raw_level] < LEVEL_ORDER[word_levels[raw_word]]
                ):
                    word_levels[raw_word] = raw_level

        if not word_levels:
            self.stdout.write(
                self.style.ERROR("CSV içinden geçerli kelime okunamadı. Sütun adlarını kontrol edin.")
            )
            return

        # 3) Eski gürültülü tabloyu ve eski analiz önbelleğini temizle
        self.stdout.write("3) Eski gürültülü veriler temizleniyor...")
        CEFRWord.objects.all().delete()
        GlobalAnalyzedText.objects.all().delete()

        # 4) Temiz Oxford listesini topluca yükle
        self.stdout.write("4) Temiz Oxford 5000 listesi veritabanına yazılıyor...")
        objects_to_create = [
            CEFRWord(
                word=w,
                cefr_level=lvl,
                turkish_translation=saved_translations.get(w, ""),
            )
            for w, lvl in word_levels.items()
        ]
        CEFRWord.objects.bulk_create(objects_to_create, batch_size=1000, ignore_conflicts=True)

        self.stdout.write(
            self.style.SUCCESS(
                f"Tamamlandı! Toplam temiz Oxford CEFRWord sayısı: {CEFRWord.objects.count()}"
            )
        )