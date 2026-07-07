# Percorso: agents/pandas_analysis/Dockerfile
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

COPY agents/pandas_analysis/requirements.txt /tmp/pandas_requirements.txt
RUN pip install --no-cache-dir -r /tmp/pandas_requirements.txt

CMD ["uvicorn", "agents.pandas_analysis.src.main:app", "--host", "0.0.0.0", "--port", "8002"]
