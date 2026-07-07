# Percorso: gateway/Dockerfile
FROM python:3.11.9-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PYTHONPATH=/workspace

WORKDIR /workspace

RUN apt-get update && \
    apt-get install -y --no-install-recommends gcc curl && \
    rm -rf /var/lib/apt/lists/*

# Dipendenze raramente cambiate prima del codice (layer caching ottimale)
COPY requirements.base.txt .
RUN pip install --no-cache-dir -r requirements.base.txt

COPY gateway/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Il codice è montato come volume tramite docker-compose (/workspace)
CMD ["uvicorn", "gateway.src.main:app", "--host", "0.0.0.0", "--port", "8000"]
