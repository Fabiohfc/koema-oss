// Onda 26e · prova do logo do Deck: sniff por conteúdo (servidor/design/logo.mjs) + integração com o Design (definir/ajustar/remover,
// prévia HTML e exportação .pptx). Sem Chrome, sem rede, tudo em pasta temporária. node --test teste/design_logo_teste.mjs
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { sniffarImagem, caixaLogo, MAX_LOGO_BYTES, CANTOS_LOGO, TAMANHOS_LOGO } from '../servidor/design/logo.mjs';
import { criarDesign, RecusaDesign } from '../servidor/design/design.mjs';
import { criarCriar } from '../servidor/criar/criar.mjs';
import { lerZip } from '../servidor/personalizar/zip.mjs';

const pngReal = (w, h) => { const b = Buffer.alloc(40); Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0); b.write('IHDR', 12, 'ascii'); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20); return b; };
const jpegReal = (w, h) => { const b = Buffer.alloc(11); b[0] = 0xff; b[1] = 0xd8; b[2] = 0xff; b[3] = 0xc0; b.writeUInt16BE(9, 4); b[6] = 8; b.writeUInt16BE(h, 7); b.writeUInt16BE(w, 9); return b; };

test('sniffarImagem: aceita PNG e JPEG pelo conteúdo e lê as dimensões reais', () => {
  const png = sniffarImagem(pngReal(200, 100));
  assert.deepEqual(png, { ok: true, mime: 'image/png', ext: 'png', largura: 200, altura: 100 });
  const jpg = sniffarImagem(jpegReal(80, 40));
  assert.deepEqual(jpg, { ok: true, mime: 'image/jpeg', ext: 'jpg', largura: 80, altura: 40 });
});

test('sniffarImagem: um .png renomeado para .jpg (ou qualquer extensão) ainda é reconhecido como PNG pelo conteúdo', () => {
  // o nome do arquivo nunca entra em sniffarImagem — é exatamente esse o ponto: confere pelo conteúdo, não pela extensão.
  const bytes = pngReal(10, 10);
  assert.equal(sniffarImagem(bytes).mime, 'image/png');
});

test('sniffarImagem: recusa SVG com motivo, nunca aceita por acidente', () => {
  const r1 = sniffarImagem(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'));
  assert.equal(r1.ok, false); assert.match(r1.motivo, /SVG/);
  const r2 = sniffarImagem(Buffer.from('<?xml version="1.0"?><svg/>'));
  assert.equal(r2.ok, false); assert.match(r2.motivo, /SVG/);
});

test('sniffarImagem: lixo, texto comum e buffer vazio são recusados sem explodir', () => {
  for (const b of [Buffer.from('não é imagem'), Buffer.alloc(0), Buffer.from([0, 1, 2, 3]), Buffer.from([0x89, 0x50, 0x4e, 0x47])]) {
    const r = sniffarImagem(b);
    assert.equal(r.ok, false); assert.equal(typeof r.motivo, 'string');
  }
});

test('caixaLogo: cada canto fica no canto certo e a altura respeita a proporção real (não esmaga o logo)', () => {
  const quadrado = caixaLogo({ canto: 'sup-esq', tamanho: 'pequeno', aspecto: 1 });
  assert.deepEqual(quadrado, [48, 48, TAMANHOS_LOGO.pequeno, TAMANHOS_LOGO.pequeno]);
  const [, , lw] = caixaLogo({ canto: 'sup-dir', tamanho: 'medio', aspecto: 2 });
  assert.equal(lw, TAMANHOS_LOGO.medio);
  const [x1, y1] = caixaLogo({ canto: 'sup-esq', tamanho: 'pequeno', aspecto: 1 });
  const [x2, y2] = caixaLogo({ canto: 'sup-dir', tamanho: 'pequeno', aspecto: 1 });
  const [x3, y3] = caixaLogo({ canto: 'inf-esq', tamanho: 'pequeno', aspecto: 1 });
  const [x4, y4] = caixaLogo({ canto: 'inf-dir', tamanho: 'pequeno', aspecto: 1 });
  assert.ok(x1 < x2 && x3 < x4 && x1 === x3 && x2 === x4, 'esquerda sempre à esquerda, direita sempre à direita');
  assert.ok(y1 < y3 && y2 < y4 && y1 === y2 && y3 === y4, 'superior sempre acima, inferior sempre abaixo');
  const larga = caixaLogo({ canto: 'sup-esq', tamanho: 'pequeno', aspecto: 2 }); // 2:1 → mais larga que alta
  assert.equal(larga[2], TAMANHOS_LOGO.pequeno); assert.equal(larga[3], TAMANHOS_LOGO.pequeno / 2);
});

// ───────── integração com o Design (deck real, criado como o app cria) ─────────
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'design-logo-teste-'));
const AGORA = new Date(2030, 0, 15, 10, 0, 0).getTime();
function novo() {
  const area = tmp(), raiz = path.join(area, 'design');
  const d = criarDesign({ raiz, agora: () => AGORA, env: {} });
  const c = criarCriar({ raiz, agora: () => AGORA, conferir: d.conferir });
  return { raiz, d, c };
}
const deckDuasPaginas = () => ({
  formato: 1, tipo: 'deck', quadro: { largura: 1920, altura: 1080 }, sistema: 'koema', nome: 'Deck com logo',
  paginas: ['p1', 'p2'].map((id, i) => ({ id, elementos: [{ id: `${id}-ti`, tipo: 'titulo', caixa: [100, 100, 1000, 200], texto: `Slide ${i + 1}` }] })),
});
const pega = async (fn) => { try { await fn(); } catch (e) { return e; } assert.fail('devia ter recusado'); };

test('definirLogo: entra, aparece em TODAS as páginas na prévia, e troca de PNG para JPG não deixa arquivo para trás', async () => {
  const { raiz, d, c } = novo();
  const { id } = c.novoDeck({ peca: deckDuasPaginas() });
  const r = d.definirLogo({ id, conteudo: pngReal(100, 50).toString('base64'), canto: 'sup-dir', tamanho: 'pequeno' });
  assert.deepEqual(r.logo, { canto: 'sup-dir', tamanho: 'pequeno', mime: 'image/png' });
  assert.ok(fs.existsSync(path.join(raiz, id, 'logo.png')));
  const html1 = d.html(id).html;
  const paginas = html1.split('<section class="pg"').length - 1;
  assert.equal(paginas, 2);
  assert.equal((html1.match(/alt="Logo"/g) || []).length, 2, 'o logo tem de aparecer em cada página, não só na primeira');
  assert.match(html1, /<img class="e"[^>]*src="data:image\/png;base64,/);

  // troca para JPG: o logo.png antigo some, só fica o logo.jpg novo
  const r2 = d.definirLogo({ id, conteudo: jpegReal(60, 60).toString('base64'), canto: 'sup-dir', tamanho: 'pequeno' });
  assert.equal(r2.logo.mime, 'image/jpeg');
  assert.ok(!fs.existsSync(path.join(raiz, id, 'logo.png')), 'o PNG antigo tem de ser removido ao trocar para JPG');
  assert.ok(fs.existsSync(path.join(raiz, id, 'logo.jpg')));
  assert.match(d.html(id).html, /data:image\/jpeg;base64,/);
});

test('ajustarLogo: muda canto e tamanho sem reenviar o arquivo; recusa canto/tamanho inválido; recusa se não há logo', async () => {
  const { d, c } = novo();
  const { id } = c.novoDeck({ peca: deckDuasPaginas() });
  assert.equal((await pega(() => d.ajustarLogo({ id }))).status, 404, 'sem logo ainda, não há o que ajustar');
  d.definirLogo({ id, conteudo: pngReal(100, 100).toString('base64'), canto: 'sup-dir', tamanho: 'pequeno' });
  const r = d.ajustarLogo({ id, canto: 'inf-esq', tamanho: 'medio' });
  assert.deepEqual(r.logo, { canto: 'inf-esq', tamanho: 'medio' });
  assert.equal((await pega(() => d.ajustarLogo({ id, canto: 'canto-fantasma' }))).status, 400);
  assert.equal((await pega(() => d.ajustarLogo({ id, tamanho: 'gigante' }))).status, 400);
  // o ajuste muda a caixa na prévia (medida pelo menos pela largura, que muda de pequeno para médio)
  const html = d.html(id).html, m = /<img class="e" style="left:calc\(var\(--u\)\*([\d.]+)\);top:calc\(var\(--u\)\*([\d.]+)\);width:calc\(var\(--u\)\*([\d.]+)\)/.exec(html);
  assert.ok(m, 'não achei o <img> do logo com a caixa esperada'); assert.equal(Number(m[3]), TAMANHOS_LOGO.medio);
});

test('removerLogo: some do disco e da prévia; remover de novo é inofensivo (idempotente)', async () => {
  const { raiz, d, c } = novo();
  const { id } = c.novoDeck({ peca: deckDuasPaginas() });
  d.definirLogo({ id, conteudo: pngReal(50, 50).toString('base64'), canto: 'sup-dir', tamanho: 'pequeno' });
  assert.ok(d.html(id).html.includes('alt="Logo"'));
  const r = d.removerLogo({ id });
  assert.equal(r.logo, null);
  assert.ok(!fs.existsSync(path.join(raiz, id, 'logo.png')));
  assert.ok(!d.html(id).html.includes('alt="Logo"'));
  assert.deepEqual(d.removerLogo({ id }), { id, logo: null }); // de novo: não quebra
});

test('definirLogo: recusa SVG, arquivo grande demais e base64 ausente/corrompido, sem gravar nada', async () => {
  const { raiz, d, c } = novo();
  const { id } = c.novoDeck({ peca: deckDuasPaginas() });
  const antesDoMeta = fs.readFileSync(path.join(raiz, id, 'meta.json'), 'utf8');
  for (const corpo of [{ id }, { id, conteudo: 123 }, { id, conteudo: '' }]) assert.equal((await pega(() => d.definirLogo(corpo))).status, 400);
  const svg = (await pega(() => d.definirLogo({ id, conteudo: Buffer.from('<svg></svg>').toString('base64') })));
  assert.equal(svg.status, 400); assert.match(svg.message, /SVG/);
  const grande = (await pega(() => d.definirLogo({ id, conteudo: Buffer.concat([pngReal(10, 10), Buffer.alloc(MAX_LOGO_BYTES)]).toString('base64') })));
  assert.equal(grande.status, 413);
  assert.equal(fs.readFileSync(path.join(raiz, id, 'meta.json'), 'utf8'), antesDoMeta, 'nenhuma tentativa recusada pode ter gravado nada');
  assert.ok(!fs.existsSync(path.join(raiz, id, 'logo.png')) && !fs.existsSync(path.join(raiz, id, 'logo.jpg')));
});

test('exportar .pptx: o logo vai embutido no slideMaster (aparece em todo slide) e dentro do teto de bytes combinado', async () => {
  const { d, c } = novo();
  const { id } = c.novoDeck({ peca: deckDuasPaginas() });
  d.definirLogo({ id, conteudo: pngReal(120, 60).toString('base64'), canto: 'inf-dir', tamanho: 'medio' });
  const r = await d.exportar({ id, versao: 1, formato: 'pptx' });
  const entradas = lerZip(fs.readFileSync(r.arquivo));
  const porNome = new Map(entradas.map((e) => [e.nome, e]));
  assert.ok(porNome.has('ppt/media/logo.png'), 'logo embutido em ppt/media/');
  const rels = porNome.get('ppt/slideMasters/_rels/slideMaster1.xml.rels').ler(1_000_000).toString('utf8');
  assert.match(rels, /relationships\/image".*media\/logo\.png/);
  const master = porNome.get('ppt/slideMasters/slideMaster1.xml').ler(1_000_000).toString('utf8');
  assert.match(master, /r:embed="rIdLogo"/); // uma vez só no master: todo slide herda, sem repetir por slide
});

test('sobre(): divulga os cantos e tamanhos aceitos e o teto de bytes do logo', () => {
  const { d } = novo();
  const s = d.sobre();
  assert.deepEqual(s.logo.cantos, CANTOS_LOGO);
  assert.deepEqual(s.logo.tamanhos, Object.keys(TAMANHOS_LOGO));
  assert.equal(s.logo.bytes, MAX_LOGO_BYTES);
  assert.equal(s.exportar.pptx.ok, true); // .pptx não depende de Chrome: sempre disponível
});

test('RecusaDesign: motivo de recusa de logo sempre vem com status numérico (contrato igual ao resto do Design)', async () => {
  const { d, c } = novo();
  const { id } = c.novoDeck({ peca: deckDuasPaginas() });
  const e = await pega(() => d.ajustarLogo({ id }));
  assert.ok(e instanceof RecusaDesign);
  assert.equal(typeof e.status, 'number');
});
