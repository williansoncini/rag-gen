from typing import Annotated
from uuid import UUID

from fastapi import Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models.project import Project
from app.services.provider_settings import ProviderResolution, resolve_provider_context
from app.services.providers import parse_model_reference, validate_model_selection

DatabaseSession = Annotated[Session, Depends(get_db)]


def get_project_or_404(db: Session, project_id: UUID) -> Project:
    project = db.scalar(select(Project).where(Project.id == project_id))
    if project is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Project not found",
        )
    return project


def get_project_by_api_key_or_404(db: Session, api_key: str) -> Project:
    project = db.scalar(select(Project).where(Project.public_api_key == api_key))
    if project is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Project API key not found",
        )
    return project


def validate_model_selection_or_400(
    llm_model: str,
    embedding_model: str,
    provider_resolution: ProviderResolution,
) -> None:
    try:
        validate_model_selection(llm_model, embedding_model, provider_resolution)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


def resolve_provider_context_for_models(
    db: Session,
    llm_model: str,
    embedding_model: str,
    project: Project | None = None,
) -> ProviderResolution:
    should_probe_ollama = any(
        parse_model_reference(model_value).provider == "ollama"
        for model_value in (llm_model, embedding_model)
    )
    return resolve_provider_context(db, project, probe_ollama=should_probe_ollama)


def validate_project_runtime_or_400(
    db: Session,
    project: Project,
) -> ProviderResolution:
    provider_resolution = resolve_provider_context_for_models(
        db,
        project.llm_model,
        project.embedding_model,
        project,
    )
    validate_model_selection_or_400(project.llm_model, project.embedding_model, provider_resolution)
    return provider_resolution
