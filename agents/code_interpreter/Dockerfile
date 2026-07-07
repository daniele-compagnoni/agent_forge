# Percorso: agents/code_interpreter/Dockerfile
# SECURITY NOTE: questo container monta /var/run/docker.sock per gestire il warm pool.
# Il socket Docker conferisce privilegi equivalenti a root sull'host.
# Mitigazioni: i container sandbox girano con seccomp profile, no-new-privileges e network_disabled.
FROM python:3.11.9-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PYTHONPATH=/workspace

WORKDIR /workspace

RUN apt-get update && \
    apt-get install -y --no-install-recommends gcc docker.io curl && \
    rm -rf /var/lib/apt/lists/*

# Dipendenze raramente cambiate prima del codice (layer caching ottimale)
COPY requirements.base.txt .
RUN pip install --no-cache-dir -r requirements.base.txt

CMD ["uvicorn", "agents.code_interpreter.src.main:app", "--host", "0.0.0.0", "--port", "8001"]
