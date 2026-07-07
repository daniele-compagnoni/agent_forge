export const sessionsMixin = {
    async getSessions() {
        const response = await fetch(`${this.baseUrl}/api/sessions`);
        if (!response.ok) throw new Error('Failed to fetch sessions');
        return await response.json();
    },

    async createSession(title = 'Nuova Conversazione') {
        const response = await fetch(`${this.baseUrl}/api/sessions`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ title })
        });
        if (!response.ok) throw new Error('Failed to create session');
        return await response.json();
    },

    async getSessionMessages(sessionId) {
        const response = await fetch(`${this.baseUrl}/api/sessions/${sessionId}`);
        if (!response.ok) throw new Error('Failed to fetch session messages');
        return await response.json();
    },

    async deleteSession(sessionId) {
        const response = await fetch(`${this.baseUrl}/api/sessions/${sessionId}`, {
            method: 'DELETE'
        });
        if (!response.ok) throw new Error('Failed to delete session');
        return await response.json();
    },

    async renameSession(sessionId, title) {
        const response = await fetch(`${this.baseUrl}/api/sessions/${sessionId}/title`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ title })
        });
        if (!response.ok) throw new Error('Failed to rename session');
        return await response.json();
    }
};
