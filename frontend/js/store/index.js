/**
 * Percorso: frontend/js/store.js
 * Autori: Daniele Compagnoni, Michele Pio Forlani, Salvatore Iavarone
 * 
 * Descrizione: Stato centralizzato del frontend. Conserva i messaggi, la lista dei file caricati,
 *  le preferenze utente e le metriche di sistema; notifica i sottoscrittori a ogni modifica per garantire
 *  l'aggiornamento reattivo dell'interfaccia.
 */

class Store {
    constructor() {
        if (Store.instance) {
            return Store.instance;
        }

        // ── Generazione UUID sessione (persistente per tab, non oltre) ──────────
        // Usa sessionStorage per sopravvivere ai reload ma non alle nuove tab.
        let sessionId = sessionStorage.getItem('agentforge_session_id');
        if (!sessionId) {
            sessionId = (crypto.randomUUID ? crypto.randomUUID() : `sess_${Date.now()}_${Math.random().toString(36).slice(2)}`);
            sessionStorage.setItem('agentforge_session_id', sessionId);
        }

        this.state = {
            // ── Sessione ──────────────────────────────────────────────────────
            sessionId,

            // ── Chat ─────────────────────────────────────────────────────────
            messages: [],
            isStreaming: false,
            currentStreamingId: null,

            // ── Prompt History ────────────────────────────────────────────────
            promptHistory: JSON.parse(localStorage.getItem('model_history') || '[]'),
            historyIndex: -1,
            bufferInput: '',

            // ── Orchestrazione (LangGraph) ────────────────────────────────────
            activeNode: null,           // Nodo LangGraph in esecuzione (per animazione)
            nodeExecutionHistory: [],   // Sequenza ordinata di nodi eseguiti nel turno corrente
            lastGraphAction: '',        // Testo dell'ultimo evento 'action' SSE (live status)

            // ── File di Sessione ──────────────────────────────────────────────
            sessionFiles: [],

            // ── DB Config ─────────────────────────────────────────────────────
            dbConfig: {},

            // ── System Config (Macchina/LLM) ──────────────────────────────────
            systemConfig: null,

            // ── Runtime Config (Control Plane → LangGraph) ────────────────────
            // Parametri parametrizzati a runtime dall'utente tramite la Control Plane.
            // Serializzati come JSON e iniettati in ogni chiamata /stream.
            runtimeConfig: {
                python_agent: {
                    timeout: 60,       // Secondi (5–120). Controlla il SIGALRM del container sandbox.
                    max_retries: 3,    // Iterazioni Actor-Critic (1–5) prima di terminare il ciclo.
                    truncation: 4000   // Limite dinamico context window (2000-10000).
                },
                pandas_agent: {
                    truncation: 100,   // Righe max del DataFrame restituito (50/100/500/1000).
                    strict_mode: false // Se true: Fail-Fast al primo errore di validazione (no retry).
                },
                sql_agent: {
                    query_timeout: 30, // Secondi (10–60). Timeout query DB.
                    max_rows: 500      // Righe massime da restituire (50/100/500/1000).
                }
            },

            // ── Navigazione viste ─────────────────────────────────────────────
            currentView: 'chat', // 'chat' | 'models'

            // ── System Metrics (Telemetria Control Plane) ─────────────────────
            // Aggiornato ogni 5s dal polling /api/system/metrics.
            systemMetrics: {
                llm_status: 'unknown',      // 'n/a' | 'unknown'
                context_usage: 0,           // Token usati nella sessione corrente
                context_max: 128000,        // Dimensione finestra di contesto del provider
                sandbox_pool_ready: 0,      // Container warm pronti
                sandbox_pool_total: 3,      // Dimensione totale del pool (da POOL_SIZE env)
            }
        };

        this.listeners = [];
        Store.instance = this;
    }

    getState() {
        return this.state;
    }

    setState(newState) {
        this.state = { ...this.state, ...newState };
        this.notify();
    }

    // ── File di Sessione ──────────────────────────────────────────────────────

    addSessionFile(file) {
        const sessionFiles = [...this.state.sessionFiles, file];
        this.setState({ sessionFiles });
    }

    updateSessionFile(id, data) {
        const sessionFiles = this.state.sessionFiles.map(f => f.id === id ? { ...f, ...data } : f);
        this.setState({ sessionFiles });
    }

    removeSessionFile(id) {
        const sessionFiles = this.state.sessionFiles.filter(f => f.id !== id);
        this.setState({ sessionFiles });
    }

    clearSessionFiles() {
        this.setState({ sessionFiles: [] });
    }

    // ── Runtime Config ────────────────────────────────────────────────────────

    /**
     * Modifica solo una parte delle impostazioni senza cancellare il resto. 
     * Comodo quando l'utente tocca uno slider nella control plane.
     */
    setRuntimeConfig(patch) {
        const current = this.state.runtimeConfig;
        const updated = { ...current };
        for (const [agentKey, agentPatch] of Object.entries(patch)) {
            updated[agentKey] = { ...(current[agentKey] || {}), ...agentPatch };
        }
        this.setState({ runtimeConfig: updated });
    }

    // ── System Metrics ────────────────────────────────────────────────────────

    /** Sovrascrive i numeretti delle metriche in arrivo dal Gateway. */
    updateSystemMetrics(data) {
        const systemMetrics = { ...this.state.systemMetrics, ...data };
        this.setState({ systemMetrics });
    }

    // ── Orchestrazione ────────────────────────────────────────────────────────
    setActiveNode(nodeName) {
        this.setState({ activeNode: nodeName });
    }

    pushNodeHistory(nodeName) {
        this.setState({ nodeExecutionHistory: [...this.state.nodeExecutionHistory, nodeName] });
    }

    setLastGraphAction(text) {
        this.setState({ lastGraphAction: text });
    }

    resetGraphState() {
        this.setState({ nodeExecutionHistory: [], lastGraphAction: '', activeNode: null });
    }

    // ── Messaggi Chat ─────────────────────────────────────────────────────────

    addMessage(message) {
        const messages = [...this.state.messages, {
            id: Date.now(),
            timestamp: new Date(),
            ...message
        }];
        this.setState({ messages });

        if (message.role === 'user') {
            this.addToHistory(message.content);
        }
    }

    updateLastMessage(data) {
        const messages = [...this.state.messages];
        if (messages.length === 0) return;

        const lastMsg = messages[messages.length - 1];
        messages[messages.length - 1] = { ...lastMsg, ...data };
        this.setState({ messages });
    }

    addToHistory(text) {
        let history = [text, ...this.state.promptHistory.filter(h => h !== text)].slice(0, 50);
        this.setState({ promptHistory: history, historyIndex: -1 });
        localStorage.setItem('model_history', JSON.stringify(history));
    }

    clearMessages() {
        this.setState({ messages: [] });
    }

    // ── Pub/Sub ───────────────────────────────────────────────────────────────

    subscribe(callback) {
        this.listeners.push(callback);
        return () => {
            this.listeners = this.listeners.filter(l => l !== callback);
        };
    }

    notify() {
        this.listeners.forEach(callback => callback(this.state));
    }
}

const store = new Store();
export default store;
export { store };
