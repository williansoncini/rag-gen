from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, Field


class SourceCitationRead(BaseModel):
    score: float
    semantic_score: float | None = None
    lexical_score: float | None = None
    information_score: float | None = None
    low_information: bool | None = None
    filename: str | None = None
    page_number: int | None = None
    document_file_id: str | None = None
    excerpt: str


class RetrievalCandidateRead(SourceCitationRead):
    selected: bool
    rejection_reason: str | None = None
    content_length: int


class ChatDebugRead(BaseModel):
    question: str
    query_terms: list[str] = Field(default_factory=list)
    profile_query: bool = False
    retrieval_mode: Literal["semantic", "hybrid"]
    query_mode: Literal["default", "hybrid"]
    candidate_pool_size: int
    raw_candidate_count: int
    ranked_candidate_count: int
    selected_count: int
    context_char_count: int
    no_evidence_reason: str | None = None
    answer_guard_triggered: bool = False
    context_preview: str
    final_answer_excerpt: str | None = None
    top_candidates: list[RetrievalCandidateRead] = Field(default_factory=list)


class ChatRequest(BaseModel):
    message: str = Field(min_length=1, max_length=8000)
    session_id: UUID | None = None
    retrieval_mode: Literal["semantic", "hybrid"] = "semantic"
    top_k: int = Field(default=8, ge=1, le=12)
    include_debug: bool = False


class PublicQueryRequest(BaseModel):
    message: str = Field(min_length=1, max_length=8000)
    session_id: UUID | None = None
    retrieval_mode: Literal["semantic", "hybrid"] = "semantic"
    top_k: int = Field(default=8, ge=1, le=12)
    stream: bool = False
    include_debug: bool = False


class PublicQueryResponse(BaseModel):
    answer: str
    session_id: UUID | None
    run_id: str | None = None
    sources: list[SourceCitationRead] = Field(default_factory=list)
    debug: ChatDebugRead | None = None
