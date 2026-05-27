from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.v1.router import api_router
from app.core.config import get_settings
from app.core.database import init_db
from app.mcp_server import build_authenticated_mcp_app, mcp_app

settings = get_settings()
mounted_mcp_app = build_authenticated_mcp_app(settings.mcp_api_key)


@asynccontextmanager
async def lifespan(app_: FastAPI):
    Path(settings.upload_dir).mkdir(parents=True, exist_ok=True)
    init_db()
    # The MCP streamable-http app owns its own task group / session manager;
    # enter its lifespan so the mounted /mcp endpoint is fully initialised.
    async with mcp_app.lifespan(app_):
        yield


app = FastAPI(
    title=settings.app_name,
    version="0.1.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.allowed_origins or ["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(api_router, prefix=settings.api_prefix)
app.mount("/mcp", mounted_mcp_app)
