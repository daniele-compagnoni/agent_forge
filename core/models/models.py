"""
Percorso: core/models/models.py
Autori: Daniele Compagnoni, Michele Pio Forlani, Salvatore Iavarone
Descrizione: Schemi Pydantic condivisi tra i microservizi: AgentInput (richiesta al worker)
    e AgentOutput (risposta standardizzata).
"""
from pydantic import BaseModel
from typing import Any, Optional, List, Dict

class AgentInput(BaseModel):
    session_id: str
    question: str = ""
    parameters: Dict[str, Any] = {}
    file_ids: List[str] = []

class AgentOutput(BaseModel):
    agent_name: str
    status: str          # "success" | "error" | "partial"
    result: Dict[str, Any] = {}
    visualization: Optional[str] = None
    error_message: Optional[str] = None
    metadata: Dict[str, Any] = {}
