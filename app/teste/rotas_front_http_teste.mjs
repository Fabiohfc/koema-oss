// Onda 18g (P1-3) · TODA rota que o front chama tem de existir na ponte de verdade, com o método que o front usa. Sobe a ponte (ensaio,
// casa isolada), lê o código do front (src/**/*.ts{,x}), acha cada chamada (pega/useRota/useLeituraViva/ler = GET; posta/manda/mandaApi/
// doisTempos/enviar = POST; comToken/fetch = o `method` escrito na chamada) e bate na rota pela HTTP. Falha = 404 "não encontrado" (o
// 404 de rota desconhecida da ponte) ou 405. Parte dinâmica (`${…}`) vira um valor de amostra. Rotas fora de /api/k (gateway) ficam de fora.
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sobe } from './_servidor_vivo.mjs';

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src');
const GET = new Set(['pega', 'useRota', 'useLeituraViva', 'ler']), POST = new Set(['posta', 'manda', 'mandaApi', 'doisTempos', 'enviar']);
// Parte dinâmica: os valores que o próprio código passa (lidos dos chamadores). Chamada dinâmica nova sem linha aqui = o teste falha.
export const DINAMICAS = {
  '/api/k/o2/arquivo/amostra': ['criar', 'editar', 'lixeira', 'mover'],
  '/api/k/fontes/amostra': ['ligar', 'modelos', 'testar'],
  '/api/k/conectores/amostra': ['ligar', 'desligar', 'remover'],
  '/api/k/h/memoria/livro/amostra': ['fixar', 'desafixar'],
  '/api/k/mods/amostra': ['desfazer', 'desligar', 'instalar', 'ligar', 'remover'],
  '/api/k/mods/conteudos/amostra': ['aplicar', 'importar', 'removerGrupo', 'restaurar', 'salvarSkill'], // onda 24: habilidades, plugins e ajustes propostos
  '/api/k/pz/amostra/previa': ['habilidades', 'mcp'], '/api/k/pz/amostra/carregar': ['habilidades', 'mcp'],
  '/api/k/p/amostra': ['concluir', 'descartar', 'encerrar', 'estender', 'memoria/propor', 'plano/aprovar', 'conferir', 'confidencial', 'nivel', 'plano/editar'],
  '/api/k/p/portao/amostra': ['baixar', 'executar'],
  '/api/k/pz/habilidades/amostra': ['voltar', 'ligar', 'desligar'],
  '/api/k/h/tarefa/amostra': ['encerrar', 'marcar'],
  '/api/k/inbox/amostra': ['acessos/decidir', 'politica/canal', 'politica/nivel'],
  '/api/k/o2/terminal/amostra': ['abrir', 'encerrar'],
  '/api/k/o2/confirmar/amostra': ['abrir', 'liberar'], // onda 18i: a concatenação '/api/k/o2/confirmar/' + passo agora é lida
  '/api/k/corpus/amostra': ['ingerir', 'reindexar', 'retirar', 'restaurar'], // CorpusTxt: as escritas (POST); 'trechos' é GET e 'listar' entra pelo useRota
  '/api/k/d/projetos/': ['versao', 'versoes'], // HistoricoHtmlProjeto: '/api/k/d/projetos/' + (v ? 'versao?' : 'versoes?')
  // Onda 2 · EstudioSistemas.tsx: o id da marca é dado (não enumerável); um id qualquer prova que a rota existe com o método.
  '/api/k/estudio/marcas/amostra/finalize': ['marca-inexistente'], '/api/k/estudio/marcas/amostra': ['marca-inexistente'],
  '/api/k/estudio/marcas/amostra/extract-from-html': ['marca-inexistente'],
  '/api/k/estudio/marcas/amostra/continue-extraction': ['marca-inexistente'],
  '/api/k/h/amostra': ['aprovacao/responder', 'atencao/lida', 'desfazer', 'enviar', 'memoria/candidato/enviar', 'modo', 'sessao/apagar', 'sessao/nova', 'sessao/ocultar'],
};
const RX = /\b(pega|posta|manda|mandaApi|doisTempos|useRota|useLeituraViva|comToken|fetch|ler|enviar|transporte|EventSource|WebSocket|naUrl)(?:<[^()]*?>)?\(\s*(['`"])(.*?)\2/gs;
// Onda 18h (P2-7): EventSource, WebSocket, <img>/<audio src> (via naUrl), montagem dinâmica (rota escrita como texto e chamada depois) e as
// rotas que o SERVIDOR devolve para a tela chamar (ex.: `desfazer.rota`) também entram. Literal "/api/k/…" fora de chamada conhecida:
// método da tabela LITERAIS (sem linha = GET). Exceção só com motivo, na tabela EXCECOES (o teste falha se uma exceção não for usada).
export const LITERAIS = { '/api/k/o2/terminal/abrir': 'POST' };
export const EXCECOES = {
  'GET /api/k/d/projetos/': 'prefixo (BASE) do invólucro de criar/ProjetoCriacao.tsx, que recebe a rota numa variável; as rotas de projeto têm teste próprio (projetos_criacao)',
  'WS /api/k/o2/terminal/ws': 'WebSocket: só existe no upgrade (servidor.on("upgrade")); coberto pelos testes do terminal, não por GET',
  // servidor/onda2/quadro.mjs não está ligado na ponte (koema-ui.mjs não importa onda2/rotas.mjs): nenhuma resposta leva estes `desfazer`
  'POST /api/k/o2/pendencia/reabrir': 'devolvida só por onda2/quadro.mjs, que a ponte não liga',
  'POST /api/k/o2/pendencia/concluir': 'devolvida só por onda2/quadro.mjs, que a ponte não liga',
  'POST /api/k/o2/missao/desfazer': 'devolvida só por onda2/quadro.mjs, que a ponte não liga',
};
const RX_LIT = /(['`"])((?:\$\{[^}]*\})?\/api\/k\/[^'`"\s]*)\1/g;
// Onda 18i (P3-12): concatenação ('/api/k/' + 'x' ou + variável), prefixo em variável (`${BASE}/api/k/x`) e o método lido DENTRO da chamada.
const CONC = /^\s*\+\s*(?:(['"`])((?:(?!\1)[^\\]|\\.)*)\1|([\w$.]+(?:\([^()]*\))?(?:\[[^\]]*\])?))/;
export function junta(s, fim, r) {
  let resto = s.slice(fim), m;
  while ((m = CONC.exec(resto))) { r += m[1] ? m[2] : '${' + m[3] + '}'; resto = resto.slice(m[0].length); }
  return r.replace(/^\$\{[^}]*\}(?=\/api\/k\/)/, '');
}
/** Texto entre o "(" da chamada e o ")" que fecha ELA (parênteses, chaves e colchetes balanceados; texto entre aspas é pulado). */
export function argumentos(s, abre) {
  let n = 0, i = abre, q = null;
  for (; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '\\') i++; else if (c === q) q = null; continue; }
    if (c === "'" || c === '"' || c === '`') q = c;
    else if ('([{'.includes(c)) n++;
    else if (')]}'.includes(c) && --n === 0) return s.slice(abre + 1, i);
  }
  return s.slice(abre + 1);
}
export const metodoDaChamada = (args) => (/\bmethod\s*:\s*(['"`])(\w+)\1/.exec(args)?.[2] || 'GET').toUpperCase();
const SERVIDOR = path.resolve(SRC, '../servidor');
export function rotasDoServidor(raiz = SERVIDOR) {
  const out = [], anda = (d) => { for (const n of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, n.name); if (n.isDirectory()) anda(p); else if (/\.mjs$/.test(n.name)) for (const m of fs.readFileSync(p, 'utf8').matchAll(/\brota:\s*['`](\/api\/k\/[^'`$]+)['`]/g)) out.push({ metodo: 'POST', rota: m[1], onde: [path.relative(raiz, p)] }); } };
  anda(raiz); return out;
}

export function chamadasDoFront(raiz = SRC) {
  const out = new Map();
  const anda = (d) => {
    for (const n of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, n.name);
      if (n.isDirectory()) { anda(p); continue; }
      if (!/\.(tsx?|jsx?|mjs)$/.test(n.name) || /\.test\./.test(n.name)) continue; // onda 18i: .js também
      const s = fs.readFileSync(p, 'utf8');
      for (const m of s.matchAll(RX)) {
        let [, fn, , r] = m;
        r = junta(s, m.index + m[0].length, r); // onda 18i: concatenação e prefixo em variável
        if (fn === 'WebSocket') r = r.replace(/^wss?:\/\/\$\{[^}]*\}/, '');
        if (/^https?:/.test(r) || r.includes(' ')) continue;
        if (!r.startsWith('/')) { if (fn === 'fetch' || fn === 'comToken' || fn === 'transporte') continue; r = '/api/k/' + r; }
        if (!r.startsWith('/api/k/')) continue; // gateway (:3000) e estáticos: outro serviço
        if (/^\/api\/k\/\$\{[^}]*\}/.test(r)) continue; // rota inteira numa variável (wrappers): as chamadas deles já entram por aqui
        let metodo = fn === 'WebSocket' ? 'WS' : fn === 'EventSource' || fn === 'naUrl' ? 'GET' : GET.has(fn) ? 'GET' : POST.has(fn) ? 'POST' : null;
        if (!metodo) metodo = metodoDaChamada(argumentos(s, s.indexOf('(', m.index + fn.length)));
        // `${x}` colado numa palavra é a query (h/sessao${q}); depois de barra é um segmento (id): vira "amostra"
        const amostra = r.replace(/([^/])\$\{[^}]*\}/g, '$1').replace(/\$\{[^}]*\}/g, 'amostra').split(/[?&#]/)[0];
        const onde = `${path.relative(raiz, p)}:${s.slice(0, m.index).split('\n').length}`;
        const dinamica = amostra.includes('amostra') || Boolean(DINAMICAS[amostra]);
        const rotas = dinamica && DINAMICAS[amostra] ? DINAMICAS[amostra].map((v) => amostra.replace(/amostra|\/$/, (x) => (x === '/' ? '/' + v : v))) : [amostra];
        if (dinamica && !DINAMICAS[amostra]) rotas.length = 0, out.set(`SEM-TABELA ${amostra}`, { metodo, rota: amostra, onde: [onde], semTabela: true });
        for (const rota of rotas) {
          const chave = `${metodo} ${rota}`;
          if (!out.has(chave)) out.set(chave, { metodo, rota, onde: [] });
          out.get(chave).onde.push(onde);
        }
      }
      // montagem dinâmica: literal /api/k/… que não está dentro de uma chamada já lida acima
      const lidas = [...s.matchAll(RX)].map((m) => [m.index, m.index + m[0].length]);
      for (const m of s.matchAll(RX_LIT)) {
        if (lidas.some(([a, b]) => m.index >= a && m.index < b)) continue;
        const linha = s.slice(s.lastIndexOf('\n', m.index) + 1, m.index); if (/^\s*(\/\/|\*)/.test(linha)) continue; // comentário
        const amostra = junta(s, m.index + m[0].length, m[2]).replace(/\$\{[^}]*\}/g, 'amostra').split(/[?&#]/)[0], metodo = LITERAIS[amostra] || 'GET', chave = `${metodo} ${amostra}`;
        if (amostra === '/api/k/' || out.has(chave) || [...out.values()].some((c) => c.rota === amostra)) continue;
        out.set(chave, { metodo, rota: amostra, onde: [`${path.relative(raiz, p)}:${s.slice(0, m.index).split('\n').length} (montagem)`] });
      }
    }
  };
  anda(raiz); return [...out.values()];
}

// Onda 18i (P3-12): o extrator pega concatenação, prefixo em variável, arquivo .js e o método da chamada certa (não a 300 caracteres).
test('18i P3-12: extrator · concatenação, ${BASE}, .js e método pela chamada', () => {
  const d = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'rotas-ext-'));
  fs.writeFileSync(path.join(d, 'a.js'), [
    "fetch('/api/k/' + 'sync/importar', { method: 'POST' });",
    "const BASE = location.origin; fetch(`${BASE}/api/k/o2/fila`);",
    "fetch('/api/k/' + 'h/lista');" + ' '.repeat(10) + "fetch('/api/k/h/outra', { method: 'POST' });",
    "comToken(`${BASE}/api/k/mods/ligar`, { headers: { a: '1' }, method: 'POST' });",
  ].join('\n'));
  const c = chamadasDoFront(d).map((x) => `${x.metodo} ${x.rota}`).sort();
  assert.deepEqual(c, ['GET /api/k/h/lista', 'GET /api/k/o2/fila', 'POST /api/k/h/outra', 'POST /api/k/mods/ligar', 'POST /api/k/sync/importar'].sort());
  fs.rmSync(d, { recursive: true });
});

test('21 · toda chamada dinâmica do front tem valores de ensaio', () => {
  assert.deepEqual(chamadasDoFront().filter((c) => c.semTabela), [], 'cada ação dinâmica precisa ser exercitada, sem exceção de cobertura');
});

test('18g P1-3: toda chamada do front tem rota na ponte, com o método certo (HTTP real)', { timeout: 180e3 }, async () => {
  const chamadas = [...chamadasDoFront(), ...rotasDoServidor()];
  const usadas = new Set();
  for (const c of chamadas) if (EXCECOES[`${c.metodo} ${c.rota}`]) { usadas.add(`${c.metodo} ${c.rota}`); c.semTabela = false; c.excecao = true; }
  assert.deepEqual(Object.keys(EXCECOES).filter((k) => !usadas.has(k)), [], 'exceção sem chamada correspondente: tire da tabela');
  assert.ok(chamadas.some((c) => c.metodo === 'WS'), 'WebSocket entra (como exceção marcada)');
  assert.ok(chamadas.some((c) => c.rota === '/api/k/h/fluxo'), 'EventSource do fluxo da conversa entra');
  assert.ok(chamadas.some((c) => c.rota === '/api/k/reunioes/audio'), '<audio src> entra');
  assert.ok(chamadas.some((c) => c.rota.startsWith('/api/k/imagens/arquivo/')), '<img src> (montagem) entra');
  assert.ok(chamadas.some((c) => c.rota === '/api/k/o2/arquivo/restaurar'), 'rota devolvida pelo servidor (desfazer.rota) entra');
  assert.ok(chamadas.length > 150, `achou só ${chamadas.length} chamadas: o extrator quebrou`);
  const semRota = chamadas.filter((c) => c.semTabela).map((c) => `${c.metodo} ${c.rota}: parte dinâmica sem valores em DINAMICAS (${c.onde[0]})`);
  // Bate cada chamada numa ponte; devolve as que deram 404 "não encontrado" ou 405.
  const confere = async (p, lista) => {
    const faltam = [];
    try {
      for (let i = 0; i < lista.length; i += 12) {
        await Promise.all(lista.slice(i, i + 12).map(async (c) => {
          const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 6000);
          try {
            const r = await fetch(p.B + c.rota, { method: c.metodo, signal: ctl.signal, headers: { 'x-koema-token': p.token, ...(c.metodo === 'POST' ? { 'content-type': 'application/json', origin: p.B } : {}) }, ...(c.metodo === 'POST' ? { body: '{}' } : {}) });
            const d = await r.json().catch(() => null); c.status = r.status;
            if (r.status === 405 || (r.status === 404 && d?.erro === 'não encontrado')) faltam.push(c);
          } catch { c.status = 'sem resposta em 6 s (chegou a um handler)'; } finally { clearTimeout(t); }
        }));
      }
    } finally { await p.fecha(); }
    return faltam;
  };
  const vivas = chamadas.filter((c) => !c.semTabela && !c.excecao);
  let faltam = await confere(await sobe({ ensaio: true }), vivas);
  // Telas do modo portátil (TIME-PORTATIL: abertura, "Criadas por mim", área de trabalho) chamam rotas que a ponte só registra nesse
  // modo (`if (PARTIDA.portatil)`): o que faltou no ensaio é conferido numa ponte portátil, com a casa trocada.
  if (faltam.length) faltam = await confere(await sobe({ amb: { KOEMA_UI_CASA_REAL: '', KOEMA_UI_PORTATIL: '1' } }), faltam);
  for (const c of faltam) semRota.push(`${c.metodo} ${c.rota} → ${c.status} (${c.onde.slice(0, 2).join(', ')})`);
  fs.writeFileSync(path.join(process.env.TMPDIR || os.tmpdir(), 'rotas_front_18g.txt'), chamadas.map((c) => `${c.status}\t${c.metodo} ${c.rota}\t${c.onde.slice(0, 2).join(' ')}`).join('\n') + '\n');
  assert.deepEqual(semRota, [], `${semRota.length} de ${chamadas.length} chamadas do front sem rota:\n${semRota.join('\n')}`);
});
