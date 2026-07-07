import { chatMixin } from './chat.js';
import { filesMixin } from './files.js';
import { metricsMixin } from './metrics.js';
import { configMixin } from './config.js';
import { modelsMixin } from './models.js';
import { sessionsMixin } from './sessions.js';

class AgentForgeAPI {
    constructor(baseUrl = window.location.origin) {
        this.baseUrl = baseUrl;
        this.eventSource = null;
        this.currentRunId = null;
        this._metricsInterval = null;
    }
}

// Merge all mixins into the AgentForgeAPI prototype
Object.assign(
    AgentForgeAPI.prototype,
    chatMixin,
    filesMixin,
    metricsMixin,
    configMixin,
    modelsMixin,
    sessionsMixin
);

const api = new AgentForgeAPI();
export default api;
export { api };
