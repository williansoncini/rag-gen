"""Pydantic schemas for the Run observability API."""

from __future__ import annotations

from datetime import datetime
from typing import Any
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class RunEventRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    seq: int
    ts: datetime
    level: str
    phase: str
    message: str
    data: dict[str, Any] | None = None


class RunArtifactRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    kind: str
    mime: str
    size_bytes: int
    has_inline: bool = Field(default=False)
    storage_path: str | None = None
    created_at: datetime


class RunSummaryRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    project_id: UUID | None
    parent_run_id: UUID | None
    document_file_id: UUID | None
    chat_session_id: UUID | None
    kind: str
    status: str
    summary: str | None
    error_message: str | None
    metrics: dict[str, Any] | None
    started_at: datetime
    finished_at: datetime | None
    duration_ms: int | None


class RunDetailRead(RunSummaryRead):
    config_snapshot: dict[str, Any] | None = None
    events: list[RunEventRead] = Field(default_factory=list)
    artifacts: list[RunArtifactRead] = Field(default_factory=list)
