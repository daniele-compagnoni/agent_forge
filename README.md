# <img src="frontend/assets/favicon.png" width="32" height="32" valign="middle"> AgentForge

![Python](https://img.shields.io/badge/python-3.11-blue.svg)
![Docker](https://img.shields.io/badge/avvio-Docker-2496ED.svg)
![LangGraph](https://img.shields.io/badge/LangGraph-Supervisor--Workers-orange.svg)
![LLM](https://img.shields.io/badge/LLM-Provider--Agnostic-purple.svg)

---

**Corso:** Laboratorio di Ingegneria Informatica  
**Laurea:** Ingegneria Informatica e Automatica  
**Università:** Sapienza Università di Roma  
**Docente:** Prof. Roberto Navigli  
**Anno Accademico:** 2025/2026

**Autori:** Daniele Compagnoni · Michele Pio Forlani · Salvatore Iavarone

---

## 1. Descrizione Generale

AgentForge è una piattaforma di orchestrazione multi-agente per l'analisi dati e l'esecuzione di codice in linguaggio naturale. Il progetto si propone di rendere accessibili operazioni di natura tecnica complessa — analisi di dataset strutturati, esecuzione di codice Python, interrogazione di basi dati relazionali — attraverso una singola interfaccia web in lingua italiana, senza richiedere conoscenze specifiche di programmazione o di sintassi SQL da parte dell'utente finale.

Il sistema è progettato per operare interamente in locale: nessun dato viene trasmesso a servizi esterni salvo configurazione esplicita, e nessuna API cloud è necessaria per il funzionamento di base. L'intero stack è avviabile tramite un singolo comando Docker.

L'architettura si articola in un **Gateway FastAPI** come punto di ingresso, un **grafo LangGraph** con nodo Supervisore per l'orchestrazione della logica di routing, e tre **microservizi worker** specializzati, ciascuno dedicato a una specifica tipologia di elaborazione. La comunicazione con il frontend avviene tramite Server-Sent Events (SSE), che consentono lo streaming incrementale della risposta e la trasmissione di eventi intermedi in tempo reale.

### Avvio

```bash
cp .env.example .env
docker compose up -d --build
```

L'interfaccia è disponibile su `http://localhost:8000`.

---

## 2. Funzionalità e Interfaccia

### Agenti Disponibili

**Analisi Dati Tabellari — Pandas Analysis (porta 8002)**  
L'agente elabora file in formato CSV, Excel e JSON. Il sistema classifica automaticamente l'intenzione dell'utente tra 9 categorie tipizzate, valida i nomi delle colonne effettive del dataset mediante corrispondenza fuzzy e produce statistiche descrittive, tabelle aggregate e visualizzazioni grafiche. I dati grezzi non vengono mai trasmessi al modello linguistico.

**Interprete Python — Code Interpreter (porta 8001)**  
L'agente esegue codice Python arbitrario all'interno di un container Docker isolato, attraverso un ciclo Actor-Critic: in presenza di errori di esecuzione, un secondo agente analizza il traceback e propone correzioni in modo automatico. Lo stato delle variabili è persistente tra i messaggi della stessa sessione, consentendo elaborazioni incrementali in più turni.

**Query SQL in Linguaggio Naturale — SQL Query (porta 8003)**  
L'agente consente l'interrogazione di database PostgreSQL, Supabase, MySQL e SQLite mediante richieste in linguaggio naturale. Il sistema genera la query SQL, la presenta all'utente prima dell'esecuzione e richiede conferma esplicita. Nessun comando distruttivo (DROP, DELETE, TRUNCATE, UPDATE) può essere eseguito senza approvazione da parte dell'utente.

### Interfaccia della Piattaforma

L'interfaccia, realizzata in Vanilla JS con Web Components e priva di framework esterni, è accessibile tramite browser all'indirizzo `http://localhost:8000`. Essa consente la configurazione del provider LLM, il caricamento di file, la connessione a database e il monitoraggio delle metriche di sistema in tempo reale. Tutte le impostazioni principali sono modificabili a runtime senza necessità di riavvio dei container.

#### Configurazione API e Pannello di Controllo

<table>
  <tr>
    <td align="center"><img src="docs/01_01_api_choice.png" width="75%" alt="Selezione del provider LLM"><br><em>Selezione del provider LLM</em></td>
    <td align="center"><img src="docs/01_02_api_panel.png" width="50%" alt="Configurazione parametri API"><br><em>Configurazione parametri API</em></td>
  </tr>
</table>

#### Configurazione per Ruolo, Tuning e Telemetria

<table>
  <tr>
    <td align="center"><img src="docs/01_03_role_panel.png" alt="Override modello per ruolo"><br><em>Override modello per ruolo</em></td>
    <td align="center"><img src="docs/01_04_tuning.png" alt="Parametri di tuning"><br><em>Parametri di tuning del modello</em></td>
    <td align="center"><img src="docs/01_05_telemetria.png" alt="Telemetria di sistema"><br><em>Telemetria di sistema in tempo reale</em></td>
  </tr>
</table>

---

## 3. Struttura e Architettura

### Struttura del Progetto

```text
.
├── core/
│   ├── llm/              # Factory LLM, configurazione per-ruolo, system prompt
│   ├── models/           # Schema Pydantic condivisi (AgentInput, AgentOutput)
│   └── orchestrator/     # Grafo LangGraph, supervisore, wrapper agenti, AgentState
├── gateway/              # FastAPI: SSE, upload file, telemetria, Control Plane
├── agents/
│   ├── code_interpreter/ # Actor-Critic + WarmSandboxManager (Docker-in-Docker)
│   ├── pandas_analysis/  # Pipeline Template-Driven (9 intent, fuzzy validation)
│   └── sql_query/        # Text-to-SQL con conferma Human-in-the-Loop
├── frontend/             # Vanilla JS + Web Components
├── sandbox/              # Dockerfile.sandbox + seccomp_profile.json
└── test/                 # Suite di test organizzata per fasi
```

### Architettura Centrale

La piattaforma è strutturata su tre livelli principali:

- **Gateway** (FastAPI, porta 8000): punto di ingresso del sistema. Gestisce le connessioni frontend via SSE, il caricamento dei file e le API della Control Plane. Avvia e coordina il grafo LangGraph.
- **Supervisore** (nodo centrale del grafo): nella fase di *routing* seleziona automaticamente il worker appropriato invocando il tool `route_to_agent`; nella fase di *finalizing* produce la risposta definitiva in italiano a partire dal summary del worker.
- **Worker** (microservizi specializzati): elaborano la richiesta dell'utente in modo indipendente e restituiscono un summary strutturato al Supervisore.

#### Flusso di una Richiesta

```mermaid
graph TD
    U[Utente] -->|prompt + file opzionali| FE[Frontend SPA]
    FE -->|GET /stream SSE| GW["Gateway FastAPI :8000"]
    GW --> LG[LangGraph app_graph.astream]
    LG --> SUP1["Supervisor — ROUTING\nroute_to_agent()"]
    SUP1 --> PI["Python Interpreter :8001\nActor-Critic + Sandbox"]
    SUP1 --> PA["Pandas Analysis :8002\nTemplate-Driven 9 intent"]
    SUP1 --> SQL["SQL Query :8003\nText-to-SQL + HitL"]
    PI --> SUP2["Supervisor — FINALIZING\nrisposta in italiano"]
    PA --> SUP2
    SQL --> SUP2
    SUP2 -->|token stream| GW
    GW -->|eventi SSE| FE
```

#### Logica di Routing

Il Supervisore seleziona automaticamente l'agente in base al contesto di sessione corrente, con la seguente priorità:

1. **Database configurato in sessione** → `sql_query_agent`
2. **File caricato in sessione** → `pandas_analysis_agent`
3. **Nessun file né database** → `python_interpreter_agent`
4. **Risposta testuale pura** → `FINISH` (saluti, domande teoriche, spiegazioni)

Il Supervisore supporta workflow multi-step: è possibile delegare in sequenza a più agenti nel medesimo turno, trasmettendo l'output strutturato di un worker come input al successivo (ad esempio: analisi del dataset con Pandas seguita da elaborazioni avanzate con l'interprete Python).

#### Stato Condiviso del Grafo — `AgentState`

| Campo | Tipo | Descrizione |
|-------|------|-------------|
| `messages` | `list[BaseMessage]` | Cronologia della conversazione |
| `next_agent` | `str` | Decisione di routing del Supervisore |
| `file_ids` | `list[str]` | Identificatori dei file caricati, qualificati con `session_id` |
| `db_config` | `dict` | Credenziali del database, iniettate dal frontend a runtime |
| `runtime_config` | `dict` | Parametri per-agente dalla Control Plane |
| `session_id` | `str` | UUID di sessione — isola upload e stato sandbox |
| `agent_output` | `str` | Summary Markdown del worker (≤ 3 500 caratteri) |
| `agent_output_data` | `dict` | Dati strutturati per workflow multi-step |
| `figures` | `list` | Grafici PNG in Base64 prodotti dai worker |
| `completed_agents` | `list[str]` | Worker eseguiti nel turno corrente |
| `max_agent_calls` | `int` | Limite anti-loop (default: 3) |

---

*Sapienza Università di Roma — A.A. 2025/2026*  
*Laboratorio di Ingegneria Informatica · Ingegneria Informatica e Automatica*  
*Docente: Prof. Roberto Navigli*

**Autori:** Daniele Compagnoni · Michele Pio Forlani · Salvatore Iavarone
