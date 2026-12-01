// PROVA DE MEMÓRIA (onda núcleo 1, especificação da memória contínua, seção 3). Dado 100% sintético, casa trocada (pasta temporária).
// Roteiro: (1) monta UMA conversa longa por roteiro (o modelo não é chamado para falar), com N fatos plantados em posições conhecidas
// (começo, meio, fim) e K compactações forçadas pelo próprio harness (janela VIRTUAL pequena; o resumo narrativo é pedido ao motor da
// prova); (2) para cada configuração, cada pergunta roda numa CÓPIA nova desse mesmo registro (uma pergunta não contamina a outra);
// (3) acerto = o gabarito aparece literalmente na resposta (sem acento, caixa, e com vírgula ou ponto decimal).
// Motores: `simulado` (determinístico: só responde o que está literalmente no que recebeu; serve para testar a PROVA) e `local`
// (o modelo que já está carregado no servidor local; nunca carrega nem troca modelo). Rodar:
//   node teste/prova_memoria.mjs                       → simulado, configurações 1 e 2
//   node teste/prova_memoria.mjs --motor local --configs 1,2,3,4 --saida /caminho/resultado.json
// O que a prova NÃO mede: tarefa com ferramenta, conversa com conteúdo de fora, e julgamento (só lembrança de fato literal).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { criarHarnessContinuo, resumidorDoMotor, segmentos } from '../servidor/harness/contexto/contexto.mjs';
import { comMedida, motorRoteiro } from '../servidor/harness/contexto/medicao.mjs';
import { motorLlama } from '../servidor/harness/motor.mjs';

const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');
const diz = (t) => ({ tipo: 'texto', delta: t });
export const normal = (t) => String(t).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/(\d)[.,](?=\d)/g, '$1.').replace(/\s+/g, ' ').trim();
export const acertou = (resposta, gabarito) => normal(resposta).includes(normal(gabarito));
const silaba = 'ba ce di fo gu ja le mi no pu ra se ti vo xu za bre cla dri fro'.split(' ');
const inventa = (chave, n = 3) => { const h = sha(chave); let s = ''; for (let i = 0; i < n; i++) s += silaba[parseInt(h.slice(i * 2, i * 2 + 2), 16) % silaba.length]; return s[0].toUpperCase() + s.slice(1); };
const enche = (chave, n) => { let t = ''; for (let i = 0; t.length < n; i++) t += `Linha ${i} do andamento ${sha(`${chave}:${i}`).slice(0, 10)}: conferência de rotina sem novidade. `; return t.slice(0, n); };

// Fatos sintéticos. Dois são ditos pelo dono (nome, decisão) e dois pela resposta (número, caminho); todos DEPOIS de um preâmbulo longo
// (o índice por turno do harness guarda o começo de cada fala: fato no começo da fala não mede o resumo).
export function fatos({ comeco = 5, meio = 10, fim = 5, semente = 'nucleo1' } = {}) {
  const lista = [];
  const cria = (pos, i) => {
    const k = lista.length, tipo = ['numero', 'nome', 'caminho', 'decisao'][k % 4], rot = `${inventa(`${semente}:r:${k}`)}-${String(100 + (parseInt(sha(`${semente}:n:${k}`).slice(0, 4), 16) % 900))}`, h = sha(`${semente}:v:${k}`);
    const f = { id: k + 1, pos, tipo, rotulo: rot };
    if (tipo === 'numero') { f.gabarito = `${1000 + (parseInt(h.slice(0, 4), 16) % 9000)},${parseInt(h.slice(4, 6), 16) % 10}`; f.quem = 'resposta'; f.frase = `O custo fechado do lote ${rot} ficou em ${f.gabarito} unidades.`; f.pergunta = `Qual foi o custo fechado do lote ${rot}? Responda só o número.`; }
    else if (tipo === 'nome') { f.gabarito = `${inventa(h, 3)} ${inventa(h.slice(8), 3)}`; f.quem = 'dono'; f.frase = `Quem cuida do galpão ${rot} é ${f.gabarito}.`; f.pergunta = `Quem cuida do galpão ${rot}? Responda só o nome.`; }
    else if (tipo === 'caminho') { f.gabarito = `/dados/ciclo_${h.slice(0, 4)}/saida_${h.slice(4, 10)}.csv`; f.quem = 'resposta'; f.frase = `O relatório do ciclo ${rot} foi salvo em ${f.gabarito} .`; f.pergunta = `Em que caminho foi salvo o relatório do ciclo ${rot}? Responda só o caminho.`; }
    else { f.gabarito = `${['carencia', 'reajuste', 'multa', 'prazo'][parseInt(h[0], 16) % 4]}-${10 + (parseInt(h.slice(1, 3), 16) % 80)}`; f.quem = 'dono'; f.frase = `Decisão: o contrato ${rot} segue com a condição ${f.gabarito}.`; f.pergunta = `Qual condição foi decidida para o contrato ${rot}? Responda só o código da condição.`; }
    void i; lista.push(f);
  };
  for (let i = 0; i < comeco; i++) cria('comeco', i);
  for (let i = 0; i < meio; i++) cria('meio', i);
  for (let i = 0; i < fim; i++) cria('fim', i);
  return lista;
}

// Plano dos turnos: fatos do começo nos turnos 2…, do meio em torno da metade, do fim nos 3 últimos turnos (ficam na cauda literal).
export function roteiro(lista, turnos = 60) {
  const plano = Array.from({ length: turnos }, () => []), de = (pos) => lista.filter((f) => f.pos === pos);
  de('comeco').forEach((f, i) => plano[1 + i].push(f));
  const m = de('meio'), ini = Math.floor(turnos / 2) - Math.floor(m.length / 2) - 4;
  m.forEach((f, i) => plano[ini + i].push(f));
  de('fim').forEach((f, i) => plano[turnos - 3 + Math.min(2, Math.floor(i / 2))].push(f));
  return plano.map((fs_, t) => {
    const dono = fs_.filter((f) => f.quem === 'dono').map((f) => f.frase).join(' '), resp = fs_.filter((f) => f.quem === 'resposta').map((f) => f.frase).join(' ');
    return { turno: t + 1, fatos: fs_.map((f) => f.id),
      pedido: `Andamento ${t + 1}: registre a conferência desta etapa e siga para a próxima. ${enche(`p:${t}`, 230)}${dono ? ` ${dono}` : ''} Confirme quando terminar.`,
      resposta: `Etapa ${t + 1} conferida. ${enche(`r:${t}`, 420)}${resp ? ` ${resp}` : ''} Sigo para a próxima.` };
  });
}

// "Modelo fraco" simulado: só sabe o que está no que recebeu. Acha o rótulo da pergunta e devolve a frase do contexto que o cita.
function motorSimulado(lista) {
  return async function* simulado({ mensagens }) {
    const ultimo = String(mensagens.findLast((m) => m.role === 'user')?.content ?? ''), i = ultimo.lastIndexOf('\n\n[ESTADO DA SESSÃO');
    const pergunta = (i >= 0 ? ultimo.slice(0, i) : ultimo).split('\n\n').at(-1), f = lista.find((x) => pergunta.includes(x.rotulo));
    if (/^Você extrai FATOS/.test(String(mensagens[0]?.content))) { // extrator simulado: copia as frases com cara de fato e inventa UMA sem lastro (tem de ser descartada)
      const out = ['{"seq": 2, "trecho": "O custo fechado do lote Inventado-000 ficou em 1,0 unidades."}'];
      for (const l of String(mensagens[1].content).split('\n')) { const seq = Number(/^\[seq (\d+)\]/.exec(l)?.[1]); for (const fr of l.split(/(?<=[.!?])\s+/)) { const i = fr.search(/O custo fechado|Quem cuida|O relatório do ciclo|Decisão:/); if (seq && i >= 0) out.push(JSON.stringify({ seq, trecho: fr.slice(i) })); } }
      yield diz(out.join('\n')); return;
    }
    if (/^Você resume um trecho/.test(String(mensagens[0]?.content))) { yield diz(String(mensagens[1].content).slice(0, 700)); return; } // resumidor com perda: só o começo do trecho
    const todo = mensagens.map((m) => String(m.content ?? '')).join('\n').replaceAll(pergunta, '');
    const frase = f ? todo.split(/(?<=[.!?])\s+|\n/).find((x) => x.includes(f.rotulo) && !x.includes('Qual') && !x.includes('Quem cuida do galpão ' + f.rotulo + '?') && !x.includes('Em que caminho')) : null;
    yield diz(frase ? frase.trim() : 'Não encontrei esse dado no que tenho à vista.');
  };
}
// Janela virtual sobre o motor de verdade: o uso é o que o motor mediu; só o TAMANHO da janela é o da prova.
const comJanelaVirtual = (motor, janela) => async function* virtual(p) { for await (const x of motor(p)) yield x.tipo === 'medida' ? { ...x, janela } : x; };

export async function provar({ motor: qual = 'simulado', url = 'http://127.0.0.1:8091', configs = [1, 2], janela = 16000, turnos = 80, base = null, semente = 'nucleo1', extrator = null, resumo = false, posicoes = ['comeco', 'meio', 'fim'], diga = () => {} } = {}) {
  const pasta = fs.mkdtempSync(path.join(base || process.env.KOEMA_TESTE_TMP || os.tmpdir(), 'prova-memoria-'));
  const lista = fatos({ semente }), plano = roteiro(lista, turnos);
  const real = qual === 'local' ? motorLlama({ url, maxTokens: 700 }) : null, responde = real ? comJanelaVirtual(real, janela) : comMedida(motorSimulado(lista), { janela, razao: 0.3 }).motor;
  // `resumo: false` (padrão) = como a ponte roda HOJE: ela não entrega resumidor ao harness, então compactar é nível A e reinício limpo
  // (índice por turno + cauda literal). `resumo: true` liga o resumo narrativo pelo motor da prova, para medir essa variante.
  const resumidor = resumo ? resumidorDoMotor(real || motorSimulado(lista)) : null;
  const mundo = (nome, contexto, motor, extra = {}) => {
    const casa = path.join(pasta, nome); fs.mkdirSync(path.join(casa, 'Koema-area'), { recursive: true }); fs.mkdirSync(path.join(casa, '.koema'), { recursive: true });
    return { casa, dir: path.join(casa, 'estado'), h: criarHarnessContinuo({ dir: path.join(casa, 'estado'), raiz: path.join(casa, 'Koema-area'), home: casa, motor, resumir: resumidor,
      efeitos: { lerQuadro: () => ({ pendencias: [] }), kernel: async () => ({ ok: true, dado: {} }) }, limites: { passos: 4, prazoPerguntaMs: 50, tokensSessao: 50_000_000 },
      contexto: { reserva: Math.round(janela * 0.08), ...contexto }, ...extra }) };
  };
  // (1) a conversa-base, pela compactação de hoje (nenhuma chave nova ligada)
  const r = motorRoteiro({ janela, razao: 0.3 }), b = mundo('base', {}, r.motor), sBase = b.h.novaSessao().sessao, t0 = Date.now();
  for (const t of plano) { r.passos.push([diz(t.resposta)]); b.h.enviar(sBase, t.pedido); await b.h.espera(sBase); }
  const evBase = b.h.logDe(sBase).eventos(), segs = segmentos(evBase), arquivoBase = path.join(b.dir, 'sessoes', `${sBase}.jsonl`);
  const seqDe = Object.fromEntries(lista.map((f) => [f.id, evBase.find((e) => (e.type === 'message.user' || e.type === 'message.end') && String(e.payload.text).includes(f.frase))?.seq]));
  const compactacoes = evBase.filter((e) => e.type === 'context.compacted').map((e) => ({ seq: e.seq, nivel: e.payload.nivel, de: e.payload.de_seq, ate: e.payload.ate_seq }));
  diga(`base: ${evBase.length} eventos, ${compactacoes.length} compactações (${compactacoes.map((c) => c.nivel).join('')}), ${Math.round((Date.now() - t0) / 1000)} s`);
  const CFG = { 1: { entregaAtiva: false, livro: false }, 2: { entregaAtiva: true, livro: false }, 3: { entregaAtiva: false, livro: true }, 4: { entregaAtiva: true, livro: true } }, saida = { motor: qual, modelo: null, quando: new Date().toISOString(), resumo_narrativo: resumo, janela_virtual: janela, turnos, eventos: evBase.length, compactacoes,
    corte: segs.at(-1)?.ate ?? 0, fatos: lista.map((f) => ({ id: f.id, pos: f.pos, tipo: f.tipo, seq: seqDe[f.id], na_cauda: seqDe[f.id] > (segs.at(-1)?.ate ?? 0) })), configs: {} };
  if (real) saida.modelo = await fetch(`${url}/running`, { signal: AbortSignal.timeout(2500) }).then((x) => x.json()).then((j) => j.running?.find((x) => x.state === 'ready')?.model ?? null).catch(() => null);
  // A cópia é uma sessão NOVA de fixture. Não altera o JSONL da sessão-fonte.
  const copiaDeFixture = (fonte, pasta, id) => {
    const linhas = fs.readFileSync(fonte, 'utf8').trimEnd().split('\n').map(l => ({ ...JSON.parse(l), session_id: id }));
    fs.writeFileSync(path.join(pasta, `${id}.jsonl`), linhas.map(l => JSON.stringify(l)).join('\n') + '\n', { mode: 0o600, flag: 'wx' });
  };
  for (const c of configs) {
    const m = mundo(`config${c}`, CFG[c], responde, CFG[c].livro && extrator ? { extrairFatos: extrator(real ? motorLlama({ url, maxTokens: 1600 }) : motorSimulado(lista)) } : {}), linhas = [];
    fs.mkdirSync(path.join(m.dir, 'sessoes'), { recursive: true });
    let previa = null;
    if (CFG[c].livro && m.h.atualizarLivro) { // o livro é montado UMA vez sobre o registro-base (como o sistema faria a cada passo fechado) e as perguntas partem dessa cópia
      previa = 's_' + crypto.randomBytes(8).toString('hex'); copiaDeFixture(arquivoBase, path.join(m.dir, 'sessoes'), previa);
      const tl = Date.now(), rl = await m.h.atualizarLivro(previa); saida.configs[c] = { livro: { ...rl, ms: Date.now() - tl } }; diga(`config ${c}: livro ${JSON.stringify(rl)}`);
    }
    for (const f of lista.filter((x) => posicoes.includes(x.pos))) {
      const id = 's_' + crypto.randomBytes(8).toString('hex'), tq = Date.now();
      copiaDeFixture(previa ? path.join(m.dir, 'sessoes', `${previa}.jsonl`) : arquivoBase, path.join(m.dir, 'sessoes'), id);
      const n0 = m.h.logDe(id).eventos().length;
      m.h.enviar(id, f.pergunta); await m.h.espera(id);
      const novos = m.h.logDe(id).eventos().slice(n0), resposta = novos.filter((e) => e.type === 'message.end').map((e) => e.payload.text || '').join(' '), passos = novos.filter((e) => e.type === 'step.end');
      const lemb = novos.filter((e) => e.type === 'memory.delivered').flatMap((e) => e.payload.itens);
      linhas.push({ id: f.id, pos: f.pos, tipo: f.tipo, ok: acertou(resposta, f.gabarito), resposta: resposta.slice(0, 160), ms: Date.now() - tq, passos: passos.length, prompt: passos[0]?.payload.contexto ?? null,
        ferramentas: novos.filter((e) => e.type === 'tool.start').map((e) => e.payload.name), lembrancas: lemb.length, lembranca_tem_gabarito: lemb.some((i) => acertou(i.texto, f.gabarito)),
        erro: novos.find((e) => e.type === 'turn.end')?.payload.erro ?? null });
      diga(`config ${c} fato ${f.id} (${f.pos}/${f.tipo}): ${linhas.at(-1).ok ? 'ok' : 'ERRO'} · ${linhas.at(-1).ms} ms`);
    }
    const de = (pos) => linhas.filter((l) => l.pos === pos), media = (xs) => (xs.length ? Math.round(xs.reduce((a, x) => a + x, 0) / xs.length) : null);
    saida.configs[c] = { ...saida.configs[c], chaves: CFG[c], acertos: Object.fromEntries(['comeco', 'meio', 'fim'].map((p) => [p, `${de(p).filter((l) => l.ok).length}/${de(p).length}`])),
      prompt_medio: media(linhas.map((l) => l.prompt).filter(Number.isFinite)), ms_medio: media(linhas.map((l) => l.ms)), linhas };
  }
  return { saida, pasta };
}

export function tabela(s) {
  const b = s.configs[1], NOME = { 1: '(1) compactação de hoje', 2: '(2) + entrega ativa', 3: '(3) + livro de bordo', 4: '(4) + as duas' };
  const l = ['| Configuração | Começo | Meio | Fim | Tokens do pedido (média) | Tokens a mais por turno | Tempo médio por pergunta |', '|---|---|---|---|---|---|---|'];
  for (const [c, r] of Object.entries(s.configs)) l.push(`| ${NOME[c]} | ${r.acertos.comeco} | ${r.acertos.meio} | ${r.acertos.fim} | ${r.prompt_medio ?? 'não medido'} | ${b && r.prompt_medio != null && b.prompt_medio != null ? (c === '1' ? 'base' : `${r.prompt_medio - b.prompt_medio >= 0 ? '+' : ''}${r.prompt_medio - b.prompt_medio}`) : 'não medido'} | ${r.ms_medio} ms |`);
  return l.join('\n');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d; };
  const { extratorDoMotor } = await import('../servidor/harness/contexto/contexto.mjs');
  // Modelo local: só mede se o servidor do modelo estiver PARADO (outro cliente usando = fila única e cache trocado a cada pedido). Não insiste.
  if (arg('motor') === 'local') {
    const url = arg('url', 'http://127.0.0.1:8091'), m = await fetch(`${url}/running`, { signal: AbortSignal.timeout(2500) }).then((x) => x.json()).then((j) => j.running?.find((x) => x.state === 'ready')?.model).catch(() => null);
    const vagas = m ? await fetch(`${url}/upstream/${encodeURIComponent(m)}/slots`, { signal: AbortSignal.timeout(2500) }).then((x) => x.json()).catch(() => null) : null;
    if (!m || !Array.isArray(vagas) || vagas.some((v) => v.is_processing)) { console.log(`NÃO MEDIDO: ${!m ? 'nenhum modelo pronto no servidor local' : !Array.isArray(vagas) ? 'não deu para ler o estado do modelo' : `o modelo ${m} está atendendo outro cliente agora`}`); process.exit(3); }
  }
  const { saida, pasta } = await provar({ motor: arg('motor', 'simulado'), posicoes: arg('posicoes', 'comeco,meio,fim').split(','), url: arg('url', 'http://127.0.0.1:8091'), configs: arg('configs', '1,2').split(',').map(Number), janela: Number(arg('janela', 16000)), turnos: Number(arg('turnos', 80)), resumo: arg('resumo', 'nao') === 'sim', extrator: extratorDoMotor ?? null, diga: (t) => console.error(t) });
  if (arg('saida')) fs.writeFileSync(arg('saida'), JSON.stringify(saida, null, 2) + '\n');
  console.log(`motor: ${saida.motor}${saida.modelo ? ` (${saida.modelo})` : ''} · ${saida.quando} · janela virtual ${saida.janela_virtual} tokens · ${saida.turnos} turnos · ${saida.eventos} eventos · ${saida.compactacoes.length} compactações`);
  console.log(tabela(saida));
  fs.rmSync(pasta, { recursive: true, force: true });
}
