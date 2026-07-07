/**
 * Percorso: frontend/js/components/AgentChat.js
 * Autori: Daniele Compagnoni, Michele Pio Forlani, Salvatore Iavarone
 *
 * Descrizione: Il cuore della chat visiva. Disegna i messaggi tuoi e dell'assistente, gestisce le animazioni
 *  di caricamento quando l'agente sta scrivendo la risposta, formatta i blocchi di codice e pure i grafici.
 *  Sta anche attento a non ri-disegnare tutto inutilmente se cambiano solo le metriche in background.
 */
import { store } from '../../store/index.js';

class AgentChat extends HTMLElement {
    constructor() {
        super();
        this.unsubscribe = null;
        // Ci salviamo le vecchie robe per capire se serve davvero aggiornare la grafica o no.
        // Ad esempio, non vogliamo ricaricare la chat ogni volta che cambia l'uso della CPU.
        this._prevMessages = null;
        this._prevIsStreaming = null;
    }

    connectedCallback() {
        this.unsubscribe = store.subscribe((state) => this._onStoreChange(state));
        this.render(store.getState());
    }

    disconnectedCallback() {
        if (this.unsubscribe) this.unsubscribe();
    }

    /**
     * Controlliamo se è cambiato qualcosa di importante. Se son solo le metriche, ce ne freghiamo e saltiamo il render.
     */
    _onStoreChange(state) {
        if (
            state.messages === this._prevMessages &&
            state.isStreaming === this._prevIsStreaming
        ) {
            return; // Nessuna modifica rilevante per la chat — skip.
        }
        this.render(state);
    }

    render(state) {
        // Aggiorna la cache delle referenze
        this._prevMessages = state.messages;
        this._prevIsStreaming = state.isStreaming;

        this.innerHTML = '';

        if (!state.messages || state.messages.length === 0) {
            this.appendChild(this._renderWelcomeScreen());
        } else {
            state.messages.forEach((msg, index) => {
                if (msg.role === 'user') {
                    this.appendChild(this._renderUserBubble(msg));
                } else if (msg.role === 'assistant') {
                    // Calcola se stiamo streamando, applicabile SOLO all'ultimo messaggio
                    const isLastMessage = index === state.messages.length - 1;
                    const isMessageStreaming = state.isStreaming && isLastMessage;
                    this.appendChild(this._renderAssistantBlock(msg, isMessageStreaming));
                }
            });
        }

        // Scroll sempre in fondo
        requestAnimationFrame(() => {
            this.scrollTop = this.scrollHeight;
        });
    }

    // ─────────────────────────────────────────────
    // SCHERMATA DI BENVENUTO
    // ─────────────────────────────────────────────
    _renderWelcomeScreen() {
        const div = document.createElement('div');
        div.className = 'welcome-screen';
        div.innerHTML = `
            <h1 style="color: var(--text-primary); font-size: 2.2rem; font-weight: 600; margin-bottom: 20px;">Come posso aiutarti oggi?</h1>
            <div class="welcome-blocks">
                <div class="welcome-block" style="border-top-color: #0ea5e9;">
                    <div class="welcome-block-icon" style="color: #0ea5e9; background: rgba(14, 165, 233, 0.1);"><i class="bi bi-filetype-py"></i></div>
                    <h3>Code Interpreter</h3>
                    <p>Esegue codice Python in una sandbox isolata per calcoli, script e grafici avanzati.</p>
                </div>
                <div class="welcome-block" style="border-top-color: #10b981;">
                    <div class="welcome-block-icon" style="color: #10b981; background: rgba(16, 185, 129, 0.1);"><i class="bi bi-database-fill"></i></div>
                    <h3>SQL Query</h3>
                    <p>Interroga i database collegati per estrarre informazioni e tabelle in tempo reale.</p>
                </div>
                <div class="welcome-block" style="border-top-color: #6366f1;">
                    <div class="welcome-block-icon" style="color: #6366f1; background: rgba(99, 102, 241, 0.1);"><i class="bi bi-bar-chart-fill"></i></div>
                    <h3>Pandas Analyzer</h3>
                    <p>Analizza file CSV e fogli di calcolo estraendo trend, anomalie e statistiche.</p>
                </div>
            </div>
        `;
        return div;
    }

    // ─────────────────────────────────────────────
    // BUBBLE UTENTE (destra)
    // ─────────────────────────────────────────────
    _renderUserBubble(msg) {
        const row = document.createElement('div');
        row.className = 'chat-row user-row';
        row.innerHTML = `
            <div class="bubble user-bubble">
                <div class="bubble-content">${DOMPurify.sanitize(marked.parse(msg.content))}</div>
            </div>
        `;
        return row;
    }

    // ─────────────────────────────────────────────
    // BLOCCO ASSISTENTE: accordion + bubble (sinistra)
    // ─────────────────────────────────────────────
    _renderAssistantBlock(msg, isStreaming) {
        const wrapper = document.createElement('div');
        wrapper.className = 'assistant-block';

        const hasNodes   = msg.nodes   && msg.nodes.length > 0;
        const hasContent = msg.content && msg.content.trim().length > 0;
        const hasFigures = msg.figures && msg.figures.length > 0;
        const hasTables  = msg.tables  && msg.tables.length > 0;
        const hasError   = msg.content && msg.content.includes('**ERRORE:**');

        // ── 1. LOG ACCORDION (sopra il bubble, solo se ci sono nodi) ──
        if (hasNodes) {
            wrapper.appendChild(this._renderLogAccordion(msg.nodes, isStreaming));
        }

        // ── 2. BUBBLE AGENTE ──
        const row = document.createElement('div');
        row.className = 'chat-row assistant-row';

        // Avatar
        const avatar = document.createElement('div');
        avatar.className = 'agent-avatar';
        avatar.setAttribute('aria-label', 'Agent AI');
        avatar.innerHTML = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2L2 7l10 5 10-5-10-5z"/><path d="M2 17l10 5 10-5"/><path d="M2 12l10 5 10-5"/></svg>`;

        // Bubble
        const bubble = document.createElement('div');
        bubble.className = `bubble assistant-bubble${hasError ? ' error-bubble' : ''}`;

        if (!hasContent && !hasFigures && !hasTables && isStreaming) {
            // Placeholder puntini durante lo streaming
            bubble.innerHTML = `<div class="streaming-indicator"><span></span><span></span><span></span></div>`;

        } else if (hasContent || hasFigures || hasTables) {
            // ── Testo LLM (Markdown → HTML sanitizzato) ──
            if (hasContent) {
                const contentDiv = document.createElement('div');
                contentDiv.className = 'bubble-content';
                contentDiv.innerHTML = DOMPurify.sanitize(marked.parse(msg.content));
                bubble.appendChild(contentDiv);
            }

            // ── Tabelle native pandas (rendering strutturato, nessun LLM di mezzo) ──
            if (hasTables) {
                const tablesEl = this._renderTables(msg.tables);
                if (tablesEl) bubble.appendChild(tablesEl);
            }

            // ── Figure inline matplotlib ──
            if (hasFigures) {
                const figsDiv = document.createElement('div');
                figsDiv.className = 'inline-figures-wrapper';
                msg.figures.forEach((figUrl, idx) => {
                    const resolvedSrc = (figUrl.startsWith('data:image') || figUrl.startsWith('/') || figUrl.startsWith('http'))
                        ? figUrl
                        : 'data:image/png;base64,' + figUrl;

                    const container = document.createElement('div');
                    container.className = 'inline-figure-container';

                    // Header bar (titolo + bottone download)
                    const figHeader = document.createElement('div');
                    figHeader.className = 'inline-figure-header';

                    const figTitle = document.createElement('span');
                    figTitle.className = 'inline-figure-title';
                    figTitle.innerHTML = `
                        <svg class="inline-figure-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
                            <rect x="1" y="1" width="14" height="14" rx="2"/>
                            <polyline points="1,11 5,7 8,9 11,5 15,8"/>
                        </svg>
                    `;
                    figTitle.appendChild(document.createTextNode(`Grafico ${idx + 1}`));

                    const dlBtn = document.createElement('button');
                    dlBtn.className = 'pandas-table-dl-btn inline-figure-dl-btn';
                    dlBtn.textContent = 'PNG';
                    dlBtn.title = 'Scarica immagine PNG';
                    dlBtn.addEventListener('click', (e) => {
                        e.stopPropagation();
                        this._downloadFigure(resolvedSrc, idx + 1);
                    });

                    figHeader.appendChild(figTitle);
                    figHeader.appendChild(dlBtn);
                    container.appendChild(figHeader);

                    const figBody = document.createElement('div');
                    figBody.className = 'inline-figure-body';

                    const img = document.createElement('img');
                    img.src = resolvedSrc;
                    img.alt = `Grafico generato ${idx + 1}`;
                    img.className = 'inline-figure';
                    img.loading = 'lazy';
                    figBody.appendChild(img);
                    container.appendChild(figBody);
                    figsDiv.appendChild(container);
                });
                bubble.appendChild(figsDiv);
            }

            // ── Cursore animato durante streaming ──
            if (isStreaming) {
                const cursor = document.createElement('span');
                cursor.className = 'stream-cursor';
                cursor.setAttribute('aria-hidden', 'true');
                bubble.appendChild(cursor);
            }

        } else if (!isStreaming) {
            // Risposta vuota completata (edge case)
            bubble.innerHTML = `<div class="bubble-content empty-response">—</div>`;
        }

        row.appendChild(avatar);
        row.appendChild(bubble);
        wrapper.appendChild(row);

        // Evidenzia syntax nel codice dopo il render
        requestAnimationFrame(() => {
            bubble.querySelectorAll('pre code').forEach(block => {
                if (window.hljs) hljs.highlightElement(block);
            });
        });

        return wrapper;
    }

    // ─────────────────────────────────────────────
    // TABELLE NATIVE PANDAS
    // ─────────────────────────────────────────────
    _renderTables(tables) {
        if (!tables || !tables.length) return null;

        const wrapper = document.createElement('div');
        wrapper.className = 'pandas-tables-wrapper';

        tables.forEach(table => {
            const data = table.data || [];
            if (!data.length) return;

            const headers = Object.keys(data[0]);
            if (!headers.length) return;

            // ── Blocco singola tabella ──
            const block = document.createElement('div');
            block.className = 'pandas-table-block';

            // Header bar (titolo + badge conteggio righe)
            const rowCount = table.truncated
                ? `${data.length} di ${table.total_rows} righe`
                : `${data.length} ${data.length === 1 ? 'riga' : 'righe'}`;

            const headerBar = document.createElement('div');
            headerBar.className = 'pandas-table-header';

            const titleSpan = document.createElement('span');
            titleSpan.className = 'pandas-table-title';
            titleSpan.innerHTML = `
                <svg class="pandas-table-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
                    <rect x="1" y="1" width="14" height="14" rx="2"/>
                    <line x1="1" y1="5.5" x2="15" y2="5.5"/>
                    <line x1="1" y1="10" x2="15" y2="10"/>
                    <line x1="5.5" y1="1" x2="5.5" y2="15"/>
                </svg>
            `;
            // Aggiungo il testo come nodo testo per evitare XSS
            titleSpan.appendChild(document.createTextNode(table.title || 'Risultato'));

            const badge = document.createElement('span');
            badge.className = 'pandas-table-badge';
            badge.textContent = rowCount;

            // ── Download buttons ──
            const dlGroup = document.createElement('div');
            dlGroup.className = 'pandas-table-dl-group';

            ['CSV', 'Excel', 'HTML'].forEach(fmt => {
                const btn = document.createElement('button');
                btn.className = 'pandas-table-dl-btn';
                btn.textContent = fmt;
                btn.title = `Scarica come ${fmt}`;
                btn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    this._downloadTable(table, fmt, data, headers);
                });
                dlGroup.appendChild(btn);
            });

            headerBar.appendChild(titleSpan);
            headerBar.appendChild(dlGroup);
            headerBar.appendChild(badge);
            block.appendChild(headerBar);

            // Contenitore con scroll doppio (orizzontale + verticale)
            const scrollEl = document.createElement('div');
            scrollEl.className = 'pandas-table-scroll';

            const tableEl = document.createElement('table');
            tableEl.className = 'pandas-table';

            // thead — sticky
            const thead = document.createElement('thead');
            const headRow = document.createElement('tr');
            headers.forEach(h => {
                const th = document.createElement('th');
                th.textContent = h;
                headRow.appendChild(th);
            });
            thead.appendChild(headRow);
            tableEl.appendChild(thead);

            // tbody
            const tbody = document.createElement('tbody');
            data.forEach(row => {
                const tr = document.createElement('tr');
                headers.forEach(h => {
                    const td = document.createElement('td');
                    const val = row[h];

                    if (val === null || val === undefined || val === '') {
                        td.textContent = '—';
                        td.classList.add('pandas-cell-null');
                    } else if (typeof val === 'number') {
                        // Interi invariati, float troncati a 4 decimali senza trailing zeros
                        td.textContent = Number.isInteger(val)
                            ? val.toString()
                            : val.toFixed(4).replace(/\.?0+$/, '');
                        td.classList.add('pandas-cell-num');
                    } else {
                        td.textContent = String(val);
                    }
                    tr.appendChild(td);
                });
                tbody.appendChild(tr);
            });
            tableEl.appendChild(tbody);
            scrollEl.appendChild(tableEl);
            block.appendChild(scrollEl);

            // Notice di troncamento
            if (table.truncated) {
                const notice = document.createElement('div');
                notice.className = 'pandas-table-truncation';
                notice.textContent = `↳ Mostrate ${data.length} di ${table.total_rows} righe · modifica il limite con il parametro Truncation nella Control Plane`;
                block.appendChild(notice);
            }

            wrapper.appendChild(block);
        });

        return wrapper.children.length ? wrapper : null;
    }

    // ─────────────────────────────────────────────
    // LOG ACCORDION
    // ─────────────────────────────────────────────
    _renderLogAccordion(nodes, isStreaming) {
        const stepCount = nodes.length;
        const details = document.createElement('details');
        details.className = 'log-accordion';
        if (isStreaming) details.setAttribute('open', '');

        const agentsSeen = [...new Set(
            nodes.filter(n => n.type === 'log_step' && n.agent !== 'supervisor').map(n => n.agent)
        )];
        const _agentDisplayNames = { python: 'Python', pandas: 'Pandas', sql: 'SQL' };
        const agentLabel = agentsSeen.map(a => _agentDisplayNames[a] || a).join(' + ');
        const titleLabel = agentLabel ? `Elaborazione · ${agentLabel}` : 'Elaborazione';

        const summary = document.createElement('summary');
        summary.className = 'log-summary';
        summary.innerHTML = `
            <span class="log-chevron" aria-hidden="true">▶</span>
            <span class="log-title">${this.escapeHtml(titleLabel)}</span>
            <span class="log-step-count">${stepCount} step</span>
        `;
        details.appendChild(summary);

        const content = document.createElement('div');
        content.className = 'log-content';

        nodes.forEach(node => {
            if (node.type === 'log_step') {
                content.appendChild(this._renderLogStepNode(node));
            } else {
                content.appendChild(this._renderLegacyNode(node));
            }
        });

        details.appendChild(content);

        requestAnimationFrame(() => {
            details.querySelectorAll('pre code').forEach(block => {
                if (window.hljs) hljs.highlightElement(block);
            });
        });

        return details;
    }

    // ─────────────────────────────────────────────
    // LOG STEP NODE (formato strutturato log_step)
    // ─────────────────────────────────────────────
    _renderLogStepNode(node) {
        const _agentMeta = {
            supervisor: { label: 'Supervisor', cls: 'log-agent-supervisor' },
            python:     { label: 'Python',     cls: 'log-agent-python'     },
            pandas:     { label: 'Pandas',     cls: 'log-agent-pandas'     },
            sql:        { label: 'SQL',        cls: 'log-agent-sql'        },
        };
        const _phaseIcons = {
            routing:    '→',
            finalizing: '✦',
            code_gen:   '{ }',
            code_exec:  '▶',
            analysis:   '≋',
            sql_gen:    '≡',
            sql_exec:   '⚡',
        };

        const agentInfo = _agentMeta[node.agent] || { label: node.agent || '?', cls: '' };
        const icon = _phaseIcons[node.phase] || '·';
        const isError = node.status === 'error';

        const step = document.createElement('div');
        step.className = `log-step log-step-${node.agent || 'unknown'}${isError ? ' log-step-is-error' : ''}`;

        const header = document.createElement('div');
        header.className = 'log-step-header';
        header.innerHTML = `
            <span class="log-agent-badge ${this.escapeHtml(agentInfo.cls || '')}">${this.escapeHtml(agentInfo.label || '?')}</span>
            <span class="log-step-icon" aria-hidden="true">${icon}</span>
            <span class="log-step-label">${this.escapeHtml(node.label || '')}</span>
            ${isError ? '<span class="log-step-status-icon log-step-status-error">✕</span>' : ''}
        `;
        step.appendChild(header);

        if (node.body) {
            const body = document.createElement('div');
            body.className = 'log-step-body';

            if (node.body_type === 'python') {
                body.innerHTML = `<pre class="log-code"><code class="language-python">${this.escapeHtml(node.body)}</code></pre>`;
            } else if (node.body_type === 'error' || node.body_type === 'stderr') {
                body.innerHTML = `<pre class="log-stderr">${this.escapeHtml(node.body)}</pre>`;
            } else if (node.body_type === 'stdout') {
                body.innerHTML = `<pre class="log-stdout">${this.escapeHtml(node.body)}</pre>`;
            } else {
                const sanitized = (window.DOMPurify && window.marked)
                    ? DOMPurify.sanitize(marked.parse(node.body))
                    : `<p>${this.escapeHtml(node.body)}</p>`;
                body.innerHTML = `<div class="log-step-body-md">${sanitized}</div>`;
            }

            step.appendChild(body);
        }

        return step;
    }

    // ─────────────────────────────────────────────
    // LEGACY NODE (thought / action / observation)
    // ─────────────────────────────────────────────
    _renderLegacyNode(node) {
        const _legacyLabels = { thought: 'Pensiero', action: 'Azione', observation: 'Output' };
        const _legacyIcons  = { thought: '💭',       action: '⚙️',     observation: '📋'   };

        const label = _legacyLabels[node.type] || node.type;
        const icon  = _legacyIcons[node.type] || '·';

        const el = document.createElement('div');
        el.className = 'log-node';
        el.innerHTML = `
            <div class="log-node-header">
                <span class="log-node-icon">${icon}</span>
                <span class="log-node-label">${this.escapeHtml(label)}</span>
            </div>
            <div class="log-node-body">
                ${node.type === 'action'
                    ? `<pre class="log-code"><code class="language-python">${this.escapeHtml(node.content || '')}</code></pre>`
                    : `<p class="log-text">${this.escapeHtml(node.content || '')}</p>`
                }
            </div>
        `;
        return el;
    }

    // ─────────────────────────────────────────────
    // DOWNLOAD TABELLE
    // ─────────────────────────────────────────────
    _downloadTable(table, format, data, headers) {
        const filename = (table.title || 'tabella').replace(/[^a-z0-9_\-]/gi, '_').toLowerCase();

        if (format === 'CSV') {
            const rows = [headers, ...data.map(row => headers.map(h => {
                const v = row[h];
                if (v === null || v === undefined) return '';
                const s = String(v);
                return (s.includes(',') || s.includes('"') || s.includes('\n'))
                    ? `"${s.replace(/"/g, '""')}"` : s;
            }))];
            this._triggerDownload('﻿' + rows.map(r => r.join(',')).join('\r\n'),
                `${filename}.csv`, 'text/csv;charset=utf-8;');

        } else if (format === 'HTML') {
            const thCells = headers.map(h => `<th>${this.escapeHtml(h)}</th>`).join('');
            const tbRows = data.map(row =>
                `<tr>${headers.map(h => `<td>${this.escapeHtml(String(row[h] ?? ''))}</td>`).join('')}</tr>`
            ).join('\n');
            const html = `<!DOCTYPE html>
<html><head><meta charset="UTF-8"><title>${this.escapeHtml(table.title || 'Tabella')}</title>
<style>
  body { font-family: sans-serif; padding: 1.5rem; color: #1e293b; }
  h2   { margin-bottom: 0.75rem; font-size: 1.1rem; color: #0e7490; }
  table { border-collapse: collapse; width: 100%; font-size: 0.88rem; }
  th   { background: #f0f9ff; color: #0e7490; font-weight: 600; padding: 0.45rem 0.85rem;
         border: 1px solid #bae6fd; text-align: left; }
  td   { padding: 0.35rem 0.85rem; border: 1px solid #e2e8f0; }
  tr:nth-child(even) { background: #f8fafc; }
</style></head>
<body>
<h2>${this.escapeHtml(table.title || 'Tabella')}</h2>
<table><thead><tr>${thCells}</tr></thead><tbody>${tbRows}</tbody></table>
</body></html>`;
            this._triggerDownload(html, `${filename}.html`, 'text/html;charset=utf-8;');

        } else if (format === 'Excel') {
            if (window.XLSX) {
                const ws = XLSX.utils.json_to_sheet(data, { header: headers });
                const wb = XLSX.utils.book_new();
                XLSX.utils.book_append_sheet(wb, ws, (table.title || 'Foglio1').slice(0, 31));
                XLSX.writeFile(wb, `${filename}.xlsx`);
            } else {
                // Fallback CSV con BOM e separatore punto-virgola (apre correttamente in Excel EU)
                const rows = [headers, ...data.map(row => headers.map(h => {
                    const v = row[h];
                    if (v === null || v === undefined) return '';
                    const s = String(v);
                    return (s.includes(';') || s.includes('"') || s.includes('\n'))
                        ? `"${s.replace(/"/g, '""')}"` : s;
                }))];
                this._triggerDownload('﻿' + rows.map(r => r.join(';')).join('\r\n'),
                    `${filename}.csv`, 'text/csv;charset=utf-8;');
            }
        }
    }

    // ─────────────────────────────────────────────
    // DOWNLOAD FIGURE
    // ─────────────────────────────────────────────
    _downloadFigure(src, index) {
        const filename = `grafico_${index}.png`;
        if (src.startsWith('data:image')) {
            const a = document.createElement('a');
            a.href = src;
            a.download = filename;
            document.body.appendChild(a);
            a.click();
            requestAnimationFrame(() => { document.body.removeChild(a); });
        } else {
            fetch(src)
                .then(r => r.blob())
                .then(blob => {
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = filename;
                    document.body.appendChild(a);
                    a.click();
                    requestAnimationFrame(() => {
                        document.body.removeChild(a);
                        URL.revokeObjectURL(url);
                    });
                });
        }
    }

    _triggerDownload(content, filename, mimeType) {
        const blob = new Blob([content], { type: mimeType });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        requestAnimationFrame(() => {
            document.body.removeChild(a);
            URL.revokeObjectURL(url);
        });
    }

    // ─────────────────────────────────────────────
    // UTILS
    // ─────────────────────────────────────────────
    escapeHtml(unsafe) {
        return String(unsafe)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#039;");
    }
}

// ─────────────────────────────────────────────────────────────────────────────
// STILI DEL COMPONENTE
// ─────────────────────────────────────────────────────────────────────────────
const style = document.createElement('style');
style.textContent = `
    agent-chat {
        display: flex;
        flex-direction: column;
        gap: 0.5rem;
        padding: 1rem 0 5rem 0;
        width: 100%;
        max-width: 800px;
        margin: 0 auto;
        overflow-x: hidden;
    }

    /* ── RIGHE CHAT ── */
    .chat-row {
        display: flex;
        align-items: flex-end;
        gap: 0.6rem;
        min-width: 0;
        max-width: 100%;
        animation: bubbleIn 0.3s cubic-bezier(0.16, 1, 0.3, 1) forwards;
    }

    .user-row {
        justify-content: flex-end;
        padding-left: 3.5rem;  /* Evita che occupi tutta la larghezza */
    }

    .assistant-row {
        justify-content: flex-start;
        padding-right: 3.5rem;
    }

    @keyframes bubbleIn {
        from { opacity: 0; transform: translateY(8px); }
        to   { opacity: 1; transform: translateY(0); }
    }

    /* ── BLOCCO ASSISTENTE (accordion + bubble insieme) ── */
    .assistant-block {
        display: flex;
        flex-direction: column;
        gap: 0.4rem;
        align-items: flex-start;
        padding-right: 3.5rem;
        min-width: 0;
        max-width: 100%;
        width: 100%;
        animation: bubbleIn 0.3s cubic-bezier(0.16, 1, 0.3, 1) forwards;
    }

    /* ── BUBBLE BASE ── */
    .bubble {
        max-width: 100%;
        min-width: 0;
        overflow: hidden;
        padding: 0.85rem 1.1rem;
        border-radius: var(--radius-xl);
        line-height: 1.65;
        font-size: 0.92rem;
        word-break: break-word;
        position: relative;
    }

    /* ── BUBBLE UTENTE ── */
    .user-bubble {
        background: linear-gradient(135deg, var(--accent-primary) 0%, var(--accent-secondary) 100%);
        color: #fff;
        border-radius: var(--radius-xl) var(--radius-xl) 4px var(--radius-xl);
        box-shadow: var(--shadow-md);
    }

    .user-bubble .bubble-content p:last-child { margin-bottom: 0; }
    .user-bubble a { color: rgba(255,255,255,0.85); }
    .user-bubble code {
        background: rgba(255,255,255,0.2);
        padding: 0.1em 0.35em;
        border-radius: 4px;
        font-size: 0.85em;
    }

    /* ── AVATAR AGENTE ── */
    .agent-avatar {
        width: 32px;
        height: 32px;
        min-width: 32px;
        border-radius: 50%;
        background: linear-gradient(135deg, var(--accent-primary), var(--accent-secondary));
        display: flex;
        align-items: center;
        justify-content: center;
        color: #fff;
        box-shadow: 0 4px 12px -2px rgba(14, 165, 233, 0.4);
        margin-bottom: 2px;
        flex-shrink: 0;
    }

    /* ── BUBBLE AGENTE ── */
    .assistant-bubble {
        background: rgba(255, 255, 255, 0.04);
        border: 1px solid rgba(255, 255, 255, 0.08);
        border-top: 1px solid rgba(255, 255, 255, 0.12);
        border-left: 1px solid rgba(255, 255, 255, 0.12);
        border-radius: 4px var(--radius-xl) var(--radius-xl) var(--radius-xl);
        color: var(--text-primary);
        box-shadow: var(--shadow-glass);
        backdrop-filter: blur(24px);
        -webkit-backdrop-filter: blur(24px);
        min-width: 0;
    }

    .assistant-bubble.error-bubble {
        border-color: rgba(244, 63, 94, 0.3);
        background: rgba(244, 63, 94, 0.05);
    }

    .assistant-bubble .bubble-content p:last-child { margin-bottom: 0; }
    .assistant-bubble .bubble-content p:first-child { margin-top: 0; }

    .assistant-bubble code {
        background: rgba(14, 165, 233, 0.08);
        color: #7dd3fc;
        padding: 0.1em 0.35em;
        border-radius: 4px;
        font-size: 0.85em;
        font-family: var(--font-code);
    }

    .assistant-bubble pre {
        margin: 0.75rem 0;
        border-radius: 10px;
        overflow-x: auto;
        overflow-y: hidden;
    }

    .assistant-bubble pre code {
        background: transparent;
        color: inherit;
        padding: 0;
        font-size: 0.82rem;
    }

    .assistant-bubble blockquote {
        border-left: 3px solid rgba(14, 165, 233, 0.4);
        margin: 0.5rem 0;
        padding: 0.25rem 0.75rem;
        color: var(--text-secondary);
    }

    .assistant-bubble ul, .assistant-bubble ol {
        padding-left: 1.4rem;
        margin: 0.5rem 0;
    }

    .assistant-bubble h1, .assistant-bubble h2, .assistant-bubble h3 {
        margin-top: 0.75rem;
        margin-bottom: 0.4rem;
        line-height: 1.3;
    }

    .empty-response {
        color: var(--text-muted);
        font-style: italic;
    }

    /* ── STREAMING INDICATOR (puntini animati) ── */
    .streaming-indicator {
        display: flex;
        align-items: center;
        gap: 5px;
        padding: 0.1rem 0.2rem;
        height: 20px;
    }

    .streaming-indicator span {
        width: 7px;
        height: 7px;
        border-radius: 50%;
        background: var(--accent-primary);
        opacity: 0.5;
        animation: dotPulse 1.2s ease-in-out infinite;
    }
    .streaming-indicator span:nth-child(2) { animation-delay: 0.2s; }
    .streaming-indicator span:nth-child(3) { animation-delay: 0.4s; }

    @keyframes dotPulse {
        0%, 100% { opacity: 0.3; transform: scale(0.85); }
        50% { opacity: 1; transform: scale(1.1); }
    }

    /* ── CURSORE STREAMING ── */
    .stream-cursor {
        display: inline-block;
        width: 2px;
        height: 1em;
        background: var(--accent-primary);
        margin-left: 2px;
        vertical-align: text-bottom;
        border-radius: 1px;
        animation: cursorBlink 0.9s step-end infinite;
    }

    @keyframes cursorBlink {
        0%, 100% { opacity: 1; }
        50% { opacity: 0; }
    }

    /* ── FIGURE INLINE ── */
    .inline-figures-wrapper {
        display: flex;
        flex-direction: column;
        gap: 0.75rem;
        margin-top: 0.9rem;
    }

    .inline-figure-container {
        border-radius: var(--radius-md);
        overflow: hidden;
        border: 1px solid rgba(168, 85, 247, 0.22);
        background: rgba(0, 0, 0, 0.25);
        transition: transform 0.3s cubic-bezier(0.16, 1, 0.3, 1), box-shadow 0.3s ease;
        box-shadow: var(--shadow-md);
    }

    .inline-figure-container:hover {
        transform: translateY(-2px);
        box-shadow: var(--shadow-hover);
    }

    .inline-figure-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 0.5rem 0.85rem;
        background: rgba(168, 85, 247, 0.07);
        border-bottom: 1px solid rgba(168, 85, 247, 0.15);
        gap: 0.5rem;
    }

    .inline-figure-title {
        display: flex;
        align-items: center;
        gap: 0.45rem;
        font-size: 0.7rem;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.08em;
        color: #d8b4fe;
        flex-shrink: 0;
    }

    .inline-figure-icon {
        width: 13px;
        height: 13px;
        flex-shrink: 0;
        opacity: 0.85;
    }

    .inline-figure-dl-btn {
        border-color: rgba(168, 85, 247, 0.3) !important;
        background: rgba(168, 85, 247, 0.07) !important;
        color: #d8b4fe !important;
        margin-left: auto;
    }

    .inline-figure-dl-btn:hover {
        background: rgba(168, 85, 247, 0.18) !important;
        border-color: rgba(168, 85, 247, 0.55) !important;
        color: #e9d5ff !important;
    }

    .inline-figure-dl-btn:active {
        background: rgba(168, 85, 247, 0.28) !important;
    }

    .inline-figure-body {
        overflow: auto;
        max-height: 420px;
        scrollbar-width: thin;
        scrollbar-color: rgba(168, 85, 247, 0.35) rgba(255, 255, 255, 0.04);
    }

    .inline-figure-body::-webkit-scrollbar { width: 7px; height: 7px; }
    .inline-figure-body::-webkit-scrollbar-track { background: rgba(255,255,255,0.03); border-radius: 4px; }
    .inline-figure-body::-webkit-scrollbar-thumb { background: rgba(168,85,247,0.35); border-radius: 4px; }
    .inline-figure-body::-webkit-scrollbar-thumb:hover { background: rgba(168,85,247,0.55); }
    .inline-figure-body::-webkit-scrollbar-corner { background: rgba(255,255,255,0.03); }

    .inline-figure {
        display: block;
        max-width: 100%;
        height: auto;
    }

    /* ── LOG ACCORDION ── */
    .log-accordion {
        width: 100%;
        max-width: 100%;
        border: 1px solid rgba(255, 255, 255, 0.06);
        border-radius: var(--radius-md);
        overflow: hidden;
        background: rgba(255, 255, 255, 0.015);
        transition: border-color 0.2s ease, box-shadow 0.2s ease;
    }

    .log-accordion[open] {
        border-color: rgba(14, 165, 233, 0.25);
        box-shadow: 0 4px 12px rgba(14, 165, 233, 0.1);
    }

    .log-summary {
        display: flex;
        align-items: center;
        gap: 0.5rem;
        padding: 0.45rem 0.7rem;
        cursor: pointer;
        user-select: none;
        list-style: none;
        font-size: 0.72rem;
        color: var(--text-muted);
        transition: color 0.15s ease, background 0.15s ease;
    }

    .log-summary::-webkit-details-marker { display: none; }

    .log-summary:hover {
        color: var(--text-secondary);
        background: rgba(255, 255, 255, 0.02);
    }

    .log-chevron {
        font-size: 0.6rem;
        color: var(--text-muted);
        transition: transform 0.2s ease;
        display: inline-block;
        flex-shrink: 0;
    }

    .log-accordion[open] .log-chevron {
        transform: rotate(90deg);
    }

    .log-title {
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.08em;
        font-size: 0.65rem;
    }

    .log-step-count {
        margin-left: auto;
        font-size: 0.65rem;
        background: rgba(255, 255, 255, 0.06);
        padding: 0.1rem 0.4rem;
        border-radius: 10px;
        border: 1px solid rgba(255, 255, 255, 0.05);
    }

    .log-content {
        border-top: 1px solid rgba(255, 255, 255, 0.05);
        padding: 0.5rem;
        display: flex;
        flex-direction: column;
        gap: 0.35rem;
    }

    /* ── LOG STEP (nuovo formato strutturato) ── */
    .log-step {
        border-radius: 6px;
        overflow: hidden;
        border: 1px solid rgba(255, 255, 255, 0.04);
        border-left: 3px solid rgba(255, 255, 255, 0.1);
    }

    .log-step-supervisor { border-left-color: rgba(99, 102, 241, 0.5); }
    .log-step-python     { border-left-color: rgba(168, 85, 247, 0.5); }
    .log-step-pandas     { border-left-color: rgba(6, 182, 212, 0.5); }
    .log-step-sql        { border-left-color: rgba(245, 158, 11, 0.5); }
    .log-step-is-error   { border-left-color: rgba(244, 63, 94, 0.6) !important; }

    .log-step-header {
        display: flex;
        align-items: center;
        gap: 0.4rem;
        padding: 0.3rem 0.6rem;
        background: rgba(255, 255, 255, 0.025);
        font-size: 0.65rem;
        color: var(--text-muted);
    }

    .log-agent-badge {
        font-size: 0.58rem;
        font-weight: 700;
        letter-spacing: 0.07em;
        text-transform: uppercase;
        padding: 0.1rem 0.35rem;
        border-radius: 4px;
        border: 1px solid transparent;
        flex-shrink: 0;
    }

    .log-agent-supervisor { background: rgba(99,102,241,0.12); color: #a5b4fc; border-color: rgba(99,102,241,0.25); }
    .log-agent-python     { background: rgba(168,85,247,0.12); color: #d8b4fe; border-color: rgba(168,85,247,0.25); }
    .log-agent-pandas     { background: rgba(6,182,212,0.12);  color: #67e8f9; border-color: rgba(6,182,212,0.25); }
    .log-agent-sql        { background: rgba(245,158,11,0.12); color: #fcd34d; border-color: rgba(245,158,11,0.25); }

    .log-step-icon {
        font-style: normal;
        font-size: 0.7rem;
        opacity: 0.7;
        flex-shrink: 0;
    }

    .log-step-label {
        font-weight: 600;
        color: var(--text-secondary);
        font-size: 0.68rem;
    }

    .log-step-status-error {
        margin-left: auto;
        color: rgba(244, 63, 94, 0.8);
        font-size: 0.65rem;
        font-weight: 700;
    }

    .log-step-body {
        padding: 0.4rem 0.6rem;
    }

    .log-step-body-md {
        font-size: 0.78rem;
        line-height: 1.55;
        color: var(--text-secondary);
    }

    .log-step-body-md p  { margin: 0.2rem 0; }
    .log-step-body-md ul { padding-left: 1.2rem; margin: 0.2rem 0; }
    .log-step-body-md table { border-collapse: collapse; width: 100%; font-size: 0.72rem; margin: 0.4rem 0; }
    .log-step-body-md th, .log-step-body-md td { border: 1px solid rgba(255,255,255,0.08); padding: 0.2rem 0.4rem; text-align: left; }
    .log-step-body-md th { background: rgba(255,255,255,0.04); color: var(--text-primary); }

    .log-stdout {
        font-size: 0.75rem;
        color: #86efac;
        background: rgba(34, 197, 94, 0.06);
        border: 1px solid rgba(34, 197, 94, 0.12);
        border-radius: 5px;
        padding: 0.4rem 0.6rem;
        margin: 0;
        white-space: pre-wrap;
        word-break: break-word;
        max-height: 220px;
        overflow-y: auto;
        font-family: var(--font-code);
    }

    .log-stderr {
        font-size: 0.75rem;
        color: #fca5a5;
        background: rgba(239, 68, 68, 0.06);
        border: 1px solid rgba(239, 68, 68, 0.15);
        border-radius: 5px;
        padding: 0.4rem 0.6rem;
        margin: 0;
        white-space: pre-wrap;
        word-break: break-word;
        max-height: 220px;
        overflow-y: auto;
        font-family: var(--font-code);
    }

    /* ── LOG NODI LEGACY (thought/action/observation) ── */
    .log-node {
        border-radius: 6px;
        overflow: hidden;
        border: 1px solid rgba(255, 255, 255, 0.04);
    }

    .log-node-header {
        display: flex;
        align-items: center;
        gap: 0.4rem;
        padding: 0.3rem 0.6rem;
        background: rgba(255, 255, 255, 0.03);
        font-size: 0.65rem;
        color: var(--text-muted);
    }

    .log-node-icon { font-size: 0.7rem; }

    .log-node-label {
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.06em;
        color: var(--text-secondary);
    }

    .log-node-body { padding: 0.4rem 0.6rem; }

    .log-text {
        font-size: 0.78rem;
        line-height: 1.5;
        color: var(--text-secondary);
        margin: 0;
        white-space: pre-wrap;
        word-break: break-word;
    }

    .log-code {
        margin: 0;
        border-radius: 6px;
        overflow: hidden;
    }

    .log-code code.hljs {
        font-size: 0.75rem !important;
        padding: 0.6rem 0.8rem !important;
        border-radius: 6px;
        max-height: 250px;
        overflow-y: auto;
        overflow-x: auto;
    }

    /* ── TABELLE MARKDOWN nel bubble (fallback per LLM che produce pipe tables) ── */
    .bubble-content table {
        border-collapse: collapse;
        display: block;
        width: auto;
        max-width: 100%;
        overflow-x: auto;
        font-size: 0.83rem;
        margin: 0.75rem 0;
        scrollbar-width: thin;
        scrollbar-color: rgba(255,255,255,0.15) transparent;
    }

    .bubble-content th {
        background: rgba(255, 255, 255, 0.06);
        color: var(--text-primary);
        font-weight: 600;
        padding: 0.35rem 0.75rem;
        border: 1px solid rgba(255, 255, 255, 0.1);
        text-align: left;
        white-space: nowrap;
    }

    .bubble-content td {
        padding: 0.3rem 0.75rem;
        border: 1px solid rgba(255, 255, 255, 0.06);
        color: var(--text-primary);
        white-space: nowrap;
    }

    .bubble-content tbody tr:hover {
        background: rgba(255, 255, 255, 0.03);
    }

    /* ── PANDAS NATIVE TABLES ── */
    .pandas-tables-wrapper {
        margin-top: 0.9rem;
        display: flex;
        flex-direction: column;
        gap: 0.85rem;
        /* Non espandere la bubble: si adatta allo spazio disponibile e basta */
        width: 100%;
        min-width: 0;
        overflow: hidden;
    }

    .pandas-table-block {
        border: 1px solid rgba(6, 182, 212, 0.22);
        border-radius: 10px;
        overflow: hidden;
        background: rgba(6, 182, 212, 0.025);
        min-width: 0;
    }

    .pandas-table-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 0.5rem 0.85rem;
        background: rgba(6, 182, 212, 0.07);
        border-bottom: 1px solid rgba(6, 182, 212, 0.15);
        gap: 0.5rem;
    }

    .pandas-table-title {
        display: flex;
        align-items: center;
        gap: 0.45rem;
        font-size: 0.7rem;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.08em;
        color: #67e8f9;
        flex-shrink: 0;
    }

    .pandas-table-icon {
        width: 13px;
        height: 13px;
        flex-shrink: 0;
        opacity: 0.85;
    }

    .pandas-table-badge {
        font-size: 0.62rem;
        font-weight: 600;
        background: rgba(6, 182, 212, 0.1);
        color: #a5f3fc;
        border: 1px solid rgba(6, 182, 212, 0.22);
        padding: 0.1rem 0.5rem;
        border-radius: 20px;
        white-space: nowrap;
        font-variant-numeric: tabular-nums;
        flex-shrink: 0;
    }

    .pandas-table-dl-group {
        display: flex;
        align-items: center;
        gap: 0.25rem;
        margin-left: auto;
        margin-right: 0.4rem;
        flex-shrink: 0;
    }

    .pandas-table-dl-btn {
        font-size: 0.58rem;
        font-weight: 700;
        letter-spacing: 0.06em;
        text-transform: uppercase;
        padding: 0.13rem 0.4rem;
        border-radius: 4px;
        border: 1px solid rgba(6, 182, 212, 0.3);
        background: rgba(6, 182, 212, 0.07);
        color: #67e8f9;
        cursor: pointer;
        transition: background 0.15s ease, border-color 0.15s ease, color 0.15s ease, transform 0.1s ease;
        white-space: nowrap;
        line-height: 1.6;
    }

    .pandas-table-dl-btn:hover {
        background: rgba(6, 182, 212, 0.18);
        border-color: rgba(6, 182, 212, 0.55);
        color: #a5f3fc;
        transform: translateY(-1px);
    }

    .pandas-table-dl-btn:active {
        transform: translateY(0);
        background: rgba(6, 182, 212, 0.28);
    }

    .pandas-table-scroll {
        overflow: auto;
        max-height: 360px;
        min-height: 48px;
        /* Scrollbar sempre visibili (thin) su entrambi gli assi */
        scrollbar-width: thin;
        scrollbar-color: rgba(6, 182, 212, 0.35) rgba(255, 255, 255, 0.04);
    }

    .pandas-table-scroll::-webkit-scrollbar {
        width: 7px;
        height: 7px;
    }

    .pandas-table-scroll::-webkit-scrollbar-track {
        background: rgba(255, 255, 255, 0.03);
        border-radius: 4px;
    }

    .pandas-table-scroll::-webkit-scrollbar-thumb {
        background: rgba(6, 182, 212, 0.35);
        border-radius: 4px;
    }

    .pandas-table-scroll::-webkit-scrollbar-thumb:hover {
        background: rgba(6, 182, 212, 0.55);
    }

    .pandas-table-scroll::-webkit-scrollbar-corner {
        background: rgba(255, 255, 255, 0.03);
    }

    .pandas-table {
        border-collapse: collapse;
        /* min-width: max-content garantisce lo scroll orizzontale quando serve,
           senza espandere il contenitore grazie a overflow:hidden sui wrapper */
        min-width: max-content;
        font-size: 0.8rem;
        font-variant-numeric: tabular-nums;
    }

    .pandas-table thead th {
        position: sticky;
        top: 0;
        z-index: 2;
        background: rgba(10, 18, 35, 0.97);
        color: var(--text-secondary);
        font-size: 0.68rem;
        font-weight: 600;
        text-transform: uppercase;
        letter-spacing: 0.06em;
        padding: 0.45rem 0.85rem;
        text-align: left;
        border-bottom: 1px solid rgba(6, 182, 212, 0.2);
        white-space: nowrap;
        user-select: none;
    }

    .pandas-table tbody tr {
        border-bottom: 1px solid rgba(255, 255, 255, 0.04);
        transition: background 0.1s ease;
    }

    .pandas-table tbody tr:last-child {
        border-bottom: none;
    }

    .pandas-table tbody tr:nth-child(even) {
        background: rgba(255, 255, 255, 0.012);
    }

    .pandas-table tbody tr:hover {
        background: rgba(6, 182, 212, 0.06) !important;
    }

    .pandas-table td {
        padding: 0.32rem 0.85rem;
        color: var(--text-primary);
        white-space: nowrap;
        max-width: 280px;
        overflow: hidden;
        text-overflow: ellipsis;
        font-size: 0.8rem;
    }

    .pandas-cell-num {
        text-align: right;
        font-family: var(--font-code);
        font-size: 0.78rem;
        color: #a5f3fc;
    }

    .pandas-cell-null {
        color: var(--text-muted);
        font-style: italic;
        text-align: center;
    }

    .pandas-table-truncation {
        padding: 0.38rem 0.85rem;
        font-size: 0.62rem;
        color: var(--text-muted);
        background: rgba(255, 255, 255, 0.015);
        border-top: 1px solid rgba(255, 255, 255, 0.04);
        text-align: center;
        letter-spacing: 0.01em;
    }

    /* ── PRINT ── */
    @media print {
        .chat-row, .assistant-block { animation: none !important; }

        .user-bubble {
            background: #e8f4fd !important;
            color: #0f172a !important;
            box-shadow: none !important;
            border: 1px solid #bae6fd !important;
            border-radius: 12px !important;
        }

        .assistant-bubble {
            background: #f8fafc !important;
            color: #0f172a !important;
            border: 1px solid #e2e8f0 !important;
            box-shadow: none !important;
            backdrop-filter: none !important;
            -webkit-backdrop-filter: none !important;
            border-radius: 12px !important;
        }

        .agent-avatar {
            background: #0ea5e9 !important;
            box-shadow: none !important;
        }

        .log-accordion {
            border: 1px dashed #cbd5e1 !important;
            background: transparent !important;
        }

        .log-summary {
            background: #f1f5f9 !important;
            color: #475569 !important;
        }

        .log-node-body .log-text { color: #475569 !important; }
        .log-step { border-left-width: 2px !important; }
        .log-step-header { background: #f1f5f9 !important; }
        .log-stdout, .log-stderr { color: #0f172a !important; background: #f8fafc !important; border-color: #e2e8f0 !important; }
        .log-step-body-md { color: #334155 !important; }

        .inline-figure-container {
            border: 1px solid #e2e8f0 !important;
            background: white !important;
            page-break-inside: avoid;
        }

        .inline-figure-header {
            background: #f1f5f9 !important;
            border-bottom-color: #e2e8f0 !important;
        }

        .inline-figure-title { color: #6d28d9 !important; }
        .inline-figure-dl-btn { display: none !important; }
        .inline-figure-body { max-height: none !important; overflow: visible !important; }

        .streaming-indicator, .stream-cursor { display: none !important; }

        .pandas-table-block {
            border: 1px solid #e2e8f0 !important;
            background: #f8fafc !important;
            break-inside: avoid;
        }

        .pandas-table-header {
            background: #f1f5f9 !important;
        }

        .pandas-table-dl-group { display: none !important; }

        .pandas-table-title { color: #0e7490 !important; }
        .pandas-table-badge { color: #0e7490 !important; background: #ecfeff !important; border-color: #cffafe !important; }

        .pandas-table-scroll { max-height: none !important; overflow: visible !important; }

        .pandas-table thead th {
            background: #f1f5f9 !important;
            color: #475569 !important;
            border-bottom-color: #cbd5e1 !important;
        }

        .pandas-table tbody tr { border-color: #e2e8f0 !important; }
        .pandas-table td { color: #1e293b !important; }
        .pandas-cell-num { color: #0e7490 !important; }
        .pandas-cell-null { color: #94a3b8 !important; }
        .pandas-table-truncation { color: #64748b !important; border-top-color: #e2e8f0 !important; }
    }
`;
document.head.appendChild(style);

customElements.define('agent-chat', AgentChat);
export default AgentChat;
