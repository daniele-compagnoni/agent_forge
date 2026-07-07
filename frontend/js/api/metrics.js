import { store } from '../store/index.js';

export const metricsMixin = {
async fetchSystemMetrics() {
        try {
            const { sessionId } = store.getState();
            const resp = await fetch(
                `${this.baseUrl}/api/system/metrics?session_id=${encodeURIComponent(sessionId)}`
            );
            if (resp.ok) {
                const data = await resp.json();
                store.updateSystemMetrics({
                    llm_status: data.llm_status,
                    context_usage: data.context_usage,
                    context_max: data.context_max,
                    sandbox_pool_ready: data.sandbox_pool_ready,
                    sandbox_pool_total: data.sandbox_pool_total,
                    sandbox_containers: data.sandbox_containers,
                    host_cpu: data.host_cpu,
                    host_ram: data.host_ram,
                });
            }
        } catch (err) {
            // Fallimento silenzioso: la telemetria non è critica per il funzionamento
            console.warn('[AgentForgeAPI] Metrics fetch failed:', err.message);
        }
    },

startMetricsPolling(intervalMs = 10000) {  // FIX 5: default 10s
        if (this._metricsInterval) return; // Evita doppi avvii
        // Prima chiamata immediata
        this.fetchSystemMetrics();
        this._metricsInterval = setInterval(() => this.fetchSystemMetrics(), intervalMs);
    },

stopMetricsPolling() {
        if (this._metricsInterval) {
            clearInterval(this._metricsInterval);
            this._metricsInterval = null;
        }
    }
};
