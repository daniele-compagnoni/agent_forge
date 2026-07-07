"""
Percorso: core/llm/tools.py
Autori: Daniele Compagnoni, Michele Pio Forlani, Salvatore Iavarone
Descrizione: Tool del Supervisor. Contiene route_to_agent, l'unico tool usato dal
    Supervisor per comunicare la sua decisione di routing tramite tool calling nativo
    invece di JSON testuale.
"""
import json
from typing import List, Literal
from langchain_core.tools import tool


@tool
def route_to_agent(
    next_agent: Literal[
        "python_interpreter_agent",
        "pandas_analysis_agent",
        "sql_query_agent",
        "FINISH",
    ],
    reason: str,
    file_ids: List[str] = [],
    final_answer: str = "",
) -> str:
    """
    Serializza la decisione di routing del Supervisor in JSON strutturato.
    Chiamato a ogni turno — sostituisce il JSON testuale con tool calling nativo.

    Args:
        next_agent: Agente a cui delegare. "FINISH" per rispondere direttamente.
        reason: Motivazione breve della scelta (es. "file CSV presente → pandas").
        file_ids: ID dei file da passare (solo per pandas_analysis_agent, altrimenti []).
        final_answer: Risposta testuale completa in italiano. Compilare solo se
            next_agent è "FINISH". Se si delega a un agente, lasciare vuoto.
    """
    return json.dumps({
        "next_agent": next_agent,
        "reason": reason,
        "file_ids": file_ids,
        "final_answer": final_answer,
    })