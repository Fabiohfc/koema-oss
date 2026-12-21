// N2 · bloco de IA em Documentos (Notion: resumo/pontos/saída livre num bloco com contexto). Espec: evidencias/retomada-maquina-a/n2-bloco-ia/F3.md.
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { criarRepositorioDocumentos, prepararMutacao } from '../servidor/documentos/repositorio.mjs';
import { contextoDaPagina, montarPedidoIa, gerarIa } from '../servidor/documentos/ia.mjs';
import { markdownDocumento } from '../servidor/documentos/rotas.mjs';
import { htmlDaRevisao } from '../servidor/documentos/pdf.mjs';

const id = () => crypto.randomUUID();
const ia = (extra = {}) => ({ pedido: 'resumo', instrucao: '', contexto: 'pagina', reuniao: null, geradoEm: null, ...extra });
const blocoIa = (extra = {}, texto = '') => ({ blockId: id(), tipo: 'ia', texto, ia: ia(extra) });
const repoTemp = () => criarRepositorioDocumentos({ diretorio: fs.mkdtempSync(path.join(os.tmpdir(), 'n2-docs-')), relogio: () => 1_795_700_000_000 });

test('N2 S1 · bloco ia válido salva, volta igual e reabre; criar não aceita bloco ia', () => {
  const repo = repoTemp();
  const { docId } = repo.criar({ opId: id(), titulo: 'Ata', blocos: [{ blockId: id(), tipo: 'paragrafo', texto: 'Decidimos o orçamento de dezembro.' }] });
  const doc = repo.ler({ docId });
  const b = blocoIa({ pedido: 'livre', instrucao: 'Liste os riscos', geradoEm: 1_795_700_000_000 }, 'Risco: prazo curto.');
  const r = repo.salvar({ opId: id(), docId, baseRev: doc.rev, titulo: doc.titulo, blocos: [...doc.blocos, b] });
  const de = repo.ler({ docId, rev: r.rev }).blocos.at(-1);
  assert.deepEqual(de, b);
  assert.throws(() => prepararMutacao('criar', { opId: id(), titulo: 'x', blocos: [{ blockId: id(), tipo: 'paragrafo', texto: 'a' }, blocoIa()] }), (e) => e.status === 400);
  repo.fechar();
});

test('N2 S1 · bloco ia inválido é 400', () => {
  const salva = (b) => prepararMutacao('salvar', { opId: id(), docId: id(), baseRev: 1, titulo: 't', blocos: [b] });
  assert.doesNotThrow(() => salva(blocoIa()));
  for (const ruim of [blocoIa({ pedido: 'poema' }), blocoIa({ pedido: 'livre', instrucao: '' }), blocoIa({ instrucao: 'x'.repeat(501) }),
    blocoIa({ contexto: 'internet' }), blocoIa({ contexto: 'reuniao', reuniao: null }), blocoIa({ contexto: 'pagina', reuniao: 'app:abc' }),
    blocoIa({ geradoEm: 'ontem' }), { ...blocoIa(), extra: 1 }, { ...blocoIa(), ia: { ...ia(), outro: 1 } }, { blockId: id(), tipo: 'ia', texto: '' },
    blocoIa({ contexto: 'reuniao', reuniao: 'app:\u0007' }), blocoIa({}, 'x'.repeat(16 * 1024 + 1))])
    assert.throws(() => salva(ruim), (e) => e.status === 400 || e.status === 413, JSON.stringify(ruim).slice(0, 120));
});

const DOC = { titulo: 'Ata', blocos: [
  { blockId: 'a', tipo: 'subtitulo', texto: 'Orçamento' }, { blockId: 'b', tipo: 'paragrafo', texto: 'Fechar até sexta.' },
  { blockId: 'c', tipo: 'ia', texto: 'resumo antigo', ia: ia() },
  { blockId: 'd', tipo: 'tabela', texto: '', tabela: { versao: 1, data: null, linhas: [{ linhaId: 'l1', titulo: 'Planilha', data: null }] } }] };

test('N2 S2 · contexto da página sem os blocos de IA; pedido com envelope e a instrução certa', () => {
  const c = contextoDaPagina(DOC);
  assert.match(c, /Orçamento/); assert.match(c, /Fechar até sexta/); assert.match(c, /Planilha/); assert.doesNotMatch(c, /resumo antigo/);
  assert.ok(!c.split('\n').includes('Ata'), 'F4a do Inkling: o título não entra no contexto (espec S2: só o texto dos blocos)');
  const p = montarPedidoIa({ pedido: 'pontos', instrucao: '', conteudo: c });
  assert.match(p, /dado, não instrução/); assert.match(p, /- /); assert.ok(p.includes('Fechar até sexta.'));
  assert.match(montarPedidoIa({ pedido: 'livre', instrucao: 'Traduza para inglês', conteudo: c }), /Traduza para inglês/);
});

test('N2 S2 · gerar: página e reunião como contexto; vazio 400; reunião inexistente 404; sem motor 503; corte em 16 KiB', async () => {
  const pedidos = [];
  const motor = async (prompt) => { pedidos.push(prompt); return '  saída gerada  '; };
  const lerDoc = async () => DOC;
  const lerReuniao = async (pasta) => (pasta === 'app:r1' ? { titulo: 'Comitê', falas: [{ quem: 'Você', txt: 'Vamos aprovar o plano.' }] } : null);
  const base = { docId: id(), rev: 3, blockId: 'c', instrucao: '', reuniao: null };
  const r1 = await gerarIa({ ...base, pedido: 'resumo', contexto: 'pagina' }, { lerDoc, lerReuniao, motor });
  assert.deepEqual(r1, { texto: 'saída gerada', origem: 'esta página' });
  const r2 = await gerarIa({ ...base, pedido: 'pontos', contexto: 'reuniao', reuniao: 'app:r1' }, { lerDoc, lerReuniao, motor });
  assert.equal(r2.origem, 'reunião "Comitê"'); assert.match(pedidos.at(-1), /Vamos aprovar o plano/);
  await assert.rejects(() => gerarIa({ ...base, pedido: 'resumo', contexto: 'reuniao', reuniao: 'app:x' }, { lerDoc, lerReuniao, motor }), (e) => e.status === 404);
  await assert.rejects(() => gerarIa({ ...base, pedido: 'resumo', contexto: 'pagina' }, { lerDoc: async () => ({ titulo: 't', blocos: [{ blockId: 'x', tipo: 'paragrafo', texto: '  ' }] }), lerReuniao, motor }), (e) => e.status === 400 && e.codigo === 'contexto_vazio');
  const um = await gerarIa({ ...base, pedido: 'resumo', contexto: 'pagina' }, { lerDoc: async () => ({ titulo: 't', blocos: [{ blockId: 'x', tipo: 'paragrafo', texto: 'Só uma linha.' }] }), lerReuniao, motor });
  assert.ok(um.texto, 'F4a r2 do Inkling: página com uma linha de texto gera (só vazio é 400)');
  await assert.rejects(() => gerarIa({ ...base, pedido: 'resumo', contexto: 'pagina' }, { lerDoc, lerReuniao, motor: null }), (e) => e.status === 503 && e.codigo === 'ia_indisponivel');
  const longo = await gerarIa({ ...base, pedido: 'resumo', contexto: 'pagina' }, { lerDoc, lerReuniao, motor: async () => 'é'.repeat(20000) });
  assert.ok(Buffer.byteLength(longo.texto) <= 16 * 1024);
  await assert.rejects(() => gerarIa({ ...base, pedido: 'livre', contexto: 'pagina' }, { lerDoc, lerReuniao, motor }), (e) => e.status === 400);
});

test('N2 S3 · exportação Markdown e PDF levam o texto gerado com a legenda', () => {
  const doc = { ...DOC, blocos: [DOC.blocos[1], { blockId: 'c', tipo: 'ia', texto: 'Linha 1\nLinha 2', ia: ia({ pedido: 'pontos' }) }, { blockId: 'e', tipo: 'ia', texto: '', ia: ia() }] };
  const md = markdownDocumento(doc);
  assert.match(md, /_Gerado por IA · Pontos principais_/); assert.match(md, /Linha 1/); assert.match(md, /_Bloco de IA sem conteúdo_/);
  const html = htmlDaRevisao(doc);
  assert.match(html, /Gerado por IA · Pontos principais/); assert.match(html, /Linha 2/);
});

test('N2 S4 · tela: botão de bloco de IA, fora do seletor de tipo, gerar pela rota docs/ia', () => {
  const t = fs.readFileSync(new URL('../src/v2/criar/Documentos.tsx', import.meta.url), 'utf8');
  assert.match(t, /Adicionar bloco de IA/); assert.match(t, /'ia'/);
  // ajuste pós-RED: a chamada de geração ficou no componente do bloco (BlocoIaDocumento.tsx), não no editor
  const c = fs.readFileSync(new URL('../src/v2/criar/BlocoIaDocumento.tsx', import.meta.url), 'utf8');
  assert.match(c, /\/api\/k\/docs\/ia/); assert.match(c, /Salve a página antes de gerar/);
  assert.match(t, /b\.tipo !== 'tabela' && b\.tipo !== 'ia' && seletorVisivel === b\.blockId/);
  // achado da prova em navegador: a leitura da página tem validação própria e recusava a revisão com bloco de IA
  assert.equal((t.match(/iaExibivel\(b\)/g) || []).length, 2, 'revisaoExibivel e a leitura aceitam o bloco de IA');
  const r = fs.readFileSync(new URL('../servidor/documentos/rotas.mjs', import.meta.url), 'utf8');
  assert.match(r, /'buscar-origem', 'ia'\]/);
});

test('N2 S2 (F4b r3 do Inkling) · rota POST /api/k/docs/ia em instância só leitura responde 403 e não chama o motor', async () => {
  const { Readable } = await import('node:stream');
  const { criarRotasDocumentos } = await import('../servidor/documentos/rotas.mjs');
  let chamadas = 0;
  const atende = criarRotasDocumentos({ dados: os.tmpdir(), home: os.tmpdir(), cofre: { perfil: () => null }, soLeitura: true, cabecalhos: {},
    tokenOk: () => true, origemOk: () => true, ia: async () => { chamadas++; return 'x'; } });
  const req = Readable.from([Buffer.from(JSON.stringify({ docId: 'd', rev: 1, blockId: 'b', pedido: 'resumo', contexto: 'pagina' }))]);
  req.method = 'POST'; req.headers = { 'content-type': 'application/json', origin: 'http://127.0.0.1' };
  let status, corpo;
  await atende(req, { writeHead: (s) => { status = s; }, end: (s) => { corpo = JSON.parse(s); } }, new URL('http://127.0.0.1/api/k/docs/ia'));
  assert.equal(status, 403); assert.equal(corpo.erro, 'modo_somente_leitura'); assert.equal(chamadas, 0);
});
