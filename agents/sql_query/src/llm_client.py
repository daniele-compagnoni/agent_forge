"""
Percorso: agents/sql_query/src/llm_client.py
Autore: Salvatore Iavarone
Descrizione: Client LLM per l'agente SQL. Usa get_llm_client_for_role("sql") dalla
    factory centralizzata per supportare qualsiasi provider (OpenAI, OpenRouter,
    Anthropic o endpoint personalizzato). Genera query SQL (raw text con tag <sql>).
    La configurazione del modello è letta da agentforge:models_config.
"""

import os
import json
import re as _re
import redis

import logging

REDIS_URL = os.getenv("REDIS_URL", "redis://redis:6379")

_logger = logging.getLogger(__name__)

# Usa un connection pool per evitare connessioni orfane
_redis_pool = redis.ConnectionPool.from_url(REDIS_URL, decode_responses=True, max_connections=5)

def get_redis():
    return redis.Redis(connection_pool=_redis_pool)


def _get_dynamic_prompt(key: str, default: str) -> str:
    try:
        r = get_redis()
        data = r.get("agentforge:system_prompts")
        if data:
            prompts = json.loads(data)
            return prompts.get(key, default)
    except Exception as e:
        _logger.warning("Errore lettura prompt da Redis per %s: %s", key, e)
    return default


async def _call_llm_raw(prompt: str, system: str = "") -> str:
    """
    Chiama il modello configurato per il ruolo 'sql' via factory centralizzata.
    Restituisce il testo grezzo della risposta.
    """
    from core.llm.factory import get_llm_client_for_role
    from langchain_core.messages import SystemMessage, HumanMessage

    try:
        llm = get_llm_client_for_role("sql", temperature=0.0)
        messages = []
        if system:
            messages.append(SystemMessage(content=system))
        messages.append(HumanMessage(content=prompt))
        response = await llm.ainvoke(messages)
        return response.content.strip() if response.content else ""
    except Exception as e:
        _logger.error("[SQLLLMClient] Errore chiamata LLM raw: %s", e)
        return ""





async def generate_sql_query(question: str, schema: str, db_type: str, correction: str = "") -> str:
    """
    Genera una query SQL tramite _call_llm_raw. Il modello risponde con
    la query racchiusa nei tag <sql>…</sql>; fallback a match su SELECT/WITH
    se il tag è assente.
    """
    dialect_map = {
        "postgresql": "PostgreSQL",
        "mysql": "MySQL",
        "sqlite": "SQLite"
    }
    dialect = dialect_map.get(db_type, "SQL standard")

    default_prompt = """Sei un esperto di database {dialect}.
Il tuo unico compito è tradurre la domanda dell'utente in una query SQL {dialect} valida.

REGOLE FERREE:
1. Restituisci la query SQL racchiusa ESATTAMENTE tra i tag <sql> e </sql>.
2. Non scrivere NIENT'ALTRO oltre ai tag e alla query.
3. La query deve essere SOLO una SELECT.
4. Usa ESATTAMENTE i nomi di tabelle e colonne presenti nello schema.
5. Aggiungi sempre LIMIT 500 alla fine.

Schema del Database:
{schema}
"""
    base_prompt = _get_dynamic_prompt("sql_expert", default_prompt)
    system_prompt = base_prompt.replace("{dialect}", dialect).replace("{schema}", schema)
    if correction:
        system_prompt += f"\n\nCORREZIONE RICHIESTA: {correction}\nRigenera la query."

    user_prompt = f"Traduci questa richiesta in una singola query SQL.\nRichiesta: {question}"

    raw_response = await _call_llm_raw(user_prompt, system=system_prompt)
    _logger.debug("[SQLLLMClient] SQL raw text: %.200s", raw_response)

    match = _re.search(r'<sql>\s*(.*?)\s*</sql>', raw_response, _re.DOTALL | _re.IGNORECASE)
    if match:
        return match.group(1).strip()

    if raw_response.strip().lower().startswith("select") or raw_response.strip().lower().startswith("with"):
        return raw_response.strip()

    return f"ERRORE_ESTRAZIONE_SQL: {raw_response[:200]}"

