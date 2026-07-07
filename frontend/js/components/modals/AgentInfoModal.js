/**
 * Percorso: frontend/js/components/AgentInfoModal.js
 * Autori: Daniele Compagnoni, Michele Pio Forlani, Salvatore Iavarone
 *
 * Descrizione: Pannello informativo sugli agenti. Fornisce dettagli architetturali,
 *  guida pratica all'uso e, per il Pandas Agent, il catalogo completo degli intent.
 */

const AGENT_INFO = {
    python_interpreter: {
        name: 'Python Interpreter Agent',
        icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m18 16 4-4-4-4"/><path d="m6 8-4 4 4 4"/><path d="m14.5 4-5 16"/></svg>',
        accentColor: '#0ea5e9',
        role: 'Sotto-grafo specializzato per la generazione ed esecuzione sicura di codice Python arbitrario in container Docker isolati (Docker-in-Docker). Opera senza accesso a file caricati dall\'utente — viene invocato solo in assenza di dataset o configurazioni DB.',
        operativeModel: 'Architettura Actor-Critic a loop chiuso: il Coder genera lo script Python, l\'Executor lo esegue nella sandbox, il Critic analizza i traceback in caso di errore e produce regole di correzione per il tentativo successivo. Il ciclo si interrompe per successo, esaurimento dei retry o superamento del budget temporale cumulativo.',
        endpoint: 'http://code_interpreter:8001',
        port: '8001',
        workflow: [
            { step: 'Generazione (Coder)', desc: 'Il modello (ruolo "coder", temperatura 0.1) produce un singolo blocco ```python``` dalla richiesta. In caso di retry, il prompt include le regole di correzione del Critic.' },
            { step: 'Esecuzione (Executor)', desc: 'Il codice viene iniettato in un container pre-riscaldato (Warm Pool). Lo stato della sessione è ripristinato da Redis (State Hydration) prima dell\'esecuzione e salvato dopo (State Dehydration).' },
            { step: 'Revisione (Critic)', desc: 'Se exit code ≠ 0, il Critic (temperatura 0.3) legge lo stderr e produce 3 regole vincolanti per il prossimo Coder. Il traceback viene troncato intelligentemente (smart truncation).' },
            { step: 'Circuit Breaker', desc: 'Il loop termina se retry_count ≥ max_retries OPPURE se il tempo cumulativo di esecuzione supera timeout × max_retries × 1.5.' },
        ],
        usageGuide: {
            intro: 'Viene attivato automaticamente per qualsiasi richiesta computazionale in assenza di file caricati o database configurati. Non è necessario specificare che si vuole "usare Python" — il Supervisor lo seleziona in base al contesto.',
            features: [
                { icon: '<i class="bi bi-bar-chart-fill"></i>', label: 'Grafici automatici', desc: 'I grafici Matplotlib vengono catturati senza istruzioni di salvataggio. Basta chiamare plt.show() o plt.savefig() e il sistema li intercetta.' },
                { icon: '<i class="bi bi-arrow-repeat"></i>', label: 'Stato persistente', desc: 'Le variabili definite in un turno sono disponibili nei turni successivi della stessa sessione (State Hydration/Dehydration via Redis, TTL 1 ora).' },
                { icon: '<i class="bi bi-link"></i>', label: 'Multi-step con Pandas', desc: 'Se nella stessa richiesta è già stato eseguito il Pandas Agent, il Coder riceve i dati strutturati di quell\'analisi e può usarli direttamente nel codice.' },
            ],
            examples: [
                '"Calcola la sequenza di Fibonacci fino a 1000"',
                '"Genera un grafico sinusoidale con ampiezza 2 e frequenza 0.5"',
                '"Simula 10 000 lanci di un dado a sei facce e mostrami la distribuzione"',
                '"Implementa il quicksort e testalo su una lista di 20 numeri casuali"',
                '"Crea una visualizzazione della distribuzione normale con media 0 e sigma 1"',
            ],
        },
        params: [
            { label: 'Timeout', key: 'timeout', desc: 'Limite temporale per singola esecuzione sandbox (5–120 s). Il timer HTTP include un margine di +15 s sull\'overhead Docker.' },
            { label: 'Max Retries', key: 'max_retries', desc: 'Numero massimo di iterazioni Actor-Critic permesse (1–5). Il circuit breaker temporale è indipendente da questo valore.' },
            { label: 'Truncation', key: 'truncation', desc: 'Limite caratteri per stdout/stderr prima del middle-cut (default 4 000). Output più lunghi vengono troncati al centro preservando inizio e fine.' },
        ],
        skills: [
            { name: 'Isolamento Sicurezza', value: 100 },
            { name: 'Autonomia Correttiva', value: 85 },
            { name: 'Gestione Risorse', value: 90 }
        ]
    },
    pandas_analysis: {
        name: 'Pandas Analysis Agent',
        icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="18" x="3" y="3" rx="2" ry="2"/><line x1="3" y1="9" x2="21" y2="9"/><line x1="9" y1="21" x2="9" y2="9"/></svg>',
        accentColor: '#6366f1',
        role: 'Worker Template-Driven per l\'analisi analitica di dataset strutturati (CSV, TSV, JSON, XLS, XLSX). Viene attivato automaticamente quando sono presenti file caricati nella sessione — ha priorità sul Python Interpreter anche se la richiesta menziona grafici.',
        operativeModel: 'Il modello non genera codice libero: classifica l\'intent dell\'utente, estrae i parametri in JSON strutturato, li valida con fuzzy matching contro le colonne reali del dataset, e li inietta in template Python pre-verificati. In caso di nome colonna errato, il sistema si auto-corregge fino a max_retries volte prima di restituire un errore.',
        endpoint: 'http://pandas_analysis:8002',
        port: '8002',
        workflow: [
            { step: 'Profilazione', desc: 'Il dataset viene caricato e profilato (shape, tipi, null count, min/max/mean per numerici, sample values per categoriali). Solo il profilo — non i dati grezzi — viene passato all\'LLM.' },
            { step: 'Classificazione Intent', desc: 'Il modello (ruolo "pandas") riceve il profilo e la domanda e restituisce uno o più intent tipizzati (es. ["FILTER", "AGGREGATE"] per query composte).' },
            { step: 'Estrazione Parametri', desc: 'Per ogni intent, il modello estrae i parametri in formato JSON strutturato (nomi colonne, funzione aggregativa, valore filtro, ecc.).' },
            { step: 'Validazione Fail-Fast', desc: 'I nomi colonna vengono verificati contro lo schema reale con fuzzy matching (difflib, soglia 0.6). Se non si trovano corrispondenze, viene iniettato un messaggio di correzione nel prompt.' },
            { step: 'Generazione & Esecuzione', desc: 'I parametri validati vengono iniettati nel template Python corretto per l\'intent. Il codice è eseguito da execute_safe() in un namespace isolato con timeout.' },
        ],
        usageGuide: {
            intro: 'Carica prima un file tramite il pulsante di upload nella chat. Il sistema profila automaticamente il dataset. Poi descrivi in linguaggio naturale cosa vuoi sapere — non è necessario conoscere i nomi esatti delle colonne, il fuzzy matching gestisce le piccole variazioni.',
            features: [
                { icon: '<i class="bi bi-folder-fill"></i>', label: 'Formati supportati', desc: 'CSV, TSV, JSON, XLS, XLSX. Il parser è a cascata: se l\'estensione non corrisponde al contenuto, vengono tentati tutti i formati.' },
                { icon: '<i class="bi bi-link"></i>', label: 'Query composte', desc: 'Puoi combinare FILTER + AGGREGATE o FILTER + TREND in una sola richiesta. Il sistema applica il filtro e poi aggrega sul sottoinsieme risultante.' },
                { icon: '<i class="bi bi-image"></i>', label: 'Grafici automatici', desc: 'AGGREGATE, TOP_N, TREND e DISTRIBUTION generano automaticamente grafici. Non è necessario richiederli esplicitamente.' },
                { icon: '<i class="bi bi-search"></i>', label: 'Fuzzy matching', desc: 'Se scrivi "Vendite Totali" e la colonna si chiama "Totale Vendite", il validatore lo corregge automaticamente (difflib, soglia 0.6).' },
            ],
            examples: [],
        },
        intents: [
            {
                name: 'SUMMARY',
                color: '#8b5cf6',
                desc: 'Statistiche descrittive complete sull\'intero dataset: conteggio, media, deviazione standard, min, max, quartili (numerici) e frequenza (categoriali).',
                bestFor: 'Primo contatto con qualsiasi dataset. Non richiede la specifica di colonne.',
                examples: [
                    '"Descrivimi il dataset"',
                    '"Mostrami le statistiche generali del file"',
                    '"Quante righe ha? Quali sono i tipi di dato?"',
                    '"Fammi un\'analisi esplorativa del CSV"',
                ],
            },
            {
                name: 'AGGREGATE',
                color: '#0ea5e9',
                desc: 'Raggruppa le righe per una colonna categoriale e calcola una funzione aggregativa (sum, mean, count, min, max) su una colonna numerica. Risultato ordinato per valore.',
                bestFor: 'Dataset con almeno una colonna categoriale (Regione, Prodotto, Categoria) e una numerica (Vendite, Fatturato, Quantità).',
                examples: [
                    '"Media delle vendite per regione"',
                    '"Totale fatturato per categoria prodotto"',
                    '"Quanti ordini ha fatto ogni cliente?"',
                    '"Stipendio medio per dipartimento"',
                ],
            },
            {
                name: 'FILTER',
                color: '#f59e0b',
                desc: 'Filtra le righe che soddisfano una condizione su una colonna. Operatori: ==, !=, >, <, >=, <=, contains, startswith, endswith.',
                bestFor: 'Qualsiasi dataset. Può essere combinato con AGGREGATE o TREND per filtrare prima e poi analizzare il sottoinsieme.',
                examples: [
                    '"Mostrami solo le vendite superiori a 1 000"',
                    '"Clienti che vivono a Roma"',
                    '"Ordini il cui prodotto contiene \'Pro\'"',
                    '"Fatture con importo diverso da zero"',
                ],
            },
            {
                name: 'TREND',
                color: '#10b981',
                desc: 'Analizza l\'andamento di una metrica numerica nel tempo, aggregando per colonna datetime. Gestisce automaticamente il parsing delle date.',
                bestFor: 'Dataset con una colonna temporale (data, timestamp) e una metrica numerica da monitorare nel tempo.',
                examples: [
                    '"Andamento delle vendite nel tempo, colonna data_ordine"',
                    '"Come varia il prezzo mese per mese?"',
                    '"Trend degli ordini per data"',
                    '"Come è cresciuto il fatturato nell\'anno?"',
                ],
            },
            {
                name: 'DISTRIBUTION',
                color: '#ef4444',
                desc: 'Calcola l\'istogramma di frequenza di una singola colonna numerica (np.histogram). Il numero di bin è configurabile (default 20).',
                bestFor: 'Dataset con colonne numeriche continue (stipendi, età, prezzi). Non usa raggruppamenti per categoria — per quello usa AGGREGATE.',
                examples: [
                    '"Distribuzione degli stipendi"',
                    '"Istogramma delle età dei dipendenti"',
                    '"Come sono distribuiti i prezzi?"',
                    '"Mostrami la distribuzione del punteggio con 30 bin"',
                ],
            },
            {
                name: 'CORRELATION',
                color: '#6366f1',
                desc: 'Calcola la matrice di correlazione di Pearson tra colonne numeriche specificate (df.corr()). Valori ±1 = correlazione lineare massima; 0 = nessuna.',
                bestFor: 'Dataset con più colonne numeriche di cui si vuole misurare la relazione statistica lineare.',
                examples: [
                    '"Correlazione tra prezzo e vendite"',
                    '"Come si correlano età e reddito?"',
                    '"Matrice di correlazione tra altezza, peso e BMI"',
                ],
            },
            {
                name: 'SORT',
                color: '#64748b',
                desc: 'Ordina l\'intero dataset in base ai valori di una colonna, in modo crescente o decrescente. Restituisce fino a 500 righe.',
                bestFor: 'Qualsiasi dataset. Utile per identificare valori estremi o per una visione ordinata dei dati.',
                examples: [
                    '"Ordina per data dalla più recente"',
                    '"Prodotti dal prezzo più alto al più basso"',
                    '"Ordina i clienti in ordine alfabetico per cognome"',
                ],
            },
            {
                name: 'TOP_N',
                color: '#f97316',
                desc: 'Trova i N elementi con il valore più alto (o più basso) di una colonna numerica, raggruppati per categoria (groupby + head N).',
                bestFor: 'Dataset con colonne categoriali e numeriche. Ideale per classifiche, ranking e leaderboard.',
                examples: [
                    '"I 5 prodotti più venduti"',
                    '"Le 10 regioni con il maggior fatturato"',
                    '"Top 3 clienti per importo ordinato"',
                    '"I 20 fornitori con il minor punteggio qualità"',
                ],
            },
        ],
        params: [
            { label: 'Output Truncation', key: 'truncation', desc: 'Numero massimo di righe restituite nei risultati tabellari (50 / 100 / 500 / 1 000). Non influisce sulla profilazione.' },
            { label: 'Strict Validation', key: 'strict_mode', desc: 'Fail-Fast: se attivo, il sistema si ferma al primo errore di colonna non trovata (max 1 retry) invece di ritentare la correzione.' },
        ],
        skills: [
            { name: 'Precisione Analitica', value: 100 },
            { name: 'Profilazione Schemi', value: 95 },
            { name: 'Sintesi Dati', value: 80 }
        ]
    },
    sql_query: {
        name: 'SQL Query Agent',
        icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"/><path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"/></svg>',
        accentColor: '#10b981',
        role: 'Interfaccia Anti-Corruzione (ACL) per l\'interrogazione sicura di database relazionali supportati (PostgreSQL, MySQL, SQLite). Viene attivato automaticamente quando è configurata una connessione DB nel pannello impostazioni — ha priorità assoluta su tutti gli altri agenti.',
        operativeModel: 'Procedura di verifica a due step: traduzione del prompt in SQL coerente con lo schema DDL, validazione sintattica (blocco operazioni distruttive), presentazione della query all\'utente per conferma esplicita, esecuzione isolata.',
        endpoint: 'http://sql_query:8003',
        port: '8003',
        workflow: [
            { step: 'Traduzione Text-to-SQL', desc: 'Conversione del prompt in SQL coerente con lo schema DDL del database connesso.' },
            { step: 'Validazione Read-Only', desc: 'Parsing della query per assicurare l\'assenza di operazioni distruttive (DROP, DELETE, UPDATE, TRUNCATE) senza autorizzazione esplicita.' },
            { step: 'Conferma in Due Step', desc: 'La query viene mostrata all\'utente in un blocco ```sql``` e rimane in stato pendente fino alla conferma esplicita ("esegui", "sì", "ok").' },
            { step: 'Esecuzione Isolata', desc: 'Acquisito il consenso, la query viene trasmessa al database. I risultati vengono formattati e inoltrati al Supervisor finalizer.' },
        ],
        params: [
            { label: 'Timeout Query', key: 'query_timeout', desc: 'Tempo massimo concesso all\'RDBMS per concludere la transazione (10–60 s).' },
            { label: 'Max Row Fetch', key: 'max_rows', desc: 'Limitazione globale delle righe scaricabili (default LIMIT 500) per proteggere la context window del modello.' },
        ],
        skills: [
            { name: 'Aderenza Schema DDL', value: 95 },
            { name: 'Prevenzione Injection', value: 100 },
            { name: 'Determinismo Stato', value: 90 }
        ]
    }
};

class AgentInfoModal extends HTMLElement {
    constructor() {
        super();
        this.attachShadow({ mode: 'open' });
        this._currentAgentId = null;
        this._boundHandleKey = this._handleKeydown.bind(this);
        this._boundHandleBackdrop = this._handleBackdropClick.bind(this);
    }

    connectedCallback() {
        this._render();
    }

    open(agentId) {
        const info = AGENT_INFO[agentId];
        if (!info) return;
        this._currentAgentId = agentId;
        this._renderPanel(info);
        this.shadowRoot.querySelector('.modal-backdrop').classList.add('visible');
        document.addEventListener('keydown', this._boundHandleKey);

        setTimeout(() => {
            const bars = this.shadowRoot.querySelectorAll('.skill-fill');
            bars.forEach(bar => {
                bar.style.width = bar.getAttribute('data-value') + '%';
            });
        }, 50);
    }

    close() {
        const backdrop = this.shadowRoot.querySelector('.modal-backdrop');
        if (backdrop) backdrop.classList.remove('visible');
        document.removeEventListener('keydown', this._boundHandleKey);
        this._currentAgentId = null;

        setTimeout(() => {
            const bars = this.shadowRoot.querySelectorAll('.skill-fill');
            bars.forEach(bar => { bar.style.width = '0%'; });
        }, 300);
    }

    _handleKeydown(e) {
        if (e.key === 'Escape') this.close();
    }

    _handleBackdropClick(e) {
        if (e.target === this.shadowRoot.querySelector('.modal-backdrop')) {
            this.close();
        }
    }

    _renderPanel(info) {
        const panel = this.shadowRoot.querySelector('.modal-panel');
        if (!panel) return;

        const workflowHtml = info.workflow.map((w, i) => `
            <div class="workflow-step">
                <div class="step-number" style="color: ${info.accentColor}; background: ${info.accentColor}15; border-color: ${info.accentColor}30;">${i + 1}</div>
                <div class="step-body">
                    <div class="step-title">${w.step}</div>
                    <div class="step-desc">${w.desc}</div>
                </div>
            </div>
        `).join('');

        const paramsHtml = info.params.map(p => `
            <div class="param-item">
                <span class="param-label">${p.label}</span>
                <span class="param-desc">${p.desc}</span>
            </div>
        `).join('');

        const skillsHtml = info.skills ? info.skills.map(s => `
            <div class="skill-row">
                <div class="skill-info">
                    <span class="skill-name">${s.name}</span>
                    <span class="skill-percent">${s.value}%</span>
                </div>
                <div class="skill-track">
                    <div class="skill-fill" data-value="${s.value}" style="background: ${info.accentColor}; width: 0%;"></div>
                </div>
            </div>
        `).join('') : '';

        // Sezione "Come si usa"
        let usageGuideHtml = '';
        if (info.usageGuide) {
            const g = info.usageGuide;
            const featuresHtml = (g.features || []).map(f => `
                <div class="usage-feature">
                    <span class="usage-feature-icon">${f.icon}</span>
                    <div class="usage-feature-body">
                        <span class="usage-feature-label">${f.label}</span>
                        <span class="usage-feature-desc">${f.desc}</span>
                    </div>
                </div>
            `).join('');

            const examplesHtml = (g.examples || []).map(ex => `
                <div class="usage-example">${ex}</div>
            `).join('');

            usageGuideHtml = `
                <div class="info-section">
                    <div class="section-label">Come si usa</div>
                    <p class="section-text">${g.intro}</p>
                    ${featuresHtml ? `<div class="usage-features">${featuresHtml}</div>` : ''}
                    ${examplesHtml ? `
                        <div class="usage-examples-block">
                            <div class="usage-examples-label">Esempi di prompt</div>
                            ${examplesHtml}
                        </div>
                    ` : ''}
                </div>
            `;
        }

        // Sezione "Intent Supportati" (solo per pandas_analysis)
        let intentsHtml = '';
        if (info.intents && info.intents.length > 0) {
            const intentItemsHtml = info.intents.map(intent => {
                const exHtml = intent.examples.map(ex => `<span class="intent-example">${ex}</span>`).join('');
                return `
                    <div class="intent-item">
                        <div class="intent-header">
                            <span class="intent-badge" style="background: ${intent.color}20; color: ${intent.color}; border-color: ${intent.color}40;">${intent.name}</span>
                            <span class="intent-desc">${intent.desc}</span>
                        </div>
                        <div class="intent-best-for">
                            <span class="intent-best-icon">◈</span>
                            <span>${intent.bestFor}</span>
                        </div>
                        <div class="intent-examples-row">${exHtml}</div>
                    </div>
                `;
            }).join('');

            intentsHtml = `
                <div class="info-section">
                    <div class="section-label">Intent Supportati</div>
                    <p class="section-text intent-intro">Ogni richiesta viene classificata in uno degli intent seguenti. Usa i prompt di esempio come riferimento per ottenere risultati precisi.</p>
                    <div class="intents-list">${intentItemsHtml}</div>
                </div>
            `;
        }

        panel.innerHTML = `
            <div class="panel-header" style="--agent-color: ${info.accentColor}">
                <div class="panel-title-row">
                    <span class="panel-icon" style="color: ${info.accentColor}">${info.icon}</span>
                    <h2 class="panel-title">${info.name}</h2>
                </div>
                <button class="close-btn" id="modal-close-btn" aria-label="Chiudi">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 6L6 18M6 6l12 12"/></svg>
                </button>
            </div>

            <div class="panel-body">
                <div class="info-section">
                    <div class="section-label">Profilo Architetturale</div>
                    <p class="section-text">${info.role}</p>
                </div>

                <div class="info-section">
                    <div class="section-label">Modello Operativo</div>
                    <p class="section-text">${info.operativeModel}</p>
                </div>

                ${usageGuideHtml}

                ${intentsHtml}

                ${skillsHtml ? `
                <div class="info-section">
                    <div class="section-label">Metriche di Specializzazione</div>
                    <div class="skills-container">${skillsHtml}</div>
                </div>
                ` : ''}

                <div class="info-section">
                    <div class="section-label">Flusso di Pipeline</div>
                    <div class="workflow">${workflowHtml}</div>
                </div>

                <div class="info-section">
                    <div class="section-label">Variabili di Contesto (Control Plane)</div>
                    <div class="params-list">${paramsHtml}</div>
                </div>

                <div class="info-section endpoint-section" style="border-color: ${info.accentColor}20;">
                    <div class="section-label">Tracciamento Servizio Interno</div>
                    <code class="endpoint-code" style="color: ${info.accentColor}; background: ${info.accentColor}10;">${info.endpoint}</code>
                    <span class="port-badge" style="color: ${info.accentColor}; background: ${info.accentColor}15; border-color: ${info.accentColor}30;">Porta: ${info.port}</span>
                </div>
            </div>
        `;

        panel.querySelector('#modal-close-btn').addEventListener('click', () => this.close());
    }

    _render() {
        this.shadowRoot.innerHTML = `
        <style>
            :host {
                --color-bg: #0f172a;
                --color-panel: rgba(15, 23, 42, 0.98);
                --color-border: rgba(255,255,255,0.06);
                --color-text: #f8fafc;
                --color-muted: #94a3b8;
                --font-main: 'Inter', system-ui, sans-serif;
                --font-code: 'JetBrains Mono', monospace;
            }

            .modal-backdrop {
                position: fixed;
                inset: 0;
                background: rgba(0, 0, 0, 0.5);
                backdrop-filter: blur(8px);
                z-index: 1000;
                display: flex;
                justify-content: flex-end;
                opacity: 0;
                pointer-events: none;
                transition: opacity 0.3s cubic-bezier(0.4, 0, 0.2, 1);
            }
            .modal-backdrop.visible { opacity: 1; pointer-events: all; }

            .modal-panel {
                width: min(520px, 95vw);
                height: 100%;
                background: var(--color-panel);
                border-left: 1px solid var(--color-border);
                overflow-y: auto;
                transform: translateX(100%);
                transition: transform 0.4s cubic-bezier(0.16, 1, 0.3, 1);
                font-family: var(--font-main);
                color: var(--color-text);
                box-shadow: -20px 0 60px rgba(0, 0, 0, 0.5);
                scrollbar-width: thin;
                scrollbar-color: rgba(255,255,255,0.1) transparent;
            }
            .modal-backdrop.visible .modal-panel { transform: translateX(0); }

            .panel-header {
                position: sticky;
                top: 0;
                background: rgba(15, 23, 42, 0.85);
                backdrop-filter: blur(12px);
                border-bottom: 1px solid var(--color-border);
                padding: 1.5rem;
                display: flex;
                align-items: center;
                justify-content: space-between;
                z-index: 10;
            }
            .panel-header::before {
                content: ''; position: absolute; top: 0; left: 0; right: 0; height: 3px;
                background: var(--agent-color, #fff);
                box-shadow: 0 0 15px var(--agent-color);
            }

            .panel-title-row { display: flex; align-items: center; gap: 0.8rem; }
            .panel-icon { display: flex; width: 22px; height: 22px; }
            .panel-icon svg { width: 100%; height: 100%; }
            .panel-title { font-size: 1.05rem; font-weight: 700; margin: 0; letter-spacing: -0.01em; }

            .close-btn {
                background: rgba(255,255,255,0.03);
                border: 1px solid var(--color-border);
                color: var(--color-muted);
                width: 32px; height: 32px;
                border-radius: 6px;
                cursor: pointer;
                display: flex; align-items: center; justify-content: center;
                transition: all 0.2s ease;
            }
            .close-btn:hover { background: rgba(255,255,255,0.1); color: #fff; transform: translateY(-1px); }

            .panel-body {
                padding: 1.5rem;
                display: flex;
                flex-direction: column;
                gap: 2rem;
            }

            .info-section { display: flex; flex-direction: column; gap: 0.75rem; }

            .section-label {
                font-size: 0.65rem; text-transform: uppercase; letter-spacing: 0.15em;
                color: var(--color-muted); font-weight: 700;
            }

            .section-text {
                font-size: 0.85rem; line-height: 1.6; color: rgba(248,250,252,0.85); margin: 0;
            }

            /* ─── SKILLS BARS ─── */
            .skills-container {
                display: flex; flex-direction: column; gap: 0.8rem;
                background: rgba(0,0,0,0.15); padding: 1rem; border-radius: 8px;
                border: 1px solid var(--color-border);
            }
            .skill-row { display: flex; flex-direction: column; gap: 0.4rem; }
            .skill-info { display: flex; justify-content: space-between; font-size: 0.75rem; font-weight: 600; }
            .skill-percent { color: var(--color-muted); font-family: var(--font-code); font-size: 0.7rem; }
            .skill-track { width: 100%; height: 6px; background: rgba(255,255,255,0.05); border-radius: 3px; overflow: hidden; }
            .skill-fill { height: 100%; border-radius: 3px; transition: width 1s cubic-bezier(0.16, 1, 0.3, 1); box-shadow: 0 0 10px currentColor; }

            /* ─── WORKFLOW ─── */
            .workflow { display: flex; flex-direction: column; gap: 1rem; position: relative; padding-left: 0.5rem; }
            .workflow::before {
                content: ''; position: absolute; left: 15px; top: 10px; bottom: 10px; width: 1px;
                background: rgba(255,255,255,0.05);
            }
            .workflow-step { display: flex; gap: 1rem; align-items: flex-start; position: relative; z-index: 1; }
            .step-number {
                width: 22px; height: 22px; border-radius: 50%; border: 1px solid transparent;
                font-size: 0.65rem; font-weight: 700; display: flex; align-items: center; justify-content: center;
                flex-shrink: 0; background: #0f172a; margin-top: 0.15rem;
            }
            .step-title { font-size: 0.8rem; font-weight: 600; color: var(--color-text); margin-bottom: 0.2rem; }
            .step-desc { font-size: 0.75rem; color: var(--color-muted); line-height: 1.5; }

            /* ─── PARAMS ─── */
            .params-list { display: grid; gap: 0.75rem; }
            .param-item {
                background: rgba(255,255,255,0.02); border: 1px solid var(--color-border);
                border-radius: 8px; padding: 0.8rem 1rem;
                transition: transform 0.2s ease, background 0.2s ease;
            }
            .param-item:hover { background: rgba(255,255,255,0.04); transform: translateY(-1px); }
            .param-label { display: block; font-size: 0.75rem; font-weight: 600; color: var(--color-text); margin-bottom: 0.3rem; }
            .param-desc { font-size: 0.75rem; color: var(--color-muted); line-height: 1.5; }

            /* ─── ENDPOINT ─── */
            .endpoint-section {
                flex-direction: row; align-items: center; flex-wrap: wrap; gap: 0.75rem;
                padding: 1rem; background: rgba(0,0,0,0.2); border: 1px solid var(--color-border);
                border-radius: 8px;
            }
            .endpoint-section .section-label { width: 100%; }
            .endpoint-code {
                font-family: var(--font-code); font-size: 0.75rem; padding: 0.3rem 0.6rem;
                border-radius: 4px; border: 1px solid transparent; letter-spacing: 0.02em;
            }
            .port-badge {
                font-size: 0.7rem; font-weight: 600; padding: 0.25rem 0.6rem;
                border-radius: 6px; border: 1px solid transparent; font-family: var(--font-code);
            }

            /* ─── USAGE GUIDE ─── */
            .usage-features { display: flex; flex-direction: column; gap: 0.6rem; margin-top: 0.5rem; }
            .usage-feature {
                display: flex; align-items: flex-start; gap: 0.75rem;
                background: rgba(255,255,255,0.02); border: 1px solid var(--color-border);
                border-radius: 8px; padding: 0.7rem 0.9rem;
            }
            .usage-feature-icon { font-size: 1rem; flex-shrink: 0; margin-top: 0.05rem; }
            .usage-feature-body { display: flex; flex-direction: column; gap: 0.2rem; }
            .usage-feature-label { font-size: 0.78rem; font-weight: 600; color: var(--color-text); }
            .usage-feature-desc { font-size: 0.73rem; color: var(--color-muted); line-height: 1.5; }

            .usage-examples-block { margin-top: 0.6rem; }
            .usage-examples-label {
                font-size: 0.65rem; text-transform: uppercase; letter-spacing: 0.1em;
                color: var(--color-muted); font-weight: 700; margin-bottom: 0.5rem;
            }
            .usage-example {
                font-family: var(--font-code); font-size: 0.73rem; color: rgba(248,250,252,0.7);
                background: rgba(255,255,255,0.03); border: 1px solid var(--color-border);
                border-radius: 6px; padding: 0.4rem 0.7rem; margin-bottom: 0.35rem;
                line-height: 1.4;
            }

            /* ─── INTENTS ─── */
            .intent-intro { margin-bottom: 0.25rem; }
            .intents-list { display: flex; flex-direction: column; gap: 0.75rem; }
            .intent-item {
                background: rgba(255,255,255,0.02); border: 1px solid var(--color-border);
                border-radius: 10px; padding: 0.9rem 1rem;
                display: flex; flex-direction: column; gap: 0.5rem;
                transition: background 0.2s ease, transform 0.2s ease;
            }
            .intent-item:hover { background: rgba(255,255,255,0.04); transform: translateY(-1px); }
            .intent-header { display: flex; align-items: flex-start; gap: 0.7rem; }
            .intent-badge {
                font-family: var(--font-code); font-size: 0.68rem; font-weight: 700;
                padding: 0.2rem 0.55rem; border-radius: 5px; border: 1px solid transparent;
                white-space: nowrap; flex-shrink: 0; letter-spacing: 0.04em;
            }
            .intent-desc { font-size: 0.78rem; color: rgba(248,250,252,0.8); line-height: 1.5; }
            .intent-best-for {
                display: flex; align-items: flex-start; gap: 0.5rem;
                font-size: 0.72rem; color: var(--color-muted); line-height: 1.4;
                padding-left: 0.1rem;
            }
            .intent-best-icon { flex-shrink: 0; margin-top: 0.05rem; opacity: 0.5; font-size: 0.7rem; }
            .intent-examples-row {
                display: flex; flex-wrap: wrap; gap: 0.4rem; margin-top: 0.2rem;
            }
            .intent-example {
                font-family: var(--font-code); font-size: 0.67rem;
                background: rgba(255,255,255,0.04); border: 1px solid rgba(255,255,255,0.08);
                border-radius: 5px; padding: 0.25rem 0.5rem;
                color: rgba(248,250,252,0.65); line-height: 1.4;
            }
        </style>

        <div class="modal-backdrop" id="agent-modal-backdrop">
            <div class="modal-panel" id="agent-modal-panel"></div>
        </div>
        `;
    }
}

customElements.define('agent-info-modal', AgentInfoModal);
export default AgentInfoModal;
