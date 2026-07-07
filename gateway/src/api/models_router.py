"""
Percorso: gateway/src/api/models_router.py
Autori: Daniele Compagnoni, Michele Pio Forlani, Salvatore Iavarone
Descrizione: API layer per configurazione modelli LLM per-ruolo.
             Gestisce agentforge:models_config e agentforge:api_keys su Redis.
"""

import json
import os
import httpx
import redis as redis_lib
from fastapi import APIRouter, HTTPException

from ..utils import test_provider_connection

router = APIRouter()

REDIS_URL = os.getenv("REDIS_URL", "redis://redis:6379")

ANTHROPIC_MODELS_STATIC = [
    "claude-opus-4-8",
    "claude-sonnet-4-6",
    "claude-haiku-4-5-20251001",
    "claude-3-5-sonnet-20241022",
    "claude-3-5-haiku-20241022",
    "claude-3-opus-20240229",
    "claude-3-sonnet-20240229",
    "claude-3-haiku-20240307",
]

DEFAULT_MODELS_CONFIG = {
    "supervisor": {"provider": "openrouter", "model": "", "temperature": 0.05},
    "coder":      {"provider": "openrouter", "model": "", "temperature": 0.2},
    "pandas":     {"provider": "openrouter", "model": "", "temperature": 0.1},
    "sql":        {"provider": "openrouter", "model": "", "temperature": 0.0},
    "default":    {"provider": "openrouter", "model": "", "temperature": 0.1},
}

VALID_ROLES = set(DEFAULT_MODELS_CONFIG.keys())


def _get_redis():
    return redis_lib.from_url(REDIS_URL, decode_responses=True, socket_connect_timeout=2)


def _load_api_keys() -> dict:
    try:
        r = _get_redis()
        data = r.get("agentforge:api_keys")
        r.close()
        return json.loads(data) if data else {}
    except Exception:
        return {}


def _save_api_keys(keys: dict) -> None:
    r = _get_redis()
    r.set("agentforge:api_keys", json.dumps(keys))
    r.close()


def _load_models_config() -> dict:
    try:
        r = _get_redis()
        data = r.get("agentforge:models_config")
        r.close()
        if data:
            stored = json.loads(data)
            result = {**DEFAULT_MODELS_CONFIG}
            for role in VALID_ROLES:
                if role in stored:
                    result[role] = {**DEFAULT_MODELS_CONFIG[role], **stored[role]}
            return result
    except Exception:
        pass
    return {**DEFAULT_MODELS_CONFIG}


def _mask_key(key: str) -> str:
    if not key or len(key) < 8:
        return "••••••••"
    return key[:6] + "••••" + key[-4:]


# ── GET /config ───────────────────────────────────────────────────────────────

@router.get("/config")
async def get_models_config():
    """Restituisce la configurazione per-ruolo attiva. Non espone mai api_key."""
    return _load_models_config()


# ── POST /config ──────────────────────────────────────────────────────────────

@router.post("/config")
async def save_models_config(payload: dict):
    """Salva la configurazione per-ruolo su Redis. Non accetta api_key."""
    try:
        current = _load_models_config()
        for role, role_cfg in payload.items():
            if role not in VALID_ROLES:
                continue
            # Rimuovi api_key se accidentalmente inclusa nel payload
            safe_cfg = {k: v for k, v in role_cfg.items() if k != "api_key"}
            current[role] = {**current.get(role, {}), **safe_cfg}

        r = _get_redis()
        r.set("agentforge:models_config", json.dumps(current))
        r.close()

        return {"ok": True, "config": current}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Errore salvataggio: {str(e)}")


# ── POST /test ────────────────────────────────────────────────────────────────

@router.post("/test")
async def test_model(payload: dict):
    """
    Testa la connessione al provider con la key già salvata in Redis.
    Body: { provider, model, role (opzionale) }
    """
    provider = payload.get("provider", "openrouter")
    keys = _load_api_keys()
    api_key = keys.get(provider, "")
    base_url = payload.get("ollama_url", keys.get("ollama_url", "")) if provider == "ollama" else ""

    result = await test_provider_connection(provider, api_key, base_url)
    if result["success"]:
        return {"success": True, "message": result["message"], "latency_ms": result["latency_ms"]}
    raise HTTPException(status_code=400, detail=result["message"])


# ── GET /list ─────────────────────────────────────────────────────────────────

@router.get("/list")
async def list_models(provider: str = "openrouter"):
    """
    Restituisce la lista dei modelli disponibili per il provider.
    Usa la key già salvata in Redis. Limite 200 modelli per risposta.
    """
    keys = _load_api_keys()
    api_key = keys.get(provider, "")

    try:
        async with httpx.AsyncClient(timeout=12.0) as client:

            if provider == "ollama":
                base = keys.get("ollama_url", "").rstrip("/")
                if not base:
                    raise HTTPException(status_code=400, detail="URL Ollama non configurato")
                if base.endswith("/v1"):
                    base = base[:-3]
                resp = await client.get(f"{base}/api/tags")
                if resp.status_code != 200:
                    raise HTTPException(status_code=502, detail=f"Ollama: HTTP {resp.status_code}")
                models = [m["name"] for m in resp.json().get("models", [])]
                return {"models": models}

            elif provider == "openrouter":
                if not api_key:
                    raise HTTPException(status_code=400, detail="API key OpenRouter non configurata")
                resp = await client.get(
                    "https://openrouter.ai/api/v1/models",
                    headers={"Authorization": f"Bearer {api_key}"},
                )
                if resp.status_code != 200:
                    raise HTTPException(status_code=502, detail=f"OpenRouter: HTTP {resp.status_code}")
                models = [m["id"] for m in resp.json().get("data", [])]
                return {"models": models[:200]}

            elif provider == "openai":
                if not api_key:
                    raise HTTPException(status_code=400, detail="API key OpenAI non configurata")
                resp = await client.get(
                    "https://api.openai.com/v1/models",
                    headers={"Authorization": f"Bearer {api_key}"},
                )
                if resp.status_code != 200:
                    raise HTTPException(status_code=502, detail=f"OpenAI: HTTP {resp.status_code}")
                all_models = [m["id"] for m in resp.json().get("data", [])]
                filtered = sorted([m for m in all_models if any(m.startswith(p) for p in ("gpt-", "o1-", "o3-", "o4-"))])
                return {"models": filtered}

            elif provider == "anthropic":
                if api_key:
                    try:
                        resp = await client.get(
                            "https://api.anthropic.com/v1/models",
                            headers={"x-api-key": api_key, "anthropic-version": "2023-06-01"},
                        )
                        if resp.status_code == 200:
                            data = resp.json()
                            models = [m["id"] for m in data.get("data", [])]
                            if models:
                                return {"models": models}
                    except Exception:
                        pass
                return {"models": ANTHROPIC_MODELS_STATIC}

            else:
                raise HTTPException(status_code=400, detail=f"Provider non supportato: {provider}")

    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"Errore recupero modelli: {str(e)}")


# ── GET /providers ────────────────────────────────────────────────────────────

@router.get("/providers")
async def get_providers():
    """Restituisce lo stato di ogni provider: presenza della API key/URL configurata."""
    keys = _load_api_keys()
    return {
        "ollama":     {"configured": bool(keys.get("ollama_url")), "reachable": None, "url": keys.get("ollama_url", "")},
        "openrouter": {"configured": bool(keys.get("openrouter")), "reachable": None},
        "openai":     {"configured": bool(keys.get("openai")),     "reachable": None},
        "anthropic":  {"configured": bool(keys.get("anthropic")),  "reachable": None},
    }


# ── POST /keys ────────────────────────────────────────────────────────────────

@router.post("/keys")
async def save_api_key(payload: dict):
    """Salva o aggiorna una API key/URL per un provider in agentforge:api_keys."""
    provider = payload.get("provider", "").strip()
    if not provider:
        raise HTTPException(status_code=400, detail="Campo 'provider' mancante")

    keys = _load_api_keys()

    if provider == "ollama":
        ollama_url = payload.get("ollama_url", "").strip()
        if not ollama_url:
            raise HTTPException(status_code=400, detail="Campo 'ollama_url' mancante per provider Ollama")
        keys["ollama_url"] = ollama_url
        _save_api_keys(keys)
        return {"ok": True, "provider": "ollama", "preview": ""}

    api_key = payload.get("api_key", "").strip()
    if not api_key:
        raise HTTPException(status_code=400, detail="Campo 'api_key' mancante")
    keys[provider] = api_key
    _save_api_keys(keys)
    return {"ok": True, "provider": provider, "preview": _mask_key(api_key)}


# ── DELETE /keys/{provider} ───────────────────────────────────────────────────

@router.delete("/keys/{provider}")
async def delete_api_key(provider: str):
    """Rimuove la API key/URL di un provider da agentforge:api_keys."""
    keys = _load_api_keys()
    key_name = "ollama_url" if provider == "ollama" else provider
    if key_name not in keys:
        raise HTTPException(status_code=404, detail=f"Nessuna chiave configurata per '{provider}'")

    del keys[key_name]
    _save_api_keys(keys)
    return {"ok": True, "provider": provider}
