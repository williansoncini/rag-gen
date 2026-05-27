from fastapi import APIRouter

from app.api.deps import DatabaseSession
from app.core.config import get_settings
from app.schemas.runtime import RuntimeConfigRead
from app.services.provider_settings import build_model_catalog, resolve_provider_context

router = APIRouter()


@router.get("/health")
def healthcheck() -> dict[str, str]:
    return {"status": "ok"}


@router.get("/runtime", response_model=RuntimeConfigRead)
def runtime_config(db: DatabaseSession) -> RuntimeConfigRead:
    settings = get_settings()
    provider_resolution = resolve_provider_context(db, probe_ollama=True)
    return RuntimeConfigRead(
        default_llm_model=provider_resolution.default_llm_model,
        default_embedding_model=provider_resolution.default_embedding_model,
        openai_ready=provider_resolution.openai_ready,
        onboarding_required=provider_resolution.onboarding_required,
        onboarding_message=provider_resolution.onboarding_message,
        preferred_llm_provider=provider_resolution.preferred_llm_provider,
        preferred_embedding_provider=provider_resolution.preferred_embedding_provider,
        default_chunk_size=settings.default_chunk_size,
        default_chunk_overlap=settings.default_chunk_overlap,
        qdrant_hybrid_enabled=settings.qdrant_enable_hybrid,
        provider_availability=provider_resolution.provider_availability,
        model_catalog=build_model_catalog(provider_resolution),
    )
