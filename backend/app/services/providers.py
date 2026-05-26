from dataclasses import dataclass
from typing import Literal

from llama_index.core.base.embeddings.base import BaseEmbedding
from llama_index.core.llms import LLM
from llama_index.embeddings.ollama import OllamaEmbedding
from llama_index.embeddings.openai import OpenAIEmbedding
from llama_index.llms.anthropic import Anthropic
from llama_index.llms.ollama import Ollama
from llama_index.llms.openai import OpenAI

from app.services.provider_settings import ProviderResolution


@dataclass(frozen=True)
class ModelReference:
    provider: str
    model_name: str


def parse_model_reference(raw_value: str, default_provider: str = "ollama") -> ModelReference:
    if "/" in raw_value:
        provider, model_name = raw_value.split("/", 1)
    else:
        provider, model_name = default_provider, raw_value

    normalized_provider = provider.strip().lower()
    normalized_model_name = model_name.strip()
    if normalized_provider not in {"ollama", "openai", "anthropic"}:
        raise ValueError(f"Unsupported model provider: {normalized_provider}")
    if not normalized_model_name:
        raise ValueError("Model name cannot be empty")
    return ModelReference(provider=normalized_provider, model_name=normalized_model_name)


def validate_model_selection(
    llm_model: str,
    embedding_model: str,
    provider_resolution: ProviderResolution,
) -> None:
    _validate_model_reference(
        parse_model_reference(llm_model),
        kind="llm",
        provider_resolution=provider_resolution,
    )
    _validate_model_reference(
        parse_model_reference(embedding_model),
        kind="embedding",
        provider_resolution=provider_resolution,
    )


def _validate_model_reference(
    model_ref: ModelReference,
    *,
    kind: Literal["llm", "embedding"],
    provider_resolution: ProviderResolution,
) -> None:
    if model_ref.provider == "openai" and not provider_resolution.openai_api_key:
        raise ValueError(
            "Configure an OpenAI API key in the platform settings or project settings to use OpenAI models"
        )

    if model_ref.provider == "anthropic":
        if kind == "embedding":
            raise ValueError("Anthropic is supported for chat only; choose OpenAI or Ollama for embeddings")
        if not provider_resolution.anthropic_api_key:
            raise ValueError("ANTHROPIC_API_KEY is required to use Anthropic chat models")

    if model_ref.provider == "ollama" and not provider_resolution.provider_availability["ollama"]:
        raise ValueError("Ollama is not available. Enable the local provider before selecting Ollama models")


def get_embedding_model(raw_value: str, provider_resolution: ProviderResolution) -> BaseEmbedding:
    model_ref = parse_model_reference(raw_value)
    _validate_model_reference(
        model_ref,
        kind="embedding",
        provider_resolution=provider_resolution,
    )

    if model_ref.provider == "ollama":
        if not provider_resolution.ollama_base_url:
            raise ValueError("OLLAMA_BASE_URL is required for Ollama embeddings")
        return OllamaEmbedding(
            model_name=model_ref.model_name,
            base_url=provider_resolution.ollama_base_url,
        )

    if model_ref.provider == "openai":
        if not provider_resolution.openai_api_key:
            raise ValueError("OPENAI_API_KEY is required for OpenAI embeddings")
        return OpenAIEmbedding(
            model=model_ref.model_name,
            api_key=provider_resolution.openai_api_key,
        )

    raise ValueError("Anthropic does not provide an embeddings API for this template")


def get_llm(raw_value: str, provider_resolution: ProviderResolution) -> LLM:
    model_ref = parse_model_reference(raw_value)
    _validate_model_reference(model_ref, kind="llm", provider_resolution=provider_resolution)

    if model_ref.provider == "ollama":
        if not provider_resolution.ollama_base_url:
            raise ValueError("OLLAMA_BASE_URL is required for Ollama chat models")
        return Ollama(
            model=model_ref.model_name,
            base_url=provider_resolution.ollama_base_url,
            request_timeout=180.0,
            temperature=0.1,
        )

    if model_ref.provider == "openai":
        if not provider_resolution.openai_api_key:
            raise ValueError("OPENAI_API_KEY is required for OpenAI chat models")
        return OpenAI(
            model=model_ref.model_name,
            api_key=provider_resolution.openai_api_key,
            temperature=0.1,
        )

    if not provider_resolution.anthropic_api_key:
        raise ValueError("ANTHROPIC_API_KEY is required for Anthropic chat models")
    return Anthropic(
        model=model_ref.model_name,
        api_key=provider_resolution.anthropic_api_key,
        temperature=0.1,
        max_tokens=1200,
    )


def infer_embedding_dimension(embed_model: BaseEmbedding) -> int:
    return len(embed_model.get_text_embedding("dimension probe"))
