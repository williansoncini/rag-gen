from datetime import datetime

from sqlalchemy import DateTime, Integer, String, Text, func
from sqlalchemy.orm import Mapped, mapped_column

from app.core.config import get_settings
from app.models.base import Base

settings = get_settings()


class AppSettings(Base):
    __tablename__ = "app_settings"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, default=1)
    openai_api_key_encrypted: Mapped[str | None] = mapped_column(Text, nullable=True)
    default_openai_llm_model: Mapped[str] = mapped_column(
        String(255),
        nullable=False,
        default=settings.default_cloud_llm_model,
    )
    default_openai_embedding_model: Mapped[str] = mapped_column(
        String(255),
        nullable=False,
        default=settings.default_cloud_embedding_model,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )