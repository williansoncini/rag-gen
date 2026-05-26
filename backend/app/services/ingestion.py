import logging
import uuid
from pathlib import Path

from llama_index.core import Document, StorageContext, VectorStoreIndex
from llama_index.core.node_parser import SentenceSplitter
from sqlalchemy import select

from app.core.config import get_settings
from app.core.database import SessionLocal
from app.models.document_file import DocumentFile, DocumentStatus
from app.models.project import Project
from app.services.providers import get_embedding_model, infer_embedding_dimension
from app.services.provider_settings import resolve_provider_context
from app.services.qdrant import delete_collection_if_exists, ensure_collection, get_vector_store
from app.services.unstructured_client import partition_document

logger = logging.getLogger(__name__)


def _normalize_text(value: str) -> str:
    return " ".join(value.lower().split())


def _build_documents(project: Project, document_file: DocumentFile, elements: list[dict]) -> list[Document]:
    settings = get_settings()
    documents: list[Document] = []
    seen_texts: set[str] = set()

    for element in elements:
        text = (element.get("text") or "").strip()
        if not text:
            continue

        element_type = str(element.get("type") or "")
        normalized_text = _normalize_text(text)
        if normalized_text in seen_texts:
            continue

        if len(text) < settings.minimum_element_chars and element_type not in {"Title", "Header"}:
            continue

        seen_texts.add(normalized_text)

        metadata = element.get("metadata") or {}
        # Each Unstructured element is preserved as its own LlamaIndex document so
        # page/file metadata survives the later chunking step.
        documents.append(
            Document(
                text=text,
                metadata={
                    "project_id": str(project.id),
                    "document_file_id": str(document_file.id),
                    "filename": document_file.filename,
                    "element_id": element.get("element_id"),
                    "element_type": element.get("type"),
                    "page_number": metadata.get("page_number"),
                },
            )
        )
    return documents


def ingest_document_file(document_file_id: str) -> None:
    with SessionLocal() as db:
        document_file = db.get(DocumentFile, uuid.UUID(document_file_id))
        if document_file is None:
            return

        project = db.get(Project, document_file.project_id)
        if project is None:
            document_file.status = DocumentStatus.FAILED
            db.add(document_file)
            db.commit()
            return

        file_path = Path(document_file.storage_path)
        try:
            if not file_path.exists():
                raise FileNotFoundError(f"Uploaded file not found: {file_path}")

            elements = partition_document(file_path)
            documents = _build_documents(project, document_file, elements)
            if not documents:
                raise ValueError("No text content was extracted from the uploaded file")

            splitter = SentenceSplitter(
                chunk_size=project.chunk_size,
                chunk_overlap=project.chunk_overlap,
            )
            nodes = splitter.get_nodes_from_documents(documents)

            provider_resolution = resolve_provider_context(db, project)
            embed_model = get_embedding_model(project.embedding_model, provider_resolution)
            ensure_collection(
                collection_name=project.qdrant_collection_name,
                vector_size=infer_embedding_dimension(embed_model),
            )

            storage_context = StorageContext.from_defaults(
                vector_store=get_vector_store(project.qdrant_collection_name)
            )
            # Indexing the pre-split nodes writes the enriched vectors directly into Qdrant.
            VectorStoreIndex(
                nodes,
                storage_context=storage_context,
                embed_model=embed_model,
                show_progress=False,
            )

            document_file.status = DocumentStatus.COMPLETED
        except Exception:
            logger.exception("Failed to ingest document file %s", document_file.id)
            document_file.status = DocumentStatus.FAILED

        db.add(document_file)
        db.commit()


def reindex_project_documents(project_id: str) -> int:
    with SessionLocal() as db:
        project = db.get(Project, uuid.UUID(project_id))
        if project is None:
            return 0

        document_files = list(
            db.scalars(
                select(DocumentFile)
                .where(DocumentFile.project_id == project.id)
                .order_by(DocumentFile.created_at.asc())
            ).all()
        )

        delete_collection_if_exists(project.qdrant_collection_name)
        for document_file in document_files:
            document_file.status = DocumentStatus.PROCESSING
            db.add(document_file)
        db.commit()
        file_ids = [str(document_file.id) for document_file in document_files]

    for file_id in file_ids:
        ingest_document_file(file_id)

    return len(file_ids)
