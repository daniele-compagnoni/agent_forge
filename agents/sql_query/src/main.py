"""
Percorso: agents/sql_query/src/main.py
Autore: Salvatore Iavarone
Descrizione: Entry point FastAPI dell'agente SQL. Implementa un flusso Human-in-the-Loop:
    generazione query → conferma utente → esecuzione. Supporta SQL (SQLAlchemy).
"""

import os
from fastapi import FastAPI
from tabulate import tabulate

from .db_connector import get_sql_engine, get_sql_schema, execute_sql_query
from .llm_client import generate_sql_query
from .query_validator import validate_sql_query
from core.models.models import AgentInput, AgentOutput

app = FastAPI(title="SQL Query Agent")

MAX_RETRIES = int(os.getenv("MAX_RETRIES", "3"))

SQL_DB_TYPES = {"postgresql", "supabase", "mysql", "sqlite"}


@app.post("/run", response_model=AgentOutput)
async def run_sql_query(payload: AgentInput):
    """
    Endpoint /run. Smista la richiesta verso il handler appropriato in base a db_type.

    Args:
        payload: Contiene question e parameters (db_type, credenziali).

    Returns:
        AgentOutput con i risultati della query o il messaggio di errore.
    """
    try:
        params = payload.parameters or {}
        db_type = params.get("db_type", "").lower().strip()

        if not db_type:
            return AgentOutput(
                agent_name="sql_query",
                status="error",
                error_message=(
                    "Nessun database configurato. "
                    "Clicca su 'Configura Database' nella sidebar per inserire le tue credenziali."
                )
            )

        if not payload.question or not payload.question.strip():
            return AgentOutput(
                agent_name="sql_query",
                status="error",
                error_message="Nessuna domanda ricevuta."
            )

        # ── Routing per tipo DB ────────────────────────────────────────────────
        if db_type in SQL_DB_TYPES:
            return await _handle_sql(payload.question, db_type, params)
        else:
            return AgentOutput(
                agent_name="sql_query",
                status="error",
                error_message=(
                    f"Tipo database '{db_type}' non supportato. "
                    "Tipi supportati: postgresql, supabase, mysql, sqlite."
                )
            )

    except Exception as e:
        return AgentOutput(
            agent_name="sql_query",
            status="error",
            error_message=f"Errore inatteso nella pipeline SQL: {type(e).__name__}: {str(e)}"
        )


# ─────────────────────────────────────────────────────────────────────────────
# Handler SQL (PostgreSQL / MySQL / SQLite)
# ─────────────────────────────────────────────────────────────────────────────

async def _handle_sql(question: str, db_type: str, params: dict) -> AgentOutput:
    """
    Pipeline SQL con flusso generate→validate→confirm→execute.

    Fase 1 (action='generate'): genera la query con retry fino a MAX_RETRIES,
    poi la restituisce per conferma senza eseguirla.
    Fase 2 (action='execute'): esegue params['query_to_execute'] già confermata dall'utente.

    Args:
        question: Domanda in linguaggio naturale.
        db_type: Dialetto SQL (postgresql, supabase, mysql, sqlite).
        params: Credenziali + action + query_to_execute.

    Returns:
        AgentOutput con la query generata (Fase 1) o i risultati (Fase 2).
    """
    try:
        engine = get_sql_engine(db_type, params)
    except Exception as e:
        return AgentOutput(
            agent_name="sql_query",
            status="error",
            error_message=f"Impossibile connettersi al database {db_type}: {str(e)}"
        )

    try:
        schema = get_sql_schema(engine)
    except Exception as e:
        return AgentOutput(
            agent_name="sql_query",
            status="error",
            error_message=f"Errore nell'introspection dello schema: {str(e)}"
        )

    action = params.get("action", "generate")
    query_to_execute = params.get("query_to_execute")

    if action == "execute" and query_to_execute:
        try:
            rows, columns = execute_sql_query(engine, query_to_execute)
            table_str = tabulate(rows[:50], headers="keys", tablefmt="pipe") if rows else "Nessun risultato trovato."
            result_summary = f"**Risultati ({len(rows)} righe):**\n\n{table_str}"

            return AgentOutput(
                agent_name="sql_query",
                status="success",
                result={
                    "generated_query": query_to_execute,
                    "rows": rows,
                    "columns": columns,
                    "row_count": len(rows),
                    "summary": result_summary,
                },
                metadata={"db_type": db_type, "schema_preview": schema[:500]}
            )
        except Exception as e:
            return AgentOutput(
                agent_name="sql_query",
                status="error",
                error_message=f"Errore durante l'esecuzione della query confermata: {str(e)}"
            )

    last_error = ""
    generated_sql = ""
    for attempt in range(MAX_RETRIES):
        correction = last_error if attempt > 0 else ""
        generated_sql = await generate_sql_query(question, schema, db_type, correction)

        is_valid, validation_msg = validate_sql_query(generated_sql)
        if not is_valid:
            last_error = f"Validazione fallita: {validation_msg}"
            continue

        break
    else:
        return AgentOutput(
            agent_name="sql_query",
            status="error",
            error_message=f"Impossibile generare una query valida dopo {MAX_RETRIES} tentativi. Ultimo errore: {last_error}",
            metadata={"generated_query": generated_sql, "db_type": db_type}
        )

    result_summary = f"Ecco la query generata per la tua richiesta. **Vuoi che la esegua?**\n\n```sql\n{generated_sql}\n```\n\n*(Rispondi 'sì' per eseguire, oppure chiedi di modificarla)*"

    return AgentOutput(
        agent_name="sql_query",
        status="success",
        result={
            "generated_query": generated_sql,
            "summary": result_summary,
        },
        metadata={
            "db_type": db_type,
            "schema_preview": schema[:500],
            "attempts": attempt + 1
        }
    )



@app.get("/health")
async def health():
    return {"status": "ok"}
