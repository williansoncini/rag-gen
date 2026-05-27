from dataclasses import dataclass
from typing import Literal
from uuid import UUID

import httpx
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.security import decrypt_secret, encrypt_secret
from app.models.app_settings import AppSettings
from app.models.project import Project
from app.models.project_provider_config import ProjectProviderConfig

CredentialSource = Literal["project", "global", "environment", "none"]
ProviderName = Literal["openai", "anthropic", "ollama"]

OPENAI_ONBOARDING_MESSAGE = (
    "Configure an OpenAI API key in the platform settings or project settings to use the default "
    "cloud pipeline. Ollama remains optional and must be selected explicitly."
)

LLM_MODEL_CATALOG: tuple[dict[str, str], ...] = (
    {
        "label": "gpt-4o-mini via OpenAI",
        "value": "openai/gpt-4o-mini",
        "provider": "openai",
    },
    {
        "label": "claude-3-7-sonnet via Anthropic",
        "value": "anthropic/claude-3-7-sonnet-latest",
        "provider": "anthropic",
    },
    {
        "label": "qwen2.5:0.5b via Ollama",
        "value": "ollama/qwen2.5:0.5b",
        "provider": "ollama",
    },
    {
        "label": "llama3.2:1b via Ollama",
        "value": "ollama/llama3.2:1b",
        "provider": "ollama",
    },
    {
        "label": "llama3.2:latest via Ollama",
        "value": "ollama/llama3.2:latest",
        "provider": "ollama",
    },
    {
        "label": "llama3.1:8b via Ollama",
        "value": "ollama/llama3.1:8b",
        "provider": "ollama",
    },
)

EMBEDDING_MODEL_CATALOG: tuple[dict[str, str], ...] = (
    {
        "label": "text-embedding-3-large via OpenAI",
        "value": "openai/text-embedding-3-large",
        "provider": "openai",
    },
    {
        "label": "mxbai-embed-large via Ollama",
        "value": "ollama/mxbai-embed-large",
        "provider": "ollama",
    },
    {
        "label": "nomic-embed-text via Ollama",
        "value": "ollama/nomic-embed-text",
        "provider": "ollama",
    },
)


@dataclass(frozen=True)
class ProviderResolution:
    openai_api_key: str | None
    openai_api_key_source: CredentialSource
    anthropic_api_key: str | None
    anthropic_api_key_source: CredentialSource
    ollama_base_url: str | None
    provider_availability: dict[str, bool]
    default_llm_model: str
    default_embedding_model: str
    openai_ready: bool
    onboarding_required: bool
    onboarding_message: str | None
    preferred_llm_provider: ProviderName
    preferred_embedding_provider: Literal["openai", "ollama"]


def get_or_create_app_settings(db: Session) -> AppSettings:
    app_settings = db.get(AppSettings, 1)
    if app_settings is not None:
        return app_settings

    settings = get_settings()
    app_settings = AppSettings(
        id=1,
        default_openai_llm_model=settings.default_cloud_llm_model,
        default_openai_embedding_model=settings.default_cloud_embedding_model,
    )
    db.add(app_settings)
    db.commit()
    db.refresh(app_settings)
    return app_settings


def get_project_provider_config(
    db: Session,
    project_id: Project | UUID | str,
) -> ProjectProviderConfig | None:
    if isinstance(project_id, Project):
        normalized_project_id = project_id.id
    elif isinstance(project_id, UUID):
        normalized_project_id = project_id
    else:
        normalized_project_id = UUID(str(project_id))

    return db.get(ProjectProviderConfig, normalized_project_id)


def update_app_provider_settings(
    db: Session,
    *,
    openai_api_key: str | None = None,
    clear_openai_api_key: bool = False,
    default_openai_llm_model: str | None = None,
    default_openai_embedding_model: str | None = None,
) -> AppSettings:
    app_settings = get_or_create_app_settings(db)

    if clear_openai_api_key:
        app_settings.openai_api_key_encrypted = None
    elif openai_api_key is not None:
        app_settings.openai_api_key_encrypted = encrypt_secret(openai_api_key)

    if default_openai_llm_model is not None:
        app_settings.default_openai_llm_model = default_openai_llm_model.strip()
    if default_openai_embedding_model is not None:
        app_settings.default_openai_embedding_model = default_openai_embedding_model.strip()

    db.add(app_settings)
    db.commit()
    db.refresh(app_settings)
    return app_settings


def update_project_provider_override(
    db: Session,
    project: Project,
    *,
    openai_api_key: str | None = None,
    clear_openai_api_key: bool = False,
) -> ProjectProviderConfig | None:
    provider_config = get_project_provider_config(db, project.id)

    if clear_openai_api_key:
        if provider_config is not None:
            db.delete(provider_config)
            db.commit()
        return None

    if openai_api_key is None:
        return provider_config

    if provider_config is None:
        provider_config = ProjectProviderConfig(project_id=project.id)

    provider_config.openai_api_key_encrypted = encrypt_secret(openai_api_key)
    db.add(provider_config)
    db.commit()
    db.refresh(provider_config)
    return provider_config


def resolve_provider_context(
    db: Session,
    project: Project | None = None,
    *,
    probe_ollama: bool = False,
) -> ProviderResolution:
    settings = get_settings()
    app_settings = get_or_create_app_settings(db)
    project_provider_config = get_project_provider_config(db, project.id) if project is not None else None

    openai_api_key, openai_api_key_source = _resolve_openai_api_key(
        app_settings,
        project_provider_config,
        settings.openai_api_key,
    )
    anthropic_api_key = (settings.anthropic_api_key or "").strip() or None
    ollama_base_url = (settings.ollama_base_url or "").strip() or None
    ollama_available = bool(ollama_base_url)
    if probe_ollama and ollama_available:
        ollama_available = _probe_ollama(ollama_base_url)

    default_openai_llm_model = _normalize_or_fallback(
        app_settings.default_openai_llm_model,
        settings.default_cloud_llm_model,
    )
    default_openai_embedding_model = _normalize_or_fallback(
        app_settings.default_openai_embedding_model,
        settings.default_cloud_embedding_model,
    )

    provider_availability = {
        "openai": bool(openai_api_key),
        "anthropic": bool(anthropic_api_key),
        "ollama": ollama_available,
    }

    openai_ready = provider_availability["openai"]
    onboarding_required = not openai_ready and not provider_availability["ollama"]
    default_llm_model = _select_default_llm_model(
        default_openai_llm_model,
        provider_availability=provider_availability,
        default_local_llm_model=settings.default_local_llm_model,
    )
    default_embedding_model = _select_default_embedding_model(
        default_openai_embedding_model,
        provider_availability=provider_availability,
        default_local_embedding_model=settings.default_local_embedding_model,
    )

    return ProviderResolution(
        openai_api_key=openai_api_key,
        openai_api_key_source=openai_api_key_source,
        anthropic_api_key=anthropic_api_key,
        anthropic_api_key_source="environment" if anthropic_api_key else "none",
        ollama_base_url=ollama_base_url,
        provider_availability=provider_availability,
        default_llm_model=default_llm_model,
        default_embedding_model=default_embedding_model,
        openai_ready=openai_ready,
        onboarding_required=onboarding_required,
        onboarding_message=_build_onboarding_message(onboarding_required),
        preferred_llm_provider=_select_preferred_llm_provider(provider_availability),
        preferred_embedding_provider=_select_preferred_embedding_provider(provider_availability),
    )


def build_model_catalog(provider_resolution: ProviderResolution) -> dict[str, list[dict[str, str | bool]]]:
    return {
        "llm": [
            {
                **option,
                "enabled": provider_resolution.provider_availability[option["provider"]],
            }
            for option in LLM_MODEL_CATALOG
        ],
        "embedding": [
            {
                **option,
                "enabled": provider_resolution.provider_availability[option["provider"]],
            }
            for option in EMBEDDING_MODEL_CATALOG
        ],
    }


def project_has_openai_override(db: Session, project: Project) -> bool:
    provider_config = get_project_provider_config(db, project.id)
    return bool(provider_config and provider_config.openai_api_key_encrypted)


def _resolve_openai_api_key(
    app_settings: AppSettings,
    project_provider_config: ProjectProviderConfig | None,
    environment_api_key: str | None,
) -> tuple[str | None, CredentialSource]:
    if project_provider_config and project_provider_config.openai_api_key_encrypted:
        return decrypt_secret(project_provider_config.openai_api_key_encrypted), "project"

    if app_settings.openai_api_key_encrypted:
        return decrypt_secret(app_settings.openai_api_key_encrypted), "global"

    normalized_environment_api_key = (environment_api_key or "").strip()
    if normalized_environment_api_key:
        return normalized_environment_api_key, "environment"

    return None, "none"


def _normalize_or_fallback(value: str | None, fallback: str) -> str:
    normalized_value = (value or "").strip()
    return normalized_value or fallback


def _probe_ollama(base_url: str) -> bool:
    try:
        response = httpx.get(f"{base_url.rstrip('/')}/api/tags", timeout=2.0)
    except httpx.HTTPError:
        return False
    return response.is_success


def _select_default_llm_model(
    default_openai_llm_model: str,
    *,
    provider_availability: dict[str, bool],
    default_local_llm_model: str,
) -> str:
    if provider_availability.get("openai"):
        return default_openai_llm_model
    if provider_availability.get("ollama"):
        return default_local_llm_model
    # No provider ready: keep OpenAI as the recommendation so the UI surfaces the
    # "configure OpenAI key" onboarding instead of silently picking a model that
    # would fail at runtime.
    return default_openai_llm_model


def _select_default_embedding_model(
    default_openai_embedding_model: str,
    *,
    provider_availability: dict[str, bool],
    default_local_embedding_model: str,
) -> str:
    if provider_availability.get("openai"):
        return default_openai_embedding_model
    if provider_availability.get("ollama"):
        return default_local_embedding_model
    return default_openai_embedding_model


def _select_preferred_llm_provider(provider_availability: dict[str, bool]) -> ProviderName:
    if provider_availability.get("openai"):
        return "openai"
    if provider_availability.get("ollama"):
        return "ollama"
    return "openai"


def _select_preferred_embedding_provider(
    provider_availability: dict[str, bool],
) -> Literal["openai", "ollama"]:
    if provider_availability.get("openai"):
        return "openai"
    if provider_availability.get("ollama"):
        return "ollama"
    return "openai"


def _build_onboarding_message(onboarding_required: bool) -> str | None:
    if onboarding_required:
        return OPENAI_ONBOARDING_MESSAGE
    return None