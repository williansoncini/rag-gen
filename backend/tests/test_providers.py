import pytest

from app.services.provider_settings import ProviderResolution
from app.services.providers import parse_model_reference, validate_model_selection


def build_provider_resolution(**overrides):
    base = {
        "openai_api_key": "openai-key",
        "openai_api_key_source": "environment",
        "anthropic_api_key": "anthropic-key",
        "anthropic_api_key_source": "environment",
        "ollama_base_url": "http://ollama.local",
        "provider_availability": {"openai": True, "anthropic": True, "ollama": True},
        "default_llm_model": "openai/gpt-4o-mini",
        "default_embedding_model": "openai/text-embedding-3-large",
        "openai_ready": True,
        "onboarding_required": False,
        "onboarding_message": None,
        "preferred_llm_provider": "openai",
        "preferred_embedding_provider": "openai",
    }
    base.update(overrides)
    return ProviderResolution(**base)


def test_parse_model_reference_supports_prefixed_and_fallback_values():
    parsed = parse_model_reference("openai/gpt-4o-mini")
    fallback = parse_model_reference("qwen2.5:0.5b")

    assert parsed.provider == "openai"
    assert parsed.model_name == "gpt-4o-mini"
    assert fallback.provider == "ollama"
    assert fallback.model_name == "qwen2.5:0.5b"


def test_validate_model_selection_rejects_missing_openai_credentials():
    resolution = build_provider_resolution(
        openai_api_key=None,
        provider_availability={"openai": False, "anthropic": True, "ollama": True},
    )

    with pytest.raises(ValueError, match="Configure an OpenAI API key"):
        validate_model_selection(
            "openai/gpt-4o-mini",
            "openai/text-embedding-3-large",
            resolution,
        )


def test_validate_model_selection_rejects_anthropic_embeddings():
    resolution = build_provider_resolution()

    with pytest.raises(ValueError, match="Anthropic is supported for chat only"):
        validate_model_selection(
            "anthropic/claude-3-7-sonnet-latest",
            "anthropic/not-supported",
            resolution,
        )


def test_validate_model_selection_requires_ollama_availability():
    resolution = build_provider_resolution(
        ollama_base_url=None,
        provider_availability={"openai": True, "anthropic": True, "ollama": False},
    )

    with pytest.raises(ValueError, match="Ollama is not available"):
        validate_model_selection(
            "ollama/qwen2.5:0.5b",
            "openai/text-embedding-3-large",
            resolution,
        )