import json
import shutil
import uuid
from pathlib import Path
from uuid import UUID

import numpy as np
from fastapi import APIRouter, BackgroundTasks, File, HTTPException, Query, UploadFile, status
from fastapi.responses import Response, StreamingResponse
from sklearn.decomposition import PCA
from sqlalchemy import select

from app.api.deps import (
    DatabaseSession,
    get_project_or_404,
    resolve_provider_context_for_models,
    validate_model_selection_or_400,
    validate_project_runtime_or_400,
)
from app.core.config import get_settings
from app.core.security import build_qdrant_collection_name, generate_public_api_key
from app.models.document_file import DocumentFile
from app.models.project import Project
from app.schemas.chat import ChatRequest
from app.schemas.document_file import DocumentFileRead
from app.schemas.project import ProjectCreate, ProjectRead, ProjectReindexResponse, ProjectUpdate, VectorMapPoint
from app.schemas.settings import ProjectProviderSettingsRead, ProjectProviderSettingsUpdate
from app.services.chat import stream_chat_response
from app.services.export import build_project_export
from app.services.ingestion import ingest_document_file, reindex_project_documents
from app.services.qdrant import get_qdrant_client
from app.services.provider_settings import (
    project_has_openai_override,
    resolve_provider_context,
    update_project_provider_override,
)

router = APIRouter()


@router.get("", response_model=list[ProjectRead])
def list_projects(db: DatabaseSession) -> list[Project]:
    projects = db.scalars(select(Project).order_by(Project.created_at.desc())).all()
    return list(projects)


@router.post("", response_model=ProjectRead, status_code=status.HTTP_201_CREATED)
def create_project(payload: ProjectCreate, db: DatabaseSession) -> Project:
    base_provider_resolution = resolve_provider_context(db)
    llm_model = payload.llm_model or base_provider_resolution.default_llm_model
    embedding_model = payload.embedding_model or base_provider_resolution.default_embedding_model
    provider_resolution = resolve_provider_context_for_models(db, llm_model, embedding_model)
    validate_model_selection_or_400(llm_model, embedding_model, provider_resolution)

    project_id = uuid.uuid4()
    project = Project(
        id=project_id,
        name=payload.name,
        description=payload.description,
        chunk_size=payload.chunk_size,
        chunk_overlap=payload.chunk_overlap,
        embedding_model=embedding_model,
        llm_model=llm_model,
        qdrant_collection_name=build_qdrant_collection_name(payload.name, str(project_id)),
        public_api_key=generate_public_api_key(),
    )
    db.add(project)
    db.commit()
    db.refresh(project)
    return project


@router.patch("/{project_id}", response_model=ProjectRead)
def update_project(project_id: UUID, payload: ProjectUpdate, db: DatabaseSession) -> Project:
    project = get_project_or_404(db, project_id)
    changes = payload.model_dump(exclude_unset=True)
    if not changes:
        return project

    next_chunk_size = changes.get("chunk_size", project.chunk_size)
    next_chunk_overlap = changes.get("chunk_overlap", project.chunk_overlap)
    if next_chunk_overlap >= next_chunk_size:
        raise HTTPException(status_code=400, detail="chunk_overlap must be smaller than chunk_size")

    next_llm_model = changes.get("llm_model", project.llm_model)
    next_embedding_model = changes.get("embedding_model", project.embedding_model)
    provider_resolution = resolve_provider_context_for_models(
        db,
        next_llm_model,
        next_embedding_model,
        project,
    )
    validate_model_selection_or_400(
        next_llm_model,
        next_embedding_model,
        provider_resolution,
    )

    for field, value in changes.items():
        setattr(project, field, value)

    db.add(project)
    db.commit()
    db.refresh(project)
    return project


@router.get("/{project_id}", response_model=ProjectRead)
def get_project(project_id: UUID, db: DatabaseSession) -> Project:
    return get_project_or_404(db, project_id)


@router.post(
    "/{project_id}/upload",
    response_model=list[DocumentFileRead],
    status_code=status.HTTP_202_ACCEPTED,
)
def upload_project_files(
    project_id: UUID,
    background_tasks: BackgroundTasks,
    db: DatabaseSession,
    files: list[UploadFile] = File(...),
) -> list[DocumentFile]:
    settings = get_settings()
    project = get_project_or_404(db, project_id)
    validate_project_runtime_or_400(db, project)

    if not files:
        raise HTTPException(status_code=400, detail="At least one file is required")

    for upload in files:
        suffix = Path(upload.filename or "").suffix.lower()
        if suffix not in settings.supported_upload_extensions:
            raise HTTPException(
                status_code=400,
                detail=f"Unsupported file type: {upload.filename}",
            )

    target_dir = Path(settings.upload_dir) / str(project.id)
    target_dir.mkdir(parents=True, exist_ok=True)

    stored_records: list[DocumentFile] = []
    for upload in files:
        suffix = Path(upload.filename or "").suffix.lower()
        stored_name = f"{uuid.uuid4()}{suffix}"
        target_path = target_dir / stored_name
        with target_path.open("wb") as output_stream:
            shutil.copyfileobj(upload.file, output_stream)

        record = DocumentFile(
            project_id=project.id,
            filename=upload.filename or stored_name,
            storage_path=str(target_path),
        )
        db.add(record)
        db.flush()
        stored_records.append(record)
        upload.file.close()

    db.commit()
    for record in stored_records:
        background_tasks.add_task(ingest_document_file, str(record.id))
        db.refresh(record)
    return stored_records


@router.get("/{project_id}/files", response_model=list[DocumentFileRead])
def list_project_files(project_id: UUID, db: DatabaseSession) -> list[DocumentFile]:
    get_project_or_404(db, project_id)
    files = db.scalars(
        select(DocumentFile)
        .where(DocumentFile.project_id == project_id)
        .order_by(DocumentFile.created_at.desc())
    ).all()
    return list(files)


@router.post(
    "/{project_id}/reindex",
    response_model=ProjectReindexResponse,
    status_code=status.HTTP_202_ACCEPTED,
)
def reindex_project(project_id: UUID, background_tasks: BackgroundTasks, db: DatabaseSession) -> ProjectReindexResponse:
    project = get_project_or_404(db, project_id)
    validate_project_runtime_or_400(db, project)

    queued_files = len(
        db.scalars(select(DocumentFile.id).where(DocumentFile.project_id == project.id)).all()
    )
    background_tasks.add_task(reindex_project_documents, str(project.id))
    return ProjectReindexResponse(status="queued", queued_files=queued_files)


@router.post(
    "/{project_id}/files/{file_id}/reindex",
    response_model=ProjectReindexResponse,
    status_code=status.HTTP_202_ACCEPTED,
)
def reindex_project_file(
    project_id: UUID,
    file_id: UUID,
    background_tasks: BackgroundTasks,
    db: DatabaseSession,
) -> ProjectReindexResponse:
    """Re-run ingestion for a single document, useful to regenerate the
    ``chunks`` artifact on uploads ingested before the observability layer."""
    project = get_project_or_404(db, project_id)
    validate_project_runtime_or_400(db, project)

    record = db.scalar(
        select(DocumentFile).where(
            DocumentFile.id == file_id,
            DocumentFile.project_id == project.id,
        )
    )
    if record is None:
        raise HTTPException(status_code=404, detail="Document not found in this project")

    background_tasks.add_task(ingest_document_file, str(record.id))
    return ProjectReindexResponse(status="queued", queued_files=1)


@router.get("/{project_id}/provider-settings", response_model=ProjectProviderSettingsRead)
def get_project_provider_settings(project_id: UUID, db: DatabaseSession) -> ProjectProviderSettingsRead:
    project = get_project_or_404(db, project_id)
    provider_resolution = resolve_provider_context(db, project)
    return ProjectProviderSettingsRead(
        project_id=project.id,
        openai_api_key_override_configured=project_has_openai_override(db, project),
        effective_openai_api_key_configured=bool(provider_resolution.openai_api_key),
        effective_openai_api_key_source=provider_resolution.openai_api_key_source,
    )


@router.patch("/{project_id}/provider-settings", response_model=ProjectProviderSettingsRead)
def update_project_provider_settings(
    project_id: UUID,
    payload: ProjectProviderSettingsUpdate,
    db: DatabaseSession,
) -> ProjectProviderSettingsRead:
    project = get_project_or_404(db, project_id)

    try:
        update_project_provider_override(
            db,
            project,
            openai_api_key=payload.openai_api_key,
            clear_openai_api_key=payload.clear_openai_api_key,
        )
        provider_resolution = resolve_provider_context_for_models(
            db,
            project.llm_model,
            project.embedding_model,
            project,
        )
        validate_model_selection_or_400(project.llm_model, project.embedding_model, provider_resolution)
    except HTTPException:
        raise
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    refreshed_provider_resolution = resolve_provider_context(db, project)
    return ProjectProviderSettingsRead(
        project_id=project.id,
        openai_api_key_override_configured=project_has_openai_override(db, project),
        effective_openai_api_key_configured=bool(refreshed_provider_resolution.openai_api_key),
        effective_openai_api_key_source=refreshed_provider_resolution.openai_api_key_source,
    )


@router.post("/{project_id}/chat")
def chat_with_project(project_id: UUID, payload: ChatRequest, db: DatabaseSession) -> StreamingResponse:
    project = get_project_or_404(db, project_id)
    validate_project_runtime_or_400(db, project)
    stream = stream_chat_response(db=db, project=project, request=payload)
    return StreamingResponse(
        stream,
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
        },
    )


@router.get("/{project_id}/export")
def export_project(
    project_id: UUID,
    db: DatabaseSession,
    include_files: bool = Query(False, description="Include raw uploaded files in the bundle"),
    include_runs: bool = Query(True, description="Include run timeline and artifacts"),
    run_limit: int = Query(200, ge=1, le=2000, description="Maximum runs to include"),
) -> Response:
    project = get_project_or_404(db, project_id)
    payload = build_project_export(
        db,
        project,
        include_files=include_files,
        include_runs=include_runs,
        run_limit=run_limit,
    )
    safe_name = "".join(c if c.isalnum() or c in "-_" else "-" for c in project.name).strip("-") or "project"
    filename = f"{safe_name}-{project.id}.zip"
    return Response(
        content=payload,
        media_type="application/zip",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "Content-Length": str(len(payload)),
        },
    )


@router.get("/{project_id}/vectors/map", response_model=list[VectorMapPoint])
def get_vectors_map(
    project_id: UUID,
    db: DatabaseSession,
    max_points: int = Query(default=2000, ge=1, le=5000),
) -> list[VectorMapPoint]:
    """Return PCA-projected 2D coordinates for every indexed chunk in the project."""
    project = get_project_or_404(db, project_id)
    client = get_qdrant_client()

    try:
        info = client.get_collection(project.qdrant_collection_name)
    except Exception:
        return []

    if (info.points_count or 0) == 0:
        return []

    # Scroll all points (with vectors) in batches.
    all_records: list = []
    offset = None
    batch_size = min(500, max_points)
    while len(all_records) < max_points:
        batch, next_offset = client.scroll(
            collection_name=project.qdrant_collection_name,
            with_vectors=True,
            with_payload=True,
            limit=batch_size,
            offset=offset,
        )
        all_records.extend(batch)
        if next_offset is None:
            break
        offset = next_offset

    all_records = all_records[:max_points]

    # Filter out records without a usable dense vector.
    valid = []
    for rec in all_records:
        v = rec.vector
        if v is None:
            continue
        if isinstance(v, dict):
            v = next(iter(v.values()), None)
        if v is not None:
            valid.append((rec, v))

    if len(valid) < 2:
        return []

    vectors_np = np.array([v for _, v in valid], dtype=np.float32)
    n_components = min(2, vectors_np.shape[0], vectors_np.shape[1])
    coords = PCA(n_components=n_components).fit_transform(vectors_np)

    result: list[VectorMapPoint] = []
    for i, (rec, _) in enumerate(valid):
        payload = rec.payload or {}

        text_preview = ""
        raw = payload.get("_node_content")
        if raw:
            try:
                node_data = json.loads(raw)
                text_preview = (node_data.get("text") or "")[:250]
            except Exception:
                pass

        page = payload.get("page_number")
        result.append(
            VectorMapPoint(
                id=str(rec.id),
                x=float(coords[i, 0]),
                y=float(coords[i, 1]) if coords.shape[1] > 1 else 0.0,
                doc_name=str(payload.get("filename") or ""),
                text_preview=text_preview,
                page_number=int(page) if isinstance(page, (int, float)) else None,
            )
        )

    return result
