import uuid

from app.core.security import encrypt_secret
from app.models.app_settings import AppSettings
from app.models.project_provider_config import ProjectProviderConfig
from app.services.provider_settings import (
    _resolve_openai_api_key,
    _select_default_embedding_model,
    _select_default_llm_model,
    _select_preferred_embedding_provider,
    _select_preferred_llm_provider,
    build_model_catalog,
    ProviderResolution,
)


def test_resolve_openai_api_key_prefers_project_over_global_and_environment(monkeypatch):
    monkeypatch.setenv("SETTINGS_ENCRYPTION_KEY", "test-secret")
    app_settings = AppSettings(
        id=1,
        openai_api_key_encrypted=encrypt_secret("global-key"),
        default_openai_llm_model="openai/gpt-4o-mini",
        default_openai_embedding_model="openai/text-embedding-3-large",
    )
    project_settings = ProjectProviderConfig(
        project_id=uuid.uuid4(),
        openai_api_key_encrypted=encrypt_secret("project-key"),
    )

    value, source = _resolve_openai_api_key(app_settings, project_settings, "env-key")

    assert value == "project-key"
    assert source == "project"


def test_resolve_openai_api_key_falls_back_to_environment(monkeypatch):
    monkeypatch.setenv("SETTINGS_ENCRYPTION_KEY", "test-secret")
    app_settings = AppSettings(
        id=1,
        openai_api_key_encrypted=None,
        default_openai_llm_model="openai/gpt-4o-mini",
        default_openai_embedding_model="openai/text-embedding-3-large",
    )

    value, source = _resolve_openai_api_key(app_settings, None, "env-key")

    assert value == "env-key"
    assert source == "environment"


def test_default_model_selection_prefers_openai_then_ollama():
    provider_availability = {"openai": False, "anthropic": False, "ollama": True}

    assert _select_default_llm_model(
        "openai/gpt-4o-mini",
        provider_availability=provider_availability,
        default_local_llm_model="ollama/qwen2.5:0.5b",
    ) == "ollama/qwen2.5:0.5b"
    assert _select_default_embedding_model(
        "openai/text-embedding-3-large",
        provider_availability=provider_availability,
        default_local_embedding_model="ollama/mxbai-embed-large",
    ) == "ollama/mxbai-embed-large"


def test_preferred_providers_keep_openai_as_fallback():
    none_available = {"openai": False, "anthropic": False, "ollama": False}
    local_only = {"openai": False, "anthropic": False, "ollama": True}

    assert _select_preferred_llm_provider(none_available) == "openai"
    assert _select_preferred_embedding_provider(none_available) == "openai"
    assert _select_preferred_llm_provider(local_only) == "ollama"
    assert _select_preferred_embedding_provider(local_only) == "ollama"


def test_build_model_catalog_marks_options_by_provider_availability():
    resolution = ProviderResolution(
        openai_api_key="openai-key",
        openai_api_key_source="environment",
        anthropic_api_key=None,
        anthropic_api_key_source="none",
        ollama_base_url="http://ollama.local",
        provider_availability={"openai": True, "anthropic": False, "ollama": True},
        default_llm_model="openai/gpt-4o-mini",
        default_embedding_model="openai/text-embedding-3-large",
        openai_ready=True,
        onboarding_required=False,
        onboarding_message=None,
        preferred_llm_provider="openai",
        preferred_embedding_provider="openai",
    )

    catalog = build_model_catalog(resolution)

    assert any(option["value"] == "openai/gpt-4o-mini" and option["enabled"] for option in catalog["llm"])
    assert any(option["provider"] == "anthropic" and not option["enabled"] for option in catalog["llm"])
    assert any(option["value"] == "ollama/mxbai-embed-large" and option["enabled"] for option in catalog["embedding"])