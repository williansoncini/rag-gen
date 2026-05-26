from sqlalchemy import select

from fastapi import APIRouter, HTTPException

from app.api.deps import DatabaseSession
from app.core.config import get_settings
from app.models.project import Project
from app.schemas.settings import PlatformSettingsRead, PlatformSettingsUpdate
from app.services.provider_settings import (
    get_or_create_app_settings,
    project_has_openai_override,
    update_app_provider_settings,
)
from app.services.providers import parse_model_reference

router = APIRouter(prefix="/settings", tags=["settings"])


@router.get("", response_model=PlatformSettingsRead)
def get_platform_settings(db: DatabaseSession) -> PlatformSettingsRead:
    app_settings = get_or_create_app_settings(db)
    settings = get_settings()

    openai_key_source = "none"
    if app_settings.openai_api_key_encrypted:
        openai_key_source = "global"
    elif settings.openai_api_key:
        openai_key_source = "environment"

    return PlatformSettingsRead(
        openai_api_key_configured=openai_key_source != "none",
        openai_api_key_source=openai_key_source,
        secrets_storage_enabled=bool(settings.settings_encryption_key),
        default_openai_llm_model=app_settings.default_openai_llm_model,
        default_openai_embedding_model=app_settings.default_openai_embedding_model,
    )


@router.patch("", response_model=PlatformSettingsRead)
def update_platform_settings(
    payload: PlatformSettingsUpdate,
    db: DatabaseSession,
) -> PlatformSettingsRead:
    settings = get_settings()

    if payload.default_openai_llm_model is not None:
        llm_reference = parse_model_reference(payload.default_openai_llm_model)
        if llm_reference.provider != "openai":
            raise HTTPException(status_code=400, detail="default_openai_llm_model must use the OpenAI provider")

    if payload.default_openai_embedding_model is not None:
        embedding_reference = parse_model_reference(payload.default_openai_embedding_model)
        if embedding_reference.provider != "openai":
            raise HTTPException(
                status_code=400,
                detail="default_openai_embedding_model must use the OpenAI provider",
            )

    if payload.clear_openai_api_key and not settings.openai_api_key:
        blocking_projects = [
            project.name
            for project in db.scalars(select(Project).order_by(Project.created_at.asc())).all()
            if not project_has_openai_override(db, project)
            and (
                parse_model_reference(project.llm_model).provider == "openai"
                or parse_model_reference(project.embedding_model).provider == "openai"
            )
        ]
        if blocking_projects:
            project_names = ", ".join(blocking_projects[:3])
            raise HTTPException(
                status_code=400,
                detail=(
                    "Remove or replace the OpenAI dependency on these projects before clearing the global key: "
                    f"{project_names}"
                ),
            )

    try:
        app_settings = update_app_provider_settings(
            db,
            openai_api_key=payload.openai_api_key,
            clear_openai_api_key=payload.clear_openai_api_key,
            default_openai_llm_model=payload.default_openai_llm_model,
            default_openai_embedding_model=payload.default_openai_embedding_model,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    openai_key_source = "none"
    if app_settings.openai_api_key_encrypted:
        openai_key_source = "global"
    elif settings.openai_api_key:
        openai_key_source = "environment"

    return PlatformSettingsRead(
        openai_api_key_configured=openai_key_source != "none",
        openai_api_key_source=openai_key_source,
        secrets_storage_enabled=bool(settings.settings_encryption_key),
        default_openai_llm_model=app_settings.default_openai_llm_model,
        default_openai_embedding_model=app_settings.default_openai_embedding_model,
    )