import mimetypes
from pathlib import Path
from typing import Any

import httpx

from app.core.config import get_settings


def partition_document(file_path: Path) -> list[dict[str, Any]]:
    settings = get_settings()
    endpoint = f"{settings.unstructured_url.rstrip('/')}/general/v0/general"
    strategy = "hi_res" if file_path.suffix.lower() == ".pdf" else "auto"
    content_type = mimetypes.guess_type(file_path.name)[0] or "application/octet-stream"

    with file_path.open("rb") as input_stream:
        response = httpx.post(
            endpoint,
            files={"files": (file_path.name, input_stream, content_type)},
            data={
                "strategy": strategy,
                "coordinates": "true",
                "unique_element_ids": "true",
            },
            timeout=300.0,
        )

    response.raise_for_status()
    payload = response.json()
    if not isinstance(payload, list):
        raise ValueError("Unexpected payload from Unstructured API")
    return payload
