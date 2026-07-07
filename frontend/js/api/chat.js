import { store } from '../store/index.js';

export const chatMixin = {
    async streamChat(prompt, fileIds = []) {
        if (this.eventSource) {
            this.eventSource.close();
        }

        store.resetGraphState();
        store.setState({ isStreaming: true });

        const assistantId = Date.now() + 1;
        store.addMessage({
            id: assistantId,
            role: 'assistant',
            content: '',
            nodes: [],
            figures: [],
            tables: []
        });

        this.currentRunId = crypto.randomUUID ? crypto.randomUUID() : Date.now().toString();

        const state = store.getState();
        const { sessionId, runtimeConfig, dbConfig } = state;

        let url = `${this.baseUrl}/stream?prompt=${encodeURIComponent(prompt)}&run_id=${this.currentRunId}`;
        url += `&session_id=${encodeURIComponent(sessionId)}`;

        // Passa l'ultima query generata se l'utente sta confermando l'esecuzione
        if (state.messages.length > 0) {
            const lastMsg = [...state.messages].reverse().find(m =>
                m.role === 'assistant' && (m.content.includes('```sql') || m.content.includes('```json'))
            );
            if (lastMsg) {
                const match = lastMsg.content.match(/```(sql|json)\r?\n([\s\S]*?)\r?\n```/);
                if (match) {
                    url += `&last_query=${encodeURIComponent(match[2].trim())}`;
                    url += `&last_query_type=${encodeURIComponent(match[1])}`;
                }
            }
        }

        if (fileIds && fileIds.length > 0) {
            url += `&file_ids=${encodeURIComponent(JSON.stringify(fileIds))}`;
        }

        // Iniezione db_config (credenziali runtime dal frontend)
        if (dbConfig && dbConfig.db_type) {
            url += `&db_config=${encodeURIComponent(JSON.stringify(dbConfig))}`;
        }

        // Iniezione runtime_config (parametri Control Plane)
        if (runtimeConfig) {
            url += `&runtime_config=${encodeURIComponent(JSON.stringify(runtimeConfig))}`;
        }

        this.eventSource = new EventSource(url);

        this.eventSource.onmessage = (event) => {
            try {
                const payload = JSON.parse(event.data);
                this.handlePayload(payload, assistantId);
            } catch (err) {
                console.error('Errore nel parsing SSE:', err);
            }
        };

        this.eventSource.onerror = (err) => {
            console.error('Errore SSE:', err);
            this.eventSource.close();
            store.setState({ isStreaming: false });
        };
    },

    handlePayload(payload, msgId) {
        const state = store.getState();
        const msg = state.messages.find(m => m.id === msgId);

        // L'evento 'usage' aggiorna le metriche indipendentemente dal messaggio corrente
        if (payload.type === 'usage') {
            const { input_tokens, output_tokens, context_max } = payload.content || {};
            store.updateSystemMetrics({
                context_usage: input_tokens || 0,
                context_max: context_max || state.systemMetrics.context_max
            });
            return;
        }

        if (payload.type === 'llm_metrics') {
            const { ttft, tps } = payload.content || {};
            store.updateSystemMetrics({
                ttft: ttft || 0,
                tps: tps || 0
            });
            return;
        }

        if (payload.type === 'node_update') {
            store.pushNodeHistory(payload.content);
            store.setActiveNode(payload.content);
            return;
        }

        if (!msg) return;

        switch (payload.type) {
            case 'log_step': {
                const step = payload.content || {};
                msg.nodes.push({
                    type: 'log_step',
                    agent: step.agent,
                    phase: step.phase,
                    label: step.label,
                    body: step.body,
                    body_type: step.body_type,
                    status: step.status || 'ok',
                });
                store.updateLastMessage({ nodes: [...msg.nodes] });
                // Aggiorna l'indicatore di attività nel grafo
                const _actionLabel = step.phase === 'routing'
                    ? `→ ${step.label}`
                    : step.label || step.phase;
                store.setLastGraphAction(_actionLabel);
                break;
            }

            // ── Legacy (backward compat per flussi precedenti) ──
            case 'thought':
                msg.nodes.push({ type: 'thought', content: payload.content });
                store.updateLastMessage({ nodes: [...msg.nodes] });
                break;

            case 'action':
                store.setLastGraphAction(payload.content);
                msg.nodes.push({ type: 'action', content: payload.content });
                store.updateLastMessage({ nodes: [...msg.nodes] });
                break;

            case 'observation':
                msg.nodes.push({ type: 'observation', content: payload.content });
                store.updateLastMessage({ nodes: [...msg.nodes] });
                break;

            case 'token':
                msg.content += payload.content;
                store.updateLastMessage({ content: msg.content });
                break;

            case 'figures':
                console.log("[AgentForgeAPI] Received figures:", payload.content);
                msg.figures = payload.content || [];
                store.updateLastMessage({ figures: [...msg.figures] });
                break;

            case 'tables':
                msg.tables = payload.content || [];
                store.updateLastMessage({ tables: [...msg.tables] });
                break;

            case 'done':
                this.eventSource.close();
                store.setState({ isStreaming: false });
                store.setActiveNode(null);
                store.setLastGraphAction('');
                window.dispatchEvent(new Event('chatCompleted'));
                break;

            case 'error':
                msg.content += `\n\n**ERRORE:** ${payload.content}`;
                store.updateLastMessage({ content: msg.content });
                this.eventSource.close();
                store.setState({ isStreaming: false });
                store.setActiveNode(null);
                store.setLastGraphAction('');
                window.dispatchEvent(new Event('chatCompleted'));
                break;
        }
    },

    async stopStream() {
        if (!this.eventSource || !this.currentRunId) return;

        this.eventSource.close();
        this.eventSource = null;
        store.setState({ isStreaming: false });
        store.setActiveNode(null);
        store.setLastGraphAction('');

        const state = store.getState();
        const msg = state.messages[state.messages.length - 1];
        if (msg && msg.role === 'assistant') {
            const interruptMsg = `\n\n> ⚠️ **Interrotto dall'utente.**`;
            store.updateLastMessage({ content: msg.content + interruptMsg });
        }

        try {
            await fetch(`${this.baseUrl}/stop`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ run_id: this.currentRunId })
            });
        } catch (err) {
            console.error('Errore nell\'invio del segnale di stop:', err);
        }
    },

    async clearSession() {
        try {
            const { sessionId } = store.getState();
            await fetch(`${this.baseUrl}/clear?session_id=${encodeURIComponent(sessionId)}`, {
                method: 'POST'
            });
            store.clearMessages();
            store.clearSessionFiles();
            // Reset del context usage per la sessione
            store.updateSystemMetrics({ context_usage: 0 });
            store.setActiveNode(null);
        } catch (err) {
            console.error('Errore pulizia sessione:', err);
        }
    }
};
