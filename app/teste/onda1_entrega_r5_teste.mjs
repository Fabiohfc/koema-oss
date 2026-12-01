import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const le = (f) => readFileSync(new URL(f, import.meta.url), 'utf8');
const sut = () => import('data:text/javascript;base64,' + Buffer.from(ts.transpileModule(le('../src/v2/entregaLeitura.ts'), {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText).toString('base64'));
const A = 's_aaaaaaaaaaaaaaaa', B = 's_bbbbbbbbbbbbbbbb';
const sha = 'a'.repeat(64);
const ev = (seq, type, turn = 4, extra = {}) => ({
  session_id: A, seq, type, turn, origin: 'servidor', payload: type === 'file.changed' ? { sha_depois: sha } : {}, ...extra,
});
const promessa = () => {
  let aceita, rejeita;
  const leitura = new Promise((a, r) => { aceita = a; rejeita = r; });
  return { leitura, aceita, rejeita };
};

test('fonte confirmada: terminal com produção do mesmo turno relê exatamente uma vez; replay não relê', async () => {
  const { criaGatilhoEntrega } = await sut(), chamados = [];
  const f = criaGatilhoEntrega(A, 3, (e) => chamados.push(e));
  f.evento(ev(4, 'turn.start'));
  f.evento(ev(5, 'file.changed'));
  assert.deepEqual(chamados, []);
  f.evento(ev(7, 'turn.end'));
  f.evento(ev(7, 'turn.end'));
  f.evento(ev(6, 'file.changed'));
  f.evento(ev(8, 'turn.end', 5));
  f.evento(ev(12, 'message.end', 4));
  assert.deepEqual(chamados, [{ sessao: A, turno: 4, seq: 7 }]);
});

test('sequência, não chegada: ignora produção posterior, digest ausente, outra sessão, outro turno e origem não confirmada', async () => {
  const { criaGatilhoEntrega } = await sut(), chamados = [];
  const f = criaGatilhoEntrega(A, 3, (e) => chamados.push(e));
  f.evento(ev(9, 'file.changed', 4));
  f.evento(ev(5, 'turn.end', 4));
  f.evento(ev(4, 'file.changed', 4, { payload: { caminho: 'sem-digest.txt' } }));
  f.evento(ev(4, 'file.changed', 4, { session_id: B }));
  f.evento(ev(4, 'file.changed', 99));
  f.evento(ev(4, 'file.changed', 4, { origin: 'cliente' }));
  f.evento(ev(4, 'plan.proposed', 4, { payload: { id: 'p_fixture' } }));
  f.evento(ev(5, 'turn.end', 4, { origin: 'tela' }));
  f.evento(ev(12, 'file.changed', 5));
  f.evento(ev(13, 'turn.end', 5, { origin: 'tela' }));
  assert.deepEqual(chamados, [{ sessao: A, turno: 4, seq: 5 }]);
});

test('histórico só semeia produção anterior ao cursor, replay histórico de terminal nunca relê', async () => {
  const { criaGatilhoEntrega } = await sut(), chamados = [];
  const f = criaGatilhoEntrega(A, 20, (e) => chamados.push(e));
  f.historico([ev(12, 'file.changed'), ev(13, 'turn.end'), ev(19, 'file.changed', 6), ev(24, 'file.changed', 7)]);
  f.evento(ev(13, 'turn.end'));
  f.evento(ev(22, 'turn.end', 6));
  f.evento(ev(23, 'turn.end', 7));
  assert.deepEqual(chamados, [{ sessao: A, turno: 6, seq: 22 }]);
});

test('lista é da sessão e geração, e uma falha nunca toma emprestado dado de outra sessão', async () => {
  const { criaLeituraEntrega } = await sut(), pend = [];
  const lista = criaLeituraEntrega((id) => { const p = promessa(); pend.push({ id, ...p }); return p.leitura; });
  const abreA = lista.abre(A);
  const primeiroB = lista.abre(B);
  assert.deepEqual(lista.retrato(), { sessao: B, dado: null, erro: false, carregando: true });
  pend[1].rejeita(new Error('B indisponível')); await primeiroB;
  pend[0].aceita(['A não pode aparecer']); await abreA;
  assert.deepEqual(lista.retrato(), { sessao: B, dado: null, erro: true, carregando: false });
  await lista.rele(A);
  const repete = lista.rele(B);
  assert.deepEqual(pend.map((p) => p.id), [A, B, B]);
  pend[2].aceita(['B válido']); await repete;
  const atualizaVelha = lista.rele(B);
  const atualizaNova = lista.rele(B);
  pend[4].rejeita(new Error('B indisponível agora')); await atualizaNova;
  pend[3].aceita(['B velho']); await atualizaVelha;
  assert.deepEqual(lista.retrato(), { sessao: B, dado: ['B válido'], erro: true, carregando: false });
});

test('reabrir a mesma sessão é uma nova geração, inclusive limpeza ao sair', async () => {
  const { criaLeituraEntrega } = await sut(), pend = [], avisos = [];
  const lista = criaLeituraEntrega(() => { const p = promessa(); pend.push(p); return p.leitura; });
  const sair = lista.inscreve(() => avisos.push(lista.retrato()));
  const primeira = lista.abre(A);
  lista.fecha();
  const segunda = lista.abre(A);
  pend[1].aceita(['versão da segunda abertura']); await segunda;
  pend[0].aceita(['versão atrasada']); await primeira;
  assert.deepEqual(lista.retrato().dado, ['versão da segunda abertura']);
  assert.equal(avisos.filter((v) => v.dado?.includes('versão atrasada')).length, 0);
  sair();
});

test('renderer não relê por contador ou abertura e mantém o painel separado por sessão', () => {
  const renderer = le('../src/v2/Entrega.tsx'), conversa = le('../src/v2/Conversa.tsx'), fluxo = le('../src/v2/conversas.ts');
  assert.doesNotMatch(renderer, /\[turnos, aberto\]/);
  assert.match(renderer, /useSyncExternalStore\(listaEntrega\.inscreve, listaEntrega\.retrato\)/);
  assert.match(renderer, /role="status"[^>]*>Nova versão disponível/);
  assert.match(conversa, /<Entrega key=\{loja\.id\} sessao=\{loja\.id\} \/>/);
  assert.match(fluxo, /gatilhoEntrega\.evento\(ev\)/);
});
