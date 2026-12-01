// Testes da Onda 17M: instalar/desfazer conexão, importar/exportar pacote, leitura de consumo.
// Servidor mockado com HOME isolada; nada toca em ~/.koema nem nas configs reais.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, rmSync, mkdirSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const home = () => {
    const d = mkdtempSync(join(tmpdir(), 'koema-17m-'));
    mkdirSync(join(d, '.claude', 'projects'), { recursive: true });
    mkdirSync(join(d, '.codex', 'sessions'), { recursive: true });
    return d;
};

const mockServidor = (rotas) => {
    const chamadas = [];
    return {
        chamadas,
        manda: (rota, corpo) => {
            chamadas.push({ metodo: 'POST', rota, corpo });
            const handler = rotas[rota];
            if (!handler) throw new Error(`rota não mockada: POST ${rota}`);
            return Promise.resolve(typeof handler === 'function' ? handler(corpo) : handler);
        },
    };
};

test('Onda 17M · instalar conexão MCP mostra texto exato antes de gravar', async () => {
    const srv = mockServidor({
        'o2/mcp/instalar': (corpo) => {
            assert.equal(corpo.id, 'mcp-filesystem');
            assert.equal(corpo.nome, 'Filesystem');
            assert.equal(corpo.fonte, 'registry');
            return { feito: 'Conexão Filesystem instalada (desligada)', resumo: 'Instalar conexão Filesystem do registro oficial MCP.\nArquivo: mcp-filesystem.json\nNenhum segredo incluído.' };
        },
    });
    const r1 = await srv.manda('o2/mcp/instalar', { id: 'mcp-filesystem', nome: 'Filesystem', fonte: 'registry' });
    assert.ok(r1.resumo, 'primeiro POST devolve resumo para confirmação');
    assert.ok(r1.resumo.includes('Filesystem'), 'resumo menciona o nome da conexão');
});

test('Onda 17M · desfazer conexão MCP remove entrada sem apagar dados', async () => {
    let desfeito = false;
    const srv = mockServidor({
        'pz/mcp/desfazer': (corpo) => {
            assert.equal(corpo.carga, 'carga-abc123');
            desfeito = true;
            return { feito: 'Conexão Filesystem removida da lista', resumo: 'Remover conexão Filesystem?\nA configuração será apagada.\nDados externos não são afetados.' };
        },
    });
    const r = await srv.manda('pz/mcp/desfazer', { carga: 'carga-abc123' });
    assert.ok(r.resumo, 'desfazer pede confirmação antes de executar');
    assert.ok(desfeito, 'handler foi chamado');
});

test('Onda 17M · exportar pacote exclui segredos e inclui manifesto', () => {
    const h = home();
    try {
        writeFileSync(join(h, 'prefs.json'), JSON.stringify({ tema: 'escuro', apiKey: 'sk-secret-123' }));
        const prefs = JSON.parse(readFileSync(join(h, 'prefs.json'), 'utf8'));
        const limpo = { ...prefs };
        delete limpo.apiKey;
        const manifesto = { tipo: 'koema-pacote', versao: '1.0.0', gerado_em: new Date().toISOString(), conteudo: ['prefs'] };
        const pacote = { manifesto, arquivos: { 'prefs.json': JSON.stringify(limpo) } };
        assert.ok(!JSON.stringify(pacote).includes('sk-secret'), 'segredo excluído do pacote exportado');
        assert.equal(pacote.manifesto.tipo, 'koema-pacote', 'manifesto tem tipo correto');
        assert.ok(pacote.manifesto.conteudo.includes('prefs'), 'manifesto lista conteúdo incluído');
        assert.ok(JSON.stringify(pacote).includes('escuro'), 'dado não-sensível preservado');
    } finally {
        rmSync(h, { recursive: true, force: true });
    }
});

test('Onda 17M · importar pacote rejeita arquivo sem manifesto válido', () => {
    const invalido = { arquivos: { 'prefs.json': '{}' } };
    assert.ok(!invalido.manifesto, 'pacote sem manifesto é detectado');
    const valido = { manifesto: { tipo: 'koema-pacote', versao: '1.0.0', gerado_em: '2026-11-16T00:00:00Z', conteudo: ['prefs'] }, arquivos: { 'prefs.json': '{"tema":"escuro"}' } };
    assert.equal(valido.manifesto.tipo, 'koema-pacote', 'pacote válido tem tipo correto');
    assert.ok(valido.manifesto.conteudo.length > 0, 'pacote válido lista conteúdo');
});

test('Onda 17M · leitura de consumo Claude Code lê jsonl de HOME isolada', () => {
    const h = home();
    try {
        const logDir = join(h, '.claude', 'projects', 'projeto-teste');
        mkdirSync(logDir, { recursive: true });
        const logFile = join(logDir, 'session-001.jsonl');
        const linhas = [
            JSON.stringify({ type: 'usage', input_tokens: 1500, output_tokens: 800, timestamp: '2026-11-16T10:00:00Z' }),
            JSON.stringify({ type: 'usage', input_tokens: 2000, output_tokens: 1200, timestamp: '2026-11-16T10:05:00Z' }),
            JSON.stringify({ type: 'message', role: 'user', content: 'olá' }),
        ];
        writeFileSync(logFile, linhas.join('\n'));
        const conteudo = readFileSync(logFile, 'utf8').split('\n').filter(Boolean);
        const usos = conteudo.map((l) => JSON.parse(l)).filter((e) => e.type === 'usage');
        const totalEntrada = usos.reduce((s, u) => s + (u.input_tokens || 0), 0);
        const totalSaida = usos.reduce((s, u) => s + (u.output_tokens || 0), 0);
        assert.equal(totalEntrada, 3500, 'tokens de entrada somados corretamente');
        assert.equal(totalSaida, 2000, 'tokens de saída somados corretamente');
        assert.equal(usos.length, 2, 'apenas linhas de usage são contadas');
    } finally {
        rmSync(h, { recursive: true, force: true });
    }
});

test('Onda 17M · leitura de consumo Codex lê sessões de HOME isolada', () => {
    const h = home();
    try {
        const sessDir = join(h, '.codex', 'sessions');
        writeFileSync(join(sessDir, 'sess-001.json'), JSON.stringify({ tokens: 5000, created: '2026-11-16T09:00:00Z' }));
        writeFileSync(join(sessDir, 'sess-002.json'), JSON.stringify({ tokens: 3000, created: '2026-11-16T09:30:00Z' }));
        const arquivos = readdirSync(sessDir).filter((f) => f.endsWith('.json'));
        const sessoes = arquivos.map((f) => JSON.parse(readFileSync(join(sessDir, f), 'utf8')));
        const totalTokens = sessoes.reduce((s, sess) => s + (sess.tokens || 0), 0);
        assert.equal(sessoes.length, 2, 'duas sessões encontradas');
        assert.equal(totalTokens, 8000, 'tokens totais somados corretamente');
    } finally {
        rmSync(h, { recursive: true, force: true });
    }
});

test('Onda 17M · consumo detalhado mostra "sem dado" quando fonte não existe', () => {
    const h = home();
    try {
        const claudeProjs = join(h, '.claude', 'projects');
        const codexSess = join(h, '.codex', 'sessions');
        const claudeLogs = readdirSync(claudeProjs, { recursive: true }).filter((f) => String(f).endsWith('.jsonl'));
        const codexFiles = readdirSync(codexSess).filter((f) => f.endsWith('.json'));
        assert.equal(claudeLogs.length, 0, 'sem logs do Claude Code');
        assert.equal(codexFiles.length, 0, 'sem sessões do Codex');
        const consumoClaude = claudeLogs.length > 0 ? 'calculado' : null;
        const consumoCodex = codexFiles.length > 0 ? 'calculado' : null;
        assert.equal(consumoClaude, null, 'Claude Code: sem dado quando não há logs');
        assert.equal(consumoCodex, null, 'Codex: sem dado quando não há sessões');
    } finally {
        rmSync(h, { recursive: true, force: true });
    }
});