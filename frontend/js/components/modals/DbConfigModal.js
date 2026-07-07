/**
 * Percorso: frontend/js/components/DbConfigModal.js
 * Autori: Daniele Compagnoni, Michele Pio Forlani, Salvatore Iavarone
 *
 * Descrizione: Pannello di configurazione per i parametri di connessione ai database supportati (PostgreSQL, MySQL, SQLite, Supabase).
 *  Le credenziali risiedono in memoria volatile ed espirano al termine della sessione per garantire la massima sicurezza.
 */
import { store } from '../../store/index.js';
import { api } from '../../api/index.js';

class DbConfigModal extends HTMLElement {
    constructor() {
        super();
        this.isOpen = false;
    }

    connectedCallback() {
        this.render();
        this.setupEventListeners();
        // Carica config salvata in sessione (se presente)
        const saved = sessionStorage.getItem('model_db_config');
        if (saved) {
            try {
                const config = JSON.parse(saved);
                store.setState({ dbConfig: config });
            } catch (e) { /* ignora */ }
        }
    }

    render() {
        this.innerHTML = `
        <style>
            .db-modal-overlay {
                display: none;
                position: fixed;
                inset: 0;
                background: rgba(2, 6, 23, 0.85);
                backdrop-filter: blur(8px);
                -webkit-backdrop-filter: blur(8px);
                z-index: 1000;
                align-items: center;
                justify-content: center;
                animation: fadeIn 0.2s ease;
            }
            .db-modal-overlay.open {
                display: flex;
            }
            @keyframes fadeIn {
                from { opacity: 0; }
                to { opacity: 1; }
            }
            @keyframes slideUp {
                from { transform: translateY(20px) scale(0.98); opacity: 0; }
                to { transform: translateY(0) scale(1); opacity: 1; }
            }
            .db-modal {
                background: rgba(10, 15, 28, 0.95);
                backdrop-filter: blur(24px);
                -webkit-backdrop-filter: blur(24px);
                border: 1px solid var(--glass-border);
                border-top: 1px solid var(--glass-border-light);
                border-left: 1px solid var(--glass-border-light);
                border-radius: var(--radius-xl);
                padding: 0;
                width: 520px;
                max-width: 95vw;
                max-height: 90vh;
                overflow: hidden;
                box-shadow: var(--shadow-glass);
                animation: slideUp 0.25s cubic-bezier(0.16, 1, 0.3, 1);
                display: flex;
                flex-direction: column;
            }
            .db-modal-header {
                display: flex;
                align-items: center;
                justify-content: space-between;
                padding: 1.25rem 1.5rem;
                border-bottom: 1px solid rgba(255,255,255,0.07);
                background: linear-gradient(135deg, rgba(14,165,233,0.08) 0%, rgba(99,102,241,0.05) 100%);
                flex-shrink: 0;
            }
            .db-modal-title {
                display: flex;
                align-items: center;
                gap: 0.75rem;
            }
            .db-modal-icon {
                width: 36px;
                height: 36px;
                border-radius: 8px;
                background: linear-gradient(135deg, #0ea5e9, #6366f1);
                display: flex;
                align-items: center;
                justify-content: center;
                flex-shrink: 0;
            }
            .db-modal-header h2 {
                font-size: 1rem;
                font-weight: 600;
                color: #f8fafc;
            }
            .db-modal-header p {
                font-size: 0.72rem;
                color: #94a3b8;
                margin-top: 2px;
            }
            .db-modal-close {
                background: rgba(255,255,255,0.05);
                border: 1px solid rgba(255,255,255,0.08);
                color: #94a3b8;
                width: 32px;
                height: 32px;
                border-radius: var(--radius-sm);
                cursor: pointer;
                display: flex;
                align-items: center;
                justify-content: center;
                transition: all var(--transition-smooth);
            }
            .db-modal-close:hover {
                background: rgba(244,63,94,0.15);
                color: #f43f5e;
                border-color: rgba(244,63,94,0.3);
                transform: translateY(-1px);
            }
            .db-modal-body {
                padding: 1.25rem 1.5rem;
                overflow-y: auto;
                flex: 1;
            }
            .db-type-grid {
                display: grid;
                grid-template-columns: repeat(2, 1fr);
                gap: 0.5rem;
                margin-bottom: 1.25rem;
            }
            .db-type-btn {
                background: rgba(255,255,255,0.03);
                border: 1px solid rgba(255,255,255,0.08);
                border-radius: var(--radius-md);
                padding: 0.6rem 0.5rem;
                cursor: pointer;
                text-align: center;
                transition: all var(--transition-smooth);
                color: #94a3b8;
                font-size: 0.75rem;
                font-family: inherit;
                display: flex;
                flex-direction: column;
                align-items: center;
                gap: 0.35rem;
            }
            .db-type-btn:hover {
                background: rgba(14,165,233,0.08);
                border-color: rgba(14,165,233,0.2);
                color: #f8fafc;
                transform: translateY(-1px);
            }
            .db-type-btn.active {
                background: rgba(14,165,233,0.12);
                border-color: rgba(14,165,233,0.4);
                color: #0ea5e9;
                box-shadow: 0 4px 12px rgba(14,165,233,0.15);
                transform: translateY(-1px);
            }
            .db-type-btn .db-type-icon {
                font-size: 1.2rem;
            }
            .form-group {
                margin-bottom: 0.9rem;
            }
            .form-group label {
                display: block;
                font-size: 0.75rem;
                color: #94a3b8;
                margin-bottom: 0.35rem;
                font-weight: 500;
            }
            .form-group label .required {
                color: #f43f5e;
                margin-left: 2px;
            }
            .form-input {
                width: 100%;
                background: rgba(255,255,255,0.04);
                border: 1px solid rgba(255,255,255,0.1);
                border-radius: 8px;
                padding: 0.5rem 0.75rem;
                color: #f8fafc;
                font-size: 0.85rem;
                font-family: inherit;
                outline: none;
                transition: all 0.15s ease;
            }
            .form-input:focus {
                border-color: rgba(14,165,233,0.4);
                background: rgba(14,165,233,0.04);
                box-shadow: 0 0 0 3px rgba(14,165,233,0.08);
            }
            .form-input::placeholder {
                color: #475569;
            }
            .form-row {
                display: grid;
                grid-template-columns: 1fr 100px;
                gap: 0.75rem;
            }
            .form-row-3 {
                display: grid;
                grid-template-columns: 1fr 80px;
                gap: 0.75rem;
            }
            .db-fields-container {
                transition: all 0.2s ease;
            }
.db-status-badge {
                display: inline-flex;
                align-items: center;
                gap: 0.4rem;
                font-size: 0.7rem;
                padding: 0.2rem 0.6rem;
                border-radius: 20px;
                margin-bottom: 0.75rem;
            }
            .db-status-badge.configured {
                background: rgba(16,185,129,0.1);
                border: 1px solid rgba(16,185,129,0.3);
                color: #10b981;
            }
            .db-status-badge.not-configured {
                background: rgba(148,163,184,0.08);
                border: 1px solid rgba(148,163,184,0.15);
                color: #64748b;
            }
            .db-modal-footer {
                padding: 1rem 1.5rem;
                border-top: 1px solid rgba(255,255,255,0.07);
                display: flex;
                gap: 0.75rem;
                justify-content: flex-end;
                flex-shrink: 0;
                background: rgba(2,6,23,0.5);
            }
            .btn-secondary {
                background: transparent;
                border: 1px solid rgba(255,255,255,0.1);
                color: #94a3b8;
                padding: 0.55rem 1.1rem;
                border-radius: var(--radius-md);
                cursor: pointer;
                font-size: 0.85rem;
                font-family: inherit;
                transition: all var(--transition-smooth);
            }
            .btn-secondary:hover {
                background: rgba(255,255,255,0.05);
                color: #f8fafc;
                transform: translateY(-1px);
                box-shadow: var(--shadow-soft);
            }
            .btn-danger {
                background: rgba(244,63,94,0.1);
                border: 1px solid rgba(244,63,94,0.2);
                color: #f43f5e;
                padding: 0.55rem 1.1rem;
                border-radius: var(--radius-md);
                cursor: pointer;
                font-size: 0.85rem;
                font-family: inherit;
                transition: all var(--transition-smooth);
            }
            .btn-danger:hover {
                background: rgba(244,63,94,0.2);
                transform: translateY(-1px);
                box-shadow: var(--shadow-soft);
            }
            .btn-primary {
                background: var(--accent-primary);
                border: none;
                color: white;
                padding: 0.55rem 1.25rem;
                border-radius: var(--radius-md);
                cursor: pointer;
                font-size: 0.85rem;
                font-family: inherit;
                font-weight: 500;
                transition: all var(--transition-smooth);
                box-shadow: var(--shadow-soft);
            }
            .btn-primary:hover {
                transform: translateY(-1px) scale(1.02);
                box-shadow: var(--shadow-hover);
            }
            .btn-primary:active { transform: translateY(0) scale(1); }
            .save-success {
                display: none;
                align-items: center;
                gap: 0.4rem;
                color: #10b981;
                font-size: 0.8rem;
                animation: fadeIn 0.3s ease;
            }
            .save-success.show { display: flex; }
            textarea.form-input {
                resize: vertical;
                min-height: 80px;
                font-family: 'JetBrains Mono', monospace;
                font-size: 0.75rem;
            }
        </style>
        <div class="db-modal-overlay" id="db-modal-overlay">
            <div class="db-modal" role="dialog" aria-modal="true" aria-labelledby="db-modal-heading">
                <div class="db-modal-header">
                    <div class="db-modal-title">
                        <div class="db-modal-icon">
                            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                                <ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"/>
                                <path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"/>
                            </svg>
                        </div>
                        <div>
                            <h2 id="db-modal-heading">Configurazione Database</h2>
                            <p>Le credenziali sono gestite in memoria volatile (Session Storage) per ragioni di sicurezza.</p>
                        </div>
                    </div>
                    <button class="db-modal-close" id="db-close-btn" aria-label="Chiudi">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                    </button>
                </div>
                <div class="db-modal-body">
                    <div id="db-status-area"></div>

                    <!-- Selezione tipo DB -->
                    <div class="form-group">
                        <label>Tipo di Database<span class="required">*</span></label>
                        <div class="db-type-grid">
                            <button class="db-type-btn" data-type="postgresql" id="btn-postgresql">
                                <span class="db-type-icon"><i class="bi bi-database-fill"></i></span>
                                <span>PostgreSQL<br><small style="opacity:0.6">generico</small></span>
                            </button>
                            <button class="db-type-btn" data-type="supabase" id="btn-supabase">
                                <span class="db-type-icon"><i class="bi bi-lightning-charge-fill"></i></span>
                                <span>Supabase<br><small style="opacity:0.6">cloud</small></span>
                            </button>
                            <button class="db-type-btn" data-type="mysql" id="btn-mysql">
                                <span class="db-type-icon"><i class="bi bi-database"></i></span>
                                <span>MySQL<br><small style="opacity:0.6">MariaDB</small></span>
                            </button>
                            <button class="db-type-btn" data-type="sqlite" id="btn-sqlite">
                                <span class="db-type-icon"><i class="bi bi-folder-fill"></i></span>
                                <span>SQLite<br><small style="opacity:0.6">locale</small></span>
                            </button>
                        </div>
                    </div>

                    <!-- Campi dinamici in base al tipo -->
                    <div class="db-fields-container" id="db-fields"></div>
                </div>
                <div class="db-modal-footer">
                    <span class="save-success" id="save-success">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg>
                        Salvato!
                    </span>
                    <button class="btn-danger" id="db-clear-btn">Cancella Config</button>
                    <button class="btn-secondary" id="db-cancel-btn">Annulla</button>
                    <button class="btn-primary" id="db-save-btn"><i class="bi bi-floppy-fill" style="margin-right:0.4rem;"></i> Salva Configurazione</button>
                </div>
            </div>
        </div>
        `;
    }

    setupEventListeners() {
        const overlay = this.querySelector('#db-modal-overlay');
        const closeBtn = this.querySelector('#db-close-btn');
        const cancelBtn = this.querySelector('#db-cancel-btn');
        const saveBtn = this.querySelector('#db-save-btn');
        const clearBtn = this.querySelector('#db-clear-btn');

        // Chiudi cliccando fuori
        overlay.addEventListener('click', (e) => {
            if (e.target === overlay) this.close();
        });
        closeBtn.addEventListener('click', () => this.close());
        cancelBtn.addEventListener('click', () => this.close());
        saveBtn.addEventListener('click', () => this.saveConfig());
        clearBtn.addEventListener('click', () => this.clearConfig());

        // Tipo DB buttons
        this.querySelectorAll('.db-type-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                this.querySelectorAll('.db-type-btn').forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
                this.renderFields(btn.dataset.type);
            });
        });

        // ESC chiude
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && this.isOpen) this.close();
        });
    }

    renderFields(dbType) {
        const container = this.querySelector('#db-fields');
        
        if (dbType === 'postgresql' || dbType === 'mysql') {
            const defaultPort = dbType === 'postgresql' ? '5432' : '3306';
            container.innerHTML = `
                <div class="form-group form-row">
                    <div>
                        <label>Host<span class="required">*</span></label>
                        <input type="text" class="form-input" id="db-host" placeholder="host.docker.internal" autocomplete="off">
                        <p style="font-size:0.7rem;color:#64748b;margin-top:0.35rem;">Per un DB sulla tua macchina usa <code style="background:rgba(255,255,255,0.07);padding:0.1rem 0.3rem;border-radius:3px;">host.docker.internal</code> — <code>localhost</code> viene rimappato automaticamente.</p>
                    </div>
                    <div>
                        <label>Porta</label>
                        <input type="number" class="form-input" id="db-port" placeholder="${defaultPort}" value="${defaultPort}" autocomplete="off">
                    </div>
                </div>
                <div class="form-group">
                    <label>Nome Database<span class="required">*</span></label>
                    <input type="text" class="form-input" id="db-database" placeholder="mydb" autocomplete="off">
                </div>
                <div class="form-group form-row">
                    <div>
                        <label>Utente<span class="required">*</span></label>
                        <input type="text" class="form-input" id="db-user" placeholder="postgres" autocomplete="off">
                    </div>
                    <div>
                        <label>Password</label>
                        <input type="password" class="form-input" id="db-password" placeholder="••••••••" autocomplete="new-password">
                    </div>
                </div>
                ${this._autoExecuteToggle()}
            `;
        } else if (dbType === 'supabase') {
            container.innerHTML = `
                    <div class="db-info-hint" style="background:rgba(14,165,233,0.07);border-color:rgba(14,165,233,0.25);color:#38bdf8;border:1px solid;border-radius:8px;padding:0.75rem;font-size:0.75rem;margin-bottom:0.9rem;line-height:1.5;">
                        L'integrazione richiede l'impostazione dell'opzione <strong>"Use connection pooling"</strong> all'interno della dashboard Supabase.
                        Utilizzare il formato <strong>"URI"</strong> assicurandosi che l'host contenga <code>pooler.supabase.com</code>.
                    </div>
                <div class="form-group">
                    <label>Connection String (URI)<span class="required">*</span></label>
                    <input type="text" class="form-input" id="db-supabase-uri"
                        placeholder="postgresql://postgres.xxxx:[YOUR-PASSWORD]@aws-0-region.pooler.supabase.com:5432/postgres"
                        autocomplete="off" style="font-size:0.75rem;font-family:'JetBrains Mono',monospace;">
                    <p style="font-size:0.7rem;color:#64748b;margin-top:0.35rem;">
                        La stringa contiene già l'host corretto del pooler. Lascia <code>[YOUR-PASSWORD]</code> nel campo — verrà sostituito dalla password qui sotto.
                    </p>
                </div>
                <div class="form-group">
                    <label>Password Database<span class="required">*</span></label>
                    <input type="password" class="form-input" id="db-password"
                        placeholder="••••••••" autocomplete="new-password">
                </div>
                ${this._autoExecuteToggle()}
            `;
        } else if (dbType === 'sqlite') {
            container.innerHTML = `
                <div class="form-group">
                    <label>File SQLite<span class="required">*</span></label>
                    <input type="hidden" id="db-sqlite-path">
                    <div id="sqlite-upload-area" style="
                        border: 1.5px dashed rgba(255,255,255,0.15);
                        border-radius: 8px;
                        padding: 1.1rem 1rem;
                        text-align: center;
                        transition: all 0.18s ease;
                        background: rgba(255,255,255,0.02);
                    ">
                        <input type="file" id="db-sqlite-file-input" accept=".db,.sqlite,.sqlite3" style="display:none">
                        <div id="sqlite-upload-idle">
                            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#64748b" stroke-width="1.5" style="margin-bottom:0.5rem"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
                            <p style="font-size:0.8rem;color:#94a3b8;margin:0 0 0.2rem;">Trascina qui il file .db oppure</p>
                            <button type="button" id="sqlite-browse-btn" style="
                                background: rgba(14,165,233,0.1);
                                border: 1px solid rgba(14,165,233,0.3);
                                color: #0ea5e9;
                                padding: 0.35rem 0.9rem;
                                border-radius: 6px;
                                font-size: 0.78rem;
                                cursor: pointer;
                                font-family: inherit;
                                margin-top: 0.3rem;
                            ">Sfoglia…</button>
                        </div>
                        <div id="sqlite-upload-progress" style="display:none">
                            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#0ea5e9" stroke-width="2" style="animation:spin 1s linear infinite;margin-bottom:0.4rem"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg>
                            <p style="font-size:0.8rem;color:#0ea5e9;margin:0" id="sqlite-progress-text">Caricamento…</p>
                        </div>
                        <div id="sqlite-upload-done" style="display:none">
                            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#10b981" stroke-width="2" style="margin-bottom:0.4rem"><polyline points="20 6 9 17 4 12"/></svg>
                            <p style="font-size:0.82rem;color:#10b981;margin:0 0 0.15rem" id="sqlite-done-name"></p>
                            <button type="button" id="sqlite-change-btn" style="
                                background:transparent;border:none;color:#64748b;
                                font-size:0.72rem;cursor:pointer;text-decoration:underline;font-family:inherit;
                            ">Cambia file</button>
                        </div>
                    </div>
                    <style>@keyframes spin{to{transform:rotate(360deg)}}</style>
                </div>
                ${this._autoExecuteToggle()}
            `;
            this._setupSqliteUpload(container);
        }
    }

    _setupSqliteUpload(container) {
        const fileInput = container.querySelector('#db-sqlite-file-input');
        const browseBtn = container.querySelector('#sqlite-browse-btn');
        const uploadArea = container.querySelector('#sqlite-upload-area');
        const idleEl = container.querySelector('#sqlite-upload-idle');
        const progressEl = container.querySelector('#sqlite-upload-progress');
        const progressText = container.querySelector('#sqlite-progress-text');
        const doneEl = container.querySelector('#sqlite-upload-done');
        const doneNameEl = container.querySelector('#sqlite-done-name');
        const changeBtn = container.querySelector('#sqlite-change-btn');
        const hiddenPath = container.querySelector('#db-sqlite-path');

        const resetToIdle = () => {
            idleEl.style.display = '';
            progressEl.style.display = 'none';
            doneEl.style.display = 'none';
        };

        const showDone = (filename) => {
            idleEl.style.display = 'none';
            progressEl.style.display = 'none';
            doneEl.style.display = '';
            doneNameEl.textContent = filename;
        };

        const doUpload = async (file) => {
            idleEl.style.display = 'none';
            progressEl.style.display = '';
            doneEl.style.display = 'none';

            try {
                const result = await api.uploadFile(file, (pct) => {
                    progressText.textContent = `Caricamento… ${pct}%`;
                });
                // file_id = "{session_id}/{uuid}_{filename}" → path reale sul container
                hiddenPath.value = `/workspace/uploads/${result.file_id}`;
                showDone(file.name);
            } catch (err) {
                resetToIdle();
                alert(`Errore upload file SQLite: ${err.message}`);
            }
        };

        browseBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            fileInput.click();
        });

        changeBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            hiddenPath.value = '';
            resetToIdle();
            fileInput.click();
        });

        fileInput.addEventListener('change', () => {
            if (fileInput.files[0]) doUpload(fileInput.files[0]);
        });

        uploadArea.addEventListener('dragover', (e) => {
            e.preventDefault();
            uploadArea.style.borderColor = 'rgba(14,165,233,0.5)';
            uploadArea.style.background = 'rgba(14,165,233,0.05)';
        });

        uploadArea.addEventListener('dragleave', () => {
            uploadArea.style.borderColor = 'rgba(255,255,255,0.15)';
            uploadArea.style.background = 'rgba(255,255,255,0.02)';
        });

        uploadArea.addEventListener('drop', (e) => {
            e.preventDefault();
            uploadArea.style.borderColor = 'rgba(255,255,255,0.15)';
            uploadArea.style.background = 'rgba(255,255,255,0.02)';
            const file = e.dataTransfer.files[0];
            if (file) doUpload(file);
        });

        // Ripristina stato se il path è già salvato (riconoscibile perché inizia con /workspace)
        const existing = hiddenPath.value;
        if (existing && existing.startsWith('/workspace/uploads/')) {
            const parts = existing.split('/');
            showDone(parts[parts.length - 1].replace(/^[0-9a-f]{32}_/, ''));
        }
    }

    _autoExecuteToggle() {
        return `
            <div class="form-group" style="margin-top:0.5rem;">
                <label style="display:flex;align-items:center;gap:0.6rem;cursor:pointer;user-select:none;">
                    <input type="checkbox" id="db-auto-execute" style="
                        width:16px;height:16px;accent-color:#0ea5e9;cursor:pointer;flex-shrink:0;
                    ">
                    <span>Esecuzione automatica query SELECT</span>
                </label>
                <p style="font-size:0.7rem;color:#64748b;margin-top:0.3rem;padding-left:1.6rem;">
                    Se attivo, salta la conferma e esegue subito le query (solo SELECT — le scritture restano bloccate dal validatore).
                </p>
            </div>
        `;
    }

    collectConfig() {
        const activeBtn = this.querySelector('.db-type-btn.active');
        if (!activeBtn) return null;
        const dbType = activeBtn.dataset.type;
        const config = { db_type: dbType };

        if (dbType === 'postgresql' || dbType === 'mysql') {
            config.host = this.querySelector('#db-host')?.value?.trim() || '';
            config.port = parseInt(this.querySelector('#db-port')?.value) || (dbType === 'postgresql' ? 5432 : 3306);
            config.database = this.querySelector('#db-database')?.value?.trim() || '';
            config.user = this.querySelector('#db-user')?.value?.trim() || '';
            config.password = this.querySelector('#db-password')?.value || '';
            config.auto_execute = this.querySelector('#db-auto-execute')?.checked || false;
        } else if (dbType === 'supabase') {
            const raw = this.querySelector('#db-supabase-uri')?.value?.trim() || '';
            const pwd = this.querySelector('#db-password')?.value || '';
            // Sostituisce [YOUR-PASSWORD] nella stringa con la password inserita
            config.connection_string = pwd ? raw.replace('[YOUR-PASSWORD]', encodeURIComponent(pwd)) : raw;
            config.password = pwd;  // Tenuto separato per il restore
            config.raw_uri = raw;   // URI originale (con placeholder) per il restore
            config.auto_execute = this.querySelector('#db-auto-execute')?.checked || false;
        } else if (dbType === 'sqlite') {
            config.path = this.querySelector('#db-sqlite-path')?.value?.trim() || '';
            config.auto_execute = this.querySelector('#db-auto-execute')?.checked || false;
        }
        return config;
    }

    saveConfig() {
        const config = this.collectConfig();
        if (!config) {
            alert('Seleziona un tipo di database prima di salvare.');
            return;
        }

        // Validazione base
        if ((config.db_type === 'postgresql' || config.db_type === 'mysql') && !config.host) {
            alert('Inserisci il Host del database.');
            return;
        }
        if (config.db_type === 'supabase') {
            if (!config.connection_string) {
                alert('Incolla la Connection String URI da Supabase Dashboard.');
                return;
            }
            if (config.connection_string.includes('db.') && config.connection_string.includes('.supabase.co')) {
                alert('⚠️ Attenzione: stai usando la connessione diretta (IPv6) che è bloccata da Docker.\n\nNella Dashboard di Supabase, SPUNTA la casella "Use connection pooling" (usa la porta 6543 o 5432 del pooler) e copia la nuova stringa.\n\nL\'host corretto conterrà "pooler.supabase.com".');
                return;
            }
        }
        if (config.db_type === 'sqlite' && !config.path) {
            alert('Carica prima il file .db usando il pulsante di upload.');
            return;
        }
        // Salva nello store e in sessionStorage (dura solo per questa sessione)
        store.setState({ dbConfig: config });
        sessionStorage.setItem('model_db_config', JSON.stringify(config));

        // Feedback visivo
        const successEl = this.querySelector('#save-success');
        successEl.classList.add('show');
        setTimeout(() => {
            successEl.classList.remove('show');
            this.close();
            this.updateStatusBadge(config);
        }, 1200);
    }

    clearConfig() {
        store.setState({ dbConfig: {} });
        sessionStorage.removeItem('model_db_config');
        this.querySelectorAll('.db-type-btn').forEach(b => b.classList.remove('active'));
        this.querySelector('#db-fields').innerHTML = '';
        this.updateStatusBadge(null);
        this.close();
    }

    updateStatusBadge(config) {
        // Aggiorna il badge nella sidebar
        const badge = document.getElementById('db-status-indicator');
        if (!badge) return;
        if (config && config.db_type) {
            const icons = { postgresql: '<i class="bi bi-database-fill"></i>', supabase: '<i class="bi bi-lightning-charge-fill"></i>', mysql: '<i class="bi bi-database"></i>', sqlite: '<i class="bi bi-folder-fill"></i>' };
            badge.innerHTML = `<span class="status-dot online"></span>${icons[config.db_type] || '<i class="bi bi-hdd-fill"></i>'} ${config.db_type}`;
            badge.style.color = 'var(--accent-success)';
        } else {
            badge.innerHTML = `<span class="status-dot"></span>Nessun DB`;
            badge.style.color = '';
        }
    }

    open() {
        this.isOpen = true;
        const overlay = this.querySelector('#db-modal-overlay');
        overlay.classList.add('open');
        // Pre-popola se già configurato
        const config = store.getState().dbConfig;
        if (config && config.db_type) {
            this.querySelectorAll('.db-type-btn').forEach(btn => {
                btn.classList.toggle('active', btn.dataset.type === config.db_type);
            });
            this.renderFields(config.db_type);
            // Ripristina valori
            this._restoreValues(config);
        }
        this.querySelector('#db-status-area').innerHTML = this._statusHTML(config);
    }

    _statusHTML(config) {
        if (config && config.db_type) {
            const icons = { postgresql: '<i class="bi bi-database-fill"></i>', supabase: '<i class="bi bi-lightning-charge-fill"></i>', mysql: '<i class="bi bi-database"></i>', sqlite: '<i class="bi bi-folder-fill"></i>' };
            let detail = config.host || config.project_ref || '';
            if (!detail && config.path) {
                const parts = config.path.split('/');
                detail = parts[parts.length - 1].replace(/^[0-9a-f]{32}_/, '');
            }
            return `<div class="db-status-badge configured">
                <svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="12" r="10"/></svg>
                ${icons[config.db_type] || ''} Database configurato: <strong>${config.db_type}</strong>
                ${detail ? `— ${detail}` : ''} ${config.database ? `/ ${config.database}` : ''}
            </div>`;
        }
        return `<div class="db-status-badge not-configured">
            <svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="12" r="10"/></svg>
            Nessun database configurato
        </div>`;
    }

    _restoreValues(config) {
        setTimeout(() => {
            if (config.host) this.querySelector('#db-host') && (this.querySelector('#db-host').value = config.host);
            if (config.port) this.querySelector('#db-port') && (this.querySelector('#db-port').value = config.port);
            if (config.database) this.querySelector('#db-database') && (this.querySelector('#db-database').value = config.database);
            if (config.user) this.querySelector('#db-user') && (this.querySelector('#db-user').value = config.user);
            if (config.raw_uri) this.querySelector('#db-supabase-uri') && (this.querySelector('#db-supabase-uri').value = config.raw_uri);
            if (config.path) {
                const hiddenPath = this.querySelector('#db-sqlite-path');
                if (hiddenPath) {
                    hiddenPath.value = config.path;
                    // Ripristina anche l'UI upload mostrando il nome del file originale
                    const parts = config.path.split('/');
                    const rawName = parts[parts.length - 1].replace(/^[0-9a-f]{32}_/, '');
                    const idleEl = this.querySelector('#sqlite-upload-idle');
                    const doneEl = this.querySelector('#sqlite-upload-done');
                    const doneNameEl = this.querySelector('#sqlite-done-name');
                    if (idleEl && doneEl && doneNameEl) {
                        idleEl.style.display = 'none';
                        doneEl.style.display = '';
                        doneNameEl.textContent = rawName;
                    }
                }
            }
            const autoExecEl = this.querySelector('#db-auto-execute');
            if (autoExecEl) autoExecEl.checked = !!config.auto_execute;
        }, 50);
    }

    close() {
        this.isOpen = false;
        const overlay = this.querySelector('#db-modal-overlay');
        overlay.classList.remove('open');
    }
}

customElements.define('db-config-modal', DbConfigModal);
export default DbConfigModal;
