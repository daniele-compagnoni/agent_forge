export const modelsMixin = {
async getModelsConfig() {
        const resp = await fetch(`${this.baseUrl}/api/models/config`);
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        return resp.json();
    },

async saveModelsConfig(config) {
        const resp = await fetch(`${this.baseUrl}/api/models/config`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(config)
        });
        if (!resp.ok) {
            const err = await resp.json().catch(() => ({}));
            throw new Error(err.detail || `HTTP ${resp.status}`);
        }
        return resp.json();
    },

async testModel(provider, model, ollamaUrl = null) {
        const body = { provider, model };
        if (ollamaUrl !== null) body.ollama_url = ollamaUrl;
        const resp = await fetch(`${this.baseUrl}/api/models/test`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body)
        });
        if (!resp.ok) {
            const err = await resp.json().catch(() => ({}));
            throw new Error(err.detail || `HTTP ${resp.status}`);
        }
        return resp.json();
    },

async listModels(provider) {
        const resp = await fetch(`${this.baseUrl}/api/models/list?provider=${encodeURIComponent(provider)}`);
        if (!resp.ok) {
            const err = await resp.json().catch(() => ({}));
            throw new Error(err.detail || `HTTP ${resp.status}`);
        }
        return resp.json();
    },

async getProviders() {
        const resp = await fetch(`${this.baseUrl}/api/models/providers`);
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        return resp.json();
    },

async saveApiKey(provider, apiKey, ollamaUrl = null) {
        const body = { provider, api_key: apiKey };
        if (ollamaUrl !== null) body.ollama_url = ollamaUrl;
        const resp = await fetch(`${this.baseUrl}/api/models/keys`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body)
        });
        if (!resp.ok) {
            const err = await resp.json().catch(() => ({}));
            throw new Error(err.detail || `HTTP ${resp.status}`);
        }
        return resp.json();
    },

async deleteApiKey(provider) {
        const resp = await fetch(`${this.baseUrl}/api/models/keys/${encodeURIComponent(provider)}`, {
            method: 'DELETE'
        });
        if (!resp.ok) {
            const err = await resp.json().catch(() => ({}));
            throw new Error(err.detail || `HTTP ${resp.status}`);
        }
        return resp.json();
    }
};
