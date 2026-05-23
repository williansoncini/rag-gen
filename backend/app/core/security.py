import re
import secrets


def generate_public_api_key() -> str:
    return secrets.token_urlsafe(32)


def build_qdrant_collection_name(project_name: str, suffix: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", project_name.lower()).strip("-")
    slug = slug or "rag-project"
    return f"{slug}-{suffix[:8]}"
