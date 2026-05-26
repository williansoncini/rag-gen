from fastapi import APIRouter

from app.api.v1 import health, projects, query, settings

api_router = APIRouter()
api_router.include_router(health.router)
api_router.include_router(settings.router)
api_router.include_router(projects.router, prefix="/projects", tags=["projects"])
api_router.include_router(query.router, prefix="/v1", tags=["public-query"])
