from pydantic import BaseModel


class RuntimeModelOptionRead(BaseModel):
    label: str
    value: str
    provider: str
    enabled: bool


class RuntimeModelCatalogRead(BaseModel):
    llm: list[RuntimeModelOptionRead]
    embedding: list[RuntimeModelOptionRead]


class RuntimeConfigRead(BaseModel):
    default_llm_model: str
    default_embedding_model: str
    openai_ready: bool
    onboarding_required: bool
    onboarding_message: str | None = None
    preferred_llm_provider: str
    preferred_embedding_provider: str
    default_chunk_size: int
    default_chunk_overlap: int
    qdrant_hybrid_enabled: bool
    provider_availability: dict[str, bool]
    model_catalog: RuntimeModelCatalogRead
