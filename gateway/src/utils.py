"""
Percorso: gateway/src/utils.py
Autori: Daniele Compagnoni, Michele Pio Forlani, Salvatore Iavarone
Descrizione: Utilità condivise tra i router del gateway.
"""
import time
import httpx


async def test_provider_connection(provider: str, api_key: str, base_url: str) -> dict:
    """Testa la raggiungibilità di un provider LLM. Restituisce {success, message, latency_ms}."""
    start = time.monotonic()
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            if provider == "ollama":
                url = (base_url or "").rstrip("/")
                if url.endswith("/v1"):
                    url = url[:-3]
                resp = await client.get(f"{url}/api/tags")
            elif provider == "openai":
                resp = await client.get(
                    "https://api.openai.com/v1/models",
                    headers={"Authorization": f"Bearer {api_key}"},
                )
            elif provider == "openrouter":
                resp = await client.get(
                    "https://openrouter.ai/api/v1/auth/key",
                    headers={"Authorization": f"Bearer {api_key}"},
                )
            elif provider == "anthropic":
                resp = await client.get(
                    "https://api.anthropic.com/v1/models",
                    headers={"x-api-key": api_key, "anthropic-version": "2023-06-01"},
                )
            else:
                return {"success": False, "message": f"Provider non supportato: {provider}", "latency_ms": 0}

        latency_ms = int((time.monotonic() - start) * 1000)
        if resp.status_code < 400:
            return {"success": True, "message": "Connessione riuscita", "latency_ms": latency_ms}
        return {
            "success": False,
            "message": f"HTTP {resp.status_code} — {resp.text[:200]}",
            "latency_ms": latency_ms,
        }
    except Exception as e:
        return {
            "success": False,
            "message": str(e)[:300],
            "latency_ms": int((time.monotonic() - start) * 1000),
        }
