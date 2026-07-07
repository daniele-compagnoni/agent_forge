/**
 * Percorso: frontend/js/components/ModelsInfoModal.js
 * Autori: Daniele Compagnoni, Michele Pio Forlani, Salvatore Iavarone
 *
 * Descrizione: Informational panel for the Models Configuration screen.
 *  Explains provider types, role assignments, and recommended models per use case.
 */

const MODELS_INFO = {
    overview: {
        intro: `Ogni ruolo dell'agente nel grafo multi-agente può essere assegnato in modo indipendente a un provider, un modello specifico e una temperatura di campionamento. Le modifiche hanno effetto immediatamente dopo il salvataggio — non è richiesto alcun riavvio.`,
    },
    providers: [
        {
            name: 'OpenRouter',
            key: 'openrouter',
            color: '#a855f7',
            icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2L2 7l10 5 10-5-10-5z"/><path d="M2 17l10 5 10-5"/><path d="M2 12l10 5 10-5"/></svg>',
            desc: 'Gateway API che aggrega decine di modelli di frontiera e open-weight sotto una singola chiave. Accedi a GPT-4o, Claude 3.5, Llama 3, Mistral, Gemini e altri — paga per token, fatturazione unificata.',
            bestFor: 'Test comparativi tra famiglie di modelli, accesso a modelli di frontiera senza account separati.',
            tradeoffs: 'Si applica la latenza di rete. I costi si accumulano con un utilizzo elevato.',
        },
        {
            name: 'OpenAI',
            key: 'openai',
            color: '#10b981',
            icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M12 8v4l3 3"/></svg>',
            desc: 'Accesso diretto ai modelli OpenAI (GPT-4o, GPT-4o-mini, o1, o3-mini). API standard del settore con prestazioni prevedibili e supporto esteso per le chiamate a funzioni.',
            bestFor: 'Carichi di lavoro in produzione che richiedono un uso affidabile degli strumenti e output JSON strutturato.',
            tradeoffs: 'Il costo per token è superiore alle alternative self-hosted.',
        },
        {
            name: 'Anthropic',
            key: 'anthropic',
            color: '#f59e0b',
            icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2L4 20h16L12 2z"/></svg>',
            desc: 'Accesso diretto ai modelli Claude (claude-sonnet-4-6, claude-opus-4-8, claude-haiku-4-5). I migliori della categoria per esecuzione di istruzioni, contesti lunghi e output sicuri.',
            bestFor: 'Catene di ragionamento complesse, compiti su documenti lunghi e ruolo di Supervisor.',
            tradeoffs: 'Richiede una chiave API Anthropic. La latenza può variare sotto carico elevato.',
        },
        {
            name: 'Ollama',
            key: 'ollama',
            color: '#64748b',
            icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>',
            desc: 'Connettiti a qualsiasi istanza Ollama in esecuzione localmente o su un server remoto. Supporta tutti i modelli disponibili tramite `ollama pull` — Llama, Mistral, Qwen, Phi, Gemma e altri. Nessuna dipendenza dal cloud.',
            bestFor: 'Carichi di lavoro sensibili alla privacy, ambienti offline o esecuzione di modelli open-weight senza costi per token.',
            tradeoffs: 'Richiede un server Ollama in esecuzione (non incluso). Le prestazioni dipendono interamente dall\'hardware host.',
        },
    ],
    roles: [
        {
            role: 'supervisor',
            label: 'Supervisor',
            color: '#0ea5e9',
            icon: '🎯',
            responsibility: 'Indirizza ogni richiesta dell\'utente al corretto agente specializzato. Prende le decisioni più critiche nel grafo — un indirizzamento errato spreca l\'intero turno.',
            recommended: [
                { tier: 'Local', model: 'llama3.3:70b / mixtral:8x22b', note: 'I modelli con molti parametri mantengono la precisione di instradamento su prompt complessi e ambigui.' },
                { tier: 'OpenRouter / Anthropic', model: 'claude-sonnet-4-6', note: 'Eccezionale nel seguire istruzioni e nel ragionamento multi-step; ideale per il ruolo di supervisor.' },
                { tier: 'OpenAI', model: 'gpt-4o', note: 'Affidabile nelle chiamate a funzioni e supporto alla modalità JSON per decisioni di routing strutturate.' },
            ],
            tempGuide: 'Mantieni la temperatura a 0.0–0.1. Il routing deterministico è fondamentale; la creatività degrada la correttezza.',
        },
        {
            role: 'coder',
            label: 'Python Coder',
            color: '#6366f1',
            icon: '🐍',
            responsibility: 'Genera script Python all\'interno della sandbox Docker. Esegue un ciclo Actor-Critic: se l\'esecuzione fallisce, il modello legge l\'errore e corregge automaticamente il codice (fino a 5 tentativi).',
            recommended: [
                { tier: 'Local', model: 'deepseek-coder-v2:16b / codestral:22b', note: 'I modelli specializzati nel codice superano notevolmente i modelli generici nelle attività di generazione Python.' },
                { tier: 'OpenRouter', model: 'deepseek/deepseek-r1', note: 'Forte ragionamento chain-of-thought per la risoluzione di problemi algoritmici.' },
                { tier: 'OpenAI', model: 'gpt-4o / o3-mini', note: 'Eccellente generazione di codice con sintassi Python affidabile. o3-mini per compiti ad alta intensità matematica.' },
            ],
            tempGuide: 'Usa 0.1–0.3. Temperature leggermente più alte possono aiutare a sfuggire a modelli di errore ripetuti durante i cicli di retry.',
        },
        {
            role: 'pandas',
            label: 'Pandas Classifier',
            color: '#10b981',
            icon: '🐼',
            responsibility: 'Classifica l\'intento analitico della richiesta dell\'utente (aggregazione, filtro, tendenza, ecc.) e seleziona il modello Pandas corrispondente. I parametri del modello vengono estratti dal prompt dell\'utente e iniettati nel codice validato.',
            recommended: [
                { tier: 'Local', model: 'llama3.1:8b / mistral:7b', note: 'Il compito di classificazione è semplice — un modello da 8B funziona in modo affidabile a un costo molto inferiore.' },
                { tier: 'OpenRouter / OpenAI', model: 'gpt-4o-mini', note: 'Veloce, economico e preciso per la classificazione strutturata. Preferito per volumi elevati.' },
            ],
            tempGuide: 'Imposta a 0.0–0.05. La classificazione deve essere deterministica — la temperatura introduce variazioni non desiderate.',
        },
        {
            role: 'default',
            label: 'Default Fallback',
            color: '#f59e0b',
            icon: '💬',
            responsibility: 'Gestisce i turni conversazionali e le attività non indirizzate a uno specialista. Questo ruolo copre Q&A generali, chiarimenti e generazione di testo aperta.',
            recommended: [
                { tier: 'Local', model: 'llama3.2:3b / phi3:mini', note: 'Un modello leggero è sufficiente per le conversazioni generali. Preserva la VRAM per il coder e il supervisor.' },
                { tier: 'OpenRouter', model: 'mistral/mistral-small', note: 'Veloce ed economico. Buon equilibrio tra fluidità e velocità per l\'uso conversazionale.' },
                { tier: 'Anthropic', model: 'claude-haiku-4-5', note: 'Il modello Claude più veloce — latenza inferiore al secondo per risposte semplici e conversazionali.' },
            ],
            tempGuide: 'Una temperatura di 0.4–0.7 funziona bene qui. La conversazione beneficia della variazione naturale.',
        },
    ],
    tips: [
        { icon: '<i class="bi bi-key-fill"></i>', text: 'Le chiavi API sono archiviate in modo sicuro e non vengono mai inviate all\'LLM. Gestiscile tramite il link "Gestisci API Keys" o nella sidebar.' },
        { icon: '<i class="bi bi-plug-fill"></i>', text: 'Usa il pulsante "Testa" su ogni scheda prima di salvare per verificare che il modello sia raggiungibile e misurarne la latenza.' },
        { icon: '<i class="bi bi-clipboard-check"></i>', text: 'Puoi mischiare i provider — es., Anthropic per il Supervisor e OpenRouter per il Default.' },
        { icon: '<i class="bi bi-lightbulb-fill"></i>', text: 'Per endpoint personalizzati o self-hosted, seleziona "Custom" e fornisci l\'URL base compatibile con OpenAI.' },
    ],
};

class ModelsInfoModal extends HTMLElement {
    constructor() {
        super();
        this.attachShadow({ mode: 'open' });
        this._boundHandleKey = this._handleKeydown.bind(this);
    }

    connectedCallback() {
        this._render();
    }

    open() {
        this._renderPanel();
        this.shadowRoot.querySelector('.modal-backdrop').classList.add('visible');
        document.addEventListener('keydown', this._boundHandleKey);
    }

    close() {
        const backdrop = this.shadowRoot.querySelector('.modal-backdrop');
        if (backdrop) backdrop.classList.remove('visible');
        document.removeEventListener('keydown', this._boundHandleKey);
    }

    _handleKeydown(e) {
        if (e.key === 'Escape') this.close();
    }

    _renderPanel() {
        const panel = this.shadowRoot.querySelector('.modal-panel');
        if (!panel) return;

        const providersHtml = MODELS_INFO.providers.map(p => `
            <div class="provider-card">
                <div class="provider-header">
                    <span class="provider-icon" style="color:${p.color}">${p.icon}</span>
                    <span class="provider-name" style="color:${p.color}">${p.name}</span>
                </div>
                <p class="provider-desc">${p.desc}</p>
                <div class="provider-meta">
                    <div class="meta-row">
                        <span class="meta-label">Ideale per</span>
                        <span class="meta-value">${p.bestFor}</span>
                    </div>
                    <div class="meta-row">
                        <span class="meta-label">Compromessi</span>
                        <span class="meta-value">${p.tradeoffs}</span>
                    </div>
                </div>
            </div>
        `).join('');

        const rolesHtml = MODELS_INFO.roles.map(r => {
            const recsHtml = r.recommended.map(rec => `
                <div class="rec-row">
                    <span class="rec-tier">${rec.tier}</span>
                    <span class="rec-model">${rec.model}</span>
                    <span class="rec-note">${rec.note}</span>
                </div>
            `).join('');
            return `
            <div class="role-block">
                <div class="role-header">
                    <span class="role-emoji">${r.icon}</span>
                    <span class="role-label" style="color:${r.color}">${r.label}</span>
                </div>
                <p class="role-resp">${r.responsibility}</p>
                <div class="section-sublabel">Modelli Consigliati</div>
                <div class="rec-table">${recsHtml}</div>
                <div class="temp-guide">
                    <span class="temp-icon">🌡</span>
                    <span>${r.tempGuide}</span>
                </div>
            </div>`;
        }).join('');

        const tipsHtml = MODELS_INFO.tips.map(t => `
            <div class="tip-row">
                <span class="tip-icon">${t.icon}</span>
                <span class="tip-text">${t.text}</span>
            </div>
        `).join('');

        panel.innerHTML = `
            <div class="panel-header">
                <div class="panel-title-row">
                    <span class="panel-icon">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="22" height="22"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                    </span>
                    <h2 class="panel-title">Guida alla Configurazione dei Modelli</h2>
                </div>
                <button class="close-btn" id="models-modal-close-btn" aria-label="Close">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 6L6 18M6 6l12 12"/></svg>
                </button>
            </div>

            <div class="panel-body">
                <div class="info-section">
                    <div class="section-label">Panoramica</div>
                    <p class="section-text">${MODELS_INFO.overview.intro}</p>
                </div>

                <div class="info-section">
                    <div class="section-label">Provider</div>
                    <div class="providers-grid">${providersHtml}</div>
                </div>

                <div class="info-section">
                    <div class="section-label">Assegnazione Ruoli & Modelli Consigliati</div>
                    <div class="roles-list">${rolesHtml}</div>
                </div>

                <div class="info-section">
                    <div class="section-label">Suggerimenti & Best Practices</div>
                    <div class="tips-list">${tipsHtml}</div>
                </div>
            </div>
        `;

        panel.querySelector('#models-modal-close-btn').addEventListener('click', () => this.close());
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
                --accent: #0ea5e9;
            }

            .modal-backdrop {
                position: fixed; inset: 0; background: rgba(0,0,0,0.5); backdrop-filter: blur(8px);
                z-index: 1000; display: flex; justify-content: flex-end;
                opacity: 0; pointer-events: none;
                transition: opacity 0.3s cubic-bezier(0.4, 0, 0.2, 1);
            }
            .modal-backdrop.visible { opacity: 1; pointer-events: all; }

            .modal-panel {
                width: min(560px, 95vw); height: 100%; background: var(--color-panel);
                border-left: 1px solid var(--color-border); overflow-y: auto;
                transform: translateX(100%);
                transition: transform 0.4s cubic-bezier(0.16, 1, 0.3, 1);
                font-family: var(--font-main); color: var(--color-text);
                box-shadow: -20px 0 60px rgba(0,0,0,0.5);
                scrollbar-width: thin; scrollbar-color: rgba(255,255,255,0.1) transparent;
            }
            .modal-backdrop.visible .modal-panel { transform: translateX(0); }

            .panel-header {
                position: sticky; top: 0; z-index: 10;
                background: rgba(15, 23, 42, 0.9); backdrop-filter: blur(12px);
                border-bottom: 1px solid var(--color-border);
                padding: 1.5rem;
                display: flex; align-items: center; justify-content: space-between;
            }
            .panel-header::before {
                content: ''; position: absolute; top: 0; left: 0; right: 0; height: 3px;
                background: linear-gradient(90deg, #0ea5e9, #6366f1, #10b981, #f59e0b);
                box-shadow: 0 0 15px rgba(14,165,233,0.5);
            }
            .panel-title-row { display: flex; align-items: center; gap: 0.8rem; }
            .panel-icon { display: flex; color: var(--accent); }
            .panel-title { font-size: 1.05rem; font-weight: 700; margin: 0; letter-spacing: -0.01em; }

            .close-btn {
                background: rgba(255,255,255,0.03); border: 1px solid var(--color-border);
                color: var(--color-muted); width: 32px; height: 32px; border-radius: 6px;
                cursor: pointer; display: flex; align-items: center; justify-content: center;
                transition: all 0.2s;
            }
            .close-btn:hover { background: rgba(255,255,255,0.1); color: #fff; transform: translateY(-1px); }

            .panel-body { padding: 1.5rem; display: flex; flex-direction: column; gap: 2rem; }

            .info-section { display: flex; flex-direction: column; gap: 0.75rem; }
            .section-label {
                font-size: 0.63rem; text-transform: uppercase; letter-spacing: 0.15em;
                color: var(--color-muted); font-weight: 700;
            }
            .section-text { font-size: 0.85rem; line-height: 1.65; color: rgba(248,250,252,0.85); margin: 0; }

            /* Providers */
            .providers-grid { display: flex; flex-direction: column; gap: 0.85rem; }
            .provider-card {
                background: rgba(255,255,255,0.02); border: 1px solid var(--color-border);
                border-radius: 10px; padding: 1rem; display: flex; flex-direction: column; gap: 0.6rem;
                transition: background 0.2s, transform 0.2s;
            }
            .provider-card:hover { background: rgba(255,255,255,0.04); transform: translateY(-1px); }
            .provider-header { display: flex; align-items: center; gap: 0.6rem; }
            .provider-icon { display: flex; width: 18px; height: 18px; }
            .provider-icon svg { width: 100%; height: 100%; }
            .provider-name { font-size: 0.82rem; font-weight: 700; }
            .provider-desc { font-size: 0.77rem; line-height: 1.55; color: rgba(248,250,252,0.75); margin: 0; }
            .provider-meta { display: flex; flex-direction: column; gap: 0.4rem; }
            .meta-row { display: flex; gap: 0.5rem; font-size: 0.72rem; }
            .meta-label { color: var(--color-muted); flex-shrink: 0; min-width: 70px; font-weight: 600; }
            .meta-value { color: rgba(248,250,252,0.7); line-height: 1.4; }

            /* Roles */
            .roles-list { display: flex; flex-direction: column; gap: 1.25rem; }
            .role-block {
                background: rgba(255,255,255,0.015); border: 1px solid var(--color-border);
                border-radius: 10px; padding: 1rem; display: flex; flex-direction: column; gap: 0.7rem;
            }
            .role-header { display: flex; align-items: center; gap: 0.6rem; }
            .role-emoji { font-size: 1.2rem; line-height: 1; }
            .role-label { font-size: 0.88rem; font-weight: 700; }
            .role-resp { font-size: 0.77rem; line-height: 1.55; color: rgba(248,250,252,0.75); margin: 0; }

            .section-sublabel {
                font-size: 0.6rem; text-transform: uppercase; letter-spacing: 0.12em;
                color: var(--color-muted); font-weight: 700;
            }

            .rec-table { display: flex; flex-direction: column; gap: 0.45rem; }
            .rec-row {
                display: grid; grid-template-columns: 90px 1fr;
                gap: 0.4rem 0.6rem; font-size: 0.72rem;
                background: rgba(0,0,0,0.15); border-radius: 6px; padding: 0.5rem 0.7rem;
                align-items: start;
            }
            .rec-tier {
                color: var(--color-muted); font-weight: 600; grid-row: 1;
                white-space: nowrap; font-size: 0.67rem; text-transform: uppercase; letter-spacing: 0.06em;
                padding-top: 0.1rem;
            }
            .rec-model {
                grid-row: 1; font-family: var(--font-code); font-size: 0.7rem;
                color: var(--accent); font-weight: 600;
            }
            .rec-note {
                grid-column: 2; grid-row: 2; color: rgba(248,250,252,0.6); line-height: 1.45; font-size: 0.69rem;
            }

            .temp-guide {
                display: flex; gap: 0.5rem; align-items: flex-start;
                background: rgba(245,158,11,0.05); border: 1px solid rgba(245,158,11,0.15);
                border-radius: 6px; padding: 0.55rem 0.75rem; font-size: 0.73rem;
                color: rgba(248,250,252,0.7); line-height: 1.5;
            }
            .temp-icon { flex-shrink: 0; }

            /* Tips */
            .tips-list { display: flex; flex-direction: column; gap: 0.6rem; }
            .tip-row {
                display: flex; gap: 0.7rem; align-items: flex-start;
                background: rgba(255,255,255,0.02); border: 1px solid var(--color-border);
                border-radius: 8px; padding: 0.7rem 0.9rem;
                font-size: 0.77rem; line-height: 1.5; color: rgba(248,250,252,0.75);
            }
            .tip-icon { flex-shrink: 0; font-size: 1rem; }
        </style>

        <div class="modal-backdrop" id="models-info-backdrop">
            <div class="modal-panel" id="models-info-panel"></div>
        </div>
        `;

        this.shadowRoot.querySelector('.modal-backdrop').addEventListener('click', (e) => {
            if (e.target === this.shadowRoot.querySelector('.modal-backdrop')) this.close();
        });
    }
}

customElements.define('models-info-modal', ModelsInfoModal);
export default ModelsInfoModal;
