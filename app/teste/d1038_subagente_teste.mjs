// D1038 · subagente: delegar_tarefa delega de novo (filho de filho); a falha do neto aparece na árvore com o erro do servidor,
// e os passos do subagente não entram no contexto do modelo principal. Rodar: node --test teste/d1038_subagente_teste.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { criarHarness } from '../servidor/harness/harness.mjs';

const BASE = fs.mkdtempSync(path.join('/tmp', 'd1038-'));
after(() => fs.rmSync(BASE, { recursive: true, force: true }));
const chama = (nome, args) => ({ tipo: 'chamada', nome, args: JSON.stringify(args) });
const diz = (t) => ({ tipo: 'texto', delta: t });

function mundo({ subagente = true } = {}) {
  const casa = fs.mkdtempSync(path.join(BASE, 'casa-')), raiz = path.join(casa, 'Koema-area');
  for (const d of ['.koema', '.claude', 'Koema-area']) fs.mkdirSync(path.join(casa, d), { recursive: true });
  fs.writeFileSync(path.join(casa, '.koema/trust.json'), '{"confiado":["kernel"]}\n');
  fs.writeFileSync(path.join(casa, '.claude/settings.json'), '{"hooks":{}}\n');
  const rot = { passos: [], pedidos: [] };
  rot.motor = async function* ({ mensagens, ferramentas }) {
    rot.pedidos.push({ mensagens: structuredClone(mensagens), ferramentas: ferramentas.map((f) => f.function.name) });
    for (const parte of rot.passos.shift() ?? [diz('(fim)')]) yield parte;
  };
  const leitura = {
    quadro: { descricao: 'quadro', parametros: {}, roda: () => ({ pendencias: [] }), resumo: () => 'quadro lido' },
    decisoes: { descricao: 'decisões', parametros: { id: { type: 'string' } }, roda: (a) => { if (a.id === 'D0') throw new Error('base de decisões fora do ar'); return { ok: true }; }, resumo: () => 'decisões' },
  };
  let t = 1_800_000_000_000;
  const h = criarHarness({ dir: path.join(casa, 'estado'), raiz, home: casa, motor: rot.motor, leitura, efeitos: { lerQuadro: () => ({ pendencias: [], frentes: [] }), kernel: async () => ({ ok: true, dado: {} }) }, agora: () => (t += 5), sincronizadas: { pastas: [], falhas: [] }, subagente });
  return { h, rot };
}
const achata = (n, prof = 0, out = []) => { out.push({ prof, tipo: n.tipo, nome: n.nome, resultado: n.resultado, motivo: n.motivo ?? null, falhas_abaixo: n.falhas_abaixo }); for (const f of n.filhos || []) achata(f, prof + 1, out); return out; };

test('turno › delegar › delegar › ferramenta que falha: neto vermelho com o erro, sem vazar para o contexto principal', async () => {
  const { h, rot } = mundo();
  const { sessao } = h.novaSessao();
  rot.passos.push(
    [chama('delegar_tarefa', { tarefa: 'veja o quadro e peça a outro subagente a decisão D0' })], // principal
    [chama('quadro', {}), chama('delegar_tarefa', { tarefa: 'leia a decisão D0' })],             // subagente nível 1
    [chama('decisoes', { id: 'D0' })],                                                            // subagente nível 2
    [diz('A decisão D0 falhou: base fora do ar.')],                                               // nível 2 responde
    [diz('Quadro vazio; o neto disse que D0 falhou.')],                                           // nível 1 responde
    [diz('Pronto: tudo deu certo.')],                                                             // principal (mente; a árvore não)
  );
  h.enviar(sessao, 'investigue');
  await h.espera(sessao);
  const nos = achata(h.arvore(sessao).turnos?.[0] ?? h.arvore(sessao));
  const neto = nos.find((n) => n.nome === 'decisoes');
  assert.ok(neto, JSON.stringify(nos));
  assert.equal(neto.resultado, 'falha'); assert.match(neto.motivo, /falhou/);
  const sub2 = nos.find((n) => n.tipo === 'subagente');
  assert.ok(sub2 && neto.prof === sub2.prof + 1, 'o neto fica sob o subagente de nível 2');
  const delegarTopo = nos.find((n) => n.nome === 'delegar_tarefa' && n.prof < sub2.prof);
  assert.ok(delegarTopo && sub2.prof === delegarTopo.prof + 1, 'o subagente 2 fica sob a chamada delegar do principal');
  assert.ok(delegarTopo.falhas_abaixo >= 1, 'a falha sobe como "falhas abaixo"');
  // contexto do modelo principal no último passo: nenhum tool_call_id dos nós do subagente
  const ultimo = rot.pedidos.at(-1).mensagens;
  assert.ok(!ultimo.some((m) => m.role === 'tool' && /_s\d+_/.test(m.tool_call_id || '')), 'nós do subagente não viram mensagem de ferramenta do principal');
  assert.ok(rot.pedidos[2].ferramentas.includes('decisoes') && !rot.pedidos[2].ferramentas.includes('delegar_tarefa'), 'nível 2 não delega mais');
});

test('sem a opção, delegar_tarefa não existe', async () => {
  const { h, rot } = mundo({ subagente: false });
  const { sessao } = h.novaSessao();
  rot.passos.push([diz('ok')]);
  h.enviar(sessao, 'oi'); await h.espera(sessao);
  assert.ok(!rot.pedidos[0].ferramentas.includes('delegar_tarefa'));
});
