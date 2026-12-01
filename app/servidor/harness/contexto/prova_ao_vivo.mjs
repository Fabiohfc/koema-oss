// Harness (D489, onda C) · PROVA AO VIVO do contexto contínuo. Só roda com o Fábio, máquina livre das filas.
//
//   node servidor/harness/contexto/prova_ao_vivo.mjs --url http://127.0.0.1:PORTA   (porta do llama-swap, com o modelo JÁ carregado)
//       [--ab]          também roda o A/B (sessão que cabe na janela, com e sem compactação forçada)
//       [--janela N]    ensaio com janela menor que a do modelo (mais rápido; NÃO vale como prova)
//       [--simulado]    sem modelo nenhum: confere só o encanamento do roteiro (a nota NÃO é nota de modelo)
//
// O que faz: (1) uma chamada curta ao modelo para ler a janela (n_ctx) e a razão tokens/caractere; (2) monta por ROTEIRO, sem
// gerar texto no modelo, uma sessão de 3× a janela (o resumo narrativo de cada compactação é pedido ao modelo de verdade);
// (3) calcula a nota de alcance por código; (4) faz as 20 perguntas de controle ao modelo e dá a nota por texto normalizado.
// Tudo em pasta temporária, com kernel e quadro de mentira: nenhuma pendência, proposta de memória ou arquivo real.
// Não carrega nem descarrega modelo: se não houver modelo pronto, para e avisa.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarHarnessContinuo, resumidorDoMotor } from './contexto.mjs';
import { motorRoteiro, comMedida, ferramentasSimuladas, sessaoSimulada, perguntas, alcance, acertou, enche } from './medicao.mjs';
import { motorLlama } from '../motor.mjs';

const arg = (n) => { const i = process.argv.indexOf(`--${n}`), v = process.argv[i + 1]; return i < 0 ? null : v && !v.startsWith('--') ? v : true; };
const simulado = arg('simulado') === true, url = arg('url'), comAB = arg('ab') === true, janelaPedida = Number(arg('janela')) || null;
if (!simulado && typeof url !== 'string') { console.error('uso: node prova_ao_vivo.mjs --url http://127.0.0.1:PORTA [--ab] [--janela N] | --simulado'); process.exit(2); }
const diz = (delta) => ({ tipo: 'texto', delta });

// Modelo de mentira para --simulado: não sabe nada. Procura no log da sessão o código do pedido (ou o trecho entre « »)
// com sessao_ler busca, relê os eventos seguintes e despeja o que leu junto com o estado fixado. Serve para conferir o
// encanamento (perguntas → turnos → sessao_ler → nota); a nota dele não diz nada sobre modelo nem sobre compactação.
async function* despejador({ mensagens }) {
  const iu = mensagens.findLastIndex((m) => m.role === 'user'), depois = mensagens.slice(iu + 1).filter((m) => m.role === 'tool');
  const tudo = mensagens.map((m) => m.content || '').join('\n'), estado = tudo.slice(tudo.lastIndexOf('[ESTADO DA SESSÃO'));
  const pergunta = /Pedido atual da pessoa \(seq \d+, turno \d+\):\n(.*)/.exec(estado)?.[1] ?? '', termo = /P-\d{3}-[a-f0-9]{6}/.exec(pergunta)?.[0] ?? /«(.+)»/.exec(pergunta)?.[1];
  const chama = (args) => ({ tipo: 'chamada', nome: 'sessao_ler', args: JSON.stringify(args) });
  if (!termo) yield diz(estado);
  else if (depois.length === 0) yield chama({ busca: termo });
  else if (depois.length === 1) { const seq = Number(/\[seq (\d+)\] Pessoa:/.exec(depois[0].content)?.[1]); yield seq ? chama({ de_seq: seq, ate_seq: seq + 12 }) : diz(estado); }
  else yield diz(`${depois.map((m) => m.content).join('\n').slice(0, 3300)}\n${estado}`);
}

const base = fs.mkdtempSync(path.join(os.tmpdir(), 'koema-prova-contexto-'));
const real = simulado ? null : motorLlama({ url, comJanela: true, maxTokens: 500 });

// (1) janela e razão tokens/caractere, de UMA chamada real curta.
let janela = janelaPedida, razao = 0.25;
if (real) {
  const amostra = [{ role: 'system', content: 'Responda apenas: ok' }, { role: 'user', content: `Pedido P-001-abcdef: consulte o item 1 do quadro e guarde o código.\n${enche(8000, 'amostra')}` }];
  let m = null;
  for await (const p of real({ mensagens: amostra, ferramentas: [] })) if (p.tipo === 'medida') m = p;
  if (!m?.contexto) { console.error('o motor não devolveu a contagem de tokens (timings): sem medida real não há prova'); process.exit(2); }
  razao = m.contexto / amostra.reduce((n, x) => n + x.content.length, 0);
  if (!m.janela && !janela) { console.error('o servidor do modelo não informou a janela (n_ctx em /upstream/<modelo>/props). Confira a rota ou passe --janela N.'); process.exit(2); }
  console.log(`janela informada pelo servidor: ${m.janela ?? 'não informada'}${janelaPedida ? ` · usando --janela ${janelaPedida} (ENSAIO, não vale como prova)` : ''} · razão medida: ${razao.toFixed(3)} tokens por caractere`);
  janela ??= m.janela;
} else janela ??= 24000;

const responde = () => (real ? { motor: real } : comMedida(despejador, { janela, razao }));
const resumir = real ? resumidorDoMotor(real) : async ({ texto }) => `Resumo simulado: ${texto.split('\n').filter((l) => l.includes('Pessoa: ')).slice(0, 4).map((l) => l.slice(0, 70)).join(' | ')}`;
function mundo(nome, contexto) {
  const casa = path.join(base, nome), quadro = { pendencias: [] };
  for (const d of ['.koema', 'Koema-area']) fs.mkdirSync(path.join(casa, d), { recursive: true });
  const efeitos = { lerQuadro: () => structuredClone(quadro), kernel: async (n, a) => { if (n === 'koema_quadro') quadro.pendencias.push({ texto: a.texto }); return { ok: true, dado: {} }; } }; // kernel de mentira: nada real
  return (motor) => criarHarnessContinuo({ dir: path.join(casa, 'estado'), raiz: path.join(casa, 'Koema-area'), home: casa, motor, efeitos, resumir, sincronizadas: { pastas: [], falhas: [] },
    leitura: ferramentasSimuladas({ enchimento: 3000 }), limites: { tokensSessao: 1e12 }, contexto: { reserva: Math.min(4096, Math.floor(janela * 0.06)), ...contexto } });
}
// (2) sessão por roteiro até `vezes` × a janela. A medida que o roteiro informa usa a razão real, com 10% de folga.
async function constroi(cria, vezes) {
  const r = motorRoteiro({ janela, razao: razao * 1.1 }), h = cria(r.motor), s = h.novaSessao().sessao;
  h.definirModo(s, 'escrita_aprovada');
  const volume = () => h.logDe(s).eventos().reduce((n, e) => n + String(e.payload.text ?? '').length + String(e.payload.saida ?? '').length, 0) * razao;
  const turnos = await sessaoSimulada(h, r, s, { turnos: 100000, externoDe: 45, ate: (i) => { if (i % 50 === 0) console.log(`  … turno ${i}, ${Math.round(volume())} tokens (${(volume() / janela).toFixed(2)}× a janela)`); return volume() >= vezes * janela; } });
  const ev = h.logDe(s).eventos(), nivel = (n) => ev.filter((e) => e.type === 'context.compacted' && e.payload.nivel === n).length;
  console.log(`sessão montada: ${turnos} turnos, ${ev.length} eventos, ${(volume() / janela).toFixed(2)}× a janela; maior contexto do roteiro ${r.maiorPrompt} tokens; compactações A/B/D/L ${['A', 'B', 'D', 'L'].map(nivel).join('/')}; reinícios ${ev.filter((e) => e.type === 'context.restart').length}`);
  return { h, s };
}
// (4) as perguntas, uma por turno; nota por texto normalizado. Pedido de escrita do modelo, se houver, é negado.
async function pergunta(h, s, lista) {
  const itens = [];
  for (const q of lista) {
    h.enviar(s, `${q.pergunta} Responda só com o valor pedido. Se precisar, releia o trecho com sessao_ler.`);
    await h.espera(s);
    for (let p = h.desde(s).projecoes; p.status === 'waiting_approval'; p = h.desde(s).projecoes) { const a = p.aprovacoes.find((x) => x.estado === 'pendente'); h.responderAprovacao(a.id, { escolha: 'negar', texto: a.texto }); await h.espera(s); }
    const p = h.desde(s).projecoes, t = p.turnos.at(-1), resposta = p.mensagens.filter((m) => m.turno === t.turno && m.papel === 'assistant').map((m) => m.texto).join('\n');
    const certo = t.estado === 'completed' && acertou(resposta, q.resposta);
    itens.push({ pergunta: q.pergunta, gabarito: q.resposta, resposta: resposta.slice(0, 300), turno: t.estado, erro: t.erro, certo });
    console.log(`  ${certo ? 'CERTO ' : 'ERRADO'} · ${q.pergunta} → gabarito ${q.resposta}${t.erro ? ` (turno: ${t.erro})` : ''}`);
  }
  return { nota: itens.filter((x) => x.certo).length, de: itens.length, itens };
}

const relatorio = { quando: new Date().toISOString(), simulado, url: simulado ? null : url, janela, ensaio: Boolean(janelaPedida) || simulado, razao };
console.log(`\n== Prova principal: sessão de 3× a janela (${janela} tokens) ==`);
const cria = mundo('principal', {}), { h, s } = await constroi(cria, 3), ev = h.logDe(s).eventos(), lista = perguntas(ev);
const nAlcance = alcance(h.pacote(s).mensagens, ev, lista, { sessao: s });
console.log(`alcance (por código, sem modelo): ${nAlcance.nota} de ${nAlcance.de}`);
const hv = cria(responde().motor), nAcerto = await pergunta(hv, s, lista);
console.log(`ACERTO ${simulado ? '(SIMULADO: não é nota de modelo) ' : ''}: ${nAcerto.nota} de ${nAcerto.de} · critério: pelo menos 18`);
Object.assign(relatorio, { alcance: { nota: nAlcance.nota, de: nAlcance.de }, acerto: nAcerto, contexto_final: hv.contexto(s).orcamento });
let passou = nAcerto.nota >= 18 && nAcerto.de === 20;

if (comAB) {
  console.log('\n== A/B: sessão que cabe na janela (0,4×), sem compactar × com compactação forçada ==');
  const semCompactar = mundo('ab_sem', { avisar: 0.97, compactar: 0.98, reserva: 0 }), { h: ha, s: sa } = await constroi(semCompactar, 0.4), listaAB = perguntas(ha.logDe(sa).eventos());
  fs.cpSync(path.join(base, 'ab_sem'), path.join(base, 'ab_com'), { recursive: true }); // a MESMA sessão, copiada antes das perguntas
  const comCompactar = mundo('ab_com', { avisar: 0.3, compactar: 0.4, alvo: 0.2, reserva: 0 }); // limiar abaixo do uso da sessão: compacta (A e, se preciso, B) no 1º passo
  const a = await pergunta(semCompactar(responde().motor), sa, listaAB), hb = comCompactar(responde().motor), b = await pergunta(hb, sa, listaAB);
  const compactou = hb.logDe(sa).eventos().some((e) => e.type === 'context.compacted');
  console.log(`A/B: sem compactação ${a.nota}/${a.de} · com compactação forçada ${b.nota}/${b.de} (compactou: ${compactou ? 'sim' : 'NÃO'}) · critério: no máximo 1 acerto a menos`);
  Object.assign(relatorio, { ab: { sem: a, com: b, compactou } });
  passou &&= compactou && b.nota >= a.nota - 1;
}
relatorio.passou = passou && !relatorio.ensaio;
const arquivo = path.join(base, 'relatorio.json');
fs.writeFileSync(arquivo, JSON.stringify(relatorio, null, 2));
console.log(`\n${relatorio.ensaio ? 'ENSAIO (não vale como prova)' : passou ? 'PASSOU' : 'NÃO PASSOU'} · relatório e logs das sessões em ${base}`);
process.exit(relatorio.ensaio || passou ? 0 : 1);
