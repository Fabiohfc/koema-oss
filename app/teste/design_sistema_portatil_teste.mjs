// Sistema de design portátil e tipografia editorial: export/import JSON versionado, fonteTitulos opcional,
// validações de schema/fonte/logo/conflito, retrocompatibilidade com temas antigos e paridade HTML/PPTX.
// Rodar: node --test teste/design_sistema_portatil_teste.mjs
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { sobe } from './_servidor_vivo.mjs';
import { criarCriar } from '../servidor/criar/criar.mjs';
import { renderizar } from '../servidor/design/render.mjs';
import { gerarPptx } from '../servidor/design/pptx.mjs';
import { CORES_PADRAO, TAMANHOS_PADRAO, deckDeTexto } from '../src/v2/criar/formatos.ts';

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
let ponte;
test.before(async () => { ponte = await sobe({ ensaio: true }); fs.mkdirSync(path.join(ponte.base, 'dados', 'Koema-area'), { recursive: true }); });
test.after(async () => { await ponte?.fecha(); });
const ok = (r, msg) => { assert.equal(r.status, 200, `${msg}: ${r.status} ${JSON.stringify(r.dado).slice(0, 300)}`); return r.dado; };
const falha = async (metodo, rota, corpo, statusEsperado, msg) => {
  const r = await ponte.pede(metodo, rota, corpo);
  assert.equal(r.status, statusEsperado, `${msg}: esperado ${statusEsperado}, veio ${r.status} ${JSON.stringify(r.dado).slice(0, 200)}`);
  return r;
};

test('Exportar sistema: JSON portátil versionado com cores, fontes, tamanhos, raio e logo embutido', async () => {
  const criado = ok(await ponte.pede('POST', '/api/k/d/criar/sistema', {
    nome: 'Marca Portátil', cores: { ...CORES_PADRAO, acento: '#123456' }, fonte: 'Inter', fonteTitulos: 'Georgia',
    raio: 10, tamanhos: { titulo: 64, display: 90 }, logo: { base64: PNG },
  }), 'salvar para export');
  const exp = ok(await ponte.pede('GET', `/api/k/d/criar/sistema/exportar?id=${criado.id}`), 'exportar');
  assert.equal(exp.versao, 1);
  assert.equal(exp.nome, 'Marca Portátil');
  assert.equal(exp.fonte, 'Inter');
  assert.equal(exp.fonteTitulos, 'Georgia');
  assert.equal(exp.raio, 10);
  assert.equal(exp.tamanhos.titulo, 64);
  assert.equal(exp.cores.acento, '#123456');
  assert.match(exp.logo, /^data:image\/png;base64,/);
  // sem caminhos absolutos, env ou cofre
  const texto = JSON.stringify(exp);
  assert.ok(!texto.includes('/home') && !texto.includes('KOEMA_') && !texto.includes('process.env'));
});

test('Importar sistema: valida schema, fontes, cores, logo e cria novo id sem sobrescrever', async () => {
  const payload = {
    versao: 1, nome: 'Importada Viva', cores: { ...CORES_PADRAO, acento: '#abcdef' }, fonte: 'Lato',
    fonteTitulos: 'Montserrat', raio: 6, tamanhos: { corpo: 26 }, logo: `data:image/png;base64,${PNG}`,
  };
  const imp = ok(await ponte.pede('POST', '/api/k/d/criar/sistema/importar', payload), 'importar válido');
  assert.equal(imp.id, 'importada-viva');
  const lido = ok(await ponte.pede('GET', `/api/k/d/criar/sistema?id=${imp.id}`), 'ler importado');
  assert.equal(lido.fonte, 'Lato');
  assert.equal(lido.fonteTitulos, 'Montserrat');
  assert.equal(lido.cores.acento, '#abcdef');
  assert.equal(lido.tamanhos.corpo, 26);
  assert.match(lido.logo, /^data:image\/png;base64,/);
  // conflito: mesmo nome/id já existente → 409
  await falha('POST', '/api/k/d/criar/sistema/importar', payload, 409, 'conflito de id/nome');
});

test('Importar: recusas de schema, versão, cor malformada, fonte com injeção, logo inválido e caminho no corpo', async () => {
  const base = { versao: 1, nome: 'X', cores: { ...CORES_PADRAO }, fonte: 'Inter', raio: 8, tamanhos: {} };
  await falha('POST', '/api/k/d/criar/sistema/importar', { ...base, versao: 99 }, 400, 'versão não suportada');
  await falha('POST', '/api/k/d/criar/sistema/importar', { ...base, cores: { ...CORES_PADRAO, acento: 'red' } }, 400, 'cor não hex');
  await falha('POST', '/api/k/d/criar/sistema/importar', { ...base, fonte: 'Inter; url(http://evil)' }, 400, 'fonte com injeção');
  await falha('POST', '/api/k/d/criar/sistema/importar', { ...base, fonteTitulos: 'Arial"; background:url(x)' }, 400, 'fonteTitulos com injeção');
  await falha('POST', '/api/k/d/criar/sistema/importar', { ...base, logo: 'data:text/plain;base64,abc' }, 400, 'logo MIME errado');
  await falha('POST', '/api/k/d/criar/sistema/importar', { ...base, logo: `data:image/png;base64,${Buffer.from('<svg>').toString('base64')}` }, 400, 'logo conteúdo inválido');
  await falha('POST', '/api/k/d/criar/sistema/importar', { ...base, tokens_css: '/etc/passwd' }, 400, 'campo proibido/path');
  await falha('POST', '/api/k/d/criar/sistema/importar', null, 400, 'corpo nulo');
});

test('Tema antigo sem fonteTitulos continua funcionando e usa fonte global em tudo', async () => {
  const antigo = ok(await ponte.pede('POST', '/api/k/d/criar/sistema', {
    nome: 'Antiga Simples', cores: CORES_PADRAO, fonte: 'Roboto', raio: 4, tamanhos: {},
  }), 'tema antigo');
  const lido = ok(await ponte.pede('GET', `/api/k/d/criar/sistema?id=${antigo.id}`), 'ler antigo');
  assert.equal(lido.fonte, 'Roboto');
  assert.equal(lido.fonteTitulos ?? null, null);
  const peca = deckDeTexto('Teste Antigo', antigo.id, 'Título — Corpo');
  const { id: pecaAntigaId } = ok(await ponte.pede('POST', '/api/k/d/criar/deck', { peca }), 'criar deck antigo');
  const html = ok(await ponte.pede('GET', `/api/k/d/html?id=${pecaAntigaId}`, null), 'html antigo').html;
  assert.match(html, /font-family:\s*Roboto/);
  assert.ok(!html.includes('--fonte-titulos'));
});

test('fonteTitulos: HTML aplica fonte distinta apenas em display/titulo/subtitulo; corpo mantém fonte global', async () => {
  const sis = ok(await ponte.pede('POST', '/api/k/d/criar/sistema', {
    nome: 'Editorial', cores: CORES_PADRAO, fonte: 'Inter', fonteTitulos: 'Source Serif 4', raio: 8, tamanhos: { display: 88 },
  }), 'sis editorial');
  const peca = deckDeTexto('Paridade Fonte', sis.id, 'Título Editorial\nCorpo permanece em Inter');
  const { id: pecaId } = ok(await ponte.pede('POST', '/api/k/d/criar/deck', { peca }), 'criar deck editorial');
  const html = ok(await ponte.pede('GET', `/api/k/d/html?id=${pecaId}`, null), 'html editorial').html;
  assert.match(html, /\.t-display\{[^}]*font-family:\s*Source Serif 4/);
  assert.match(html, /\.t-titulo\{[^}]*font-family:\s*Source Serif 4/);
  assert.match(html, /\.t-subtitulo\{[^}]*font-family:\s*Source Serif 4/);
  assert.match(html, /\.t-corpo\{[^}]*font-family:\s*Inter/);
  assert.match(html, /\.t-legenda\{[^}]*font-family:\s*Inter/);
  assert.match(html, /\.t-numero\{[^}]*font-family:\s*Inter/);
});

test('fonteTitulos: PPTX usa typeface distinto nos títulos e mantém mn-lt no corpo', async () => {
  const sis = ok(await ponte.pede('POST', '/api/k/d/criar/sistema', {
    nome: 'PPTX Editorial', cores: CORES_PADRAO, fonte: 'Open Sans', fonteTitulos: 'Playfair Display', raio: 8, tamanhos: {},
  }), 'sis pptx');
  const peca = deckDeTexto('Slide Fontes', sis.id, 'Título Playfair\nCorpo Open Sans');
  const sisLido = ok(await ponte.pede('GET', `/api/k/d/criar/sistema?id=${sis.id}`), 'ler');
  const corMap = Object.fromEntries(Object.keys(CORES_PADRAO).map((k) => [k, CORES_PADRAO[k]]));
  const buf = gerarPptx(peca, ok(await ponte.pede('GET', `/api/k/d/sobre`), 'sobre').sistemas.find((s) => s.id === sis.id) ? { ...sisLido, cor: corMap, tipo: Object.fromEntries(Object.entries(TAMANHOS_PADRAO).map(([k, v]) => [k, { t: v, p: 400, a: 1.4, e: 0, cor: 'texto' }])) } : null);
  assert.ok(buf && buf.length > 0);
  const zip = buf.toString('binary');
  assert.match(zip, /Playfair Display/);
  assert.match(zip, /Open Sans/);
});

test('Export→Import round-trip preserva tokens e logo; sistema importado entra como tema imediato', async () => {
  const original = ok(await ponte.pede('POST', '/api/k/d/criar/sistema', {
    nome: 'Round Trip', cores: { ...CORES_PADRAO, positivo: '#228b22' }, fonte: 'Lato', fonteTitulos: 'Merriweather',
    raio: 14, tamanhos: { subtitulo: 36, numero: 120 }, logo: { base64: PNG },
  }), 'original');
  const exp = ok(await ponte.pede('GET', `/api/k/d/criar/sistema/exportar?id=${original.id}`), 'export rt');
  // renomeia para evitar conflito
  const imp = ok(await ponte.pede('POST', '/api/k/d/criar/sistema/importar', { ...exp, nome: 'Round Trip Copia' }), 'import rt');
  const lido = ok(await ponte.pede('GET', `/api/k/d/criar/sistema?id=${imp.id}`), 'ler rt');
  assert.equal(lido.cores.positivo, '#228b22');
  assert.equal(lido.fonte, 'Lato');
  assert.equal(lido.fonteTitulos, 'Merriweather');
  assert.equal(lido.raio, 14);
  assert.equal(lido.tamanhos.subtitulo, 36);
  assert.match(lido.logo, /^data:image\/png;base64,/);
  // tema disponível imediatamente para decks/lâminas
  const sobre = ok(await ponte.pede('GET', '/api/k/d/sobre'), 'sobre rt');
  assert.ok(sobre.sistemas.some((s) => s.id === imp.id && s.disponivel));
});

test('carregar() resolve fonte_titulos_var e mantém retrocompatibilidade com temas antigos', async () => {
  const { carregar } = await import('../servidor/design/sistemas.mjs');
  const cssComTitulos = ':root {\n  --c-texto: #0f1115;\n  --fonte: Inter;\n  --fonte-titulos: Playfair Display;\n  --raio: 8px;\n}';
  const cssAntigo = ':root {\n  --c-texto: #0f1115;\n  --fonte: Roboto;\n  --raio: 6px;\n}';
  const tokensCor = (await import('../servidor/design/peca.mjs')).TOKENS_COR;
  const corMap = Object.fromEntries(tokensCor.map((t) => [t, '--c-texto']));
  const sisNovo = carregar({ id: 'novo', nome: 'Novo', tokens_css: 'tokens.css', fonte_var: '--fonte', fonte_titulos_var: '--fonte-titulos', raio_var: '--raio', cor: corMap }, { ler: () => cssComTitulos });
  assert.equal(sisNovo.fonte, 'Inter');
  assert.equal(sisNovo.fonteTitulos, 'Playfair Display');
  const sisAntigo = carregar({ id: 'antigo', nome: 'Antigo', tokens_css: 'tokens.css', fonte_var: '--fonte', raio_var: '--raio', cor: corMap }, { ler: () => cssAntigo });
  assert.equal(sisAntigo.fonte, 'Roboto');
  assert.equal(sisAntigo.fonteTitulos ?? null, null);
});
