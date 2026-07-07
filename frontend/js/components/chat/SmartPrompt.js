/**
 * Percorso: frontend/js/components/SmartPrompt.js
 * Autori: Daniele Compagnoni, Michele Pio Forlani, Salvatore Iavarone
 *
 * Descrizione: Componente di input avanzata per la barra di messaggio. Supporta ridimensionamento
 *  automatico, invio tramite Enter o Shift+Enter, navigazione della cronologia degli input,
 *  comandi rapidi (es. /clear) e caricamento di file tramite drag-and-drop o incolla.
 */
import { store } from '../../store/index.js';
import { api } from '../../api/index.js';

class SmartPrompt extends HTMLElement {
    constructor() {
        super();
        this.unsubscribe = null;
    }

    connectedCallback() {
        this.render();
        this.setupEventListeners();
        // Si memorizzano i valori precedenti per evitare aggiornamenti non necessari del
        // componente in risposta a variazioni di metriche di sistema.
        this._prevIsStreaming = null;
        this._prevSessionFiles = null;
        this.unsubscribe = store.subscribe((state) => this._onStoreChange(state));
        this.updateUI(store.getState());
    }

    disconnectedCallback() {
        if (this.unsubscribe) this.unsubscribe();
    }

    render() {
        this.innerHTML = `
        <div class="prompt-container">
            <div id="attachments-container" class="attachments-container hidden"></div>
            <div class="prompt-wrapper">
                <input type="file" id="file-input" style="display: none;" multiple>
                <button id="attach-btn" class="send-btn" title="Allega File" style="background: rgba(255, 255, 255, 0.05); color: var(--text-secondary);">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48"/></svg>
                </button>
                <textarea id="prompt-input" placeholder="Inserisci un messaggio..." rows="1"></textarea>
                <button id="send-btn" class="send-btn" title="Invia">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/></svg>
                </button>
            </div>
        </div>
        <style>
            .prompt-container {
                display: flex;
                flex-direction: column;
                gap: 0.5rem;
                width: 100%;
            }
            .attachments-container {
                display: flex;
                flex-wrap: wrap;
                gap: 0.5rem;
            }
            .attachments-container.hidden { display: none; }
            .file-badge {
                display: flex;
                align-items: center;
                gap: 0.4rem;
                background: rgba(14, 165, 233, 0.1);
                border: 1px solid rgba(14, 165, 233, 0.2);
                padding: 0.35rem 0.75rem;
                border-radius: var(--radius-sm);
                font-size: 0.75rem;
                color: var(--text-primary);
                box-shadow: var(--shadow-soft);
            }
            .file-badge button {
                background: none;
                border: none;
                color: var(--text-muted);
                cursor: pointer;
                padding: 0;
                display: flex;
            }
            .file-badge button:hover { color: var(--accent-primary); }
            .file-badge.loading { opacity: 0.75; pointer-events: none; }
            @keyframes spin { to { transform: rotate(360deg); } }
            .spinner {
                width: 12px;
                height: 12px;
                border: 2px solid rgba(14, 165, 233, 0.25);
                border-top-color: #0ea5e9;
                border-radius: 50%;
                animation: spin 0.7s linear infinite;
                flex-shrink: 0;
            }
            .prompt-wrapper {
                position: relative;
                display: flex;
                align-items: flex-end;
                gap: 0.75rem;
                background: rgba(255, 255, 255, 0.03);
                border: 1px solid var(--glass-border);
                border-radius: var(--radius-xl);
                padding: 0.6rem 0.8rem;
                transition: all 0.3s ease;
                box-shadow: 0 0 0 1px var(--glass-border-light), 0 10px 40px -10px rgba(0, 0, 0, 0.5);
            }
            .prompt-wrapper:focus-within {
                border-color: rgba(14, 165, 233, 0.4);
                background: rgba(255, 255, 255, 0.035);
                box-shadow: 0 0 0 1px rgba(56, 189, 248, 0.5), var(--shadow-glow);
            }
            textarea {
                flex: 1;
                background: transparent;
                border: none;
                color: var(--text-primary);
                font-family: inherit;
                font-size: 0.9rem;
                resize: none;
                max-height: 200px;
                padding: 0.2rem 0;
                outline: none;
                line-height: 1.5;
            }
            textarea::placeholder {
                color: var(--text-muted);
            }
            .send-btn {
                background: var(--accent-primary);
                color: white;
                border: none;
                width: 34px;
                height: 34px;
                border-radius: var(--radius-md);
                display: flex;
                align-items: center;
                justify-content: center;
                cursor: pointer;
                transition: all var(--transition-smooth);
                flex-shrink: 0;
                opacity: 0.9;
                box-shadow: var(--shadow-soft);
            }
            .send-btn:hover {
                opacity: 1;
                transform: scale(1.05) translateY(-1px);
                box-shadow: var(--shadow-hover);
            }
            .send-btn:active {
                transform: translateY(0);
            }
            .send-btn.stop-mode {
                background: rgba(244, 63, 94, 0.9);
            }
            .send-btn.stop-mode:hover {
                box-shadow: 0 4px 12px rgba(244, 63, 94, 0.3);
            }
        </style>
        `;
    }

    setupEventListeners() {
        const textarea = this.querySelector('#prompt-input');
        const sendBtn = this.querySelector('#send-btn');
        const attachBtn = this.querySelector('#attach-btn');
        const fileInput = this.querySelector('#file-input');

        attachBtn.addEventListener('click', () => fileInput.click());
        fileInput.addEventListener('change', async (e) => {
            for (const file of e.target.files) {
                await this.handleFileUpload(file);
            }
            fileInput.value = ''; // Reset
        });

        textarea.addEventListener('input', () => {
            this.autoResize(textarea);
        });

        textarea.addEventListener('paste', (e) => {
            const text = e.clipboardData.getData('text');
            if (!text) return;

            const rawLines = text.split('\n');
            const lines = rawLines.map(l => l.trim()).filter(l => l.length > 0);
            
            if (lines.length > 1) {
                const hasTabs = lines.some(l => l.includes('\t'));
                const hasSemicolons = lines.some(l => l.includes(';'));
                
                let separator = null;
                if (hasTabs) separator = '\t';
                else if (hasSemicolons) separator = ';';
                else if (lines.every(l => l.split(',').length > 1 && l.length < 200)) separator = ',';

                if (separator) {
                    const isTable = lines.every(line => line.split(separator).length > 1);
                    if (isTable) {
                        e.preventDefault();
                        
                        let csvContent = text;
                        // Conversione sicura in CSV standard se hai incollato celle da Excel o dal web.
                        if (separator === '\t') {
                            csvContent = lines.map(l => l.split('\t').map(cell => {
                                cell = cell.trim();
                                if (cell.includes(',') || cell.includes('"')) {
                                    return '"' + cell.replace(/"/g, '""') + '"';
                                }
                                return cell;
                            }).join(',')).join('\n');
                        }

                        const blob = new Blob([csvContent], { type: 'text/csv' });
                        const file = new File([blob], `Dati_Incollati_${Date.now()}.csv`, { type: 'text/csv' });
                        this.handleFileUpload(file);
                        return;
                    }
                }
            }
        });

        textarea.addEventListener('keydown', (e) => {
            const { promptHistory, historyIndex } = store.getState();

            if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                this.sendMessage();
            }

            if (e.key === 'ArrowUp' && textarea.selectionStart === 0) {
                if (historyIndex < promptHistory.length - 1) {
                    if (historyIndex === -1) store.setState({ bufferInput: textarea.value });
                    const newIndex = historyIndex + 1;
                    textarea.value = promptHistory[newIndex];
                    store.setState({ historyIndex: newIndex });
                }
            }
            if (e.key === 'ArrowDown' && textarea.selectionEnd === textarea.value.length) {
                if (historyIndex > -1) {
                    const newIndex = historyIndex - 1;
                    textarea.value = newIndex === -1 ? store.getState().bufferInput : promptHistory[newIndex];
                    store.setState({ historyIndex: newIndex });
                }
            }
        });

        sendBtn.addEventListener('click', () => this.handleButtonClick());
    }

    handleButtonClick() {
        const state = store.getState();
        if (state.isStreaming) {
            api.stopStream();
            const { promptHistory } = store.getState();
            const textarea = this.querySelector('#prompt-input');
            if (promptHistory && promptHistory.length > 0) {
                textarea.value = promptHistory[0];
                this.autoResize(textarea);
                textarea.focus();
            }
        } else {
            this.sendMessage();
        }
    }

    _onStoreChange(state) {
        if (
            state.isStreaming === this._prevIsStreaming &&
            state.sessionFiles === this._prevSessionFiles
        ) {
            return; // Niente di rilevante per noi è cambiato (es. solo le metriche).
        }
        this.updateUI(state);
    }

    updateUI(state) {
        this._prevIsStreaming = state.isStreaming;
        this._prevSessionFiles = state.sessionFiles;
        this.renderAttachments();
        const btn = this.querySelector('#send-btn');
        if (state.isStreaming) {
            btn.classList.add('stop-mode');
            btn.title = 'Interrompi generazione';
            btn.innerHTML = `<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="6" width="12" height="12" rx="2" ry="2"></rect></svg>`;
        } else {
            btn.classList.remove('stop-mode');
            btn.title = 'Invia';
            btn.innerHTML = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/></svg>`;
        }
    }

    autoResize(textarea) {
        textarea.style.height = 'auto';
        textarea.style.height = textarea.scrollHeight + 'px';
    }

    async sendMessage() {
        const textarea = this.querySelector('#prompt-input');
        const text = textarea.value.trim();
        if (!text || store.getState().isStreaming) return;

        const pendingUploads = (store.getState().sessionFiles || []).some(f => f.loading);
        if (pendingUploads) {
            textarea.placeholder = 'Attendi il completamento del caricamento...';
            setTimeout(() => { textarea.placeholder = 'Inserisci un messaggio...'; }, 2000);
            return;
        }

        store.addMessage({ role: 'user', content: text });
        textarea.value = '';
        this.autoResize(textarea);
        
        const sessionFiles = store.getState().sessionFiles || [];
        const activeFiles = sessionFiles.filter(f => f.autoProfile);
        await api.streamChat(text, activeFiles.map(f => f.id).filter(id => !id.startsWith('temp_')));
    }

    async handleFileUpload(file) {
        const tempId = 'temp_' + Date.now();
        store.addSessionFile({ id: tempId, name: file.name, loading: true, progress: 0, autoProfile: true });

        try {
            const result = await api.uploadFile(file, (pct) => {
                store.updateSessionFile(tempId, { progress: pct });
            });
            store.updateSessionFile(tempId, { id: result.file_id, name: result.filename, loading: false, progress: 100, autoProfile: true });
        } catch (e) {
            store.removeSessionFile(tempId);
            alert("Errore caricamento file");
        }
    }

    removeAttachment(id) {
        // Invece di cancellarlo, togliamo la spunta per escluderlo da questa discussione
        store.updateSessionFile(id, { autoProfile: false });
    }

    renderAttachments() {
        const container = this.querySelector('#attachments-container');
        const files = (store.getState().sessionFiles || []).filter(f => f.autoProfile);
        if (!files || files.length === 0) {
            container.classList.add('hidden');
            container.innerHTML = '';
            return;
        }
        
        container.classList.remove('hidden');
        container.innerHTML = files.map(f => `
            <div class="file-badge ${f.loading ? 'loading' : ''}" data-file-id="${f.id}">
                ${f.loading
                    ? `<div class="spinner"></div>`
                    : `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"/><polyline points="14 2 14 8 20 8"/></svg>`
                }
                ${f.name}${f.loading ? ` ${f.progress ?? 0}%` : ''}
                ${!f.loading ? `<button class="remove-attachment-btn" data-file-id="${f.id}"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button>` : ''}
            </div>
        `).join('');

        // Usa event delegation sul container (sicuro, nessun dipendenza da Shadow DOM o window)
        container.querySelectorAll('.remove-attachment-btn').forEach(btn => {
            btn.addEventListener('click', () => this.removeAttachment(btn.dataset.fileId));
        });
    }
}

customElements.define('agent-prompt', SmartPrompt);
export default SmartPrompt;
