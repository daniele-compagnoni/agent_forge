/**
 * Percorso: frontend/js/components/PromptEditorModal.js
 * Autori: Daniele Compagnoni, Michele Pio Forlani, Salvatore Iavarone
 * 
 * Descrizione: Interfaccia di amministrazione per la calibrazione runtime dei System Prompt. 
 *  Consente la modifica dinamica delle direttive operative degli agenti con persistenza 
 *  immediata all'interno del layer cache (Redis).
 */
class PromptEditorModal extends HTMLElement {
    constructor() {
        super();
        this.isOpen = false;
        this.currentPrompts = {};
    }

    connectedCallback() {
        this.render();
        this.setupEventListeners();
    }

    render() {
        this.innerHTML = `
        <style>
            .prompt-modal-overlay {
                display: none;
                position: fixed;
                inset: 0;
                background: rgba(2, 6, 23, 0.85);
                backdrop-filter: blur(12px);
                z-index: 1100;
                align-items: center;
                justify-content: center;
                animation: fadeIn 0.2s ease;
            }
            .prompt-modal-overlay.open { display: flex; }
            .prompt-modal {
                background: rgba(10, 15, 28, 0.95);
                backdrop-filter: blur(24px);
                -webkit-backdrop-filter: blur(24px);
                border: 1px solid var(--glass-border);
                border-top: 1px solid var(--glass-border-light);
                border-left: 1px solid var(--glass-border-light);
                border-radius: var(--radius-xl);
                width: 900px;
                max-width: 95vw;
                height: 85vh;
                display: flex;
                flex-direction: column;
                box-shadow: var(--shadow-glass);
            }
            .prompt-modal-header {
                display: flex;
                align-items: center;
                justify-content: space-between;
                padding: 1.25rem 1.5rem;
                border-bottom: 1px solid rgba(255,255,255,0.07);
                background: linear-gradient(135deg, rgba(139,92,246,0.1) 0%, rgba(99,102,241,0.05) 100%);
            }
            .prompt-modal-icon {
                width: 36px;
                height: 36px;
                border-radius: var(--radius-sm);
                background: linear-gradient(135deg, #8b5cf6, #6366f1);
                display: flex;
                align-items: center;
                justify-content: center;
                color: white;
            }
            .prompt-modal-body {
                padding: 1.5rem;
                flex: 1;
                display: flex;
                flex-direction: column;
                gap: 1rem;
                overflow: hidden;
            }
            .form-group {
                display: flex;
                flex-direction: column;
                gap: 0.5rem;
            }
            .form-group label {
                font-size: 0.85rem;
                color: #e2e8f0;
                font-weight: 500;
            }
            .form-select {
                background: rgba(255,255,255,0.04);
                border: 1px solid rgba(255,255,255,0.1);
                border-radius: var(--radius-md);
                padding: 0.75rem;
                color: white;
                font-family: inherit;
                font-size: 1rem;
            }
            .form-select option {
                background-color: #0f172a;
                color: #e2e8f0;
            }
            .prompt-textarea {
                flex: 1;
                background: rgba(2,6,23,0.6);
                border: 1px solid rgba(255,255,255,0.1);
                border-radius: var(--radius-md);
                padding: 1rem;
                color: #a7f3d0;
                font-family: 'Fira Code', monospace;
                font-size: 0.9rem;
                resize: none;
                line-height: 1.5;
            }
            .prompt-textarea:focus {
                outline: none;
                border-color: #8b5cf6;
                box-shadow: 0 0 0 2px rgba(139,92,246,0.2);
            }
            .prompt-modal-footer {
                padding: 1rem 1.5rem;
                border-top: 1px solid rgba(255,255,255,0.07);
                display: flex;
                justify-content: flex-end;
                gap: 0.75rem;
                background: rgba(2,6,23,0.5);
            }
            .btn {
                padding: 0.6rem 1.2rem;
                border-radius: var(--radius-md);
                cursor: pointer;
                font-weight: 500;
                border: none;
                transition: all var(--transition-smooth);
            }
            .btn-secondary { background: rgba(255,255,255,0.05); color: white; }
            .btn-secondary:hover { background: rgba(255,255,255,0.1); transform: translateY(-1px); box-shadow: var(--shadow-soft); }
            .btn-primary { background: #8b5cf6; color: white; }
            .btn-primary:hover { opacity: 0.9; transform: translateY(-1px); box-shadow: var(--shadow-soft); }
            
            .toast-message {
                position: absolute;
                bottom: 20px;
                left: 50%;
                transform: translateX(-50%);
                background: #10b981;
                color: white;
                padding: 0.5rem 1rem;
                border-radius: var(--radius-md);
                font-size: 0.9rem;
                opacity: 0;
                transition: opacity 0.3s;
                pointer-events: none;
                box-shadow: var(--shadow-md);
            }
            .toast-message.show { opacity: 1; }
        </style>
        
        <div class="prompt-modal-overlay" id="prompt-modal-overlay">
            <div class="prompt-modal">
                <div class="prompt-modal-header">
                    <div style="display:flex; align-items:center; gap:0.75rem;">
                        <div class="prompt-modal-icon"><i class="bi bi-masks" style="color: white;"></i></div>
                        <div>
                            <h2 style="margin:0; font-size:1.1rem; color:white;">Editor Persona (System Prompts)</h2>
                            <p style="margin:2px 0 0; font-size:0.8rem; color:#94a3b8;">Modifica dinamica delle istruzioni di sistema a runtime</p>
                        </div>
                    </div>
                    <button class="btn-secondary" id="prompt-close-btn" style="padding:0.4rem 0.8rem;">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                    </button>
                </div>
                
                <div class="prompt-modal-body">
                    <div class="form-group">
                        <label>Seleziona Ruolo Agente</label>
                        <select id="prompt-role-select" class="form-select">
                            <option value="pandas_intent_classifier">Pandas: Intent Classifier</option>
                            <option value="pandas_parameter_extractor">Pandas: Parameter Extractor</option>
                            <option value="sql_expert">SQL Query: DB Relazionale (MySQL/Postgres/SQLite/Supabase)</option>
                        </select>
                    </div>
                    
                    <div class="form-group" style="flex:1;">
                        <label>Testo del System Prompt</label>
                        <textarea id="prompt-textarea" class="prompt-textarea" spellcheck="false"></textarea>
                    </div>
                </div>

                <div class="prompt-modal-footer" style="position:relative;">
                    <div id="prompt-toast" class="toast-message">Salvato!</div>
                    <button class="btn btn-secondary" id="prompt-cancel-btn">Annulla</button>
                    <button class="btn btn-primary" id="prompt-save-btn">Salva Modifiche</button>
                </div>
            </div>
        </div>
        `;
    }

    setupEventListeners() {
        const overlay = this.querySelector('#prompt-modal-overlay');
        const closeBtn = this.querySelector('#prompt-close-btn');
        const cancelBtn = this.querySelector('#prompt-cancel-btn');
        const saveBtn = this.querySelector('#prompt-save-btn');
        const roleSelect = this.querySelector('#prompt-role-select');
        const textarea = this.querySelector('#prompt-textarea');

        overlay.addEventListener('click', (e) => {
            if (e.target === overlay) this.close();
        });
        closeBtn.addEventListener('click', () => this.close());
        cancelBtn.addEventListener('click', () => this.close());

        roleSelect.addEventListener('change', () => {
            textarea.value = this.currentPrompts[roleSelect.value] || "";
        });

        saveBtn.addEventListener('click', async () => {
            const role = roleSelect.value;
            const newText = textarea.value;
            this.currentPrompts[role] = newText;
            
            try {
                await fetch('/api/prompts', {
                    method: 'PUT',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ prompts: { [role]: newText } })
                });
                this.showToast();
            } catch (err) {
                console.error("Errore salvataggio prompt", err);
                alert("Errore durante il salvataggio.");
            }
        });

        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && this.isOpen) this.close();
        });
    }

    showToast() {
        const toast = this.querySelector('#prompt-toast');
        toast.classList.add('show');
        setTimeout(() => toast.classList.remove('show'), 2000);
    }

    async open() {
        this.isOpen = true;
        this.querySelector('#prompt-modal-overlay').classList.add('open');
        
        try {
            const res = await fetch('/api/prompts');
            const data = await res.json();
            this.currentPrompts = data.prompts || {};
            
            const roleSelect = this.querySelector('#prompt-role-select');
            this.querySelector('#prompt-textarea').value = this.currentPrompts[roleSelect.value] || "";
        } catch (err) {
            console.error("Impossibile caricare i prompt", err);
            this.querySelector('#prompt-textarea').value = "Errore di caricamento.";
        }
    }

    close() {
        this.isOpen = false;
        this.querySelector('#prompt-modal-overlay').classList.remove('open');
    }
}

customElements.define('prompt-editor-modal', PromptEditorModal);
export default PromptEditorModal;
