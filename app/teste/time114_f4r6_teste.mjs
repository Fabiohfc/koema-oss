// TIME-PORTATIL 1.1.4 · F4 r5 → r6: vínculo da pasta conferida no worktree, prazo da primeira saída só antes dela, e retomada presa
// ao transporte sondado. Ponte real em modo portátil com motores falsos locais.
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { criarWorktree } from '../servidor/harness/worktree.mjs';
import { casaNova, motorFalso, subir, embarcar, pausa } from './time114_comum.mjs';

const textoDoUsuario = (c) => c.messages.filter((m) => m.role === 'user').map((m) => String(m.content)).join('\n');
const ociosa = (x) => x.projecoes.status === 'idle';
const semConfirmar = () => {};

function cenario() {
  const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'wt-f4-'))), fonte = path.join(d, 'area'), pasta = path.join(d, 'wts');
  fs.mkdirSync(fonte); fs.writeFileSync(path.join(fonte, 'a.txt'), 'original');
  return { d, fonte, pasta };
}

test('worktree · pasta trocada entre abrir e aplicar: 409 e a pasta nova fica intacta', () => {
  const { d, fonte, pasta } = cenario();
  const wt = criarWorktree({ fonte, pasta, exigeConfirmacao: semConfirmar });
  const w = wt.abrir({ sessao: 's1', nome: 'troca antes' });
  fs.writeFileSync(path.join(w.copia, 'novo.txt'), 'da copia');
  fs.renameSync(fonte, path.join(d, 'area-antiga')); fs.mkdirSync(fonte); fs.writeFileSync(path.join(fonte, 'a.txt'), 'original');
  assert.throws(() => wt.aplicar(w.id, { confirmacao: 'x' }), (e) => e.status === 409 && /trocada/.test(e.message));
  assert.ok(!fs.existsSync(path.join(fonte, 'novo.txt')), 'nada levado para a pasta trocada');
  assert.ok(!fs.existsSync(path.join(d, 'area-antiga', 'novo.txt')));
});

test('worktree · pasta trocada depois do gesto (dentro de aplicar): 409 antes da primeira escrita', () => {
  const { d, fonte, pasta } = cenario();
  let gesto = false, validouDepois = false;
  const wt = criarWorktree({ fonte, pasta, exigeConfirmacao: () => { gesto = true; },
    validarAplicacao: () => { if (gesto) { validouDepois = true; fs.renameSync(fonte, path.join(d, 'velha')); fs.mkdirSync(fonte); } return null; } });
  const w = wt.abrir({ sessao: 's1', nome: 'troca depois' });
  fs.writeFileSync(path.join(w.copia, 'novo.txt'), 'da copia');
  assert.throws(() => wt.aplicar(w.id, { confirmacao: 'x' }), (e) => e.status === 409);
  assert.ok(validouDepois, 'a troca aconteceu DEPOIS do gesto');
  assert.deepEqual(fs.readdirSync(fonte), [], 'pasta nova vazia');
  assert.ok(!fs.existsSync(path.join(d, 'velha', 'novo.txt')));
});

const arvore = (dir) => { const out = []; (function anda(x, rel) { for (const e of fs.readdirSync(x, { withFileTypes: true })) { const r = rel ? `${rel}/${e.name}` : e.name; out.push(r); if (e.isDirectory()) anda(path.join(x, e.name), r); } })(dir, ''); return out.sort(); };

test('worktree · subpasta trocada por link para fora com pasta-pai faltando: 409 e a árvore externa inteira intacta', () => {
  const { d, fonte, pasta } = cenario();
  fs.mkdirSync(path.join(fonte, 'sub')); fs.writeFileSync(path.join(fonte, 'sub', 'b.txt'), 'b');
  const fora = path.join(d, 'fora'); fs.mkdirSync(fora);
  const wt = criarWorktree({ fonte, pasta, exigeConfirmacao: semConfirmar });
  const w = wt.abrir({ sessao: 's1', nome: 'link no meio' });
  fs.mkdirSync(path.join(w.copia, 'sub', 'nova', 'funda'), { recursive: true }); fs.writeFileSync(path.join(w.copia, 'sub', 'nova', 'funda', 'c.txt'), 'c');
  fs.rmSync(path.join(fonte, 'sub'), { recursive: true }); fs.symlinkSync(fora, path.join(fonte, 'sub'));
  assert.throws(() => wt.aplicar(w.id, { confirmacao: 'x' }), (e) => e.status === 409);
  assert.deepEqual(arvore(fora), [], 'nenhuma pasta nem arquivo criado fora');
});

test('worktree · arquivo a sobrescrever com outro link físico: 409 e o par intacto', () => {
  const { d, fonte, pasta } = cenario();
  const wt = criarWorktree({ fonte, pasta, exigeConfirmacao: semConfirmar });
  const w = wt.abrir({ sessao: 's1', nome: 'hardlink' });
  fs.writeFileSync(path.join(w.copia, 'a.txt'), 'mudou');
  const par = path.join(d, 'par.txt'); fs.rmSync(path.join(fonte, 'a.txt')); fs.writeFileSync(par, 'original'); fs.linkSync(par, path.join(fonte, 'a.txt'));
  assert.throws(() => wt.aplicar(w.id, { confirmacao: 'x' }), (e) => e.status === 409);
  assert.equal(fs.readFileSync(par, 'utf8'), 'original');
});

test('worktree · raiz que virou link para a própria pasta original: 409', () => {
  const { d, fonte, pasta } = cenario();
  const wt = criarWorktree({ fonte, pasta, exigeConfirmacao: semConfirmar });
  const w = wt.abrir({ sessao: 's1', nome: 'raiz link' });
  fs.writeFileSync(path.join(w.copia, 'novo.txt'), 'x');
  const movida = path.join(d, 'movida'); fs.renameSync(fonte, movida); fs.symlinkSync(movida, fonte);
  assert.throws(() => wt.aplicar(w.id, { confirmacao: 'x' }), (e) => e.status === 409);
  assert.ok(!fs.existsSync(path.join(movida, 'novo.txt')));
});

test('worktree · base de versão anterior: o cartão mostra a pasta conferida agora e o diff; as edições não se perdem', () => {
  const { fonte, pasta } = cenario();
  let resumo = '';
  const wt = criarWorktree({ fonte, pasta, exigeConfirmacao: (_c, r) => { resumo = r; } });
  const w = wt.abrir({ sessao: 's1', nome: 'legado' });
  fs.writeFileSync(path.join(w.copia, 'novo.txt'), 'x');
  const bj = path.join(pasta, w.id, 'base.json'), b = JSON.parse(fs.readFileSync(bj, 'utf8')); delete b.fonte_id; delete b.fonte_real; fs.writeFileSync(bj, JSON.stringify(b));
  wt.aplicar(w.id, { confirmacao: 'x' });
  assert.match(resumo, /versão anterior: destino conferido agora em/); assert.match(resumo, /novo\.txt/);
  assert.equal(fs.readFileSync(path.join(fonte, 'novo.txt'), 'utf8'), 'x');
});

test('worktree · ancestral da raiz trocado por link depois da partida: abrir recusa antes de ler ou copiar', () => {
  const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'wt-f4-'))), mae = path.join(d, 'mae'), fonte = path.join(mae, 'area'), pasta = path.join(d, 'wts');
  fs.mkdirSync(fonte, { recursive: true }); fs.writeFileSync(path.join(fonte, 'a.txt'), 'ok');
  const wt = criarWorktree({ fonte, pasta, exigeConfirmacao: semConfirmar });
  const fora = path.join(d, 'fora'); fs.mkdirSync(path.join(fora, 'area'), { recursive: true }); fs.writeFileSync(path.join(fora, 'area', 'SEGREDO-FORA.txt'), 's');
  fs.renameSync(mae, path.join(d, 'mae-antiga')); fs.symlinkSync(fora, mae);
  assert.throws(() => wt.abrir({ sessao: 's1', nome: 'ancestral' }), (e) => e.status === 409);
  assert.equal(fs.existsSync(pasta) ? fs.readdirSync(pasta).filter((n) => n.startsWith('wt-')).length : 0, 0, 'nenhuma cópia criada');
});

test('worktree · cópia alterada depois do diff aprovado: 409 e o conteúdo novo não vai para a pasta', () => {
  const { fonte, pasta } = cenario();
  let gesto = false, copia = null;
  const wt = criarWorktree({ fonte, pasta, exigeConfirmacao: () => { gesto = true; }, validarAplicacao: () => { if (gesto) fs.writeFileSync(path.join(copia, 'novo.txt'), 'TROCADO'); return null; } });
  const w = wt.abrir({ sessao: 's1', nome: 'bytes' }); copia = w.copia;
  fs.writeFileSync(path.join(w.copia, 'novo.txt'), 'aprovado');
  assert.throws(() => wt.aplicar(w.id, { confirmacao: 'x' }), (e) => e.status === 409);
  assert.ok(!fs.existsSync(path.join(fonte, 'novo.txt')), 'nada levado');
});

test('worktree · arquivo marcado como removido reaparece na cópia depois do gesto: 409 e a pasta mantém o arquivo', () => {
  const { fonte, pasta } = cenario();
  let gesto = false, copia = null;
  const wt = criarWorktree({ fonte, pasta, exigeConfirmacao: () => { gesto = true; }, validarAplicacao: () => { if (gesto) fs.writeFileSync(path.join(copia, 'a.txt'), 'voltou'); return null; } });
  const w = wt.abrir({ sessao: 's1', nome: 'reaparece' }); copia = w.copia;
  fs.rmSync(path.join(w.copia, 'a.txt'));
  assert.throws(() => wt.aplicar(w.id, { confirmacao: 'x' }), (e) => e.status === 409);
  assert.equal(fs.readFileSync(path.join(fonte, 'a.txt'), 'utf8'), 'original');
});

test('worktree · arquivo da pasta editado depois do gesto: 409 e a edição da pessoa fica', () => {
  const { fonte, pasta } = cenario();
  let gesto = false;
  const wt = criarWorktree({ fonte, pasta, exigeConfirmacao: () => { gesto = true; }, validarAplicacao: () => { if (gesto) fs.writeFileSync(path.join(fonte, 'a.txt'), 'EDITADO PELA PESSOA'); return null; } });
  const w = wt.abrir({ sessao: 's1', nome: 'editado' });
  fs.writeFileSync(path.join(w.copia, 'a.txt'), 'da copia');
  assert.throws(() => wt.aplicar(w.id, { confirmacao: 'x' }), (e) => e.status === 409);
  assert.equal(fs.readFileSync(path.join(fonte, 'a.txt'), 'utf8'), 'EDITADO PELA PESSOA');
  assert.deepEqual(fs.readdirSync(fonte).filter((n) => n.startsWith('.koema-levar-')), [], 'sem temporário largado');
});

test('worktree · área ausente ao abrir mas criada por outro isolamento antes de levar: o cartão mostra a pasta conferida', () => {
  const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'wt-f4-'))), fonte = path.join(d, 'area'), pasta = path.join(d, 'wts');
  let resumo = '', criou = 0;
  const wt = criarWorktree({ fonte, pasta, exigeConfirmacao: (_c, r) => { resumo = r; }, criarFonte: () => { criou++; fs.mkdirSync(fonte, { recursive: true }); }, validarFonte: () => {} });
  const w = wt.abrir({ sessao: 's1', nome: 'ausente' });
  fs.writeFileSync(path.join(w.copia, 'nota.md'), 'ok');
  fs.mkdirSync(fonte); // outro isolamento já criou a área
  wt.aplicar(w.id, { confirmacao: 'x' });
  assert.match(resumo, /A pasta de trabalho já existe: conferida em .* \(identidade \d+:\d+\)/);
  assert.equal(criou, 0, 'não recria'); assert.equal(fs.readFileSync(path.join(fonte, 'nota.md'), 'utf8'), 'ok');
});

test('worktree · área preguiçosa: nasce no aplicar e a identidade é fixada antes da primeira escrita', () => {
  const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'wt-f4-'))), fonte = path.join(d, 'area'), pasta = path.join(d, 'wts');
  const wt = criarWorktree({ fonte, pasta, exigeConfirmacao: semConfirmar, criarFonte: () => fs.mkdirSync(fonte, { recursive: true }), validarFonte: () => {} });
  const w = wt.abrir({ sessao: 's1', nome: 'preguiçosa' });
  assert.ok(!fs.existsSync(fonte), 'abrir não cria a área');
  fs.writeFileSync(path.join(w.copia, 'acompanhamento.md'), 'ok');
  wt.aplicar(w.id, { confirmacao: 'x' });
  assert.equal(fs.readFileSync(path.join(fonte, 'acompanhamento.md'), 'utf8'), 'ok');
});

test('7.1 · depois da primeira saída útil o prazo não arma: segunda geração lenta termina sem aviso', { timeout: 90000 }, async (t) => {
  let n = 0;
  const m = await motorFalso(t, (c) => {
    if (!textoDoUsuario(c).includes('PRAZO_SEGUNDA')) return { content: 'ok' };
    n += 1;
    if (n === 1) return { tool_calls: [{ index: 0, id: 'call-l', type: 'function', function: { name: 'capacidade_listar', arguments: '{}' } }] };
    return { demora: 2500, content: 'SEGUNDA OK' };
  });
  const p = await subir(casaNova(), m.base, t, { KOEMA_PRAZO_PRIMEIRA_MS: '1000' });
  const s = await embarcar(p);
  const { turno } = await p.post('/api/k/h/enviar', { sessao: s, texto: 'PRAZO_SEGUNDA: liste e responda' });
  const x = await p.aguardar(s, (y) => ociosa(y) && y.eventos.some((e) => e.type === 'turn.end' && e.turn === turno), 400);
  assert.ok(x.eventos.some((e) => e.type === 'message.end' && e.turn === turno && /SEGUNDA OK/.test(e.payload?.text || '')), 'segunda geração entregue');
  assert.ok(!x.eventos.some((e) => e.type === 'ui.aviso_capacidade' && e.turn === turno), 'sem aviso de capacidade');
});

test('7.1 · antes da primeira saída o prazo continua: silêncio vira R2 sem erro', { timeout: 90000 }, async (t) => {
  const m = await motorFalso(t, (c) => (textoDoUsuario(c).includes('SILENCIO') ? { demora: 4000, content: 'tarde demais' } : { content: 'ok' }));
  const p = await subir(casaNova(), m.base, t, { KOEMA_PRAZO_PRIMEIRA_MS: '1000' });
  const s = await embarcar(p);
  const { turno } = await p.post('/api/k/h/enviar', { sessao: s, texto: 'SILENCIO: responda' });
  const x = await p.aguardar(s, (y) => ociosa(y) && y.eventos.some((e) => e.type === 'turn.end' && e.turn === turno), 400);
  assert.equal(x.eventos.find((e) => e.type === 'turn.end' && e.turn === turno).payload.reason, 'completed');
  assert.equal(x.eventos.find((e) => e.type === 'ui.aviso_capacidade' && e.turn === turno)?.payload?.tipo, 'R2');
});

test('6.2 · escolha da conversa mudou para outra fonte depois do turno de origem: não reserva, não gera em nenhuma', { timeout: 150000 }, async (t) => {
  const home = casaNova();
  const a = await motorFalso(t, (c) => (textoDoUsuario(c).includes('LONGO') ? { demora: 60000, content: 'nunca' } : { content: 'ok' }));
  const b = await motorFalso(t, () => ({ content: 'ok' }));
  let p = await subir(home, a.base, t);
  const s = await embarcar(p);
  const fb = (await p.post('/api/k/fontes/adicionar', { nome: 'Outra local', tipo: 'local', base: b.base })).fonte.id;
  await p.post('/api/k/fontes/modelos', { id: fb }); await p.post('/api/k/fontes/ligar', { id: fb, ligada: true });
  await p.post('/api/k/h/tarefa/marcar', { sessao: s, criterio: 'conferido' });
  await p.post('/api/k/h/enviar', { sessao: s, texto: 'LONGO: confira' });
  await p.aguardar(s, (x) => x.projecoes.status === 'running');
  const r = await p.pede('POST', '/api/k/fontes/conversa/escolher', { sessao: s, fonte: fb, modelo: 'motor-teste' });
  assert.equal(r.status, 200, r.texto);
  await p.fechar('SIGKILL');
  const geracoesB = b.recebidos.length;
  p = await subir(home, a.base, t); await pausa(2500);
  const ev = (await p.pede('GET', `/api/k/h/sessao?id=${s}&desde=0`)).dado.eventos;
  assert.equal(ev.filter((e) => e.type === 'ui.retomada_auto').length, 0, 'não reservou');
  assert.equal(b.recebidos.length, geracoesB, 'a fonte nova não recebeu geração');
  assert.ok(!a.recebidos.some((c) => textoDoUsuario(c).includes('Retomando de onde parei')), 'a fonte antiga não recebeu geração de retomada');
});

test('7.1 · modelo que raciocina mais que o prazo e depois responde: entrega sem aviso (raciocínio rearma o prazo)', { timeout: 90000 }, async (t) => {
  const m = await motorFalso(t, (c) => (textoDoUsuario(c).includes('PENSA_MUITO')
    ? { pedacos: [{ demora: 600, delta: { reasoning_content: 'pensando 1' } }, { demora: 600, delta: { reasoning_content: 'pensando 2' } }, { demora: 600, delta: { reasoning_content: 'pensando 3' } }, { demora: 300, delta: { content: 'PENSEI E RESPONDI' } }] }
    : { content: 'ok' }));
  const p = await subir(casaNova(), m.base, t, { KOEMA_PRAZO_PRIMEIRA_MS: '1000' });
  const s = await embarcar(p);
  const { turno } = await p.post('/api/k/h/enviar', { sessao: s, texto: 'PENSA_MUITO: responda' });
  const x = await p.aguardar(s, (y) => ociosa(y) && y.eventos.some((e) => e.type === 'turn.end' && e.turn === turno), 400);
  assert.ok(x.eventos.some((e) => e.type === 'message.end' && e.turn === turno && /PENSEI E RESPONDI/.test(e.payload?.text || '')), 'resposta entregue');
  assert.ok(!x.eventos.some((e) => e.type === 'ui.aviso_capacidade' && e.turn === turno));
});

// F4 r6 · rota privada no portátil: a cópia privada só abre depois do "Uma vez"; negar não deixa cópia, vaga nem escrita.
import { criarHarness } from '../servidor/harness/harness.mjs';
import { clica } from './_confirmacao.mjs';
const respondeAprov = (h, id, corpo = {}) => { try { return h.responderAprovacao(id, { ...corpo, texto: undefined }); } catch (e) { if (e?.status !== 428 || !e.extra?.pedido) throw e; return h.responderAprovacao(id, { ...corpo, texto: clica(e.extra) }); } };
function harnessPrivado() {
  const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'f4r6-priv-'))), raiz = path.join(d, 'area'), pasta = path.join(d, 'wts');
  fs.mkdirSync(raiz); fs.writeFileSync(path.join(raiz, 'valores.csv'), 'frete,16500,15600\n');
  const r = { id: 'propria', perfil: 'privado', modelo: 'modelo', revisao: '1', localSemEncaminhamento: true, toolCallsObservados: true };
  let passo = 0;
  const h = criarHarness({ dir: path.join(d, 'logs'), raiz, home: d, portatil: true, sincronizadas: { pastas: [], falhas: [] }, worktree: { pasta },
    area: { rota: () => r, selecionar: async () => ({ rota: r, motivo: 'privado de teste', motor: async function* () {
      if (++passo % 2 === 1) yield { tipo: 'chamada', nome: 'gravar_arquivo', args: JSON.stringify({ caminho: 'nota.md', conteudo: 'ok' }) }; else yield { tipo: 'texto', delta: 'feito' }; } }) },
    motor: async function* () { yield { tipo: 'texto', delta: 'fora da rota' }; } });
  return { h, raiz, pasta };
}
const pendente = async (h, s) => { for (let i = 0; i < 200; i++) { const a = h.desde(s).projecoes.aprovacoes?.find((x) => x.estado === 'pendente'); if (a) return a; await pausa(10); } assert.fail('sem cartão'); };

test('rota privada portátil · cartão sem efeito: negar não abre cópia nem ocupa vaga', async () => {
  const { h, raiz, pasta } = harnessPrivado();
  const s = h.novaSessao({ modo: 'escrita_aprovada' }).sessao;
  h.enviar(s, 'Grave um arquivo nota.md na minha pasta');
  const a = await pendente(h, s);
  assert.equal(fs.existsSync(pasta) ? fs.readdirSync(pasta).length : 0, 0, 'nenhuma cópia antes do gesto');
  respondeAprov(h, a.id, { escolha: 'negar' }); await h.espera(s);
  assert.equal(fs.existsSync(pasta) ? fs.readdirSync(pasta).length : 0, 0, 'negado: nenhuma cópia');
  assert.deepEqual(fs.readdirSync(raiz), ['valores.csv']);
});

test('rota privada portátil · "Uma vez" abre a cópia e grava nela; a pasta real não muda', async () => {
  const { h, raiz, pasta } = harnessPrivado();
  const s = h.novaSessao({ modo: 'escrita_aprovada' }).sessao;
  h.enviar(s, 'Grave um arquivo nota.md na minha pasta');
  const a = await pendente(h, s);
  respondeAprov(h, a.id, { escolha: 'uma_vez' }); await h.espera(s);
  const ws = fs.readdirSync(pasta); assert.equal(ws.length, 1, 'uma cópia aberta depois do gesto');
  assert.equal(fs.readFileSync(path.join(pasta, ws[0], 'copia', 'nota.md'), 'utf8'), 'ok');
  assert.deepEqual(fs.readdirSync(raiz), ['valores.csv'], 'pasta real intacta até "levar para a pasta"');
});

test('7.1 · chamada sem campo obrigatório não conta como saída útil: o silêncio depois dela ainda vira R2', { timeout: 90000 }, async (t) => {
  const m = await motorFalso(t, (c) => (textoDoUsuario(c).includes('INVALIDA')
    ? { pedacos: [{ delta: { tool_calls: [{ index: 0, id: 'call-x', type: 'function', function: { name: 'capacidade_rodar', arguments: '{}' } }] } }, { demora: 3000, delta: { content: '' } }] }
    : { content: 'ok' }));
  const p = await subir(casaNova(), m.base, t, { KOEMA_PRAZO_PRIMEIRA_MS: '1000' });
  const s = await embarcar(p);
  const { turno } = await p.post('/api/k/h/enviar', { sessao: s, texto: 'INVALIDA: rode' });
  const x = await p.aguardar(s, (y) => ociosa(y) && y.eventos.some((e) => e.type === 'turn.end' && e.turn === turno), 400);
  assert.equal(x.eventos.find((e) => e.type === 'ui.aviso_capacidade' && e.turn === turno)?.payload?.tipo, 'R2');
  assert.equal(x.eventos.find((e) => e.type === 'turn.end' && e.turn === turno).payload.reason, 'completed');
});
