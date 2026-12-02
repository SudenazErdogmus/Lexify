from uuid import UUID
from collections import Counter

from django.contrib.auth import get_user_model
from django.core import signing
from django.db import transaction
from django.utils.crypto import constant_time_compare

from rest_framework.authentication import (
    BaseAuthentication,
    get_authorization_header,
)
from rest_framework.exceptions import AuthenticationFailed
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import PaytakGoldTransaction
from .paytak_views import eligible, locked_wallet


GAME_SESSION_SALT = "lexify.paytak.game.session.v1"
GAME_SESSION_SECONDS = 7200
MAXIMUM_STOCK = 999


# ======================================================
# PRODUCT CATALOG
# ======================================================

PRODUCTS = {
    "library.book.forest": 10,
    "library.book.cream": 15,
    "library.book.lavender": 18,
    "library.book.amber": 20,
    "library.book.blue": 22,
    "library.book.rose": 25,

    "kitchen.tool.stove": 35,
    "kitchen.tool.pot": 20,
    "kitchen.tool.pan": 22,
    "kitchen.tool.kettle": 24,
    "kitchen.tool.tableware": 18,
    "kitchen.tool.pitcher": 16,
    "kitchen.tool.cup": 12,
    "kitchen.tool.apron": 20,
    "kitchen.tool.cuttingboard": 18,
    "kitchen.tool.spoonjar": 15,
    "kitchen.tool.diningset": 55,
    "kitchen.tool.toaster": 32,
    "kitchen.tool.sinkcaddy": 18,
    "kitchen.tool.ovenmitts": 16,
    "kitchen.tool.breadbasket": 22,

    "kitchen.ingredient.carrot": 3,
    "kitchen.ingredient.greens": 4,
    "kitchen.ingredient.fruit": 5,
    "kitchen.ingredient.tea": 3,
    "kitchen.ingredient.honey": 5,
    "kitchen.ingredient.milk": 3,
    "kitchen.ingredient.flour": 3,
    "kitchen.ingredient.eggs": 4,
    "kitchen.ingredient.herbs": 3,
    "kitchen.ingredient.berries": 5,
    "kitchen.ingredient.cheese": 4,
    "kitchen.ingredient.mushrooms": 4,
    "kitchen.ingredient.oats": 3,
    "kitchen.ingredient.lemon": 3,
    "kitchen.ingredient.cocoa": 5,

    "kitchen.recipe.soup": 25,
    "kitchen.recipe.tea": 20,
    "kitchen.recipe.salad": 20,
    "kitchen.recipe.tart": 40,
    "kitchen.recipe.stew": 35,
    "kitchen.recipe.honeymilk": 25,
    "kitchen.recipe.roastcarrot": 30,
    "kitchen.recipe.omelet": 30,
    "kitchen.recipe.fruitplate": 20,
    "kitchen.recipe.lemontea": 25,
    "kitchen.recipe.cheesetoast": 30,
    "kitchen.recipe.hotcocoa": 30,

    "bedroom.bed.music": 90,
    "bedroom.wardrobe": 65,
    "bedroom.lamp": 25,
    "bedroom.nightstand": 35,
    "bedroom.moonrug": 28,

    "wardrobe.outfit.default": 0,
    "wardrobe.outfit.apron": 20,
    "wardrobe.outfit.raincoat": 45,
    "wardrobe.outfit.beaniescarf": 35,
    "wardrobe.outfit.flowerhat": 32,
    "wardrobe.outfit.knitsweater": 40,
    "wardrobe.outfit.pajamas": 38,
    "wardrobe.outfit.glassesvest": 42,
    "wardrobe.outfit.starcape": 48,
    "wardrobe.outfit.cinemahat": 36,

    "cinema.sofa": 80,
    "cinema.screen": 100,
    "cinema.snacktable": 35,
    "cinema.blanket": 32,
    "cinema.popcornmachine": 65,
    "cinema.popcornbowl": 15,
    "cinema.cushions": 24,
    "cinema.posterforest": 18,
    "cinema.postermoon": 18,
    "cinema.fairylights": 26,
    "cinema.speakers": 45,
    "cinema.projector": 55,
    "cinema.ticketbox": 14,
    "cinema.carrotclock": 22,
    "cinema.throwrug": 30,
}


for style in ("forest", "cream", "lavender"):
    PRODUCTS[f"salon.chair.{style}"] = 45
    PRODUCTS[f"salon.shelf.{style}"] = 75
    PRODUCTS[f"salon.lamp.{style}"] = 30
    PRODUCTS[f"salon.rug.{style}"] = 25
    PRODUCTS[f"salon.table.{style}"] = 30


LEGACY_PRICES = (
    30, 20, 15, 65, 90, 120,
    45, 80, 135, 25, 25, 20,
    15, 10, 15, 35, 20, 12,
)

for index, price in enumerate(LEGACY_PRICES):
    PRODUCTS[f"legacy.{index}"] = price


OWNERSHIP_ALIASES = {
    "legacy.0": "salon.chair.forest",
    "legacy.6": "salon.chair.cream",
    "legacy.3": "salon.shelf.forest",
    "legacy.7": "salon.shelf.cream",
    "legacy.10": "salon.lamp.cream",
    "legacy.1": "salon.rug.cream",
    "legacy.11": "salon.table.cream",

    "legacy.4": "bedroom.bed.music",
    "legacy.13": "library.book.forest",
    "legacy.14": "library.book.cream",
    "legacy.15": "kitchen.tool.stove",
    "legacy.16": "kitchen.tool.pot",
    "legacy.17": "kitchen.tool.cup",

    "wardrobe.outfit.apron": "kitchen.tool.apron",
}


# ======================================================
# RECIPE REQUIREMENTS
# ======================================================

def recipe(ingredients, tools):

    return {
        "ingredients": dict(
            Counter(
                f"kitchen.ingredient.{name}"
                for name in ingredients
            )
        ),
        "tools": [
            f"kitchen.tool.{name}"
            for name in tools
        ],
    }


RECIPES = {
    "kitchen.recipe.soup": recipe(
        ["carrot", "herbs"],
        ["stove", "pot"],
    ),

    "kitchen.recipe.tea": recipe(
        ["tea"],
        ["stove", "kettle", "cup"],
    ),

    "kitchen.recipe.salad": recipe(
        ["greens", "herbs"],
        ["cuttingboard", "tableware"],
    ),

    "kitchen.recipe.tart": recipe(
        ["flour", "fruit", "milk"],
        ["stove", "tableware"],
    ),

    "kitchen.recipe.stew": recipe(
        ["carrot", "greens", "herbs"],
        ["stove", "pot"],
    ),

    "kitchen.recipe.honeymilk": recipe(
        ["honey", "milk"],
        ["stove", "pot", "cup"],
    ),

    "kitchen.recipe.roastcarrot": recipe(
        ["carrot", "herbs"],
        ["stove", "tableware"],
    ),

    "kitchen.recipe.omelet": recipe(
        ["eggs", "milk"],
        ["stove", "pan"],
    ),

    "kitchen.recipe.fruitplate": recipe(
        ["fruit", "berries"],
        ["cuttingboard", "tableware"],
    ),

    "kitchen.recipe.lemontea": recipe(
        ["tea", "lemon"],
        ["stove", "kettle", "cup"],
    ),

    "kitchen.recipe.cheesetoast": recipe(
        ["flour", "cheese"],
        ["toaster", "cuttingboard"],
    ),

    "kitchen.recipe.hotcocoa": recipe(
        ["cocoa", "milk"],
        ["stove", "pot", "cup"],
    ),
}


def canonical_product(item_id):
    return OWNERSHIP_ALIASES.get(
        item_id,
        item_id,
    )


def is_consumable(item_id):
    return item_id.startswith(
        "kitchen.ingredient."
    )


def wallet_response(data, status=200):

    response = Response(
        data,
        status=status,
    )

    response["Cache-Control"] = "no-store"

    return response


def error_response(message, status=400, **extra):

    return wallet_response(
        {
            "success": False,
            "detail": message,
            **extra,
        },
        status=status,
    )


# ======================================================
# GAME AUTHENTICATION
# ======================================================

class PaytakGameAuthentication(BaseAuthentication):

    def authenticate_header(self, request):
        return "Paytak"

    def authenticate(self, request):

        header = get_authorization_header(
            request
        ).split()

        if not header:
            return None

        if (
            len(header) != 2
            or header[0].lower() != b"paytak"
        ):
            raise AuthenticationFailed(
                "Geçersiz oyun oturumu."
            )

        try:

            ticket = header[1].decode("ascii")

            payload = signing.loads(
                ticket,
                salt=GAME_SESSION_SALT,
                max_age=GAME_SESSION_SECONDS,
            )

            if not isinstance(payload, dict):
                raise ValueError("Invalid payload")

            if payload.get("scope") != "paytak_game":
                raise ValueError("Invalid scope")

            user = get_user_model().objects.get(
                pk=payload["user_id"]
            )

            if not eligible(user):
                raise ValueError("Invalid account")

            if not constant_time_compare(
                payload.get("auth_hash", ""),
                user.get_session_auth_hash(),
            ):
                raise ValueError("Session changed")

        except (
            signing.BadSignature,
            ValueError,
            KeyError,
            UnicodeError,
            TypeError,
            get_user_model().DoesNotExist,
        ):

            raise AuthenticationFailed(
                "Oyun oturumu geçersiz veya süresi dolmuş."
            )

        return user, payload


# ======================================================
# CREATE GAME SESSION
# ======================================================

class PaytakGameSessionView(APIView):

    permission_classes = [IsAuthenticated]

    @transaction.atomic
    def post(self, request):

        user = request.user

        if not eligible(user):

            return error_response(
                "Oyuncu hesabı gerekli.",
                status=403,
            )

        wallet = locked_wallet(user)

        ticket = signing.dumps(
            {
                "user_id": str(user.pk),
                "scope": "paytak_game",
                "auth_hash": user.get_session_auth_hash(),
            },
            salt=GAME_SESSION_SALT,
        )

        return wallet_response({
            "user_id": str(user.pk),
            "username": user.username,
            "gold": wallet.gold,
            "game_token": ticket,
            "expires_in": GAME_SESSION_SECONDS,
        })


# ======================================================
# OWNERSHIP AND STOCK
# ======================================================

def owned_products(user):

    reasons = (
        PaytakGoldTransaction.objects
        .filter(
            user=user,
            reason__startswith="game_buy:",
            amount__lt=0,
        )
        .values_list("reason", flat=True)
    )

    owned = {"wardrobe.outfit.default"}

    for reason in reasons:

        item_id = reason.removeprefix(
            "game_buy:"
        )

        if item_id not in PRODUCTS:
            continue

        if is_consumable(item_id):
            continue

        owned.add(
            canonical_product(item_id)
        )

    return owned


def expanded_owned_products(user):

    owned = owned_products(user)

    for alias, canonical in OWNERSHIP_ALIASES.items():

        if canonical in owned:
            owned.add(alias)

    return sorted(owned)


def ingredient_stock(user):

    stock = Counter({
        item_id: 0
        for item_id in PRODUCTS
        if is_consumable(item_id)
    })

    purchases = (
        PaytakGoldTransaction.objects
        .filter(
            user=user,
            reason__startswith="game_buy:kitchen.ingredient.",
            amount__lt=0,
        )
        .values_list("reason", flat=True)
    )

    for reason in purchases:

        item_id = reason.removeprefix(
            "game_buy:"
        )

        if item_id in stock:
            stock[item_id] += 1

    preparations = (
        PaytakGoldTransaction.objects
        .filter(
            user=user,
            reason__startswith="game_prepare:",
            amount=0,
        )
        .values_list("reason", flat=True)
    )

    for reason in preparations:

        recipe_id = reason.removeprefix(
            "game_prepare:"
        )

        requirements = RECIPES.get(recipe_id)

        if requirements:

            for item_id, quantity in (
                requirements["ingredients"].items()
            ):

                stock[item_id] -= quantity

    return {
        item_id: max(0, quantity)
        for item_id, quantity in stock.items()
    }


def wallet_state(wallet):

    stock = ingredient_stock(wallet.user)

    return {
        "user_id": str(wallet.user_id),
        "gold": wallet.gold,
        "owned_items": expanded_owned_products(
            wallet.user
        ),
        "stock": [
            {
                "id": item_id,
                "quantity": quantity,
            }
            for item_id, quantity in sorted(
                stock.items()
            )
        ],
    }


def purchase_result(
    wallet,
    item_id,
    charged,
    duplicate=False,
    already_owned=False,
):

    return wallet_response({
        **wallet_state(wallet),
        "success": True,
        "item_id": item_id,
        "charged": charged,
        "duplicate": duplicate,
        "already_owned": already_owned,
    })


def prepare_result(
    wallet,
    recipe_id,
    duplicate=False,
):

    return wallet_response({
        **wallet_state(wallet),
        "success": True,
        "recipe_id": recipe_id,
        "duplicate": duplicate,
        "prepared": True,
    })


# ======================================================
# SHARED GAME WALLET
# ======================================================

class PaytakGameWalletView(APIView):

    authentication_classes = [
        PaytakGameAuthentication,
    ]

    permission_classes = [
        IsAuthenticated,
    ]

    @transaction.atomic
    def get(self, request):

        wallet = locked_wallet(
            request.user
        )

        return wallet_response(
            wallet_state(wallet)
        )

    @transaction.atomic
    def post(self, request):

        action = request.data.get(
            "action",
            "purchase",
        )

        if action not in (
            "purchase",
            "prepare",
        ):

            return error_response(
                "Geçersiz işlem."
            )

        try:

            operation_id = UUID(
                str(request.data.get("request_id"))
            )

        except (
            ValueError,
            TypeError,
            AttributeError,
        ):

            return error_response(
                "Geçersiz işlem kimliği."
            )

        wallet = locked_wallet(
            request.user
        )

        if action == "prepare":

            return self.prepare(
                request,
                wallet,
                operation_id,
            )

        return self.purchase(
            request,
            wallet,
            operation_id,
        )

    def purchase(
        self,
        request,
        wallet,
        operation_id,
    ):

        item_id = request.data.get(
            "item_id"
        )

        if (
            not isinstance(item_id, str)
            or item_id not in PRODUCTS
        ):

            return error_response(
                "Ürün bulunamadı."
            )

        reference = f"game:buy:{operation_id}"
        reason = f"game_buy:{item_id}"

        previous = (
            PaytakGoldTransaction.objects
            .filter(
                user=request.user,
                reference=reference,
            )
            .first()
        )

        if previous is not None:

            if previous.reason != reason:

                return error_response(
                    "İşlem kimliği daha önce kullanıldı.",
                    status=409,
                )

            return purchase_result(
                wallet,
                item_id,
                charged=max(0, -previous.amount),
                duplicate=True,
                already_owned=previous.amount == 0,
            )

        owned = owned_products(
            request.user
        )

        permanent = not is_consumable(
            item_id
        )

        already_owned = (
            permanent
            and canonical_product(item_id)
            in owned
        )

        if already_owned:

            PaytakGoldTransaction.objects.create(
                user=request.user,
                reference=reference,
                amount=0,
                reason=reason,
            )

            return purchase_result(
                wallet,
                item_id,
                charged=0,
                already_owned=True,
            )

        if is_consumable(item_id):

            stock = ingredient_stock(
                request.user
            )

            if stock.get(item_id, 0) >= MAXIMUM_STOCK:

                return error_response(
                    "Malzeme kapasitesi dolu.",
                    status=409,
                    gold=wallet.gold,
                )

        price = PRODUCTS[item_id]

        if wallet.gold < price:

            return error_response(
                "Yetersiz altın.",
                status=409,
                gold=wallet.gold,
                required=price,
                missing=price - wallet.gold,
            )

        PaytakGoldTransaction.objects.create(
            user=request.user,
            reference=reference,
            amount=-price,
            reason=reason,
        )

        wallet.gold -= price

        wallet.save(
            update_fields=[
                "gold",
                "updated_at",
            ]
        )

        return purchase_result(
            wallet,
            item_id,
            charged=price,
        )

    def prepare(
        self,
        request,
        wallet,
        operation_id,
    ):

        recipe_id = request.data.get(
            "recipe_id"
        )

        if (
            not isinstance(recipe_id, str)
            or recipe_id not in RECIPES
        ):

            return error_response(
                "Tarif bulunamadı."
            )

        reference = (
            f"game:prepare:{operation_id}"
        )

        reason = (
            f"game_prepare:{recipe_id}"
        )

        previous = (
            PaytakGoldTransaction.objects
            .filter(
                user=request.user,
                reference=reference,
            )
            .first()
        )

        if previous is not None:

            if previous.reason != reason:

                return error_response(
                    "İşlem kimliği daha önce kullanıldı.",
                    status=409,
                )

            return prepare_result(
                wallet,
                recipe_id,
                duplicate=True,
            )

        owned = owned_products(
            request.user
        )

        if recipe_id not in owned:

            return error_response(
                "Önce bu tarifi satın almalısın.",
                status=409,
            )

        requirements = RECIPES[recipe_id]

        for tool_id in requirements["tools"]:

            if canonical_product(tool_id) not in owned:

                return error_response(
                    "Tarif için gerekli araç eksik.",
                    status=409,
                    missing_item=tool_id,
                )

        stock = ingredient_stock(
            request.user
        )

        for item_id, quantity in (
            requirements["ingredients"].items()
        ):

            if stock.get(item_id, 0) < quantity:

                return error_response(
                    "Tarif için gerekli malzeme eksik.",
                    status=409,
                    missing_item=item_id,
                    required=quantity,
                )

        PaytakGoldTransaction.objects.create(
            user=request.user,
            reference=reference,
            amount=0,
            reason=reason,
        )

        return prepare_result(
            wallet,
            recipe_id,
        )