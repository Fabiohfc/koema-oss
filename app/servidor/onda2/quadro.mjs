// F16 (concluir pendência) e F39 (decompor missão): escrita no quadro SEMPRE pelo kernel (`koema.py mcp`, ferramenta
// koema_quadro), nunca gravando o quadro.json. O kernel não tem `quadro` na linha de comando: a porta é o MCP por stdio.
import fs from 'node:fs';
import path from 'node:path';
import { HOME, limpa, recusa, exigeConfirmacao, roda } from './comum.mjs';
import { caminhosKoema } from '../caminhos_koema.mjs';

const KERNEL = path.join(HOME, '.koema/koema.py');
export const QUADRO_ARQ = caminhosKoema({ casa: HOME }).quadro; // D887-2: ~/.koema/estado/quadro.json (o lugar antigo só enquanto o novo não existe)
const QUADRO = QUADRO_ARQ;
// O kernel guarda só as últimas N de cada lista (BOARD_LIMITS em koema.py:998) e descarta as mais antigas SEM avisar.
// Por isso toda criação aqui confere a vaga antes: passar do teto apagaria pendência antiga do Fábio.
export const TETO = { pendencias: 30, frentes: 15 }; // D959: 12→30 (D491)

// chamadas: [{ acao, ...campos }] → [{ ok, dado | erro }], na ordem. Um processo só, uma linha JSON-RPC por chamada.
export async function kernelQuadro(chamadas, { kernel = KERNEL } = {}) {
  const linhas = [{ jsonrpc: '2.0', id: 0, method: 'initialize', params: { protocolVersion: '2024-11-05', clientInfo: { name: 'koema-canvas' }, capabilities: {} } },
    ...chamadas.map((c, i) => ({ jsonrpc: '2.0', id: i + 1, method: 'tools/call', params: { name: 'koema_quadro', arguments: { ...c, surface: 'koema-canvas' } } }))];
  const r = await roda('python3', [kernel, 'mcp'], { timeout: 40000, entrada: linhas.map((l) => JSON.stringify(l)).join('\n') + '\n' });
  const porId = new Map(r.saida.split('\n').map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter((o) => o && o.id != null).map((o) => [o.id, o]));
  return chamadas.map((_c, i) => {
    const o = porId.get(i + 1), texto = o?.result?.content?.[0]?.text;
    if (!o || o.error || o.result?.isError) return { ok: false, erro: limpa(o?.error?.message || texto || r.erro.split('\n').pop() || 'o kernel não respondeu').slice(0, 300) };
    let d = null; try { d = JSON.parse(texto); } catch { /* recibo ilegível conta como falha */ }
    return d?.ok ? { ok: true, dado: d.data } : { ok: false, erro: 'o kernel recusou o pedido' };
  });
}
const REAL = { lerQuadro: () => JSON.parse(fs.readFileSync(QUADRO, 'utf8')), kernel: kernelQuadro };
const umaLinha = (v, min, max, nome) => (typeof v === 'string' && !/[\u0000-\u001f\u007f]/.test(v) && v.trim().length >= min && v.trim().length <= max) ? v.trim().replace(/\s+/g, ' ') : recusa(400, `${nome}: texto de ${min} a ${max} caracteres, em uma linha`);
const pendencias = (ef) => (ef.lerQuadro().pendencias || []).map((p) => String(p.texto ?? ''));
async function chama(ef, chamadas) {
  const rs = await ef.kernel(chamadas), falhou = rs.findIndex((r) => !r.ok);
  if (falhou >= 0) recusa(502, `o kernel falhou no passo ${falhou + 1} de ${chamadas.length}: ${rs[falhou].erro}`, { feitos: falhou });
  return rs;
}

// A tela manda o texto que mostrou (já sem segredo). O kernel remove TODA pendência que contém o texto: só segue se for exatamente uma.
export async function concluirPendencia(corpo, ef = REAL) {
  const visto = umaLinha(corpo.texto, 1, 300, 'pendência');
  const todas = pendencias(ef), iguais = todas.filter((t) => limpa(t) === visto);
  if (iguais.length !== 1) recusa(iguais.length ? 409 : 404, iguais.length ? 'há mais de uma pendência com esse texto' : 'a pendência não está mais no quadro; atualize');
  const real = iguais[0], atingidas = todas.filter((t) => t.includes(real)).length;
  if (atingidas !== 1) recusa(409, `o kernel removeria ${atingidas} pendências com esse texto; conclua pelo terminal`);
  const resumo = `Concluir a pendência do quadro: "${visto}"`;
  exigeConfirmacao(corpo, resumo);
  const [r] = await chama(ef, [{ acao: 'resolver', texto: real }]);
  if (r.dado?.removidas !== 1) recusa(502, `o kernel removeu ${r.dado?.removidas ?? '?'} pendências (esperado: 1)`);
  return { feito: resumo, desfazer: { rota: '/api/k/o2/pendencia/reabrir', corpo: { texto: visto }, nota: 'volta com a data de agora, no fim da lista' } };
}

export async function reabrirPendencia(corpo, ef = REAL) {
  const texto = umaLinha(corpo.texto, 1, 300, 'pendência'), todas = pendencias(ef);
  if (todas.includes(texto)) recusa(409, 'essa pendência já está no quadro');
  if (todas.length >= TETO.pendencias) recusa(409, `o quadro já tem ${todas.length} pendências (teto ${TETO.pendencias}): criar mais uma apagaria a mais antiga`);
  const resumo = `Criar de novo a pendência no quadro: "${texto}"`;
  exigeConfirmacao(corpo, resumo);
  await chama(ef, [{ acao: 'pendencia', texto }]);
  return { feito: resumo, desfazer: { rota: '/api/k/o2/pendencia/concluir', corpo: { texto } } };
}

const slug = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '');
// A decomposição em si (quais tarefas) vem da tela: a pessoa escreve ou edita a lista. Aqui só se grava o que foi confirmado.
export async function decomporMissao(corpo, ef = REAL) {
  const assunto = umaLinha(corpo.assunto, 3, 200, 'missão');
  if (!Array.isArray(corpo.tarefas) || corpo.tarefas.length < 1 || corpo.tarefas.length > 8) recusa(400, 'tarefas: de 1 a 8 itens');
  const tarefas = corpo.tarefas.map((t, i) => umaLinha(t, 3, 220, `tarefa ${i + 1}`));
  const id = `missao-${slug(assunto)}`;
  if (id === 'missao-') recusa(400, 'missão: precisa de letras ou números');
  const quadro = ef.lerQuadro(), frentes = quadro.frentes || [], pend = quadro.pendencias || [];
  if (frentes.some((f) => f.id === id)) recusa(409, `já existe a frente [${id}]`);
  if (frentes.length >= TETO.frentes) recusa(409, `o quadro já tem ${frentes.length} frentes (teto ${TETO.frentes}): abrir outra apagaria a mais antiga`);
  const vaga = TETO.pendencias - pend.length;
  if (tarefas.length > vaga) recusa(409, `o quadro tem ${pend.length} pendências (teto ${TETO.pendencias}): cabem ${Math.max(0, vaga)} tarefas, não ${tarefas.length}. Gravar apagaria as mais antigas`);
  const n = tarefas.length;
  const resumo = `Criar no quadro a frente [${id}] "${assunto}" com ${n} tarefa${n === 1 ? '' : 's'}:\n${tarefas.map((t, i) => `${i + 1}. ${t}`).join('\n')}`;
  exigeConfirmacao(corpo, resumo);
  await chama(ef, [{ acao: 'frente', id, assunto, status: 'aberta', proximo: tarefas[0] }, ...tarefas.map((t, i) => ({ acao: 'pendencia', texto: `[${id}] ${i + 1}/${n}: ${t}` }))]);
  return { feito: resumo, id, desfazer: { rota: '/api/k/o2/missao/desfazer', corpo: { id } } };
}

export async function desfazerMissao(corpo, ef = REAL) {
  const id = /^missao-[a-z0-9-]{1,40}$/.test(corpo.id || '') ? corpo.id : recusa(400, 'id de missão inválido');
  const quadro = ef.lerQuadro();
  if (!(quadro.frentes || []).some((f) => f.id === id)) recusa(404, `a frente [${id}] não está aberta`);
  const n = (quadro.pendencias || []).filter((p) => String(p.texto).includes(`[${id}] `)).length;
  const resumo = `Fechar a frente [${id}] e remover as ${n} pendências dela`;
  exigeConfirmacao(corpo, resumo);
  await chama(ef, [...(n ? [{ acao: 'resolver', texto: `[${id}] ` }] : []), { acao: 'fechar', id }]);
  return { feito: resumo };
}
