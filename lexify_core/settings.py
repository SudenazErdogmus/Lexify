import os

from pathlib import Path
from datetime import timedelta
from django.core.management.utils import get_random_secret_key


BASE_DIR = Path(__file__).resolve().parent.parent


# ======================================================
# SECURITY
# ======================================================

SECRET_KEY = os.environ.get("DJANGO_SECRET_KEY")

if not SECRET_KEY:
    secret_file = BASE_DIR / ".django_secret_key"

    if secret_file.exists():
        SECRET_KEY = secret_file.read_text(
            encoding="utf-8"
        ).strip()
    else:
        SECRET_KEY = get_random_secret_key()

        secret_file.write_text(
            SECRET_KEY,
            encoding="utf-8"
        )


DEBUG = True

ALLOWED_HOSTS = ['*']


# ======================================================
# APPLICATIONS
# ======================================================

INSTALLED_APPS = [
    'django.contrib.admin',
    'django.contrib.auth',
    'django.contrib.contenttypes',
    'django.contrib.sessions',
    'django.contrib.messages',
    'django.contrib.staticfiles',

    'rest_framework',
    'rest_framework_simplejwt',

    'api',
    'drf_spectacular',
]


MIDDLEWARE = [
    'django.middleware.security.SecurityMiddleware',
    'django.contrib.sessions.middleware.SessionMiddleware',
    'django.middleware.common.CommonMiddleware',
    'django.middleware.csrf.CsrfViewMiddleware',
    'django.contrib.auth.middleware.AuthenticationMiddleware',
    'django.contrib.messages.middleware.MessageMiddleware',
    'django.middleware.clickjacking.XFrameOptionsMiddleware',
]


ROOT_URLCONF = 'lexify_core.urls'


TEMPLATES = [
    {
        'BACKEND': 'django.template.backends.django.DjangoTemplates',
        'DIRS': [],
        'APP_DIRS': True,

        'OPTIONS': {
            'context_processors': [
                'django.template.context_processors.request',
                'django.contrib.auth.context_processors.auth',
                'django.contrib.messages.context_processors.messages',
            ],
        },
    },
]


WSGI_APPLICATION = 'lexify_core.wsgi.application'


# ======================================================
# DATABASE
# ======================================================

DATABASES = {
    'default': {
        'ENGINE': 'django.db.backends.sqlite3',
        'NAME': BASE_DIR / 'db.sqlite3',
    }
}


# ======================================================
# PASSWORD VALIDATION
# ======================================================

AUTH_PASSWORD_VALIDATORS = [
    {
        'NAME': 'django.contrib.auth.password_validation.UserAttributeSimilarityValidator',
    },
    {
        'NAME': 'django.contrib.auth.password_validation.MinimumLengthValidator',
    },
    {
        'NAME': 'django.contrib.auth.password_validation.CommonPasswordValidator',
    },
    {
        'NAME': 'django.contrib.auth.password_validation.NumericPasswordValidator',
    },
]


# ======================================================
# INTERNATIONALIZATION
# ======================================================

LANGUAGE_CODE = 'en-us'

TIME_ZONE = 'UTC'

USE_I18N = True

USE_TZ = True


# ======================================================
# STATIC FILES
# ======================================================

STATIC_URL = 'static/'

DEFAULT_AUTO_FIELD = 'django.db.models.BigAutoField'

AUTH_USER_MODEL = 'api.User'


# ======================================================
# REST FRAMEWORK
# ======================================================

REST_FRAMEWORK = {

    'DEFAULT_SCHEMA_CLASS':
        'drf_spectacular.openapi.AutoSchema',

    'DEFAULT_AUTHENTICATION_CLASSES': (
        'rest_framework_simplejwt.authentication.JWTAuthentication',
    ),
}


# ======================================================
# JWT AUTHENTICATION
# ======================================================

SIMPLE_JWT = {

    'ACCESS_TOKEN_LIFETIME':
        timedelta(days=7),

    'REFRESH_TOKEN_LIFETIME':
        timedelta(days=30),
}


# ======================================================
# API DOCUMENTATION
# ======================================================

SPECTACULAR_SETTINGS = {

    'TITLE': 'Lexify API',

    'DESCRIPTION':
        'Yapay zeka destekli dil öğrenme uygulaması backend servisleri.',

    'VERSION': '1.0.0',

    'SERVE_INCLUDE_SCHEMA': False,
}


# ======================================================
# LEXIFY UNIVERSAL WEB VIDEO
# ======================================================

def read_environment_list(name):

    return [
        item.strip()

        for item in os.environ.get(
            name, ""
        ).split(",")

        if item.strip()
    ]


# Approved HTML5 video pages

UNIVERSAL_VIDEO_APPROVED_PAGE_HOSTS = [

    "interactive-examples.mdn.mozilla.net",

    "developer.mozilla.org",

    *read_environment_list(
        "LEXIFY_APPROVED_PAGE_HOSTS"
    ),
]


# Approved original video media providers

UNIVERSAL_VIDEO_APPROVED_HOSTS = [

    "download.blender.org",

    "media.xiph.org",

    "interactive-examples.mdn.mozilla.net",

    *read_environment_list(
        "LEXIFY_APPROVED_MEDIA_HOSTS"
    ),
]


# Optional manual source mappings.
# Generic HTML5 resolution does not require
# an individual mapping for each video.

UNIVERSAL_VIDEO_PAGE_SOURCES = {}


# Previously verified English audio sources

UNIVERSAL_VIDEO_VERIFIED_ENGLISH_URLS = [

    "https://download.blender.org/durian/trailer/sintel_trailer-480p.mp4",

    *read_environment_list(
        "LEXIFY_VERIFIED_ENGLISH_URLS"
    ),
]