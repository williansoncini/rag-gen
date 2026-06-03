import pytest

from app.core.security import (
    build_qdrant_collection_name,
    decrypt_secret,
    encrypt_secret,
    generate_public_api_key,
)


def test_build_qdrant_collection_name_slugifies_and_uses_suffix():
    assert build_qdrant_collection_name("Financeiro 2026!!!", "1234567890abcdef") == "financeiro-2026-12345678"
    assert build_qdrant_collection_name("***", "abcdef12") == "rag-project-abcdef12"


def test_generate_public_api_key_returns_random_url_safe_values():
    first = generate_public_api_key()
    second = generate_public_api_key()

    assert first != second
    assert len(first) >= 32
    assert len(second) >= 32


def test_encrypt_and_decrypt_secret_roundtrip(monkeypatch):
    monkeypatch.setenv("SETTINGS_ENCRYPTION_KEY", "test-secret")

    encrypted = encrypt_secret("openai-key")

    assert encrypted is not None
    assert encrypted != "openai-key"
    assert decrypt_secret(encrypted) == "openai-key"


def test_encrypt_secret_returns_none_for_blank_values(monkeypatch):
    monkeypatch.setenv("SETTINGS_ENCRYPTION_KEY", "test-secret")

    assert encrypt_secret("") is None
    assert encrypt_secret("   ") is None


def test_decrypt_secret_raises_for_invalid_payload(monkeypatch):
    monkeypatch.setenv("SETTINGS_ENCRYPTION_KEY", "test-secret")

    with pytest.raises(ValueError, match="Stored provider credential could not be decrypted"):
        decrypt_secret("invalid-token")