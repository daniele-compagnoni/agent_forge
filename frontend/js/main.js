/**
 * Percorso: frontend/js/main.js
 * Autori: Daniele Compagnoni, Michele Pio Forlani, Salvatore Iavarone
 * 
 * Descrizione: Punto di ingresso dell'applicazione SPA. Importa componenti, store e API;
 *  avvia il polling delle metriche di sistema e gestisce comportamenti specifici come
 *  l'espansione automatica dei log in fase di stampa.
 */

import { formatOrchestratorLabel } from './utils/formatters.js';
import { store } from './store/index.js';
import { api } from './api/index.js';

import './components/chat/AgentChat.js';
import './components/chat/SmartPrompt.js';
import './components/modals/DbConfigModal.js';
import './components/modals/PromptEditorModal.js';
import './components/panels/ControlPlane.js';
import './components/modals/AgentInfoModal.js';
import './components/modals/TelemetryInfoModal.js';
import './components/modals/LangGraphModal.js';
import './components/panels/ModelsPanel.js';
import './components/modals/ApiKeysModal.js';

async function _updateOrchestratorSubtitle() {
    try {
        const config = await api.getModelsConfig();
        const sup = config.supervisor || config.default || {};
        const el = document.getElementById('model-subtitle');
        if (el) el.textContent = formatOrchestratorLabel(sup.provider || 'openrouter', sup.model || '');
    } catch (_) { /* lascia il testo di fallback */ }
}

document.addEventListener('DOMContentLoaded', () => {
    console.log('AgentForge SPA Initialized — Control Plane');

    // Avvio polling metriche sistema (telemetria Control Plane, ogni 5s)
    api.startMetricsPolling(5000);

    // Label dinamica modello orchestratore (supervisor)
    _updateOrchestratorSubtitle();
    document.addEventListener('models:saved', _updateOrchestratorSubtitle);

    // Ripristino badge DB dalla sessione salvata (fallback per reload pagina)
    const dbModal = document.getElementById('db-config-modal');
    const saved = sessionStorage.getItem('model_db_config');
    if (dbModal && saved) {
        try {
            const config = JSON.parse(saved);
            if (config.db_type) {
                // Aggiorna lo store per far reagire la Control Plane
                store.setState({ dbConfig: config });
                dbModal.updateStatusBadge(config);
            }
        } catch (e) { /* ignora */ }
    }

    // Bottone PDF (rimasto nell'header principale, non nella sidebar)
    const downloadPdfBtn = document.getElementById('download-pdf-btn');
    if (downloadPdfBtn) {
        downloadPdfBtn.addEventListener('click', () => {
            window.print();
        });
    }

    // Gestione visibilità log durante la stampa:
    // Apre tutti gli accordion dei log prima della stampa, li richiude dopo.
    const detailsState = new Map();
    window.addEventListener('beforeprint', () => {
        document.querySelectorAll('details.log-accordion').forEach(details => {
            detailsState.set(details, details.hasAttribute('open'));
            details.setAttribute('open', '');
        });
    });
    window.addEventListener('afterprint', () => {
        document.querySelectorAll('details.log-accordion').forEach(details => {
            if (!detailsState.get(details)) {
                details.removeAttribute('open');
            }
        });
        detailsState.clear();
    });

    // Pulizia del polling al chiusura della tab
    window.addEventListener('beforeunload', () => {
        api.stopMetricsPolling();
    });

    // ── Navigazione viste (chat ↔ models) ────────────────────────────────────
    const mainHeader    = document.querySelector('.main-header');
    const chatContainer = document.getElementById('chat-container');
    const inputArea     = document.querySelector('.input-area');
    const modelsPanel   = document.getElementById('models-panel');

    store.subscribe((state) => {
        if (!modelsPanel) return;
        if (state.currentView === 'models') {
            mainHeader?.style && (mainHeader.style.display = 'none');
            chatContainer?.style && (chatContainer.style.display = 'none');
            inputArea?.style && (inputArea.style.display = 'none');
            modelsPanel.style.display = 'flex';
        } else {
            mainHeader?.style && (mainHeader.style.display = '');
            chatContainer?.style && (chatContainer.style.display = '');
            inputArea?.style && (inputArea.style.display = '');
            modelsPanel.style.display = 'none';
        }
    });

    // ── Left Sidebar Interactivity (Chat History) ────────────────────────────
    const historyList = document.getElementById('chat-history-list');

    async function loadSessions() {
        try {
            const data = await api.getSessions();
            renderSessions(data.sessions || []);
        } catch (e) {
            console.error('Error loading sessions', e);
        }
    }

    function renderSessions(sessions) {
        if (!historyList) return;
        historyList.innerHTML = '';
        const currentSession = store.getState().sessionId;
        
        let activeTitle = 'Nuova Chat';

        sessions.forEach(sess => {
            if (sess.id === currentSession) {
                activeTitle = sess.title || 'Nuova Chat';
            }
            const li = document.createElement('li');
            li.className = `sidebar-item ${sess.id === currentSession ? 'active' : ''}`;
            li.innerHTML = `
                <div class="sidebar-icon bg-cyan">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path></svg>
                </div>
                <span class="sidebar-text" title="${sess.title}">${sess.title}</span>
                <input class="sidebar-edit-input" style="display:none; flex:1; background:transparent; border:1px solid var(--border-color, #ccc); color:inherit; margin-left:5px; border-radius:3px; padding:2px;" value="${sess.title}">
                <button class="edit-session-btn" style="background:none; border:none; color:var(--text-muted); cursor:pointer; margin-left:auto; display:none;" title="Rename">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 3a2.828 2.828 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z"></path></svg>
                </button>
                <button class="delete-session-btn" style="background:none; border:none; color:var(--text-muted); cursor:pointer; margin-left:5px; display:none;" title="Delete">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
                </button>
            `;
            
            const textSpan = li.querySelector('.sidebar-text');
            const editInput = li.querySelector('.sidebar-edit-input');
            const editBtn = li.querySelector('.edit-session-btn');
            const delBtn = li.querySelector('.delete-session-btn');

            const startEdit = (e) => {
                e.stopPropagation();
                textSpan.style.display = 'none';
                editInput.style.display = 'block';
                editBtn.style.display = 'none';
                delBtn.style.display = 'none';
                editInput.focus();
            };

            const finishEdit = async () => {
                textSpan.style.display = 'block';
                editInput.style.display = 'none';
                if (editInput.value !== sess.title && editInput.value.trim() !== '') {
                    try {
                        await api.renameSession(sess.id, editInput.value.trim());
                        loadSessions(); // Reload
                    } catch (err) {
                        console.error('Rename failed', err);
                        editInput.value = sess.title;
                    }
                } else {
                    editInput.value = sess.title;
                }
            };

            textSpan.addEventListener('dblclick', startEdit);
            editBtn.addEventListener('click', startEdit);
            
            editInput.addEventListener('blur', finishEdit);
            editInput.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') finishEdit();
                if (e.key === 'Escape') {
                    editInput.value = sess.title;
                    textSpan.style.display = 'block';
                    editInput.style.display = 'none';
                }
            });
            editInput.addEventListener('click', (e) => e.stopPropagation());

            // Mostra icona elimina/rinomina all'hover
            li.addEventListener('mouseenter', () => { 
                if(editInput.style.display === 'none') {
                    editBtn.style.display = 'block';
                    delBtn.style.display = 'block'; 
                }
            });
            li.addEventListener('mouseleave', () => { 
                editBtn.style.display = 'none';
                delBtn.style.display = 'none'; 
            });

            li.querySelector('.delete-session-btn').addEventListener('click', async (e) => {
                e.stopPropagation();
                if(confirm('Eliminare questa chat?')) {
                    li.remove(); // Rimuove subito l'elemento dalla UI per feedback visivo
                    try {
                        await api.deleteSession(sess.id);
                        if(sess.id === store.getState().sessionId) {
                            const newSess = await api.createSession("Nuova Conversazione");
                            store.setState({ sessionId: newSess.id, messages: [] });
                            sessionStorage.setItem('agentforge_session_id', newSess.id);
                            loadSessions();
                        } else {
                            loadSessions();
                        }
                    } catch (err) {
                        console.error('Delete failed', err);
                        loadSessions(); // Ricarica in caso di errore
                    }
                }
            });

            li.addEventListener('click', async () => {
                _closeAllSidebars();
                // Change visual active state
                historyList.querySelectorAll('.sidebar-item').forEach(el => el.classList.remove('active'));
                li.classList.add('active');
                
                // Update store and load messages
                store.setState({ sessionId: sess.id });
                sessionStorage.setItem('agentforge_session_id', sess.id);
                
                try {
                    const msgData = await api.getSessionMessages(sess.id);
                    const mappedMsgs = (msgData.messages || []).map(m => ({
                        ...m,
                        nodes: m.nodes || [],
                        figures: m.figures || [],
                        tables: m.tables || []
                    }));
                    store.setState({ messages: mappedMsgs });
                } catch(e) {
                    console.error(e);
                }
                
                document.dispatchEvent(new CustomEvent('session:switched', { detail: { id: sess.id } }));
                
                const titleEl = document.getElementById('current-chat-title');
                if (titleEl) {
                    titleEl.textContent = sess.title || 'Nuova Chat';
                }
            });
            historyList.appendChild(li);
        });

        const titleEl = document.getElementById('current-chat-title');
        if (titleEl) {
            titleEl.textContent = activeTitle;
        }
    }

    document.querySelector('.new-chat-btn')?.addEventListener('click', async () => {
        _closeAllSidebars();
        const btn = document.querySelector('.new-chat-btn');
        const origText = btn.innerHTML;
        btn.innerHTML = 'Creating...';
        
        try {
            const newSess = await api.createSession("Nuova Conversazione");
            store.setState({ sessionId: newSess.id, messages: [] });
            sessionStorage.setItem('agentforge_session_id', newSess.id);
            await loadSessions();
        } catch(e) {
            console.error(e);
        }
        
        btn.innerHTML = origText;
    });



    // ── Pulsante "Cancella tutte le chat" ────────────────────────────────────
    document.getElementById('clear-all-chats-btn')?.addEventListener('click', async () => {
        if (!confirm('Eliminare TUTTE le conversazioni? L\'operazione non è reversibile.')) return;
        try {
            const data = await api.getSessions();
            const sessions = data.sessions || [];
            // Cancella in serie per non sovraccaricare il gateway
            for (const sess of sessions) {
                try { await api.deleteSession(sess.id); } catch (_) { /* continua */ }
            }
            // Crea una nuova sessione vuota e aggiorna lo store
            const newSess = await api.createSession('Nuova Conversazione');
            store.setState({ sessionId: newSess.id, messages: [] });
            sessionStorage.setItem('agentforge_session_id', newSess.id);
            await loadSessions();
        } catch (err) {
            console.error('Errore durante la cancellazione di tutte le chat:', err);
        }
    });

    // Inizializza cronologia
    loadSessions();

    // Titolo header dinamico: aggiorna quando il backend rinomina la sessione
    document.addEventListener('session:renamed', (e) => {
        const { id, title } = e.detail || {};
        if (id && id === store.getState().sessionId) {
            const titleEl = document.getElementById('current-chat-title');
            if (titleEl) titleEl.textContent = title || 'Nuova Chat';
        }
        loadSessions();
    });

    // Shortcut globale Ctrl+Shift+K → apre modal API Keys
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') _closeAllSidebars();
        if (e.ctrlKey && e.shiftKey && e.key === 'K') {
            e.preventDefault();
            document.getElementById('api-keys-modal')?.open();
        }
    });

    // ── Sidebar & input resize / collapse ────────────────────────────────────
    const app                = document.getElementById('app');
    const sidebarLeft        = document.querySelector('.sidebar-left');
    const sidebarRight       = document.querySelector('.sidebar-right');
    const sidebarOverlay     = document.getElementById('sidebar-overlay');
    const sidebarLeftToggle  = document.getElementById('sidebar-left-toggle');
    const sidebarRightToggle = document.getElementById('sidebar-right-toggle');

    const SIDEBAR_DEFAULTS   = { left: 280, right: 320 };
    const SIDEBAR_MIN        = { left: 160, right: 180 };
    const SIDEBAR_MAX        = { left: 480, right: 520 };
    const COLLAPSE_AT        = 80;

    // --- width helpers ---
    function _getSidebarWidth(side) {
        const prop = side === 'left' ? '--sidebar-left-width' : '--sidebar-right-width';
        const inline = app.style.getPropertyValue(prop);
        if (inline) return parseInt(inline);
        return parseInt(getComputedStyle(document.documentElement).getPropertyValue(prop))
            || SIDEBAR_DEFAULTS[side];
    }
    function _setSidebarWidth(side, px) {
        const prop = side === 'left' ? '--sidebar-left-width' : '--sidebar-right-width';
        app.style.setProperty(prop, px + 'px');
    }

    // --- desktop collapse / expand ---
    // Content fades out immediately via is-collapsing, then the grid column
    // animates to 0 over 220ms. is-expanding hides content while width opens.
    function _collapseSidebarDesktop(side) {
        const el = side === 'left' ? sidebarLeft : sidebarRight;
        if (el.classList.contains('is-collapsed') || el.classList.contains('is-collapsing')) return;
        el.dataset.prevWidth = _getSidebarWidth(side);
        el.classList.add('is-collapsing');
        _setSidebarWidth(side, 0);
        setTimeout(() => {
            el.classList.remove('is-collapsing');
            el.classList.add('is-collapsed');
        }, 240);
        localStorage.setItem(`af_sidebar_${side}_collapsed`, '1');
        localStorage.removeItem(`af_sidebar_${side}_width`);
    }
    function _expandSidebarDesktop(side) {
        const el = side === 'left' ? sidebarLeft : sidebarRight;
        if (!el.classList.contains('is-collapsed')) return;
        el.classList.remove('is-collapsed');
        el.classList.add('is-expanding');
        const target = parseInt(el.dataset.prevWidth)
            || parseInt(localStorage.getItem(`af_sidebar_${side}_width`))
            || SIDEBAR_DEFAULTS[side];
        _setSidebarWidth(side, target);
        setTimeout(() => el.classList.remove('is-expanding'), 240);
        localStorage.removeItem(`af_sidebar_${side}_collapsed`);
    }

    // --- overlay helpers (mobile / tablet) ---
    function _openOverlay(el) {
        el.classList.add('is-open');
        sidebarOverlay.classList.add('is-active');
    }
    function _closeOverlay(el) {
        el.classList.remove('is-open');
        if (!sidebarLeft.classList.contains('is-open') &&
            !sidebarRight.classList.contains('is-open')) {
            sidebarOverlay.classList.remove('is-active');
        }
    }
    // Closes mobile overlays only — never collapses desktop panels
    function _closeAllSidebars() {
        if (window.innerWidth <= 768)  sidebarLeft.classList.remove('is-open');
        if (window.innerWidth <= 1200) sidebarRight.classList.remove('is-open');
        if (!sidebarLeft.classList.contains('is-open') &&
            !sidebarRight.classList.contains('is-open')) {
            sidebarOverlay.classList.remove('is-active');
        }
    }

    // --- toggle button handlers (desktop + mobile unified) ---
    sidebarLeftToggle?.addEventListener('click', () => {
        if (window.innerWidth > 768) {
            sidebarLeft.classList.contains('is-collapsed')
                ? _expandSidebarDesktop('left')
                : _collapseSidebarDesktop('left');
        } else {
            sidebarLeft.classList.contains('is-open')
                ? _closeOverlay(sidebarLeft)
                : _openOverlay(sidebarLeft);
        }
    });
    sidebarRightToggle?.addEventListener('click', () => {
        if (window.innerWidth > 1200) {
            sidebarRight.classList.contains('is-collapsed')
                ? _expandSidebarDesktop('right')
                : _collapseSidebarDesktop('right');
        } else {
            sidebarRight.classList.contains('is-open')
                ? _closeOverlay(sidebarRight)
                : _openOverlay(sidebarRight);
        }
    });
    sidebarOverlay?.addEventListener('click', _closeAllSidebars);

    // --- drag-to-resize sidebar handles ---
    function _initSidebarResize(side) {
        const handle = document.getElementById(`sidebar-${side}-resizer`);
        if (!handle) return;
        const el = side === 'left' ? sidebarLeft : sidebarRight;
        const breakpoint = side === 'right' ? 1200 : 768;

        handle.addEventListener('mousedown', e => {
            if (window.innerWidth <= breakpoint) return;
            e.preventDefault();
            const startX = e.clientX;
            const startW = _getSidebarWidth(side);
            handle.classList.add('is-dragging');
            document.body.classList.add('is-resizing');

            function onMove(e) {
                const delta = side === 'left' ? e.clientX - startX : startX - e.clientX;
                const w = Math.max(0, Math.min(SIDEBAR_MAX[side], startW + delta));
                _setSidebarWidth(side, w);
                el.classList.toggle('will-collapse', w < COLLAPSE_AT);
            }
            function onUp(e) {
                handle.classList.remove('is-dragging');
                document.body.classList.remove('is-resizing');
                el.classList.remove('will-collapse');
                const delta = side === 'left' ? e.clientX - startX : startX - e.clientX;
                const finalW = startW + delta;
                if (finalW < COLLAPSE_AT) {
                    el.dataset.prevWidth = Math.max(startW, SIDEBAR_MIN[side]);
                    el.classList.add('is-collapsing');
                    _setSidebarWidth(side, 0);
                    setTimeout(() => {
                        el.classList.remove('is-collapsing');
                        el.classList.add('is-collapsed');
                        localStorage.setItem(`af_sidebar_${side}_collapsed`, '1');
                    }, 240);
                } else {
                    const clamped = Math.max(SIDEBAR_MIN[side], Math.min(SIDEBAR_MAX[side], finalW));
                    _setSidebarWidth(side, clamped);
                    localStorage.setItem(`af_sidebar_${side}_width`, clamped);
                    localStorage.removeItem(`af_sidebar_${side}_collapsed`);
                }
                document.removeEventListener('mousemove', onMove);
                document.removeEventListener('mouseup', onUp);
            }
            document.addEventListener('mousemove', onMove);
            document.addEventListener('mouseup', onUp);
        });
    }
    _initSidebarResize('left');
    _initSidebarResize('right');

    // --- restore persisted sidebar state ---
    ['left', 'right'].forEach(side => {
        const savedW = localStorage.getItem(`af_sidebar_${side}_width`);
        const collapsed = localStorage.getItem(`af_sidebar_${side}_collapsed`);
        if (collapsed) {
            _setSidebarWidth(side, 0);
            (side === 'left' ? sidebarLeft : sidebarRight).classList.add('is-collapsed');
        } else if (savedW) {
            _setSidebarWidth(side, parseInt(savedW));
        }
    });

    // --- drag-to-resize input area ---
    function _initInputResize() {
        const handle = document.getElementById('input-resizer');
        if (!handle || !inputArea) return;
        const MIN_H = 100, MAX_H = 520;

        handle.addEventListener('mousedown', e => {
            e.preventDefault();
            const startY = e.clientY;
            const startH = inputArea.getBoundingClientRect().height;
            handle.classList.add('is-dragging');
            document.body.classList.add('is-resizing-v');

            function onMove(e) {
                const h = Math.max(MIN_H, Math.min(MAX_H, startH - (e.clientY - startY)));
                inputArea.style.height = h + 'px';
                inputArea.style.flexShrink = '0';
            }
            function onUp() {
                handle.classList.remove('is-dragging');
                document.body.classList.remove('is-resizing-v');
                document.removeEventListener('mousemove', onMove);
                document.removeEventListener('mouseup', onUp);
            }
            document.addEventListener('mousemove', onMove);
            document.addEventListener('mouseup', onUp);
        });
    }
    _initInputResize();
});

