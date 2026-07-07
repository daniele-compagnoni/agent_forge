export function formatClaudeModel(model) {
    const parts = model.split('-').filter(p => !/^\d{8,}$/.test(p));
    if (parts.length < 2) return model;
    if (/^\d/.test(parts[1])) {
        let i = 1;
        const vParts = [];
        while (i < parts.length && /^\d+$/.test(parts[i])) { vParts.push(parts[i]); i++; }
        const version = vParts.join('.');
        const family = parts.slice(i).map(w => w[0].toUpperCase() + w.slice(1)).join(' ');
        return `Claude ${version} ${family}`;
    }
    const family = parts[1][0].toUpperCase() + parts[1].slice(1);
    const vParts = parts.slice(2).filter(p => /^\d/.test(p));
    const version = vParts.join('.');
    return version ? `Claude ${family} ${version}` : `Claude ${family}`;
}

export function formatOpenAIModel(model) {
    if (model.startsWith('gpt-')) {
        const rest = model.slice(4);
        const [first, ...others] = rest.split('-');
        const suffix = others.map(w => /^\d/.test(w) ? w : w[0].toUpperCase() + w.slice(1)).join(' ');
        return suffix ? `GPT-${first} ${suffix}` : `GPT-${first}`;
    }
    if (/^o\d/.test(model)) {
        const [num, ...rest] = model.slice(1).split('-');
        const suffix = rest.map(w => w[0].toUpperCase() + w.slice(1)).join(' ');
        return suffix ? `O${num} ${suffix}` : `O${num}`;
    }
    return model.split('-').map(w => w[0].toUpperCase() + w.slice(1)).join(' ');
}

export function formatOllamaModel(model) {
    const [base, tag] = model.split(':');
    const formatted = base.split(/[-_]/).map(w => /^\d/.test(w) ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1)).join(' ');
    return tag && tag !== 'latest' ? `${formatted} (${tag})` : formatted;
}

export function formatOrchestratorLabel(provider, model) {
    let name;
    if (provider === 'anthropic') {
        name = formatClaudeModel(model);
    } else if (provider === 'openai') {
        name = formatOpenAIModel(model);
    } else if (provider === 'ollama') {
        name = formatOllamaModel(model) + ' (Ollama)';
    } else if (provider === 'openrouter') {
        const modelName = model.includes('/') ? model.split('/').pop() : model;
        const org = model.includes('/') ? model.split('/')[0] : '';
        if (org === 'anthropic' || modelName.startsWith('claude-')) {
            name = formatClaudeModel(modelName) + ' (OpenRouter)';
        } else if (org === 'openai' || modelName.startsWith('gpt-') || /^o\d/.test(modelName)) {
            name = formatOpenAIModel(modelName) + ' (OpenRouter)';
        } else {
            name = modelName.split(/[-/]/).map(w => /^\d/.test(w) ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1)).join(' ') + ' (OpenRouter)';
        }
    } else {
        name = model;
    }
    return `Modello orchestratore: ${name}`;
}
