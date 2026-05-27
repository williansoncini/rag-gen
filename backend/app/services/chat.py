import hashlib
import json
import re
import time
from collections.abc import Generator
from dataclasses import dataclass
from typing import Any
from uuid import UUID

from llama_index.core import VectorStoreIndex
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models.chat import ChatMessage, ChatRole, ChatSession
from app.models.project import Project
from app.models.run import RunKind
from app.schemas.chat import ChatRequest
from app.services.providers import get_embedding_model, get_llm
from app.services.provider_settings import ProviderResolution, resolve_provider_context
from app.services.qdrant import get_vector_store
from app.services.runs import RunHandle, start_run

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

PROFILE_RAG_PROMPT_TEMPLATE = """You are the assistant of a multi-project RAG platform.
Answer in the same language used by the user.
Use only the retrieved evidence below.

Rules:
- The user is asking who a person is or asking for a short profile.
- When the evidence comes from resumes, profiles, cover letters, or bios, summarize the person using the most descriptive evidence first.
- Prefer role, experience, companies, education, and main technologies when those facts are explicitly present in the evidence.
- Do not rely on signatures, greetings, titles, contact blocks, or social links as the main support when richer evidence is available.
- Cite the supporting source inline using [filename] or [filename p.X] whenever you make a concrete claim.
- If the evidence is still insufficient, explicitly say that you did not find enough support in the indexed documents.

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
    "me",
    "nas",
    "nos",
    "para",
    "pelas",
    "pelos",
    "por",
    "qual",
    "quais",
    "que",
    "quem",
    "sem",
    "sobre",
    "the",
    "this",
    "tell",
    "uma",
    "use",
    "used",
    "user",
    "who",
}

PROFILE_QUERY_PREFIXES = (
    "quem e ",
    "quem e?",
    "quem é ",
    "who is ",
    "tell me about ",
    "fale sobre ",
    "me fale sobre ",
)

PROFILE_CUE_TERMS = (
    "analista",
    "bachelor",
    "bi",
    "cloud",
    "data engineer",
    "dados",
    "desenvolvedor",
    "developer",
    "engenheiro",
    "engineer",
    "experience",
    "experiencia",
    "fastapi",
    "full stack",
    "github actions",
    "power bi",
    "profissional",
    "professional",
    "python",
    "react",
    "resume",
    "summary",
)

NO_EVIDENCE_REASON_NO_SELECTED_SOURCES = "no_sources_selected_after_rerank"
NO_EVIDENCE_REASON_LLM_REJECTED_CONTEXT = "llm_rejected_context_as_insufficient"


@dataclass(frozen=True)
class RetrievedEvidence:
    fingerprint: str
    content: str
    filename: str | None
    page_number: int | None
    document_file_id: str | None
    semantic_score: float
    lexical_score: float
    information_score: float
    low_information: bool
    combined_score: float


@dataclass(frozen=True)
class RetrievalResolution:
    context: str
    sources: list[dict[str, Any]]
    resolved_mode: str
    debug: dict[str, Any]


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


def _is_profile_query(question: str) -> bool:
    normalized_question = _normalize_text(question)
    return normalized_question.startswith(PROFILE_QUERY_PREFIXES)


def _contains_profile_cues(content: str) -> bool:
    normalized_content = _normalize_text(content)
    return any(term in normalized_content for term in PROFILE_CUE_TERMS)


def _compute_information_score(content: str) -> tuple[float, bool]:
    normalized_content = _normalize_text(content)
    words = normalized_content.split()
    lines = [line.strip() for line in content.splitlines() if line.strip()]
    score = 1.0

    if len(words) < 14:
        score *= 0.72
    elif len(words) < 28:
        score *= 0.88

    if len(content) < 90:
        score *= 0.78
    elif len(content) > 650:
        score *= 0.94

    if len(lines) <= 2 and len(words) <= 12:
        score *= 0.72

    if re.search(r"https?://|www\.|linkedin|github|@", normalized_content):
        score *= 0.55

    if re.search(
        r"\b(atenciosamente|best regards|regards|sincerely|curriculum|resume|carta de apresentacao|cover letter)\b",
        normalized_content,
    ):
        score *= 0.72

    low_information = score < 0.65
    return max(min(score, 1.0), 0.0), low_information


def _serialize_evidence(evidence: RetrievedEvidence) -> dict[str, Any]:
    excerpt = evidence.content[:320]

    return {
        "score": round(evidence.combined_score, 4),
        "semantic_score": round(evidence.semantic_score, 4),
        "lexical_score": round(evidence.lexical_score, 4),
        "information_score": round(evidence.information_score, 4),
        "low_information": evidence.low_information,
        "filename": evidence.filename,
        "page_number": evidence.page_number,
        "document_file_id": evidence.document_file_id,
        "excerpt": excerpt,
    }


def _rerank_retrieved_nodes(
    question: str,
    retrieved_nodes: list[Any],
    top_k: int,
) -> tuple[list[RetrievedEvidence], list[RetrievedEvidence], dict[str, str | None], bool]:
    settings = get_settings()
    query_terms = _tokenize_query_terms(question)
    profile_query = _is_profile_query(question)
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
        information_score, low_information = _compute_information_score(content)
        combined_score = (semantic_score * 0.58) + (lexical_score * 0.24) + (information_score * 0.18)
        if query_terms and lexical_score == 0.0:
            combined_score *= 0.82 if profile_query else 0.6
        if low_information:
            combined_score *= 0.72
        if len(content) < settings.minimum_element_chars:
            combined_score *= 0.8
        if profile_query and _contains_profile_cues(content):
            combined_score += 0.08

        ranked.append(
            RetrievedEvidence(
                fingerprint=fingerprint,
                content=content,
                filename=metadata.get("filename"),
                page_number=metadata.get("page_number"),
                document_file_id=metadata.get("document_file_id"),
                semantic_score=semantic_score,
                lexical_score=lexical_score,
                information_score=information_score,
                low_information=low_information,
                combined_score=combined_score,
            )
        )

    ranked.sort(
        key=lambda evidence: (
            evidence.combined_score,
            evidence.semantic_score,
            evidence.information_score,
            evidence.lexical_score,
            len(evidence.content),
        ),
        reverse=True,
    )

    filtered: list[RetrievedEvidence] = []
    rejection_reasons: dict[str, str | None] = {}
    for evidence in ranked:
        if (
            evidence.combined_score >= settings.retrieval_min_score
            or evidence.lexical_score >= settings.retrieval_min_lexical_overlap
            or (
                profile_query
                and evidence.semantic_score >= settings.retrieval_min_score * 0.7
                and evidence.information_score >= 0.72
            )
            or (
                evidence.semantic_score >= settings.retrieval_min_score * 1.1
                and not evidence.low_information
            )
        ):
            filtered.append(evidence)
            rejection_reasons[evidence.fingerprint] = None
            continue

        if evidence.low_information:
            rejection_reasons[evidence.fingerprint] = "low_information_chunk"
        elif evidence.lexical_score == 0.0 and evidence.semantic_score < settings.retrieval_min_score * 0.7:
            rejection_reasons[evidence.fingerprint] = "weak_semantic_match"
        else:
            rejection_reasons[evidence.fingerprint] = "below_threshold"

    if profile_query:
        for evidence in ranked:
            if evidence in filtered:
                continue
            if len(filtered) >= top_k:
                break
            if evidence.information_score >= 0.78 and evidence.semantic_score >= settings.retrieval_min_score * 0.6:
                filtered.append(evidence)
                rejection_reasons[evidence.fingerprint] = None

        prioritized = _prioritize_profile_evidences(filtered, top_k)
        prioritized_fingerprints = {evidence.fingerprint for evidence in prioritized}
        for evidence in filtered:
            if evidence.fingerprint not in prioritized_fingerprints and rejection_reasons.get(evidence.fingerprint) is None:
                rejection_reasons[evidence.fingerprint] = "deprioritized_low_information_match"
        filtered = prioritized

    if not filtered and ranked and ranked[0].combined_score >= settings.retrieval_min_score * 0.75:
        filtered = ranked[:1]
        rejection_reasons[ranked[0].fingerprint] = None

    return filtered[:top_k], ranked, rejection_reasons, profile_query


def _prioritize_profile_evidences(
    evidences: list[RetrievedEvidence],
    top_k: int,
) -> list[RetrievedEvidence]:
    informative = [evidence for evidence in evidences if not evidence.low_information]
    low_information = [evidence for evidence in evidences if evidence.low_information]

    informative.sort(
        key=lambda evidence: (
            _contains_profile_cues(evidence.content),
            evidence.information_score,
            evidence.semantic_score,
            evidence.combined_score,
            len(evidence.content),
        ),
        reverse=True,
    )
    low_information.sort(
        key=lambda evidence: (
            evidence.lexical_score,
            evidence.semantic_score,
            evidence.combined_score,
        ),
        reverse=True,
    )

    prioritized = informative[:top_k]
    remaining_slots = max(top_k - len(prioritized), 0)
    if remaining_slots == 0:
        return prioritized

    low_information_limit = 1 if informative else min(2, remaining_slots)
    prioritized.extend(low_information[: min(remaining_slots, low_information_limit)])
    return prioritized


def _build_debug_payload(
    *,
    question: str,
    query_terms: set[str],
    candidate_pool_size: int,
    resolved_mode: str,
    query_mode: str,
    retrieved_nodes_count: int,
    ranked_evidences: list[RetrievedEvidence],
    selected_evidences: list[RetrievedEvidence],
    rejection_reasons: dict[str, str | None],
    profile_query: bool,
    context: str,
    no_evidence_reason: str | None = None,
    answer_guard_triggered: bool = False,
) -> dict[str, Any]:
    selected_fingerprints = {evidence.fingerprint for evidence in selected_evidences}
    top_candidates = []
    for evidence in ranked_evidences[:8]:
        serialized = _serialize_evidence(evidence)
        serialized["selected"] = evidence.fingerprint in selected_fingerprints
        serialized["rejection_reason"] = rejection_reasons.get(evidence.fingerprint)
        serialized["content_length"] = len(evidence.content)
        top_candidates.append(serialized)

    return {
        "question": question,
        "query_terms": sorted(query_terms),
        "profile_query": profile_query,
        "retrieval_mode": resolved_mode,
        "query_mode": query_mode,
        "candidate_pool_size": candidate_pool_size,
        "raw_candidate_count": retrieved_nodes_count,
        "ranked_candidate_count": len(ranked_evidences),
        "selected_count": len(selected_evidences),
        "context_char_count": len(context),
        "no_evidence_reason": no_evidence_reason,
        "answer_guard_triggered": answer_guard_triggered,
        "context_preview": context[:1400],
        "top_candidates": top_candidates,
    }


def _build_prompt(question: str, context: str) -> str:
    template = PROFILE_RAG_PROMPT_TEMPLATE if _is_profile_query(question) else RAG_PROMPT_TEMPLATE
    return template.format(context=context, question=question)


def _answer_reports_insufficient_evidence(answer: str) -> bool:
    normalized_answer = _normalize_text(answer)
    return any(
        marker in normalized_answer
        for marker in (
            "nao encontrei evidencias suficientes",
            "nao encontrei suporte suficiente",
            "nao foi encontrada nos documentos indexados",
            "did not find enough support",
            "insufficient evidence",
        )
    )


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
) -> RetrievalResolution:
    settings = get_settings()
    query_terms = _tokenize_query_terms(request.message)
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
    selected_evidences, ranked_evidences, rejection_reasons, profile_query = _rerank_retrieved_nodes(
        request.message,
        retrieved_nodes,
        request.top_k,
    )
    context = _format_context(selected_evidences)
    sources = [_serialize_evidence(evidence) for evidence in selected_evidences]
    no_evidence_reason = None
    if not selected_evidences:
        no_evidence_reason = "retriever_returned_no_candidates" if not ranked_evidences else NO_EVIDENCE_REASON_NO_SELECTED_SOURCES

    return RetrievalResolution(
        context=context,
        sources=sources,
        resolved_mode=resolved_mode,
        debug=_build_debug_payload(
            question=request.message,
            query_terms=query_terms,
            candidate_pool_size=candidate_pool_size,
            resolved_mode=resolved_mode,
            query_mode=query_mode,
            retrieved_nodes_count=len(retrieved_nodes),
            ranked_evidences=ranked_evidences,
            selected_evidences=selected_evidences,
            rejection_reasons=rejection_reasons,
            profile_query=profile_query,
            context=context,
            no_evidence_reason=no_evidence_reason,
        ),
    )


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

    run = start_run(
        kind=RunKind.QUERY,
        project_id=project.id,
        chat_session_id=chat_session.id,
        config_snapshot={
            "llm_model": project.llm_model,
            "embedding_model": project.embedding_model,
            "retrieval_mode": request.retrieval_mode,
            "top_k": request.top_k,
        },
        summary=request.message[:200],
    )
    run.emit("input", "Received user message", data={"message": request.message})

    t0 = time.perf_counter()
    provider_resolution = resolve_provider_context(db, project)
    retrieval = _resolve_retrieval(project, request, provider_resolution)
    retrieve_ms = int((time.perf_counter() - t0) * 1000)
    run.emit(
        "retrieve",
        "Retrieval complete",
        data={
            "resolved_mode": retrieval.resolved_mode,
            "sources_count": len(retrieval.sources),
            "context_chars": len(retrieval.context or ""),
            "duration_ms": retrieve_ms,
        },
    )
    run.attach_artifact("retrieval_debug", retrieval.debug)
    if retrieval.sources:
        run.attach_artifact("sources", retrieval.sources)

    prompt = _build_prompt(request.message, retrieval.context)
    chat_session_id = chat_session.id

    def iterator() -> Generator[str, None, None]:
        answer_parts: list[str] = []
        debug_payload = retrieval.debug
        yield _sse(
            "meta",
            {
                "sessionId": str(chat_session_id),
                "retrievalMode": retrieval.resolved_mode,
                "runId": str(run.id),
            },
        )
        if request.include_debug:
            yield _sse("debug", debug_payload)
        if not retrieval.sources:
            _persist_message(db, chat_session_id, ChatRole.ASSISTANT, NO_EVIDENCE_MESSAGE, [])
            yield _sse("token", {"value": NO_EVIDENCE_MESSAGE})
            yield _sse("sources", [])
            yield _sse("done", {"sessionId": str(chat_session_id), "runId": str(run.id)})
            run.add_metrics(
                retrieve_ms=retrieve_ms,
                sources=0,
                answer_chars=len(NO_EVIDENCE_MESSAGE),
                no_evidence=True,
                no_evidence_reason=debug_payload.get("no_evidence_reason"),
            )
            run.succeed(summary="No evidence; returned fallback message")
            return

        try:
            gen_start = time.perf_counter()
            # Tokens are forwarded as SSE so the frontend can paint the answer incrementally
            # and attach the citations once retrieval is complete.
            for delta in _iter_completion_deltas(prompt, project.llm_model, provider_resolution):
                answer_parts.append(delta)
                yield _sse("token", {"value": delta})

            answer = "".join(answer_parts).strip()
            generate_ms = int((time.perf_counter() - gen_start) * 1000)
            answer_guard_triggered = _answer_reports_insufficient_evidence(answer)
            _persist_message(
                db,
                chat_session_id,
                ChatRole.ASSISTANT,
                answer,
                retrieval.sources,
            )
            yield _sse("sources", retrieval.sources)
            if request.include_debug:
                yield _sse(
                    "debug",
                    {
                        **debug_payload,
                        "answer_guard_triggered": answer_guard_triggered,
                        "no_evidence_reason": (
                            NO_EVIDENCE_REASON_LLM_REJECTED_CONTEXT if answer_guard_triggered else debug_payload.get("no_evidence_reason")
                        ),
                        "final_answer_excerpt": answer[:600],
                    },
                )
            yield _sse("done", {"sessionId": str(chat_session_id), "runId": str(run.id)})
            run.attach_artifact("answer", {"text": answer, "sources": retrieval.sources})
            run.add_metrics(
                retrieve_ms=retrieve_ms,
                generate_ms=generate_ms,
                sources=len(retrieval.sources),
                answer_chars=len(answer),
                answer_guard_triggered=answer_guard_triggered,
            )
            run.succeed(summary=answer[:200] if answer else "Empty answer")
        except Exception as exc:
            yield _sse("error", {"message": str(exc)})
            run.fail(str(exc))

    return iterator()


def run_chat_completion(
    db: Session,
    project: Project,
    request: ChatRequest,
    *,
    parent_run_id: UUID | None = None,
) -> dict[str, Any]:
    chat_session = _get_or_create_chat_session(db, project.id, request.session_id)
    _persist_message(db, chat_session.id, ChatRole.USER, request.message)

    run = start_run(
        kind=RunKind.QUERY,
        project_id=project.id,
        parent_run_id=parent_run_id,
        chat_session_id=chat_session.id,
        config_snapshot={
            "llm_model": project.llm_model,
            "embedding_model": project.embedding_model,
            "retrieval_mode": request.retrieval_mode,
            "top_k": request.top_k,
            "public_api": True,
            "parent_run_id": str(parent_run_id) if parent_run_id else None,
        },
        summary=request.message[:200],
    )

    try:
        t0 = time.perf_counter()
        provider_resolution = resolve_provider_context(db, project)
        retrieval = _resolve_retrieval(project, request, provider_resolution)
        retrieve_ms = int((time.perf_counter() - t0) * 1000)
        run.emit(
            "retrieve",
            "Retrieval complete",
            data={
                "resolved_mode": retrieval.resolved_mode,
                "sources_count": len(retrieval.sources),
                "duration_ms": retrieve_ms,
            },
        )
        run.attach_artifact("retrieval_debug", retrieval.debug)
        if retrieval.sources:
            run.attach_artifact("sources", retrieval.sources)

        if not retrieval.sources:
            _persist_message(db, chat_session.id, ChatRole.ASSISTANT, NO_EVIDENCE_MESSAGE, [])
            payload = {
                "answer": NO_EVIDENCE_MESSAGE,
                "session_id": chat_session.id,
                "sources": [],
                "run_id": str(run.id),
            }
            if request.include_debug:
                payload["debug"] = retrieval.debug
            run.add_metrics(retrieve_ms=retrieve_ms, sources=0, no_evidence=True)
            run.succeed(summary="No evidence; returned fallback message")
            return payload

        prompt = _build_prompt(request.message, retrieval.context)
        gen_start = time.perf_counter()
        answer = "".join(
            _iter_completion_deltas(prompt, project.llm_model, provider_resolution)
        ).strip()
        generate_ms = int((time.perf_counter() - gen_start) * 1000)
        debug_payload = retrieval.debug
        if request.include_debug:
            debug_payload = {
                **debug_payload,
                "answer_guard_triggered": _answer_reports_insufficient_evidence(answer),
                "no_evidence_reason": (
                    NO_EVIDENCE_REASON_LLM_REJECTED_CONTEXT
                    if _answer_reports_insufficient_evidence(answer)
                    else debug_payload.get("no_evidence_reason")
                ),
                "final_answer_excerpt": answer[:600],
            }

        _persist_message(db, chat_session.id, ChatRole.ASSISTANT, answer, retrieval.sources)
        payload = {
            "answer": answer,
            "session_id": chat_session.id,
            "sources": retrieval.sources,
            "run_id": str(run.id),
        }
        if request.include_debug:
            payload["debug"] = debug_payload

        run.attach_artifact("answer", {"text": answer, "sources": retrieval.sources})
        run.add_metrics(
            retrieve_ms=retrieve_ms,
            generate_ms=generate_ms,
            sources=len(retrieval.sources),
            answer_chars=len(answer),
        )
        run.succeed(summary=answer[:200] if answer else "Empty answer")
        return payload
    except Exception as exc:
        run.fail(str(exc))
        raise
