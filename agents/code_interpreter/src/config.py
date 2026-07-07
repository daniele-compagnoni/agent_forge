"""
Percorso: agents/code_interpreter/src/config.py
Autore: Daniele Compagnoni
Descrizione: Legge variabili d'ambiente e definisce le costanti di configurazione
    per la sandbox Docker.
"""

import os
from dotenv import load_dotenv

load_dotenv()

# Configurazione del Modello LLM
LLM_BASE_URL = os.getenv("LLM_BASE_URL", "http://localhost:11434/v1")
LLM_MODEL_NAME = os.getenv("LLM_MODEL_NAME", "llama3.2:latest")

# Configurazione delle connessioni verso Redis
REDIS_URL = os.getenv("REDIS_URL", "redis://redis:6379")
REDIS_STATE_DB = f"{REDIS_URL}/2"


# Configurazione dell'ambiente di esecuzione isolato (Docker Sandbox)
DOCKER_IMAGE = os.getenv("DOCKER_IMAGE", "agentforge-sandbox:latest")
POOL_SIZE = int(os.getenv("POOL_SIZE", "2"))
MAX_RETRIES = int(os.getenv("MAX_RETRIES", "3"))
EXECUTION_TIMEOUT = int(os.getenv("EXECUTION_TIMEOUT", "60"))

# Parametri di sicurezza e resource quota della Sandbox
# SANDBOX_CPU_QUOTA: numero di vCPU assegnate a ogni container (float, es. "0.5")
# SANDBOX_MEM_LIMIT: memoria RAM massima per container in formato Docker (es. "512m", "1g")
SANDBOX_CPU_QUOTA = os.getenv("SANDBOX_CPU_QUOTA", "0.5")
SANDBOX_MEM_LIMIT = os.getenv("SANDBOX_MEM_LIMIT", "512m")
