from django.core.management.base import BaseCommand
from api.practice_service import prepare_all_users_next_day_sets


class Command(BaseCommand):
    help = "Tüm kullanıcılar için önceden 10 soruluk 3 adet özelleştirilmiş flashcard seti üretir."

    def add_arguments(self, parser):
        parser.add_argument("--sets", type=int, default=3, help="Hazırlanacak set sayısı (varsayılan: 3)")
        parser.add_argument("--size", type=int, default=10, help="Her setteki soru sayısı (varsayılan: 10)")

    def handle(self, *args, **options):
        sets_count = options["sets"]
        cards_per_set = options["size"]
        self.stdout.write(
            self.style.NOTICE(f"Flashcard setleri hazırlanıyor ({sets_count} set x {cards_per_set} soru)...")
        )
        prepare_all_users_next_day_sets(sets_count=sets_count, cards_per_set=cards_per_set)
        self.stdout.write(self.style.SUCCESS("Tüm kullanıcıların pratik setleri hazırlandı."))