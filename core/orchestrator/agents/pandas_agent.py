"""
Percorso: core/orchestrator/agents/pandas_agent.py
Autori: Daniele Compagnoni, Michele Pio Forlani, Salvatore Iavarone
Descrizione: Nodo wrapper per l'agente Pandas. Chiama il microservizio pandas_analysis
    direttamente via HTTP, produce un riassunto intent-aware in Markdown e aggiorna
    lo stato del grafo con output e dati strutturati per eventuali step successivi.
"""

import os
import re
import asyncio
import requests

from langchain_core.messages import HumanMessage

from core.orchestrator.state import AgentState

PANDAS_ANALYSIS_URL = os.getenv("PANDAS_ANALYSIS_URL", "http://pandas_analysis:8002")


def _make_intent_aware_summary(
    agent_result: dict,
    metadata: dict,
    error_msg: str,
    status: str,
    user_question: str = ""
) -> str:
    """
    Formatta il risultato dell'analisi Pandas in Markdown strutturato per il supervisor.
    Il formato varia per intent: tabelle per AGGREGATE/FILTER, pivot describe() per
    SUMMARY, metadata compatti per TREND/CORRELATION. Applica un hard cap di caratteri
    per rispettare la context window del modello.
    """
    if status != "success":
        return f"Errore nell'analisi del dataset: {error_msg or 'Errore sconosciuto'}"

    # Hard cap per rispettare la context window del provider configurato
    MAX_OUTPUT_CHARS = 3500

    intents = metadata.get("intents", [])
    shape = metadata.get("profile_shape", {})

    def _to_md_table(data_list, max_rows=None):
        if not data_list: return ""
        if max_rows and len(data_list) > max_rows:
            data_list = data_list[:max_rows]
            truncated = True
        else:
            truncated = False

        headers = list(data_list[0].keys())
        header_row = "| " + " | ".join(str(h) for h in headers) + " |"
        sep_row = "| " + " | ".join(["---"] * len(headers)) + " |"

        rows = []
        for row in data_list:
            row_str = "| " + " | ".join(str(row.get(h, "")) for h in headers) + " |"
            rows.append(row_str)

        table_str = "\n".join([header_row, sep_row] + rows)
        if truncated:
            table_str += "\n\n*(mostrate solo le prime righe per limiti di spazio)*"
        return table_str

    parts = []

    if shape:
        parts.append(f"**Shape Dataset:** {shape.get('rows', '?')} righe × {shape.get('columns', '?')} colonne")

    # Nessun intent trovato o agent_result anomalo: logica di fallback generica
    if not intents or not isinstance(agent_result, dict):
        if isinstance(agent_result, dict):
            stats = {k: v for k, v in agent_result.items() if k not in ("data", "columns")}
            if stats:
                parts.append("**Statistiche Estratte:**\n" + "\n".join(f"- {k}: {v}" for k, v in list(stats.items())[:10]))
            data = agent_result.get("data", [])
            if isinstance(data, list) and data:
                parts.append(f"\n**Dati Estratti (max 10 righe):**\n" + _to_md_table(data, max_rows=10))
        else:
            parts.append(f"**Risultato Raw:** {str(agent_result)[:1000]}")

        final_summary = "\n\n".join(parts)
        return final_summary[:MAX_OUTPUT_CHARS] + ("\n...[TRUNCATED]" if len(final_summary) > MAX_OUTPUT_CHARS else "")

    # Per query multi-intent (es. FILTER+AGGREGATE) il result_payload è un dict
    # {"compound_results": [{"intent": "FILTER", "result": {...}}, ...], "final": {...}}.
    # Costruiamo un mapping intent→result così il loop usa sempre il dato corretto.
    _per_intent: dict[str, dict] = {}
    if "compound_results" in agent_result and isinstance(agent_result.get("compound_results"), list):
        for _cr in agent_result["compound_results"]:
            _cr_intent = _cr.get("intent", "")
            if _cr_intent:
                _per_intent[_cr_intent] = _cr.get("result", {})

    for intent in intents:
        parts.append(f"### Analisi per Intent: {intent}")
        # Usa il risultato specifico per questo intent (compound) o il risultato top-level
        _ir = _per_intent.get(intent, agent_result)

        if intent in ["AGGREGATE", "TOP_N", "SORT"]:
            data = _ir.get("data", [])
            # TOP_N e AGGREGATE di solito restituiscono poche righe salienti, SORT ne potrebbe restituire molte
            max_rows = 50 if intent in ["AGGREGATE", "TOP_N"] else 20
            if isinstance(data, list) and data:
                parts.append(_to_md_table(data, max_rows=max_rows))
            else:
                parts.append("Nessun record trovato.")

        elif intent == "FILTER":
            data = _ir.get("data", [])

            # Il template FILTER produce filter_col/operator/value, non filtered_rows/filter_criteria.
            # Costruiamo le stats dal risultato effettivo del template.
            filter_stats = []
            if _ir.get("filter_col"):
                criteria = f"{_ir.get('filter_col')} {_ir.get('operator', '==')} {_ir.get('value', '')}"
                filter_stats.append(f"- **Criteri:** `{criteria}`")
            if isinstance(data, list):
                filter_stats.append(f"- **Righe trovate:** {len(data)}")

            if filter_stats:
                parts.append("\n".join(filter_stats))

            if isinstance(data, list) and data:
                parts.append("\n**Esempio Righe:**\n" + _to_md_table(data, max_rows=10))
            elif not data:
                parts.append("Nessuna riga corrisponde al criterio di filtro.")

        elif intent == "SUMMARY":
            stats = _ir.get("data", {})
            if isinstance(stats, dict) and stats:
                # df.describe().to_dict() → {col_name: {stat_name: value, ...}, ...}
                # NaN già convertiti a None da _clean_for_json nel microservizio.
                # Pivot: una riga per colonna del dataset, una colonna per statistica.
                all_stat_keys: list = []
                for col_stats in stats.values():
                    if isinstance(col_stats, dict):
                        for k in col_stats:
                            if k not in all_stat_keys:
                                all_stat_keys.append(k)

                rows = []
                for col_name, col_stats in stats.items():
                    if not isinstance(col_stats, dict):
                        continue
                    row = {"colonna": col_name}
                    for stat_key in all_stat_keys:
                        val = col_stats.get(stat_key)
                        row[stat_key] = val if val is not None else ""
                    rows.append(row)

                if rows:
                    if len(rows) <= 10:
                        parts.append(_to_md_table(rows))
                    else:
                        uq_clean = re.sub(r'[^\w\s]', ' ', user_question.lower())
                        filtered_rows = [r for r in rows if r.get("colonna", "").lower() in uq_clean]
                        if filtered_rows:
                            parts.append(_to_md_table(filtered_rows))
                            parts.append("\n*(mostrate solo le colonne menzionate nella domanda)*")
                        else:
                            parts.append(_to_md_table(rows, max_rows=10))
                else:
                    parts.append("Nessuna statistica numerica disponibile.")
            elif isinstance(stats, list) and stats:
                # Formato lista legacy — mantenuto come fallback
                if len(stats) <= 10:
                    parts.append(_to_md_table(stats))
                else:
                    uq_clean = re.sub(r'[^\w\s]', ' ', user_question.lower())
                    filtered_stats = [row for row in stats if str(row.get("column", "")).lower() in uq_clean]
                    if filtered_stats:
                        parts.append(_to_md_table(filtered_stats))
                        parts.append("\n*(mostrate solo le colonne menzionate nella domanda)*")
                    else:
                        parts.append(_to_md_table(stats, max_rows=10))
            else:
                parts.append("Nessuna statistica numerica disponibile.")

        elif intent == "CORRELATION":
            data = _ir.get("data", [])
            cols = _ir.get("columns", [])
            if isinstance(data, list) and data:
                # Tronca i float a 3 cifre per leggibilità in tabella Markdown
                cleaned = []
                for row in data:
                    cleaned.append({
                        k: (round(v, 3) if isinstance(v, float) else v)
                        for k, v in row.items()
                    })
                parts.append(_to_md_table(cleaned, max_rows=30))
            else:
                if cols:
                    parts.append(f"**Colonne analizzate:** {', '.join(cols)}")
                parts.append("Nessun dato di correlazione disponibile.")

        elif intent in ["TREND", "DISTRIBUTION"]:
            data = _ir.get("data", [])
            if isinstance(data, list) and data:
                parts.append(_to_md_table(data, max_rows=30))
            else:
                comp = {k: v for k, v in _ir.items() if k not in ("data", "columns")}
                parts.append("\n".join(f"- **{k}:** {v}" for k, v in comp.items()))

        else:
            # Intent sconosciuto, usa le stats raw
            parts.append(f"**Risultato ({intent}):**\n" + str(_ir)[:1000])

    final_summary = "\n\n".join(parts)
    if len(final_summary) > MAX_OUTPUT_CHARS:
        final_summary = final_summary[:MAX_OUTPUT_CHARS] + "\n\n*(...output troncato per limiti di contesto...)*"

    return final_summary


def _extract_tables_from_result(agent_result: dict, metadata: dict, max_rows: int = 500) -> list[dict]:
    """
    Estrae dati tabulari strutturati dal risultato del microservizio pandas.
    Restituisce una lista di dict con 'title', 'data', 'total_rows', 'truncated'.
    Ogni dict è pronto per il rendering nativo HTML nel frontend.
    """
    intents = metadata.get("intents", [])
    if not intents or not isinstance(agent_result, dict):
        return []

    _INTENT_TITLES = {
        "AGGREGATE":    "Aggregazione",
        "TOP_N":        "Top N Risultati",
        "SORT":         "Dati Ordinati",
        "FILTER":       "Dati Filtrati",
        "SUMMARY":      "Statistiche Dataset",
        "TREND":        "Andamento nel Tempo",
        "CORRELATION":  "Correlazioni",
        "DISTRIBUTION": "Distribuzione",
    }

    # Mapping intent → result specifico per query composte
    _per_intent: dict[str, dict] = {}
    if "compound_results" in agent_result and isinstance(agent_result.get("compound_results"), list):
        for cr in agent_result["compound_results"]:
            cr_intent = cr.get("intent", "")
            if cr_intent:
                _per_intent[cr_intent] = cr.get("result", {})

    tables = []
    for intent in intents:
        ir = _per_intent.get(intent, agent_result)
        title = _INTENT_TITLES.get(intent, intent)

        if intent in ("AGGREGATE", "TOP_N", "SORT", "FILTER", "TREND", "CORRELATION", "DISTRIBUTION"):
            data = ir.get("data", [])
            if isinstance(data, list) and data:
                total = len(data)
                truncated = total > max_rows
                tables.append({
                    "title": title,
                    "data": data[:max_rows],
                    "total_rows": total,
                    "truncated": truncated,
                })

        elif intent == "SUMMARY":
            stats = ir.get("data", {})
            if not isinstance(stats, dict) or not stats:
                continue

            # Pivot describe(): {col_name: {stat: val}} → lista di righe
            all_stat_keys: list[str] = []
            for col_stats in stats.values():
                if isinstance(col_stats, dict):
                    for k in col_stats:
                        if k not in all_stat_keys:
                            all_stat_keys.append(k)

            rows = []
            for col_name, col_stats in stats.items():
                if not isinstance(col_stats, dict):
                    continue
                row: dict = {"colonna": col_name}
                for stat_key in all_stat_keys:
                    val = col_stats.get(stat_key)
                    # Arrotondamento per leggibilità (NaN già → None da _clean_for_json)
                    if isinstance(val, float):
                        row[stat_key] = round(val, 4)
                    else:
                        row[stat_key] = val if val is not None else ""
                rows.append(row)

            if rows:
                total = len(rows)
                truncated = total > max_rows
                tables.append({
                    "title": title,
                    "data": rows[:max_rows],
                    "total_rows": total,
                    "truncated": truncated,
                })

    return tables


async def pandas_agent_wrapper(state: AgentState):
    """
    Chiama il microservizio pandas_analysis direttamente e aggiorna lo stato
    del grafo con output Markdown e dati strutturati per step successivi.
    Non invoca alcun LLM: la logica di analisi è delegata interamente al microservizio.
    """
    user_question = ""
    for msg in reversed(state["messages"]):
        if isinstance(msg, HumanMessage):
            content = msg.content
            if "[SISTEMA" in content:
                user_question = content[:content.index("[SISTEMA")].strip()
            else:
                user_question = content
            break

    file_ids = state.get("file_ids", [])
    session_id = state.get("session_id", "agentforge_session")

    # Lettura parametri runtime per Pandas Agent dalla Control Plane
    runtime = state.get("runtime_config", {})
    pandas_config = runtime.get("pandas_agent", {})
    truncation = int(pandas_config.get("truncation", 100))
    strict_mode = bool(pandas_config.get("strict_mode", False))

    payload = {
        "session_id": session_id,
        "question": user_question,
        "parameters": {
            "truncation": truncation,
            "strict_mode": strict_mode
        },
        "file_ids": file_ids
    }

    figures = []
    tables: list = []
    raw_agent_result: dict = {}
    try:
        response = await asyncio.to_thread(
            requests.post,
            f"{PANDAS_ANALYSIS_URL}/run",
            json=payload,
            timeout=180
        )
        response.raise_for_status()
        result = response.json()

        status = result.get("status", "error")
        agent_result = result.get("result", {})
        error_msg = result.get("error_message", "")
        metadata = result.get("metadata", {})

        # Conserva i dati grezzi strutturati prima di convertirli in markdown:
        # il python_agent_wrapper li userà per generare grafici con dati reali.
        if status == "success" and isinstance(agent_result, dict):
            raw_agent_result = agent_result
            tables = _extract_tables_from_result(agent_result, metadata)

        visualization = result.get("visualization")  # Base64 PNG Data URI or None
        if visualization:
            figures = [visualization]

        # Sintesi deterministica intent-driven: formato markdown ricco basato sulla user_question
        agent_output = _make_intent_aware_summary(
            agent_result, metadata, error_msg, status, user_question=user_question
        )

    except Exception as e:
        agent_output = f"Pandas Agent Exception: {type(e).__name__}: {str(e)}"

    # Appende un messaggio di log nei messages (visibile nel SSE come observation)
    # senza inquinare la context window con il JSON grezzo
    result_msg = HumanMessage(
        content=f"Risultato Analisi Pandas:\n{agent_output}",
    )

    prev_completed = list(state.get("completed_agents") or [])
    prev_outputs = list(state.get("agent_outputs") or [])
    prev_outputs_data = list(state.get("agent_outputs_data") or [])

    # Determina se il supervisore deve entrare in modalità FINALIZZAZIONE (agent_output valorizzato)
    # o ROUTING (agent_output vuoto, per consentire un secondo agente — es. pandas → python).
    # Per richieste single-step (la stragrande maggioranza) si imposta agent_output = summary:
    # il supervisore va direttamente al finalizer senza un'ulteriore chiamata LLM di routing.
    # Per richieste multi-step esplicite (parole chiave chart/plot/python), si lascia vuoto
    # in modo che il supervisore possa decidere il prossimo agente.
    # Routing a python SEMPRE richiesto quando l'utente vuole codice esplicito.
    _EXPLICIT_PYTHON_KEYWORDS = (
        "python script", "codice python", "scrivi codice", "genera codice",
        "then generate", "poi genera", "successivamente crea", "dopodiché",
    )
    # Routing a python per grafici SOLO se pandas non ha già prodotto la figura:
    # generate_visualization popola figures per intent aggregate/trend, quindi non
    # serve un secondo agente quando la visualizzazione è già pronta.
    _CHART_KEYWORDS = (
        "chart", "plot", "matplotlib", "grafico", "disegna", "disegnare",
    )
    _wants_explicit_python = any(kw in user_question.lower() for kw in _EXPLICIT_PYTHON_KEYWORDS)
    _wants_chart_not_generated = any(kw in user_question.lower() for kw in _CHART_KEYWORDS) and not figures
    _needs_followup = _wants_explicit_python or _wants_chart_not_generated
    agent_output_field = "" if _needs_followup else agent_output

    return {
        "messages": [result_msg],
        "agent_output": agent_output_field,
        "agent_output_data": raw_agent_result,
        "figures": figures,
        "tables": tables,
        "next_agent": "FINISH",
        "completed_agents": prev_completed + ["pandas_analysis_agent"],
        "agent_outputs": prev_outputs + [agent_output],
        "agent_outputs_data": prev_outputs_data + [raw_agent_result],
    }
