"""
Percorso: core/llm/config.py
Autori: Daniele Compagnoni, Michele Pio Forlani, Salvatore Iavarone
Descrizione: Contiene tutte le costanti e le chiavi di configurazione per Redis
    e i vari microservizi. Legge dal file .env per non hardcodare nulla di sensibile.
    Il provider LLM e il modello sono configurabili dalla Control Plane della UI.
"""

import os
from dotenv import load_dotenv

load_dotenv()

# Configurazione del Modello LLM (fallback — la UI/Redis hanno la precedenza)
LLM_BASE_URL = os.getenv("LLM_BASE_URL", "")
LLM_MODEL_NAME = os.getenv("LLM_MODEL_NAME", "")

# Configurazione delle connessioni di rete per Redis
REDIS_URL = os.getenv("REDIS_URL", "redis://redis:6379")
REDIS_STATE_DB = f"{REDIS_URL}/2"

# Configurazione dell'ambiente di esecuzione isolato (Docker Sandbox)
DOCKER_IMAGE = os.getenv("DOCKER_IMAGE", "agentforge-sandbox:latest")
POOL_SIZE = int(os.getenv("POOL_SIZE", "2"))
MAX_RETRIES = int(os.getenv("MAX_RETRIES", "3"))
EXECUTION_TIMEOUT = int(os.getenv("EXECUTION_TIMEOUT", "60"))  # FIX 2: allineato a code_interpreter/config.py