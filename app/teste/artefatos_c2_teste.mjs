// C2 · tipos prontos de artefato (página, documento editável, slides, dashboard, quadro): cada tipo é um MODELO que recebe o conteúdo e devolve uma página autocontida.
// Conteúdo é DADO: sempre escapado, com limites. Rodar: node --test teste/artefatos_c2_teste.mjs
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { criarArtefatos } from '../servidor/artefatos/artefatos.mjs';
import { TIPOS, renderizar } from '../servidor/artefatos/modelos.mjs';
import { registrar, P } from '../servidor/artefatos/rotas.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'artefatos-c2-'));
const status = async (fn) => { try { await fn(); return 200; } catch (e) { return e.status ?? 500; } };
const ATAQUE = '<script>alert(1)</script>"onload="x()';
const sem_externo = (h) => assert.ok(!/(src|href|action)\s*=\s*["']?(https?:)?\/\//i.test(h) && !/@import|url\(\s*["']?https?:/i.test(h), 'a página não pode puxar nada de fora');

test('os 5 tipos existem, cada um com nome, descrição e um EXEMPLO que renderiza', () => {
  assert.deepEqual(Object.keys(TIPOS).sort(), ['dashboard', 'documento', 'pagina', 'quadro', 'slides']);
  for (const [t, d] of Object.entries(TIPOS)) { assert.ok(d.nome && d.descricao, t); const h = renderizar(t, d.exemplo); assert.ok(h.length > 50, t); if (t !== 'pagina') { assert.match(h, /<html lang="pt-BR">/); assert.match(h, /prefers-color-scheme/); sem_externo(h); } }
});
test('documento: título, seções e parágrafos, EDITÁVEL na própria página', () => {
  const h = renderizar('documento', { titulo: 'Ata da reunião', secoes: [{ titulo: 'Decisões', paragrafos: ['Fechar o orçamento.', 'Revisar o contrato.'] }, { titulo: 'Próximos passos', paragrafos: ['Enviar na sexta.'] }] });
  assert.match(h, /<h1[^>]*>Ata da reunião<\/h1>/); assert.equal((h.match(/<h2[ >]/g) || []).length, 2); assert.equal((h.match(/<p[ >]/g) || []).length, 3); assert.match(h, /contenteditable="true"/); assert.match(h, /<title>Ata da reunião<\/title>/);
});
test('slides: um <section> por slide, contador "n / N", botões com rótulo e navegação por teclado', () => {
  const h = renderizar('slides', { titulo: 'Plano', slides: [{ titulo: 'Abertura', pontos: ['a', 'b'] }, { titulo: 'Meio', pontos: ['c'], nota: 'falar devagar' }, { titulo: 'Fim', pontos: [] }] });
  assert.equal((h.match(/<section[ >]/g) || []).length, 3); assert.match(h, /1 \/ 3/); assert.match(h, /aria-label="Slide anterior"/); assert.match(h, /aria-label="Próximo slide"/); assert.match(h, /ArrowRight/); assert.match(h, /falar devagar/);
});
test('dashboard: cartões de indicador, barras proporcionais ao maior valor e tabela opcional', () => {
  const h = renderizar('dashboard', { titulo: 'Vendas', kpis: [{ rotulo: 'Receita', valor: 'R$ 10 mi', delta: '+4%' }, { rotulo: 'Pedidos', valor: '320' }], series: [{ rotulo: 'Jan', valor: 50 }, { rotulo: 'Fev', valor: 100 }], tabela: { colunas: ['Região', 'Total'], linhas: [['Sul', '10'], ['Norte', '20']] } });
  assert.equal((h.match(/<div data-kpi/g) || []).length, 2); assert.match(h, /\+4%/); assert.match(h, /data-barra[^>]*style="[^"]*width:\s*50%/); assert.match(h, /data-barra[^>]*style="[^"]*width:\s*100%/); assert.equal((h.match(/<tr[ >]/g) || []).length, 3);
});
test('quadro: colunas com cartões', () => {
  const h = renderizar('quadro', { titulo: 'Sprint', colunas: [{ titulo: 'A fazer', cartoes: [{ texto: 'um' }, { texto: 'dois' }] }, { titulo: 'Feito', cartoes: [{ texto: 'três' }] }] });
  assert.equal((h.match(/<section data-coluna/g) || []).length, 2); assert.equal((h.match(/<div data-cartao/g) || []).length, 3); assert.match(h, /A fazer/);
});
test('conteúdo é DADO: HTML/atributo malicioso em QUALQUER campo vira texto escapado', () => {
  const casos = { documento: { titulo: ATAQUE, secoes: [{ titulo: ATAQUE, paragrafos: [ATAQUE] }] }, slides: { titulo: ATAQUE, slides: [{ titulo: ATAQUE, pontos: [ATAQUE], nota: ATAQUE }] },
    dashboard: { titulo: ATAQUE, kpis: [{ rotulo: ATAQUE, valor: ATAQUE, delta: ATAQUE }], series: [{ rotulo: ATAQUE, valor: 3 }], tabela: { colunas: [ATAQUE], linhas: [[ATAQUE]] } }, quadro: { titulo: ATAQUE, colunas: [{ titulo: ATAQUE, cartoes: [{ texto: ATAQUE }] }] } };
  for (const [t, c] of Object.entries(casos)) { const h = renderizar(t, c); assert.ok(!h.includes('<script>alert(1)</script>'), `${t}: script do conteúdo saiu cru`); assert.ok(!h.includes('"onload="x()'), `${t}: aspas do atributo saíram cruas`); assert.match(h, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/, t); assert.ok(!/<title>[^<]*<(?!\/title>)/.test(h), `${t}: <title> com marcação`); }
});
test('validação: tipo desconhecido, conteúdo ausente ou torto, limites e números inválidos dão 400', async () => {
  const r = (t, c) => status(() => renderizar(t, c)), s = (n, f) => Array.from({ length: n }, f);
  assert.equal(await r('inexistente', {}), 400); assert.equal(await r('slides', null), 400); assert.equal(await r('slides', 'texto'), 400); assert.equal(await r('slides', []), 400);
  assert.equal(await r('slides', { titulo: 'x', slides: [] }), 400, 'sem slides'); assert.equal(await r('slides', { titulo: 'x', slides: s(61, () => ({ titulo: 's', pontos: [] })) }), 400, 'slides demais');
  assert.equal(await r('slides', { titulo: 'x', slides: [{ titulo: 's', pontos: s(21, () => 'p') }] }), 400, 'pontos demais'); assert.equal(await r('documento', { titulo: 'x'.repeat(2001), secoes: [] }), 400, 'texto longo');
  assert.equal(await r('dashboard', { titulo: 'x', kpis: s(13, () => ({ rotulo: 'a', valor: '1' })) }), 400); assert.equal(await r('dashboard', { titulo: 'x', series: [{ rotulo: 'a', valor: 'abc' }] }), 400); assert.equal(await r('dashboard', { titulo: 'x', series: [{ rotulo: 'a', valor: Infinity }] }), 400);
  assert.equal(await r('quadro', { titulo: 'x', colunas: s(13, () => ({ titulo: 'c', cartoes: [] })) }), 400); assert.equal(await r('quadro', { titulo: 'x', colunas: s(5, () => ({ titulo: 'c', cartoes: s(41, () => ({ texto: 't' })) })) }), 400, 'cartões demais');
  assert.equal(await r('documento', { titulo: '', secoes: [] }), 400, 'sem título');
});
test('página: o tipo "pagina" é o HTML da conversa como está', async () => {
  assert.equal(renderizar('pagina', { html: '<p>oi</p>' }), '<p>oi</p>'); assert.equal(await status(() => renderizar('pagina', {})), 400);
});
test('publicar com tipo+conteudo gera o artefato; listar mostra o tipo; republicar versiona no mesmo endereço', async () => {
  const a = criarArtefatos({ raiz: tmp() });
  const r = a.publicar({ tipo: 'slides', nome: 'Deck', conteudo: { titulo: 'Deck', slides: [{ titulo: 'Um', pontos: ['a'] }] } });
  assert.equal(r.versao, 1); assert.equal(r.tipo, 'slides'); assert.match(a.ler(r.id).html, /<section/); assert.equal(a.listar().find((i) => i.id === r.id).tipo, 'slides');
  const r2 = a.publicar({ id: r.id, tipo: 'slides', conteudo: { titulo: 'Deck', slides: [{ titulo: 'Um', pontos: ['a'] }, { titulo: 'Dois', pontos: ['b'] }] } });
  assert.equal(r2.versao, 2); assert.equal(r2.url_estavel, r.url_estavel); assert.match(a.ler(r.id).html, /1 \/ 2/);
  assert.equal(await status(() => a.publicar({ id: r.id, tipo: 'quadro', conteudo: { titulo: 'x', colunas: [{ titulo: 'c', cartoes: [] }] } })), 400, 'não troca o tipo de um artefato existente (conteúdo VÁLIDO: só a troca pode causar o 400)');
  assert.equal(await status(() => a.publicar({ id: r.id, html: '<p>cru</p>' })), 400, 'HTML cru não substitui um artefato tipado'); assert.equal(a.listar().find((i) => i.id === r.id).versao, 2, 'nada foi gravado');
  const p = a.publicar({ nome: 'solta', html: '<p>x</p>' }); assert.equal(p.tipo, 'pagina'); assert.equal(a.listar().find((i) => i.id === p.id).tipo, 'pagina');
});
test('publicar: html E tipo (≠ pagina) juntos são ambíguos (400); tipo sem conteúdo (400); tipo desconhecido (400); nada é gravado', async () => {
  const raiz = tmp(), a = criarArtefatos({ raiz });
  assert.equal(await status(() => a.publicar({ tipo: 'documento', html: '<p>x</p>', conteudo: { titulo: 't', secoes: [] } })), 400); assert.equal(await status(() => a.publicar({ tipo: 'documento', nome: 'x' })), 400);
  assert.equal(await status(() => a.publicar({ tipo: 'foguete', conteudo: {} })), 400); assert.equal(a.listar().length, 0);
});
test('tipos(): lista os 5 com exemplo; rota de leitura /tipos registrada; publicar repassa tipo e conteudo', async () => {
  const a = criarArtefatos({ raiz: tmp() }); assert.deepEqual(a.tipos().map((t) => t.tipo).sort(), ['dashboard', 'documento', 'pagina', 'quadro', 'slides']); assert.ok(a.tipos().every((t) => t.exemplo && t.nome));
  const lei = [], esc = {}, falso = { ...a, publicar: (x) => { esc.arg = x; return { id: 'x-1', versao: 1, url_estavel: '/p/x-1' }; } };
  registrar({ leitura: (p, f) => lei.push([p, f]), escrita: (p, f) => { esc[p] = f; } }, falso, { tokenSessao: () => 't' });
  assert.ok(lei.some(([p]) => p === `${P}/tipos`)); await esc[`${P}/publicar`]({ tipo: 'quadro', conteudo: { titulo: 'q' }, nome: 'n' }); assert.equal(esc.arg.tipo, 'quadro'); assert.deepEqual(esc.arg.conteudo, { titulo: 'q' });
});
