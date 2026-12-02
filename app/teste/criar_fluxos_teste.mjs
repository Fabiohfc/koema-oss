// Sem portas, build, navegador ou GPU. Exercita o código TS real, o contrato do servidor
// de design em pasta temporária e o HTML React do canvas.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { criarDesign } from '../servidor/design/design.mjs';
import { registrar } from '../servidor/design/rotas.mjs';

const require = createRequire(import.meta.url);
const urlCache = new Map();
function modulo(arquivo) {
 if (urlCache.has(arquivo)) return urlCache.get(arquivo);
 const fonte = fs.readFileSync(new URL(arquivo, import.meta.url), 'utf8');
 let codigo = ts.transpileModule(fonte, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.ReactJSX } }).outputText;
 codigo = codigo.replace(/import ['"][^'"]+\.css['"];?/g, '');
 codigo = codigo.replace(/from ['"]([^'"]+)['"]/g, (_, nome) => {
  const locais = { './ModeloCriar': '../src/v2/criar/ModeloCriar.tsx', './modelo': '../src/v2/criar/modelo.ts', './cliente': '../src/v2/criar/cliente.ts', './CanvasLamina': '../src/v2/criar/CanvasLamina.tsx', './CapturaMonitor': '../src/v2/criar/CapturaMonitor.tsx' };
  const apiSimulada = `export const saida = { de: '', pede: null }; export const comToken = async () => { throw new Error('SSR não deve buscar dados'); }; export const naUrl = (u) => u; export const useRota = () => ({ dado: null, carregando: true, erro: null, denovo() {} });`;
  const resolvido = nome === '../api' ? `data:text/javascript;base64,${Buffer.from(apiSimulada).toString('base64')}` : locais[nome] ? modulo(locais[nome]) : pathToFileURL(require.resolve(nome)).href;
  return `from '${resolvido}'`;
 });
 const url = `data:text/javascript;base64,${Buffer.from(codigo).toString('base64')}`;
 urlCache.set(arquivo, url); return url;
}
const modelo = await import(modulo('../src/v2/criar/modelo.ts'));
const { cliente } = await import(modulo('../src/v2/criar/cliente.ts'));
const { default: CanvasLamina } = await import(modulo('../src/v2/criar/CanvasLamina.tsx'));
const peca = () => ({ formato: 1, tipo: 'lamina', quadro: { largura: 1920, altura: 1080 }, sistema: 'koema', nome: 'Resultado', paginas: [{ id: 'p1', elementos: [
 { id: 'titulo', tipo: 'titulo', caixa: [80, 80, 1200, 120], texto: 'Resultado trimestral' },
 { id: 'grupo', tipo: 'grupo', caixa: [80, 300, 600, 400], elementos: [{ id: 'texto', tipo: 'texto', caixa: [20, 20, 400, 100], texto: 'Dentro do grupo' }] },
] }] });
const opcoes = { sistema: 'koema', para: 'Investidores', mensagem: 'Crescimento', proporcao: '16:9', quantidade: 2 };

test('endereços antigos preservam tipo e id, inclusive codificação e links sem id', () => {
 assert.equal(modelo.destinoAntigo('#/design/resultado%20Q3'), '#/criar/lamina/resultado%20Q3');
 assert.equal(modelo.destinoAntigo('#/imagens/img-1'), '#/criar/imagem/img-1');
 assert.equal(modelo.destinoAntigo('#/design'), '#/criar/lamina');
 assert.equal(modelo.destinoAntigo('#/imagens'), '#/criar/imagem');
 assert.equal(modelo.destinoAntigo('#/conversa/123'), '#/conversa/123');
 assert.deepEqual(modelo.lerEndereco('#/design/resultado%20Q3'), { tipo: 'lamina', id: 'resultado Q3' });
 assert.deepEqual(modelo.lerEndereco('#/criar/imagem/%ZZ'), { tipo: 'imagem', id: null });
 assert.equal(modelo.endereco('imagem', 'a/b ?'), '#/criar/imagem/a%2Fb%20%3F');
});

test('recentes intercala artefatos por data, mantém ids iguais de tipos distintos e não muda a entrada', () => {
 const p = [{ id: 'mesmo-id', nome: '', sistema: 'koema', tipo: 'lamina', criada: '2026-11-13', atualizada_em: '2026-11-15', versoes: 3 }];
 const i = [{ id: 'mesmo-id', pedido: 'Uma floresta', criada: '2026-11-14' }];
 const antes = JSON.stringify([p, i]);
 assert.deepEqual(modelo.recentes(p, i).map((a) => [a.tipo, a.titulo, a.versoes]), [['lamina', 'mesmo-id', 3], ['imagem', 'Uma floresta', 1]]);
 assert.equal(JSON.stringify([p, i]), antes);
 assert.deepEqual(modelo.recentes([], []), []);
});

test('coordenadas do canvas acompanham o quadro real, em 390 e com zoom de 50%', () => {
 for (const largura of [300, 390, 960, 1920]) {
  const altura = largura * 1080 / 1920;
  assert.deepEqual(modelo.pontoNoQuadro(10 + largura / 2, 20 + altura / 2, { left: 10, top: 20, width: largura, height: altura }, peca().quadro), { x: 960, y: 540 });
 }
});

test('edição imutável mantém o grupo e altera somente o filho selecionado', () => {
 const original = peca(), antes = structuredClone(original);
 const filho = modelo.elementos(original).find((s) => s.elemento.id === 'texto');
 const nova = modelo.editar(original, filho, { texto: 'Novo texto', caixa: [40, 30, 400, 100] });
 assert.deepEqual(original, antes);
 assert.equal(nova.paginas[0].elementos[0].texto, 'Resultado trimestral');
 assert.equal(nova.paginas[0].elementos[1].elementos[0].texto, 'Novo texto');
 assert.deepEqual(nova.paginas[0].elementos[1].caixa, [80, 300, 600, 400]);
});

test('fila reconhece estados terminais e o progresso estruturado do motor real', () => {
 assert.equal(modelo.ocupado({ estado: 'na_fila' }), true);
 assert.equal(modelo.ocupado({ estado: 'gerando' }), true);
 for (const estado of ['pronto', 'falhou', 'cancelado']) assert.equal(modelo.ocupado({ estado }), false);
 assert.equal(modelo.progresso({ progresso: { imagem: 2, de: 3, passo: 10, passos: 20 } }), 'Imagem 2 de 3 · passo 10 de 20');
 assert.equal(modelo.progresso({ progresso: .5 }), '50%');
 assert.equal(modelo.progresso({ motivo: 'Aguardando a placa' }), 'Aguardando a placa');
});

test('cliente de imagens usa apenas as rotas existentes, seleção explícita e geração local', async () => {
 const chamadas = [];
 const api = cliente(async (url, init) => {
  chamadas.push({ url, init });
  if (url.includes('biblioteca')) return Response.json({ itens: [{ id: 'imagem-1', pedido: 'Uma árvore', criada: '2026-11-15' }], pagina: 2, paginas: 3 });
  if (url.endsWith('gerar')) return Response.json({ trabalho: 'job-1' });
  return Response.json({ feito: 'cancelado' });
 });
 assert.deepEqual(await api.gerar('imagem', 'Uma árvore', opcoes), { trabalho: 'job-1' });
 assert.equal(chamadas[0].url, '/api/k/imagens/gerar');
 assert.deepEqual(JSON.parse(chamadas[0].init.body), { pedido: 'Uma árvore', proporcao: '16:9', quantidade: 2, onde: 'local' });
 const b = await api.biblioteca(2);
 assert.equal(b.itens[0].id, 'imagem-1'); assert.equal(b.paginas, 3);
 assert.equal(chamadas[1].url, '/api/k/imagens/biblioteca?pagina=2&por=24');
 await api.enviar('imagens/cancelar', { trabalho: 'job-1' });
 assert.deepEqual(JSON.parse(chamadas[2].init.body), { trabalho: 'job-1' });
});

test('cliente propaga a recusa do backend e a explicação do validador', async () => {
 const falha = cliente(async () => Response.json({ erro: 'modelo indisponível' }, { status: 503 }));
 await assert.rejects(falha.gerar('lamina', 'Teste', opcoes), /modelo indisponível/);
 const invalido = cliente(async () => Response.json({ erro: 'inválido', erros: [{ mensagem: 'Elemento fora do quadro' }] }, { status: 422 }));
 await assert.rejects(invalido.salvar('p', 1, peca()), /Elemento fora do quadro/);
});

test('Onda16: edição envia o modelo escolhido, mantendo seleção do elemento', async () => {
 const chamadas = [], api = cliente(async (_url, init) => { chamadas.push(JSON.parse(init.body)); return Response.json({ versao: 2 }); });
 await api.pedir('p', 'Mude o título', 'titulo', 'nuvem');
 assert.deepEqual(chamadas[0], { id: 'p', texto: 'Mude o título', elemento: 'titulo', modelo: 'nuvem' });
 await api.pedir('p', 'Mude o título', undefined, 'local');
 assert.deepEqual(chamadas[1], { id: 'p', texto: 'Mude o título', modelo: 'local' });
});

test('fluxo real do contrato Design: gerar → ler → editar → salvar → diferença → exportar uma versão antiga', async () => {
 const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'criar-design-'));
 try {
  const chamadasModelo = [], exportados = [];
  const d = criarDesign({ raiz, env: {}, modelos: { local: async (c) => { chamadasModelo.push(c); return peca(); } },
   exportador: { disponivel: () => ({ png: { ok: true }, pdf: { ok: true } }), png: async (html, arquivo) => { exportados.push({ html, arquivo }); return { arquivo, bytes: 12 }; } } });
  const rotas = new Map(); registrar({ leitura: (url, fn) => rotas.set(`GET ${url}`, fn), escrita: (url, fn) => rotas.set(`POST ${url}`, fn) }, d);
  const api = cliente(async (url, init) => {
   const u = new URL(url, 'http://teste.local'), metodo = init?.method || 'GET';
   const fn = rotas.get(`${metodo} ${u.pathname}`); assert.ok(fn, `rota existe: ${metodo} ${url}`);
   try { return Response.json(await fn(metodo === 'GET' ? u.searchParams : JSON.parse(init.body))); }
   catch (e) { return Response.json({ erro: e.message }, { status: e.status || 500 }); }
  });
  const gerada = await api.gerar('lamina', 'Resultados do trimestre', opcoes);
  assert.equal(chamadasModelo[0].brief.para_quem, 'Investidores');
  const id = encodeURIComponent(gerada.id);
  const lista = await api.ler('d/pecas'); assert.equal(lista.length, 1);
  const aberta = await api.ler(`d/peca?id=${id}`); assert.equal(aberta.versao_aberta, 1);
  const selecionada = modelo.elementos(aberta.peca)[0];
  const nova = modelo.editar(aberta.peca, selecionada, { texto: 'Resultado revisado' });
  const salva = await api.salvar(gerada.id, 1, nova); assert.equal(salva.versao, 2);
  await assert.rejects(api.salvar(gerada.id, 1, nova), /versão 2/);
  const versoes = await api.ler(`d/versoes?id=${id}`); assert.deepEqual(versoes.map((v) => v.n), [1, 2]);
  const diff = await api.ler(`d/diferenca?id=${id}&a=1&b=2`); assert.equal(diff.alterados[0].id, 'titulo');
  const r = await api.exportar(gerada.id, 1, 'png'); assert.ok(r.arquivo.endsWith('-v0001.png'));
  assert.match(exportados[0].html, /Resultado trimestral/); assert.doesNotMatch(exportados[0].html, /Resultado revisado/);
 } finally { fs.rmSync(raiz, { recursive: true, force: true }); }
});

test('pedido sobre elemento envia seu id, sem ampliar o escopo para toda a peça', async () => {
 let corpo;
 const api = cliente(async (_url, init) => { corpo = JSON.parse(init.body); return Response.json({ versao: 2, peca: peca() }); });
 await api.pedir('p1', 'Título mais curto', 'titulo'); assert.deepEqual(corpo, { id: 'p1', texto: 'Título mais curto', elemento: 'titulo' });
 await api.pedir('p1', 'Mude o layout'); assert.equal('elemento' in corpo, false);
});

test('canvas React mantém iframe isolado, seleção por teclado e os filhos em coordenadas absolutas', () => {
 const p = peca(), s = modelo.elementos(p).find((a) => a.elemento.id === 'texto');
 const html = renderToStaticMarkup(React.createElement(CanvasLamina, { peca: p, html: '<h1>Teste</h1>', escala: 'auto', selecao: s, selecionar: () => {}, alterar: () => {} }));
 assert.match(html, /sandbox=""/); assert.match(html, /tabindex="-1"/);
 assert.match(html, /aria-label="Selecionar texto: Dentro do grupo"/); assert.match(html, /aria-pressed="true"/);
 // Filho x=20 + grupo x=80 => 100/1920 * 100; y=20 + 300.
 assert.match(html, /left:5\.208333333333334%/); assert.match(html, /top:29\.629629629629626%/);
 assert.match(html, /Alt para redimensionar/);
});

test('navegação tem um Criar e mantém os dois aliases antigos', async () => {
 const { NAV, itemDoSlug } = await import(modulo('../src/nav.ts'));
 assert.equal(NAV.filter((i) => i.slug === 'criar').length, 1);
 assert.equal(NAV.some((i) => i.slug === 'design' || i.slug === 'imagens'), false);
 assert.equal(itemDoSlug('design').slug, 'criar'); assert.equal(itemDoSlug('imagens').slug, 'criar');
});

test('estilos respeitam tokens, telas estreitas e movimento reduzido', () => {
 const css = fs.readFileSync(new URL('../src/v2/criar/criar.css', import.meta.url), 'utf8');
 assert.doesNotMatch(css, /#[a-f\d]{3,8}\b/i);
 assert.doesNotMatch(css, /transition\s*:\s*all/);
 assert.match(css, /prefers-reduced-motion: reduce/); assert.match(css, /max-width: 767px/);
 const animacao = css.match(/@keyframes criar-pulso[^\n]+/)[0];
 assert.doesNotMatch(animacao, /width|height|margin|padding|left|top/);
});

const { default: Criar } = await import(modulo('../src/v2/criar/Criar.tsx'));
test('editor Criar preserva conversa, compositor e painel de artefato durante o carregamento', () => {
 const html = renderToStaticMarkup(React.createElement(Criar, { rota: '#/criar/lamina' }));
 assert.match(html, /aria-label="Conversa da criação"/);
 assert.match(html, /aria-label="Tipo de artefato"/);
 assert.match(html, /Carregando suas criações/);
 assert.match(html, /aria-label="Criar peça" disabled/);
 assert.match(html, /Resumo do pedido e sistema de design/);
 assert.doesNotMatch(html, /Nenhuma peça criada ainda/);
});
test('link de imagem abre a superfície correta e espera o artefato sem mostrar falso erro', () => {
 const html = renderToStaticMarkup(React.createElement(Criar, { rota: '#/criar/imagem/img-123' }));
 assert.match(html, /Opções da imagem/);
 assert.match(html, /Abrindo seu artefato/);
 assert.doesNotMatch(html, /Não foi possível abrir a lâmina/);
 assert.match(html, /href="\/api\/k\/imagens\/arquivo\/img-123"/);
});


test('Onda19a: entrada Criar tem o guia no topo e os seis formatos abertos, sem "em breve"', () => {
 const html = renderToStaticMarkup(React.createElement(Criar, { rota: '#/criar' }));
 assert.match(html, /O que vamos criar hoje\?/);
 // O guia (avatar conversando) ocupa o lugar da antiga caixa de pedido
 assert.match(html, /class="criar-guia"/);
 // Pedido do dono (17/11): os seis formatos são módulos de verdade, cada um com seu link
 for (const f of ['lamina', 'deck', 'imagem', 'sistema', 'quadro', 'animacao']) assert.match(html, new RegExp(`href="#/criar/${f}"`));
 for (const t of ['Lâmina', 'Deck', 'Imagem', 'Design system', 'Quadro', 'Animação']) assert.ok(html.includes(t));
 assert.doesNotMatch(html, /em breve/i);
 assert.doesNotMatch(html, /aria-label="Conversa da criação"/);
});
test('Onda16: busca normaliza acentos e filtros só compartilham metadados explícitos', () => {
 const a = { id: '1', tipo: 'lamina', titulo: 'Receita e animação', data: '2026-11-16', versoes: 1 };
 const b = { ...a, id: '2', titulo: 'Apresentação', compartilhado: true };
 const itens = [a, b], antes = JSON.stringify(itens);
 assert.deepEqual(modelo.filtrarProjetos(itens, ' ANIMACAO ', 'Todos'), [a]);
 assert.deepEqual(modelo.filtrarProjetos(itens, '', 'Compartilhados'), [b]);
 assert.deepEqual(modelo.filtrarProjetos(itens, '', 'Seus'), [a]);
 assert.deepEqual(modelo.filtrarProjetos(itens, 'ausente', 'Todos'), []);
 assert.equal(JSON.stringify(itens), antes);
 assert.deepEqual(modelo.filtrarProjetos([], '', 'Compartilhados'), []);
 assert.equal(modelo.recentes([{ ...a, criada: a.data, compartilhado: true }], [])[0].compartilhado, true);
});
