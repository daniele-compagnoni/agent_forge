"""
Percorso: gateway/src/main.py
Autori: Daniele Compagnoni, Michele Pio Forlani, Salvatore Iavarone
Descrizione: Entry point FastAPI del gateway. Ospita il grafo LangGraph, gestisce upload
    isolati per sessione, streaming SSE verso il frontend e telemetria
    (CPU, RAM, context usage, pool sandbox) per la Control Plane.
"""

import os
import re as _re
import json
import asyncio
import httpx
import redis as redis_lib
from fastapi import FastAPI, HTTPException, UploadFile, File, Query
from fastapi.responses import StreamingResponse
from fastapi.staticfiles import StaticFiles
from fastapi.middleware.cors import CORSMiddleware
import uuid
import psutil
from .db import add_message

app = FastAPI(title="AgentForge Gateway")

# ─── SSE Log Step helpers ─────────────────────────────────────────────────────

_AGENT_LABELS = {
    "python_interpreter_agent": "Python Interpreter",
    "pandas_analysis_agent":    "Pandas Analysis",
    "sql_query_agent":          "SQL Query",
    "FINISH":                   "Risposta diretta",
}


def _log_step(agent: str, phase: str, label: str,
              body: str | None = None, body_type: str | None = None,
              status: str = "ok") -> str:
    """Serializza un evento log_step strutturato per SSE."""
    return json.dumps({
        "type": "log_step",
        "content": {
            "agent": agent,
            "phase": phase,
            "label": label,
            "body": body,
            "body_type": body_type,
            "status": status,
        }
    })


def _extract_py_code(content: str) -> str:
    """Estrae il blocco Python più lungo dall'output markdown del LLM."""
    blocks = _re.findall(r'```(?:python)?\s*(.*?)```', content, _re.DOTALL)
    if blocks:
        return max(blocks, key=len).strip()
    return content.strip()


def _parse_exec_output(content: str) -> tuple[str, str]:
    """
    Analizza 'Risultato Esecuzione Sandbox:\\nStdout:\\n...\\nStderr:\\n...'
    Ritorna (stdout, stderr).
    """
    body = content
    if "Risultato Esecuzione Sandbox:" in content:
        body = content.split("Risultato Esecuzione Sandbox:", 1)[1].strip()
    stdout = stderr = ""
    if "Stdout:" in body:
        after_stdout = body.split("Stdout:", 1)[1]
        if "Stderr:" in after_stdout:
            stdout = after_stdout.split("Stderr:", 1)[0].strip()
            stderr = after_stdout.split("Stderr:", 1)[1].strip()
        else:
            stdout = after_stdout.strip()
    elif "Stderr:" in body:
        stderr = body.split("Stderr:", 1)[1].strip()
    else:
        stdout = body.strip()
    return stdout, stderr


app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# ==========================================
# STATO GLOBALE PER TELEMETRIA
# ==========================================

# Cache dell'uso token per sessione: {session_id: {"input_tokens": N, "output_tokens": N}}
_session_token_usage: dict[str, dict] = {}

# Dimensione massima della context window (default per LLM moderni)
_context_max: int = 128000

REDIS_URL = os.getenv("REDIS_URL", "redis://redis:6379")
CODE_INTERPRETER_URL = os.getenv("CODE_INTERPRETER_URL", "http://code_interpreter:8001")
PANDAS_ANALYSIS_URL = os.getenv("PANDAS_ANALYSIS_URL", "http://pandas_analysis:8002")


# ==========================================
# ENDPOINT TELEMETRIA CONTROL PLANE
# ==========================================

@app.get("/api/system/metrics")
async def get_system_metrics(session_id: str = "default_session"):
    """
    Endpoint di telemetria per la Control Plane. Aggrega: token usage accumulato
    per sessione, dimensione del pool sandbox e metriche hardware host (CPU%, RAM%).
    """
    # 1. Context Usage (token usage accumulato per sessione corrente)
    token_data = _session_token_usage.get(session_id, {})
    context_usage = int(token_data.get("input_tokens", 0))

    # 3. Sandbox Pool Status (interroga microservizio code_interpreter)
    sandbox_ready = 0
    sandbox_total = int(os.getenv("POOL_SIZE", "3"))
    sandbox_containers = []
    try:
        async with httpx.AsyncClient(timeout=2.0) as client:
            resp = await client.get(f"{CODE_INTERPRETER_URL}/pool_status")
            if resp.status_code == 200:
                pool_data = resp.json()
                sandbox_ready = pool_data.get("ready", 0)
                sandbox_total = pool_data.get("total", sandbox_total)
                sandbox_containers = pool_data.get("containers", [])
    except Exception:
        pass

    # 4. Host Hardware Metrics
    try:
        host_cpu = psutil.cpu_percent(interval=0)
        host_ram = psutil.virtual_memory().percent
    except Exception:
        host_cpu = 0
        host_ram = 0

    return {
        "llm_status": "n/a",
        "context_usage": context_usage,
        "context_max": _context_max,
        "sandbox_pool_ready": sandbox_ready,
        "sandbox_pool_total": sandbox_total,
        "sandbox_containers": sandbox_containers,
        "host_cpu": host_cpu,
        "host_ram": host_ram,
    }


# ==========================================
# SYSTEM CONFIGURATION (LLM & POOL)
# ==========================================

def _safe_config_response(config: dict) -> dict:
    """Rimuove api_key dal dict di configurazione e aggiunge il flag api_key_configured."""
    out = {k: v for k, v in config.items() if k != "api_key"}
    out["api_key_configured"] = bool(config.get("api_key", ""))
    return out


# _test_provider_connection è definita in utils.py e importata più avanti
from .utils import test_provider_connection as _test_provider_connection


@app.get("/api/system/config")
async def get_system_config():
    """
    Restituisce la configurazione di sistema attiva da Redis.
    L'api_key non viene mai inclusa nella risposta: al suo posto c'è il flag api_key_configured.
    """
    try:
        r = redis_lib.from_url(REDIS_URL, decode_responses=True, socket_connect_timeout=2)
        data = r.get("agentforge:system_config")
        r.close()

        default_config = {
            "provider": "openrouter",
            "model": os.getenv("LLM_MODEL_NAME", ""),
            "base_url": os.getenv("LLM_BASE_URL", ""),
            "api_key": "",
            "temperature": 0.1,
            "max_tokens": None,
            "pool_size": int(os.getenv("POOL_SIZE", "3")),
            "sandbox_cpu_quota": float(os.getenv("SANDBOX_CPU_QUOTA", "0.5")),
            "sandbox_mem_limit": os.getenv("SANDBOX_MEM_LIMIT", "512m"),
            # Chiavi legacy mantenute per retrocompatibilità
            "llm_base_url": os.getenv("LLM_BASE_URL", ""),
            "llm_model_name": os.getenv("LLM_MODEL_NAME", ""),
        }

        if data:
            import json as _json
            config = _json.loads(data)
            for k, v in default_config.items():
                config.setdefault(k, v)
            return {"status": "success", "config": _safe_config_response(config)}
        else:
            return {"status": "success", "config": _safe_config_response(default_config)}

    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Errore lettura configurazione: {str(e)}")


@app.post("/api/system/config")
async def update_system_config(payload: dict):
    """
    Salva la configurazione di sistema su Redis.
    - api_key viene salvata ma mai restituita in chiaro.
    - Se api_key è assente o vuota nel payload, quella esistente in Redis viene preservata.
    - Se skip_test=True nel payload, salta il test di connessione.
    """
    try:
        import json as _json
        r = redis_lib.from_url(REDIS_URL, decode_responses=True, socket_connect_timeout=2)

        data = r.get("agentforge:system_config")
        current = _json.loads(data) if data else {}

        # Protezione api_key: se non inviata o vuota, mantieni quella in Redis
        incoming_api_key = payload.get("api_key", "")
        skip_test = payload.pop("skip_test", False)

        update_data = {k: v for k, v in payload.items() if k != "api_key"}
        if incoming_api_key:
            update_data["api_key"] = incoming_api_key

        current.update(update_data)
        # Mantieni le chiavi legacy sincronizzate per i worker non ancora migrati
        if "model" in update_data:
            current["llm_model_name"] = current["model"]
        if "base_url" in update_data:
            current["llm_base_url"] = current["base_url"]

        # Test connessione opzionale prima di salvare
        if not skip_test:
            test_result = await _test_provider_connection(
                provider=current.get("provider", "openrouter"),
                api_key=current.get("api_key", ""),
                base_url=current.get("base_url", ""),
            )
            if not test_result["success"]:
                raise HTTPException(
                    status_code=400,
                    detail=f"Test connessione fallito: {test_result['message']}",
                )

        r.set("agentforge:system_config", _json.dumps(current))
        r.close()
        return {
            "status": "success",
            "message": "Configurazione di sistema aggiornata",
            "config": _safe_config_response(current),
        }
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Errore salvataggio configurazione: {str(e)}")


@app.post("/api/system/config/test")
async def test_system_config(payload: dict):
    """
    Testa la connessione al provider LLM senza salvare nulla.
    Utile per il pulsante 'Testa Connessione' nel pannello impostazioni.
    """
    provider = payload.get("provider", "openrouter")
    api_key = payload.get("api_key", "")
    base_url = payload.get("base_url", "")
    result = await _test_provider_connection(provider, api_key, base_url)
    if not result["success"]:
        raise HTTPException(status_code=400, detail=result["message"])
    return result


# ==========================================
# ENDPOINT PROFILAZIONE AUTOMATICA DATASET
# ==========================================

@app.post("/api/profile/{file_id:path}")
async def profile_file(file_id: str, session_id: str = Query(default="default_session")):
    """
    Profila un file caricato usando data_handler.profile_dataset() del pandas_analysis agent.
    Chiamato dalla UI quando l'utente attiva Auto-Profile al momento del caricamento.
    """
    session_dir = os.path.join("/workspace/uploads", session_id)
    flat_path = os.path.join("/workspace/uploads", file_id)

    file_path = None
    if os.path.exists(os.path.join(session_dir, file_id.split("/")[-1])):
        file_path = os.path.join(session_dir, file_id.split("/")[-1])
    elif os.path.exists(flat_path):
        file_path = flat_path

    if not file_path:
        raise HTTPException(status_code=404, detail=f"File non trovato: {file_id}")

    try:
        import sys
        sys.path.insert(0, "/workspace")
        from agents.pandas_analysis.src.data_handler import load_dataset, profile_dataset

        df = load_dataset(file_path)
        profile = profile_dataset(df)

        # Rimozione NaN per JSON compliance
        import math
        def clean(obj):
            if isinstance(obj, dict):
                return {k: clean(v) for k, v in obj.items()}
            elif isinstance(obj, list):
                return [clean(v) for v in obj]
            elif isinstance(obj, float) and (math.isnan(obj) or math.isinf(obj)):
                return None
            return obj

        return {"status": "success", "profile": clean(profile)}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Errore profilazione: {str(e)}")


# ==========================================
# UPLOAD FILE (con session_id)
# ==========================================

@app.post("/upload")
async def upload_file(
    file: UploadFile = File(...),
    session_id: str = Query(default="default_session")
):
    """
    Salva il file nella directory isolata /workspace/uploads/{session_id}.
    Il file_id restituito include il session_id come prefisso per lookup univoco.
    """
    session_dir = os.path.join("/workspace/uploads", session_id)
    os.makedirs(session_dir, exist_ok=True)

    file_id = f"{uuid.uuid4().hex}_{file.filename}"
    file_path = os.path.join(session_dir, file_id)

    try:
        with open(file_path, "wb") as f:
            f.write(await file.read())
        # Restituisce il file_id qualificato con session_id per lookup univoco
        qualified_file_id = f"{session_id}/{file_id}"
        return {
            "file_id": qualified_file_id,
            "filename": file.filename,
            "status": "success",
            "session_id": session_id
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


# ==========================================
# CLEAR SESSION (per session_id)
# ==========================================

@app.post("/clear")
async def clear_session(session_id: str = Query(default="default_session")):
    """
    Elimina la directory di sessione e i grafici statici, poi resetta il token
    usage accumulato per la sessione specificata.
    """
    frontend_path = os.getenv("FRONTEND_PATH", "/workspace/frontend")
    static_plots_path = os.path.join(frontend_path, "static_plots")

    errors = []

    # Pulizia della directory di sessione
    session_dir = os.path.join("/workspace/uploads", session_id)
    try:
        if os.path.exists(session_dir):
            import shutil
            shutil.rmtree(session_dir)
    except Exception as e:
        errors.append(f"Upload dir: {str(e)}")

    # Pulizia dei grafici statici (condivisi, non per sessione — comportamento invariato)
    try:
        if os.path.exists(static_plots_path):
            for filename in os.listdir(static_plots_path):
                file_path = os.path.join(static_plots_path, filename)
                if os.path.isfile(file_path) or os.path.islink(file_path):
                    os.unlink(file_path)
    except Exception as e:
        errors.append(f"Static plots: {str(e)}")

    # Reset token usage per la sessione
    _session_token_usage.pop(session_id, None)

    return {
        "status": "success" if not errors else "partial",
        "message": f"Session '{session_id}' cleared",
        "errors": errors
    }


# ==========================================
# STREAM (con runtime_config e session_id)
# ==========================================

@app.get("/stream")
async def stream_agent(
    prompt: str,
    _run_id: str = None,
    file_ids: str = None,
    db_config: str = None,
    last_query: str = None,
    last_query_type: str = None,
    runtime_config: str = None,
    session_id: str = "default_session"
):
    """
    Endpoint SSE. Costruisce lo stato iniziale del grafo LangGraph, inietta i metadati
    di file e DB nel prompt, avvia lo streaming e trasforma ogni state_update in eventi
    SSE (token, action, observation, figures, usage).
    """
    try:
        from core.orchestrator.graph import app_graph
        from langchain_core.messages import HumanMessage, AIMessage
        import json as _json

        # Parsing dei file_id dalla stringa di query (CSV o JSON)
        parsed_file_ids = []
        if file_ids:
            try:
                parsed_file_ids = _json.loads(file_ids)
            except (ValueError, TypeError):
                parsed_file_ids = [f.strip() for f in file_ids.split(",") if f.strip()]

        parsed_db_config = {}
        if db_config:
            try:
                parsed_db_config = _json.loads(db_config)
            except (ValueError, TypeError):
                parsed_db_config = {}

        # Parsing del runtime_config (JSON) dalla Control Plane
        parsed_runtime_config = {}
        if runtime_config:
            try:
                parsed_runtime_config = _json.loads(runtime_config)
            except (ValueError, TypeError):
                parsed_runtime_config = {}

        full_prompt = prompt
        if parsed_file_ids:
            full_prompt += (
                f"\n\n[SISTEMA - DATI AUTORIZZATI: Sono presenti dei dataset nel workspace. "
                f"file_ids: {_json.dumps(parsed_file_ids)}. "
                f"Delega a pandas_analysis_agent SOLO se l'utente chiede esplicitamente di leggere, esplorare o analizzare questi dati.]"
            )

        # Segnala al supervisor che un DB reale è configurato (informativo, non obbligatorio)
        if parsed_db_config and parsed_db_config.get("db_type"):
            db_type = parsed_db_config.get("db_type", "unknown")
            full_prompt += (
                f"\n\n[SISTEMA_DB: L'utente ha configurato un database reale di tipo '{db_type}'. "
                f"Questo database è disponibile per le query. "
                f"Usa sql_query_agent SOLO se l'utente chiede esplicitamente di interrogare, cercare o modificare dati nel database.]"
            )

        messages = []
        
        # Caricamento memoria della sessione corrente (ultimi 20 messaggi)
        try:
            from .db import get_messages
            past_msgs = get_messages(session_id)
            for m in past_msgs[-20:]:
                if m["role"] == "user":
                    messages.append(HumanMessage(content=m["content"]))
                elif m["role"] == "assistant":
                    messages.append(AIMessage(content=m["content"], additional_kwargs={"is_final_answer": True}))
        except Exception:
            pass

        if last_query and last_query_type:
            messages.append(AIMessage(content=f"```{last_query_type}\n{last_query}\n```"))
        messages.append(HumanMessage(content=full_prompt))

        initial_state = {
            "messages": messages,
            "file_ids": parsed_file_ids,
            "db_config": parsed_db_config,
            "runtime_config": parsed_runtime_config,
            "session_id": session_id,
            "next_agent": "",
            "token_usage": {},
            "agent_output": "",   # inizializzato vuoto: il supervisore parte in modalità routing
            "figures": [],        # inizializzato vuoto: le figure vengono popolate dai wrapper degli agenti
        }

        async def event_generator():
            import time
            start_time = time.time()
            first_token_time = None
            current_output_tokens = 0
            
            # Salva il prompt utente
            try:
                add_message(session_id, "user", prompt)
            except Exception:
                pass
            
            final_output = ""
            final_figures = []
            final_tables = []
            emitted_tokens_length = 0

            try:
                async for stream_type, payload in app_graph.astream(initial_state, stream_mode=["updates", "messages"]):
                    if stream_type == "messages":
                        chunk, metadata = payload
                        tags = metadata.get("tags", [])
                        if "final_response" in tags and hasattr(chunk, "content") and chunk.content:
                            if first_token_time is None:
                                first_token_time = time.time()
                                yield f"data: {_log_step('supervisor', 'finalizing', 'Costruzione risposta')}\n\n"
                            event_data = {"type": "token", "content": chunk.content}
                            emitted_tokens_length += len(chunk.content)
                            yield f"data: {json.dumps(event_data)}\n\n"
                        continue

                    if stream_type == "updates":
                        output = payload
                        for node_name, state_update in output.items():
                            
                            # Segnale per l'animazione della UI (Grafo LangGraph)
                            node_event = {"type": "node_update", "content": node_name}
                        yield f"data: {json.dumps(node_event)}\n\n"

                        # Aggiornamento token usage per la telemetria della sessione
                        token_usage = state_update.get("token_usage")
                        if token_usage:
                            out_toks = token_usage.get("output_tokens", 0)
                            current_output_tokens += out_toks
                            existing = _session_token_usage.get(session_id, {})
                            _session_token_usage[session_id] = {
                                "input_tokens": existing.get("input_tokens", 0) + token_usage.get("input_tokens", 0),
                                "output_tokens": existing.get("output_tokens", 0) + token_usage.get("output_tokens", 0),
                            }
                            usage_event = {
                                "type": "usage",
                                "content": {
                                    "input_tokens": _session_token_usage[session_id]["input_tokens"],
                                    "output_tokens": _session_token_usage[session_id]["output_tokens"],
                                    "context_max": _context_max,
                                }
                            }
                            yield f"data: {json.dumps(usage_event)}\n\n"

                        msgs = state_update.get("messages", [])
                        for msg in msgs:
                            is_final = (
                                isinstance(msg, AIMessage)
                                and msg.additional_kwargs.get("is_final_answer")
                            )

                            if is_final:
                                # Cattura la risposta finale per il salvataggio nel database
                                if msg.content and len(msg.content) > len(final_output):
                                    final_output = msg.content

                            elif node_name == "supervisor":
                                content = msg.content if isinstance(msg, AIMessage) else str(msg.content)
                                if "Supervisor ha deciso:" in content:
                                    target = content.split("Supervisor ha deciso:", 1)[1].strip()
                                    label = _AGENT_LABELS.get(target, target)
                                    yield f"data: {_log_step('supervisor', 'routing', label)}\n\n"
                                elif "limite di" in content.lower():
                                    yield f"data: {_log_step('supervisor', 'routing', 'Limite agenti raggiunto', status='error')}\n\n"
                                # Qualsiasi altro messaggio interno del supervisor viene ignorato

                            elif node_name == "python_interpreter_agent":
                                if isinstance(msg, AIMessage):
                                    code = _extract_py_code(msg.content) if msg.content else ""
                                    yield f"data: {_log_step('python', 'code_gen', 'Generazione Codice', body=code or None, body_type='python' if code else None)}\n\n"
                                else:
                                    stdout, stderr = _parse_exec_output(str(msg.content))
                                    if stderr and not stdout:
                                        yield f"data: {_log_step('python', 'code_exec', 'Esecuzione Sandbox', body=stderr, body_type='error', status='error')}\n\n"
                                    else:
                                        body = stdout or "(nessun output)"
                                        yield f"data: {_log_step('python', 'code_exec', 'Esecuzione Sandbox', body=body, body_type='stdout')}\n\n"

                            elif node_name == "pandas_analysis_agent":
                                raw = str(msg.content)
                                body = raw.split("Risultato Analisi Pandas:", 1)[1].strip() if "Risultato Analisi Pandas:" in raw else raw
                                if len(body) > 600:
                                    body = body[:600] + "\n\n*...troncato nel log...*"
                                yield f"data: {_log_step('pandas', 'analysis', 'Analisi Dataset', body=body, body_type='text')}\n\n"

                            elif node_name == "sql_query_agent":
                                raw = str(msg.content)
                                body = raw.split("Risultato Query SQL:", 1)[1].strip() if "Risultato Query SQL:" in raw else raw
                                has_sql = "```sql" in body or "```json" in body
                                is_err = "Errore" in body[:100] or "Exception" in body[:100]
                                if is_err:
                                    phase_v, label_v, status_v = "sql_exec", "Errore Query", "error"
                                elif has_sql:
                                    phase_v, label_v, status_v = "sql_gen", "Query Generata", "ok"
                                else:
                                    phase_v, label_v, status_v = "sql_exec", "Risultato Query", "ok"
                                if len(body) > 800:
                                    body = body[:800] + "\n\n*...troncato nel log...*"
                                yield f"data: {_log_step('sql', phase_v, label_v, body=body, body_type='text', status=status_v)}\n\n"

                            else:
                                snippet = str(msg.content)[:300]
                                yield f"data: {_log_step('supervisor', 'routing', f'Nodo: {node_name}', body=snippet, body_type='text')}\n\n"

                            # Figure trasportate in msg.additional_kwargs (compatibilità)
                            figures_in_msg = msg.additional_kwargs.get("figures", []) if hasattr(msg, "additional_kwargs") else []
                            if figures_in_msg:
                                fig_data = {"type": "figures", "content": figures_in_msg}
                                yield f"data: {json.dumps(fig_data)}\n\n"
                                final_figures.extend(figures_in_msg)

                        # Figure trasportate nel campo figures dello state_update (nuovo pattern standardizzato)
                        state_figures = state_update.get("figures", [])
                        if state_figures:
                            fig_data = {"type": "figures", "content": state_figures}
                            yield f"data: {json.dumps(fig_data)}\n\n"
                            final_figures.extend(state_figures)

                        # Tabelle strutturate da pandas_agent — rendering nativo HTML nel frontend
                        state_tables = state_update.get("tables", [])
                        if state_tables:
                            tables_event = {"type": "tables", "content": state_tables}
                            yield f"data: {json.dumps(tables_event)}\n\n"
                            final_tables.extend(state_tables)
                            
                        # Salva output dell'agente se presente
                        out = state_update.get("agent_output", "")
                        if out and len(out) > len(final_output):
                            final_output = out

                # Salva risposta finale AI
                if final_output or final_figures or final_tables:
                    try:
                        add_message(session_id, "assistant", final_output, figures=final_figures, tables=final_tables)
                    except Exception:
                        pass

                end_time = time.time()
                ttft = (first_token_time - start_time) if first_token_time else (end_time - start_time)
                gen_time = (end_time - first_token_time) if first_token_time else (end_time - start_time)
                if gen_time <= 0: gen_time = 1.0 # fallback
                tps = (current_output_tokens / gen_time) if gen_time > 0 else 0.0

                metrics_event = {
                    "type": "llm_metrics",
                    "content": {
                        "ttft": round(ttft, 2),
                        "tps": round(tps, 1)
                    }
                }
                yield f"data: {json.dumps(metrics_event)}\n\n"
                
                # Flush final if the model buffered the stream (Ollama local mode fallback)
                if final_output and emitted_tokens_length == 0:
                    yield f"data: {json.dumps({'type': 'token', 'content': final_output})}\n\n"

                yield f"data: {json.dumps({'type': 'done'})}\n\n"
            except Exception as e:
                error_payload = {
                    "type": "error",
                    "content": f"Streaming Exception: {str(e)}"
                }
                yield f"data: {json.dumps(error_payload)}\n\n"

        return StreamingResponse(event_generator(), media_type="text/event-stream")

    except ImportError as e:
        raise HTTPException(status_code=500, detail=f"Graph modules not found: {e}. Is core/ mounted?")


# ==========================================
# STOP STREAM
# ==========================================

@app.post("/stop")
async def stop_stream(payload: dict):
    """Stub — la terminazione lato backend non è ancora implementata."""
    return {"status": "ok", "run_id": payload.get("run_id")}


# ==========================================
# GESTIONE CACHE STATICA
# ==========================================

class NoCacheStaticFiles(StaticFiles):
    """StaticFiles con header no-cache per sviluppo. Compatibile con Starlette >= 0.27."""

    async def __call__(self, scope, receive, send):
        async def send_with_no_cache(message):
            if message["type"] == "http.response.start":
                headers = dict(message.get("headers", []))
                headers[b"cache-control"] = b"no-cache, no-store, must-revalidate"
                headers[b"pragma"] = b"no-cache"
                headers[b"expires"] = b"0"
                message = {**message, "headers": list(headers.items())}
            await send(message)
        await super().__call__(scope, receive, send_with_no_cache)


from .api import prompt_router, models_router, sessions_router
app.include_router(prompt_router.router, prefix="/api/prompts", tags=["PROMPTS"])
app.include_router(models_router.router, prefix="/api/models", tags=["MODELS"])
app.include_router(sessions_router.router, tags=["SESSIONS"])


@app.get("/health")
async def health():
    return {"status": "ok"}


# Mount static_plots PRIMA del frontend catch-all
frontend_path = os.getenv("FRONTEND_PATH", "/workspace/frontend")
static_plots_path = os.path.join(frontend_path, "static_plots")
os.makedirs(static_plots_path, exist_ok=True)
app.mount("/static_plots", StaticFiles(directory=static_plots_path), name="static_plots")

# Mount frontend (catch-all HTML) disabilitando la cache aggressiva
os.makedirs(frontend_path, exist_ok=True)
app.mount("/", NoCacheStaticFiles(directory=frontend_path, html=True), name="frontend")
