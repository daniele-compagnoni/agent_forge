"""
Percorso: core/llm/factory.py
Autori: Daniele Compagnoni, Michele Pio Forlani, Salvatore Iavarone
Descrizione: Factory centralizzata per i client LLM. Legge agentforge:system_config
    da Redis e restituisce il client LangChain corretto per il provider configurato.
    Punto unico di configurazione — nessun agente istanzia direttamente ChatOpenAI.
"""

import json
import logging
import redis
from langchain_openai import ChatOpenAI
from langchain_core.language_models.chat_models import BaseChatModel

from .config import REDIS_URL, LLM_BASE_URL, LLM_MODEL_NAME

_logger = logging.getLogger(__name__)

# Usa un connection pool condiviso per evitare connection churn su ogni richiesta LLM
_redis_pool = redis.ConnectionPool.from_url(
    REDIS_URL, decode_responses=True, max_connections=10, socket_connect_timeout=1
)


def _get_redis() -> redis.Redis:
    return redis.Redis(connection_pool=_redis_pool)


def _load_config() -> dict:
    """Legge agentforge:system_config da Redis con fallback agli env vars."""
    defaults = {
        "provider": "openrouter",
        "model": LLM_MODEL_NAME,
        "base_url": LLM_BASE_URL,
        "api_key": "",
        "temperature": 0.1,
        "max_tokens": None,
    }
    try:
        r = _get_redis()
        data = r.get("agentforge:system_config")
        if data:
            stored = json.loads(data)
            # Backward compat: chiavi legacy → nuove
            if "llm_model_name" in stored and "model" not in stored:
                stored["model"] = stored["llm_model_name"]
            if "llm_base_url" in stored and "base_url" not in stored:
                stored["base_url"] = stored["llm_base_url"]
            defaults.update(stored)
    except Exception as e:
        _logger.warning("[LLMFactory] Errore lettura Redis: %s", e)
    return defaults


def get_llm_client(temperature: float = None, **kwargs) -> BaseChatModel:
    """
    Restituisce il client LangChain configurato per il provider attivo in Redis.

    Args:
        temperature: Override della temperatura. Se None usa il valore da Redis (default 0.1).
        **kwargs: Parametri extra passati direttamente al costruttore del client.
    Returns:
        BaseChatModel pronto per invoke/ainvoke.
    Raises:
        ValueError: Se il provider configurato non è supportato.
        ImportError: Se langchain_anthropic non è installato con provider="anthropic".
    """
    config = _load_config()
    provider = config.get("provider", "openrouter")
    model = config.get("model", LLM_MODEL_NAME)
    api_key = config.get("api_key", "")
    base_url = config.get("base_url", LLM_BASE_URL)
    temp = temperature if temperature is not None else float(config.get("temperature", 0.1))
    max_tokens = config.get("max_tokens") or None

    common = {"temperature": temp, "timeout": 120, "streaming": True, "stream_usage": True, **kwargs}
    if max_tokens:
        common["max_tokens"] = int(max_tokens)

    if provider in ("ollama", "custom"):
        return ChatOpenAI(
            base_url=base_url or LLM_BASE_URL,
            api_key=api_key or "none",
            model=model,
            **common,
        )
    elif provider == "openai":
        return ChatOpenAI(api_key=api_key, model=model, **common)
    elif provider == "openrouter":
        return ChatOpenAI(
            base_url="https://openrouter.ai/api/v1",
            api_key=api_key,
            model=model or "google/gemini-2.0-flash-001",
            **common,
        )
    elif provider == "anthropic":
        try:
            from langchain_anthropic import ChatAnthropic
        except ImportError as exc:
            raise ImportError(
                "Provider 'anthropic' richiede langchain_anthropic. "
                "Installa con: pip install langchain_anthropic"
            ) from exc
        common_anthropic = {k: v for k, v in common.items() if k != "stream_usage"}
        return ChatAnthropic(api_key=api_key, model=model, **common_anthropic)
    else:
        raise ValueError(f"[LLMFactory] Provider non supportato: {provider!r}")


# ── Per-role configuration ────────────────────────────────────────────────────

def _load_role_config(role: str) -> dict:
    """Legge la configurazione per-ruolo da agentforge:models_config."""
    try:
        r = _get_redis()
        data = r.get("agentforge:models_config")
        if data:
            return json.loads(data).get(role, {})
    except Exception as e:
        _logger.warning("[LLMFactory] Errore lettura models_config: %s", e)
    return {}


def _load_api_keys_dict() -> dict:
    """Legge il dizionario delle API keys da agentforge:api_keys."""
    try:
        r = _get_redis()
        data = r.get("agentforge:api_keys")
        if data:
            return json.loads(data)
    except Exception as e:
        _logger.warning("[LLMFactory] Errore lettura api_keys: %s", e)
    return {}


def get_llm_client_for_role(role: str, temperature: float = None, **kwargs) -> BaseChatModel:
    """
    Restituisce il client LangChain per il ruolo specificato.
    Legge prima agentforge:models_config[role], poi fallback a agentforge:system_config.
    Ruoli supportati: 'supervisor', 'coder', 'pandas', 'default'.
    """
    role_config = _load_role_config(role)
    global_config = _load_config()

    provider = role_config.get("provider") or global_config.get("provider", "openrouter")
    model = role_config.get("model") or global_config.get("model", LLM_MODEL_NAME)
    
    keys_dict = _load_api_keys_dict()
    api_key = keys_dict.get(provider) or global_config.get("api_key", "")
    
    if provider == "ollama":
        url = keys_dict.get("ollama_url") or role_config.get("base_url") or global_config.get("base_url", "")
        if url:
            url = url.rstrip("/")
            if not url.endswith("/v1"):
                url += "/v1"
        base_url = url
    else:
        base_url = role_config.get("base_url") or global_config.get("base_url", LLM_BASE_URL)
    temp = temperature if temperature is not None else float(
        role_config.get("temperature", global_config.get("temperature", 0.1))
    )
    max_tokens = role_config.get("max_tokens") or global_config.get("max_tokens") or None

    common = {"temperature": temp, "timeout": 120, "streaming": True, "stream_usage": True, **kwargs}
    if max_tokens:
        common["max_tokens"] = int(max_tokens)

    if provider in ("ollama", "custom"):
        return ChatOpenAI(
            base_url=base_url or LLM_BASE_URL,
            api_key=api_key or "none",
            model=model,
            **common,
        )
    elif provider == "openai":
        return ChatOpenAI(api_key=api_key, model=model, **common)
    elif provider == "openrouter":
        if "max_tokens" not in common:
            common["max_tokens"] = 1024
        return ChatOpenAI(
            base_url="https://openrouter.ai/api/v1",
            api_key=api_key,
            model=model or "google/gemini-2.0-flash-001",
            **common,
        )
    elif provider == "anthropic":
        try:
            from langchain_anthropic import ChatAnthropic
        except ImportError as exc:
            raise ImportError(
                "Provider 'anthropic' richiede langchain_anthropic. "
                "Installa con: pip install langchain_anthropic"
            ) from exc
        common_anthropic = {k: v for k, v in common.items() if k != "stream_usage"}
        return ChatAnthropic(api_key=api_key, model=model, **common_anthropic)
    else:
        _logger.warning("[LLMFactory] Provider '%s' per ruolo '%s' non riconosciuto, uso global config.", provider, role)
        return get_llm_client(temperature=temp, **kwargs)
