from __future__ import annotations

from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class EvalDatasetItem(BaseModel):
    question: str = Field(..., min_length=1, max_length=2000)
    expected_keywords: list[str] = Field(default_factory=list)
    expected_filenames: list[str] = Field(default_factory=list)
    top_k: int | None = Field(default=None, ge=1, le=12)
    retrieval_mode: Literal["semantic", "hybrid"] | None = None


class EvalDatasetCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=1000)
    items: list[EvalDatasetItem] = Field(default_factory=list)


class EvalDatasetRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    project_id: UUID
    name: str
    description: str | None
    items: list[EvalDatasetItem]
    item_count: int
    created_at: datetime


class EvalRunResponse(BaseModel):
    status: Literal["queued"]
    dataset_id: UUID
    item_count: int
