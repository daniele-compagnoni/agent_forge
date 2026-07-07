"""
Percorso: gateway/src/api/prompt_router.py
Autori: Daniele Compagnoni, Michele Pio Forlani, Salvatore Iavarone
Descrizione: Router FastAPI per la gestione dei prompt di sistema. Legge da
    agentforge:system_prompts su Redis, con fallback ai DEFAULT_PROMPTS hardcoded.
"""
from fastapi import APIRouter, HTTPException
import json
import redis
import os
from pydantic import BaseModel

router = APIRouter()

REDIS_URL = os.getenv("REDIS_URL", "redis://redis:6379")

DEFAULT_PROMPTS = {
    "pandas_intent_classifier": """Sei l'Intent Classifier di AgentForge.
    Analizza la richiesta dell'utente e il profilo del dataset.

    Se la richiesta contiene UNA SOLA operazione, rispondi:
    {{"intents": ["NOME_INTENT"]}}

    Se la richiesta contiene SIA un'operazione di filtro/selezione (parole come
    "filtra", "solo", "dove", "per la regione X") E un'operazione di aggregazione
    o visualizzazione (parole come "somma", "media", "totale", "grafico"),
    rispondi con DUE intent nell'ordine di esecuzione:
    {{"intents": ["FILTER", "AGGREGATE"]}}
    oppure
    {{"intents": ["FILTER", "TREND"]}}

    DISTINZIONE CRITICA — DISTRIBUTION vs AGGREGATE:
    - Usa DISTRIBUTION SOLO quando l'utente chiede un istogramma, una
      distribuzione di frequenza o la dispersione statistica di UNA SINGOLA
      colonna numerica, SENZA raggruppamento per categoria.
      Esempio: "mostra la distribuzione delle età" → DISTRIBUTION
    - Usa AGGREGATE quando l'utente chiede come un valore si distribuisce
      o si suddivide PER una categoria, regione o gruppo — anche se usa
      la parola "distribuzione".
      Esempio: "distribuzione delle vendite per regione" → AGGREGATE
      Esempio: "come si distribuiscono i guadagni tra le regioni" → AGGREGATE
      Esempio: "guadagno medio per dipartimento" → AGGREGATE
    La presenza di "per [categoria]", "by [categoria]", "per ciascun",
    "suddiviso per", "tra le regioni" segnala SEMPRE AGGREGATE, mai DISTRIBUTION.

    Gli intent validi sono: {intents_list}.
    Se la richiesta non rientra in nessuno, usa "CUSTOM".
    Rispondi SOLO con il JSON richiesto, senza testo aggiuntivo.
    """,
    
    "pandas_parameter_extractor": """Sei il Parameter Extractor. L'intento classificato è: {intent}.
    Estrai i parametri richiesti usando STRETTAMENTE i nomi delle colonne
    presenti nel profilo dati (rispetta maiuscole, minuscole e spazi esattamente).
    Rispondi SOLO con un oggetto JSON valido. Nessun testo aggiuntivo, nessuna spiegazione.
    """,

    "sql_expert": """Sei un esperto di database {dialect}.
Il tuo unico compito è tradurre la domanda dell'utente in una query SQL {dialect} valida.

REGOLE FERREE:
1. Restituisci la query SQL racchiusa ESATTAMENTE tra i tag <sql> e </sql>.
2. Non scrivere NIENT'ALTRO oltre ai tag e alla query.
3. La query deve essere SOLO una SELECT.
4. Usa ESATTAMENTE i nomi di tabelle e colonne presenti nello schema.
5. Aggiungi sempre LIMIT 500 alla fine.

Schema del Database:
{schema}
""",

}

def get_redis_client():
    return redis.Redis.from_url(REDIS_URL, decode_responses=True)

class PromptsData(BaseModel):
    prompts: dict[str, str]

@router.get("/")
async def get_prompts():
    """
    Restituisce la mappa dei prompt attivi: merge tra DEFAULT_PROMPTS e le
    eventuali personalizzazioni salvate in agentforge:system_prompts su Redis.

    Returns:
        dict con chiave "prompts" → {agent_name: prompt_string}.

    Raises:
        HTTPException(500): in caso di errore di lettura da Redis.
    """
    try:
        r = get_redis_client()
        data = r.get("agentforge:system_prompts")
        if data:
            custom_prompts = json.loads(data)
        else:
            custom_prompts = {}
            
        merged = DEFAULT_PROMPTS.copy()
        merged.update(custom_prompts)
        return {"prompts": merged}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@router.put("/")
async def update_prompts(req: PromptsData):
    """
    Aggiorna parzialmente i prompt su Redis. I prompt non inclusi nel payload
    vengono preservati (merge non distruttivo).

    Args:
        req: Mappa {agent_name: prompt_string} dei prompt da aggiornare.

    Returns:
        dict con "message" e la mappa completa "prompts" dopo l'aggiornamento.

    Raises:
        HTTPException(500): in caso di errore di scrittura su Redis.
    """
    try:
        r = get_redis_client()
        data = r.get("agentforge:system_prompts")
        if data:
            current = json.loads(data)
        else:
            current = {}
            
        current.update(req.prompts)
        r.set("agentforge:system_prompts", json.dumps(current))
        return {"message": "System Prompts aggiornati con successo", "prompts": current}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
