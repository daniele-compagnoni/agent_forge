/**
 * Percorso: frontend/js/components/TelemetryInfoModal.js
 * Autori: Daniele Compagnoni, Michele Pio Forlani, Salvatore Iavarone
 * 
 * Descrizione: Modale informativo per le metriche di sistema.
 *  Fornisce specifiche tecniche impersonali sul monitoraggio dei componenti.
 */

const TELEMETRY_INFO = {
    llm_engine: {
        name: 'LLM Engine',
        icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2v20"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg>',
        accentColor: '#f59e0b',
        role: 'Provider LLM configurato dalla Control Plane (OpenAI, Anthropic, OpenRouter o endpoint personalizzato).',
        operativeModel: 'Erogazione di stream token-by-token con calcolo prestazionale in tempo reale. Le misurazioni di latenza variano in base al provider e al modello configurato.',
        endpoint: 'configurato dalla UI',
        port: '—',
        workflow: [
            { step: 'Time To First Token (TTFT)', desc: 'Intervallo temporale tra la ricezione del prompt e l\'emissione del primo token. Misura il tempo di elaborazione iniziale (prompt processing) e la latenza di rete verso il provider.' },
            { step: 'Tokens Per Second (TPS)', desc: 'Rate di emissione dei token generati dal modello. Indica la velocità di inferenza a regime del provider configurato.' },
            { step: 'Context Window', desc: 'Indice di saturazione della context window del modello attivo. Un riempimento totale causa la degradazione o il troncamento del task.' }
        ],
        params: []
    },
    sandbox_docker: {
        name: 'Docker Sandbox',
        icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="18" x="3" y="3" rx="2" ry="2"/><path d="M3 9h18"/><path d="M9 21V9"/></svg>',
        accentColor: '#0ea5e9',
        role: 'Livello di confinamento sicuro (DinD) progettato per l\'esecuzione di codice sorgente arbitrario.',
        operativeModel: 'Allocazione dinamica di container effimeri pre-riscaldati (Warm Start). Assicura l\'isolamento del codice generato, azzerando i tempi di cold-start.',
        endpoint: 'http://code_interpreter:8001/pool_status',
        port: '8001',
        workflow: [
            { step: 'Pool Ready', desc: 'Conteggio dei container in stato dormiente e pronti all\'uso immediato per elaborazioni imminenti.' },
            { step: 'Uso CPU Container', desc: 'Misurazione del consumo cicli di calcolo allocati. Valori sostenuti al di sopra dell\'80% suggeriscono script computazionalmente intensivi o bloccanti.' },
            { step: 'RAM Container', desc: 'Quantitativo di memoria volatile occupata dallo script in esecuzione e dalle strutture dati allocate (es. Dataframe).' }
        ],
        params: []
    },
    task_queue: {
        name: 'Asynchronous Task Queue',
        icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>',
        accentColor: '#ef4444',
        role: 'Broker di messaggistica e gestione asincrona basato sull\'infrastruttura Redis e worker Celery.',
        operativeModel: 'Inoltro di task computazionalmente gravosi (es. indicizzazione vettoriale FAISS, parsing massivo) su processi separati per evitare il blocco del gateway sincrono.',
        endpoint: 'redis://redis:6379',
        port: '6379',
        workflow: [
            { step: 'Queue Length', desc: 'Indicatore del numero di job non ancora assegnati a un worker. Una coda prolissa indica saturazione dell\'infrastruttura asincrona.' }
        ],
        params: []
    },
    gateway_host: {
        name: 'Orchestration Gateway',
        icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="20" height="8" x="2" y="14" rx="2"/><rect width="20" height="8" x="2" y="2" rx="2"/><line x1="6" x2="6.01" y1="18" y2="18"/><line x1="6" x2="6.01" y1="6" y2="6"/></svg>',
        accentColor: '#10b981',
        role: 'Endpoint primario e orchestratore (FastAPI) per le richieste client, il routing dei workflow e lo state management globale.',
        operativeModel: 'Propagazione asincrona del flusso esecutivo (LangGraph) verso i microservizi. Connessione Server-Sent Events (SSE) dedicata alla UI.',
        endpoint: 'http://gateway:8000',
        port: '8000',
        workflow: [
            { step: 'CPU Host', desc: 'Utilizzo di CPU totale aggregato dal server o istanza virtuale che funge da host per le risorse containerizzate.' },
            { step: 'RAM Host', desc: 'Indice di saturazione della memoria fisica globale. Oltrepassata la soglia critica, si rischia l\'intervento dell\'OOM Killer del kernel Linux.' }
        ],
        params: []
    }
};

class TelemetryInfoModal extends HTMLElement {
    constructor() {
        super();
        this.attachShadow({ mode: 'open' });
        this._currentTelemetryId = null;
        this._boundHandleKey = this._handleKeydown.bind(this);
    }

    connectedCallback() {
        this._render();
    }

    open(telemetryId) {
        const info = TELEMETRY_INFO[telemetryId];
        if (!info) return;
        this._currentTelemetryId = telemetryId;
        this._renderPanel(info);
        this.shadowRoot.querySelector('.modal-backdrop').classList.add('visible');
        document.addEventListener('keydown', this._boundHandleKey);
    }

    close() {
        const backdrop = this.shadowRoot.querySelector('.modal-backdrop');
        if (backdrop) backdrop.classList.remove('visible');
        document.removeEventListener('keydown', this._boundHandleKey);
        this._currentTelemetryId = null;
    }

    _handleKeydown(e) {
        if (e.key === 'Escape') this.close();
    }

    _renderPanel(info) {
        const panel = this.shadowRoot.querySelector('.modal-panel');
        if (!panel) return;

        const workflowHtml = info.workflow.map((w, i) => `
            <div class="metric-card">
                <div class="metric-header">
                    <span class="metric-dot" style="background: ${info.accentColor}; box-shadow: 0 0 10px ${info.accentColor};"></span>
                    <span class="metric-title">${w.step}</span>
                </div>
                <div class="metric-desc">${w.desc}</div>
            </div>
        `).join('');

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

                <div class="info-section">
                    <div class="section-label">Specifiche Metriche (Dizionario)</div>
                    <div class="metrics-grid">${workflowHtml}</div>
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
                position: fixed; inset: 0; background: rgba(0, 0, 0, 0.5); backdrop-filter: blur(8px);
                z-index: 1000; display: flex; justify-content: flex-end; opacity: 0; pointer-events: none;
                transition: opacity 0.3s cubic-bezier(0.4, 0, 0.2, 1);
            }
            .modal-backdrop.visible { opacity: 1; pointer-events: all; }

            .modal-panel {
                width: min(500px, 95vw); height: 100%; background: var(--color-panel);
                border-left: 1px solid var(--color-border); overflow-y: auto; transform: translateX(100%);
                transition: transform 0.4s cubic-bezier(0.16, 1, 0.3, 1);
                font-family: var(--font-main); color: var(--color-text);
                box-shadow: -20px 0 60px rgba(0, 0, 0, 0.5);
            }
            .modal-backdrop.visible .modal-panel { transform: translateX(0); }

            .panel-header {
                position: sticky; top: 0; background: rgba(15, 23, 42, 0.85); backdrop-filter: blur(12px);
                border-bottom: 1px solid var(--color-border); padding: 1.5rem; display: flex;
                align-items: center; justify-content: space-between; z-index: 10;
            }
            .panel-header::before {
                content: ''; position: absolute; top: 0; left: 0; right: 0; height: 3px;
                background: var(--agent-color, #fff); box-shadow: 0 0 15px var(--agent-color);
            }

            .panel-title-row { display: flex; align-items: center; gap: 0.8rem; }
            .panel-icon { display: flex; width: 22px; height: 22px; }
            .panel-icon svg { width: 100%; height: 100%; }
            .panel-title { font-size: 1.05rem; font-weight: 700; margin: 0; }

            .close-btn {
                background: rgba(255,255,255,0.03); border: 1px solid var(--color-border); color: var(--color-muted);
                width: 32px; height: 32px; border-radius: var(--radius-sm); cursor: pointer; display: flex;
                align-items: center; justify-content: center; transition: all var(--transition-smooth);
            }
            .close-btn:hover { background: rgba(255,255,255,0.1); color: #fff; transform: translateY(-1px); }

            .panel-body { padding: 1.5rem; display: flex; flex-direction: column; gap: 2rem; }

            .info-section { display: flex; flex-direction: column; gap: 0.75rem; }

            .section-label { font-size: 0.65rem; text-transform: uppercase; letter-spacing: 0.15em; color: var(--color-muted); font-weight: 700; }
            .section-text { font-size: 0.85rem; line-height: 1.6; color: rgba(248,250,252,0.85); margin: 0; }

            /* --- METRICS GRID --- */
            .metrics-grid {
                display: grid; grid-template-columns: 1fr; gap: 1rem;
            }
            .metric-card {
                background: rgba(255,255,255,0.02); border: 1px solid var(--color-border);
                border-radius: var(--radius-md); padding: 1rem; display: flex; flex-direction: column; gap: 0.5rem;
                transition: transform var(--transition-smooth), background var(--transition-smooth); position: relative; overflow: hidden;
            }
            .metric-card:hover { transform: translateY(-2px); background: rgba(255,255,255,0.04); }
            /* Pulse animation sub-layer */
            .metric-card::after {
                content: ''; position: absolute; right: -20px; top: -20px; width: 80px; height: 80px;
                background: radial-gradient(circle, rgba(255,255,255,0.05) 0%, transparent 70%);
                border-radius: 50%; opacity: 0; transition: opacity 0.3s;
            }
            .metric-card:hover::after { opacity: 1; animation: heartbeat 2s infinite ease-in-out; }

            @keyframes heartbeat {
                0% { transform: scale(1); opacity: 0.5; }
                50% { transform: scale(1.2); opacity: 1; }
                100% { transform: scale(1); opacity: 0.5; }
            }

            .metric-header { display: flex; align-items: center; gap: 0.6rem; }
            .metric-dot { width: 8px; height: 8px; border-radius: 50%; flex-shrink: 0; }
            .metric-title { font-size: 0.8rem; font-weight: 600; color: var(--color-text); }
            .metric-desc { font-size: 0.75rem; color: var(--color-muted); line-height: 1.5; }

            /* --- ENDPOINT --- */
            .endpoint-section {
                flex-direction: row; align-items: center; flex-wrap: wrap; gap: 0.75rem;
                padding: 1rem; background: rgba(0,0,0,0.2); border: 1px solid var(--color-border);
                border-radius: var(--radius-md);
            }
            .endpoint-section .section-label { width: 100%; }
            .endpoint-code { font-family: var(--font-code); font-size: 0.75rem; padding: 0.3rem 0.6rem; border-radius: var(--radius-sm); border: 1px solid transparent; }
            .port-badge { font-size: 0.7rem; font-weight: 600; padding: 0.25rem 0.6rem; border-radius: var(--radius-sm); border: 1px solid transparent; font-family: var(--font-code); }
        </style>

        <div class="modal-backdrop" id="telemetry-modal-backdrop">
            <div class="modal-panel" id="telemetry-modal-panel"></div>
        </div>
        `;

        this.shadowRoot.querySelector('.modal-backdrop').addEventListener('click', (e) => {
            if (e.target === this.shadowRoot.querySelector('.modal-backdrop')) this.close();
        });
    }
}

customElements.define('telemetry-info-modal', TelemetryInfoModal);
export default TelemetryInfoModal;
