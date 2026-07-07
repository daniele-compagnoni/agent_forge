from fastapi import APIRouter, HTTPException
from pydantic import BaseModel
from ..db import get_sessions, create_session, get_messages, delete_session, rename_session
import sys
import os

# Hack for direct import from core
try:
    # Aggiungi la root del progetto al sys.path
    root_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), "../../../"))
    if root_dir not in sys.path:
        sys.path.append(root_dir)
        
    from core.llm.factory import get_llm_client
    from langchain_core.messages import HumanMessage, SystemMessage
except ImportError as e:
    print("ImportError in sessions_router:", e)
    pass

router = APIRouter(prefix="/api/sessions", tags=["sessions"])

@router.get("")
async def list_sessions():
    try:
        sessions = get_sessions()
        return {"sessions": sessions}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@router.post("")
async def new_session():
    try:
        session = create_session()
        return session
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@router.get("/{session_id}")
async def get_session_history(session_id: str):
    try:
        messages = get_messages(session_id)
        return {"messages": messages}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@router.delete("/{session_id}")
async def remove_session(session_id: str):
    try:
        delete_session(session_id)
        return {"status": "success"}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

class RenameRequest(BaseModel):
    title: str

@router.put("/{session_id}/title")
async def rename_session_endpoint(session_id: str, req: RenameRequest):
    try:
        rename_session(session_id, req.title)
        return {"title": req.title}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
