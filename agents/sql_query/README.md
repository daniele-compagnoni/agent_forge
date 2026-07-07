# <img src="../../frontend/assets/favicon.png" width="32" height="32" valign="middle"> Agente SQL — Query in Linguaggio Naturale

![Python](https://img.shields.io/badge/python-3.11-blue.svg)
![Multi-DB](https://img.shields.io/badge/database-PostgreSQL%20%7C%20MySQL%20%7C%20SQLite%20%7C%20Supabase-blue.svg)
![LangGraph](https://img.shields.io/badge/LangGraph-Worker-orange.svg)
![Porta](https://img.shields.io/badge/porta-8003-lightgrey.svg)

---

**Corso:** Laboratorio di Ingegneria Informatica  
**Laurea:** Ingegneria Informatica e Automatica  
**Università:** Sapienza Università di Roma  
**Docente:** Prof. Roberto Navigli  
**Anno Accademico:** 2025/2026

**Autore:** Salvatore Iavarone

---

## 1. Descrizione Generale

Il presente componente realizza un agente specializzato per l'interrogazione di basi di dati relazionali mediante linguaggio naturale in italiano. L'agente è integrato nella piattaforma AgentForge come microservizio worker, esposto sulla porta 8003, ed è invocato dal Supervisore LangGraph ogni qualvolta venga rilevato un database configurato nella sessione corrente.

Il sistema consente all'utente di formulare domande in linguaggio naturale — senza conoscenza alcuna della sintassi SQL — e ricevere in risposta i risultati estratti dal database. Prima di procedere all'esecuzione, l'agente presenta all'utente la query generata e attende conferma esplicita: nessun dato viene letto né modificato senza approvazione. L'operatività è rigorosamente limitata a operazioni di lettura (*read-only*): qualsiasi tentativo di eseguire comandi di modifica o distruzione è bloccato a livello di sistema, indipendentemente dalla formulazione della richiesta.

### Database supportati

| Database | Tipo | Driver |
|----------|------|--------|
| PostgreSQL | SQL relazionale | `psycopg2` | 
| Supabase | SQL relazionale (cloud) | `psycopg2` + NullPool |
| MySQL / MariaDB | SQL relazionale | `pymysql` |
| SQLite | SQL relazionale (locale) | SQLite3 nativo |
### Avvio

L'agente è avviato automaticamente insieme all'intera piattaforma tramite il comando di bootstrap del progetto principale:

```bash
cp .env.example .env
docker compose up -d --build
```

Non sono richieste configurazioni aggiuntive: il modello linguistico utilizzato è quello configurato per il ruolo `sql` tramite la Control Plane di AgentForge.

### Livelli di sicurezza

L'agente implementa tre livelli di protezione indipendenti e non aggirabili:

**1 — Validazione sintattica read-only.**  
Ogni query generata viene analizzata prima dell'esecuzione. Se contiene istruzioni DML o DDL (`INSERT`, `UPDATE`, `DELETE`, `DROP`, `ALTER`, `TRUNCATE`, `CREATE`, `MERGE`, `GRANT`, `REVOKE` e altre), viene bloccata immediatamente con messaggio di errore. La verifica opera su testo normalizzato, privo di commenti SQL, per resistere a tecniche di offuscamento.

**2 — Conferma Human-in-the-Loop.**  
La query generata viene presentata all'utente nella chat prima di qualsiasi accesso al database. L'esecuzione avviene solo in risposta a conferma esplicita. L'utente può richiedere modifiche alla query senza vincoli.

**3 — Credenziali zero-knowledge.**  
Host, porta, nome utente e password non vengono mai salvati nel backend. Le credenziali sono trasmesse dal frontend per ogni sessione tramite `Session Storage` del browser e scartate al termine: nessun file di configurazione né variabile d'ambiente le contiene. La connessione al database viene aperta, la query eseguita e la connessione chiusa nell'arco della singola richiesta, senza pool persistente.

**Limite righe:** l'estrattore applica sempre `LIMIT 500` — imposto sia nel prompt di sistema sia a livello di driver — per prevenire estrazioni massive indipendentemente dalla formulazione della domanda.

---

## 2. Specifica Funzionale

### Configurazione del database

La connessione al database si configura dall'interfaccia web, nella sezione **Workspace → Configura Database** della sidebar. Il pannello modale consente di selezionare il tipo di database e inserire le credenziali, che vengono mantenute esclusivamente in `Session Storage` del browser per la durata della sessione.

<table>
  <tr>
    <td align="center"><img src="docs/04_03_impostazione_database.png" width="65%" alt="Voce Configura Database nella sidebar"><br><em>Accesso alla configurazione dalla sidebar</em></td>
    <td align="center"><img src="docs/04_04_pannello_database.png" width="70%" alt="Pannello di configurazione del database"><br><em>Pannello di configurazione delle credenziali</em></td>
  </tr>
</table>

Una volta salvata la configurazione, il Supervisore instraderà automaticamente ogni messaggio della sessione verso l'agente SQL. Il tipo di database attivo viene indicato nella sidebar con un indicatore colorato (es. *DB: postgresql*).

### Esempi di interrogazione

Di seguito sono riportati due esempi rappresentativi del flusso di interazione. Nella prima schermata l'utente richiede l'elenco delle tabelle presenti nel database; nella seconda chiede il totale delle unità vendute per articolo tramite una query di aggregazione multi-tabella.

<table>
  <tr>
    <td align="center"><img src="docs/04_01_query.png" width="100%" alt="Interrogazione: elenco tabelle del database"><br><em>Query: elenco delle tabelle disponibili</em></td>
    <td align="center"><img src="docs/04_02_query.png" width="100%" alt="Interrogazione: totale unità vendute per articolo"><br><em>Query: totale unità vendute per articolo (aggregazione JOIN)</em></td>
  </tr>
</table>

### Flusso Human-in-the-Loop

Il ciclo di esecuzione si articola in due fasi distinte, corrispondenti a due chiamate HTTP separate verso l'endpoint `/run`:

**Fase 1 — Generazione (`action: generate`):** l'agente legge lo schema del database, genera la query tramite l'LLM e la valida. Se la validazione ha esito positivo, la query viene restituita all'utente per visione e conferma. In caso di errore di validazione, il sistema ritenta automaticamente fino a `MAX_RETRIES` volte (default: 3), passando all'LLM il messaggio di errore precedente come contesto correttivo.

**Fase 2 — Esecuzione (`action: execute`):** l'utente risponde con conferma (es. *"sì"*, *"esegui"*, *"ok"*); il Supervisore reinvia la query già validata al worker, che la esegue e restituisce i risultati in formato tabellare Markdown.

Esempi di richieste supportate:

> *"Quanti utenti si sono registrati nell'ultimo mese?"*  
> *"Elenca i prodotti con stock inferiore a 10, ordinati per categoria"*  
> *"Che tabelle ci sono nel database?"*  
> *"I 5 ordini con importo più alto dell'anno scorso"*

---

## 3. Architettura e Funzionamento

### Flusso interno dell'agente

```mermaid
graph TD
    A[Richiesta utente in linguaggio naturale] --> B["Introspezione schema\nSQLAlchemy inspector + INFORMATION_SCHEMA fallback"]
    B --> C["Generazione query SQL\nLLM con dialetto e schema reali"]
    C --> D{"Validazione read-only\nFORBIDDEN_SQL_PATTERNS"}
    D -->|Pattern DML/DDL rilevato| E["Retry con contesto correttivo\n(fino a MAX_RETRIES)"]
    E --> C
    D -->|Query sicura| F["Anteprima query all'utente\n(Fase 1 completata — attesa conferma)"]
    F -->|Richiesta modifica| A
    F -->|Conferma utente| G["Esecuzione query\nLIMIT 500 risultati — fetchmany(500)"]
    G -->|Errore SQL runtime| H["Messaggio di errore all'utente"]
    G -->|Successo| I["Formattazione risultati\ntabulate — tabella Markdown + riepilogo righe"]
```

### Struttura dei sorgenti

| File | Responsabilità |
|------|---------------|
| `src/main.py` | Entry point FastAPI; routing per `db_type`; orchestrazione delle due fasi generate/execute |
| `src/db_connector.py` | Costruzione connection string SQLAlchemy; introspezione schema; esecuzione query con limite 500 righe |
| `src/llm_client.py` | Prompt specializzato per dialetto SQL; estrazione query dal tag `<sql>…</sql>`; lettura configurazione da Redis |
| `src/query_validator.py` | Validazione sintattica read-only; normalizzazione testo (rimozione commenti); verifica `FORBIDDEN_SQL_PATTERNS` |

### Introspezione automatica dello schema

All'avvio di ogni richiesta, l'agente legge lo schema reale del database tramite `SQLAlchemy inspector`. Per PostgreSQL e Supabase è implementato un meccanismo di fallback su `INFORMATION_SCHEMA` per gestire la compatibilità con il session pooler di PgBouncer, che può rendere temporaneamente indisponibile l'inspector standard. Lo schema estratto — nella forma `TABLE nome (colonna tipo, …)` — viene iniettato nel prompt di sistema, impedendo all'LLM di inventare nomi di tabelle o colonne non esistenti.

### Gestione delle credenziali e connessione

Le credenziali vengono ricevute dal frontend a ogni richiesta nel campo `parameters` dell'`AgentInput`. Per Supabase la connessione utilizza `NullPool` (necessario per la compatibilità con PgBouncer in modalità session); per gli altri database viene utilizzato `pool_pre_ping=True` per rilevare connessioni interrotte. Il hostname `localhost` e `127.0.0.1` vengono automaticamente rimappati a `host.docker.internal` per consentire la connessione a database in esecuzione sull'host della macchina dal container Docker dell'agente.

### Client LLM e configurazione del modello

Il client LLM è istanziato tramite `get_llm_client_for_role("sql")` dalla factory centralizzata di AgentForge. Questa astrazione rende l'agente indipendente dal provider: è possibile configurare per il ruolo `sql` qualsiasi modello supportato (OpenAI, OpenRouter, Anthropic o endpoint personalizzato) tramite la Control Plane, senza modificare il codice. I prompt di sistema sono configurabili a runtime tramite la chiave `agentforge:system_prompts` in Redis, con fallback sui valori predefiniti in caso di errore di lettura.

### Validazione — pattern bloccati

```python
FORBIDDEN_SQL_PATTERNS = [
    r'\bINSERT\b', r'\bUPDATE\b', r'\bDELETE\b', r'\bDROP\b',
    r'\bTRUNCATE\b', r'\bALTER\b', r'\bCREATE\b', r'\bREPLACE\b',
    r'\bMERGE\b', r'\bEXEC\b', r'\bEXECUTE\b', r'\bGRANT\b',
    r'\bREVOKE\b', r'\bLOAD\b', r'\bINTO OUTFILE\b', r'\bINTO DUMPFILE\b',
]
```

La verifica è case-insensitive e opera sul testo normalizzato (privo di commenti `--` e `/* */`) per resistere a tecniche di iniezione via commenti. La query deve inoltre iniziare obbligatoriamente con `SELECT` o `WITH`; qualsiasi altro statement iniziale produce rifiuto immediato.

---

*Componente di AgentForge — Sapienza Università di Roma, A.A. 2025/2026*  
*Laboratorio di Ingegneria Informatica · Ingegneria Informatica e Automatica*  
*Docente: Prof. Roberto Navigli*

**Autore:** Salvatore Iavarone
