// Onda 19a · Criar: guia do topo + os 4 módulos (Deck, Design system, Quadro, Animação). Cada módulo: criar, salvar, reabrir, exportar.
// A lógica de tela é a MESMA que o app usa (src/v2/criar/guia.ts e formatos.ts, tipos tirados pelo node); o servidor é a ponte de
// verdade em ensaio (teste/_servidor_vivo.mjs: casa e dados isolados, motor desligado). Rodar: node --test teste/onda19a_criar_teste.mjs
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { stripTypeScriptTypes } from 'node:module';
import { sobe } from './_servidor_vivo.mjs';
import { criarCriar } from '../servidor/criar/criar.mjs';
import { confere, criarIntencaoCriar } from '../servidor/criar/intencao.mjs';
import { Recusa } from '../servidor/onda2/comum.mjs';

const ts = async (rel) => import('data:text/javascript;base64,' + Buffer.from(stripTypeScriptTypes(fs.readFileSync(new URL(rel, import.meta.url), 'utf8'))).toString('base64'));
const guia = await ts('../src/v2/criar/guia.ts'), F = await ts('../src/v2/criar/formatos.ts');
// PNG 1×1 transparente (o logo e o PNG do quadro só precisam passar na assinatura)
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

let ponte;
// a pasta de cima (Koema-area) quem cria é o dono, como nas lâminas (design.mjs, estado); o teste faz o papel dele
test.before(async () => { ponte = await sobe({ ensaio: true }); fs.mkdirSync(path.join(ponte.base, 'dados', 'Koema-area'), { recursive: true }); });
test.after(async () => { await ponte?.fecha(); });
const ok = (r, msg) => { assert.equal(r.status, 200, `${msg}: ${r.status} ${JSON.stringify(r.dado).slice(0, 300)}`); return r.dado; };

test('guia: frase completa vira sugestão sem pergunta; vaga pergunta formato e depois público; nada roda antes do Confirmar', async () => {
  const r = guia.novoRascunho('quero um deck sobre resultados do 3º trimestre para a diretoria');
  assert.deepEqual([r.formato, r.para, r.assunto], ['deck', 'diretoria', 'resultados do 3º trimestre']);
  const c = guia.proximo(r);
  assert.equal(c.perguntas, undefined);
  assert.equal(c.escopo.intencao, 'deck'); assert.match(c.resumo, /Confirme/);
  // vaga: formato primeiro, depois público, e o fim é um escopo (a tela só navega no clique em Confirmar)
  let v = guia.novoRascunho('algo bonito sobre a safra');
  assert.equal(guia.proximo(v).perguntas[0].id, 'formato');
  v = guia.responder(v, 'formato', 'animacao');
  assert.equal(guia.proximo(v).perguntas[0].id, 'para');
  v = guia.responder(v, 'para', 'cliente');
  assert.equal(guia.proximo(v).escopo.ateOnde, 'cliente');
  // marca e quadro não perguntam público; ambíguo lista os candidatos primeiro
  assert.equal(guia.proximo(guia.novoRascunho('cria a paleta da marca Aurora')).escopo.intencao, 'sistema');
  const amb = guia.proximo(guia.novoRascunho('uma imagem animada'));
  assert.deepEqual(amb.perguntas[0].opcoes.slice(0, 2).map((o) => o.id), ['animacao', 'imagem']);
  // resposta do motor por cima das regras
  assert.equal(guia.comModelo(guia.novoRascunho('xyz'), { formato: 'quadro', para: null, assunto: 'ideias' }).formato, 'quadro');
  // ponte: motor desligado (KOEMA_UI_SEM_GPU=1) = regras na hora
  assert.equal(ok(await ponte.pede('POST', '/api/k/d/criar/intencao', { texto: 'um deck' }), 'intencao').fonte, 'regras');
  // motor ligado (simulado): saída conferida; fora da lista = regras
  const motor = (conteudo) => criarIntencaoCriar({ llm: 'http://127.0.0.1:9', fetchFn: async (u) => ({ ok: true, json: async () => (u.endsWith('/running') ? { running: [{ state: 'ready', model: 'm' }] } : { choices: [{ message: { content: conteudo } }] }) }) });
  assert.deepEqual(await motor('{"formato":"deck","para":"cliente","assunto":"safra"}')({ texto: 'x' }), { fonte: 'modelo', modelo: 'm', formato: 'deck', para: 'cliente', assunto: 'safra' });
  assert.equal((await motor('{"formato":"video","para":null,"assunto":"a"}')({ texto: 'x' })).fonte, 'regras');
  assert.equal(confere('{"formato":"deck","para":"chefe","assunto":"a"}'), null);
});

test('Deck: criar slides por regra, reabrir, reordenar, gerar slide pelo gerador de lâminas, exportar PDF', async () => {
  const roteiroLongo = Array.from({ length: 96 }, (_, i) => 'Página ' + (i + 1)).join('\n');
  assert.equal(F.deckDeTexto('Congresso', 'koema', roteiroLongo).paginas.length, 96);
  assert.throws(() => F.deckDeTexto('Congresso', 'koema', roteiroLongo + '\nÚltima'), /97 slides.*96/);
  const peca = F.deckDeTexto('Resultados 3T', 'koema', 'Abertura — Por que estamos aqui\nNúmeros — Receita cresceu 12%\n- Margem subiu 2 p.p.\nPróximos passos');
  assert.equal(peca.paginas.length, 3); assert.match(peca.paginas[1].elementos.find((e) => e.id.endsWith('-tx')).texto, /- Margem/);
  const { id } = ok(await ponte.pede('POST', '/api/k/d/criar/deck', { peca }), 'criar deck');
  const lista = ok(await ponte.pede('GET', '/api/k/d/pecas'), 'pecas');
  assert.equal((Array.isArray(lista) ? lista : lista.pecas).find((p) => p.id === id).tipo, 'deck');
  const aberto = ok(await ponte.pede('GET', `/api/k/d/peca?id=${id}`), 'reabrir');
  assert.equal(aberto.peca.paginas.length, 3);
  const ids = aberto.peca.paginas.map((p) => p.id), html = ok(await ponte.pede('GET', `/api/k/d/html?id=${id}`), 'html').html;
  assert.match(F.soUmaPagina(html, ids[1]), new RegExp(`#${ids[1]}\\{display:block`));
  // reordena e salva (nova versão)
  const v2 = ok(await ponte.pede('POST', '/api/k/d/salvar', { id, base: 1, peca: { ...aberto.peca, paginas: F.moverSlide(aberto.peca.paginas, 0, 1) }, origem: 'edicao' }), 'reordenar');
  assert.equal(v2.versao, 2);
  assert.deepEqual(ok(await ponte.pede('GET', `/api/k/d/peca?id=${id}`), 'reabrir 2').peca.paginas.map((p) => p.id), [ids[1], ids[0], ids[2]]);
  // slide pelo gerador de lâminas (modelo simulado do ensaio), com ids trocados para não colidir
  const g = ok(await ponte.pede('POST', '/api/k/d/gerar', { pedido: 'gráfico da receita', modelo: 'local', brief: { tipo: 'lamina', sistema: 'koema' } }), 'gerar lâmina');
  const lam = ok(await ponte.pede('GET', `/api/k/d/peca?id=${g.id}`), 'ler lâmina').peca;
  const atual = ok(await ponte.pede('GET', `/api/k/d/peca?id=${id}`), 'v2').peca;
  const v3 = ok(await ponte.pede('POST', '/api/k/d/salvar', { id, base: 2, peca: { ...atual, paginas: [...atual.paginas, F.importarPagina(lam.paginas[0], F.novoIdSlide())] }, origem: 'edicao' }), 'slide gerado');
  assert.equal(v3.versao, 3);
  // edita texto do slide de molde
  const p0 = F.editarSlide(atual.paginas[0], 'Números revisados', '');
  assert.equal(F.textosDoSlide(p0).titulo, 'Números revisados'); assert.equal(F.textosDoSlide(p0).texto, '');
  const pdf = ok(await ponte.pede('POST', '/api/k/d/exportar', { id, versao: 3, formato: 'pdf' }), 'exportar');
  assert.ok(fs.existsSync(pdf.arquivo) && fs.readFileSync(pdf.arquivo).subarray(0, 4).toString() === '%PDF');
  // conferência barra deck inválido (lâmina disfarçada / slide demais)
  assert.equal((await ponte.pede('POST', '/api/k/d/criar/deck', { peca: { ...peca, tipo: 'lamina' } })).status, 400);
  assert.equal((await ponte.pede('POST', '/api/k/d/criar/deck', { peca: { ...peca, paginas: Array.from({ length: 97 }, (_x, i) => F.slideDeTexto(`z${i}`, 'D', `S${i}`)) } })).status, 422);
});

test('Design system: salvar com logo, virar tema de lâmina/deck, reabrir, editar', async () => {
  const s = ok(await ponte.pede('POST', '/api/k/d/criar/sistema', { nome: 'Marca Teste', cores: { ...F.CORES_PADRAO, acento: '#1a7f37' }, fonte: 'Noto Sans', raio: 12, tamanhos: { titulo: 60 }, logo: { base64: PNG } }), 'salvar sistema');
  assert.equal(s.id, 'marca-teste');
  const sobre = ok(await ponte.pede('GET', '/api/k/d/sobre'), 'sobre');
  assert.equal(sobre.sistemas.find((x) => x.id === 'marca-teste')?.disponivel, true, 'o Design lê o sistema novo');
  // o tema vale no render da peça
  const peca = F.deckDeTexto('Com tema', 'marca-teste', 'Um — dois');
  const { id } = ok(await ponte.pede('POST', '/api/k/d/criar/deck', { peca }), 'deck com tema');
  assert.match(ok(await ponte.pede('GET', `/api/k/d/html?id=${id}`), 'html').html, /#1a7f37/);
  const lido = ok(await ponte.pede('GET', '/api/k/d/criar/sistema?id=marca-teste'), 'reabrir');
  assert.equal(lido.cores.acento, '#1a7f37'); assert.equal(lido.tamanhos.titulo, 60); assert.match(lido.logo, /^data:image\/png;base64,/);
  ok(await ponte.pede('POST', '/api/k/d/criar/sistema', { id: 'marca-teste', nome: 'Marca Teste', cores: lido.cores, fonte: 'Inter', raio: 4, tamanhos: {}, logo: null }), 'editar');
  const de2 = ok(await ponte.pede('GET', '/api/k/d/criar/sistema?id=marca-teste'), 'reabrir 2');
  assert.equal(de2.raio, 4); assert.equal(de2.logo, null);
  assert.ok(ok(await ponte.pede('GET', '/api/k/d/criar/projetos'), 'projetos').projetos.some((p) => p.id === 'marca-teste' && p.tipo === 'sistema'));
  // recusas: cor não hex, logo que não é imagem, sobrescrever o sistema do app
  assert.equal((await ponte.pede('POST', '/api/k/d/criar/sistema', { nome: 'X', cores: { acento: 'red' } })).status, 400);
  assert.equal((await ponte.pede('POST', '/api/k/d/criar/sistema', { nome: 'X', logo: { base64: Buffer.from('<svg onload=1>').toString('base64') } })).status, 400);
  assert.equal((await ponte.pede('POST', '/api/k/d/criar/sistema', { id: 'koema', nome: 'X' })).status, 400);
  assert.notEqual(ok(await ponte.pede('POST', '/api/k/d/criar/sistema', { nome: 'Koema' }), 'nome koema').id, 'koema');
});

test('Quadro: criar, salvar, reabrir, exportar SVG e PNG; ligação para nota que não existe é recusada', async () => {
  const q = F.quadroVazio('Lançamento');
  q.notas.push({ id: 'n2', x: 400, y: 80, w: 220, h: 120, texto: 'Canal & <parceiros>', cor: F.CORES_NOTA[1] }); q.ligacoes.push({ de: 'n1', para: 'n2' });
  const s = ok(await ponte.pede('POST', '/api/k/d/criar/salvar', { tipo: 'quadro', nome: 'Ideias de lançamento', dados: q }), 'salvar');
  assert.match(s.id, /^quadro-\d{4}-\d{2}-\d{2}-ideias-de-lancamento$/);
  q.notas[0].x = 140;
  ok(await ponte.pede('POST', '/api/k/d/criar/salvar', { id: s.id, tipo: 'quadro', nome: 'Ideias de lançamento', dados: q }), 'autosave');
  const p = ok(await ponte.pede('GET', `/api/k/d/criar/projeto?id=${s.id}`), 'reabrir');
  assert.equal(p.dados.notas[0].x, 140); assert.equal(p.dados.ligacoes.length, 1);
  assert.ok(ok(await ponte.pede('GET', '/api/k/d/criar/projetos'), 'lista').projetos.some((x) => x.id === s.id && x.tipo === 'quadro'));
  const svg = F.quadroSvg(p.dados);
  assert.match(svg, /^<svg[^>]+xmlns/); assert.match(svg, /&amp; &lt;parceiros&gt;/); assert.match(svg, /<line /);
  const e1 = ok(await ponte.pede('POST', '/api/k/d/criar/exportar', { id: s.id, formato: 'svg', conteudo: svg }), 'exportar svg');
  assert.equal(fs.readFileSync(e1.arquivo, 'utf8'), svg);
  const e2 = ok(await ponte.pede('POST', '/api/k/d/criar/exportar', { id: s.id, formato: 'png', base64: PNG }), 'exportar png');
  assert.ok(e2.arquivo.endsWith('.png') && fs.statSync(e2.arquivo).size > 0);
  assert.equal((await ponte.pede('POST', '/api/k/d/criar/exportar', { id: s.id, formato: 'png', base64: Buffer.from('nao').toString('base64') })).status, 400);
  assert.equal((await ponte.pede('POST', '/api/k/d/criar/exportar', { id: s.id, formato: 'html', conteudo: '<!doctype html>' })).status, 400);
  assert.equal((await ponte.pede('POST', '/api/k/d/criar/salvar', { tipo: 'quadro', dados: { notas: [], ligacoes: [{ de: 'a', para: 'b' }] } })).status, 400);
  assert.equal((await ponte.pede('GET', '/api/k/d/criar/projeto?id=../../etc')).status, 400);
});

test('Animação: texto vira sequência, interpolação, salvar, reabrir, exportar HTML/SVG com movimento reduzido respeitado', async () => {
  const a = F.animacaoDeTexto('Safra 26/27\nMais área plantada');
  assert.equal(a.elementos.length, 2);
  const e = a.elementos[1], [k0, k1] = e.quadros, meio = (k0.t + k1.t) / 2;
  assert.equal(F.estadoEm(e, 0).opacidade, 0);
  assert.ok(Math.abs(F.estadoEm(e, meio).opacidade - 0.5) < 1e-9);
  assert.equal(F.estadoEm(e, a.duracao).opacidade, 1);
  const e2 = F.definirChave(e, 3, { escala: 1.5 });
  assert.equal(e2.quadros.length, 3); assert.equal(F.estadoEm(e2, 3).escala, 1.5); assert.equal(F.tirarChave(e2, 3).quadros.length, 2);
  a.elementos[1] = e2;
  const s = ok(await ponte.pede('POST', '/api/k/d/criar/salvar', { tipo: 'animacao', nome: 'Abertura safra', dados: a }), 'salvar');
  const p = ok(await ponte.pede('GET', `/api/k/d/criar/projeto?id=${s.id}`), 'reabrir');
  assert.deepEqual(p.dados, a);
  const html = F.animacaoHtml(p.dados, p.nome), svg = F.animacaoSvg(p.dados);
  for (const t of [html, svg]) { assert.match(t, /@keyframes k0\{0%\{/); assert.match(t, /prefers-reduced-motion: reduce\)\{\.e0,\.e1\{animation:none!important\}/); }
  // o estilo base é o quadro final: com movimento reduzido fica tudo visível
  assert.match(html, /\.e1\{transform:translate\(80px,[\d.]+px\) scale\(1\.5\);opacity:1;/);
  for (const [formato, conteudo] of [['html', html], ['svg', svg]]) {
    const r = ok(await ponte.pede('POST', '/api/k/d/criar/exportar', { id: s.id, formato, conteudo }), `exportar ${formato}`);
    assert.equal(fs.readFileSync(r.arquivo, 'utf8'), conteudo);
  }
  assert.equal((await ponte.pede('POST', '/api/k/d/criar/exportar', { id: s.id, formato: 'png', base64: PNG })).status, 400, 'animação não exporta PNG');
  assert.equal((await ponte.pede('POST', '/api/k/d/criar/salvar', { tipo: 'animacao', dados: { duracao: 2, elementos: [{ id: 'x', texto: 'a', quadros: [{ t: 5, x: 0, y: 0, escala: 1, opacidade: 1 }] }] } })).status, 400, 'quadro fora da duração');
});

test('Projetos recentes: os quatro tipos aparecem e ficam na pasta do Design da instância (nunca na casa de quem roda)', async () => {
  const lista = ok(await ponte.pede('GET', '/api/k/d/criar/projetos'), 'lista').projetos;
  assert.deepEqual([...new Set(lista.map((p) => p.tipo))].sort(), ['animacao', 'quadro', 'sistema']);
  const raiz = path.join(ponte.base, 'dados', 'Koema-area', 'design');
  assert.ok(fs.existsSync(path.join(raiz, '_criar')) && fs.existsSync(path.join(raiz, '_sistemas', 'marca-teste', 'sistema.json')));
  assert.ok(!fs.existsSync(path.join(os.homedir(), 'Koema-area', 'design', '_sistemas', 'marca-teste')));
  // sem pasta: listar devolve vazio e gravar recusa com 503
  const sem = criarCriar({ raiz: () => null });
  assert.deepEqual(sem.projetos(), []);
  assert.throws(() => sem.salvar({ tipo: 'quadro', dados: { notas: [], ligacoes: [] } }), (e) => e instanceof Recusa && e.status === 503);
});
