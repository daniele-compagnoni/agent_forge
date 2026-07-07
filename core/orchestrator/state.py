"""
Percorso: core/orchestrator/state.py
Autori: Daniele Compagnoni, Michele Pio Forlani, Salvatore Iavarone
Descrizione: TypedDict che definiscono lo stato condiviso tra i nodi del grafo LangGraph.
    AgentState è lo stato principale del grafo multi-agente;
    PythonAgentState è lo stato isolato del sottografo Actor-Critic.
"""

from typing import TypedDict, Annotated, Sequence

from langgraph.graph.message import add_messages
from langchain_core.messages import BaseMessage


class AgentState(TypedDict):
    messages: Annotated[Sequence[BaseMessage], add_messages]
    next_agent: str
    file_ids: list[str]
    db_config: dict           # Configurazione DB iniettata dal frontend (credenziali runtime)
    runtime_config: dict      # Parametri runtime dalla Control Plane (timeout, max_retries, ecc.)
    session_id: str           # UUID di sessione generato dal frontend per isolare file e contesti
    token_usage: dict         # Uso token dell'ultima chiamata LLM (per telemetria Context Saturation)
    agent_output: str         # Short summary dell'agente corrente (max ~500 char) — non finisce nella lista messages
    agent_output_data: dict   # Dati strutturati grezzi dell'ultimo agente (passati al prossimo in multi-step)
    figures: list             # Figure/grafici prodotti dall'agente — propagati fuori dai messages
    tables: list              # Dati tabulari strutturati prodotti da pandas_agent per rendering nativo frontend
    completed_agents: list[str]   # agenti già eseguiti in questo turno
    agent_outputs: list[str]      # output accumulati in ordine di esecuzione
    agent_outputs_data: list[dict]  # dati strutturati accumulati in parallelo a agent_outputs
    max_agent_calls: int          # hard cap anti-loop (default 3)


class PythonAgentState(TypedDict):
    messages: Annotated[Sequence[BaseMessage], add_messages]
    code: str
    execution_result: str
    status: str
    critic_rules: str
    retry_count: int           # Contatore iterazioni Actor-Critic per rispettare max_retries runtime
    runtime_config: dict       # Parametri runtime dalla Control Plane (timeout, max_retries)
    session_id: str            # FIX 1: UUID sessione propagato da AgentState per isolare lo stato sandbox
    total_elapsed_seconds: float  # FIX 3: tempo totale accumulato dal ciclo Actor-Critic (circuit breaker)
