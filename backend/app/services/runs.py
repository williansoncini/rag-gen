"""Run telemetry facade.

`start_run(...)` returns a `RunHandle` whose methods (`emit`, `attach_artifact`,
`add_metrics`, `succeed`, `fail`) each open a short-lived DB session. That keeps
the caller code simple while still being safe across long-running background
jobs and streaming generators.

Example:

    run = start_run(kind=RunKind.INGESTION, project_id=project.id,
                    document_file_id=document_file.id,
                    config_snapshot={"chunk_size": project.chunk_size, ...})
    try:
        run.emit("parse", "Calling unstructured", data={"path": str(file_path)})
        ...
        run.attach_artifact("chunks", chunks_payload)
        run.add_metrics(chunks=len(nodes), tokens_estimate=...)
        run.succeed(summary=f"Indexed {len(nodes)} chunks from {filename}")
    except Exception as exc:
        run.fail(str(exc))
        raise
"""

from __future__ import annotations

import json
import logging
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any

from sqlalchemy.orm import Session

from app.core.database import SessionLocal
from app.models.run import Run, RunArtifact, RunEvent, RunKind, RunStatus

logger = logging.getLogger(__name__)


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _json_size(value: Any) -> int:
    try:
        return len(json.dumps(value, ensure_ascii=False, default=str).encode("utf-8"))
    except (TypeError, ValueError):
        return 0


@dataclass
class RunHandle:
    """Lightweight in-memory handle. Owns no DB session."""

    id: uuid.UUID
    kind: RunKind
    project_id: uuid.UUID | None
    _seq: int = field(default=0, init=False)
    _metrics: dict[str, Any] = field(default_factory=dict, init=False)

    # ---- event emission --------------------------------------------------
    def emit(
        self,
        phase: str,
        message: str,
        *,
        level: str = "info",
        data: dict[str, Any] | None = None,
    ) -> None:
        self._seq += 1
        event = RunEvent(
            run_id=self.id,
            seq=self._seq,
            phase=phase,
            message=message,
            level=level,
            data=data,
            ts=_utcnow(),
        )
        try:
            with SessionLocal() as db:
                db.add(event)
                db.commit()
        except Exception:  # noqa: BLE001
            # Telemetry must never break the caller.
            logger.exception("Failed to persist run event for run %s", self.id)

    def warn(self, phase: str, message: str, data: dict[str, Any] | None = None) -> None:
        self.emit(phase, message, level="warn", data=data)

    def error(self, phase: str, message: str, data: dict[str, Any] | None = None) -> None:
        self.emit(phase, message, level="error", data=data)

    # ---- artifacts -------------------------------------------------------
    def attach_artifact(
        self,
        kind: str,
        payload: Any,
        *,
        mime: str = "application/json",
        storage_path: str | None = None,
    ) -> None:
        size = _json_size(payload) if storage_path is None else 0
        artifact = RunArtifact(
            run_id=self.id,
            kind=kind,
            mime=mime,
            size_bytes=size,
            inline_json=payload if storage_path is None else None,
            storage_path=storage_path,
        )
        try:
            with SessionLocal() as db:
                db.add(artifact)
                db.commit()
        except Exception:  # noqa: BLE001
            logger.exception("Failed to persist run artifact %s for run %s", kind, self.id)

    # ---- metrics ---------------------------------------------------------
    def add_metrics(self, **values: Any) -> None:
        """Merge keys into the run's metrics JSON. Last write wins per key."""
        if not values:
            return
        self._metrics.update(values)
        try:
            with SessionLocal() as db:
                run = db.get(Run, self.id)
                if run is None:
                    return
                merged = dict(run.metrics or {})
                merged.update(values)
                run.metrics = merged
                db.add(run)
                db.commit()
        except Exception:  # noqa: BLE001
            logger.exception("Failed to update metrics for run %s", self.id)

    # ---- terminal states -------------------------------------------------
    def succeed(self, *, summary: str | None = None) -> None:
        self._finish(RunStatus.SUCCEEDED, summary=summary, error_message=None)

    def fail(self, error: str, *, summary: str | None = None) -> None:
        self._finish(RunStatus.FAILED, summary=summary, error_message=error)
        # Also record the error as the last event so the timeline tells the
        # whole story without needing to read both fields.
        self.error("finish", error)

    def _finish(
        self,
        status: RunStatus,
        *,
        summary: str | None,
        error_message: str | None,
    ) -> None:
        try:
            with SessionLocal() as db:
                run = db.get(Run, self.id)
                if run is None:
                    return
                finished_at = _utcnow()
                started_at = run.started_at
                if started_at is not None and started_at.tzinfo is None:
                    started_at = started_at.replace(tzinfo=timezone.utc)
                if started_at is not None:
                    run.duration_ms = int((finished_at - started_at).total_seconds() * 1000)
                run.finished_at = finished_at
                run.status = status
                if summary is not None:
                    run.summary = summary[:500]
                if error_message is not None:
                    run.error_message = error_message
                db.add(run)
                db.commit()
        except Exception:  # noqa: BLE001
            logger.exception("Failed to finalize run %s", self.id)


def start_run(
    *,
    kind: RunKind,
    project_id: uuid.UUID | None = None,
    parent_run_id: uuid.UUID | None = None,
    document_file_id: uuid.UUID | None = None,
    chat_session_id: uuid.UUID | None = None,
    config_snapshot: dict[str, Any] | None = None,
    summary: str | None = None,
    db: Session | None = None,
) -> RunHandle:
    """Create a Run row and return an in-memory handle."""
    run = Run(
        kind=kind,
        project_id=project_id,
        parent_run_id=parent_run_id,
        document_file_id=document_file_id,
        chat_session_id=chat_session_id,
        config_snapshot=config_snapshot,
        summary=summary[:500] if summary else None,
        status=RunStatus.RUNNING,
        started_at=_utcnow(),
    )

    if db is not None:
        db.add(run)
        db.commit()
        db.refresh(run)
    else:
        with SessionLocal() as own_db:
            own_db.add(run)
            own_db.commit()
            own_db.refresh(run)

    return RunHandle(id=run.id, kind=kind, project_id=project_id)
