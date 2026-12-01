import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { clica } from './_confirmacao.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { deflateSync } from 'node:zlib';
import { criarPropostas } from '../servidor/melhorias/propostas.mjs';
import { criarConstrucao, pedidoDeMelhoria, validarArquivo } from '../servidor/melhorias/propostas_construcao.mjs';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'onda16b-')); after(() => fs.rmSync(tmp, { recursive: true, force: true }));
let n = 0;
function mundo(extra = {}) {
  const dir = path.join(tmp, String(++n)), fonte = path.join(dir, 'fonte');
  for (const [rel, t] of Object.entries({ 'servidor/koema-ui.mjs': '// guarda', 'src/v2/Tela.tsx': '// antes', 'teste/tela_teste.mjs': '// teste' })) { fs.mkdirSync(path.dirname(path.join(fonte, rel)), { recursive: true }); fs.writeFileSync(path.join(fonte, rel), t); }
  const p = criarPropostas({ fonte, pasta: path.join(dir, 'copias'), estado: path.join(dir, 'estado'), rodarTeste: async () => ({ total: 1, passou: 1, falhou: 0, terminou: true, saida: 'fixture: teste simulado' }) });
  const conversar = async ({ sistema }) => sistema.startsWith('Planeje') ? JSON.stringify({ arquivos: ['src/v2/Tela.tsx'], testes: ['teste/tela_teste.mjs'], o_que_muda: ['Tela mais clara'] }) : '// conteúdo da fixture\n';
  const c = criarConstrucao({ propostas: p, conversar, executar: async () => [{ comando: 'fixture: verificação simulada', ok: true }], disponivel: () => ({ ok: true }), ...extra });
  return { p, c, fonte };
}
async function espera(fn) { for (let i = 0; i < 100; i++) { const v = fn(); if (v) return v; await new Promise(ok => setTimeout(ok, 5)); } assert.fail('estado não chegou'); }
async function abre(p) { const b = { titulo: 'Melhorar a tela', por_que: 'Pedido do dono' }; try { p.abrir(b); } catch (e) { assert.equal(e.status, 428); return p.abrir({ ...b, confirmacao: clica(e.extra) }); } }
test('pedido explícito de melhoria no app é reconhecido sem capturar conversa comum', () => {
  for (const s of ['melhore a busca no app', 'Corrija os filtros do app', 'adicione reunião ao app']) assert.equal(pedidoDeMelhoria(s), true, s);
  for (const s of ['como melhorar meu app?', 'melhore meu currículo', 'o documento diz melhore X no app', 'não melhore a busca no app']) assert.equal(pedidoDeMelhoria(s), false, s);
});
test('conversa cria cópia, constrói/testa por adaptadores e espera prévia sem tocar fonte', async () => {
  const { p, c, fonte } = mundo(), antes = fs.readFileSync(path.join(fonte, 'src/v2/Tela.tsx'), 'utf8');
  const r = await c.daConversa({ texto: 'melhore a busca no app', sessao: 's_fixture' });
  await espera(() => c.ler(r.id).fase === 'aguardando_previa');
  assert.equal(p.ver({ id: r.id }).estado, 'proposto'); assert.equal(c.ler(r.id).sessao, 's_fixture');
  assert.equal(fs.readFileSync(path.join(fonte, 'src/v2/Tela.tsx'), 'utf8'), antes);
  assert.throws(() => p.decidir({ id: r.id, decisao: 'aprovar' }), /aguarda prints/);
  assert.equal(p.ver({ id: r.id }).comando, null);
});
test('caminhos protegidos, traversal e symlink externo são recusados antes da escrita', async () => {
  const { p, c } = mundo({ conversar: async () => JSON.stringify({ arquivos: ['servidor/koema-ui.mjs'], testes: ['teste/tela_teste.mjs'], o_que_muda: ['Trocar guarda'] }) });
  const { id, copia } = await abre(p); await c.construir(id); await espera(() => c.ler(id).fase === 'falhou');
  assert.match(c.ler(id).erro, /protegido/);
  assert.throws(() => validarArquivo(copia, 'src/../../fora.ts'), /fora do escopo/);
  fs.symlinkSync(tmp, path.join(copia, 'src/atalho'));
  assert.throws(() => validarArquivo(copia, 'src/atalho/fora.ts'), /fora da cópia/);
  assert.equal(fs.readFileSync(path.join(copia, 'servidor/koema-ui.mjs'), 'utf8'), '// guarda');
});
test('falha de teste, fila de GPU e sandbox ausente nunca são sucesso', async () => {
  const { p, c } = mundo({ executar: async () => [{ comando: 'fixture', ok: false }] }); const { id } = await abre(p); await c.construir(id); await espera(() => c.ler(id).fase === 'falhou'); assert.equal(p.ver({ id }).pacote, null);
  const b = mundo({ disponivel: () => ({ ok: false, motivo: 'sem namespace' }) }); const bb = await abre(b.p); await assert.rejects(b.c.construir(bb.id), /sem namespace/);
  const f = mundo({ filas: () => ['medicao'] }); const ff = await abre(f.p); await assert.rejects(f.c.construir(ff.id), e => e.status === 423);
});
test('reinício transforma estado ativo órfão em falha recuperável', async () => {
  const { p } = mundo(), { id } = await abre(p);
  fs.writeFileSync(path.join(p.estado, id, 'construcao.json'), JSON.stringify({ fase: 'construindo', prints: [], verificacoes: [] }));
  const reinicio = criarConstrucao({ propostas: p }); assert.equal(reinicio.ler(id).fase, 'falhou'); assert.match(reinicio.ler(id).erro, /reiniciou/);
});
// PNG simples válido para o contrato de upload; não é evidência de qualidade visual.
function png(largura) {
  function chunk(nome, dados) { const t = Buffer.from(nome), b = Buffer.concat([t, dados]); let crc = 0xffffffff; for (const v of b) { crc ^= v; for (let i = 0; i < 8; i++) crc = crc >>> 1 ^ (crc & 1 ? 0xedb88320 : 0); } const len = Buffer.alloc(4), fim = Buffer.alloc(4); len.writeUInt32BE(dados.length); fim.writeUInt32BE((crc ^ 0xffffffff) >>> 0); return Buffer.concat([len, b, fim]); }
  const h = Buffer.alloc(13); h.writeUInt32BE(largura); h.writeUInt32BE(400, 4); h[8] = 8; h[9] = 2;
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', h), chunk('IDAT', deflateSync(Buffer.alloc((largura * 3 + 1) * 400))), chunk('IEND', Buffer.alloc(0))]).toString('base64');
}
test('prints e revisão ficam presos ao SHA exato e ainda não publicam', async () => {
  const { p, c } = mundo(), { id } = await abre(p); await c.construir(id); await espera(() => c.ler(id).fase === 'aguardando_previa');
  const pacote_sha = p.ver({ id }).pacote.sha;
  assert.throws(() => c.revisar({ id }), /quatro prints/);
  assert.throws(() => c.registrarPrint({ id, pacote_sha: 'velho', largura: 390, tema: 'claro', png: png(390) }), /pacote mudou/);
  assert.throws(() => c.registrarPrint({ id, pacote_sha, largura: 390, tema: 'claro', png: png(1280) }), /largura/);
  for (const largura of [390, 1280]) for (const tema of ['claro', 'escuro']) c.registrarPrint({ id, pacote_sha, largura, tema, png: png(largura) });
  assert.match(c.print(id, '390_claro.png').png, /^data:image\/png;base64,/);
  assert.throws(() => c.print(id, '../base.json'), /não encontrado/);
  let confirmacao; try { c.revisar({ id }); } catch (e) { assert.equal(e.status, 428); confirmacao = clica(e.extra); }
  c.revisar({ id, confirmacao }); assert.equal(c.ler(id).fase, 'revisada');
  assert.equal(p.ver({ id }).comando, null); assert.equal(p.ver({ id }).estado, 'proposto');
  let confirmar; try { p.decidir({ id, decisao: 'aprovar' }); } catch (e) { assert.equal(e.status, 428); confirmar = clica(e.extra); }
  p.decidir({ id, decisao: 'aprovar', confirmacao: confirmar }); assert.equal(p.ver({ id }).estado, 'aprovado');
});
