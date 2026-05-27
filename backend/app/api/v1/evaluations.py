from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, HTTPException, status
from sqlalchemy import select

from app.api.deps import DatabaseSession, get_project_or_404, validate_project_runtime_or_400
from app.models.eval_dataset import EvalDataset
from app.models.project import Project
from app.schemas.evaluation import (
    EvalDatasetCreate,
    EvalDatasetRead,
    EvalRunResponse,
)
from app.services.evaluation import run_evaluation

router = APIRouter()


def _serialize(dataset: EvalDataset) -> dict:
    return {
        "id": dataset.id,
        "project_id": dataset.project_id,
        "name": dataset.name,
        "description": dataset.description,
        "items": dataset.items or [],
        "item_count": len(dataset.items or []),
        "created_at": dataset.created_at,
    }


@router.get("/projects/{project_id}/eval-datasets", response_model=list[EvalDatasetRead])
def list_project_datasets(project_id: UUID, db: DatabaseSession):
    get_project_or_404(db, project_id)
    rows = db.scalars(
        select(EvalDataset)
        .where(EvalDataset.project_id == project_id)
        .order_by(EvalDataset.created_at.desc())
    ).all()
    return [_serialize(row) for row in rows]


@router.post(
    "/projects/{project_id}/eval-datasets",
    response_model=EvalDatasetRead,
    status_code=status.HTTP_201_CREATED,
)
def create_project_dataset(
    project_id: UUID,
    payload: EvalDatasetCreate,
    db: DatabaseSession,
):
    project: Project = get_project_or_404(db, project_id)
    dataset = EvalDataset(
        project_id=project.id,
        name=payload.name,
        description=payload.description,
        items=[item.model_dump() for item in payload.items],
    )
    db.add(dataset)
    db.commit()
    db.refresh(dataset)
    return _serialize(dataset)


@router.get("/eval-datasets/{dataset_id}", response_model=EvalDatasetRead)
def get_dataset(dataset_id: UUID, db: DatabaseSession):
    dataset = db.get(EvalDataset, dataset_id)
    if dataset is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Eval dataset not found")
    return _serialize(dataset)


@router.delete("/eval-datasets/{dataset_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_dataset(dataset_id: UUID, db: DatabaseSession):
    dataset = db.get(EvalDataset, dataset_id)
    if dataset is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Eval dataset not found")
    db.delete(dataset)
    db.commit()


@router.post("/eval-datasets/{dataset_id}/run", response_model=EvalRunResponse)
def trigger_dataset_run(
    dataset_id: UUID,
    background: BackgroundTasks,
    db: DatabaseSession,
):
    dataset = db.get(EvalDataset, dataset_id)
    if dataset is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Eval dataset not found")
    project = db.get(Project, dataset.project_id)
    if project is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found")
    validate_project_runtime_or_400(db, project)
    items = dataset.items or []
    if not items:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Dataset has no items to evaluate.",
        )
    background.add_task(run_evaluation, str(dataset.id))
    return EvalRunResponse(status="queued", dataset_id=dataset.id, item_count=len(items))
