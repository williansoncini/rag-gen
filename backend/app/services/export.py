"""Project export bundle.

Packages a project's full state into a single zip archive so the user can
inspect, share or back up everything the platform knows: project config,
documents, chunks (from the last successful ingestion run), and the run
timeline with inline artifacts. Optionally embeds the raw uploaded files.
"""

from __future__ import annotations

import io
import json
import logging
import zipfile
from datetime import datetime, timezone
from pathlib import Path
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.document_file import DocumentFile
from app.models.project import Project
from app.models.run import Run, RunArtifact, RunEvent, RunKind, RunStatus

logger = logging.getLogger(__name__)


def _json_default(value):
    if isinstance(value, datetime):
        return value.isoformat()
    if isinstance(value, UUID):
        return str(value)
    return str(value)


def _dump(payload) -> bytes:
    return json.dumps(payload, indent=2, default=_json_default).encode("utf-8")


def _serialize_project(project: Project) -> dict:
    return {
        "id": str(project.id),
        "name": project.name,
        "description": project.description,
        "chunk_size": project.chunk_size,
        "chunk_overlap": project.chunk_overlap,
        "embedding_model": project.embedding_model,
        "llm_model": project.llm_model,
        "qdrant_collection_name": project.qdrant_collection_name,
        "public_api_key": project.public_api_key,
        "created_at": project.created_at,
    }


def _serialize_document(doc: DocumentFile) -> dict:
    return {
        "id": str(doc.id),
        "project_id": str(doc.project_id),
        "filename": doc.filename,
        "status": doc.status.value if hasattr(doc.status, "value") else str(doc.status),
        "storage_path": doc.storage_path,
        "created_at": doc.created_at,
    }


def _serialize_event(event: RunEvent) -> dict:
    return {
        "id": str(event.id),
        "seq": event.seq,
        "ts": event.ts,
        "level": event.level,
        "phase": event.phase,
        "message": event.message,
        "data": event.data,
    }


def _serialize_artifact(artifact: RunArtifact) -> dict:
    return {
        "id": str(artifact.id),
        "kind": artifact.kind,
        "mime": artifact.mime,
        "size_bytes": artifact.size_bytes,
        "storage_path": artifact.storage_path,
        "created_at": artifact.created_at,
        "inline": artifact.inline_json,
    }


def _serialize_run_summary(run: Run) -> dict:
    return {
        "id": str(run.id),
        "project_id": str(run.project_id) if run.project_id else None,
        "parent_run_id": str(run.parent_run_id) if run.parent_run_id else None,
        "document_file_id": str(run.document_file_id) if run.document_file_id else None,
        "chat_session_id": str(run.chat_session_id) if run.chat_session_id else None,
        "kind": run.kind.value if hasattr(run.kind, "value") else str(run.kind),
        "status": run.status.value if hasattr(run.status, "value") else str(run.status),
        "summary": run.summary,
        "error_message": run.error_message,
        "metrics": run.metrics,
        "started_at": run.started_at,
        "finished_at": run.finished_at,
        "duration_ms": run.duration_ms,
    }


def _serialize_run_detail(run: Run) -> dict:
    payload = _serialize_run_summary(run)
    payload["config_snapshot"] = run.config_snapshot
    payload["events"] = [_serialize_event(event) for event in run.events]
    payload["artifacts"] = [_serialize_artifact(artifact) for artifact in run.artifacts]
    return payload


def _latest_ingestion_chunks(db: Session, document_file_id: UUID) -> dict | list | None:
    """Return the inline `chunks` artifact from the most recent successful ingestion."""
    stmt = (
        select(Run)
        .where(
            Run.document_file_id == document_file_id,
            Run.kind == RunKind.INGESTION,
            Run.status == RunStatus.SUCCEEDED,
        )
        .order_by(Run.started_at.desc())
        .limit(1)
    )
    run = db.scalars(stmt).first()
    if run is None:
        return None
    for artifact in run.artifacts:
        if artifact.kind == "chunks" and artifact.inline_json is not None:
            return artifact.inline_json
    return None


def build_project_export(
    db: Session,
    project: Project,
    *,
    include_files: bool = False,
    include_runs: bool = True,
    run_limit: int = 200,
) -> bytes:
    """Build an in-memory zip with the full project bundle."""
    buffer = io.BytesIO()
    generated_at = datetime.now(timezone.utc)

    documents = db.scalars(
        select(DocumentFile)
        .where(DocumentFile.project_id == project.id)
        .order_by(DocumentFile.created_at.asc())
    ).all()

    runs: list[Run] = []
    if include_runs:
        runs = list(
            db.scalars(
                select(Run)
                .where(Run.project_id == project.id)
                .order_by(Run.started_at.desc())
                .limit(run_limit)
            ).all()
        )

    with zipfile.ZipFile(buffer, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr(
            "README.md",
            _build_readme(
                project,
                generated_at=generated_at,
                document_count=len(documents),
                run_count=len(runs),
                include_files=include_files,
                include_runs=include_runs,
            ),
        )

        zf.writestr(
            "manifest.json",
            _dump(
                {
                    "generated_at": generated_at,
                    "project_id": str(project.id),
                    "project_name": project.name,
                    "document_count": len(documents),
                    "run_count": len(runs),
                    "include_files": include_files,
                    "include_runs": include_runs,
                    "format_version": 1,
                }
            ),
        )

        zf.writestr("project.json", _dump(_serialize_project(project)))

        zf.writestr(
            "documents/index.json",
            _dump([_serialize_document(doc) for doc in documents]),
        )

        for doc in documents:
            chunks = _latest_ingestion_chunks(db, doc.id)
            if chunks is not None:
                zf.writestr(f"documents/chunks/{doc.id}.json", _dump(chunks))

            if include_files and doc.storage_path:
                try:
                    raw = Path(doc.storage_path).read_bytes()
                    safe_name = f"{doc.id}__{Path(doc.filename).name}"
                    zf.writestr(f"documents/files/{safe_name}", raw)
                except OSError as exc:
                    logger.warning(
                        "export: could not include raw file %s: %s",
                        doc.storage_path,
                        exc,
                    )

        if include_runs:
            zf.writestr(
                "runs/index.json",
                _dump([_serialize_run_summary(run) for run in runs]),
            )
            for run in runs:
                zf.writestr(f"runs/{run.id}.json", _dump(_serialize_run_detail(run)))

    return buffer.getvalue()


def _build_readme(
    project: Project,
    *,
    generated_at: datetime,
    document_count: int,
    run_count: int,
    include_files: bool,
    include_runs: bool,
) -> str:
    return (
        f"# Export: {project.name}\n\n"
        f"- Project ID: `{project.id}`\n"
        f"- Generated at: `{generated_at.isoformat()}`\n"
        f"- Documents: {document_count}\n"
        f"- Runs included: {run_count if include_runs else 0}\n"
        f"- Raw files included: {'yes' if include_files else 'no'}\n\n"
        "## Layout\n\n"
        "```\n"
        "manifest.json              # export metadata\n"
        "project.json               # project config snapshot\n"
        "documents/\n"
        "  index.json               # all DocumentFile records\n"
        "  chunks/<doc_id>.json     # chunks artifact from latest successful ingestion\n"
        "  files/<doc_id>__<name>   # raw uploaded files (when include_files=true)\n"
        "runs/\n"
        "  index.json               # run summaries (most recent first)\n"
        "  <run_id>.json            # full run detail: config, events, inline artifacts\n"
        "```\n\n"
        "## Reproducibility\n\n"
        "Each run's `config_snapshot` captures the LLM and embedding model, chunking\n"
        "parameters and retrieval mode used at that moment. Combined with the chunks\n"
        "artifact and run events you have everything needed to audit or replay the\n"
        "pipeline.\n"
    )
