"""
Percorso: agents/code_interpreter/src/main.py
Autore: Daniele Compagnoni
Descrizione: Server FastAPI per il Code Interpreter. Offre gli endpoint per eseguire codice isolato e 
    monitorare il pool di sandbox. Gestisce loop asincroni per la pulizia dei container orfani.
"""

from contextlib import asynccontextmanager
from fastapi import FastAPI
import asyncio
import json
import redis

from .config import REDIS_URL
from .pool_manager import WarmSandboxManager
from .state_manager import StateManager
from .io_components import InputHandler, OutputParser
from core.models.models import AgentInput


async def cleanup_loop():
    """
    Task asyncio in background. Richiama cleanup_orphans() ogni 600 secondi.
    Gli errori vengono loggati ma non propagati per non interrompere il loop.
    """
    while True:
        await asyncio.sleep(600)                # Intervallo di verifica: 10 minuti
        try:
            sandbox_pool.cleanup_orphans()
            print("Cleanup completed.")
        except Exception as e:
            print(f"Cleanup error: {e}")


async def maintain_pool_loop():
    """
    Task asyncio in background. Legge agentforge:system_config da Redis ogni 5 secondi
    e aggiorna pool_size, cpu_quota e mem_limit senza riavvio del servizio.
    """
    while True:
        await asyncio.sleep(5)
        try:
            r = redis.Redis.from_url(REDIS_URL, decode_responses=True, socket_connect_timeout=2)
            data = r.get("agentforge:system_config")
            r.close()
            if data:
                config = json.loads(data)

                # Aggiornamento pool size
                new_size = config.get("pool_size")
                if new_size is not None and int(new_size) != sandbox_pool.target_pool_size:
                    print(f"Aggiornamento POOL_SIZE: {sandbox_pool.target_pool_size} -> {new_size}")
                    sandbox_pool.adjust_pool_size(int(new_size))

                # Aggiornamento CPU quota (applicato ai nuovi container)
                new_cpu = config.get("sandbox_cpu_quota")
                if new_cpu is not None and str(new_cpu) != str(sandbox_pool.sandbox_cpu_quota):
                    print(f"Aggiornamento SANDBOX_CPU_QUOTA: {sandbox_pool.sandbox_cpu_quota} -> {new_cpu}")
                    sandbox_pool.sandbox_cpu_quota = str(new_cpu)

                # Aggiornamento memory limit (applicato ai nuovi container)
                new_mem = config.get("sandbox_mem_limit")
                if new_mem is not None and str(new_mem) != str(sandbox_pool.sandbox_mem_limit):
                    print(f"Aggiornamento SANDBOX_MEM_LIMIT: {sandbox_pool.sandbox_mem_limit} -> {new_mem}")
                    sandbox_pool.sandbox_mem_limit = str(new_mem)

        except Exception:
            pass


@asynccontextmanager
async def lifespan(app: FastAPI):
    """
    Context manager del ciclo di vita FastAPI. Avvia cleanup_loop e
    maintain_pool_loop come task asyncio al bootstrap del server.
    """
    cleanup_task = asyncio.create_task(cleanup_loop())
    maintain_task = asyncio.create_task(maintain_pool_loop())
    yield
    # Shutdown: annulla i task e rimuovi i container sandbox
    cleanup_task.cancel()
    maintain_task.cancel()
    sandbox_pool.shutdown()

app = FastAPI(title="Code Interpreter Agent", lifespan=lifespan)
sandbox_pool = WarmSandboxManager()


@app.post("/run")
async def run_code(input_data: AgentInput):
    """
    Esegue codice Python nella sandbox Docker, gestendo hydration/dehydration
    dello stato di sessione su Redis.

    Args:
        input_data: Payload con code, session_id e truncation opzionale.

    Returns:
        dict con campi: agent_name, status, result (stdout/stderr/figures),
        error_message, metadata.
    """
    code = input_data.parameters.get("code", "")

    try:
        valid_code = InputHandler.validate_payload(code)
        session_id = input_data.session_id

        previous_state_b64 = StateManager.load_state(session_id)

        raw_result = sandbox_pool.execute_code_warm(valid_code, previous_state_b64=previous_state_b64)

        new_state_b64 = raw_result.get("state_b64", "")
        if new_state_b64:
            StateManager.save_state(session_id, new_state_b64)

        # Recupero del truncation_limit iniettato dall'orchestratore, default 4000
        truncation_limit = input_data.parameters.get("truncation", 4000)
        parsed_result = OutputParser.parse_execution_result(raw_result, truncation_limit=truncation_limit)

        return {
            "agent_name": "code_interpreter",
            "status": parsed_result["status"].lower() if parsed_result["status"] != "ERROR" else "error",
            "result": {
                "stdout": parsed_result["stdout"],
                "stderr": parsed_result["stderr"],
                "figures": parsed_result["figures"],
                "return_value": parsed_result["return_value"]
            },
            "visualization": None,
            "error_message": parsed_result["stderr"] if parsed_result["status"] != "SUCCESS" else None,
            "metadata": {}
        }

    except Exception as e:
        return {
            "agent_name": "code_interpreter",
            "status": "error",
            "result": {},
            "error_message": str(e),
            "metadata": {}
        }


@app.get("/pool_status")
async def pool_status():
    """
    Returns:
        dict con ready (container attivi), total (target) e containers (stats CPU/RAM).
    """
    ready = sum(1 for c in sandbox_pool.pool if c is not None)
    total = sandbox_pool.target_pool_size
    containers = sandbox_pool.get_all_stats()
    return {"ready": ready, "total": total, "containers": containers}


@app.get("/health")
async def health_check():
    """Liveness probe del microservizio."""
    return {"status": "ok"}
