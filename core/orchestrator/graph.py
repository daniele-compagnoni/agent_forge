"""
Percorso: core/orchestrator/graph.py
Autori: Daniele Compagnoni, Michele Pio Forlani, Salvatore Iavarone
Descrizione: Assemblaggio del grafo LangGraph principale. Collega supervisor, router
    e agenti worker; espone app_graph come entry point per il gateway.
    Nessuna logica applicativa: solo add_node, add_edge e compile.
"""

from langgraph.graph import StateGraph, END

from core.orchestrator.state import AgentState
from core.orchestrator.supervisor import supervisor_node, supervisor_router
from core.orchestrator.agents.python_agent import python_agent_wrapper
from core.orchestrator.agents.pandas_agent import pandas_agent_wrapper
from core.orchestrator.agents.sql_agent import sql_query_agent_wrapper

workflow = StateGraph(AgentState)

workflow.add_node("supervisor", supervisor_node)
workflow.add_node("python_interpreter_agent", python_agent_wrapper)
workflow.add_node("pandas_analysis_agent", pandas_agent_wrapper)
workflow.add_node("sql_query_agent", sql_query_agent_wrapper)

workflow.set_entry_point("supervisor")

workflow.add_conditional_edges("supervisor", supervisor_router, {
    "python_interpreter_agent": "python_interpreter_agent",
    "pandas_analysis_agent": "pandas_analysis_agent",
    "sql_query_agent": "sql_query_agent",
    END: END,
})

# Tutti gli agenti worker tornano al supervisore per la finalizzazione della risposta.
# Il supervisore distingue routing da finalizzazione tramite il campo agent_output.
workflow.add_edge("python_interpreter_agent", "supervisor")
workflow.add_edge("pandas_analysis_agent", "supervisor")
workflow.add_edge("sql_query_agent", "supervisor")

app_graph = workflow.compile()
