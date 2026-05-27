from fastapi import APIRouter
from fastapi.responses import StreamingResponse

from app.api.deps import DatabaseSession, get_project_by_api_key_or_404, validate_project_runtime_or_400
from app.schemas.chat import ChatRequest, PublicQueryRequest, PublicQueryResponse
from app.services.chat import run_chat_completion, stream_chat_response

router = APIRouter()


@router.post("/query/{project_api_key}", response_model=PublicQueryResponse)
def query_project(project_api_key: str, payload: PublicQueryRequest, db: DatabaseSession):
    project = get_project_by_api_key_or_404(db, project_api_key)
    validate_project_runtime_or_400(db, project)
    chat_request = ChatRequest(
        message=payload.message,
        session_id=payload.session_id,
        retrieval_mode=payload.retrieval_mode,
        top_k=payload.top_k,
        include_debug=payload.include_debug,
    )

    if payload.stream:
        stream = stream_chat_response(db=db, project=project, request=chat_request)
        return StreamingResponse(
            stream,
            media_type="text/event-stream",
            headers={
                "Cache-Control": "no-cache",
                "X-Accel-Buffering": "no",
            },
        )

    return PublicQueryResponse(**run_chat_completion(db=db, project=project, request=chat_request))
