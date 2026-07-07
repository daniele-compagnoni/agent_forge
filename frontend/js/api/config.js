export const configMixin = {
async getSystemConfig() {
        const resp = await fetch(`${this.baseUrl}/api/system/config`);
        if (!resp.ok) {
            throw new Error(`Errore recupero configurazione sistema: HTTP ${resp.status}`);
        }
        return resp.json();
    },

async updateSystemConfig(payload) {
        const resp = await fetch(`${this.baseUrl}/api/system/config`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        if (!resp.ok) {
            const err = await resp.json().catch(() => ({}));
            throw new Error(err.detail || `HTTP ${resp.status}`);
        }
        return resp.json();
    },

async testConnection(payload) {
        const resp = await fetch(`${this.baseUrl}/api/system/config/test`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        if (!resp.ok) {
            const err = await resp.json().catch(() => ({}));
            throw new Error(err.detail || `HTTP ${resp.status}`);
        }
        return resp.json();
    }
};
