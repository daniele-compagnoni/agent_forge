"""
Percorso: agents/pandas_analysis/src/main.py
Autore: Michele Pio Forlani
Descrizione: Entry point FastAPI dell'agente Pandas. Orchestra la pipeline:
    load → profile → classify intent → extract params → generate code → safe exec → visualize.
"""

import os
import math
import pandas as pd
from fastapi import FastAPI
from typing import List

from .data_handler import load_dataset, profile_dataset
from .llm_client import classify_intents, extract_parameters
from .validator import validate_parameters
from .template_engine import generate_code
from .safe_executor import execute_safe
from .visualizer import generate_visualization
from core.models.models import AgentInput, AgentOutput

app = FastAPI(title="Pandas Analysis Agent")

UPLOAD_DIR = "/workspace/uploads"
MAX_RETRIES = int(os.getenv("MAX_RETRIES", "3"))  # Numero di tentativi per intent e classificazione
DEFAULT_TRUNCATION = int(os.getenv("DEFAULT_TRUNCATION", "100"))  # Righe max di output DataFrame
DEFAULT_STRICT_MODE = os.getenv("STRICT_MODE", "false").lower() == "true"  # Modalità validazione Fail-Fast


def _clean_for_json(obj):
    """
    Sostituisce float NaN e Infinity con None per rendere l'output JSON-serializzabile.
    FastAPI solleva ValueError su valori IEEE 754 non finiti.
    """
    if isinstance(obj, dict):
        return {k: _clean_for_json(v) for k, v in obj.items()}
    elif isinstance(obj, list):
        return [_clean_for_json(v) for v in obj]
    elif isinstance(obj, float):
        if math.isnan(obj) or math.isinf(obj):
            return None
        return obj
    return obj


@app.post("/run", response_model=AgentOutput)
async def run_analysis(payload: AgentInput):
    """
    Endpoint principale della pipeline Pandas. Supporta query composte (multi-intent):
    FILTER sul DataFrame corrente aggiorna df e profilo prima dello step successivo.

    Args:
        payload: AgentInput con question, file_ids e parameters opzionali.

    Returns:
        AgentOutput con result, visualization e metadata (intents, steps_executed).
    """
    runtime_params = payload.parameters or {}
    truncation = int(runtime_params.get("truncation", DEFAULT_TRUNCATION))
    strict_mode = bool(runtime_params.get("strict_mode", DEFAULT_STRICT_MODE))
    # Risoluzione del numero di retry: strict_mode=True → max 1 tentativo (Fail-Fast)
    effective_max_retries = 1 if strict_mode else MAX_RETRIES

    try:
        if not payload.file_ids:
            return AgentOutput(
                agent_name="pandas_analysis",
                status="error",
                error_message="Nessun file fornito per l'analisi."
            )

        file_id = payload.file_ids[0]
        file_path = os.path.join(UPLOAD_DIR, file_id)

        if not os.path.exists(file_path):
            return AgentOutput(
                agent_name="pandas_analysis",
                status="error",
                error_message=f"File non trovato: {file_id}"
            )

        df = load_dataset(file_path)
        profile_json = profile_dataset(df)

        intents: List[str] = await classify_intents(payload.question, profile_json)

        # Retry fino a MAX_RETRIES volte se l'intent è CUSTOM (non riconosciuto)
        for _cls_attempt in range(MAX_RETRIES - 1):
            if intents != ["CUSTOM"]:
                break
            intents = await classify_intents(payload.question, profile_json)
        # Dopo tutti i retry, se l'intent rimane CUSTOM, restituisce errore
        if intents == ["CUSTOM"]:
            return AgentOutput(
                agent_name="pandas_analysis",
                status="error",
                error_message="La richiesta contiene operazioni non supportate o fa riferimento a dati/colonne non presenti nel dataset."
            )

        current_df = df
        combined_results = []


        for intent in intents:
            validated_params, last_msg = await _resolve_params_with_retry(
                question=payload.question,
                intent=intent,
                profile=profile_json,
                max_retries=effective_max_retries
            )

            if validated_params is None:
                return AgentOutput(
                    agent_name="pandas_analysis",
                    status="error",
                    error_message=f"[{intent}] Impossibile risolvere i parametri "
                                  f"dopo {MAX_RETRIES} tentativi. Ultimo errore: {last_msg}"
                )

            code = generate_code(intent, validated_params)
            exec_result = execute_safe(code, current_df, max_rows=truncation)

            if exec_result["status"] == "error":
                return AgentOutput(
                    agent_name="pandas_analysis",
                    status="error",
                    error_message=f"[{intent}] Errore esecuzione: {exec_result['message']}"
                )

            combined_results.append({
                "intent": intent,
                "result": exec_result["result"]
            })

            if intent == "FILTER" and len(intents) > 1:
                filtered_data = exec_result["result"].get("data", [])
                if filtered_data:
                    try:
                        _tmp_df = pd.DataFrame(filtered_data)
                        _tmp_profile = profile_dataset(_tmp_df)
                        # Aggiornamento atomico: o entrambi o nessuno
                        current_df = _tmp_df
                        profile_json = _tmp_profile
                    except Exception:
                        pass  # Fallimento del chaining -> df e profilo rimangono invariati

        final_result = combined_results[-1]["result"] if combined_results else {}

        # In query composte (es. FILTER+AGGREGATE), il risultato visualizzabile
        # è il primo aggregate/trend, non necessariamente l'ultimo intent.
        _viz_candidate = final_result
        if len(combined_results) > 1:
            for _cr in combined_results:
                if _cr["result"].get("type") in ("aggregate", "trend"):
                    _viz_candidate = _cr["result"]
                    break
        visualization = generate_visualization(_viz_candidate)

        if len(combined_results) == 1:
            result_payload = final_result
        else:
            result_payload = {
                "compound_results": combined_results,
                "final": final_result
            }

        result_payload = _clean_for_json(result_payload)
        profile_json = _clean_for_json(profile_json)

        metadata = {
            "intents": intents,
            "steps_executed": len(combined_results),
            "profile_shape": profile_json.get("shape", {})
        }

        return AgentOutput(
            agent_name="pandas_analysis",
            status="success",
            result=result_payload,
            visualization=visualization,
            metadata=metadata
        )

    except Exception as e:
        return AgentOutput(
            agent_name="pandas_analysis",
            status="error",
            error_message=f"Errore inatteso nella pipeline: {type(e).__name__}: {str(e)}"
        )


async def _resolve_params_with_retry(
    question: str,
    intent: str,
    profile: dict,
    max_retries: int
) -> tuple[dict | None, str]:
    """
    Chiama extract_parameters + validate_parameters fino a max_retries volte.
    Arricchisce il prompt di correzione con il messaggio di errore del tentativo precedente.

    Args:
        question: Domanda originale dell'utente.
        intent: Intent classificato (es. "TREND").
        profile: Profilo statistico del dataset.
        max_retries: Numero massimo di tentativi prima di fallire.

    Returns:
        Tupla (params_validi, "OK") o (None, messaggio_errore).
    """
    current_question = question
    last_msg = "Nessun tentativo effettuato"

    for attempt in range(max_retries):
        params = await extract_parameters(current_question, intent, profile)

        if params.get("__parse_error__"):
            raw_fragment = params.get("raw", "")
            last_msg = (
                f"Il modello ha restituito testo non-JSON al tentativo {attempt + 1}. "
                f"Frammento ricevuto: '{raw_fragment[:100]}'"
            )
            current_question = (
                f"{question}\n\n"
                f"ERRORE CRITICO: Devi rispondere SOLO con un oggetto JSON valido. "
                f"Non aggiungere testo, spiegazioni o scuse. "
                f"Solo il JSON con i parametri richiesti per l'intent {intent}."
            )
            continue

        is_valid, msg = validate_parameters(params, profile, intent)

        if is_valid:
            if intent == "FILTER":
                filter_col = params.get("filter_column", "")
                col_category = profile.get("columns", {}).get(filter_col, {}).get("category", "categorical")
                params["is_string_column"] = col_category != "numeric"
            return params, "OK"

        last_msg = msg

        current_question = (
            f"{question}\n\n"
            f"Correzione tentativo {attempt + 1}: {msg} "
            f"Usa ESATTAMENTE il nome della colonna suggerito."
        )

    return None, last_msg


@app.get("/health")
async def health():
    return {"status": "ok"}
