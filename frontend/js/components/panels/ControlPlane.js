/**
 * Percorso: frontend/js/components/ControlPlane.js
 * Autori: Daniele Compagnoni, Michele Pio Forlani, Salvatore Iavarone
 *
 * Descrizione: Pannello laterale principale dell'interfaccia. Consente il caricamento dei file di sessione,
 *  la configurazione del database, la parametrizzazione dei timeout e dei retry degli agenti e la
 *  visualizzazione in tempo reale della telemetria di sistema (container Docker, GPU, memoria).
 */
import { store } from '../../store/index.js';
import { api } from '../../api/index.js';

class ControlPlane extends HTMLElement {
    constructor() {
        super();
        this._unsubscribe = null;
        this._prevFiles = [];
        this._prevMetrics = {};
        this._prevRuntimeConfig = {};
    }

    connectedCallback() {
        this._renderShell();
        this._bindStaticEvents();
        this._unsubscribe = store.subscribe((state) => this._onStateChange(state));
        // Render iniziale con lo stato corrente
        const state = store.getState();
        this._updateFileList(state.sessionFiles);
        this._updateMetrics(state.systemMetrics);
        this._updateControls(state.runtimeConfig);
        this._updateDbBadge(state.dbConfig);
    }

    disconnectedCallback() {
        if (this._unsubscribe) this._unsubscribe();
    }

    // ─────────────────────────────────────────────────────────
    // RENDER SHELL (struttura principale creata all'inizio)
    // ─────────────────────────────────────────────────────────
    _renderShell() {
        this.innerHTML = `
        <!-- Control Plane (moved to right sidebar) -->

        <!-- Control Plane Nav -->
        <nav class="sidebar-nav cp-nav">



            <!-- ── MODELLI LLM PER RUOLO ─────────────────────────────── -->
            <div class="cp-section">
                <button class="cp-section-header collapsed" data-target="section-models">
                    <span class="cp-section-icon">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/></svg>
                    </span>
                    <span class="cp-section-label">Modelli</span>
                    <span class="cp-section-chevron">›</span>
                </button>
                <div class="cp-section-body" id="section-models">
                    <button id="cp-models-btn" class="nav-btn cp-card-btn" style="color: #818cf8;">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2a5 5 0 1 0 5 5"/><path d="M17 7h5m-2.5-2.5 2.5 2.5-2.5 2.5"/><circle cx="9" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="15" cy="12" r="1"/><path d="M4 20a8 8 0 0 1 16 0"/></svg>
                        Configura per Ruolo
                    </button>
                    <button id="cp-apikeys-btn" class="nav-btn cp-card-btn" style="color: #f59e0b;">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0 3 3L22 7l-3-3m-3.5 3.5L19 4"/></svg>
                        Gestisci API Keys
                    </button>
                </div>
            </div>

            <!-- ── MODULO A: WORKSPACE ────────────────────────────────── -->
            <div class="cp-section">
                <button class="cp-section-header collapsed" data-target="section-workspace">
                    <span class="cp-section-icon"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path></svg></span>
                    <span class="cp-section-label">Workspace</span>
                    <span class="cp-section-badge" id="workspace-count-badge"></span>
                    <span class="cp-section-chevron">›</span>
                </button>
                <div class="cp-section-body" id="section-workspace">
                    <!-- Configurazione DB -->
                    <button id="cp-db-config-btn" class="nav-btn cp-card-btn">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"/><path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"/></svg>
                        Configura Database
                    </button>
                    <div id="cp-db-status" class="status-item" style="display:none;">
                        <span class="status-dot online"></span><span id="cp-db-label">Nessun DB</span>
                    </div>


                    <!-- Upload rapido file -->
                    <button id="cp-upload-trigger" class="nav-btn cp-card-btn" style="color: var(--accent-success);">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
                        Carica File
                    </button>
                    <input type="file" id="cp-file-input" accept=".csv,.json,.xlsx,.xls" style="display:none">

                    <!-- Lista file attivi -->
                    <div id="cp-file-list" class="cp-file-list"></div>

                    <!-- Svuota Workspace -->
                    <button id="cp-clear-workspace-btn" class="nav-btn cp-danger-btn cp-card-btn" style="margin-top:0.25rem;">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
                        Svuota Workspace
                    </button>
                </div>
            </div>

            <!-- ── MODULO B: TUNING AGENTI ────────────────────────────── -->
            <div class="cp-section">
                <button class="cp-section-header collapsed" data-target="section-tuning">
                    <span class="cp-section-icon"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="4" y1="21" x2="4" y2="14"></line><line x1="4" y1="10" x2="4" y2="3"></line><line x1="12" y1="21" x2="12" y2="12"></line><line x1="12" y1="8" x2="12" y2="3"></line><line x1="20" y1="21" x2="20" y2="16"></line><line x1="20" y1="12" x2="20" y2="3"></line><line x1="1" y1="14" x2="7" y2="14"></line><line x1="9" y1="8" x2="15" y2="8"></line><line x1="17" y1="16" x2="23" y2="16"></line></svg></span>
                    <span class="cp-section-label">Tuning Agenti</span>
                    <span class="cp-section-chevron">›</span>
                </button>
                <div class="cp-section-body" id="section-tuning">

                    <!-- Pulsante Globale Editor Persona -->
                    <button id="cp-prompt-editor-btn" class="nav-btn cp-card-btn" style="margin-bottom:1rem; color: #a78bfa;">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>
                        Editor Persona (Prompts)
                    </button>

                    <!-- Python Interpreter Agent -->
                    <div class="cp-agent-block">
                        <div class="cp-agent-header">
                            <span class="cp-agent-dot" style="background:#0ea5e9;"></span>
                            <span class="cp-agent-name">Python Interpreter</span>
                            <button class="cp-info-btn" data-agent="python_interpreter" title="Informazioni sull'agente">?</button>
                        </div>

                        <div class="cp-control" id="ctrl-timeout">
                            <label class="cp-control-label">
                                Execution Timeout
                                <span class="cp-control-value" id="timeout-value">60s</span>
                            </label>
                            <div class="cp-slider-track">
                                <input type="range" class="cp-slider" id="ctrl-timeout-input"
                                    min="5" max="120" step="5" value="60"
                                    aria-label="Execution timeout in secondi">
                                <div class="cp-slider-fill" id="timeout-fill"></div>
                            </div>
                            <div class="cp-slider-labels">
                                <span>5s</span><span>120s</span>
                            </div>
                        </div>

                        <div class="cp-control" id="ctrl-retries">
                            <label class="cp-control-label">
                                Max Actor-Critic Retries
                                <span class="cp-control-value" id="retries-value">3</span>
                            </label>
                            <div class="cp-stepper">
                                <button class="cp-stepper-btn" id="retries-dec" aria-label="Diminuisci retry">−</button>
                                <span class="cp-stepper-display" id="retries-display">3</span>
                                <button class="cp-stepper-btn" id="retries-inc" aria-label="Aumenta retry">+</button>
                            </div>
                        </div>

                        <div class="cp-control" id="ctrl-py-truncation">
                            <label class="cp-control-label">
                                Context Window Truncation
                                <span class="cp-control-value" id="py-truncation-value">4000</span>
                            </label>
                            <div class="cp-slider-track">
                                <input type="range" class="cp-slider" id="ctrl-py-truncation-input"
                                    min="2000" max="10000" step="500" value="4000"
                                    aria-label="Output truncation in caratteri">
                                <div class="cp-slider-fill" id="py-truncation-fill"></div>
                            </div>
                            <div class="cp-slider-labels">
                                <span>2000</span><span>10000</span>
                            </div>
                        </div>
                    </div>

                    <!-- Pandas Analysis Agent -->
                    <div class="cp-agent-block">
                        <div class="cp-agent-header">
                            <span class="cp-agent-dot" style="background:#6366f1;"></span>
                            <span class="cp-agent-name">Pandas Analysis</span>
                            <button class="cp-info-btn" data-agent="pandas_analysis" title="Informazioni sull'agente">?</button>
                        </div>

                        <div class="cp-control" id="ctrl-truncation">
                            <label class="cp-control-label" for="ctrl-truncation-input">
                                Output Truncation (righe)
                            </label>
                            <select class="cp-dropdown" id="ctrl-truncation-input" aria-label="Truncation righe output">
                                <option value="50">50 righe</option>
                                <option value="100" selected>100 righe</option>
                                <option value="500">500 righe</option>
                                <option value="1000">1000 righe</option>
                            </select>
                        </div>

                        <div class="cp-control" id="ctrl-strict">
                            <div class="cp-toggle-row">
                                <label class="cp-control-label" for="ctrl-strict-input">Strict Validation Mode</label>
                                <label class="cp-toggle">
                                    <input type="checkbox" id="ctrl-strict-input" aria-label="Strict validation mode">
                                    <span class="cp-toggle-slider"></span>
                                </label>
                            </div>
                            <p class="cp-control-hint">Fail-Fast: blocca al primo errore di validazione</p>
                        </div>
                    </div>

                    <!-- SQL Query Agent -->
                    <div class="cp-agent-block">
                        <div class="cp-agent-header">
                            <span class="cp-agent-dot" style="background:#10b981;"></span>
                            <span class="cp-agent-name">SQL Query Agent</span>
                            <button class="cp-info-btn" data-agent="sql_query" title="Informazioni sull'agente">?</button>
                        </div>

                        <div class="cp-control" id="ctrl-sql-timeout">
                            <label class="cp-control-label">
                                Query Timeout
                                <span class="cp-control-value" id="sql-timeout-value">30s</span>
                            </label>
                            <div class="cp-slider-track">
                                <input type="range" class="cp-slider" id="ctrl-sql-timeout-input"
                                    min="10" max="60" step="5" value="30"
                                    aria-label="Query timeout in secondi">
                                <div class="cp-slider-fill" id="sql-timeout-fill"></div>
                            </div>
                            <div class="cp-slider-labels">
                                <span>10s</span><span>60s</span>
                            </div>
                        </div>

                        <div class="cp-control" id="ctrl-sql-limit">
                            <label class="cp-control-label" for="ctrl-sql-limit-input">
                                Max Row Fetch
                            </label>
                            <select class="cp-dropdown" id="ctrl-sql-limit-input" aria-label="Max righe estratte">
                                <option value="50">50 righe</option>
                                <option value="100">100 righe</option>
                                <option value="500" selected>500 righe (Default)</option>
                                <option value="1000">1000 righe</option>
                            </select>
                        </div>
                    </div>
                </div>
            </div>

            <!-- ── MODULO C: TELEMETRIA ───────────────────────────────── -->
            <div class="cp-section">
                <button class="cp-section-header collapsed" data-target="section-telemetry">
                    <span class="cp-section-icon"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"></polyline></svg></span>
                    <span class="cp-section-label">Telemetria</span>
                    <span class="cp-section-chevron">›</span>
                </button>
                <div class="cp-section-body" id="section-telemetry">

                    <!-- LangGraph Visualizer -->
                    <button id="cp-langgraph-btn" class="nav-btn cp-card-btn" style="margin-bottom:1rem; color: #d946ef;">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><line x1="3.27" y1="6.96" x2="12" y2="12"/><line x1="12" y1="22.08" x2="12" y2="12"/><line x1="20.73" y1="6.96" x2="12" y2="12"/></svg>
                        Visualizza Grafo LangGraph
                    </button>

                    <!-- LLM Engine -->
                    <div class="cp-telemetry-group">
                        <div class="cp-telemetry-header" style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.5rem;">
                            <div class="cp-telemetry-label" style="margin-bottom: 0;">LLM Engine</div>
                            <button class="cp-info-telemetry-btn cp-info-btn" data-telemetry="llm_engine" title="Info metriche">?</button>
                        </div>
                        <div class="cp-metric-row">
                            <span class="cp-status-dot" id="llm-dot"></span>
                            <span class="cp-metric-text" id="llm-status-text">—</span>
                        </div>
                        <div class="cp-context-bar-wrapper">
                            <div class="cp-context-bar-label">
                                <span>Context Window</span>
                                <span id="context-usage-label">— / —</span>
                            </div>
                            <div class="cp-context-bar-track">
                                <div class="cp-context-bar-fill" id="context-bar-fill" style="width:0%"></div>
                            </div>
                        </div>
                        <div class="cp-metric-row" style="margin-top: 0.5rem; justify-content: space-between; font-size: 0.75rem; color: var(--text-secondary);">
                            <div>TTFT: <strong id="llm-ttft-label" style="color: var(--text-primary);">—</strong></div>
                            <div>TPS: <strong id="llm-tps-label" style="color: var(--text-primary);">—</strong></div>
                        </div>
                    </div>

                    <!-- Sandbox Pool -->
                    <div class="cp-telemetry-group">
                        <div class="cp-telemetry-header" style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.5rem;">
                            <div class="cp-telemetry-label" style="margin-bottom: 0;">Sandbox (Docker)</div>
                            <button class="cp-info-telemetry-btn cp-info-btn" data-telemetry="sandbox_docker" title="Info metriche">?</button>
                        </div>
                        <div class="cp-metric-row">
                            <div class="cp-pool-indicators" id="pool-indicators"></div>
                            <span class="cp-metric-text" id="pool-status-text">—</span>
                        </div>
                        <div id="sandbox-containers-list" style="margin-top: 0.5rem; display: flex; flex-direction: column; gap: 0.25rem;">
                            <!-- Populated dynamically -->
                        </div>
                    </div>

                    <!-- Host Hardware -->
                    <div class="cp-telemetry-group">
                        <div class="cp-telemetry-header" style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.5rem;">
                            <div class="cp-telemetry-label" style="margin-bottom: 0;">Gateway Host</div>
                            <button class="cp-info-telemetry-btn cp-info-btn" data-telemetry="gateway_host" title="Info metriche">?</button>
                        </div>
                        <div class="cp-context-bar-wrapper">
                            <div class="cp-context-bar-label">
                                <span>CPU</span>
                                <span id="host-cpu-label">0%</span>
                            </div>
                            <div class="cp-context-bar-track">
                                <div class="cp-context-bar-fill" id="host-cpu-fill" style="width:0%"></div>
                            </div>
                        </div>
                        <div class="cp-context-bar-wrapper" style="margin-top: 0.5rem;">
                            <div class="cp-context-bar-label">
                                <span>RAM</span>
                                <span id="host-ram-label">0%</span>
                            </div>
                            <div class="cp-context-bar-track">
                                <div class="cp-context-bar-fill" id="host-ram-fill" style="width:0%"></div>
                            </div>
                        </div>
                    </div>

                </div>
            </div>

        </nav>

        <!-- Footer -->
        <footer class="sidebar-footer">
            <p>© 2026 Sapienza Università</p>
        </footer>
        `;
    }

    // ─────────────────────────────────────────────────────────
    // BIND EVENTI STATICI (click e trascinamenti che non cambiano)
    // ─────────────────────────────────────────────────────────
    _bindStaticEvents() {
        // Accordion sezioni
        this.querySelectorAll('.cp-section-header').forEach(btn => {
            btn.addEventListener('click', () => {
                const targetId = btn.getAttribute('data-target');
                const body = this.querySelector(`#${targetId}`);
                const isCollapsed = btn.classList.contains('collapsed');
                btn.classList.toggle('collapsed', !isCollapsed);
                body.classList.toggle('open', isCollapsed);
            });
        });


        // Configura Database
        this.querySelector('#cp-db-config-btn').addEventListener('click', () => {
            const modal = document.getElementById('db-config-modal');
            if (modal) modal.open();
        });


        // Editor Persona (Prompts)
        this.querySelector('#cp-prompt-editor-btn').addEventListener('click', () => {
            const modal = document.getElementById('prompt-modal');
            if (modal) modal.open();
        });

        // Configura Modelli → naviga alla schermata Models
        this.querySelector('#cp-models-btn')?.addEventListener('click', () => {
            store.setState({ currentView: 'models' });
        });

        // Gestisci API Keys → apre modal
        this.querySelector('#cp-apikeys-btn')?.addEventListener('click', () => {
            const modal = document.getElementById('api-keys-modal');
            if (modal) modal.open();
        });

        // Grafo LangGraph
        this.querySelector('#cp-langgraph-btn').addEventListener('click', () => {
            const modal = document.getElementById('langgraph-modal');
            if (modal) modal.open();
        });

        // Upload File
        const uploadTrigger = this.querySelector('#cp-upload-trigger');
        const fileInput = this.querySelector('#cp-file-input');
        uploadTrigger.addEventListener('click', () => fileInput.click());
        fileInput.addEventListener('change', (e) => this._handleFileUpload(e));

        // Clear Workspace
        this.querySelector('#cp-clear-workspace-btn').addEventListener('click', () => {
            if (confirm('Svuotare il workspace? Tutti i file verranno rimossi dal contesto.')) {
                api.clearSession();
            }
        });

        // Slider Timeout
        const timeoutInput = this.querySelector('#ctrl-timeout-input');
        timeoutInput.addEventListener('input', () => {
            const val = parseInt(timeoutInput.value);
            this.querySelector('#timeout-value').textContent = `${val}s`;
            this._updateSliderFill(timeoutInput, 'timeout-fill', 5, 120);
            store.setRuntimeConfig({ python_agent: { timeout: val } });
            this._flashControl('ctrl-timeout');
        });
        // Init fill
        this._updateSliderFill(timeoutInput, 'timeout-fill', 5, 120);

        // Stepper Retries
        let retries = store.getState().runtimeConfig.python_agent.max_retries;
        const retriesDisplay = this.querySelector('#retries-display');
        const retriesValue = this.querySelector('#retries-value');

        this.querySelector('#retries-dec').addEventListener('click', () => {
            if (retries > 1) {
                retries--;
                retriesDisplay.textContent = retries;
                retriesValue.textContent = retries;
                store.setRuntimeConfig({ python_agent: { max_retries: retries } });
                this._flashControl('ctrl-retries');
            }
        });
        this.querySelector('#retries-inc').addEventListener('click', () => {
            if (retries < 5) {
                retries++;
                retriesDisplay.textContent = retries;
                retriesValue.textContent = retries;
                store.setRuntimeConfig({ python_agent: { max_retries: retries } });
                this._flashControl('ctrl-retries');
            }
        });

        // Slider Truncation (Python)
        const pyTruncationInput = this.querySelector('#ctrl-py-truncation-input');
        if (pyTruncationInput) {
            pyTruncationInput.addEventListener('input', () => {
                const val = parseInt(pyTruncationInput.value);
                this.querySelector('#py-truncation-value').textContent = val;
                this._updateSliderFill(pyTruncationInput, 'py-truncation-fill', 2000, 10000);
                store.setRuntimeConfig({ python_agent: { truncation: val } });
                this._flashControl('ctrl-py-truncation');
            });
            // Init fill
            this._updateSliderFill(pyTruncationInput, 'py-truncation-fill', 2000, 10000);
        }

        // Dropdown Truncation
        const truncationInput = this.querySelector('#ctrl-truncation-input');
        truncationInput.addEventListener('change', () => {
            const val = parseInt(truncationInput.value);
            store.setRuntimeConfig({ pandas_agent: { truncation: val } });
            this._flashControl('ctrl-truncation');
        });

        // Toggle Strict Mode
        const strictInput = this.querySelector('#ctrl-strict-input');
        strictInput.addEventListener('change', () => {
            store.setRuntimeConfig({ pandas_agent: { strict_mode: strictInput.checked } });
            this._flashControl('ctrl-strict');
        });

        // SQL Agent Controls
        const sqlTimeoutInput = this.querySelector('#ctrl-sql-timeout-input');
        if (sqlTimeoutInput) {
            sqlTimeoutInput.addEventListener('input', () => {
                const val = parseInt(sqlTimeoutInput.value);
                this.querySelector('#sql-timeout-value').textContent = `${val}s`;
                this._updateSliderFill(sqlTimeoutInput, 'sql-timeout-fill', 10, 60);
                store.setRuntimeConfig({ sql_agent: { query_timeout: val } });
                this._flashControl('ctrl-sql-timeout');
            });
            this._updateSliderFill(sqlTimeoutInput, 'sql-timeout-fill', 10, 60);
        }

        const sqlLimitInput = this.querySelector('#ctrl-sql-limit-input');
        if (sqlLimitInput) {
            sqlLimitInput.addEventListener('change', () => {
                store.setRuntimeConfig({ sql_agent: { max_rows: parseInt(sqlLimitInput.value) } });
                this._flashControl('ctrl-sql-limit');
            });
        }

        // Bottoni Info (?) Agenti
        this.querySelectorAll('.cp-info-btn:not(.cp-info-telemetry-btn)').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const agentId = btn.getAttribute('data-agent');
                const modal = document.getElementById('agent-info-modal');
                if (modal) modal.open(agentId);
            });
        });

        // Bottoni Info (?) Telemetria
        this.querySelectorAll('.cp-info-telemetry-btn').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const telemetryId = btn.getAttribute('data-telemetry');
                const modal = document.getElementById('telemetry-info-modal');
                if (modal) modal.open(telemetryId);
            });
        });
    }

    // ─────────────────────────────────────────────────────────
    // GESTIONE UPLOAD FILE (invio al gateway)
    // ─────────────────────────────────────────────────────────
    async _handleFileUpload(e) {
        const file = e.target.files[0];
        if (!file) return;
        e.target.value = ''; // Reset per permettere ricarica dello stesso file

        const tempId = `tmp_${Date.now()}`;
        const ext = file.name.split('.').pop().toLowerCase();
        const svgBase = 'width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"';
        const iconMap = {
            csv: `<svg ${svgBase}><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="16" y2="17"/><polyline points="10 9 9 9 8 9"/></svg>`,
            json: `<svg ${svgBase}><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><path d="M10 13l-2 2 2 2"/><path d="M14 17l2-2-2-2"/></svg>`,
            xlsx: `<svg ${svgBase}><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><rect x="8" y="12" width="8" height="6"/><path d="M8 15h8"/><path d="M12 12v6"/></svg>`,
            xls: `<svg ${svgBase}><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><rect x="8" y="12" width="8" height="6"/><path d="M8 15h8"/><path d="M12 12v6"/></svg>`
        };
        const defIcon = `<svg ${svgBase}><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>`;
        const icon = iconMap[ext] || defIcon;

        // Aggiunge il file alla lista in stato "loading"
        store.addSessionFile({
            id: tempId,
            name: file.name,
            size: file.size,
            icon,
            status: 'uploading',
            autoProfile: false,
            profile: null
        });

        try {
            const result = await api.uploadFile(file, (pct) => {
                store.updateSessionFile(tempId, { progress: pct });
            });

            const fileId = result.file_id;
            store.updateSessionFile(tempId, {
                id: fileId,
                status: 'ready',
                progress: 100
            });
        } catch (err) {
            store.updateSessionFile(tempId, { status: 'error', error: err.message });
            setTimeout(() => store.removeSessionFile(tempId), 3000);
        }
    }

    // ─────────────────────────────────────────────────────────
    // AGGIORNAMENTI MIRATI (evitiamo di ricaricare tutto)
    // ─────────────────────────────────────────────────────────
    _onStateChange(state) {
        // File list: solo se i file sono cambiati
        const filesChanged = state.sessionFiles !== this._prevFiles;
        if (filesChanged) {
            this._prevFiles = state.sessionFiles;
            this._updateFileList(state.sessionFiles);
            this._updateWorkspaceBadge(state.sessionFiles.length);
        }

        // Metrics: solo se le metriche sono cambiate
        const metricsChanged = state.systemMetrics !== this._prevMetrics;
        if (metricsChanged) {
            this._prevMetrics = state.systemMetrics;
            this._updateMetrics(state.systemMetrics);
        }

        // DB config badge
        this._updateDbBadge(state.dbConfig);
    }

    _updateWorkspaceBadge(count) {
        const badge = this.querySelector('#workspace-count-badge');
        if (!badge) return;
        if (count > 0) {
            badge.textContent = count;
            badge.style.display = 'inline-flex';
        } else {
            badge.style.display = 'none';
        }
    }

    _updateDbBadge(dbConfig) {
        const statusEl = this.querySelector('#cp-db-status');
        const labelEl = this.querySelector('#cp-db-label');
        if (!statusEl || !labelEl) return;
        if (dbConfig && dbConfig.db_type) {
            statusEl.style.display = 'flex';
            labelEl.textContent = `DB: ${dbConfig.db_type}`;
        } else {
            statusEl.style.display = 'none';
        }
    }

    _updateFileList(files) {
        const container = this.querySelector('#cp-file-list');
        if (!container) return;

        if (files.length === 0) {
            container.innerHTML = `<div class="cp-file-empty">Nessun file nel workspace</div>`;
            return;
        }

        // Aggiorna/crea solo gli item necessari invece di ricreare tutto
        container.innerHTML = files.map(f => {
            const sizeStr = this._formatSize(f.size);
            const statusClass = f.status === 'error' ? 'file-status-error'
                : f.status === 'uploading' ? 'file-status-uploading'
                : 'file-status-ready';

            const progressBar = f.status === 'uploading'
                ? `<div class="file-progress"><div class="file-progress-fill" style="width:${f.progress || 0}%"></div></div>`
                : '';

            return `
            <div class="cp-file-item ${statusClass}" data-file-id="${f.id}">
                <div class="file-row">
                    <span class="file-icon">${f.icon || '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>'}</span>
                    <div class="file-info">
                        <span class="file-name" title="${f.name}">${f.name}</span>
                        <span class="file-meta">${sizeStr}</span>
                    </div>
                    <div class="file-actions">
                        <label class="cp-toggle mini" title="Includi nel contesto">
                            <input type="checkbox" class="file-profile-toggle" data-id="${f.id}" ${f.autoProfile ? 'checked' : ''} aria-label="Attiva per ${f.name}">
                            <span class="cp-toggle-slider"></span>
                        </label>
                        <button class="file-trash-btn" data-id="${f.id}" title="Rimuovi dal workspace" aria-label="Rimuovi ${f.name}">
                            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
                        </button>
                    </div>
                </div>
                ${progressBar}
            </div>`;
        }).join('');

        // Bind eventi dinamici sui nuovi elementi
        container.querySelectorAll('.file-trash-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const id = btn.getAttribute('data-id');
                store.removeSessionFile(id);
            });
        });

        // Toggle: aggiorna solo il flag autoProfile nello store (nessuna profilazione)
        container.querySelectorAll('.file-profile-toggle').forEach(chk => {
            chk.addEventListener('change', () => {
                const id = chk.getAttribute('data-id');
                store.updateSessionFile(id, { autoProfile: chk.checked });
            });
        });
    }

    _updateMetrics(metrics) {
        // LLM Status dot
        const dot = this.querySelector('#llm-dot');
        const statusText = this.querySelector('#llm-status-text');
        if (dot && statusText) {
            dot.className = 'cp-status-dot unknown';
            statusText.textContent = '—';
        }

        // Context Saturation Bar
        const barFill = this.querySelector('#context-bar-fill');
        const usageLabel = this.querySelector('#context-usage-label');
        if (barFill && usageLabel) {
            const usage = metrics.context_usage || 0;
            const max = metrics.context_max || 8192;
            const pct = Math.min(100, Math.round((usage / max) * 100));
            barFill.style.width = `${pct}%`;
            // Colore progressivo: verde < 70%, giallo 70-90%, rosso > 90%
            barFill.className = 'cp-context-bar-fill' + (pct > 90 ? ' critical' : pct > 70 ? ' warning' : '');
            usageLabel.textContent = usage > 0 ? `${usage.toLocaleString()} / ${max.toLocaleString()}` : '— / —';
        }

        // LLM Performance (TTFT, TPS)
        const ttftLabel = this.querySelector('#llm-ttft-label');
        const tpsLabel = this.querySelector('#llm-tps-label');
        if (ttftLabel && tpsLabel) {
            ttftLabel.textContent = metrics.ttft ? `${metrics.ttft}s` : '—';
            tpsLabel.textContent = metrics.tps ? metrics.tps : '—';
        }

        // Sandbox Pool
        const poolIndicators = this.querySelector('#pool-indicators');
        const poolStatusText = this.querySelector('#pool-status-text');
        const containersList = this.querySelector('#sandbox-containers-list');
        if (poolIndicators && poolStatusText) {
            const ready = metrics.sandbox_pool_ready || 0;
            const total = metrics.sandbox_pool_total || 3;
            poolIndicators.innerHTML = Array.from({ length: total }, (_, i) =>
                `<span class="cp-pool-dot ${i < ready ? 'ready' : 'empty'}"></span>`
            ).join('');
            poolStatusText.textContent = `${ready}/${total} pronti`;
        }
        if (containersList) {
            const containers = metrics.sandbox_containers || [];
            if (containers.length === 0) {
                containersList.innerHTML = '';
            } else {
                containersList.innerHTML = containers.map(c => `
                    <div class="cp-sandbox-row">
                        <span class="cp-sandbox-row-id">${c.id.substring(0, 12)}</span>
                        <div class="cp-sandbox-row-metrics">
                            <span>CPU: <span class="metric-val${c.cpu_percent > 80 ? ' danger' : ''}">${c.cpu_percent}%</span></span>
                            <span>RAM: <span class="metric-val">${c.mem_mb} MB</span></span>
                        </div>
                    </div>
                `).join('');
            }
        }

        // Host Hardware
        const hostCpuFill = this.querySelector('#host-cpu-fill');
        const hostCpuLabel = this.querySelector('#host-cpu-label');
        if (hostCpuFill && hostCpuLabel) {
            const cpu = metrics.host_cpu || 0;
            hostCpuFill.style.width = `${cpu}%`;
            hostCpuFill.className = 'cp-context-bar-fill' + (cpu > 90 ? ' critical' : cpu > 70 ? ' warning' : '');
            hostCpuLabel.textContent = `${cpu.toFixed(1)}%`;
        }

        const hostRamFill = this.querySelector('#host-ram-fill');
        const hostRamLabel = this.querySelector('#host-ram-label');
        if (hostRamFill && hostRamLabel) {
            const ram = metrics.host_ram || 0;
            hostRamFill.style.width = `${ram}%`;
            hostRamFill.className = 'cp-context-bar-fill' + (ram > 90 ? ' critical' : ram > 70 ? ' warning' : '');
            hostRamLabel.textContent = `${ram.toFixed(1)}%`;
        }
    }

    _updateControls(config) {
        const pythonCfg = config.python_agent || {};
        const pandasCfg = config.pandas_agent || {};
        const sqlCfg    = config.sql_agent    || {};

        const timeoutInput = this.querySelector('#ctrl-timeout-input');
        const timeoutValue = this.querySelector('#timeout-value');
        if (timeoutInput && pythonCfg.timeout !== undefined) {
            timeoutInput.value = pythonCfg.timeout;
            if (timeoutValue) timeoutValue.textContent = `${pythonCfg.timeout}s`;
            this._updateSliderFill(timeoutInput, 'timeout-fill', 5, 120);
        }

        const retriesDisplay = this.querySelector('#retries-display');
        const retriesValue = this.querySelector('#retries-value');
        if (retriesDisplay && pythonCfg.max_retries !== undefined) {
            retriesDisplay.textContent = pythonCfg.max_retries;
            if (retriesValue) retriesValue.textContent = pythonCfg.max_retries;
        }

        const pyTruncationInput = this.querySelector('#ctrl-py-truncation-input');
        const pyTruncationValue = this.querySelector('#py-truncation-value');
        if (pyTruncationInput && pythonCfg.truncation !== undefined) {
            pyTruncationInput.value = pythonCfg.truncation;
            if (pyTruncationValue) pyTruncationValue.textContent = pythonCfg.truncation;
            this._updateSliderFill(pyTruncationInput, 'py-truncation-fill', 2000, 10000);
        }

        const truncationInput = this.querySelector('#ctrl-truncation-input');
        if (truncationInput && pandasCfg.truncation !== undefined) {
            truncationInput.value = pandasCfg.truncation;
        }

        const strictInput = this.querySelector('#ctrl-strict-input');
        if (strictInput && pandasCfg.strict_mode !== undefined) {
            strictInput.checked = !!pandasCfg.strict_mode;
        }

        const sqlTimeoutInput = this.querySelector('#ctrl-sql-timeout-input');
        const sqlTimeoutValue = this.querySelector('#sql-timeout-value');
        if (sqlTimeoutInput && sqlCfg.query_timeout !== undefined) {
            sqlTimeoutInput.value = sqlCfg.query_timeout;
            if (sqlTimeoutValue) sqlTimeoutValue.textContent = `${sqlCfg.query_timeout}s`;
            this._updateSliderFill(sqlTimeoutInput, 'sql-timeout-fill', 10, 60);
        }

        const sqlLimitInput = this.querySelector('#ctrl-sql-limit-input');
        if (sqlLimitInput && sqlCfg.max_rows !== undefined) {
            sqlLimitInput.value = sqlCfg.max_rows;
        }
    }

    // ─────────────────────────────────────────────────────────
    // COSE UTILI VARIE
    // ─────────────────────────────────────────────────────────
    _updateSliderFill(input, fillId, min, max) {
        const fill = this.querySelector(`#${fillId}`);
        if (!fill) return;
        const pct = ((input.value - min) / (max - min)) * 100;
        fill.style.width = `${pct}%`;
    }

    _flashControl(controlId) {
        const el = this.querySelector(`#${controlId}`);
        if (!el) return;
        el.classList.add('cp-updated');
        setTimeout(() => el.classList.remove('cp-updated'), 700);
    }

    _formatSize(bytes) {
        if (!bytes) return '';
        if (bytes < 1024) return `${bytes} B`;
        if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
        return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    }
}

customElements.define('control-plane', ControlPlane);
export default ControlPlane;
