# <img src="../../frontend/assets/favicon.png" width="28" height="28" valign="middle"> Agente Python — Code Interpreter

![Python](https://img.shields.io/badge/python-3.11-blue.svg)
![Docker-in-Docker](https://img.shields.io/badge/sandbox-Docker--in--Docker-2496ED.svg)
![LangGraph](https://img.shields.io/badge/LangGraph-Actor--Critic-orange.svg)
![Porta](https://img.shields.io/badge/porta-8001-lightgrey.svg)

---

**Corso:** Laboratorio di Ingegneria Informatica  
**Laurea:** Ingegneria Informatica e Automatica  
**Università:** Sapienza Università di Roma  
**Docente:** Prof. Roberto Navigli  
**Anno Accademico:** 2025/2026

**Autore:** Daniele Compagnoni

---

## 1. Introduzione Generale

Il presente documento descrive il microservizio **Code Interpreter**, componente della piattaforma AgentForge dedicata all'esecuzione sicura di codice Python generato da un modello linguistico di grandi dimensioni (LLM). Il servizio è accessibile sulla porta **8001** e opera come worker specializzato all'interno del grafo di orchestrazione LangGraph, ricevendo le richieste dal nodo Supervisore del Gateway e restituendo i risultati elaborati al medesimo nodo per la formulazione della risposta finale all'utente.

L'agente consente la scrittura, l'esecuzione e la correzione automatica di codice Python mediante il solo utilizzo del linguaggio naturale in italiano. L'utente non è tenuto a conoscere la sintassi del linguaggio né a gestire direttamente l'ambiente di esecuzione: il sistema si occupa in modo autonomo della generazione del codice, della sua esecuzione in un ambiente sicuro e isolato, e della risoluzione di eventuali errori attraverso un ciclo di autocorrezione basato su un secondo agente critico (architettura **Actor-Critic**).

### Specifiche ad Alto Livello

| Proprietà | Valore |
|-----------|--------|
| Porta di ascolto | `8001` |
| Framework web | FastAPI |
| Modello di esecuzione | Docker-in-Docker (sandbox isolata) |
| Architettura agente | Actor-Critic (sotto-grafo LangGraph) |
| Persistenza dello stato | Redis DB 2, TTL 3 600 s |
| Linguaggio supportato | Python 3.11 |
| Output supportati | `stdout`, `stderr`, grafici Matplotlib (PNG in Base64) |

### Tipologie di Elaborazione Supportate

L'agente è in grado di trattare le seguenti categorie di richieste:

- **Calcolo e algoritmi**: implementazione di algoritmi, risoluzione di sistemi di equazioni, calcolo combinatorio, analisi della complessità temporale.
- **Visualizzazione grafica**: generazione di grafici Matplotlib catturati automaticamente anche in assenza di chiamate esplicite a `plt.savefig()`.
- **Calcolo simbolico e numerico**: derivate, integrali, sviluppi in serie, fattorizzazione e altre operazioni matematiche tramite librerie quali `sympy` e `numpy`.
- **Sessioni multi-turno con stato persistente**: le variabili definite in un turno restano disponibili nei turni successivi senza necessità di ridichiarazione, analogamente a un notebook interattivo.
- **Workflow multi-step integrato con Pandas Analysis**: quando l'agente di analisi tabellare elabora un file, i dati strutturati vengono iniettati come contesto iniziale per il Code Interpreter, consentendo elaborazioni avanzate sui risultati reali dell'analisi.

### Avvio del Servizio

Il microservizio viene avviato automaticamente al lancio dell'intera piattaforma con il comando:

```bash
cp .env.example .env
docker compose up -d --build
```

Per avviare il solo microservizio Code Interpreter:

```bash
docker compose up -d --build code_interpreter
```

Per consultare i log in tempo reale:

```bash
docker compose logs -f code_interpreter
```

---

## 2. Specifica Funzionale

### 2.1 Configurazione dei Parametri Runtime

I parametri operativi dell'agente sono configurabili a runtime tramite la Control Plane della piattaforma, senza necessità di riavvio dei container. I parametri principali sono i seguenti:

#### Parametri dell'Agente

| Parametro | Default | Descrizione |
|-----------|---------|-------------|
| `max_retries` | `3` | Numero massimo di tentativi del ciclo Actor-Critic prima di restituire l'errore |
| `timeout` | `60 s` | Timeout massimo per singola esecuzione nel container sandbox |
| `truncation` | `20 000 chars` | Limite massimo dell'output `stdout` restituito al Supervisore |

#### Parametri del Pool Sandbox

| Parametro | Default | Descrizione |
|-----------|---------|-------------|
| `pool_size` | `2` | Numero di container Docker pre-avviati nel warm pool |
| `sandbox_cpu_quota` | `0.5` | vCPU assegnate a ogni container sandbox |
| `sandbox_mem_limit` | `512m` | RAM massima per container sandbox |

Le modifiche ai parametri `pool_size`, `sandbox_cpu_quota` e `sandbox_mem_limit` vengono recepite entro 5 secondi senza riavvio.

### 2.2 Esempi di Utilizzo

Di seguito si riportano esempi rappresentativi delle principali funzionalità offerte dall'agente, corredati dai relativi screenshot dell'interfaccia.

#### Confronto tra Algoritmi di Ordinamento

Il sistema è in grado di implementare e confrontare algoritmi complessi, misurarne le prestazioni e produrre un'analisi comparativa. Nell'esempio seguente viene richiesto un confronto tra Merge Sort e Bubble Sort su 10 000 elementi.

<table>
  <tr>
    <td align="center">
      <img src="docs/02_01_prompt.png" width="50%" alt="Confronto Merge Sort e Bubble Sort"><br>
      <em>Confronto tra algoritmi di ordinamento su 10 000 elementi: il sistema genera il codice, lo esegue e restituisce i tempi misurati.</em>
    </td>
  </tr>
</table>

#### Generazione di Grafici Matematici

L'agente genera automaticamente visualizzazioni grafiche Matplotlib in risposta a richieste espresse in linguaggio naturale. I grafici vengono catturati e trasmessi al frontend senza che l'utente debba specificare istruzioni di salvataggio. È possibile richiedere la sovrapposizione di più curve sullo stesso piano cartesiano, specificando stile e colore per ciascuna.

<table>
  <tr>
    <td align="center">
      <img src="docs/02_02_prompt_grafico.png" width="72%" alt="Grafico della funzione sin(x) * e^(-x/10)"><br>
      <em>Tracciamento della curva y = sin(x) · e<sup>−x/10</sup> nell'intervallo [0, 4π]: il grafico viene generato, catturato e visualizzato in-chat.</em>
    </td>
  </tr>
</table>

È altresì possibile richiedere la visualizzazione congiunta di una funzione e della sua derivata su un unico grafico, specificando colori distinti per ciascuna curva.

<table>
  <tr>
    <td align="center">
      <img src="docs/02_04_prompt_grafico_02.png" width="72%" alt="Grafico di y=x^2 e della sua derivata y'=2x"><br>
      <em>Rappresentazione di y = x<sup>2</sup> (blu) e della sua derivata y' = 2x (rosso) sullo stesso piano: l'agente produce un grafico annotato con legenda e commento interpretativo.</em>
    </td>
  </tr>
</table>

#### Diagrammi di Bode per l'Analisi dei Sistemi

Il sistema supporta la generazione di diagrammi di Bode per l'analisi in frequenza di funzioni di trasferimento, un caso d'uso tipico dell'ingegneria dei sistemi di controllo e dell'elaborazione dei segnali. Partendo dalla definizione della funzione di trasferimento in linguaggio naturale, l'agente genera il codice Python necessario — impiegando librerie quali `scipy.signal` e `matplotlib` — e produce i diagrammi di modulo (in dB) e fase (in gradi) in funzione della frequenza.

<table>
  <tr>
    <td align="center">
      <img src="docs/02_05_bode.png" width="72%" alt="Diagramma di Bode di una funzione di trasferimento"><br>
      <em>Diagramma di Bode (modulo e fase) di una funzione di trasferimento generato tramite <code>scipy.signal</code>: l'agente interpreta la richiesta in linguaggio naturale, produce il codice e restituisce i due pannelli sovrapposti.</em>
    </td>
  </tr>
</table>

#### Calcolo Simbolico e Analitico

Tramite librerie di calcolo simbolico, il sistema è in grado di derivare, integrare e semplificare espressioni matematiche, restituendo il risultato in forma compatta e leggibile.

<table>
  <tr>
    <td align="center">
      <img src="docs/02_03_prompt_matematica.png" width="85%" alt="Calcolo della derivata di sin(x)*e^(-x/10)"><br>
      <em>Calcolo della derivata analitica di sin(x) · e<sup>−x/10</sup>: il risultato viene espresso in forma compatta con notazione matematica.</em>
    </td>
  </tr>
</table>

---

## 3. Architettura e Funzionamento

### 3.1 Struttura dei Sorgenti

```text
agents/code_interpreter/
├── src/
│   ├── main.py           # Server FastAPI; task background: cleanup e pool maintenance
│   ├── pool_manager.py   # WarmSandboxManager: ciclo di vita del pool, esecuzione, sicurezza
│   ├── io_components.py  # Validazione input, troncatura smart, codifica figure Base64
│   ├── state_manager.py  # Persistenza stato sessione su Redis (hydration/dehydration)
│   └── config.py         # Valori di default da variabili d'ambiente
├── docs/                 # Screenshot e materiale documentativo
├── Dockerfile            # Immagine del microservizio
└── requirements.txt      # Dipendenze Python
```

### 3.2 Sotto-grafo Actor-Critic

Il comportamento dell'agente è modellato come un sotto-grafo LangGraph articolato in tre nodi: un generatore di codice (**coder**), un esecutore deterministico (**executor**) e un agente critico (**critic**) che interviene in caso di errore di esecuzione.

```mermaid
graph LR
    START([START]) --> coder["coder\nGenera il codice Python\ntemperatura 0.1"]
    coder --> executor["executor\nEsegue nel container sandbox\nnessun LLM"]
    executor -->|exit code 0| END([END])
    executor -->|exit code ≠ 0| critic["critic\nAnalizza il traceback\ntemperatura 0.3"]
    critic -->|critic_rules| coder
```

| Nodo | Ruolo | Note |
|------|-------|------|
| `coder` | Genera il codice Python a partire dalla richiesta dell'utente | Ruolo LLM `coder`, temperatura 0.1 |
| `executor` | Esegue il codice nella sandbox; cattura `stdout`, `stderr` e figure | Nessun LLM coinvolto |
| `critic` | Analizza il traceback e produce regole di correzione per il `coder` | Ruolo LLM `coder`, temperatura 0.3 |

Il ciclo termina al verificarsi di almeno una delle seguenti condizioni (**circuit breaker a doppia soglia**):

- `retry_count >= max_retries`
- `total_elapsed_seconds > timeout × max_retries × 1.5` (guardia sul tempo cumulativo)

### 3.3 WarmSandboxManager — Pool di Container Pre-avviati

L'avvio di un container Docker a freddo introduce una latenza non trascurabile. Il componente `WarmSandboxManager` (in `pool_manager.py`) mantiene un pool di container dormienti già inizializzati, pronti a ricevere codice senza tempi di startup. Il ciclo di vita di ogni esecuzione si articola nelle seguenti fasi:

```mermaid
graph LR
    P["Warm Pool\n(container dormienti)"] -->|estrai| E["Esecuzione\ncodice utente"]
    E -->|distruggi| D["Container eliminato\nforce=True"]
    D -->|avvia nuovo| P
```

1. Un container viene estratto dal pool (o creato on-demand se il pool è esaurito).
2. Il codice viene iniettato tramite pipeline `base64 | base64 -d > script.py`.
3. Il wrapper viene eseguito con hard timeout: `timeout -k 1s $SECONDS python wrapper.py`.
4. Il container viene distrutto (`force=True`) dopo l'esecuzione.
5. Un nuovo container viene avviato in background per ripristinare la dimensione target del pool.

### 3.4 Persistenza dello Stato di Sessione

La persistenza tra i turni è implementata tramite un meccanismo di **hydration/dehydration** su Redis DB 2 (TTL 3 600 s), gestito dal modulo `state_manager.py`. Il wrapper Python esegue le seguenti fasi in sequenza:

```python
# 1. Hydration — ripristino delle variabili dal turno precedente
global_env = pickle.loads(base64.b64decode(previous_state_b64))

# 2. Esecuzione del codice utente nello spazio dei nomi ripristinato
exec(compile(code, '/tmp/workspace/script.py', 'exec'), global_env)

# 3. Cattura automatica delle figure Matplotlib
for fig_num in plt.get_fignums():
    plt.figure(fig_num).savefig(f'/tmp/workspace/figure_{fig_num}.png')

# 4. Dehydration — serializzazione delle sole variabili picklable
safe_env = {k: v for k, v in global_env.items() if picklable(v)}
pickle.dump(safe_env, open('/tmp/workspace/state.pkl', 'wb'))
```

### 3.5 Vincoli di Sicurezza del Container Sandbox

Ogni container di esecuzione è configurato con i seguenti vincoli di sicurezza, non modificabili a runtime:

| Vincolo | Configurazione |
|---------|---------------|
| Rete | `network_disabled=True` — nessun accesso a internet |
| Filesystem | `read_only=True` + `tmpfs` su `/tmp/workspace` (100 MB, nosuid, nodev) |
| Limite processi | `pids_limit=64` |
| CPU | Configurabile (`nano_cpus`, default 0.5 vCPU) |
| Memoria | Configurabile (`mem_limit`, default 512 MB) |
| Syscall | Profilo Seccomp personalizzato (`sandbox/seccomp_profile.json`) |
| Privilegi | `no-new-privileges:true` |
| Hard timeout | `timeout -k 1s $SECONDS` — SIGTERM seguito da SIGKILL |

### 3.6 Troncatura Intelligente dell'Output

Il modulo `io_components.py` implementa tre strategie di troncatura specializzate per prevenire il context overflow del modello linguistico:

| Stream | Limite | Strategia |
|--------|--------|-----------|
| `stdout` | 20 000 chars (configurabile) | `_middle_cut`: tronca al centro preservando inizio e fine |
| `stderr` | 10 000 chars | `_smart_truncate_stderr`: mantiene i primi 5 e gli ultimi 10 frame del traceback |
| Figure | Max 5 per esecuzione | Codifica PNG in Base64 |

La funzione `_compress_repeating_chars` interviene preventivamente sostituendo sequenze di 50 o più caratteri identici con il marcatore `[REPEATED CHARACTER]`, neutralizzando output prodotti da cicli di stampa infiniti prima che raggiungano i limiti di troncatura.

### 3.7 Codici di Stato dell'Esecuzione

| Stato | Condizione |
|-------|------------|
| `SUCCESS` | Exit code 0 |
| `ERROR` | Exit code diverso da 0 o eccezione Python non gestita |
| `TIMEOUT` | Exit code 124 (SIGTERM) o 137 (SIGKILL) |
| `CRITICAL_ERROR` | Impossibilità di avviare il container sandbox |

### 3.8 API REST

#### `POST /run`

Endpoint principale per l'esecuzione del codice. Riceve la richiesta dal Gateway e restituisce il risultato dell'elaborazione.

```json
{
  "session_id": "uuid-di-sessione",
  "question": "Calcola la radice quadrata di 144",
  "parameters": {
    "code": "import math\nprint(math.sqrt(144))",
    "truncation": 4000
  },
  "file_ids": []
}
```

Risposta in caso di successo:

```json
{
  "agent_name": "code_interpreter",
  "status": "success",
  "result": {
    "stdout": "12.0",
    "stderr": "",
    "figures": [],
    "return_value": null
  },
  "error_message": null,
  "metadata": {}
}
```

#### `GET /pool_status`

Restituisce lo stato in tempo reale del warm pool: container pronti, dimensione target e metriche CPU/RAM per container. Questo endpoint viene aggregato dal Gateway nell'endpoint `/api/system/metrics` esposto dalla Control Plane.

```json
{
  "ready": 2,
  "total": 2,
  "containers": [
    {"id": "abc123...", "cpu_percent": 0.0, "memory_mb": 12.4},
    {"id": "def456...", "cpu_percent": 0.0, "memory_mb": 11.8}
  ]
}
```

#### `GET /health`

Liveness probe — restituisce `{"status": "ok"}`.

---

*Componente di AgentForge — Sapienza Università di Roma, A.A. 2025/2026*  
*Laboratorio di Ingegneria Informatica · Ingegneria Informatica e Automatica*  
*Docente: Prof. Roberto Navigli*

**Autore:** Daniele Compagnoni
