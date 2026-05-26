import base64
import hashlib
import re
import secrets

from cryptography.fernet import Fernet, InvalidToken


def _build_fernet() -> Fernet:
    from app.core.config import get_settings

    settings = get_settings()
    if not settings.settings_encryption_key:
        raise ValueError(
            "SETTINGS_ENCRYPTION_KEY is required to persist provider credentials"
        )

    digest = hashlib.sha256(settings.settings_encryption_key.encode("utf-8")).digest()
    return Fernet(base64.urlsafe_b64encode(digest))


def generate_public_api_key() -> str:
    return secrets.token_urlsafe(32)


def build_qdrant_collection_name(project_name: str, suffix: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", project_name.lower()).strip("-")
    slug = slug or "rag-project"
    return f"{slug}-{suffix[:8]}"


def encrypt_secret(value: str | None) -> str | None:
    normalized_value = (value or "").strip()
    if not normalized_value:
        return None
    return _build_fernet().encrypt(normalized_value.encode("utf-8")).decode("utf-8")


def decrypt_secret(value: str | None) -> str | None:
    if not value:
        return None

    try:
        decrypted_value = _build_fernet().decrypt(value.encode("utf-8"))
    except InvalidToken as exc:
        raise ValueError("Stored provider credential could not be decrypted") from exc

    return decrypted_value.decode("utf-8")
