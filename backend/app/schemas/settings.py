from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field, model_validator


CredentialSource = Literal["project", "global", "environment", "none"]


class PlatformSettingsRead(BaseModel):
    openai_api_key_configured: bool
    openai_api_key_source: Literal["global", "environment", "none"]
    secrets_storage_enabled: bool
    default_openai_llm_model: str
    default_openai_embedding_model: str


class PlatformSettingsUpdate(BaseModel):
    openai_api_key: str | None = Field(default=None, max_length=4000)
    clear_openai_api_key: bool = False
    default_openai_llm_model: str | None = None
    default_openai_embedding_model: str | None = None

    @model_validator(mode="after")
    def validate_payload(self) -> "PlatformSettingsUpdate":
        if self.clear_openai_api_key and self.openai_api_key is not None:
            raise ValueError("Choose either openai_api_key or clear_openai_api_key")
        return self


class ProjectProviderSettingsRead(BaseModel):
    project_id: UUID
    openai_api_key_override_configured: bool
    effective_openai_api_key_configured: bool
    effective_openai_api_key_source: CredentialSource


class ProjectProviderSettingsUpdate(BaseModel):
    openai_api_key: str | None = Field(default=None, max_length=4000)
    clear_openai_api_key: bool = False

    @model_validator(mode="after")
    def validate_payload(self) -> "ProjectProviderSettingsUpdate":
        if self.clear_openai_api_key and self.openai_api_key is not None:
            raise ValueError("Choose either openai_api_key or clear_openai_api_key")
        return self