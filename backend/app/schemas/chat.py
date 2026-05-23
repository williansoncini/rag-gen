from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, Field


class ChatRequest(BaseModel):
    message: str = Field(min_length=1, max_length=8000)
    session_id: UUID | None = None
    retrieval_mode: Literal["semantic", "hybrid"] = "semantic"
    top_k: int = Field(default=8, ge=1, le=12)


class PublicQueryRequest(BaseModel):
    message: str = Field(min_length=1, max_length=8000)
    session_id: UUID | None = None
    retrieval_mode: Literal["semantic", "hybrid"] = "semantic"
    top_k: int = Field(default=8, ge=1, le=12)
    stream: bool = False


class PublicQueryResponse(BaseModel):
    answer: str
    session_id: UUID | None
    sources: list[dict[str, Any]] = Field(default_factory=list)
