import hashlib
import json
import re
from collections.abc import Generator
from dataclasses import dataclass
from typing import Any
from uuid import UUID

from llama_index.core import VectorStoreIndex
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models.chat import ChatMessage, ChatRole, ChatSession
from app.models.project import Project
from app.schemas.chat import ChatRequest
from app.services.providers import get_embedding_model, get_llm
from app.services.provider_settings import ProviderResolution, resolve_provider_context
from app.services.qdrant import get_vector_store

RAG_PROMPT_TEMPLATE = """You are the assistant of a multi-project RAG platform.
Answer in the same language used by the user.
Use only the retrieved evidence below.

Rules:
- Do not invent facts, technologies, names, dates, or implementation details.
- If the evidence is weak, off-topic, or insufficient, explicitly say that you did not find enough support in the indexed documents.
- Cite the supporting source inline using [filename] or [filename p.X] whenever you make a concrete claim.
- Prefer a concise answer with bullet points only when they make the explanation clearer.
- If the evidence conflicts, mention the conflict instead of choosing one side silently.

Retrieved evidence:
{context}

User question:
{question}

Answer:
"""

NO_EVIDENCE_MESSAGE = (
    "Nao encontrei evidencias suficientes nos documentos indexados para responder "
    "com seguranca a essa pergunta."
)

STOPWORDS = {
    "about",
    "algo",
    "aqui",
    "com",
    "como",
    "da",
    "das",
    "de",
    "do",
    "dos",
    "e",
    "ela",
    "ele",
    "em",
    "entre",
    "esta",
    "este",
    "for",
    "from",
    "isso",
    "mais",
    "nas",
    "nos",
    "para",
    "pelas",
    "pelos",
    "por",
    "qual",
    "quais",
    "que",
    "sem",
    "sobre",
    "the",
    "this",
    "uma",
    "use",
    "used",
    "user",
}


@dataclass(frozen=True)
class RetrievedEvidence:
    content: str
    filename: str | None
    page_number: int | None
    document_file_id: str | None
    semantic_score: float
    lexical_score: float
    combined_score: float


def _node_content(node: Any) -> str:
    content = (getattr(node, "text", "") or "").strip()
    if not content and hasattr(node, "get_content"):
        content = node.get_content().strip()
    return content


def _tokenize_query_terms(text: str) -> set[str]:
    tokens = re.findall(r"\b[\wÀ-ÿ-]{3,}\b", text.lower())
    return {token for token in tokens if token not in STOPWORDS}


def _normalize_text(value: str) -> str:
    return " ".join(value.lower().split())


def _compute_lexical_overlap(query_terms: set[str], content: str, filename: str | None) -> float:
    if not query_terms:
        return 0.0

    haystack_terms = _tokenize_query_terms(f"{filename or ''} {content}")
    if not haystack_terms:
        return 0.0

    return len(query_terms & haystack_terms) / len(query_terms)


def _serialize_evidence(evidence: RetrievedEvidence) -> dict[str, Any]:
    excerpt = evidence.content[:320]

    return {
        "score": round(evidence.combined_score, 4),
        "semantic_score": round(evidence.semantic_score, 4),
        "lexical_score": round(evidence.lexical_score, 4),
        "filename": evidence.filename,
        "page_number": evidence.page_number,
        "document_file_id": evidence.document_file_id,
        "excerpt": excerpt,
    }


def _rerank_retrieved_nodes(
    question: str,
    retrieved_nodes: list[Any],
    top_k: int,
) -> list[RetrievedEvidence]:
    settings = get_settings()
    query_terms = _tokenize_query_terms(question)
    ranked: list[RetrievedEvidence] = []
    seen_fingerprints: set[str] = set()

    for source_node in retrieved_nodes:
        node = source_node.node
        content = _node_content(node)
        if not content:
            continue

        metadata = dict(getattr(node, "metadata", {}) or {})
        normalized_content = _normalize_text(content)
        fingerprint = hashlib.sha1(normalized_content[:800].encode("utf-8")).hexdigest()
        if fingerprint in seen_fingerprints:
            continue
        seen_fingerprints.add(fingerprint)

        lexical_score = _compute_lexical_overlap(query_terms, content, metadata.get("filename"))
        semantic_score = max(float(source_node.score or 0.0), 0.0)
        combined_score = (semantic_score * 0.45) + (lexical_score * 0.55)
        if query_terms and lexical_score == 0.0:
            combined_score *= 0.6
        if len(content) < settings.minimum_element_chars:
            combined_score *= 0.75

        ranked.append(
            RetrievedEvidence(
                content=content,
                filename=metadata.get("filename"),
                page_number=metadata.get("page_number"),
                document_file_id=metadata.get("document_file_id"),
                semantic_score=semantic_score,
                lexical_score=lexical_score,
                combined_score=combined_score,
            )
        )

    ranked.sort(
        key=lambda evidence: (
            evidence.combined_score,
            evidence.lexical_score,
            evidence.semantic_score,
            len(evidence.content),
        ),
        reverse=True,
    )

    filtered = [
        evidence
        for evidence in ranked
        if evidence.combined_score >= settings.retrieval_min_score
        or evidence.lexical_score >= settings.retrieval_min_lexical_overlap
    ]

    if not filtered and ranked and ranked[0].combined_score >= settings.retrieval_min_score * 0.75:
        filtered = ranked[:1]

    return filtered[:top_k]


def _format_context(evidences: list[RetrievedEvidence]) -> str:
    settings = get_settings()
    blocks: list[str] = []
    total_chars = 0

    for index, evidence in enumerate(evidences, start=1):
        filename = evidence.filename or "documento"
        page_label = f"p.{evidence.page_number}" if evidence.page_number else "sem pagina"
        header = (
            f"[Source {index} | {filename} | {page_label} | "
            f"score {evidence.combined_score:.2f}]\n"
        )
        remaining = settings.retrieval_max_context_chars - total_chars - len(header)
        if remaining <= 0:
            break

        content = evidence.content[:remaining].strip()
        blocks.append(f"{header}{content}")
        total_chars += len(header) + len(content)

    return "\n\n".join(blocks)


def _resolve_retrieval(
    project: Project,
    request: ChatRequest,
    provider_resolution: ProviderResolution,
) -> tuple[str, list[dict[str, Any]], str]:
    settings = get_settings()
    embed_model = get_embedding_model(project.embedding_model, provider_resolution)
    vector_store = get_vector_store(
        project.qdrant_collection_name,
        enable_hybrid=settings.qdrant_enable_hybrid,
    )

    index = VectorStoreIndex.from_vector_store(
        vector_store=vector_store,
        embed_model=embed_model,
    )

    retrieval_mode = request.retrieval_mode
    query_mode = "hybrid" if retrieval_mode == "hybrid" and settings.qdrant_enable_hybrid else "default"
    resolved_mode = retrieval_mode if query_mode == "hybrid" else "semantic"
    candidate_pool_size = min(
        24,
        max(request.top_k, request.top_k * settings.retrieval_candidate_multiplier),
    )

    retriever = index.as_retriever(
        similarity_top_k=candidate_pool_size,
        vector_store_query_mode=query_mode,
    )
    retrieved_nodes = retriever.retrieve(request.message)
    evidences = _rerank_retrieved_nodes(request.message, retrieved_nodes, request.top_k)
    return _format_context(evidences), [_serialize_evidence(evidence) for evidence in evidences], resolved_mode


def _get_or_create_chat_session(
    db: Session,
    project_id: UUID,
    requested_session_id: UUID | None,
) -> ChatSession:
    if requested_session_id is not None:
        existing = db.get(ChatSession, requested_session_id)
        if existing is None or existing.project_id != project_id:
            raise ValueError("Chat session not found for this project")
        return existing

    chat_session = ChatSession(project_id=project_id)
    db.add(chat_session)
    db.commit()
    db.refresh(chat_session)
    return chat_session


def _persist_message(
    db: Session,
    chat_session_id: UUID,
    role: ChatRole,
    content: str,
    sources: list[dict[str, Any]] | None = None,
) -> None:
    message = ChatMessage(
        session_id=chat_session_id,
        role=role,
        content=content,
        sources=sources,
    )
    db.add(message)
    db.commit()


def _iter_completion_deltas(
    prompt: str,
    llm_model_name: str,
    provider_resolution: ProviderResolution,
) -> Generator[str, None, None]:
    llm = get_llm(llm_model_name, provider_resolution)
    previous_text = ""
    for chunk in llm.stream_complete(prompt):
        delta = getattr(chunk, "delta", "") or ""
        if delta:
            previous_text += delta
            yield delta
            continue

        full_text = getattr(chunk, "text", "") or ""
        if full_text.startswith(previous_text):
            delta = full_text[len(previous_text) :]
        else:
            delta = full_text
        previous_text = full_text
        if delta:
            yield delta


def _sse(event: str, payload: Any) -> str:
    return f"event: {event}\ndata: {json.dumps(payload, ensure_ascii=False)}\n\n"


def stream_chat_response(
    db: Session,
    project: Project,
    request: ChatRequest,
) -> Generator[str, None, None]:
    chat_session = _get_or_create_chat_session(db, project.id, request.session_id)
    _persist_message(db, chat_session.id, ChatRole.USER, request.message)

    provider_resolution = resolve_provider_context(db, project)
    context, sources, resolved_mode = _resolve_retrieval(project, request, provider_resolution)
    prompt = RAG_PROMPT_TEMPLATE.format(context=context, question=request.message)

    def iterator() -> Generator[str, None, None]:
        answer_parts: list[str] = []
        yield _sse(
            "meta",
            {
                "sessionId": str(chat_session.id),
                "retrievalMode": resolved_mode,
            },
        )
        if not sources:
            _persist_message(db, chat_session.id, ChatRole.ASSISTANT, NO_EVIDENCE_MESSAGE, [])
            yield _sse("token", {"value": NO_EVIDENCE_MESSAGE})
            yield _sse("sources", [])
            yield _sse("done", {"sessionId": str(chat_session.id)})
            return

        try:
            # Tokens are forwarded as SSE so the frontend can paint the answer incrementally
            # and attach the citations once retrieval is complete.
            for delta in _iter_completion_deltas(prompt, project.llm_model, provider_resolution):
                answer_parts.append(delta)
                yield _sse("token", {"value": delta})

            answer = "".join(answer_parts).strip()
            _persist_message(
                db,
                chat_session.id,
                ChatRole.ASSISTANT,
                answer,
                sources,
            )
            yield _sse("sources", sources)
            yield _sse("done", {"sessionId": str(chat_session.id)})
        except Exception as exc:
            yield _sse("error", {"message": str(exc)})

    return iterator()


def run_chat_completion(
    db: Session,
    project: Project,
    request: ChatRequest,
) -> dict[str, Any]:
    chat_session = _get_or_create_chat_session(db, project.id, request.session_id)
    _persist_message(db, chat_session.id, ChatRole.USER, request.message)

    provider_resolution = resolve_provider_context(db, project)
    context, sources, _ = _resolve_retrieval(project, request, provider_resolution)
    if not sources:
        _persist_message(db, chat_session.id, ChatRole.ASSISTANT, NO_EVIDENCE_MESSAGE, [])
        return {
            "answer": NO_EVIDENCE_MESSAGE,
            "session_id": chat_session.id,
            "sources": [],
        }

    prompt = RAG_PROMPT_TEMPLATE.format(context=context, question=request.message)
    answer = "".join(
        _iter_completion_deltas(prompt, project.llm_model, provider_resolution)
    ).strip()
    _persist_message(db, chat_session.id, ChatRole.ASSISTANT, answer, sources)
    return {
        "answer": answer,
        "session_id": chat_session.id,
        "sources": sources,
    }
