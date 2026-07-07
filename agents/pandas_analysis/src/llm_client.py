"""
Percorso: agents/pandas_analysis/src/llm_client.py
Autore: Michele Pio Forlani
Descrizione: Client LLM asincrono per l'agente Pandas. Classifica gli intent della
    richiesta utente ed estrae i parametri strutturati necessari all'esecuzione del template.
    Usa get_llm_client_for_role("pandas") dalla factory centralizzata.
"""

import os
import json
import re as _re
import redis

REDIS_URL = os.getenv("REDIS_URL", "redis://redis:6379")

INTENTS = [
    "SUMMARY", "AGGREGATE", "TREND", "DISTRIBUTION",
    "CORRELATION", "FILTER", "SORT", "TOP_N", "CUSTOM"
]

_redis_pool = redis.ConnectionPool.from_url(REDIS_URL, decode_responses=True)

def get_redis() -> redis.Redis:
    return redis.Redis(connection_pool=_redis_pool)

def _get_dynamic_prompt(key: str, default: str) -> str:
    """
    Legge agentforge:system_prompts da Redis e restituisce il prompt per key.
    Fallback a default se Redis non è raggiungibile o la chiave è assente.

    Args:
        key: Nome del prompt in agentforge:system_prompts.
        default: Prompt hardcoded di fallback.

    Returns:
        Stringa del prompt da usare.
    """
    try:
        r = get_redis()
        data = r.get("agentforge:system_prompts")
        if data:
            prompts = json.loads(data)
            return prompts.get(key, default)
    except Exception as e:
        print(f"Errore lettura prompt da Redis per {key}: {e}")
    return default

async def _call_llm_for_json(prompt: str, system: str = "") -> dict:
    """
    Chiama get_llm_client_for_role("pandas") e parsifica la risposta come JSON.
    Tentativo 1: json.loads diretto. Tentativo 2: regex greedy su {.*}.
    Ritorna {"__parse_error__": True} se entrambi falliscono.

    Args:
        prompt: Messaggio utente da inviare al modello.
        system: Prompt di sistema.

    Returns:
        dict parsato, oppure {"__parse_error__": True, "raw": ...}.
    """
    from core.llm.factory import get_llm_client_for_role
    from langchain_core.messages import SystemMessage, HumanMessage

    try:
        llm = get_llm_client_for_role("pandas", temperature=0.1)
        messages = []
        if system:
            messages.append(SystemMessage(content=system))
        messages.append(HumanMessage(content=prompt))
        response = await llm.ainvoke(messages)
        raw_text = response.content
    except Exception as e:
        print(f"[PandasLLMClient] Errore chiamata LLM: {e}")
        return {"__parse_error__": True, "raw": str(e)[:300]}

    try:
        return json.loads(raw_text)
    except json.JSONDecodeError:
        pass

    match = _re.search(r'\{.*\}', raw_text, _re.DOTALL)
    if match:
        try:
            return json.loads(match.group())
        except json.JSONDecodeError:
            pass

    # Sentinel: segnala al chiamante che il parsing è fallito senza crashare
    return {
        "__parse_error__": True,
        "raw": raw_text[:300],
    }


async def classify_intents(question: str, profile: dict) -> list[str]:
    """
    Classifica la richiesta utente in uno o più intent da INTENTS.
    Supporta sequenze multi-step (es. ['FILTER', 'AGGREGATE']).

    Args:
        question: Domanda in linguaggio naturale.
        profile: Profilo statistico del dataset da profile_dataset().

    Returns:
        Lista di intent validati; ['CUSTOM'] in caso di fallback.
    """
    default_prompt = """You are the Intent Classifier of AgentForge.
    Analyze the user's request and the dataset profile.

    If the request contains a SINGLE operation, respond with:
    {{"intents": ["INTENT_NAME"]}}

    If the request contains BOTH a filter/selection operation (words like
    "filter", "only", "where", "for region X") AND an aggregation
    or visualization operation (words like "sum", "average", "total", "chart"),
    respond with TWO intents in execution order:
    {{"intents": ["FILTER", "AGGREGATE"]}}
    or
    {{"intents": ["FILTER", "TREND"]}}

    CRITICAL DISTINCTION — DISTRIBUTION vs AGGREGATE:
    - Use DISTRIBUTION only when the user asks for a histogram, frequency
      distribution, or statistical spread of a SINGLE numeric column with
      NO grouping by a category.
      Example: "show the distribution of ages" → DISTRIBUTION
    - Use AGGREGATE when the user asks how a value is distributed or broken
      down BY a category, region, or group — even if they use the word
      "distribution".
      Example: "distribution of sales by region" → AGGREGATE
      Example: "how earnings are distributed across regions" → AGGREGATE
      Example: "average salary per department" → AGGREGATE
    The presence of "by [category]", "per [category]", "across [category]",
    "for each [category]" ALWAYS signals AGGREGATE, never DISTRIBUTION.

    Valid intents are: {intents_list}.
    If the request does not match any of them, use "CUSTOM".
    Always respond with valid JSON only.
    Never add explanatory text outside the JSON object.
    """
    base_prompt = _get_dynamic_prompt("pandas_intent_classifier", default_prompt)
    system_prompt = base_prompt.replace("{intents_list}", ', '.join(INTENTS))



    prompt = f"Profilo Dati:\n{json.dumps(profile)}\n\nRichiesta Utente: {question}"

    result = await _call_llm_for_json(prompt, system=system_prompt)

    if result.get("__parse_error__"):
        return ["CUSTOM"]

    raw_intents = result.get("intents", result.get("intent", "CUSTOM"))

    # Accetta sia "intent" (singolo) che "intents" (lista) per compatibilità con i modelli che variano il formato
    if isinstance(raw_intents, str):
        raw_intents = [raw_intents]
    elif not isinstance(raw_intents, list):
        raw_intents = ["CUSTOM"]

    validated = []
    for i in raw_intents:
        upper = str(i).upper().strip()
        if upper in INTENTS:
            validated.append(upper)

    return validated if validated else ["CUSTOM"]


async def extract_parameters(question: str, intent: str, profile: dict) -> dict:
    """
    Estrae i parametri strutturati necessari al template per l'intent specificato.
    Il system prompt include il formato JSON atteso per ogni intent.

    Args:
        question: Domanda in linguaggio naturale.
        intent: Intent classificato (es. "AGGREGATE", "FILTER").
        profile: Profilo statistico del dataset.

    Returns:
        dict con i parametri per il template, o {"__parse_error__": True} in caso di fallback.
    """
    default_prompt = """You are the Parameter Extractor. The classified intent is: {intent}.
    Extract the required parameters using EXACTLY the column names
    present in the data profile (respect capitalization, case, and spaces exactly).
    Respond ONLY with a valid JSON object. No additional text, no explanations.
    Use EXACTLY the column names as they appear in the data profile. Never invent or paraphrase column names.
    """
    
    base_prompt = _get_dynamic_prompt("pandas_parameter_extractor", default_prompt)
    system_prompt = base_prompt.replace("{intent}", intent)

    if intent == "AGGREGATE":
        system_prompt += """
        Required JSON format:
        {
          "group_by_column": "exact_column_name",
          "agg_column": "exact_column_name",
          "agg_function": "sum|mean|count|min|max",
          "sort_result": true,
          "ascending": false
        }
        Use EXACTLY the column names as they appear in the data profile. Never invent or paraphrase column names.
        """
    elif intent == "FILTER":
        system_prompt += """
        Required JSON format:
        {
          "filter_column": "exact_column_name",
          "operator": "==|!=|>|<|>=|<=",
          "value": "value_to_search"
        }
        Use EXACTLY the column names as they appear in the data profile. Never invent or paraphrase column names.
        """
    elif intent == "TREND":
        system_prompt += """
        Required JSON format:
        {
          "time_column": "exact_date_column_name",
          "value_column": "exact_single_value_column_name",
          "agg_function": "sum|mean"
        }
        IMPORTANT: value_column must be a single STRING, not a list.
        Use EXACTLY the column names as they appear in the data profile. Never invent or paraphrase column names.
        """
    elif intent == "CORRELATION":
        system_prompt += """
        Required JSON format:
        {
          "columns": ["column1", "column2"]
        }
        Use EXACTLY the column names as they appear in the data profile. Never invent or paraphrase column names.
        """
    elif intent == "TOP_N":
        system_prompt += """
        Required JSON format:
        {
          "rank_column": "exact_column_name",
          "group_by_column": "exact_column_name",
          "n": 10,
          "ascending": false
        }
        Use EXACTLY the column names as they appear in the data profile. Never invent or paraphrase column names.
        """
    elif intent == "SORT":
        system_prompt += """
        Required JSON format:
        {
          "sort_column": "exact_column_name",
          "ascending": true
        }
        Use EXACTLY the column names as they appear in the data profile. Never invent or paraphrase column names.
        """
    elif intent == "DISTRIBUTION":
        system_prompt += """
        Required JSON format:
        {
          "column": "exact_column_name",
          "bins": 20
        }
        Use EXACTLY the column names as they appear in the data profile. Never invent or paraphrase column names.
        """
    else:
        system_prompt += "Extract the logically mentioned columns into a 'columns' array. Use EXACTLY the column names as they appear in the data profile. Never invent or paraphrase column names."

    prompt = f"Profilo Dati:\n{json.dumps(profile)}\n\nRichiesta: {question}"

    return await _call_llm_for_json(prompt, system=system_prompt)
