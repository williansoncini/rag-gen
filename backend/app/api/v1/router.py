from fastapi import APIRouter

from app.api.v1 import evaluations, health, projects, query, runs, settings

api_router = APIRouter()
api_router.include_router(health.router)
api_router.include_router(settings.router)
api_router.include_router(projects.router, prefix="/projects", tags=["projects"])
api_router.include_router(runs.router, prefix="/runs", tags=["runs"])
api_router.include_router(evaluations.router, tags=["evaluations"])
api_router.include_router(query.router, prefix="/v1", tags=["public-query"])
