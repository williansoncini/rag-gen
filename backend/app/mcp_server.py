"""MCP server exposing rag-for-all projects, documents, runs and chat as tools.

Mounted into the FastAPI app at ``/mcp`` using FastMCP's streamable-http transport.
Tools reuse the same in-process services as the REST API so any client speaking
MCP (Claude Desktop, IDE assistants, custom agents) can query projects without
going through HTTP wrappers.
"""

from __future__ import annotations

import logging
from contextlib import contextmanager
from typing import Any, Literal
from uuid import UUID

from fastmcp import FastMCP
from sqlalchemy import select

from app.core.database import SessionLocal
from app.models.document_file import DocumentFile
from app.models.project import Project
from app.models.run import Run, RunArtifact, RunKind, RunStatus
from app.schemas.chat import ChatRequest
from app.services.chat import run_chat_completion

logger = logging.getLogger(__name__)

mcp = FastMCP(
    name="rag-for-all",
    instructions=(
        "Tools to inspect and query a rag-for-all instance: list projects, list "
        "documents, ask questions against a project's indexed knowledge base, and "
        "drill into observability runs (ingestion, query, reindex). Every query "
        "tool returns a run_id that can be used with get_run() to inspect the "
        "full timeline, sources and metrics."
    ),
)


@contextmanager
def _session():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def _project_to_dict(project: Project) -> dict[str, Any]:
    return {
        "id": str(project.id),
        "name": project.name,
        "description": project.description,
        "llm_model": project.llm_model,
        "embedding_model": project.embedding_model,
        "chunk_size": project.chunk_size,
        "chunk_overlap": project.chunk_overlap,
        "created_at": project.created_at.isoformat() if project.created_at else None,
    }


def _document_to_dict(doc: DocumentFile) -> dict[str, Any]:
    return {
        "id": str(doc.id),
        "project_id": str(doc.project_id),
        "filename": doc.filename,
        "status": doc.status.value if hasattr(doc.status, "value") else str(doc.status),
        "created_at": doc.created_at.isoformat() if doc.created_at else None,
    }


def _run_summary_to_dict(run: Run) -> dict[str, Any]:
    return {
        "id": str(run.id),
        "project_id": str(run.project_id) if run.project_id else None,
        "kind": run.kind.value if hasattr(run.kind, "value") else str(run.kind),
        "status": run.status.value if hasattr(run.status, "value") else str(run.status),
        "summary": run.summary,
        "started_at": run.started_at.isoformat() if run.started_at else None,
        "finished_at": run.finished_at.isoformat() if run.finished_at else None,
        "duration_ms": run.duration_ms,
    }


@mcp.tool
def list_projects() -> list[dict[str, Any]]:
    """List every project (RAG knowledge base) configured in this instance."""
    with _session() as db:
        rows = db.scalars(select(Project).order_by(Project.created_at.desc())).all()
        return [_project_to_dict(p) for p in rows]


@mcp.tool
def get_project(project_id: str) -> dict[str, Any]:
    """Return full configuration for a single project, including counts of
    documents and recent runs."""
    pid = UUID(project_id)
    with _session() as db:
        project = db.scalar(select(Project).where(Project.id == pid))
        if project is None:
            raise ValueError(f"Project {project_id} not found")
        documents = db.scalars(
            select(DocumentFile).where(DocumentFile.project_id == pid)
        ).all()
        recent_runs = db.scalars(
            select(Run).where(Run.project_id == pid).order_by(Run.started_at.desc()).limit(5)
        ).all()
        payload = _project_to_dict(project)
        payload["document_count"] = len(documents)
        payload["recent_runs"] = [_run_summary_to_dict(r) for r in recent_runs]
        return payload


@mcp.tool
def list_documents(project_id: str) -> list[dict[str, Any]]:
    """List every uploaded document for a project, with ingestion status."""
    pid = UUID(project_id)
    with _session() as db:
        rows = db.scalars(
            select(DocumentFile)
            .where(DocumentFile.project_id == pid)
            .order_by(DocumentFile.created_at.desc())
        ).all()
        return [_document_to_dict(d) for d in rows]


@mcp.tool
def query_project(
    project_id: str,
    message: str,
    top_k: int = 8,
    retrieval_mode: Literal["semantic", "hybrid"] = "semantic",
    include_debug: bool = False,
) -> dict[str, Any]:
    """Ask a question against a project's indexed knowledge base.

    Returns the LLM answer grounded in retrieved evidence, the cited sources
    (filename, page, excerpt, score), and a ``run_id`` that can be passed to
    ``get_run`` for the full timeline, retrieval debug, and metrics.
    """
    pid = UUID(project_id)
    with _session() as db:
        project = db.scalar(select(Project).where(Project.id == pid))
        if project is None:
            raise ValueError(f"Project {project_id} not found")

        request = ChatRequest(
            message=message,
            top_k=top_k,
            retrieval_mode=retrieval_mode,
            include_debug=include_debug,
        )
        result = run_chat_completion(db=db, project=project, request=request)
        # ``session_id`` may be a UUID; serialise.
        if result.get("session_id") is not None:
            result["session_id"] = str(result["session_id"])
        return result


@mcp.tool
def list_runs(
    project_id: str | None = None,
    kind: Literal["INGESTION", "QUERY", "REINDEX"] | None = None,
    status: Literal["RUNNING", "SUCCEEDED", "FAILED"] | None = None,
    limit: int = 20,
) -> list[dict[str, Any]]:
    """List recent observability runs (ingestion, query, reindex).

    Filter by project_id, kind, or status. Limit defaults to 20 (max 200)."""
    limit = max(1, min(limit, 200))
    stmt = select(Run).order_by(Run.started_at.desc()).limit(limit)
    if project_id is not None:
        stmt = stmt.where(Run.project_id == UUID(project_id))
    if kind is not None:
        stmt = stmt.where(Run.kind == RunKind(kind))
    if status is not None:
        stmt = stmt.where(Run.status == RunStatus(status))
    with _session() as db:
        rows = db.scalars(stmt).all()
        return [_run_summary_to_dict(r) for r in rows]


@mcp.tool
def get_run(run_id: str, include_artifacts: bool = True) -> dict[str, Any]:
    """Return the full timeline of a run: events (with level, message, data),
    artifacts (retrieval_debug, sources, chunks, …) and metrics.

    Set ``include_artifacts=False`` to omit inline artifact payloads when you
    only need the timeline and metadata.
    """
    rid = UUID(run_id)
    with _session() as db:
        run = db.get(Run, rid)
        if run is None:
            raise ValueError(f"Run {run_id} not found")

        events = [
            {
                "seq": ev.seq,
                "level": ev.level,
                "message": ev.message,
                "data": ev.data,
                "created_at": ev.created_at.isoformat() if ev.created_at else None,
            }
            for ev in run.events
        ]

        artifacts: list[dict[str, Any]] = []
        for art in run.artifacts:
            entry: dict[str, Any] = {
                "kind": art.kind,
                "mime": art.mime,
                "size_bytes": art.size_bytes,
                "has_inline": art.inline_json is not None,
                "storage_path": art.storage_path,
            }
            if include_artifacts and art.inline_json is not None:
                entry["inline"] = art.inline_json
            artifacts.append(entry)

        payload = _run_summary_to_dict(run)
        payload.update(
            {
                "parent_run_id": str(run.parent_run_id) if run.parent_run_id else None,
                "document_file_id": str(run.document_file_id) if run.document_file_id else None,
                "chat_session_id": str(run.chat_session_id) if run.chat_session_id else None,
                "error_message": run.error_message,
                "metrics": run.metrics,
                "config_snapshot": run.config_snapshot,
                "events": events,
                "artifacts": artifacts,
            }
        )
        return payload


# ASGI app to mount in FastAPI. ``path="/"`` because we mount under "/mcp".
mcp_app = mcp.http_app(path="/")


def _extract_api_key(headers: list[tuple[bytes, bytes]]) -> str | None:
    for raw_name, raw_value in headers:
        name = raw_name.decode("latin-1").lower()
        if name == "x-api-key":
            return raw_value.decode("latin-1").strip() or None
        if name == "authorization":
            value = raw_value.decode("latin-1").strip()
            if value.lower().startswith("bearer "):
                return value[7:].strip() or None
    return None


def build_authenticated_mcp_app(expected_key: str | None):
    """Wrap the FastMCP ASGI app with a simple bearer/API-key gate.

    When ``expected_key`` is falsy, the inner app is returned unchanged so
    development setups keep working. When set, every request must carry the
    same value either as ``X-API-Key`` header or ``Authorization: Bearer ...``.
    """
    if not expected_key:
        return mcp_app

    async def gated_app(scope, receive, send):
        if scope["type"] != "http":
            await mcp_app(scope, receive, send)
            return
        provided = _extract_api_key(scope.get("headers") or [])
        if provided != expected_key:
            body = b'{"error":"unauthorized","detail":"missing or invalid MCP API key"}'
            await send(
                {
                    "type": "http.response.start",
                    "status": 401,
                    "headers": [
                        (b"content-type", b"application/json"),
                        (b"www-authenticate", b'Bearer realm="mcp"'),
                        (b"content-length", str(len(body)).encode()),
                    ],
                }
            )
            await send({"type": "http.response.body", "body": body, "more_body": False})
            return
        await mcp_app(scope, receive, send)

    # Forward the lifespan so the FastAPI lifespan still works with the wrapper.
    gated_app.lifespan = mcp_app.lifespan  # type: ignore[attr-defined]
    return gated_app
