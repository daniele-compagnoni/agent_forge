# Agente di Analisi Dataset — Pandas Analysis

![Python](https://img.shields.io/badge/python-3.11-blue.svg)
![Pandas](https://img.shields.io/badge/pandas-2.x-green.svg)
![LangGraph](https://img.shields.io/badge/LangGraph-Worker-orange.svg)
![Porta](https://img.shields.io/badge/porta-8002-lightgrey.svg)

---

**Corso:** Laboratorio di Ingegneria Informatica  
**Laurea:** Ingegneria Informatica e Automatica  
**Università:** Sapienza Università di Roma  
**Docente:** Prof. Roberto Navigli  
**Anno Accademico:** 2025/2026

**Autore:** Michele Pio Forlani

---

## 1. Introduzione Generale

Il presente componente costituisce il microservizio worker dedicato all'analisi di dataset tabellari all'interno della piattaforma AgentForge. L'agente espone un endpoint FastAPI sulla porta 8002 ed è invocato dal nodo Supervisore del grafo LangGraph ogni qualvolta sia presente un file strutturato nella sessione corrente.

L'obiettivo del componente è rendere accessibile l'analisi esplorativa di dati strutturati — statistiche descrittive, aggregazioni, filtraggio, visualizzazioni — mediante richieste in lingua italiana in linguaggio naturale, senza richiedere alcuna conoscenza di programmazione da parte dell'utente finale. Il sistema è progettato per operare interamente in locale, senza trasmissione di dati grezzi a servizi esterni.

### Approccio Template-Driven

La caratteristica distintiva dell'agente rispetto ad approcci basati sulla generazione libera di codice è l'adozione di una pipeline **template-driven**. Il modello linguistico non genera codice Pandas arbitrario: si limita a classificare l'intenzione dell'utente ed estrarre i parametri rilevanti in formato JSON strutturato. Il codice eseguibile viene prodotto esclusivamente a partire da template Python pre-verificati, con i parametri validati sulle colonne reali del dataset mediante fuzzy matching.

Questo approccio elimina alla radice le due principali fonti di errore degli LLM sulla manipolazione di dati: l'allucinazione di nomi di colonne inesistenti e la generazione di codice non deterministico o deprecated.

### Formati di Input Supportati

| Formato | Estensione | Note |
|---------|-----------|------|
| CSV | `.csv` | Separatore rilevato automaticamente |
| TSV | `.tsv` | `sep='\t'` |
| JSON | `.json` | `pd.read_json` |
| Excel (legacy) | `.xls` | Engine `xlrd` |
| Excel (moderno) | `.xlsx` | Engine `openpyxl` |

In caso di mismatch tra estensione dichiarata e contenuto effettivo, vengono tentati in cascata tutti i parser disponibili.

### Parametri Configurabili a Runtime

I seguenti parametri sono modificabili dalla Control Plane della piattaforma senza necessità di riavvio del container:

| Parametro | Default | Descrizione |
|-----------|---------|-------------|
| `truncation` | `100` | Numero massimo di righe restituite nei risultati tabellari |
| `strict_mode` | `false` | Se `true`, fail-fast al primo errore di validazione (max 1 retry) |

| Variabile d'ambiente | Default | Descrizione |
|---------------------|---------|-------------|
| `PANDAS_MAX_PROFILE_COLUMNS` | `50` | Numero massimo di colonne incluse nel profilo del dataset |

---

## 2. Specifica Funzionale

### Avvio e Caricamento del Dataset

L'attivazione dell'agente avviene tramite il pannello laterale dell'interfaccia AgentForge. Nella sezione **Workspace** è possibile caricare uno o più file nei formati supportati. Il file attivo — selezionato tramite il toggle — viene associato alla sessione corrente e trasmesso automaticamente all'agente ad ogni richiesta.

<table>
  <tr>
    <td align="center" width="35%">
      <img src="docs/03_04_caricamento_file.png" width="60%" alt="Pannello Workspace per il caricamento del file"><br>
      <em>Pannello Workspace: caricamento e selezione del file attivo</em>
    </td>
    <td align="center" width="65%">
      <img src="docs/03_05_schermata_file.png" width="90%" alt="Finestra di selezione file dal filesystem"><br>
      <em>Finestra di selezione file dal filesystem locale</em>
    </td>
  </tr>
</table>

Una volta caricato il file, è sufficiente formulare la richiesta nella casella di testo in lingua italiana. Il sistema provvede autonomamente alla classificazione dell'intento e alla produzione del risultato.

---

### Intent Supportati

L'agente riconosce nove categorie tipizzate di analisi, denominate *intent*.

#### SUMMARY — Statistiche Generali

Rappresenta il punto di partenza per l'esplorazione di un dataset sconosciuto. Vengono restituiti conteggio, media, deviazione standard, valori minimi e massimi, quartili per le colonne numeriche, e frequenza dei valori per le colonne categoriali.

Esempi di prompt:
- *"Descrivimi il dataset"*
- *"Quante righe e colonne ha? Quali sono i tipi di dato?"*
- *"Fammi un'analisi esplorativa del file"*

<table>
  <tr>
    <td align="center">
      <img src="docs/03_01_summary.png" width="80%" alt="Risultato intent SUMMARY — statistiche del dataset"><br>
      <em>Risultato dell'intent SUMMARY: tabella descrittiva con conteggio, valori unici, frequenze e medie</em>
    </td>
  </tr>
</table>

---

#### AGGREGATE — Raggruppamento e Aggregazione

Raggruppa le righe per una colonna categoriale e calcola una funzione aggregata (somma, media, conteggio, min, max) su una colonna numerica. Il risultato è corredato automaticamente da un grafico a barre verticali.

Esempi di prompt:
- *"Calcola la media delle vendite per ogni regione"*
- *"Totale del fatturato per categoria prodotto"*
- *"Quanti ordini ha fatto ogni cliente?"*

<table>
  <tr>
    <td align="center">
      <img src="docs/03_03_aggregazione.png" width="80%" alt="Risultato intent AGGREGATE — tabella e grafico a barre"><br>
      <em>Risultato dell'intent AGGREGATE: tabella aggregata per regione e grafico a barre generato automaticamente</em>
    </td>
  </tr>
</table>

---

#### TREND — Andamento Temporale

Aggrega una metrica numerica per colonna data o timestamp e produce una visualizzazione dell'andamento nel tempo. Il parsing datetime viene gestito automaticamente dall'agente.

Esempi di prompt:
- *"Andamento delle vendite nel tempo, colonna data_ordine"*
- *"Come varia il fatturato mese per mese?"*
- *"Visualizza il ricavo settimanale"*

<table>
  <tr>
    <td align="center">
      <img src="docs/03_02_graph.png" width="75%" alt="Risultato intent TREND — grafico a linea temporale"><br>
      <em>Risultato dell'intent TREND: tabella dei valori temporali e grafico a linea (Total Revenue nel tempo)</em>
    </td>
  </tr>
</table>

---

#### FILTER — Filtraggio Righe

Seleziona le righe che soddisfano una condizione. Sono supportati nove operatori: `==`, `!=`, `>`, `<`, `>=`, `<=`, `contains`, `startswith`, `endswith`. Gli alias in lingua italiana (es. *"contiene"*, *"maggiore"*, *"uguale"*) vengono normalizzati automaticamente.

Esempi di prompt:
- *"Mostrami solo le righe dove prezzo è maggiore di 100"*
- *"Clienti che vivono a Milano"*
- *"Ordini il cui nome prodotto contiene la parola 'Pro'"*

---

#### DISTRIBUTION — Distribuzione di Frequenza

Calcola l'istogramma di una colonna numerica continua tramite `np.histogram()`. Adatto a colonne come stipendi, età, prezzi o punteggi.

Esempi di prompt:
- *"Distribuzione degli stipendi"*
- *"Come sono distribuiti i prezzi dei prodotti?"*
- *"Mostrami la distribuzione del punteggio con 30 bin"*

---

#### CORRELATION — Matrice di Correlazione

Calcola la matrice di correlazione di Pearson tra le colonne numeriche selezionate.

Esempi di prompt:
- *"Correlazione tra prezzo e vendite"*
- *"Matrice di correlazione tra altezza, peso e BMI"*

---

#### SORT — Ordinamento

Ordina il dataset per una colonna specificata in senso crescente o decrescente. Vengono restituite fino a 500 righe.

Esempi di prompt:
- *"Ordina per data dalla più recente alla più vecchia"*
- *"Prodotti dal prezzo più alto al più basso"*

---

#### TOP_N — Classifica per Categoria

Identifica gli N elementi con il valore più alto (o più basso) di una colonna numerica, raggruppati per colonna categoriale. Produce un grafico a barre orizzontale.

Esempi di prompt:
- *"I 5 prodotti più venduti per quantità"*
- *"Le 10 regioni con il maggior fatturato"*
- *"Top 3 clienti per importo ordinato"*

---

#### Multi-Intent — Richieste Composte

L'agente riconosce automaticamente richieste che combinano due intent in sequenza. Il caso più comune è FILTER + AGGREGATE: il DataFrame filtrato e il suo profilo vengono aggiornati prima di procedere con l'intent successivo.

Esempi di prompt:
- *"Filtra solo i clienti di Milano e poi mostrami la media degli importi per categoria"*
- *"Considera solo gli ordini del 2024 e dimmi qual è il prodotto più venduto"*

---

### Riepilogo Visualizzazioni

| Intent | Tipo di grafico prodotto |
|--------|--------------------------|
| `AGGREGATE` | Barre verticali |
| `TOP_N` | Barre orizzontali |
| `TREND` | Linea temporale |
| `DISTRIBUTION` | Istogramma |
| `FILTER` | Barre (se il risultato è aggregabile) |
| `SUMMARY`, `CORRELATION`, `SORT` | Nessun grafico automatico |

---

## 3. Architettura e Funzionamento

### Pipeline di Esecuzione

La pipeline si articola in sette fasi sequenziali, dalla ricezione della richiesta alla produzione del summary Markdown restituito al Supervisore:

```mermaid
graph TD
    A[Richiesta utente] --> B["Caricamento dataset\nCSV / TSV / JSON / XLS / XLSX"]
    B --> C["Profilazione schema\nshape · dtypes · sample values · statistiche"]
    C --> D["Classificazione intent\nLLM → lista intent tipizzati"]
    D -->|Intent non supportato| E["❌ Errore — CUSTOM non consentito"]
    D -->|Intent valido| F["Estrazione parametri\nLLM → JSON strutturato"]
    F --> G{"Validazione fuzzy\ncolonne reali del dataset"}
    G -->|Fallito| H["Retry con errore iniettato nel prompt"]
    H --> F
    G -->|OK| I["Generazione codice\nda template pre-verificato"]
    I --> J["Esecuzione sicura\nexec() in namespace isolato"]
    J --> K["Visualizzazione\nMatplotlib headless Agg"]
    K --> L["Summary Markdown\n≤ 3 500 caratteri"]
```

### Profilazione del Dataset

La funzione `profile_dataset()` costruisce una rappresentazione compatta dello schema da trasmettere al modello linguistico. I dati grezzi non vengono mai inclusi nel contesto del prompt. Il profilo contiene forma del dataset, metriche di qualità (null, completezza) e per ogni colonna: tipo, categoria semantica, valori campione e statistiche aggregate.

```json
{
  "shape": {"rows": 1500, "columns": 8},
  "quality": {"total_nulls": 12, "completeness_pct": 99.9},
  "columns": {
    "Regione": {
      "dtype": "object", "category": "categorical",
      "n_unique": 5, "sample_values": ["Nord", "Sud", "Centro"]
    },
    "Vendite": {
      "dtype": "float64", "category": "numeric",
      "min": 0.0, "max": 98540.0, "mean": 12340.5
    }
  }
}
```

Le colonne numeriche i cui nomi contengono hint semantici (`id`, `code`, `zip`, `codice`, `sku`) vengono classificate come `categorical`, evitando aggregazioni prive di senso su identificatori. Le colonne `Unnamed: N` generate da CSV con padding vengono rimosse automaticamente.

### Validazione Fuzzy dei Nomi di Colonna

Prima della generazione di qualsiasi codice, ogni nome di colonna estratto dal modello viene confrontato con le colonne reali del dataset tramite `difflib.get_close_matches` (soglia 0.6). In caso di corrispondenza, il parametro viene corretto in-place; in caso di fallimento, il messaggio di errore viene iniettato nel prompt e l'estrazione viene ripetuta fino a `max_retries` volte (default: 3).

Il validatore normalizza inoltre gli alias testuali degli operatori di filtro comunemente prodotti dal modello:

| Alias | Operatore normalizzato |
|-------|------------------------|
| `=`, `equals`, `uguale` | `==` |
| `ne`, `diverso` | `!=` |
| `gt`, `maggiore` | `>` |
| `lt`, `minore` | `<` |
| `contiene`, `include` | `contains` |
| `inizia con` | `startswith` |
| `finisce con` | `endswith` |

### Struttura del Codice Sorgente

```text
agents/pandas_analysis/
├── src/
│   ├── main.py             # Server FastAPI, pipeline principale, loop di retry per intent
│   ├── data_handler.py     # Caricamento multi-parser, sanificazione, profilazione schema
│   ├── llm_client.py       # Client LLM: classificazione intent, estrazione parametri JSON
│   ├── validator.py        # Fuzzy matching colonne, normalizzazione operatori filtro
│   ├── template_engine.py  # Generazione codice da template per ciascun intent
│   ├── safe_executor.py    # Esecuzione tramite exec() in namespace vincolato e isolato
│   └── visualizer.py       # Rendering grafici headless Matplotlib (backend Agg)
└── docs/                   # Screenshot dell'interfaccia per la documentazione
```

| Modulo | Responsabilità |
|--------|---------------|
| `main.py` | Coordina l'intera pipeline, gestisce il loop di retry per ogni intent e produce il summary finale |
| `data_handler.py` | Carica il dataset con fallback multi-parser, rimuove colonne fantasma, costruisce il profilo |
| `llm_client.py` | Effettua le due chiamate LLM: classificazione intent ed estrazione parametri strutturati |
| `validator.py` | Valida i nomi di colonna per fuzzy matching e normalizza gli alias degli operatori |
| `template_engine.py` | Genera il codice Python eseguibile a partire dai template pre-verificati e dai parametri validati |
| `safe_executor.py` | Esegue il codice tramite `exec()` in un namespace isolato; unico punto del sistema in cui `exec()` è consentito |
| `visualizer.py` | Produce i grafici Matplotlib in modalità headless (backend `Agg`) e li serializza in Base64 |

---

*Componente di AgentForge — Sapienza Università di Roma, A.A. 2025/2026*  
*Laboratorio di Ingegneria Informatica · Ingegneria Informatica e Automatica*  
*Docente: Prof. Roberto Navigli*

**Autore:** Michele Pio Forlani
