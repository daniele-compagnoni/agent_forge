/**
 * Percorso: frontend/js/components/ApiKeysModal.js
 * Descrizione: Modal per la gestione dei provider LLM e delle API key.
 *  Accessibile via pulsante "Gestisci API Keys" nella sidebar o Ctrl+Shift+K.
 */
import { api } from '../../api/index.js';

const PROVIDER_META = {
    openrouter: { label: 'OpenRouter',      icon: '<i class="bi bi-shuffle"></i>', placeholder: 'sk-or-...' },
    openai:     { label: 'OpenAI',          icon: '<i class="bi bi-robot"></i>', placeholder: 'sk-...' },
    anthropic:  { label: 'Anthropic',       icon: '<i class="bi bi-cpu-fill"></i>', placeholder: 'sk-ant-...' },
};

class ApiKeysModal extends HTMLElement {
    constructor() {
        super();
        this.isOpen = false;
        this._providers = {};
        this._handleKeyDown = (e) => { if (e.key === 'Escape' && this.isOpen) this.close(); };
    }

    connectedCallback() {
        this.innerHTML = `
        <style>
            .ak-overlay {
                display: none; position: fixed; inset: 0;
                background: rgba(2, 6, 23, 0.85);
                backdrop-filter: blur(8px); -webkit-backdrop-filter: blur(8px);
                z-index: 1100; align-items: center; justify-content: center;
            }
            .ak-overlay.active { display: flex; }
            .ak-modal {
                background: rgba(10, 15, 28, 0.97);
                border: 1px solid rgba(255,255,255,0.1);
                border-top: 1px solid rgba(255,255,255,0.15);
                border-radius: var(--radius-xl);
                width: 560px; max-width: 95vw; max-height: 88vh;
                overflow: hidden; display: flex; flex-direction: column;
                box-shadow: 0 20px 60px -10px rgba(0,0,0,0.5);
                animation: ak-slide-up 0.22s cubic-bezier(0.16, 1, 0.3, 1);
            }
            @keyframes ak-slide-up {
                from { transform: translateY(16px) scale(0.98); opacity: 0; }
                to   { transform: translateY(0) scale(1); opacity: 1; }
            }
            .ak-header {
                display: flex; align-items: center; justify-content: space-between;
                padding: 1.25rem 1.5rem;
                border-bottom: 1px solid rgba(255,255,255,0.07);
                background: rgba(255, 255, 255, 0.02);
                flex-shrink: 0;
            }
            .ak-title-row { display: flex; align-items: center; gap: 0.75rem; }
            .ak-icon-box {
                width: 36px; height: 36px; border-radius: 8px;
                background: #f59e0b;
                display: flex; align-items: center; justify-content: center;
                font-size: 1.1rem; flex-shrink: 0;
            }
            .ak-header h2 { font-size: 1rem; font-weight: 600; color: #f8fafc; margin: 0; }
            .ak-header p  { font-size: 0.72rem; color: #94a3b8; margin: 2px 0 0; }
            .ak-close-btn {
                background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.08);
                color: #94a3b8; width: 32px; height: 32px; border-radius: var(--radius-sm);
                cursor: pointer; display: flex; align-items: center; justify-content: center;
                transition: all var(--transition-smooth);
            }
            .ak-close-btn:hover { background: rgba(244,63,94,0.15); color: #f43f5e; border-color: rgba(244,63,94,0.3); }
            .ak-body { flex: 1; min-height: 0; overflow-y: auto; padding: 1rem 1.25rem; display: flex; flex-direction: column; gap: 0.75rem; }
            .ak-loading { text-align: center; color: #94a3b8; padding: 2rem; font-size: 0.85rem; }
            /* Provider row */
            .ak-row {
                background: rgba(255,255,255,0.025); border: 1px solid rgba(255,255,255,0.08);
                border-radius: var(--radius-md); overflow: hidden;
                flex-shrink: 0;
            }
            .ak-row-header {
                display: flex; align-items: center; gap: 0.75rem;
                padding: 0.75rem 1rem;
                background: rgba(255,255,255,0.02);
            }
            .ak-provider-icon { font-size: 1.1rem; flex-shrink: 0; }
            .ak-provider-info { flex: 1; }
            .ak-provider-name { font-size: 0.85rem; font-weight: 600; color: #f8fafc; display: block; }
            .ak-badge {
                display: inline-flex; align-items: center; gap: 0.3rem;
                font-size: 0.65rem; font-weight: 600; padding: 0.15rem 0.5rem;
                border-radius: var(--radius-pill); margin-top: 2px;
            }
            .ak-badge-ok  { background: rgba(16,185,129,0.15); color: #10b981; border: 1px solid rgba(16,185,129,0.3); }
            .ak-badge-off { background: rgba(255,255,255,0.04); color: #64748b; border: 1px solid rgba(255,255,255,0.08); }
            .ak-badge-err { background: rgba(244,63,94,0.12); color: #f43f5e; border: 1px solid rgba(244,63,94,0.25); }
            .ak-row-body { padding: 0.75rem 1rem; border-top: 1px solid rgba(255,255,255,0.06); }
            .ak-label { font-size: 0.72rem; color: #94a3b8; display: block; margin-bottom: 0.35rem; font-weight: 500; }
            .ak-input-row { display: flex; width: 100%; gap: 0.5rem; align-items: center; }
            .ak-input {
                flex: 1; min-width: 0; box-sizing: border-box;
                background: rgba(255,255,255,0.04); border: 1px solid rgba(255,255,255,0.1);
                border-radius: var(--radius-sm); padding: 0.45rem 0.65rem;
                color: #f8fafc; font-size: 0.82rem; font-family: inherit;
                outline: none; transition: border-color var(--transition-fast);
            }
            .ak-input:focus { border-color: rgba(14,165,233,0.5); background: rgba(14,165,233,0.04); }
            .ak-btn {
                border: none; border-radius: var(--radius-sm); cursor: pointer;
                font-size: 0.78rem; font-family: inherit; font-weight: 500;
                padding: 0.45rem 0.9rem; white-space: nowrap; transition: all var(--transition-fast);
            }
            .ak-btn:disabled { opacity: 0.5; cursor: not-allowed; }
            .ak-btn-primary { background: rgba(14,165,233,0.15); color: #0ea5e9; border: 1px solid rgba(14,165,233,0.3); }
            .ak-btn-primary:hover:not(:disabled) { background: rgba(14,165,233,0.25); }
            .ak-btn-test    { background: rgba(99,102,241,0.12); color: #818cf8; border: 1px solid rgba(99,102,241,0.25); }
            .ak-btn-test:hover:not(:disabled) { background: rgba(99,102,241,0.22); }
            .ak-btn-edit    { background: rgba(255,255,255,0.06); color: #94a3b8; border: 1px solid rgba(255,255,255,0.1); }
            .ak-btn-edit:hover:not(:disabled) { background: rgba(255,255,255,0.1); color: #f8fafc; }
            .ak-btn-danger  { background: transparent; color: #f43f5e; border: 1px solid rgba(244,63,94,0.25); }
            .ak-btn-danger:hover:not(:disabled) { background: rgba(244,63,94,0.1); }
            .ak-key-preview {
                display: flex; align-items: center; gap: 0.5rem;
                background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.06);
                border-radius: var(--radius-sm); padding: 0.4rem 0.65rem;
            }
            .ak-key-mask { flex: 1; font-family: 'JetBrains Mono', monospace; font-size: 0.78rem; color: #64748b; letter-spacing: 0.05em; }
            .ak-test-result { font-size: 0.72rem; font-weight: 500; display: block; margin-top: 0.4rem; min-height: 1.1em; }
            .ak-test-result.ok    { color: #10b981; }
            .ak-test-result.error { color: #f43f5e; }
            .ak-shortcut-hint {
                text-align: center; font-size: 0.65rem; color: #475569;
                padding: 0.5rem; border-top: 1px solid rgba(255,255,255,0.05); flex-shrink: 0;
            }
            .ak-shortcut-hint kbd {
                background: rgba(255,255,255,0.06); border: 1px solid rgba(255,255,255,0.1);
                border-radius: 3px; padding: 0.1rem 0.3rem; font-size: 0.62rem;
            }
        </style>

        <div class="ak-overlay" id="ak-overlay">
            <div class="ak-modal">
                <div class="ak-header">
                    <div class="ak-title-row">
                        <div class="ak-icon-box"><i class="bi bi-key-fill" style="color: white;"></i></div>
                        <div>
                            <h2>Gestione Provider & API Keys</h2>
                            <p>Configura le credenziali per ogni provider LLM</p>
                        </div>
                    </div>
                    <button class="ak-close-btn" id="ak-close" aria-label="Chiudi">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                    </button>
                </div>
                <div class="ak-body" id="ak-body">
                    <div class="ak-loading">Caricamento provider...</div>
                </div>
                <div class="ak-shortcut-hint">
                    Apri con <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>K</kbd> da qualsiasi schermata
                </div>
            </div>
        </div>
        `;
        this._bindShellEvents();
    }

    _bindShellEvents() {
        const overlay = this.querySelector('#ak-overlay');
        overlay.addEventListener('click', (e) => { if (e.target === overlay) this.close(); });
        this.querySelector('#ak-close').addEventListener('click', () => this.close());
    }

    async open() {
        this.isOpen = true;
        this.querySelector('#ak-overlay').classList.add('active');
        document.addEventListener('keydown', this._handleKeyDown);
        await this._loadAndRender();
    }

    close() {
        this.isOpen = false;
        this.querySelector('#ak-overlay').classList.remove('active');
        document.removeEventListener('keydown', this._handleKeyDown);
    }

    async _loadAndRender() {
        const body = this.querySelector('#ak-body');
        body.innerHTML = '<div class="ak-loading">Caricamento...</div>';
        try {
            this._providers = await api.getProviders();
            this._renderBody();
        } catch (err) {
            body.innerHTML = `<div class="ak-loading" style="color:#f43f5e">Errore: ${err.message}</div>`;
        }
    }

    _renderBody() {
        const body = this.querySelector('#ak-body');
        body.innerHTML = [
            this._renderCloudRow('openrouter'),
            this._renderCloudRow('openai'),
            this._renderCloudRow('anthropic'),
            this._renderOllamaRow(),
        ].join('');
        this._bindBodyEvents();
    }

    _renderCloudRow(provider) {
        const meta = PROVIDER_META[provider];
        const info = this._providers[provider] || {};
        const configured = info.configured;
        return `
        <div class="ak-row" id="ak-row-${provider}">
            <div class="ak-row-header">
                <span class="ak-provider-icon">${meta.icon}</span>
                <div class="ak-provider-info">
                    <span class="ak-provider-name">${meta.label}</span>
                    <span class="ak-badge ${configured ? 'ak-badge-ok' : 'ak-badge-off'}">${configured ? '<i class="bi bi-check-circle-fill"></i> Configurata' : 'Non configurata'}</span>
                </div>
                ${configured ? `<button class="ak-btn ak-btn-danger" data-action="delete" data-provider="${provider}" title="Rimuovi chiave"><i class="bi bi-trash3-fill"></i></button>` : ''}
            </div>
            <div class="ak-row-body" id="ak-body-${provider}">
                ${configured
                    ? `<div class="ak-key-preview">
                           <span class="ak-key-mask">••••••••••••••••••••••••</span>
                           <button class="ak-btn ak-btn-edit" data-action="edit" data-provider="${provider}">Modifica</button>
                       </div>`
                    : this._renderKeyInput(provider, meta.placeholder)
                }
                <span class="ak-test-result" id="ak-result-${provider}"></span>
            </div>
        </div>`;
    }

    _renderKeyInput(provider, placeholder) {
        return `
        <label class="ak-label">API Key</label>
        <div class="ak-input-row">
            <input type="password" class="ak-input" id="ak-key-${provider}"
                   placeholder="${placeholder}" autocomplete="new-password">
            <button class="ak-btn ak-btn-primary" data-action="save" data-provider="${provider}">Aggiungi</button>
        </div>`;
    }

    _bindBodyEvents() {
        this.querySelector('#ak-body').addEventListener('click', (e) => {
            const btn = e.target.closest('[data-action]');
            if (!btn) return;
            const action = btn.dataset.action;
            const provider = btn.dataset.provider;
            if (action === 'save')        this._saveKey(provider);
            if (action === 'edit')        this._showEditInput(provider);
            if (action === 'delete')      this._deleteKey(provider);
            if (action === 'save-ollama') this._saveOllama();
            if (action === 'test-ollama') this._testOllama();
        });
    }

    _showEditInput(provider) {
        const bodyDiv = this.querySelector(`#ak-body-${provider}`);
        if (!bodyDiv) return;
        const meta = PROVIDER_META[provider];
        bodyDiv.innerHTML = `
            ${this._renderKeyInput(provider, meta?.placeholder || 'sk-...')}
            <span class="ak-test-result" id="ak-result-${provider}"></span>`;
        this.querySelector(`#ak-key-${provider}`)?.focus();
        // Rebind (il listener sul parent già cattura il click via event delegation)
    }

    async _saveKey(provider) {
        const input = this.querySelector(`#ak-key-${provider}`);
        const key = input?.value.trim();
        if (!key) { input?.focus(); return; }

        const btn = this.querySelector(`[data-action="save"][data-provider="${provider}"]`);
        if (btn) { btn.disabled = true; btn.textContent = '...'; }

        try {
            await api.saveApiKey(provider, key);
            await this._loadAndRender();
        } catch (err) {
            const result = this.querySelector(`#ak-result-${provider}`);
            if (result) { result.innerHTML = `<i class="bi bi-x-circle-fill"></i> ${err.message}`; result.className = 'ak-test-result error'; }
            if (btn) { btn.disabled = false; btn.textContent = 'Aggiungi'; }
        }
    }

    async _deleteKey(provider) {
        const meta = PROVIDER_META[provider];
        if (!confirm(`Rimuovere la chiave per ${meta?.label || provider}?`)) return;
        try {
            await api.deleteApiKey(provider);
            await this._loadAndRender();
        } catch (err) {
            alert(`Errore eliminazione: ${err.message}`);
        }
    }

    _renderOllamaRow() {
        const info = this._providers['ollama'] || {};
        const configured = info.configured;
        const currentUrl = info.url || '';
        return `
        <div class="ak-row" id="ak-row-ollama">
            <div class="ak-row-header">
                <span class="ak-provider-icon"><i class="bi bi-box-fill"></i></span>
                <div class="ak-provider-info">
                    <span class="ak-provider-name">Ollama</span>
                    <span class="ak-badge ${configured ? 'ak-badge-ok' : 'ak-badge-off'}">${configured ? '<i class="bi bi-check-circle-fill"></i> Configurato' : 'Non configurato'}</span>
                </div>
                ${configured ? `<button class="ak-btn ak-btn-danger" data-action="delete" data-provider="ollama" title="Rimuovi URL"><i class="bi bi-trash3-fill"></i></button>` : ''}
            </div>
            <div class="ak-row-body" id="ak-body-ollama">
                <label class="ak-label">URL istanza Ollama</label>
                <div class="ak-input-row">
                    <input type="text" class="ak-input" id="ak-ollama-url"
                           placeholder="es. http://host.docker.internal:11434"
                           value="${configured ? currentUrl : ''}"
                           autocomplete="off">
                    <button class="ak-btn ak-btn-primary" data-action="save-ollama">Salva</button>
                    <button class="ak-btn ak-btn-test" data-action="test-ollama">Test</button>
                </div>
                <span class="ak-test-result" id="ak-result-ollama"></span>
            </div>
        </div>`;
    }

    async _saveOllama() {
        const input = this.querySelector('#ak-ollama-url');
        const url = input?.value.trim();
        if (!url) { input?.focus(); return; }
        const btn = this.querySelector('[data-action="save-ollama"]');
        if (btn) { btn.disabled = true; btn.textContent = '...'; }
        try {
            await api.saveApiKey('ollama', '', url);
            await this._loadAndRender();
        } catch (err) {
            const result = this.querySelector('#ak-result-ollama');
            if (result) { result.innerHTML = `<i class="bi bi-x-circle-fill"></i> ${err.message}`; result.className = 'ak-test-result error'; }
            if (btn) { btn.disabled = false; btn.textContent = 'Salva'; }
        }
    }

    async _testOllama() {
        const input = this.querySelector('#ak-ollama-url');
        const url = input?.value.trim();
        const result = this.querySelector('#ak-result-ollama');
        const btn = this.querySelector('[data-action="test-ollama"]');
        if (!url) { if (result) { result.textContent = 'Inserisci un URL prima'; result.className = 'ak-test-result error'; } return; }
        if (btn) { btn.disabled = true; btn.textContent = '...'; }
        try {
            const res = await api.testModel('ollama', '', url);
            if (result) {
                result.innerHTML = res.success ? `<i class="bi bi-check-circle-fill"></i> ${res.message} (${res.latency_ms}ms)` : `<i class="bi bi-x-circle-fill"></i> ${res.message}`;
                result.className = `ak-test-result ${res.success ? 'ok' : 'error'}`;
            }
        } catch (err) {
            if (result) { result.innerHTML = `<i class="bi bi-x-circle-fill"></i> ${err.message}`; result.className = 'ak-test-result error'; }
        } finally {
            if (btn) { btn.disabled = false; btn.textContent = 'Test'; }
        }
    }
}

customElements.define('api-keys-modal', ApiKeysModal);
export default ApiKeysModal;
