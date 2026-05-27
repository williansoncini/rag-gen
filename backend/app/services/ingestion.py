import logging
import time
import uuid
from pathlib import Path

from llama_index.core import Document, StorageContext, VectorStoreIndex
from llama_index.core.node_parser import SentenceSplitter
from sqlalchemy import select

from app.core.config import get_settings
from app.core.database import SessionLocal
from app.models.document_file import DocumentFile, DocumentStatus
from app.models.project import Project
from app.models.run import RunKind
from app.services.providers import get_embedding_model, infer_embedding_dimension
from app.services.provider_settings import resolve_provider_context
from app.services.qdrant import delete_collection_if_exists, ensure_collection, get_vector_store
from app.services.runs import RunHandle, start_run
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


def ingest_document_file(document_file_id: str, parent_run_id: str | None = None) -> None:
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

        config_snapshot = {
            "filename": document_file.filename,
            "chunk_size": project.chunk_size,
            "chunk_overlap": project.chunk_overlap,
            "embedding_model": project.embedding_model,
            "llm_model": project.llm_model,
        }
        run = start_run(
            kind=RunKind.INGESTION,
            project_id=project.id,
            document_file_id=document_file.id,
            parent_run_id=uuid.UUID(parent_run_id) if parent_run_id else None,
            config_snapshot=config_snapshot,
            summary=f"Ingest {document_file.filename}",
        )

        file_path = Path(document_file.storage_path)
        try:
            if not file_path.exists():
                raise FileNotFoundError(f"Uploaded file not found: {file_path}")

            run.emit("parse", "Calling Unstructured", data={"path": str(file_path)})
            t0 = time.perf_counter()
            elements = partition_document(file_path)
            parse_ms = int((time.perf_counter() - t0) * 1000)
            run.emit(
                "parse",
                "Document parsed",
                data={"element_count": len(elements), "duration_ms": parse_ms},
            )

            documents = _build_documents(project, document_file, elements)
            if not documents:
                raise ValueError("No text content was extracted from the uploaded file")
            run.emit(
                "filter",
                "Cleaned and deduplicated elements",
                data={"kept_documents": len(documents), "discarded": len(elements) - len(documents)},
            )

            splitter = SentenceSplitter(
                chunk_size=project.chunk_size,
                chunk_overlap=project.chunk_overlap,
            )
            t0 = time.perf_counter()
            nodes = splitter.get_nodes_from_documents(documents)
            split_ms = int((time.perf_counter() - t0) * 1000)
            run.emit(
                "split",
                "Sentence splitter produced chunks",
                data={"chunks": len(nodes), "duration_ms": split_ms},
            )
            run.attach_artifact("chunks", _serialize_nodes_artifact(nodes))

            provider_resolution = resolve_provider_context(db, project)
            embed_model = get_embedding_model(project.embedding_model, provider_resolution)
            vector_size = infer_embedding_dimension(embed_model)
            run.emit(
                "embed",
                "Embedding model ready",
                data={
                    "embedding_model": project.embedding_model,
                    "vector_size": vector_size,
                    "openai_api_key_source": provider_resolution.openai_api_key_source,
                },
            )
            ensure_collection(
                collection_name=project.qdrant_collection_name,
                vector_size=vector_size,
            )

            storage_context = StorageContext.from_defaults(
                vector_store=get_vector_store(project.qdrant_collection_name)
            )
            t0 = time.perf_counter()
            # Indexing the pre-split nodes writes the enriched vectors directly into Qdrant.
            VectorStoreIndex(
                nodes,
                storage_context=storage_context,
                embed_model=embed_model,
                show_progress=False,
            )
            store_ms = int((time.perf_counter() - t0) * 1000)
            run.emit(
                "store",
                "Vectors written to Qdrant",
                data={"collection": project.qdrant_collection_name, "duration_ms": store_ms},
            )

            document_file.status = DocumentStatus.COMPLETED
            run.add_metrics(
                elements=len(elements),
                documents=len(documents),
                chunks=len(nodes),
                vector_size=vector_size,
                parse_ms=parse_ms,
                split_ms=split_ms,
                store_ms=store_ms,
            )
            run.succeed(summary=f"Indexed {len(nodes)} chunks from {document_file.filename}")
        except Exception as exc:
            logger.exception("Failed to ingest document file %s", document_file.id)
            document_file.status = DocumentStatus.FAILED
            run.fail(str(exc))

        db.add(document_file)
        db.commit()


def _serialize_nodes_artifact(nodes: list) -> list[dict]:
    serialized: list[dict] = []
    for node in nodes:
        metadata = getattr(node, "metadata", None) or {}
        text = getattr(node, "text", "") or ""
        if not text and hasattr(node, "get_content"):
            try:
                text = node.get_content() or ""
            except Exception:  # noqa: BLE001
                text = ""
        serialized.append(
            {
                "node_id": str(getattr(node, "node_id", "") or getattr(node, "id_", "")),
                "filename": metadata.get("filename"),
                "page_number": metadata.get("page_number"),
                "element_type": metadata.get("element_type"),
                "char_count": len(text),
                "text": text,
            }
        )
    return serialized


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
        project_uuid = project.id

    parent_run = start_run(
        kind=RunKind.REINDEX,
        project_id=project_uuid,
        config_snapshot={"queued_files": len(file_ids)},
        summary=f"Reindex {len(file_ids)} files",
    )
    parent_run.emit(
        "reindex",
        "Cleared vector collection and queued files",
        data={"queued_files": len(file_ids)},
    )

    try:
        for file_id in file_ids:
            ingest_document_file(file_id, parent_run_id=str(parent_run.id))
        parent_run.add_metrics(processed_files=len(file_ids))
        parent_run.succeed(summary=f"Reindex finished ({len(file_ids)} files)")
    except Exception as exc:  # noqa: BLE001
        parent_run.fail(str(exc))
        raise

    return len(file_ids)
