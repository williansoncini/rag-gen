from app.core.config import get_settings


def test_allowed_origins_are_split_and_trimmed(monkeypatch):
    monkeypatch.setenv("ALLOWED_ORIGINS", " http://localhost:3000 , https://example.com ,, ")

    settings = get_settings()

    assert settings.allowed_origins == ["http://localhost:3000", "https://example.com"]


def test_default_project_models_follow_available_credentials(monkeypatch):
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    monkeypatch.setenv("ANTHROPIC_API_KEY", "anthropic-key")
    monkeypatch.setenv("DEFAULT_ANTHROPIC_LLM_MODEL", "anthropic/claude-3-7-sonnet-latest")
    monkeypatch.setenv("DEFAULT_LOCAL_EMBEDDING_MODEL", "ollama/mxbai-embed-large")

    settings = get_settings()

    assert settings.default_project_llm_model == "anthropic/claude-3-7-sonnet-latest"
    assert settings.default_project_embedding_model == "ollama/mxbai-embed-large"


def test_openai_defaults_take_priority_when_present(monkeypatch):
    monkeypatch.setenv("OPENAI_API_KEY", "openai-key")
    monkeypatch.setenv("DEFAULT_CLOUD_LLM_MODEL", "openai/gpt-4o-mini")
    monkeypatch.setenv("DEFAULT_CLOUD_EMBEDDING_MODEL", "openai/text-embedding-3-large")

    settings = get_settings()

    assert settings.default_project_llm_model == "openai/gpt-4o-mini"
    assert settings.default_project_embedding_model == "openai/text-embedding-3-large"