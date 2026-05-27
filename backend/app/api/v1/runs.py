"""Runs API: timeline, artifacts and replay surface for observability."""

from __future__ import annotations

from typing import Any
from uuid import UUID

from fastapi import APIRouter, HTTPException, Query, status
from fastapi.responses import JSONResponse, Response
from sqlalchemy import select

from app.api.deps import DatabaseSession
from app.models.run import Run, RunArtifact, RunKind, RunStatus
from app.schemas.runs import (
    RunArtifactRead,
    RunDetailRead,
    RunEventRead,
    RunSummaryRead,
)

router = APIRouter()


def _to_artifact_summary(artifact: RunArtifact) -> RunArtifactRead:
    return RunArtifactRead(
        id=artifact.id,
        kind=artifact.kind,
        mime=artifact.mime,
        size_bytes=artifact.size_bytes,
        has_inline=artifact.inline_json is not None,
        storage_path=artifact.storage_path,
        created_at=artifact.created_at,
    )


@router.get("", response_model=list[RunSummaryRead])
def list_runs(
    db: DatabaseSession,
    project_id: UUID | None = Query(default=None),
    kind: RunKind | None = Query(default=None),
    status_filter: RunStatus | None = Query(default=None, alias="status"),
    parent_run_id: UUID | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=500),
) -> list[Run]:
    stmt = select(Run).order_by(Run.started_at.desc()).limit(limit)
    if project_id is not None:
        stmt = stmt.where(Run.project_id == project_id)
    if kind is not None:
        stmt = stmt.where(Run.kind == kind)
    if status_filter is not None:
        stmt = stmt.where(Run.status == status_filter)
    if parent_run_id is not None:
        stmt = stmt.where(Run.parent_run_id == parent_run_id)
    return list(db.scalars(stmt).all())


@router.get("/{run_id}", response_model=RunDetailRead)
def get_run(run_id: UUID, db: DatabaseSession) -> RunDetailRead:
    run = db.get(Run, run_id)
    if run is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Run not found")

    events = [RunEventRead.model_validate(event) for event in run.events]
    artifacts = [_to_artifact_summary(artifact) for artifact in run.artifacts]

    return RunDetailRead(
        id=run.id,
        project_id=run.project_id,
        parent_run_id=run.parent_run_id,
        document_file_id=run.document_file_id,
        chat_session_id=run.chat_session_id,
        kind=run.kind.value if hasattr(run.kind, "value") else str(run.kind),
        status=run.status.value if hasattr(run.status, "value") else str(run.status),
        summary=run.summary,
        error_message=run.error_message,
        metrics=run.metrics,
        config_snapshot=run.config_snapshot,
        started_at=run.started_at,
        finished_at=run.finished_at,
        duration_ms=run.duration_ms,
        events=events,
        artifacts=artifacts,
    )


@router.get("/{run_id}/artifacts/{kind}")
def get_run_artifact(run_id: UUID, kind: str, db: DatabaseSession) -> Response:
    artifact = db.scalar(
        select(RunArtifact)
        .where(RunArtifact.run_id == run_id, RunArtifact.kind == kind)
        .order_by(RunArtifact.created_at.desc())
    )
    if artifact is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Artifact not found")

    if artifact.inline_json is not None:
        payload: Any = artifact.inline_json
        return JSONResponse(content=payload, media_type=artifact.mime or "application/json")

    if artifact.storage_path:
        # File-backed artifacts are not exposed yet to keep the surface narrow.
        raise HTTPException(
            status_code=status.HTTP_501_NOT_IMPLEMENTED,
            detail="File-backed artifact download is not implemented yet",
        )

    raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Artifact has no payload")
