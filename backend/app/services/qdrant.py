from functools import lru_cache

from llama_index.vector_stores.qdrant import QdrantVectorStore
from qdrant_client import QdrantClient
from qdrant_client.http import models as qdrant_models

from app.core.config import get_settings


@lru_cache
def get_qdrant_client() -> QdrantClient:
    settings = get_settings()
    return QdrantClient(url=settings.qdrant_url)


def ensure_collection(collection_name: str, vector_size: int) -> None:
    client = get_qdrant_client()
    try:
        client.get_collection(collection_name)
        return
    except Exception:
        pass

    client.create_collection(
        collection_name=collection_name,
        vectors_config=qdrant_models.VectorParams(
            size=vector_size,
            distance=qdrant_models.Distance.COSINE,
        ),
    )


def delete_collection_if_exists(collection_name: str) -> None:
    client = get_qdrant_client()
    try:
        client.delete_collection(collection_name=collection_name)
    except Exception:
        return


def get_vector_store(collection_name: str, enable_hybrid: bool | None = None) -> QdrantVectorStore:
    settings = get_settings()
    return QdrantVectorStore(
        client=get_qdrant_client(),
        collection_name=collection_name,
        enable_hybrid=enable_hybrid if enable_hybrid is not None else settings.qdrant_enable_hybrid,
    )
