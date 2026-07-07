/**
 * Percorso: frontend/js/components/LangGraphModal.js
 * Autori: Daniele Compagnoni, Michele Pio Forlani, Salvatore Iavarone
 *
 * Descrizione: Pannello laterale che visualizza il grafo LangGraph in tempo reale.
 *   Mostra nodi attivi (glow pulsante), completati (verde) e il trace di esecuzione
 *   del turno corrente. Rileva la modalità del Supervisor (Routing vs Finalizzando).
 *   Le connessioni SVG sono ridisegnate dinamicamente al resize del pannello.
 */
import { store } from '../../store/index.js';

const NODE_TOOLTIPS = {
    supervisor: '<b>Routing:</b> analizza la richiesta e seleziona l\'agente target tramite tool calling.<br><br><b>Finalizzando:</b> riceve l\'output dell\'agente e genera la risposta finale in italiano.',
    python_interpreter_agent: 'Loop Actor-Critic in Sandbox Docker DinD. Timeout e retry configurabili dalla Control Plane.',
    pandas_analysis_agent: 'Pipeline Template-Driven per analisi di tabelle e CSV. Non riceve righe raw — solo il profilo JSON.',
    sql_query_agent: 'Genera la query, mostra l\'anteprima e attende conferma esplicita prima di eseguire (Human-in-the-Loop).',
};

const NODE_META = {
    supervisor:                 { icon: '<i class="bi bi-cpu-fill"></i>', label: 'Supervisor',      color: '#f59e0b', varName: '--c-sup' },
    python_interpreter_agent:   { icon: '<i class="bi bi-filetype-py"></i>', label: 'Python Coder',    color: '#0ea5e9', varName: '--c-py'  },
    pandas_analysis_agent:      { icon: '<i class="bi bi-bar-chart-fill"></i>', label: 'Pandas Agent',    color: '#6366f1', varName: '--c-pd'  },
    sql_query_agent:            { icon: '<i class="bi bi-database-fill"></i>', label: 'SQL Query',       color: '#10b981', varName: '--c-sql' },
};

const WORKER_NODES = ['python_interpreter_agent', 'pandas_analysis_agent', 'sql_query_agent'];

class LangGraphModal extends HTMLElement {
    constructor() {
        super();
        this.attachShadow({ mode: 'open' });
        this._unsubscribe = null;
        this._boundKey = this._handleKeydown.bind(this);
        this._resizeObs = null;
        this._drawTimer = null;
    }

    connectedCallback() {
        this._render();
        this._unsubscribe = store.subscribe((s) => this._onStateChange(s));
        this._setupResize();
        this._setupTooltips();
    }

    disconnectedCallback() {
        if (this._unsubscribe) this._unsubscribe();
        if (this._resizeObs) this._resizeObs.disconnect();
        clearTimeout(this._drawTimer);
    }

    open() {
        this.shadowRoot.querySelector('.modal-backdrop').classList.add('visible');
        document.addEventListener('keydown', this._boundKey);
        this._onStateChange(store.getState());
        requestAnimationFrame(() => this._drawConnections());
    }

    close() {
        this.shadowRoot.querySelector('.modal-backdrop')?.classList.remove('visible');
        document.removeEventListener('keydown', this._boundKey);
    }

    _handleKeydown(e) {
        if (e.key === 'Escape') this.close();
    }

    _setupResize() {
        if (!window.ResizeObserver) return;
        const panel = this.shadowRoot.querySelector('.modal-panel');
        if (!panel) return;
        this._resizeObs = new ResizeObserver(() => {
            clearTimeout(this._drawTimer);
            this._drawTimer = setTimeout(() => this._drawConnections(), 80);
        });
        this._resizeObs.observe(panel);
    }

    // ── State handler ─────────────────────────────────────────────────────────

    _onStateChange(state) {
        const { activeNode, nodeExecutionHistory = [], lastGraphAction = '', isStreaming } = state;

        // Live action banner
        const banner = this.shadowRoot.querySelector('.action-banner');
        if (banner) {
            if (isStreaming && lastGraphAction) {
                banner.textContent = lastGraphAction;
                banner.classList.add('streaming');
            } else if (isStreaming) {
                banner.textContent = 'In elaborazione…';
                banner.classList.add('streaming');
            } else {
                banner.textContent = 'In attesa di un prompt.';
                banner.classList.remove('streaming');
            }
        }

        // Determine supervisor mode for label
        const supervisorMode = this._supervisorMode(activeNode, nodeExecutionHistory);
        const modeEl = this.shadowRoot.querySelector('.supervisor-mode');
        if (modeEl) {
            const labels = { routing: 'Routing', finalizing: 'Finalizzando', idle: 'Idle' };
            modeEl.textContent = labels[supervisorMode] || 'Idle';
            modeEl.className = `supervisor-mode mode-${supervisorMode}`;
        }

        // Clear node classes
        this.shadowRoot.querySelectorAll('.graph-node').forEach(el => {
            el.classList.remove('active', 'completed');
        });

        // Mark completed: nodes in history that are NOT the current active
        // (keep the last occurrence if active)
        const visited = new Set();
        nodeExecutionHistory.forEach((n, i) => {
            const isCurrentActive = n === activeNode && i === nodeExecutionHistory.length - 1;
            if (!isCurrentActive) {
                visited.add(n);
            }
        });
        visited.forEach(n => {
            const el = this.shadowRoot.getElementById(`node-${n}`);
            if (el && n !== activeNode) el.classList.add('completed');
        });

        // Mark active
        if (activeNode) {
            const el = this.shadowRoot.getElementById(`node-${activeNode}`);
            if (el) {
                el.classList.remove('completed');
                el.classList.add('active');
            }
        }

        // Update status text inside each node
        this.shadowRoot.querySelectorAll('.graph-node').forEach(el => {
            const status = el.querySelector('.node-status');
            if (!status) return;
            if (el.classList.contains('active')) status.textContent = 'Running';
            else if (el.classList.contains('completed')) status.textContent = 'Done';
            else status.textContent = 'Idle';
        });

        this._updateTrace(nodeExecutionHistory, activeNode, isStreaming);

        requestAnimationFrame(() => this._drawConnections());
    }

    _supervisorMode(activeNode, history) {
        if (activeNode !== 'supervisor') return 'idle';
        const workerRanBefore = history
            .slice(0, history.lastIndexOf('supervisor'))
            .some(n => WORKER_NODES.includes(n));
        return workerRanBefore ? 'finalizing' : 'routing';
    }

    // ── Execution trace ───────────────────────────────────────────────────────

    _updateTrace(history, activeNode, isStreaming) {
        const list = this.shadowRoot.querySelector('.trace-list');
        if (!list) return;

        if (history.length === 0) {
            list.innerHTML = '<li class="trace-empty">Nessun nodo eseguito in questo turno.</li>';
            return;
        }

        let supCount = 0;
        let workerSeen = false;

        const items = history.map((node, idx) => {
            const meta = NODE_META[node] || { icon: '○', label: node };
            const isLast = idx === history.length - 1;
            const isCurrent = isLast && node === activeNode;

            let badge = '';
            if (node === 'supervisor') {
                supCount++;
                const mode = (workerSeen || supCount > 1) ? 'finalizing' : 'routing';
                const modeLabel = mode === 'finalizing' ? 'Finalizzando' : 'Routing';
                badge = `<span class="trace-badge badge-${mode}">${modeLabel}</span>`;
            } else {
                workerSeen = true;
            }

            const stateClass = isCurrent ? 'trace-active' : 'trace-done';
            const stateGlyph = isCurrent ? '<i class="bi bi-lightning-fill"></i>' : '<i class="bi bi-check2"></i>';

            return `<li class="trace-item ${stateClass}">
                <span class="trace-glyph">${stateGlyph}</span>
                <span class="trace-icon">${meta.icon}</span>
                <span class="trace-label">${meta.label}${badge}</span>
            </li>`;
        });

        if (!isStreaming && history.length > 0) {
            items.push(`<li class="trace-item trace-end">
                <span class="trace-glyph">■</span>
                <span class="trace-icon"></span>
                <span class="trace-label">END</span>
            </li>`);
        }

        list.innerHTML = items.join('');
    }

    // ── SVG connections ───────────────────────────────────────────────────────

    _drawConnections() {
        const svg = this.shadowRoot.querySelector('.connections-svg');
        const container = this.shadowRoot.querySelector('.graph-layout');
        if (!svg || !container) return;

        const ids = ['supervisor', 'python_interpreter_agent', 'pandas_analysis_agent', 'sql_query_agent'];
        const els = {};
        for (const id of ids) {
            els[id] = this.shadowRoot.getElementById(`node-${id}`);
            if (!els[id]) return;
        }

        const cr = container.getBoundingClientRect();
        if (cr.width === 0) return;

        const box = (el) => {
            const r = el.getBoundingClientRect();
            const x = r.left - cr.left;
            const y = r.top - cr.top;
            return { x, y, cx: x + r.width / 2, cy: y + r.height / 2, t: y, b: y + r.height, l: x, r: x + r.width, w: r.width, h: r.height };
        };

        const sup = box(els.supervisor);
        const py  = box(els.python_interpreter_agent);
        const pd  = box(els.pandas_analysis_agent);
        const sql = box(els.sql_query_agent);

        const W = cr.width;
        const H = cr.height;
        svg.setAttribute('width', W);
        svg.setAttribute('height', H);
        svg.setAttribute('viewBox', `0 0 ${W} ${H}`);

        const midY = (sup.b + py.t) / 2;

        // Forward: supervisor bottom → each worker top
        const fwdPaths = [py, pd, sql].map(w =>
            `<path class="conn fwd" d="M ${sup.cx} ${sup.b} C ${sup.cx} ${midY}, ${w.cx} ${midY}, ${w.cx} ${w.t}" marker-end="url(#arrow-fwd)"/>`
        ).join('');

        // Return: workers right side → supervisor right side (U-shape)
        const retX = W - 14;
        const workerMidY = (py.t + py.b) / 2;
        const supMidY = (sup.t + sup.b) / 2;

        const retPath = `<path class="conn ret"
            d="M ${sql.r} ${workerMidY}
               L ${retX} ${workerMidY}
               L ${retX} ${supMidY}
               L ${sup.r} ${supMidY}"
            marker-end="url(#arrow-ret)"/>`;

        // Label on return path
        const retLabelX = retX + 3;
        const retLabelY = (workerMidY + supMidY) / 2;
        const retLabel = `<text class="conn-label" x="${retLabelX}" y="${retLabelY}" transform="rotate(-90,${retLabelX},${retLabelY})">→ supervisor</text>`;

        svg.innerHTML = `
        <defs>
            <marker id="arrow-fwd" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto">
                <polygon points="0 0, 7 3.5, 0 7" fill="rgba(255,255,255,0.18)"/>
            </marker>
            <marker id="arrow-ret" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto">
                <polygon points="0 0, 7 3.5, 0 7" fill="rgba(99,102,241,0.55)"/>
            </marker>
        </defs>
        ${fwdPaths}
        ${retPath}
        ${retLabel}`;
    }

    // ── Floating tooltip ─────────────────────────────────────────────────────

    _setupTooltips() {
        const tip = this.shadowRoot.querySelector('#floating-tip');
        const panel = this.shadowRoot.querySelector('.modal-panel');
        if (!tip || !panel) return;

        this.shadowRoot.querySelectorAll('.graph-node').forEach(node => {
            const nodeId = node.id.replace('node-', '');
            const content = NODE_TOOLTIPS[nodeId];
            if (!content) return;

            node.addEventListener('mouseenter', () => {
                tip.innerHTML = content;
                this._positionTooltip(tip, node, panel);
                tip.classList.add('visible');
            });
            node.addEventListener('mouseleave', () => {
                tip.classList.remove('visible');
            });
        });
    }

    _positionTooltip(tip, node, panel) {
        const nodeRect = node.getBoundingClientRect();
        const panelRect = panel.getBoundingClientRect();
        const tipW = 190;
        const gap = 8;

        // Center horizontally on node, clamped within panel
        let left = nodeRect.left + nodeRect.width / 2 - tipW / 2;
        left = Math.max(panelRect.left + 4, Math.min(panelRect.right - tipW - 4, left));

        // Show above if enough room, otherwise below
        const spaceAbove = nodeRect.top - panelRect.top;
        if (spaceAbove > 100) {
            tip.style.top = `${nodeRect.top - gap}px`;
            tip.style.transform = 'translateY(-100%)';
        } else {
            tip.style.top = `${nodeRect.bottom + gap}px`;
            tip.style.transform = 'none';
        }
        tip.style.left = `${left}px`;
    }

    // ── Render ────────────────────────────────────────────────────────────────

    _render() {
        this.shadowRoot.innerHTML = `
        <style>
            :host {
                --c-sup:  #f59e0b;
                --c-py:   #0ea5e9;
                --c-pd:   #6366f1;
                --c-sql:  #10b981;
                --c-bg:   rgba(15, 23, 42, 0.97);
                --c-border: rgba(255,255,255,0.08);
                --c-text: #f8fafc;
                --c-muted: #94a3b8;
                --font: 'Inter', system-ui, sans-serif;
            }

            /* Backdrop */
            .modal-backdrop {
                position: fixed;
                inset: 0;
                background: rgba(0,0,0,0.55);
                backdrop-filter: blur(4px);
                z-index: 1000;
                display: flex;
                justify-content: flex-end;
                opacity: 0;
                pointer-events: none;
                transition: opacity 0.3s ease;
            }
            .modal-backdrop.visible {
                opacity: 1;
                pointer-events: all;
            }

            /* Panel */
            .modal-panel {
                width: min(520px, 94vw);
                height: 100%;
                background: var(--c-bg);
                border-left: 1px solid var(--c-border);
                overflow-y: auto;
                transform: translateX(100%);
                transition: transform 0.35s cubic-bezier(0.4, 0, 0.2, 1);
                font-family: var(--font);
                color: var(--c-text);
                box-shadow: -20px 0 60px rgba(0,0,0,0.5);
                display: flex;
                flex-direction: column;
            }
            .modal-backdrop.visible .modal-panel {
                transform: translateX(0);
            }

            /* Header */
            .panel-header {
                position: sticky;
                top: 0;
                background: var(--c-bg);
                border-bottom: 1px solid var(--c-border);
                padding: 1.1rem 1.4rem;
                display: flex;
                align-items: center;
                justify-content: space-between;
                z-index: 10;
            }
            .panel-header::before {
                content: '';
                position: absolute;
                top: 0; left: 0; right: 0;
                height: 2px;
                background: linear-gradient(90deg, var(--c-sup), var(--c-pd));
            }
            .panel-title {
                font-size: 0.95rem;
                font-weight: 700;
                display: flex;
                align-items: center;
                gap: 0.5rem;
                margin: 0;
            }
            .close-btn {
                background: rgba(255,255,255,0.05);
                border: 1px solid var(--c-border);
                color: var(--c-muted);
                width: 30px; height: 30px;
                border-radius: 6px;
                cursor: pointer;
                display: flex; align-items: center; justify-content: center;
                transition: all 0.2s;
            }
            .close-btn:hover { background: rgba(244,63,94,0.15); color: #f43f5e; border-color: rgba(244,63,94,0.3); }

            /* Action banner */
            .action-banner {
                padding: 0.6rem 1.4rem;
                font-size: 0.75rem;
                color: var(--c-muted);
                border-bottom: 1px solid var(--c-border);
                background: rgba(255,255,255,0.02);
                display: flex;
                align-items: center;
                gap: 0.5rem;
                min-height: 2.4rem;
                transition: color 0.3s;
            }
            .action-banner.streaming {
                color: #c4b5fd;
            }
            .action-banner.streaming::before {
                content: '';
                width: 7px; height: 7px;
                border-radius: 50%;
                background: #a78bfa;
                flex-shrink: 0;
                animation: pulse-dot 1.2s ease-in-out infinite;
            }
            @keyframes pulse-dot {
                0%, 100% { opacity: 1; transform: scale(1); }
                50% { opacity: 0.4; transform: scale(0.7); }
            }

            /* Body */
            .panel-body {
                padding: 1.5rem 1.4rem 2rem;
                flex: 1;
                display: flex;
                flex-direction: column;
                gap: 2rem;
            }

            /* Graph layout */
            .graph-layout {
                position: relative;
                display: flex;
                flex-direction: column;
                align-items: center;
                gap: 0;
                padding: 0.5rem 2rem 0.5rem 1rem;
            }

            .connections-svg {
                position: absolute;
                top: 0; left: 0;
                pointer-events: none;
                overflow: visible;
            }

            /* SVG connection styles */
            .conn {
                fill: none;
                stroke-width: 1.5;
                stroke-dasharray: 5 4;
                animation: flow 18s linear infinite;
            }
            .conn.fwd { stroke: rgba(255,255,255,0.15); }
            .conn.ret { stroke: rgba(99,102,241,0.45); }
            .conn-label {
                font-size: 8px;
                fill: rgba(99,102,241,0.5);
                font-family: var(--font);
                text-anchor: middle;
            }
            @keyframes flow { to { stroke-dashoffset: -60; } }

            /* Start / End markers */
            .marker-row {
                display: flex;
                justify-content: center;
                margin: 0.6rem 0;
                z-index: 2;
                position: relative;
            }
            .start-marker, .end-marker {
                font-size: 0.65rem;
                font-weight: 700;
                letter-spacing: 1.5px;
                text-transform: uppercase;
                color: var(--c-muted);
                background: rgba(255,255,255,0.04);
                border: 1px solid var(--c-border);
                border-radius: 4px;
                padding: 0.25rem 0.7rem;
            }

            /* Nodes */
            .graph-node {
                background: rgba(255,255,255,0.03);
                border: 1px solid var(--c-border);
                border-radius: 10px;
                padding: 0.85rem 0.9rem;
                width: 118px;
                text-align: center;
                position: relative;
                z-index: 2;
                display: flex;
                flex-direction: column;
                align-items: center;
                gap: 0.3rem;
                cursor: help;
                transition: all 0.35s cubic-bezier(0.175, 0.885, 0.32, 1.275);
            }
            .node-icon  { font-size: 1.6rem; line-height: 1; }
            .node-title { font-size: 0.7rem; font-weight: 700; color: var(--c-text); }
            .node-status {
                font-size: 0.58rem;
                text-transform: uppercase;
                letter-spacing: 1px;
                font-weight: 700;
                color: var(--c-muted);
                transition: color 0.3s;
            }

            /* Per-node accent color */
            #node-supervisor              { border-top: 2px solid var(--c-sup); }
            #node-python_interpreter_agent { border-top: 2px solid var(--c-py);  }
            #node-pandas_analysis_agent   { border-top: 2px solid var(--c-pd);  }
            #node-sql_query_agent         { border-top: 2px solid var(--c-sql); }

            /* Supervisor mode badge */
            .supervisor-mode {
                font-size: 0.6rem;
                font-weight: 700;
                padding: 0.1rem 0.4rem;
                border-radius: 4px;
                text-transform: uppercase;
                letter-spacing: 0.5px;
            }
            .supervisor-mode.mode-idle       { background: rgba(148,163,184,0.1); color: var(--c-muted); }
            .supervisor-mode.mode-routing    { background: rgba(245,158,11,0.15); color: var(--c-sup); }
            .supervisor-mode.mode-finalizing { background: rgba(167,139,250,0.15); color: #a78bfa; }

            /* Active state */
            @keyframes pulse-glow {
                0%   { box-shadow: 0 0  8px var(--glow); transform: scale(1.04); }
                50%  { box-shadow: 0 0 22px var(--glow); transform: scale(1.08); }
                100% { box-shadow: 0 0  8px var(--glow); transform: scale(1.04); }
            }
            .graph-node.active {
                background: rgba(255,255,255,0.09);
                border-color: rgba(255,255,255,0.25);
                z-index: 10;
                animation: pulse-glow 1.8s ease-in-out infinite;
            }
            .graph-node.active .node-status { color: #fff; }

            #node-supervisor.active              { --glow: rgba(245,158,11,0.45); }
            #node-python_interpreter_agent.active { --glow: rgba(14,165,233,0.45); }
            #node-pandas_analysis_agent.active   { --glow: rgba(99,102,241,0.45); }
            #node-sql_query_agent.active         { --glow: rgba(16,185,129,0.45); }

            /* Completed state */
            .graph-node.completed {
                border-color: rgba(16,185,129,0.35);
                background: rgba(16,185,129,0.06);
            }
            .graph-node.completed .node-status { color: #34d399; }

            /* Workers row */
            .workers-row {
                display: flex;
                justify-content: center;
                gap: 1rem;
                position: relative;
                z-index: 2;
                margin: 2.5rem 0;
            }

            /* Spacer for supervisor */
            .sup-wrapper {
                position: relative;
                z-index: 2;
                margin: 2rem 0 0;
            }

            /* Floating tooltip — position:fixed via JS per non essere
               clippato dall'overflow-y:auto del panel */
            .floating-tooltip {
                position: fixed;
                width: 190px;
                background: rgba(10,15,28,0.95);
                border: 1px solid var(--c-border);
                padding: 0.65rem;
                border-radius: 8px;
                font-size: 0.68rem;
                color: var(--c-muted);
                line-height: 1.5;
                text-align: left;
                z-index: 9999;
                pointer-events: none;
                opacity: 0;
                transition: opacity 0.15s ease;
            }
            .floating-tooltip.visible { opacity: 1; }

            /* ── Execution trace ─────────────────────────────── */
            .trace-section {
                border-top: 1px solid var(--c-border);
                padding-top: 1.2rem;
            }
            .trace-header {
                font-size: 0.7rem;
                font-weight: 700;
                text-transform: uppercase;
                letter-spacing: 1.5px;
                color: var(--c-muted);
                margin-bottom: 0.75rem;
            }
            .trace-list {
                list-style: none;
                margin: 0; padding: 0;
                display: flex;
                flex-direction: column;
                gap: 0.4rem;
            }
            .trace-empty {
                font-size: 0.75rem;
                color: var(--c-muted);
                padding: 0.3rem 0;
            }
            .trace-item {
                display: flex;
                align-items: center;
                gap: 0.5rem;
                font-size: 0.78rem;
                padding: 0.4rem 0.6rem;
                border-radius: 6px;
                transition: background 0.2s;
            }
            .trace-done { background: rgba(255,255,255,0.03); }
            .trace-active {
                background: rgba(167,139,250,0.1);
                border: 1px solid rgba(167,139,250,0.2);
            }
            .trace-end { opacity: 0.45; }

            .trace-glyph {
                font-size: 0.65rem;
                width: 14px;
                text-align: center;
                flex-shrink: 0;
            }
            .trace-done .trace-glyph  { color: #34d399; }
            .trace-active .trace-glyph { color: #a78bfa; }
            .trace-end .trace-glyph   { color: var(--c-muted); }

            .trace-icon { font-size: 0.9rem; flex-shrink: 0; }
            .trace-label { color: var(--c-text); display: flex; align-items: center; gap: 0.4rem; flex-wrap: wrap; }

            .trace-badge {
                font-size: 0.58rem;
                font-weight: 700;
                padding: 0.1rem 0.35rem;
                border-radius: 3px;
                text-transform: uppercase;
                letter-spacing: 0.4px;
            }
            .badge-routing    { background: rgba(245,158,11,0.15); color: #f59e0b; }
            .badge-finalizing { background: rgba(167,139,250,0.15); color: #a78bfa; }

            /* Legend */
            .legend {
                display: flex;
                flex-wrap: wrap;
                gap: 0.6rem;
                margin-top: 0.5rem;
            }
            .legend-item {
                display: flex;
                align-items: center;
                gap: 0.3rem;
                font-size: 0.65rem;
                color: var(--c-muted);
            }
            .legend-dot {
                width: 8px; height: 8px;
                border-radius: 50%;
                flex-shrink: 0;
            }
        </style>

        <div class="modal-backdrop" id="lg-backdrop">
            <div class="modal-panel">

                <div class="panel-header">
                    <div class="panel-title">
                        <span>🕸️</span> Orchestrazione LangGraph
                    </div>
                    <button class="close-btn" id="lg-close-btn" aria-label="Chiudi">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
                            <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
                        </svg>
                    </button>
                </div>

                <!-- Live status -->
                <div class="action-banner">In attesa di un prompt.</div>

                <div class="panel-body">

                    <!-- ── Graph ─────────────────────────────────────── -->
                    <div class="graph-layout">
                        <!-- SVG drawn dynamically -->
                        <svg class="connections-svg"></svg>

                        <!-- START -->
                        <div class="marker-row">
                            <div class="start-marker">● START</div>
                        </div>

                        <!-- Supervisor -->
                        <div class="sup-wrapper">
                            <div class="graph-node" id="node-supervisor">
                                <span class="node-icon"><i class="bi bi-cpu-fill"></i></span>
                                <span class="node-title">Supervisor</span>
                                <span class="supervisor-mode mode-idle">Idle</span>
                                <span class="node-status">Idle</span>
                            </div>
                        </div>

                        <!-- Workers -->
                        <div class="workers-row">
                            <div class="graph-node" id="node-python_interpreter_agent">
                                <span class="node-icon"><i class="bi bi-filetype-py"></i></span>
                                <span class="node-title">Python Coder</span>
                                <span class="node-status">Idle</span>
                            </div>

                            <div class="graph-node" id="node-pandas_analysis_agent">
                                <span class="node-icon"><i class="bi bi-bar-chart-fill"></i></span>
                                <span class="node-title">Pandas Agent</span>
                                <span class="node-status">Idle</span>
                            </div>

                            <div class="graph-node" id="node-sql_query_agent">
                                <span class="node-icon"><i class="bi bi-database-fill"></i></span>
                                <span class="node-title">SQL Query</span>
                                <span class="node-status">Idle</span>
                            </div>
                        </div>

                        <!-- END -->
                        <div class="marker-row">
                            <div class="end-marker">■ END</div>
                        </div>
                    </div>

                    <!-- ── Execution trace ──────────────────────────── -->
                    <div class="trace-section">
                        <div class="trace-header">Trace di Esecuzione</div>
                        <ul class="trace-list">
                            <li class="trace-empty">Nessun nodo eseguito in questo turno.</li>
                        </ul>

                        <!-- Legend -->
                        <div class="legend" style="margin-top:1rem;">
                            <div class="legend-item">
                                <div class="legend-dot" style="background:rgba(16,185,129,0.7);"></div>
                                Completato
                            </div>
                            <div class="legend-item">
                                <div class="legend-dot" style="background:#a78bfa;animation:pulse-dot 1.2s ease-in-out infinite;"></div>
                                In esecuzione
                            </div>
                            <div class="legend-item">
                                <div class="legend-dot" style="background:rgba(255,255,255,0.15);"></div>
                                Idle
                            </div>
                            <div class="legend-item" style="margin-left:auto; font-size:0.62rem; color:rgba(99,102,241,0.6);">
                                ── ritorno worker→supervisor
                            </div>
                        </div>
                    </div>

                </div>
            </div>
        <div class="floating-tooltip" id="floating-tip"></div>
        </div>`;

        this.shadowRoot.querySelector('#lg-close-btn').addEventListener('click', () => this.close());
        this.shadowRoot.querySelector('#lg-backdrop').addEventListener('click', (e) => {
            if (e.target === this.shadowRoot.querySelector('#lg-backdrop')) this.close();
        });
    }
}

customElements.define('langgraph-modal', LangGraphModal);
export default LangGraphModal;
