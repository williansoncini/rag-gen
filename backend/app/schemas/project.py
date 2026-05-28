from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.core.config import get_settings

settings = get_settings()


class ProjectCreate(BaseModel):
    name: str = Field(min_length=2, max_length=200)
    description: str | None = Field(default=None, max_length=2000)
    chunk_size: int = Field(default=settings.default_chunk_size, ge=100, le=4000)
    chunk_overlap: int = Field(default=settings.default_chunk_overlap, ge=0, le=1000)
    embedding_model: str | None = None
    llm_model: str | None = None

    @model_validator(mode="after")
    def validate_chunk_settings(self) -> "ProjectCreate":
        if self.chunk_overlap >= self.chunk_size:
            raise ValueError("chunk_overlap must be smaller than chunk_size")
        return self


class ProjectUpdate(BaseModel):
    description: str | None = Field(default=None, max_length=2000)
    chunk_size: int | None = Field(default=None, ge=100, le=4000)
    chunk_overlap: int | None = Field(default=None, ge=0, le=1000)
    embedding_model: str | None = None
    llm_model: str | None = None


class ProjectRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    name: str
    description: str | None
    chunk_size: int
    chunk_overlap: int
    embedding_model: str
    llm_model: str
    qdrant_collection_name: str
    public_api_key: str
    created_at: datetime


class ProjectReindexResponse(BaseModel):
    status: str
    queued_files: int


class VectorMapPoint(BaseModel):
    id: str
    x: float
    y: float
    doc_name: str
    text_preview: str
    page_number: int | None = None
