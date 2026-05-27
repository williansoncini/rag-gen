from functools import lru_cache

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    app_name: str = "RAG Builder API"
    api_prefix: str = "/api"
    database_url: str = Field(
        default="postgresql+psycopg://ragbuilder:ragbuilder@localhost:5432/rag_builder",
        alias="DATABASE_URL",
    )
    qdrant_url: str = Field(default="http://localhost:6333", alias="QDRANT_URL")
    redis_url: str = Field(default="redis://localhost:6379/0", alias="REDIS_URL")
    unstructured_url: str = Field(
        default="http://localhost:8000", alias="UNSTRUCTURED_URL"
    )
    upload_dir: str = Field(default="/tmp/rag-builder/uploads", alias="UPLOAD_DIR")
    ollama_base_url: str = Field(
        default="http://localhost:11434", alias="OLLAMA_BASE_URL"
    )
    default_cloud_llm_model: str = Field(
        default="openai/gpt-4o-mini",
        alias="DEFAULT_CLOUD_LLM_MODEL",
    )
    default_anthropic_llm_model: str = Field(
        default="anthropic/claude-3-7-sonnet-latest",
        alias="DEFAULT_ANTHROPIC_LLM_MODEL",
    )
    default_cloud_embedding_model: str = Field(
        default="openai/text-embedding-3-large",
        alias="DEFAULT_CLOUD_EMBEDDING_MODEL",
    )
    default_local_llm_model: str = Field(
        default="ollama/qwen2.5:0.5b",
        alias="DEFAULT_LOCAL_LLM_MODEL",
    )
    default_local_embedding_model: str = Field(
        default="ollama/mxbai-embed-large",
        alias="DEFAULT_LOCAL_EMBEDDING_MODEL",
    )
    default_chunk_size: int = Field(default=1200, alias="DEFAULT_CHUNK_SIZE")
    default_chunk_overlap: int = Field(default=200, alias="DEFAULT_CHUNK_OVERLAP")
    openai_api_key: str | None = Field(default=None, alias="OPENAI_API_KEY")
    anthropic_api_key: str | None = Field(default=None, alias="ANTHROPIC_API_KEY")
    settings_encryption_key: str | None = Field(
        default=None,
        alias="SETTINGS_ENCRYPTION_KEY",
    )
    allowed_origins_raw: str = Field(
        default="http://localhost:3000", alias="ALLOWED_ORIGINS"
    )
    qdrant_enable_hybrid: bool = Field(
        default=False,
        alias="QDRANT_ENABLE_HYBRID",
    )
    default_retrieval_mode: str = Field(
        default="semantic",
        alias="DEFAULT_RETRIEVAL_MODE",
    )
    retrieval_candidate_multiplier: int = Field(
        default=3,
        alias="RETRIEVAL_CANDIDATE_MULTIPLIER",
    )
    retrieval_min_score: float = Field(
        default=0.35,
        alias="RETRIEVAL_MIN_SCORE",
    )
    retrieval_min_lexical_overlap: float = Field(
        default=0.12,
        alias="RETRIEVAL_MIN_LEXICAL_OVERLAP",
    )
    retrieval_max_context_chars: int = Field(
        default=7000,
        alias="RETRIEVAL_MAX_CONTEXT_CHARS",
    )
    minimum_element_chars: int = Field(
        default=40,
        alias="MINIMUM_ELEMENT_CHARS",
    )
    mcp_api_key: str | None = Field(
        default=None,
        alias="MCP_API_KEY",
        description="If set, the /mcp endpoint requires this key via X-API-Key or Authorization: Bearer header.",
    )

    model_config = SettingsConfigDict(case_sensitive=False, extra="ignore")

    @property
    def allowed_origins(self) -> list[str]:
        return [origin.strip() for origin in self.allowed_origins_raw.split(",") if origin.strip()]

    @property
    def supported_upload_extensions(self) -> tuple[str, ...]:
        return (".pdf", ".txt", ".md", ".markdown")

    @property
    def provider_availability(self) -> dict[str, bool]:
        return {
            "ollama": bool(self.ollama_base_url),
            "openai": bool(self.openai_api_key),
            "anthropic": bool(self.anthropic_api_key),
        }

    @property
    def default_project_llm_model(self) -> str:
        if self.openai_api_key:
            return self.default_cloud_llm_model
        if self.anthropic_api_key:
            return self.default_anthropic_llm_model
        return self.default_local_llm_model

    @property
    def default_project_embedding_model(self) -> str:
        if self.openai_api_key:
            return self.default_cloud_embedding_model
        return self.default_local_embedding_model


@lru_cache
def get_settings() -> Settings:
    return Settings()
