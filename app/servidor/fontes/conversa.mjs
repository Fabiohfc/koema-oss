// Onda servidor 2 · conversar por uma fonte cadastrada (por chave de API ou por servidor local em outro endereço).
// Duas peças:
//   clienteMensagens  fala os dois protocolos (compatível com OpenAI; Anthropic) com resposta em partes e devolve o MESMO fluxo que o
//                     motor local do harness (`harness/motor.mjs`): texto · raciocinio · chamada · medida · fim. Só `fetch`.
//   criarConversaPorFonte  guarda qual fonte e modelo cada conversa escolheu e entrega um `motor` para a ponte pôr na frente do motor local.
// Regras que valem aqui, e não na tela:
//   - a chave é lida do cofre NA HORA de cada chamada, vai só no cabeçalho e nunca entra em registro, erro ou arquivo;
//   - toda chamada passa por `fontes.paraUso` (fonte ligada, conversa confidencial só com fonte desta máquina = 403, fila de teste = 423);
//   - antes de mandar para FORA desta máquina, o texto que iria é conferido pela régua de confidencial (`detectar`): achou, marca a conversa e recusa 403;
//   - ferramentas só seguem para fora desta máquina se o dono ligou na fonte (`fontes.ferramentas`, com o texto exato); senão, só texto;
//   - redirecionamento nunca é seguido (a chave iria para outro endereço) e o corpo do erro do provedor nunca é repassado inteiro.
import fs from 'node:fs';
import path from 'node:path';
import { custoInformado } from '../harness/log.mjs';
import { PROTOCOLOS, RECUSA_CONFIDENCIAL } from './fontes.mjs';
import { deDataUrl, imagensDeFerramenta } from './visao.mjs';
import { ID_SESSAO } from '../harness/log.mjs';
import { reterLeiturasReservadas } from '../harness/contexto_reservado.mjs';
import { limpa, tenta, recusa as recusaPadrao } from '../onda2/comum.mjs';

// resposta: até chegar o primeiro byte; silencio: entre um pedaço e o seguinte. O teto do turno inteiro é do harness.
// shortcut: 120 s para o primeiro byte cobre servidor local que carrega o modelo no primeiro pedido; valor de partida, não medido com provedor de verdade
export const TEMPOS = Object.freeze({ resposta: 120_000, silencio: 90_000 });
// Onda modelos e entradas (item 3) · esforço de raciocínio, por conversa. Só vai quando o dono escolheu; sem escolha, nada é enviado (vale o padrão
// do modelo). Cada protocolo no campo que usa: compatível com OpenAI = `reasoning_effort`; Anthropic = `output_config.effort`.
import { prepararEsforco, observarEsforco, fecharEsforco } from '../harness/motor.mjs';

export const ESFORCOS = Object.freeze({ baixo: 'low', medio: 'medium', alto: 'high' });
const FIM_ANTHROPIC = { end_turn: 'stop', stop_sequence: 'stop', max_tokens: 'length', tool_use: 'tool_calls' };

// O histórico do harness está no formato compatível com OpenAI. No Anthropic: o sistema sai da lista, a chamada de ferramenta vira bloco
// `tool_use` e o resultado vira bloco `tool_result` numa mensagem do usuário; mensagens seguidas do mesmo papel se juntam.
export function paraAnthropic(mensagens) {
  const out = [], poe = (role, bloco) => { if (out.at(-1)?.role === role) out.at(-1).content.push(bloco); else out.push({ role, content: [bloco] }); };
  for (const m of mensagens) {
    // onda servidor 3: mensagem com partes (texto e imagem em `data:`): a imagem vira bloco `image` em base64; parte desconhecida não segue
    if (m.role === 'user' && Array.isArray(m.content)) { for (const p of m.content) { const b = p?.type === 'text' ? (p.text ? { type: 'text', text: String(p.text) } : null) : p?.type === 'image_url' ? deDataUrl(p.image_url?.url) : null; if (b) poe('user', b); } }
    else if (m.role === 'user' && m.content) poe('user', { type: 'text', text: String(m.content) });
    else if (m.role === 'assistant') {
      if (m.content) poe('assistant', { type: 'text', text: String(m.content) });
      for (const c of m.tool_calls || []) poe('assistant', { type: 'tool_use', id: c.id, name: c.function.name, input: tenta(() => JSON.parse(c.function.arguments || '{}'), {}) ?? {} });
    } else if (m.role === 'tool') poe('user', { type: 'tool_result', tool_use_id: m.tool_call_id, content: String(m.content ?? '') });
  }
  return { system: mensagens.filter((m) => m.role === 'system').map((m) => String(m.content ?? '')).join('\n\n'), messages: out };
}

// Conselho 2 (2) · fonte FORA desta máquina com ferramentas desligadas: não segue nada do que ferramenta trouxe. Sai o resultado de
// ferramenta, a chamada (vira o marcador), o bloco de resumos do começo da conversa e o bloco [ESTADO] (os dois são derivados do registro,
// com o que as ferramentas leram). Fica o que você escreveu e o texto das respostas.
export const RETIDO = '[retido por política: fonte fora desta máquina sem ferramentas; o dono libera no seletor de modelo]';
const ESTADO = /\[ESTADO DA SESSÃO[\s\S]*?\[\/ESTADO\]/g;
// Conselho 3 (7): sai só o BLOCO de resumos (do cabeçalho ao último fecho), não a mensagem inteira: o montador do contexto cola os pedidos
// seguintes do dono na mesma mensagem. Bloco sem fecho (cortado) = retém a mensagem inteira, como antes.
// Conselho 4 (R4): do cabeçalho ao PRIMEIRO fecho. O montador (harness/contexto) garante que o fecho não aparece dentro do bloco, então o primeiro
// é o de verdade; o que o dono escreveu depois (mesmo citando `[/RESUMOS]`) não é engolido nem usado para esticar o bloco.
const RESUMOS = /^\[RESUMOS DA SESSÃO[\s\S]*?\[\/RESUMOS\]/;
const semDerivado = (t) => (/^\[RESUMOS DA SESSÃO/.test(t) ? (RESUMOS.test(t) ? t.replace(RESUMOS, RETIDO) : RETIDO) : t).replace(ESTADO, RETIDO);
// Conselho 3 (5) · fonte de fora em "só texto": o histórico EXTERNO começa novo no ponto em que a conversa passou para ela. Do registro, só o
// que veio depois de `desde`: o que o dono escreveu e o texto das respostas (nenhuma resposta anterior vai, nem a que copiou resultado de
// ferramenta). O sistema e as imagens do pedido em curso vêm de `mensagens`. O histórico local do dono não muda.
export function daquiEmDiante(mensagens, eventos, desde) {
  const out = mensagens.filter((m) => m.role === 'system');
  for (const e of eventos) {
    if (e.seq <= desde) continue;
    const t = typeof e.payload?.text === 'string' ? e.payload.text : '';
    if (e.type === 'message.user') { if (out.at(-1)?.role === 'user') out.at(-1).content += `\n\n${t}`; else out.push({ role: 'user', content: t }); }
    else if (e.type === 'message.end' && t) out.push({ role: 'assistant', content: t });
  }
  const ultimo = mensagens.findLast((m) => m.role === 'user'), imgs = Array.isArray(ultimo?.content) ? ultimo.content.filter((p) => p?.type === 'image_url') : [];
  if (imgs.length && out.at(-1)?.role === 'user') out.at(-1).content = [{ type: 'text', text: out.at(-1).content }, ...imgs];
  return out;
}
export function soTexto(mensagens) {
  const out = [];
  for (const m of mensagens) {
    if (m.role === 'tool') continue;
    if (m.role === 'assistant' && m.tool_calls?.length) { out.push({ role: 'assistant', content: [m.content, RETIDO].filter(Boolean).join('\n') }); continue; }
    if (m.role === 'user' && typeof m.content === 'string') { out.push({ ...m, content: semDerivado(m.content) }); continue; }
    if (m.role === 'user' && Array.isArray(m.content)) { out.push({ ...m, content: m.content.map((p) => (p?.type === 'text' ? { ...p, text: semDerivado(String(p.text ?? '')) } : p)) }); continue; }
    out.push(m);
  }
  return out;
}

// O que o provedor disse ao recusar, em uma linha: a classe pelo status e, se houver, o começo da mensagem dele, sem a chave.
function motivoDoErro(status, erro, chave) {
  let dito = String(typeof erro === 'string' ? erro : erro?.message ?? '');
  if (chave) dito = dito.split(chave).join('•••'); // antes de qualquer corte: a chave inteira some mesmo que o provedor a repita
  dito = limpa(dito).replace(/\s+/g, ' ').trim();
  const classe = status === 401 || status === 403 ? 'a fonte recusou a chave' : status === 404 ? 'a fonte não conhece este modelo ou este endereço'
    : status === 429 ? 'a fonte limitou o uso (chamadas demais ou sem crédito)' : status >= 500 ? 'a fonte está com erro do lado dela' : 'a fonte recusou o pedido';
  return `${classe} (${status})${dito ? `: ${dito.slice(0, 160)}` : ''}`;
}
const erroDoCorpo = (texto) => { const j = tenta(() => JSON.parse(texto), null); return j?.error ?? j?.message ?? ''; };

async function* comUltimaLinha(body) { yield* body.pipeThrough(new TextDecoderStream()); yield '\n'; }

// → fluxo de { tipo: 'texto' | 'raciocinio', delta } · { tipo: 'chamada', nome, args } · { tipo: 'medida', tokens, entrada, contexto, custo? } · { tipo: 'fim', motivo }
async function* clienteMensagensBruto({ protocolo = 'openai', base, chave = null, modelo, mensagens, ferramentas = [], sinal, buscar = fetch, maxTokens, tempos = {}, esforco = null, contrato, adaptador = 'fonte' }) {
  const T = { ...TEMPOS, ...tempos }, anth = protocolo === 'anthropic', ctl = new AbortController();
  let relogio = null, venceu = null;
  const arma = (ms, motivo) => { clearTimeout(relogio); relogio = setTimeout(() => { venceu = motivo; ctl.abort(); }, ms); relogio.unref?.(); };
  const a = anth ? paraAnthropic(mensagens) : null;
  const medicao = prepararEsforco(adaptador, modelo, esforco, contrato), nivel = medicao?.solicitado?.valor;
  const corpo = (comUso) => JSON.stringify(anth
    ? { model: modelo, stream: true, max_tokens: maxTokens ?? 4096, ...(nivel ? { output_config: { effort: nivel } } : {}), ...(a.system ? { system: a.system } : {}), messages: a.messages,
      ...(ferramentas.length ? { tools: ferramentas.map((f) => ({ name: f.function.name, description: f.function.description, input_schema: f.function.parameters })) } : {}) }
    // shortcut: sem `max_tokens` por padrão no compatível com OpenAI (há provedor que só aceita `max_completion_tokens`); o teto é o tempo do turno
    : { model: modelo, stream: true, ...(maxTokens ? { max_tokens: maxTokens } : {}), ...(nivel ? { reasoning_effort: nivel } : {}), messages: mensagens, ...(ferramentas.length ? { tools: ferramentas, tool_choice: 'auto' } : {}), ...(comUso ? { stream_options: { include_usage: true } } : {}) });
  const pede = (comUso) => buscar(`${base}/${anth ? 'messages' : 'chat/completions'}`, { method: 'POST', redirect: 'manual', signal: sinal ? AbortSignal.any([sinal, ctl.signal]) : ctl.signal,
    headers: { 'content-type': 'application/json', accept: 'text/event-stream', ...PROTOCOLOS[protocolo].cabecalhos(chave) }, body: corpo(comUso) });
  try {
    arma(T.resposta, `a fonte não respondeu em ${Math.round(T.resposta / 1000)} s`);
    let r = await pede(true);
    // servidor compatível que não conhece `stream_options` responde 400: uma segunda tentativa sem o campo (fica sem a contagem de tokens)
    if (r.status === 400 && !anth && !nivel) { await r.body?.cancel?.().catch(() => {}); r = await pede(false); }
    if (r.status >= 300 && r.status < 400) throw new Error('a fonte redirecionou para outro endereço: nada foi seguido (a chave não acompanha redirecionamento)');
    if (!r.ok || !r.body) throw new Error(motivoDoErro(r.status, erroDoCorpo(await r.text().catch(() => '')), chave));
    const chamadas = [], uso = { entrada: null, saida: null, custo: null };
    let resto = '', fim = null, terminou = false, temTexto = false, divergiu = false;
    for await (const parte of comUltimaLinha(r.body)) {
      arma(T.silencio, `a fonte parou de responder por ${Math.round(T.silencio / 1000)} s`);
      const linhas = (resto + parte).split('\n'); resto = linhas.pop();
      if (resto.length > 1 << 20) throw new Error('a fonte mandou uma linha grande demais');
      for (const l of linhas) {
        if (!l.startsWith('data:')) continue;
        if (l.slice(5).trim() === '[DONE]') { terminou = true; continue; }
        const o = tenta(() => JSON.parse(l.slice(5)), null);
        if (!o) continue;
        const devolvido = anth ? o.message?.model : o.model;
        if (medicao && typeof devolvido === 'string' && devolvido !== modelo) divergiu = true;
        observarEsforco(medicao, o.usage);
        if (o.type === 'message_stop') terminou = true;
        if (o.error || o.type === 'error') throw new Error(motivoDoErro(502, o.error, chave));
        if (anth) {
          const d = o.delta || {};
          if (o.type === 'message_start') uso.entrada = (Number(o.message?.usage?.input_tokens) || 0) + (Number(o.message?.usage?.cache_read_input_tokens) || 0);
          else if (o.type === 'content_block_start' && o.content_block?.type === 'tool_use') chamadas[o.index] = { nome: String(o.content_block.name ?? ''), args: '' };
          else if (o.type === 'content_block_delta') {
            if (d.type === 'text_delta' && d.text) { temTexto = true; yield { tipo: 'texto', delta: d.text }; }
            else if (d.type === 'thinking_delta' && d.thinking) yield { tipo: 'raciocinio', delta: d.thinking };
            else if (d.type === 'input_json_delta' && chamadas[o.index]) chamadas[o.index].args += d.partial_json || '';
          } else if (o.type === 'message_delta') { if (d.stop_reason) fim = FIM_ANTHROPIC[d.stop_reason] ?? String(d.stop_reason); uso.saida = Number(o.usage?.output_tokens) || uso.saida; }
        } else {
          const d = o.choices?.[0]?.delta || {};
          if (o.choices?.[0]?.finish_reason) fim = String(o.choices[0].finish_reason);
          if (d.reasoning_content) yield { tipo: 'raciocinio', delta: d.reasoning_content };
          if (d.content) { temTexto = true; yield { tipo: 'texto', delta: d.content }; }
          for (const c of d.tool_calls || []) {
            const alvo = (chamadas[c.index ?? 0] ||= { nome: '', args: '' });
            if (c.function?.name) alvo.nome += c.function.name;
            if (c.function?.arguments) alvo.args += c.function.arguments;
          }
          if (o.usage) {
            if (o.usage.prompt_tokens != null) uso.entrada = Number(o.usage.prompt_tokens) || 0;
            if (o.usage.completion_tokens != null) uso.saida = Number(o.usage.completion_tokens) || 0;
            if (custoInformado(o.usage.cost)) uso.custo = o.usage.cost;
          } else if (o.timings?.predicted_n != null) { uso.saida = o.timings.predicted_n; uso.entrada = (o.timings.prompt_n || 0) + (o.timings.cache_n || 0); }
        }
      }
    }
    if (!fim && !terminou) throw new Error('a fonte interrompeu a resposta antes da conclusão');
    if (!temTexto && !chamadas.some((c) => c && ferramentas.some((f) => f.function?.name === c.nome))) throw new Error('a fonte devolveu uma resposta vazia');
    // Conselho 2 (1): só segue chamada de ferramenta que foi OFERECIDA neste pedido. Sem ferramentas na oferta ("só texto"), toda chamada que o
    // provedor devolver é descartada aqui, nos dois protocolos: nada chega ao harness para rodar.
    const oferecidas = new Set(ferramentas.map((f) => f.function?.name));
    for (const c of chamadas.filter(Boolean)) if (oferecidas.has(c.nome)) yield { tipo: 'chamada', nome: c.nome, args: c.args || '{}' };
    // Conselho 3 (ressalva): a chamada descartada aqui é avisada ao harness (só o nome), para ficar no registro de recusa do turno.
    const fora = chamadas.filter((c) => c && !oferecidas.has(c.nome)).map((c) => String(c.nome).slice(0, 60));
    if (fora.length) yield { tipo: 'descartada', nomes: fora };
    // tokens e custo só quando o provedor informou: nada é estimado aqui
    if (uso.entrada || uso.saida || uso.custo !== null) {
      const medida = { tipo: 'medida' };
      if (uso.entrada !== null) medida.entrada = uso.entrada;
      if (uso.saida !== null) medida.tokens = uso.saida;
      if (uso.entrada || uso.saida) medida.contexto = (uso.entrada ?? 0) + (uso.saida ?? 0);
      if (uso.custo !== null) medida.custo = uso.custo;
      yield medida;
    }
    if (medicao && divergiu) medicao.observado = null;
    yield { tipo: 'fim', motivo: fim, ...(medicao ? { esforco: fecharEsforco(medicao) } : {}) };
  } catch (e) {
    if (venceu) throw new Error(venceu);
    if (sinal?.aborted) throw e; // Parar ou "enviar já": o harness sabe o que fazer
    throw new Error(/^a fonte /.test(e?.message || '') ? e.message : 'não consegui falar com a fonte');
  } finally { clearTimeout(relogio); }
}

// Não emite prefixos da chave no streaming: um provedor pode parti-la entre deltas.
export async function* clienteMensagens(opcoes) {
  const { chave } = opcoes;
  if (!chave) { yield* clienteMensagensBruto(opcoes); return; }
  const limpaChave = (s) => s.split(chave).join('•••');
  const cauda = new Map();
  try {
    for await (const e of clienteMensagensBruto(opcoes)) {
      if (e.tipo === 'texto' || e.tipo === 'raciocinio') {
        const t = limpaChave((cauda.get(e.tipo) ?? '') + String(e.delta));
        let n = Math.min(t.length, chave.length - 1);
        while (n > 0 && !chave.startsWith(t.slice(-n))) n--;
        cauda.set(e.tipo, n ? t.slice(-n) : '');
        if (t.length > n) yield { ...e, delta: t.slice(0, t.length - n) };
      } else {
        if (e.tipo === 'fim') for (const [tipo, delta] of cauda) if (delta) yield { tipo, delta };
        // Falas de erro do provedor já são limpas abaixo; campos de eventos não podem ecoar a credencial.
        if (JSON.stringify(e).includes(chave)) {
          if (e.tipo === 'fim') yield { tipo: 'fim', motivo: 'stop' };
        } else yield e;
      }
    }
  } catch (e) {
    const mensagem = String(e?.message || 'não consegui falar com a fonte');
    if (opcoes.sinal?.aborted && !mensagem.includes(chave)) throw e;
    throw new Error(limpaChave(mensagem));
  }
}

// `arquivo`: <dados>/fontes_conversa.json = { "<sessão>": { fonte, modelo } }. `detectar` é a régua de confidencial (modelos/escolher.mjs);
// `marcar(sessao, tipos)` grava a marca na conversa; `registra(sessao, dado)` deixa no registro da conversa quem respondeu.
export function criarConversaPorFonte({ fontes, cofre, arquivo, buscar = fetch, detectar = () => [], marcar = () => {}, registra = () => {}, recusa = recusaPadrao, tempos, maxTokens, eventos = null } = {}) { // `eventos(sessao)`: o registro da conversa (conselho 3, item 5)
  if (!fontes || !cofre || !arquivo) throw new Error('criarConversaPorFonte: informe as fontes, o cofre e o arquivo das escolhas');
  const ler = () => { const d = tenta(() => JSON.parse(fs.readFileSync(arquivo, 'utf8')), null); return d && typeof d === 'object' && !Array.isArray(d) ? d : {}; };
  const grava = (d) => { fs.mkdirSync(path.dirname(arquivo), { recursive: true, mode: 0o700 }); fs.writeFileSync(`${arquivo}.tmp`, `${JSON.stringify(d)}\n`, { mode: 0o600 }); fs.renameSync(`${arquivo}.tmp`, arquivo); };
  const sessaoOk = (id) => (typeof id === 'string' && ID_SESSAO.test(id) ? id : recusa(400, 'sessão inválida'));
  const escolha = (sessao) => { const d = ler(); return typeof sessao === 'string' && Object.hasOwn(d, sessao) ? d[sessao] : null; };
  // (mensagem com partes: o texto das partes também passa pela régua de confidencial)
  const textoDe = (mensagens) => mensagens.map((m) => (typeof m.content === 'string' ? m.content : Array.isArray(m.content) ? m.content.filter((p) => p?.type === 'text').map((p) => String(p.text ?? '')).join('\n') : '')).join('\n');

  return {
    escolha,
    // Leitura para a tela: a fonte da conversa, ou nenhuma (= o modelo local de sempre).
    ver({ sessao } = {}) { const e = escolha(sessaoOk(sessao)); return { sessao, fonte: e?.fonte ?? null, modelo: e?.modelo ?? null, ...(e?.esforco ? { esforco: e.esforco } : {}), ...(Number.isInteger(e?.desde) ? { desde: e.desde } : {}) }; },
    // corpo: { sessao, fonte, modelo, confidencial? } · `fonte: null` volta ao modelo local. As travas valem já aqui (403, 409, 423) e de novo a cada chamada.
    escolher(c = {}) {
      const sessao = sessaoOk(c.sessao), d = ler();
      if (c.fonte == null) { delete d[sessao]; grava(d); return { feito: 'conversa: de volta ao modelo local', sessao, fonte: null, modelo: null }; }
      const f = fontes.paraUso({ fonte: c.fonte, conversa: sessao, confidencial: c.confidencial });
      if (typeof c.modelo !== 'string' || !f.modelos.includes(c.modelo)) recusa(400, `modelo fora da lista de "${f.nome}": busque os modelos da fonte e escolha um deles`);
      if (c.esforco != null && !Object.hasOwn(ESFORCOS, c.esforco)) recusa(400, `esforço inválido (vale: ${Object.keys(ESFORCOS).join(', ')}; sem o campo = padrão do modelo)`);
      // trocar só o esforço (mesma fonte e modelo) não reabre o histórico para a fonte: o corte de "só texto" continua onde estava
      const antes = d[sessao], mesmo = antes?.fonte === f.id && antes?.modelo === c.modelo && Number.isInteger(antes?.desde);
      d[sessao] = { fonte: f.id, modelo: c.modelo, ...(c.esforco ? { esforco: c.esforco } : {}), ...(mesmo ? { desde: antes.desde } : {}) }; grava(d);
      return { feito: `conversa: passa a responder por "${f.nome}" (${c.modelo})`, sessao, fonte: f.id, modelo: c.modelo, esforco: c.esforco ?? null, local: f.local, ferramentas: f.ferramentas, so_daqui_em_diante: !f.local && !f.ferramentas };
    },
    // O motor da conversa que escolheu uma fonte. Quem chama já sabe que `escolha(sessao)` existe.
    // `leImagem`: o dono declarou que este modelo lê imagem. Imagem devolvida por ferramenta MCP só segue para fonte com ferramentas ligadas
    // (em "só texto para fora" nada de ferramenta segue); a conversão vem antes da retenção, que só lê texto.
    async* motor({ sessao, mensagens, ferramentas = [], sinal, escolhaConfirmada, leImagem = false }) {
      const e = escolhaConfirmada ?? escolha(sessao) ?? recusa(409, 'esta conversa não escolheu uma fonte');
      const f = fontes.paraUso({ fonte: e.fonte, conversa: sessao });
      mensagens = imagensDeFerramenta(mensagens, leImagem && (f.local || f.ferramentas) ? 'mensagem' : null).mensagens;
      if (!f.local) {
        const retencao = reterLeiturasReservadas(mensagens);
        mensagens = retencao.mensagens;
        if (retencao.retidos.length) yield { tipo: 'retencao', retidos: retencao.retidos };
        const t = textoDe(mensagens), tipos = [...new Set([...detectar({ fala: t }), ...detectar({ fala: t.toLowerCase() })])].sort();
        if (tipos.length) { tenta(() => marcar(sessao, tipos)); recusa(403, RECUSA_CONFIDENCIAL, { marcas: tipos, alternativa: 'fonte local' }); }
      }
      let chave = null;
      if (f.tipo === 'api') { const c = await cofre.ler(f.id); if (!c.ok) recusa(503, `não disponível: cofre (${c.motivo})`); chave = c.segredo; }
      const leva = f.ferramentas ? ferramentas : [], fora = !f.local && !f.ferramentas;
      // Conselho 3 (5): na primeira chamada "só texto" para fora, o corte fica gravado logo antes do pedido em curso e vale dali em diante
      // (escolher de novo zera o corte: recomeça no pedido seguinte). Sem o registro da conversa em mãos, vai só o pedido em curso.
      let envia = mensagens;
      const aindaVale = d => d[sessao]?.fonte === e.fonte && d[sessao]?.modelo === e.modelo;
      // Conselho 4 (R3): chamada que NÃO é "só texto para fora" (ferramentas ligadas) apaga o corte guardado. Quando a conversa voltar a "só texto",
      // o corte nasce de novo naquele instante: resposta dada com o histórico inteiro aberto não segue depois.
      if (!fora && Number.isInteger(e.desde)) { const d = ler(); if (aindaVale(d)) { delete d[sessao].desde; grava(d); } delete e.desde; }
      if (fora) {
        const evs = tenta(() => eventos?.(sessao), null) || null;
        let desde = e.desde;
        if (!Number.isInteger(desde)) { desde = evs ? (evs.findLast((x) => x.type === 'message.user')?.seq ?? evs.length + 1) - 1 : 0; const d = ler(); if (aindaVale(d)) { d[sessao] = { ...d[sessao], desde }; grava(d); } e.desde = desde; }
        envia = soTexto(evs ? daquiEmDiante(mensagens, evs, desde) : [...mensagens.filter((m) => m.role === 'system'), ...mensagens.filter((m) => m.role === 'user').slice(-1)]);
      }
      tenta(() => registra(sessao, { fonte: f.id, nome: f.nome, modelo: e.modelo, local: f.local, protocolo: f.protocolo, ferramentas: leva.length > 0, ferramentas_retidas: ferramentas.length > 0 && !leva.length, ...(fora ? { so_daqui_em_diante: true } : {}), ...(e.esforco ? { esforco: e.esforco } : {}) }));
      // Conselho 2 (1): o harness recebe a oferta EFETIVA deste passo e só executa chamada que está nela (segunda trava, além do descarte no cliente).
      yield { tipo: 'oferta', nomes: leva.map((x) => x.function?.name).filter(Boolean) };
      // O cofre do Electron é assíncrono. Uma marca adicionada enquanto ele
      // respondia também precisa valer antes do primeiro envio.
      try {
        if (f.tipo === 'api') fontes.paraUso({ fonte: f.id, conversa: sessao });
        yield* clienteMensagens({ protocolo: f.protocolo, base: f.base, chave, modelo: e.modelo, esforco: e.esforco ?? null, contrato: Object.hasOwn(f.esforco_modelos || {}, e.modelo) ? f.esforco_modelos[e.modelo] : null, adaptador: f.id, mensagens: envia, ferramentas: leva, sinal, buscar, ...(tempos ? { tempos } : {}), ...(maxTokens ? { maxTokens } : {}) });
      } finally { chave = null; }
    },
  };
}

export const P = '/api/k/fontes';
export function registrar(roteador, conversa, fontes) {
  roteador.leitura(`${P}/conversa`, (q) => conversa.ver({ sessao: q.get('sessao') }));
  roteador.escrita(`${P}/conversa/escolher`, (c) => conversa.escolher(c));
  roteador.escrita(`${P}/ferramentas`, (c) => fontes.ferramentas(c));
  return conversa;
}
