from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict

from app.models.document_file import DocumentStatus


class DocumentFileRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    project_id: UUID
    filename: str
    status: DocumentStatus
    storage_path: str
    created_at: datetime
