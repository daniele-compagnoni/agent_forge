/**
 * Percorso: frontend/js/components/ModelsPanel.js
 * Descrizione: Schermata "Modelli" — griglia 2×2 di card per-ruolo.
 *  Ogni card permette di scegliere provider, modello e temperature per
 *  supervisor / coder / pandas / default. Navigazione via store.currentView.
 */
import { store } from '../../store/index.js';
import { api } from '../../api/index.js';
import '../modals/ModelsInfoModal.js';

const ROLE_META = {
    supervisor: {
        label: 'Supervisor',
        icon: '🎯',
        color: '#0ea5e9',
        description: 'Routing e orchestrazione: decide quale agente specializzato attivare per ogni task.',
    },
    coder: {
        label: 'Python Coder',
        icon: '🐍',
        color: '#6366f1',
        description: 'Genera ed esegue codice Python con ciclo Actor-Critic automatico (fino a 5 retry).',
    },
    pandas: {
        label: 'Pandas Classifier',
        icon: '🐼',
        color: '#10b981',
        description: 'Classifica task di analisi dati e applica template di trasformazione DataFrame.',
    },
    sql: {
        label: 'SQL Query Agent',
        icon: '🗄️',
        color: '#f97316',
        description: 'Genera ed esegue query SQL/NoSQL con flusso generate→confirm→execute Human-in-the-Loop.',
    },
    default: {
        label: 'Default Fallback',
        icon: '💬',
        color: '#f59e0b',
        description: 'Risposta generale per conversazioni e task non delegati agli agenti specializzati.',
    },
};

const PROVIDER_LABELS = {
    openrouter: 'OpenRouter',
    openai:     'OpenAI',
    anthropic:  'Anthropic',
    ollama:     'Ollama',
    custom:     'Custom',
};

class ModelsPanel extends HTMLElement {
    constructor() {
        super();
        this._config = {};
        this._providers = {};
        this._sysConfig = {};
        this._modelsCache = {};
        this._prevView = null;
        this._unsubscribe = null;
    }

    connectedCallback() {
        this._renderShell();
        this._bindShellEvents();
        this._unsubscribe = store.subscribe((state) => this._onStateChange(state));
    }

    disconnectedCallback() {
        if (this._unsubscribe) this._unsubscribe();
    }

    _onStateChange(state) {
        if (state.currentView === 'models' && this._prevView !== 'models') {
            this._load();
        }
        this._prevView = state.currentView;
    }

    async _load() {
        const grid = this.querySelector('#mp-grid');
        if (grid) grid.innerHTML = '<div class="mp-loading">Caricamento configurazione...</div>';
        try {
            const [config, providers, sysResp] = await Promise.all([
                api.getModelsConfig(),
                api.getProviders(),
                api.getSystemConfig().catch(() => ({ config: {} })),
            ]);
            this._config = config;
            this._providers = providers;
            this._sysConfig = sysResp.config || {};
            this._renderCards();
            this._loadSandboxUI();
        } catch (err) {
            const grid = this.querySelector('#mp-grid');
            if (grid) grid.innerHTML = `<div class="mp-loading mp-error">Errore caricamento: ${err.message}</div>`;
        }
    }

    _renderShell() {
        this.innerHTML = `
        <style>
            .mp-wrapper {
                display: flex; flex-direction: column; flex: 1; min-height: 0;
                background: linear-gradient(-45deg, #010409, #070b14, #0b1221, #050810);
                background-size: 400% 400%; animation: ambientGlow 25s ease infinite alternate;
                overflow: hidden;
            }
            .mp-topbar {
                display: flex; align-items: center; gap: 1rem;
                padding: 0 1.5rem; height: var(--header-height);
                border-bottom: 1px solid var(--glass-border);
                background: linear-gradient(135deg, rgba(255,255,255,0.03) 0%, rgba(255,255,255,0.01) 100%);
                backdrop-filter: blur(24px); flex-shrink: 0;
            }
            .mp-back-btn {
                background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.1);
                color: var(--text-secondary); padding: 0.4rem 0.9rem; border-radius: var(--radius-md);
                cursor: pointer; font-size: 0.8rem; font-family: inherit;
                display: flex; align-items: center; gap: 0.4rem;
                transition: all var(--transition-smooth);
            }
            .mp-back-btn:hover { background: rgba(255,255,255,0.1); color: var(--text-primary); }
            .mp-topbar-title { font-size: 0.9rem; font-weight: 600; flex: 1; }
            .mp-topbar-sub   { font-size: 0.7rem; color: var(--text-secondary); }
            .mp-info-btn {
                background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.1);
                color: var(--text-secondary); width: 30px; height: 30px; border-radius: 50%;
                cursor: pointer; font-size: 0.82rem; font-weight: 700; font-family: inherit;
                display: flex; align-items: center; justify-content: center; flex-shrink: 0;
                transition: all var(--transition-smooth);
            }
            .mp-info-btn:hover { background: rgba(14,165,233,0.15); border-color: rgba(14,165,233,0.4); color: #0ea5e9; }
            .mp-content { flex: 1; overflow-y: auto; padding: 1.5rem; min-height: 0; }
            .mp-grid {
                display: grid; grid-template-columns: 1fr 1fr; gap: 1.25rem;
                max-width: 1000px; margin: 0 auto;
            }
            .mp-loading {
                text-align: center; color: var(--text-secondary);
                padding: 3rem; font-size: 0.85rem; grid-column: 1/-1;
            }
            .mp-error { color: var(--accent-error); }
            /* Card */
            .mp-card {
                background: rgba(255,255,255,0.025); border: 1px solid var(--glass-border);
                border-radius: var(--radius-lg); overflow: hidden;
                display: flex; flex-direction: column; transition: border-color var(--transition-smooth);
            }
            .mp-card:hover { border-color: rgba(255,255,255,0.12); }
            .mp-card-header {
                display: flex; align-items: flex-start; gap: 0.75rem;
                padding: 1rem 1.1rem 0.75rem;
                border-bottom: 1px solid var(--glass-border);
                background: rgba(255,255,255,0.015);
            }
            .mp-role-icon { font-size: 1.4rem; flex-shrink: 0; line-height: 1; padding-top: 2px; }
            .mp-card-title { font-size: 0.875rem; font-weight: 700; color: var(--text-primary); }
            .mp-card-desc  { font-size: 0.68rem; color: var(--text-muted); margin-top: 3px; line-height: 1.4; }
            .mp-card-body  { padding: 0.9rem 1.1rem; display: flex; flex-direction: column; gap: 0.75rem; flex: 1; }
            /* Fields */
            .mp-field { display: flex; flex-direction: column; gap: 0.3rem; }
            .mp-label {
                font-size: 0.69rem; color: var(--text-muted); font-weight: 500;
                display: flex; align-items: center; justify-content: space-between;
            }
            .mp-select, .mp-input {
                width: 100%; background: rgba(255,255,255,0.035); border: 1px solid var(--glass-border);
                border-radius: var(--radius-sm); color: var(--text-primary); font-size: 0.78rem;
                padding: 0.38rem 0.6rem; font-family: inherit; outline: none;
                transition: border-color var(--transition-fast);
            }
            .mp-select {
                appearance: none; cursor: pointer;
                background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='6' viewBox='0 0 10 6'%3E%3Cpath d='M0 0l5 6 5-6z' fill='%2394a3b8'/%3E%3C/svg%3E");
                background-repeat: no-repeat; background-position: right 0.6rem center;
                padding-right: 1.75rem;
            }
            .mp-select option { background: #0f172a; }
            .mp-select:focus, .mp-input:focus { border-color: rgba(14,165,233,0.5); background: rgba(14,165,233,0.04); }
            .mp-select:disabled, .mp-input:disabled { opacity: 0.4; cursor: not-allowed; }
            /* Temp slider (riusa variabili del sistema esistente) */
            .mp-slider-track {
                position: relative; height: 4px;
                background: rgba(255,255,255,0.08); border-radius: 2px; margin: 2px 0;
            }
            .mp-slider-fill {
                position: absolute; left: 0; top: 0; height: 100%;
                background: linear-gradient(90deg, var(--accent-secondary), var(--accent-primary));
                border-radius: 2px; pointer-events: none; transition: width 0.1s ease;
            }
            .mp-slider {
                position: absolute; inset: -6px 0; width: 100%; opacity: 0;
                cursor: pointer; z-index: 2; height: 16px; margin: 0;
            }
            .mp-slider-labels {
                display: flex; justify-content: space-between;
                font-size: 0.58rem; color: var(--text-muted); opacity: 0.6;
            }
            .mp-temp-value { color: var(--accent-primary); font-weight: 600; font-variant-numeric: tabular-nums; }
            .mp-model-spinner { font-size: 0.7rem; color: var(--text-muted); animation: spin 1s linear infinite; }
            @keyframes spin { to { transform: rotate(360deg); } }
            /* Test row */
            .mp-test-row { display: flex; align-items: center; gap: 0.6rem; margin-top: 0.1rem; }
            .mp-test-btn {
                background: rgba(14,165,233,0.1); border: 1px solid rgba(14,165,233,0.25);
                color: #0ea5e9; padding: 0.35rem 0.75rem; border-radius: var(--radius-sm);
                cursor: pointer; font-size: 0.75rem; font-family: inherit;
                transition: all var(--transition-fast); white-space: nowrap; flex-shrink: 0;
            }
            .mp-test-btn:hover:not(:disabled) { background: rgba(14,165,233,0.2); }
            .mp-test-btn:disabled { opacity: 0.5; cursor: not-allowed; }
            .mp-test-result { font-size: 0.72rem; font-weight: 500; }
            .mp-test-result.ok    { color: var(--accent-success); }
            .mp-test-result.error { color: var(--accent-error); }
            /* Card footer: active badge */
            .mp-card-status {
                display: flex; align-items: center; gap: 0.4rem;
                padding: 0.5rem 1.1rem;
                border-top: 1px solid var(--glass-border);
                background: rgba(255,255,255,0.01);
                font-size: 0.67rem; color: var(--text-muted);
            }
            .mp-status-dot { width: 6px; height: 6px; border-radius: 50%; flex-shrink: 0; }
            /* Bottom bar */
            .mp-footer {
                display: flex; align-items: center; justify-content: space-between;
                padding: 0.9rem 1.5rem; flex-shrink: 0;
                border-top: 1px solid var(--glass-border);
                background: rgba(1,4,9,0.6); backdrop-filter: blur(16px);
            }
            .mp-footer-hint { font-size: 0.72rem; color: var(--text-muted); }
            .mp-footer-hint a { color: var(--accent-primary); text-decoration: none; cursor: pointer; }
            .mp-footer-hint a:hover { text-decoration: underline; }
            .mp-save-btn {
                background: linear-gradient(135deg, var(--accent-primary), var(--accent-secondary));
                border: none; color: white; padding: 0.55rem 1.4rem;
                border-radius: var(--radius-md); cursor: pointer; font-size: 0.85rem;
                font-family: inherit; font-weight: 500;
                transition: all var(--transition-smooth); box-shadow: var(--shadow-soft);
            }
            .mp-save-btn:hover:not(:disabled) { transform: translateY(-1px) scale(1.02); box-shadow: var(--shadow-hover); }
            .mp-save-btn:disabled { opacity: 0.6; cursor: not-allowed; transform: none; }
            /* Responsive */
            @media (max-width: 700px) { .mp-grid { grid-template-columns: 1fr; } }
            /* Sandbox section */
            .mp-sandbox-section { margin: 1.5rem auto 0; max-width: 1000px; }
            .mp-section-divider {
                display: flex; align-items: center; gap: 0.6rem; margin-bottom: 1rem;
            }
            .mp-section-divider::before, .mp-section-divider::after {
                content: ''; flex: 1; height: 1px; background: rgba(245,158,11,0.25);
            }
            .mp-section-label {
                font-size: 0.68rem; font-weight: 600; text-transform: uppercase;
                letter-spacing: 0.08em; color: #f59e0b; white-space: nowrap;
            }
            .mp-sandbox-grid {
                display: grid; grid-template-columns: repeat(3, 1fr); gap: 1.25rem;
            }
            @media (max-width: 700px) { .mp-sandbox-grid { grid-template-columns: 1fr; } }
        </style>

        <div class="mp-wrapper">
            <div class="mp-topbar">
                <button class="mp-back-btn" id="mp-back">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="15 18 9 12 15 6"/></svg>
                    Torna alla Chat
                </button>
                <div style="flex:1">
                    <div class="mp-topbar-title">Configurazione Modelli</div>
                    <div class="mp-topbar-sub">Assegna provider e modello a ogni ruolo del sistema multi-agente</div>
                </div>
                <button class="mp-info-btn" id="mp-info-btn" title="Model configuration guide">?</button>
            </div>
            <div class="mp-content">
                <div class="mp-grid" id="mp-grid">
                    <div class="mp-loading">Caricamento...</div>
                </div>
                <div class="mp-sandbox-section" id="mp-sandbox">
                    <div class="mp-section-divider">
                        <span class="mp-section-label">🔒 Risorse Sandbox</span>
                    </div>
                    <div class="mp-sandbox-grid">
                        <div class="mp-field">
                            <label class="mp-label">Pool Size</label>
                            <input type="number" class="mp-input" id="mp-pool-size" min="1" max="10" step="1" value="3" placeholder="3">
                            <span style="font-size:0.62rem;color:var(--text-muted);margin-top:2px;display:block">Container pre-riscaldati (1–10)</span>
                        </div>
                        <div class="mp-field">
                            <label class="mp-label">Memory Limit</label>
                            <select class="mp-select" id="mp-sandbox-mem">
                                <option value="256m">256 MB</option>
                                <option value="512m">512 MB (default)</option>
                                <option value="1g">1 GB</option>
                                <option value="2g">2 GB</option>
                            </select>
                            <span style="font-size:0.62rem;color:var(--text-muted);margin-top:2px;display:block">RAM massima per container</span>
                        </div>
                        <div class="mp-field">
                            <label class="mp-label">
                                CPU Quota
                                <span class="mp-temp-value" id="mp-cpu-display">0.50 vCPU</span>
                            </label>
                            <div class="mp-slider-track">
                                <div class="mp-slider-fill" id="mp-cpu-fill" style="width:6.67%"></div>
                                <input type="range" class="mp-slider" id="mp-sandbox-cpu"
                                       min="0.25" max="4" step="0.25" value="0.5">
                            </div>
                            <div class="mp-slider-labels"><span>0.25</span><span>4.0</span></div>
                        </div>
                    </div>
                </div>
            </div>
            <div class="mp-footer">
                <span class="mp-footer-hint">
                    Nessuna key? <a id="mp-open-keys" href="#">Gestisci API Keys →</a>
                </span>
                <button class="mp-save-btn" id="mp-save"><i class="bi bi-floppy-fill" style="margin-right: 0.4rem;"></i> Salva Configurazione</button>
            </div>
        </div>
        `;
    }

    _bindShellEvents() {
        this.querySelector('#mp-back')?.addEventListener('click', () => {
            store.setState({ currentView: 'chat' });
        });
        this.querySelector('#mp-save')?.addEventListener('click', () => this._save());
        this.querySelector('#mp-info-btn')?.addEventListener('click', () => {
            document.getElementById('models-info-modal')?.open();
        });
        this.querySelector('#mp-open-keys')?.addEventListener('click', (e) => {
            e.preventDefault();
            document.getElementById('api-keys-modal')?.open();
        });

        // CPU Quota slider
        const cpuSlider = this.querySelector('#mp-sandbox-cpu');
        if (cpuSlider) {
            cpuSlider.addEventListener('input', () => {
                const val = parseFloat(cpuSlider.value);
                const fill    = this.querySelector('#mp-cpu-fill');
                const display = this.querySelector('#mp-cpu-display');
                if (fill)    fill.style.width = `${((val - 0.25) / (4 - 0.25)) * 100}%`;
                if (display) display.textContent = `${val.toFixed(2)} vCPU`;
            });
        }
    }

    // ── Card rendering ────────────────────────────────────────────────────────

    _renderCards() {
        const grid = this.querySelector('#mp-grid');
        if (!grid) return;

        grid.innerHTML = Object.entries(ROLE_META).map(([role, meta]) => {
            const cfg = this._config[role] || {};
            const provider  = cfg.provider  || 'openrouter';
            const model     = cfg.model     || '';
            const temp      = parseFloat(cfg.temperature ?? 0.1);
            const maxTokens = cfg.max_tokens || '';

            return `
            <div class="mp-card" data-role="${role}">
                <div class="mp-card-header">
                    <span class="mp-role-icon">${meta.icon}</span>
                    <div>
                        <div class="mp-card-title" style="color:${meta.color}">${meta.label}</div>
                        <div class="mp-card-desc">${meta.description}</div>
                    </div>
                </div>
                <div class="mp-card-body">

                    <div class="mp-field">
                        <label class="mp-label">Provider</label>
                        <select class="mp-select" data-role="${role}" data-field="provider">
                            ${this._providerOptions(provider)}
                        </select>
                    </div>

                    <div class="mp-field">
                        <label class="mp-label">
                            Modello
                            <span class="mp-model-spinner" data-role="${role}" style="display:none">⟳</span>
                        </label>
                        <input list="mp-dl-${role}" class="mp-input" data-role="${role}" data-field="model"
                               value="${model}" placeholder="Seleziona o digita modello">
                        <datalist id="mp-dl-${role}"></datalist>
                    </div>

                    <div class="mp-field">
                        <label class="mp-label">
                            Temperature
                            <span class="mp-temp-value" data-role="${role}">${temp.toFixed(2)}</span>
                        </label>
                        <div class="mp-slider-track">
                            <div class="mp-slider-fill" data-role="${role}" style="width:${temp * 100}%"></div>
                            <input type="range" class="mp-slider" data-role="${role}" data-field="temperature"
                                   min="0" max="1" step="0.05" value="${temp}">
                        </div>
                        <div class="mp-slider-labels"><span>0.0</span><span>1.0</span></div>
                    </div>

                    <div class="mp-field">
                        <label class="mp-label">
                            Max Tokens
                            <span style="font-size:0.6rem;opacity:0.6">vuoto = illimitato</span>
                        </label>
                        <input type="number" class="mp-input" data-role="${role}" data-field="max_tokens"
                               value="${maxTokens}" placeholder="Illimitato" min="0" step="128">
                    </div>

                    <div class="mp-test-row">
                        <button class="mp-test-btn" data-role="${role}">🔌 Testa</button>
                        <span class="mp-test-result" data-role="${role}"></span>
                    </div>

                </div>
                <div class="mp-card-status">
                    <span class="mp-status-dot" style="background:${meta.color}"></span>
                    <span class="mp-active-label" data-role="${role}">Attivo: ${model || '—'}</span>
                </div>
            </div>`;
        }).join('');

        this._bindCardEvents();

        // Carica modelli per il provider corrente di ogni card
        Object.keys(ROLE_META).forEach(role => {
            const cfg = this._config[role] || {};
            this._loadModels(role, cfg.provider || 'openrouter');
        });
    }

    _providerOptions(selected) {
        return Object.entries(PROVIDER_LABELS).map(([p, label]) => {
            const info = this._providers[p] || {};
            const unconfigured = !info.configured;
            const hint = p === 'ollama' ? ' (URL mancante)' : ' (key mancante)';
            return `<option value="${p}" ${selected === p ? 'selected' : ''} ${unconfigured ? 'disabled' : ''}>
                        ${label}${unconfigured ? hint : ''}
                    </option>`;
        }).join('');
    }

    _bindCardEvents() {
        // Provider change → ricarica modelli
        this.querySelectorAll('.mp-select[data-field="provider"]').forEach(sel => {
            sel.addEventListener('change', () => {
                const role = sel.dataset.role;
                const modelInput = this._getInput(role, 'model');
                if (modelInput) modelInput.value = '';
                this._loadModels(role, sel.value);
            });
        });

        // Temperature slider
        this.querySelectorAll('.mp-slider[data-field="temperature"]').forEach(slider => {
            slider.addEventListener('input', () => {
                const role = slider.dataset.role;
                const val = parseFloat(slider.value);
                const display = this.querySelector(`.mp-temp-value[data-role="${role}"]`);
                const fill    = this.querySelector(`.mp-slider-fill[data-role="${role}"]`);
                if (display) display.textContent = val.toFixed(2);
                if (fill)    fill.style.width = `${val * 100}%`;
            });
        });

        // Test button
        this.querySelectorAll('.mp-test-btn').forEach(btn => {
            btn.addEventListener('click', () => this._testRole(btn.dataset.role));
        });
    }

    async _loadModels(role, provider) {
        const datalist = this.querySelector(`#mp-dl-${role}`);
        const spinner  = this.querySelector(`.mp-model-spinner[data-role="${role}"]`);
        if (spinner) spinner.style.display = 'inline';

        if (this._modelsCache[provider]) {
            this._fillDatalist(datalist, this._modelsCache[provider]);
            if (spinner) spinner.style.display = 'none';
            return;
        }

        try {
            const data = await api.listModels(provider);
            this._modelsCache[provider] = data.models || [];
            this._fillDatalist(datalist, this._modelsCache[provider]);
        } catch {
            // Non bloccante: l'utente può digitare il modello manualmente
        } finally {
            if (spinner) spinner.style.display = 'none';
        }
    }

    _fillDatalist(datalist, models) {
        if (!datalist) return;
        datalist.innerHTML = models.map(m => `<option value="${m}">`).join('');
    }

    async _testRole(role) {
        const card     = this.querySelector(`.mp-card[data-role="${role}"]`);
        if (!card) return;
        const provider = this._getSelect(role, 'provider')?.value || 'openrouter';
        const model    = this._getInput(role, 'model')?.value || '';
        const btn      = card.querySelector('.mp-test-btn');
        const result   = card.querySelector('.mp-test-result');

        btn.disabled = true; btn.textContent = '⏳';
        if (result) { result.textContent = ''; result.className = 'mp-test-result'; }

        try {
            const data = await api.testModel(provider, model);
            if (result) { result.innerHTML = `<i class="bi bi-check-circle-fill"></i> ${data.latency_ms}ms`; result.className = 'mp-test-result ok'; }
        } catch (err) {
            if (result) { result.innerHTML = `<i class="bi bi-x-circle-fill"></i> ${err.message.slice(0, 70)}`; result.className = 'mp-test-result error'; }
        } finally {
            btn.disabled = false; btn.textContent = '🔌 Testa';
        }
    }

    // ── Save ──────────────────────────────────────────────────────────────────

    async _save() {
        const btn = this.querySelector('#mp-save');
        if (btn) { btn.disabled = true; btn.textContent = 'Salvataggio...'; }

        const config = {};
        for (const role of Object.keys(ROLE_META)) {
            const rawMaxTok = this._getInput(role, 'max_tokens')?.value;
            const maxTok    = rawMaxTok ? parseInt(rawMaxTok, 10) : null;
            config[role] = {
                provider:    this._getSelect(role, 'provider')?.value || 'openrouter',
                model:       this._getInput(role, 'model')?.value    || '',
                temperature: parseFloat(this._getSlider(role)?.value  ?? 0.1),
                max_tokens:  (maxTok && !isNaN(maxTok)) ? maxTok : null,
            };
        }

        const sandboxPayload = {
            pool_size:          parseInt(this.querySelector('#mp-pool-size')?.value, 10) || 3,
            sandbox_cpu_quota:  parseFloat(this.querySelector('#mp-sandbox-cpu')?.value) || 0.5,
            sandbox_mem_limit:  this.querySelector('#mp-sandbox-mem')?.value || '512m',
            skip_test: true,
        };

        try {
            await Promise.all([
                api.saveModelsConfig(config),
                api.updateSystemConfig(sandboxPayload),
            ]);
            this._config = config;
            for (const role of Object.keys(ROLE_META)) {
                const label = this.querySelector(`.mp-active-label[data-role="${role}"]`);
                if (label) label.textContent = `Attivo: ${config[role]?.model || '—'}`;
            }
            document.dispatchEvent(new CustomEvent('models:saved', { detail: config }));
            if (btn) { btn.innerHTML = '<i class="bi bi-check-circle-fill"></i> Salvato!'; }
            setTimeout(() => {
                if (btn) { btn.disabled = false; btn.innerHTML = '<i class="bi bi-floppy-fill" style="margin-right: 0.4rem;"></i> Salva Configurazione'; }
            }, 2000);
        } catch (err) {
            alert('Errore salvataggio: ' + err.message);
            if (btn) { btn.disabled = false; btn.innerHTML = '<i class="bi bi-floppy-fill" style="margin-right: 0.4rem;"></i> Salva Configurazione'; }
        }
    }

    // ── Sandbox UI ────────────────────────────────────────────────────────────

    _loadSandboxUI() {
        const cfg = this._sysConfig;
        const poolSize = this.querySelector('#mp-pool-size');
        if (poolSize) poolSize.value = cfg.pool_size ?? 3;

        const mem = this.querySelector('#mp-sandbox-mem');
        if (mem) mem.value = cfg.sandbox_mem_limit || '512m';

        const cpu     = this.querySelector('#mp-sandbox-cpu');
        const cpuFill = this.querySelector('#mp-cpu-fill');
        const cpuDisp = this.querySelector('#mp-cpu-display');
        if (cpu) {
            const val = parseFloat(cfg.sandbox_cpu_quota ?? 0.5);
            cpu.value = val;
            if (cpuFill) cpuFill.style.width = `${((val - 0.25) / (4 - 0.25)) * 100}%`;
            if (cpuDisp) cpuDisp.textContent  = `${val.toFixed(2)} vCPU`;
        }
    }

    // ── Helpers ───────────────────────────────────────────────────────────────

    _getSelect(role, field) {
        return this.querySelector(`.mp-select[data-role="${role}"][data-field="${field}"]`);
    }

    _getInput(role, field) {
        return this.querySelector(`.mp-input[data-role="${role}"][data-field="${field}"]`);
    }

    _getSlider(role) {
        return this.querySelector(`.mp-slider[data-role="${role}"][data-field="temperature"]`);
    }
}

customElements.define('models-panel', ModelsPanel);
export default ModelsPanel;
