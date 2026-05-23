from pydantic import BaseModel


class RuntimeConfigRead(BaseModel):
    default_llm_model: str
    default_embedding_model: str
    default_chunk_size: int
    default_chunk_overlap: int
    qdrant_hybrid_enabled: bool
    provider_availability: dict[str, bool]
