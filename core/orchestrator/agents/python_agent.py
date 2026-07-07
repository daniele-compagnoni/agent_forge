"""
Percorso: core/orchestrator/agents/python_agent.py
Autori: Daniele Compagnoni, Michele Pio Forlani, Salvatore Iavarone
Descrizione: Sottografo Actor-Critic per la generazione ed esecuzione di codice Python.
    Include il coder (generazione), l'executor (sandbox Docker), il critic (diagnosi errori)
    e il wrapper che integra il sottografo nel grafo principale.
"""

import os
import re
import json
import asyncio
import requests

from langgraph.graph import StateGraph, END
from langchain_core.messages import HumanMessage
from langchain_core.prompts import ChatPromptTemplate, MessagesPlaceholder

from core.orchestrator.state import AgentState, PythonAgentState
from core.llm.llm_agent import LLMAgent
from core.llm.prompts import python_coder_instruction, actor_prompt, critic_prompt

CODE_INTERPRETER_URL = os.getenv("CODE_INTERPRETER_URL", "http://code_interpreter:8001")


async def python_coder_node(state: PythonAgentState):
    agent = LLMAgent(temperature=0.1, role="coder")

    if state.get("status") == "ERROR" and state.get("critic_rules"):
        prompt = actor_prompt
        chain = prompt | agent.llm
        response = await chain.ainvoke({
            "original_task": str(state["messages"]),
            "critic_rules": state["critic_rules"],
            "negative_constraints": ""
        })
    else:
        prompt = ChatPromptTemplate.from_messages([
            ("system", python_coder_instruction),
            MessagesPlaceholder(variable_name="messages"),
        ])
        chain = prompt | agent.llm
        response = await chain.ainvoke({"messages": state["messages"]})

    content = response.content

    # Estrai tutti i blocchi markdown e prendi il più lungo (il codice reale)
    blocks = re.findall(r'```(?:python)?\s*(.*?)```', content, re.DOTALL)
    if blocks:
        code = max(blocks, key=len).strip()
    else:
        code = content.strip()

    # Rimuove backtick non chiusi rimasti nel corpo del blocco estratto
    code = "\n".join(
        line for line in code.splitlines()
        if not line.strip().startswith("```")
    )

    return {"messages": [response], "code": code}


async def python_executor_node(state: PythonAgentState):
    import time
    code = state.get("code", "")

    # Default allineato a EXECUTION_TIMEOUT (60s), +15s margine generoso per overhead Docker
    runtime = state.get("runtime_config", {})
    python_config = runtime.get("python_agent", {})
    default_timeout = int(os.getenv("EXECUTION_TIMEOUT", "60"))  # FIX 2: era "30"
    timeout = int(python_config.get("timeout", default_timeout))
    http_timeout = timeout + 15                                   # FIX 2: era +5
    truncation = int(python_config.get("truncation", 4000))
    session_id = state.get("session_id", "agentforge_session")

    payload = {
        "session_id": session_id,
        "question": "Run this code",
        "parameters": {"code": code, "truncation": truncation},
        "file_ids": []
    }

    t_start = time.monotonic()
    try:
        response = await asyncio.to_thread(
            requests.post,
            f"{CODE_INTERPRETER_URL}/run",
            json=payload,
            timeout=http_timeout
        )
        response.raise_for_status()
        result = response.json()

        agent_result = result.get("result", {})
        status = result.get("status", "ERROR").upper()
        stdout = agent_result.get("stdout", "")
        stderr = agent_result.get("stderr", result.get("error_message", ""))
        figures = agent_result.get("figures", [])

        exec_output = f"Stdout:\n{stdout}\nStderr:\n{stderr}"
    except Exception as e:
        status = "ERROR"
        stderr = str(e)
        exec_output = f"Exception: {stderr}"
        figures = []

    # Accumula il tempo per il circuit breaker in python_router
    elapsed = time.monotonic() - t_start
    total_elapsed = float(state.get("total_elapsed_seconds", 0.0)) + elapsed

    msg = HumanMessage(
        content=f"Risultato Esecuzione Sandbox:\n{exec_output}",
        additional_kwargs={"figures": figures}
    )
    return {
        "messages": [msg],
        "execution_result": stderr if status == "ERROR" else stdout,
        "status": status,
        "total_elapsed_seconds": total_elapsed,  # FIX 3
    }


async def python_critic_node(state: PythonAgentState):
    agent = LLMAgent(temperature=0.3, role="coder")
    chain = critic_prompt | agent.llm

    response = await chain.ainvoke({
        "original_code": state.get("code", ""),
        "traceback": state.get("execution_result", "")
    })

    current_retries = int(state.get("retry_count", 0))
    return {"critic_rules": response.content, "retry_count": current_retries + 1}


def python_router(state: PythonAgentState):
    """
    Edge condizionale del sotto-grafo Actor-Critic. Condizioni di uscita:
    - status == ERROR e retry_count < max_retries → "critic"
    - retry_count >= max_retries o elapsed > timeout × max_retries × 1.5 → END
    """
    runtime = state.get("runtime_config", {})
    python_config = runtime.get("python_agent", {})
    max_retries = int(python_config.get("max_retries", os.getenv("MAX_RETRIES", "3")))
    current_retries = int(state.get("retry_count", 0))

    # Circuit breaker sul tempo totale
    default_timeout = int(os.getenv("EXECUTION_TIMEOUT", "60"))
    timeout = int(python_config.get("timeout", default_timeout))
    max_agent_time = timeout * max_retries * 1.5
    total_elapsed = float(state.get("total_elapsed_seconds", 0.0))

    if current_retries >= max_retries:
        return END

    if total_elapsed > max_agent_time:
        import logging
        logging.warning(
            f"[Actor-Critic] circuit breaker: tempo totale {total_elapsed:.1f}s > limite {max_agent_time:.1f}s"
        )
        return END

    if state.get("status") == "ERROR":
        return "critic"

    return END


python_graph = StateGraph(PythonAgentState)
python_graph.add_node("coder", python_coder_node)
python_graph.add_node("executor", python_executor_node)
python_graph.add_node("critic", python_critic_node)
python_graph.set_entry_point("coder")
python_graph.add_edge("coder", "executor")
python_graph.add_conditional_edges("executor", python_router, {"critic": "critic", END: END})
python_graph.add_edge("critic", "coder")
python_app = python_graph.compile()


async def python_agent_wrapper(state: AgentState):
    """Wrapper del sotto-grafo Actor-Critic. Propaga runtime_config per timeout e max_retries."""
    figures: list = []

    # Se c'è un output strutturato da un agente precedente (es. pandas), lo inietta
    # come primo messaggio in modo che il coder possa usare dati reali senza inventarli.
    agent_output_data = state.get("agent_output_data") or {}
    messages_for_python = list(state["messages"])
    if agent_output_data:
        messages_for_python = [
            HumanMessage(
                content=(
                    "Dati disponibili da step precedente:\n"
                    + json.dumps(agent_output_data, ensure_ascii=False, indent=2)
                )
            )
        ] + messages_for_python

    response = await python_app.ainvoke({
        "messages": messages_for_python,
        "runtime_config": state.get("runtime_config", {}),
        "retry_count": 0,
        "code": "",
        "execution_result": "",
        "status": "",
        "critic_rules": "",
        "session_id": state.get("session_id", "agentforge_session"),  
        "total_elapsed_seconds": 0.0,                              
    })

    # Estrai il risultato dell'esecuzione (ultimo HumanMessage del sub-grafo) per il tracking multi-step.
    # Estrae anche le figure prodotte dall'executor che sono in additional_kwargs["figures"].
    py_output = ""
    for msg in reversed(response.get("messages", [])):
        if isinstance(msg, HumanMessage):
            py_output = msg.content
            # FIX #6: propaga le figure generate nella sandbox verso il grafo principale
            msg_figures = msg.additional_kwargs.get("figures", [])
            if msg_figures:
                figures = msg_figures
            break

    prev_completed = list(state.get("completed_agents") or [])
    prev_outputs = list(state.get("agent_outputs") or [])
    prev_outputs_data = list(state.get("agent_outputs_data") or [])

    return {
        "messages": response["messages"][-2:],
        "figures": figures,
        "agent_output": "",
        "agent_output_data": {},
        "completed_agents": prev_completed + ["python_interpreter_agent"],
        "agent_outputs": prev_outputs + [py_output],
        "agent_outputs_data": prev_outputs_data + [{}],
    }
