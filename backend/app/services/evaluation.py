"""Evaluation service.

Runs an :class:`EvalDataset` against a project's RAG pipeline. Produces a
parent ``Run`` of kind ``EVAL`` whose child runs are individual ``QUERY`` runs
(one per dataset item). Aggregated scoring is stored as the ``eval_results``
artifact on the parent run so the existing Runs explorer can surface it
without needing a dedicated UI.
"""

from __future__ import annotations

import logging
import re
import time
import uuid
from typing import Any

from app.core.database import SessionLocal
from app.models.eval_dataset import EvalDataset
from app.models.project import Project
from app.models.run import RunKind
from app.schemas.chat import ChatRequest
from app.services.chat import run_chat_completion
from app.services.runs import start_run

logger = logging.getLogger(__name__)

_TOKEN_RE = re.compile(r"[\wÀ-ÿ]+", re.UNICODE)


def _tokenize(text: str) -> set[str]:
    return {token.lower() for token in _TOKEN_RE.findall(text or "")}


def _score_item(
    answer: str,
    sources: list[dict[str, Any]],
    expected_keywords: list[str],
    expected_filenames: list[str],
) -> dict[str, Any]:
    answer_tokens = _tokenize(answer)
    matched_keywords = [
        kw for kw in expected_keywords if _tokenize(kw).issubset(answer_tokens)
    ]
    keyword_recall = (
        len(matched_keywords) / len(expected_keywords) if expected_keywords else None
    )
    source_filenames = {
        (src.get("filename") or "").lower() for src in (sources or []) if src.get("filename")
    }
    matched_filenames = [
        fn for fn in expected_filenames if fn.lower() in source_filenames
    ]
    filename_recall = (
        len(matched_filenames) / len(expected_filenames) if expected_filenames else None
    )
    return {
        "matched_keywords": matched_keywords,
        "keyword_recall": keyword_recall,
        "matched_filenames": matched_filenames,
        "filename_recall": filename_recall,
        "has_sources": bool(sources),
        "answer_chars": len(answer or ""),
    }


def run_evaluation(dataset_id: str) -> None:
    """Background task that runs every item in a dataset and aggregates metrics."""
    dataset_uuid = uuid.UUID(dataset_id)
    with SessionLocal() as db:
        dataset = db.get(EvalDataset, dataset_uuid)
        if dataset is None:
            logger.warning("Eval dataset %s not found", dataset_id)
            return
        project = db.get(Project, dataset.project_id)
        if project is None:
            logger.warning("Project %s for eval dataset %s missing", dataset.project_id, dataset_id)
            return

        items = list(dataset.items or [])
        parent = start_run(
            kind=RunKind.EVAL,
            project_id=project.id,
            config_snapshot={
                "dataset_id": str(dataset.id),
                "dataset_name": dataset.name,
                "item_count": len(items),
                "llm_model": project.llm_model,
                "embedding_model": project.embedding_model,
            },
            summary=f"Eval `{dataset.name}` · {len(items)} item(s)",
        )

        results: list[dict[str, Any]] = []
        total_keyword_recall = 0.0
        keyword_recall_count = 0
        total_filename_recall = 0.0
        filename_recall_count = 0
        answered = 0
        with_sources = 0
        failures = 0
        t0 = time.perf_counter()

        for index, raw_item in enumerate(items):
            question = (raw_item.get("question") or "").strip()
            if not question:
                continue
            expected_keywords = list(raw_item.get("expected_keywords") or [])
            expected_filenames = list(raw_item.get("expected_filenames") or [])

            parent.emit(
                "eval-item",
                f"Running item {index + 1}/{len(items)}",
                data={"question": question[:160]},
            )
            try:
                request = ChatRequest(
                    message=question,
                    top_k=int(raw_item.get("top_k") or 8),
                    retrieval_mode=raw_item.get("retrieval_mode") or "semantic",
                    include_debug=False,
                )
                # Each call opens its own short-lived session so failures of a
                # single item never abort the whole eval.
                with SessionLocal() as item_db:
                    item_project = item_db.get(Project, project.id)
                    if item_project is None:
                        raise RuntimeError("Project disappeared mid-evaluation")
                    completion = run_chat_completion(
                        db=item_db,
                        project=item_project,
                        request=request,
                        parent_run_id=parent.id,
                    )

                answer = completion.get("answer") or ""
                sources = completion.get("sources") or []
                scoring = _score_item(answer, sources, expected_keywords, expected_filenames)
                answered += 1 if answer.strip() else 0
                with_sources += 1 if sources else 0
                if scoring["keyword_recall"] is not None:
                    total_keyword_recall += scoring["keyword_recall"]
                    keyword_recall_count += 1
                if scoring["filename_recall"] is not None:
                    total_filename_recall += scoring["filename_recall"]
                    filename_recall_count += 1
                results.append(
                    {
                        "index": index,
                        "question": question,
                        "expected_keywords": expected_keywords,
                        "expected_filenames": expected_filenames,
                        "child_run_id": completion.get("run_id"),
                        "answer": answer,
                        "source_count": len(sources),
                        "source_filenames": [src.get("filename") for src in sources],
                        **scoring,
                    }
                )
            except Exception as exc:  # noqa: BLE001
                logger.exception("Eval item %s failed", index)
                failures += 1
                parent.emit(
                    "eval-item-failed",
                    f"Item {index + 1} failed: {exc}",
                    level="error",
                )
                results.append(
                    {
                        "index": index,
                        "question": question,
                        "error": str(exc),
                    }
                )

        duration_ms = int((time.perf_counter() - t0) * 1000)

        metrics = {
            "item_count": len(items),
            "answered": answered,
            "with_sources": with_sources,
            "failures": failures,
            "avg_keyword_recall": (
                total_keyword_recall / keyword_recall_count if keyword_recall_count else None
            ),
            "avg_filename_recall": (
                total_filename_recall / filename_recall_count if filename_recall_count else None
            ),
            "duration_ms": duration_ms,
        }
        parent.add_metrics(**{k: v for k, v in metrics.items() if v is not None})
        parent.attach_artifact("eval_results", {"items": results, "metrics": metrics})
        parent.succeed(summary=(
            f"Eval `{dataset.name}` · {answered}/{len(items)} respondidos · "
            f"{failures} falha(s)"
        ))
