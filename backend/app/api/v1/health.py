from fastapi import APIRouter

from app.core.config import get_settings
from app.schemas.runtime import RuntimeConfigRead

router = APIRouter()


@router.get("/health")
def healthcheck() -> dict[str, str]:
    return {"status": "ok"}


@router.get("/runtime", response_model=RuntimeConfigRead)
def runtime_config() -> RuntimeConfigRead:
    settings = get_settings()
    return RuntimeConfigRead(
        default_llm_model=settings.default_project_llm_model,
        default_embedding_model=settings.default_project_embedding_model,
        default_chunk_size=settings.default_chunk_size,
        default_chunk_overlap=settings.default_chunk_overlap,
        qdrant_hybrid_enabled=settings.qdrant_enable_hybrid,
        provider_availability=settings.provider_availability,
    )
