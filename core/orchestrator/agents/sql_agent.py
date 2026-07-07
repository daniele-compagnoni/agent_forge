"""
Percorso: core/orchestrator/agents/sql_agent.py
Autori: Daniele Compagnoni, Michele Pio Forlani, Salvatore Iavarone
Descrizione: Nodo wrapper per l'agente SQL. Gestisce il flusso generate→confirm→execute
    (Human-in-the-Loop), estrae la query pendente dalla cronologia messaggi e la
    spedisce al microservizio sql_query direttamente via HTTP.
    Supporta auto_execute=True in db_config per saltare la conferma su query SQL
    (SELECT-only — la validazione rimane nel microservizio).
"""

import os
import re
import json
import asyncio
import requests

from langchain_core.messages import HumanMessage, AIMessage

from core.orchestrator.state import AgentState

SQL_QUERY_URL = os.getenv("SQL_QUERY_URL", "http://sql_query:8003")

SQL_DB_TYPES = {"postgresql", "supabase", "mysql", "sqlite"}


def _extract_tables_from_sql_result(agent_result: dict, max_rows: int = 500) -> list[dict]:
    """
    Estrae dati tabulari strutturati dal risultato del microservizio SQL.
    Restituisce List[{title, data, total_rows, truncated}] per rendering nativo frontend.
    Ritorna [] se rows è assente o vuoto (fase generate o query senza risultati).
    """
    rows = agent_result.get("rows", [])
    if not isinstance(rows, list) or not rows:
        return []

    title = "Risultati Query SQL"

    total = len(rows)
    truncated = total > max_rows
    return [{
        "title": title,
        "data": rows[:max_rows],
        "total_rows": total,
        "truncated": truncated,
    }]


async def sql_query_agent_wrapper(state: AgentState):
    """
    Implementa il flusso generate→confirm→execute per l'agente SQL.
    Estrae le credenziali DB da db_config, determina l'action dalla cronologia
    messaggi e delega l'esecuzione al microservizio SQL direttamente.
    Se db_config.auto_execute=True e db_type è SQL, salta la conferma e
    chiama il microservizio due volte (generate → execute) in sequenza.
    """
    user_question = ""
    for msg in state["messages"]:
        if isinstance(msg, HumanMessage):
            content = msg.content
            if "[SISTEMA" in content:
                user_question = content[:content.index("[SISTEMA")].strip()
            else:
                user_question = content
            break

    db_config = state.get("db_config", {})
    session_id = state.get("session_id", "agentforge_session")

    runtime = state.get("runtime_config", {})
    sql_runtime = runtime.get("sql_agent", {})
    query_timeout = int(sql_runtime.get("query_timeout", 30))
    max_rows = int(sql_runtime.get("max_rows", 500))

    # --- Logica per la conferma in 2 step ---
    # IMPORTANTE: cercare l'ULTIMO HumanMessage, NON state["messages"][-1].
    # Dopo che il Supervisor gira, aggiunge un AIMessage alla lista messaggi,
    # quindi messages[-1] è SEMPRE l'AIMessage del Supervisor, mai il messaggio dell'utente.
    last_human_msg = ""
    for msg in reversed(state["messages"]):
        if isinstance(msg, HumanMessage):
            last_human_msg = msg.content.lower()
            if "[sistema" in last_human_msg:
                last_human_msg = last_human_msg[:last_human_msg.index("[sistema")].strip()
            break

    confirmation_words = ["esegui", "si", "sì", "ok", "vai", "confermo", "procedi", "yes", "conferma", "s", "y", "eseguila", "run"]

    action = "generate"
    query_to_execute = None

    cleaned_words = re.sub(r'[^\w\s]', '', last_human_msg).split()
    is_confirmation = any(w in cleaned_words for w in confirmation_words)

    # Messaggio breve o parola di conferma → cerca la query SQL pendente nella cronologia
    if is_confirmation or len(last_human_msg) < 15:
        for msg in reversed(state["messages"]):
            if isinstance(msg, AIMessage):
                match = re.search(r'```(?:sql|json)\r?\n(.*?)\r?\n```', msg.content, re.DOTALL)
                if match:
                    query_to_execute = match.group(1).strip()
                    action = "execute"
                    break

    auto_execute = bool(db_config.get("auto_execute", False))
    db_type = db_config.get("db_type", "").lower().strip()
    is_sql_type = db_type in SQL_DB_TYPES

    parameters = db_config.copy()
    parameters["action"] = action
    parameters["query_timeout"] = query_timeout
    parameters["max_rows"] = max_rows
    if query_to_execute:
        parameters["query_to_execute"] = query_to_execute

    # Caso edge: utente ha scritto solo parola di conferma ma non c'è query pendente
    if action == "generate" and not auto_execute:
        user_cleaned_words = re.sub(r'[^\w\s]', '', user_question.lower()).split()
        only_confirm_words = all(w in confirmation_words for w in user_cleaned_words) if user_cleaned_words else True
        if len(user_cleaned_words) < 4 and only_confirm_words:
            final_text = "⚠️ **Non c'è nessuna query SQL in memoria da confermare o eseguire.**\n\nQuesto succede se la generazione precedente è fallita, oppure se è la prima volta che scrivi in questa sessione.\n\nPer favore, **scrivi la tua richiesta completa** (es. _'Mostrami tutti i giocatori con più di 100 trofei'_)."
            prev_completed = list(state.get("completed_agents") or [])
            prev_outputs = list(state.get("agent_outputs") or [])
            prev_outputs_data = list(state.get("agent_outputs_data") or [])
            return {
                "messages": [AIMessage(content=final_text, additional_kwargs={"is_final_answer": True})],
                "agent_output": "",
                "agent_output_data": {},
                "figures": [],
                "tables": [],
                "next_agent": "FINISH",
                "completed_agents": prev_completed + ["sql_query_agent"],
                "agent_outputs": prev_outputs + [final_text],
                "agent_outputs_data": prev_outputs_data + [{}],
            }

    payload = {
        "session_id": session_id,
        "question": user_question,
        "parameters": parameters,
        "file_ids": []
    }

    tables: list = []
    raw_agent_result: dict = {}

    try:
        response = await asyncio.to_thread(
            requests.post,
            f"{SQL_QUERY_URL}/run",
            json=payload,
            timeout=query_timeout + 120
        )
        response.raise_for_status()
        result = response.json()

        status = result.get("status", "error")
        agent_result = result.get("result", {})
        error_msg = result.get("error_message", "")

        # auto_execute: se abilitato su tipi SQL e la fase era "generate", esegui subito la query
        if auto_execute and is_sql_type and action == "generate" and status == "success":
            generated_query = agent_result.get("generated_query", "")
            if generated_query:
                exec_parameters = db_config.copy()
                exec_parameters["action"] = "execute"
                exec_parameters["query_to_execute"] = generated_query
                exec_payload = {
                    "session_id": session_id,
                    "question": user_question,
                    "parameters": exec_parameters,
                    "file_ids": []
                }
                exec_response = await asyncio.to_thread(
                    requests.post,
                    f"{SQL_QUERY_URL}/run",
                    json=exec_payload,
                    timeout=200
                )
                exec_response.raise_for_status()
                result = exec_response.json()
                status = result.get("status", "error")
                agent_result = result.get("result", {})
                error_msg = result.get("error_message", "")

        if status == "success":
            # Fase EXECUTE (o auto_execute): agent_result contiene rows/columns/row_count.
            # Fase GENERATE (conferma pendente): agent_result ha solo generated_query e summary.
            has_execution_result = "rows" in agent_result

            if has_execution_result:
                tables = _extract_tables_from_sql_result(agent_result)
                raw_agent_result = agent_result

                row_count = agent_result.get("row_count", len(agent_result.get("rows", [])))
                generated_query = agent_result.get("generated_query", "")
                if isinstance(generated_query, dict):
                    query_block = f"```json\n{json.dumps(generated_query, indent=2, ensure_ascii=False)}\n```"
                else:
                    query_block = f"```sql\n{generated_query}\n```"

                agent_output = (
                    f"Query eseguita con successo. Risultati ottenuti: **{row_count} righe**."
                    f"\n\nQuery eseguita:\n{query_block}"
                    f"\n\nI risultati sono visualizzati nella tabella interattiva sottostante."
                )
            else:
                # Fase GENERATE: il summary contiene il blocco SQL + invito a confermare.
                agent_output = agent_result.get(
                    "summary",
                    json.dumps(agent_result, indent=2, ensure_ascii=False)
                )
        else:
            agent_output = f"Errore dall'agente SQL: {error_msg}"

    except Exception as e:
        agent_output = f"SQL Query Agent Exception: {type(e).__name__}: {str(e)}"

    result_msg = HumanMessage(content=f"Risultato Query SQL:\n{agent_output}")

    prev_completed = list(state.get("completed_agents") or [])
    prev_outputs = list(state.get("agent_outputs") or [])
    prev_outputs_data = list(state.get("agent_outputs_data") or [])

    return {
        "messages": [result_msg],
        # agent_output popolato per triggerare FINALIZATION nel supervisor.
        # SQL è sempre terminale nel pipeline — non esiste multi-step dopo sql_query_agent.
        "agent_output": agent_output,
        "agent_output_data": raw_agent_result,
        "figures": [],
        "tables": tables,
        "next_agent": "FINISH",
        "completed_agents": prev_completed + ["sql_query_agent"],
        "agent_outputs": prev_outputs + [agent_output],
        "agent_outputs_data": prev_outputs_data + [raw_agent_result],
    }
