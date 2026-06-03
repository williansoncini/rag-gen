from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api.v1 import health
from app.core.database import get_db
from app.services.provider_settings import ProviderResolution


def build_provider_resolution(**overrides):
    base = {
        "openai_api_key": "openai-key",
        "openai_api_key_source": "environment",
        "anthropic_api_key": None,
        "anthropic_api_key_source": "none",
        "ollama_base_url": "http://ollama.local",
        "provider_availability": {"openai": True, "anthropic": False, "ollama": True},
        "default_llm_model": "openai/gpt-4o-mini",
        "default_embedding_model": "openai/text-embedding-3-large",
        "openai_ready": True,
        "onboarding_required": False,
        "onboarding_message": None,
        "preferred_llm_provider": "openai",
        "preferred_embedding_provider": "openai",
    }
    base.update(overrides)
    return ProviderResolution(**base)


def create_client() -> TestClient:
    app = FastAPI()
    app.include_router(health.router)
    app.dependency_overrides[get_db] = lambda: object()
    return TestClient(app)


def test_healthcheck_returns_ok():
    client = create_client()

    response = client.get("/health")

    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_runtime_endpoint_serializes_provider_resolution(monkeypatch):
    monkeypatch.setattr(
        health,
        "resolve_provider_context",
        lambda db, probe_ollama=True: build_provider_resolution(),
    )
    monkeypatch.setattr(
        health,
        "build_model_catalog",
        lambda provider_resolution: {
            "llm": [
                {
                    "label": "gpt-4o-mini via OpenAI",
                    "value": "openai/gpt-4o-mini",
                    "provider": "openai",
                    "enabled": True,
                }
            ],
            "embedding": [
                {
                    "label": "text-embedding-3-large via OpenAI",
                    "value": "openai/text-embedding-3-large",
                    "provider": "openai",
                    "enabled": True,
                }
            ],
        },
    )
    client = create_client()

    response = client.get("/runtime")

    assert response.status_code == 200
    assert response.json()["default_llm_model"] == "openai/gpt-4o-mini"
    assert response.json()["provider_availability"] == {
        "openai": True,
        "anthropic": False,
        "ollama": True,
    }
    assert response.json()["model_catalog"]["llm"][0]["enabled"] is True