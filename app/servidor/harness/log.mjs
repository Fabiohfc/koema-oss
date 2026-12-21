// Harness (D488, onda 1) · log da sessão: um .jsonl por sessão, só de acréscimo, `seq` de 1 em 1.
// Tudo o que a tela mostra (mensagens, chamadas, aprovações, arquivos alterados) é PROJEÇÃO deste log.
// Texto parcial de streaming passa pelos ouvintes e nunca é gravado.
import fs from 'node:fs';
import path from 'node:path';
import { limpa, recusa } from '../onda2/comum.mjs';
import { projetarOnda3 } from './plano.mjs';

export const ID_SESSAO = /^s_[a-f0-9]{16}$/;
// Filtro de segredo em toda string do evento, antes de gravar e antes de mandar à tela (A10).
export const limpaFundo = (v) => (typeof v === 'string' ? limpa(v) : Array.isArray(v) ? v.map(limpaFundo)
  : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, limpaFundo(x)])) : v);

const busy = e => e?.code === 'ERR_SQLITE_ERROR' && [5, 6].includes(e.errcode & 0xff);
const indisponivel = () => recusa(503, 'A coordenação local da agenda não está disponível.', { codigo: 'agenda_indisponivel' });

function garanteArquivo(arquivo) {
  const pasta = path.dirname(arquivo);
  try { fs.mkdirSync(pasta, { mode: 0o700 }); }
  catch (e) { if (e?.code !== 'EEXIST') throw e; }
  function conferir(st, dir) {
    if (!(dir ? st.isDirectory() : st.isFile() && st.nlink === 1)
      || (process.platform !== 'win32' && (st.uid !== process.getuid() || (st.mode & 0o777) !== (dir ? 0o700 : 0o600)))) {
      indisponivel();
    }
  }
  conferir(fs.lstatSync(pasta), true);
  try { fs.closeSync(fs.openSync(arquivo, 'wx', 0o600)); }
  catch (e) { if (e?.code !== 'EEXIST') throw e; }
  conferir(fs.lstatSync(arquivo), false);
  for (const suf of ['-journal', '-wal', '-shm']) {
    try { conferir(fs.lstatSync(arquivo + suf), false); }
    catch (e) { if (e?.code !== 'ENOENT') throw e; }
  }
}

function comTrava(arquivo, fn) {
  let db, abriu = false;
  try {
    try {
      const DatabaseSync = process.getBuiltinModule?.('node:sqlite')?.DatabaseSync;
      if (typeof DatabaseSync !== 'function') indisponivel();
      garanteArquivo(arquivo);
      db = new DatabaseSync(arquivo);
      db.exec('PRAGMA busy_timeout = 0');
      db.exec('BEGIN IMMEDIATE');
      abriu = true;
    } catch (e) {
      if (busy(e)) recusa(409, 'Outra alteração da agenda está em curso. Tente de novo.', { codigo: 'agenda_ocupada' });
      indisponivel();
    }
    return fn(); // operação integralmente síncrona, incluindo validar e anexar ao .jsonl
  } finally {
    if (abriu) { try { db.exec('ROLLBACK'); } catch { /* close também solta a trava */ } }
    if (db) { try { db.close(); } catch { /* a abertura ou a escrita já deu um desfecho */ } }
  }
}

// A rota de Agenda já retém esta transação durante a validação do grafo e o
// append. Só o trecho síncrono que adquiriu a trava pode emprestá-la ao log.
const perfisRetidos = new Set();

export function comTravaAgenda({ arquivo }, fn) {
  const chave = path.resolve(arquivo);
  return comTrava(chave, () => {
    perfisRetidos.add(chave);
    try { return fn(); } finally { perfisRetidos.delete(chave); }
  });
}

function comTravaDoLog(log, fn) {
  const pasta = path.dirname(path.resolve(log));
  // No harness, o perfil contém sessoes/*.jsonl. Logs avulsos usam sua própria pasta.
  const perfil = path.basename(pasta) === 'sessoes' ? path.dirname(pasta) : pasta;
  const chave = path.join(perfil, '.koema-agenda-v1', 'coordenacao.db');
  return perfisRetidos.has(chave) ? fn() : comTrava(chave, fn);
}

function eventoNovo(sessao, seq, tipo, payload, { turno = null, origem = 'servidor', pai = null, agora = Date.now } = {}) {
  return { session_id: sessao, seq, ts: agora(), type: tipo, turn: turno, origin: origem, parent_id: pai, payload: limpaFundo(payload) };
}

function envelopeValido(e, sessao, seq) {
  return e?.session_id === sessao && e.seq === seq && Number.isFinite(e.ts)
    && typeof e.type === 'string' && e.type.length > 0 && typeof e.origin === 'string'
    && Object.hasOwn(e, 'turn') && e.payload !== null && typeof e.payload === 'object' && !Array.isArray(e.payload);
}

export function origemDeEscolhaLegada(o) {
  return o !== null && typeof o === 'object' && !Array.isArray(o)
    && Object.keys(o).length === 2 && Object.hasOwn(o, 'id') && Object.hasOwn(o, 'tipo')
    && typeof o.id === 'string' && (o.id === 'sem-id' || /^[A-Za-z0-9-]{8,64}$/.test(o.id))
    && ['janela do app', 'automação', 'navegador'].includes(o.tipo);
}

// Compatibilidade só de leitura de uma linha histórica já persistida com LF.
// O origin original fica como metadado: não é um papel nem autoriza a rota.
function escolhaLegadaValida(e, sessao, seq) {
  if (e?.type !== 'ui.escolha_assinatura' || !origemDeEscolhaLegada(e.origin)
    || e.turn !== null || e.parent_id !== null || Object.keys(e).length !== 8
    || !envelopeValido({ ...e, origin: 'cliente' }, sessao, seq)) return false;
  const p = e.payload;
  return Object.hasOwn(p, 'id') && (p.id === null ? Object.keys(p).length === 1
    : typeof p.id === 'string' && p.id.length > 0 && Object.keys(p).length === 3
      && Object.hasOwn(p, 'nome') && typeof p.nome === 'string'
      && Object.hasOwn(p, 'nuvem') && typeof p.nuvem === 'boolean');
}

// Prova conservadora: os bytes precisam ser prefixo próprio de um envelope que
// o escritor poderia serializar nesta posição. A conclusão usada na comparação
// existe só em memória. No JSONL o único separador acrescentado é LF.
function fragmentoDeEvento(texto, sessao, seq) {
  if (!texto.startsWith('{')) return false;
  const inicio = `{"session_id":${JSON.stringify(sessao)},"seq":${seq},"ts":`;
  if (inicio.startsWith(texto)) return true;
  if (!texto.startsWith(inicio)) return false;
  const fecha = [];
  let string = false, escape = false;
  for (const c of texto) {
    if (string) {
      if (escape) escape = false;
      else if (c === '\\') escape = true;
      else if (c === '"') string = false;
    } else if (c === '"') string = true;
    else if (c === '{') fecha.push('}');
    else if (c === '[') fecha.push(']');
    else if ((c === '}' || c === ']') && fecha.pop() !== c) return false;
  }
  if (!fecha.length) return false; // inclusive um objeto JSON inteiro sem LF
  const fim = fecha.reverse().join('');
  const completamentos = string ? ['"', '":null'] : ['', 'null', ':null', '"":null'];
  const envelope = { session_id: sessao, seq, ts: 0, type: 'evento', turn: null, origin: 'servidor', parent_id: null, payload: {} };
  // O corte pode estar dentro do nome de uma chave de topo emitida. Nessa
  // posição só completamos nomes do próprio envelope e verificamos o prefixo.
  const nomeCortado = string && fecha.length === 1 && /,"([a-z_]*)$/.exec(texto)?.[1];
  if (typeof nomeCortado === 'string') {
    for (const nome of Object.keys(envelope)) if (nome.startsWith(nomeCortado)) {
      completamentos.push(JSON.stringify(nome).slice(1 + nomeCortado.length) + ':' + JSON.stringify(envelope[nome]));
    }
  }
  if (!string && fecha.length === 1 && texto.endsWith(',')) {
    for (const [nome, valor] of Object.entries(envelope)) completamentos.push(JSON.stringify(nome) + ':' + JSON.stringify(valor));
  }
  for (const resto of completamentos) {
    let parcial;
    try { parcial = JSON.parse(texto + resto + fim); } catch { continue; }
    if (Object.keys(parcial).some(chave => !Object.hasOwn(envelope, chave))) continue;
    const exemplo = { ...envelope, ...parcial };
    const linha = JSON.stringify(exemplo);
    if (envelopeValido(exemplo, sessao, seq) && linha.length > texto.length && linha.startsWith(texto)) return true;
  }
  return false;
}

const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const caudaAmbigua = () => recusa(409, 'A cauda do registro da sessão não permite uma nova escrita.');
const sessaoMudou = () => recusa(409, 'O arquivo da sessão mudou.');
const mesmaIdentidade = (a, b) => a.dev === b.dev && a.ino === b.ino && a.birthtimeNs === b.birthtimeNs;

const identidadesDosLogs = new WeakMap();
export const identidadeDosEventos = eventos => identidadesDosLogs.get(eventos);

function lerIntervalo(fd, de, ate) {
  const bytes = Buffer.allocUnsafe(ate - de);
  let lidos = 0;
  while (lidos < bytes.length) {
    const n = fs.readSync(fd, bytes, lidos, bytes.length - lidos, de + lidos);
    if (!n) sessaoMudou();
    lidos += n;
  }
  return bytes;
}

export function abrirLog(arquivo, { sessao, agora = Date.now, criar = true }) {
  const eventos = [], ouvintes = new Set();
  let identidade, offset = 0, bloqueado = false, leituraCompleta = false;
  const avisa = (m) => { for (const f of ouvintes) { try { f(m); } catch { /* ouvinte quebrado não derruba o turno */ } } };

  // offset avança apenas sobre linhas com LF. Uma leitura nunca fecha a cauda.
  function incorpora(fd, tamanho) {
    if (tamanho < offset) sessaoMudou();
    if (bloqueado || tamanho === offset) return '';
    const bytes = lerIntervalo(fd, offset, tamanho);
    let ini = 0;
    for (let lf = bytes.indexOf(10); lf >= 0; lf = bytes.indexOf(10, ini)) {
      let texto, e;
      try { texto = utf8.decode(bytes.subarray(ini, lf)); e = JSON.parse(texto); } catch { /* verificar fragmento abaixo */ }
      const seq = eventos.length + 1;
      if (envelopeValido(e, sessao, seq) || escolhaLegadaValida(e, sessao, seq)) eventos.push(e);
      else if (e !== undefined || !texto || !fragmentoDeEvento(texto, sessao, seq)) {
        bloqueado = true;
        return '';
      }
      offset += lf + 1 - ini;
      ini = lf + 1;
    }
    try { return utf8.decode(bytes.subarray(ini)); } catch { return null; }
  }

  function adotaIdentidade(st) {
    if (identidade) return;
    identidade = st;
    identidadesDosLogs.set(eventos, `${st.dev}:${st.ino}:${st.birthtimeNs}`);
  }

  const semLink = fs.constants.O_NOFOLLOW || 0;
  function confereCaminho(fd) {
    const st = fs.fstatSync(fd, { bigint: true }), alvo = fs.lstatSync(arquivo, { bigint: true });
    if (!alvo.isFile() || !st.nlink || !mesmaIdentidade(st, alvo) || (identidade && !mesmaIdentidade(st, identidade))) sessaoMudou();
    return st;
  }

  function le(primeira = false) {
    let fd;
    try { fd = fs.openSync(arquivo, fs.constants.O_RDONLY | semLink); }
    catch (e) {
      if (e.code === 'ENOENT' && !identidade) return false;
      throw e;
    }
    try {
      const st = confereCaminho(fd);
      if (!primeira && !identidade) sessaoMudou(); // outro criador ocupou o caminho
      adotaIdentidade(st);
      const cauda = incorpora(fd, Number(st.size));
      leituraCompleta = !bloqueado && cauda === '' && offset === Number(st.size);
      return true;
    } finally { fs.closeSync(fd); }
  }
  if (!le(true) && !criar) return null;
  const eventosAtuais = () => { le(); return eventos; };

  function escreve(tipo, payload, opcoes, exigeExistente) {
    if (!identidade && criar && !exigeExistente) fs.mkdirSync(path.dirname(arquivo), { recursive: true, mode: 0o700 });
    const evento = comTravaDoLog(arquivo, () => {
      const novo = !identidade && criar && !exigeExistente;
      const flags = fs.constants.O_RDWR | fs.constants.O_APPEND | semLink;
      const fd = fs.openSync(arquivo, novo ? flags | fs.constants.O_CREAT | fs.constants.O_EXCL : flags, 0o600);
      try {
        const st = confereCaminho(fd);
        adotaIdentidade(st);
        const cauda = incorpora(fd, Number(st.size)), seq = eventos.length + 1;
        if (bloqueado || cauda === null || (cauda && !fragmentoDeEvento(cauda, sessao, seq))) caudaAmbigua();
        if (exigeExistente && !eventos.length) return null;
        opcoes.validar?.(eventos);
        const ev = eventoNovo(sessao, seq, tipo, payload, { ...opcoes, agora });
        if (!envelopeValido(ev, sessao, seq)) throw new Error('Evento inválido para o registro da sessão.');
        const json = JSON.stringify(ev), linha = (cauda ? '\n' : '') + json + '\n';
        if (confereCaminho(fd).size !== st.size) sessaoMudou();
        // Se o append lançar erro, o offset continua no último LF confirmado.
        fs.appendFileSync(fd, linha);
        const tamanho = st.size + BigInt(Buffer.byteLength(linha));
        if (confereCaminho(fd).size !== tamanho) sessaoMudou();
        const resto = incorpora(fd, Number(tamanho)), confirmado = eventos.at(-1);
        if (bloqueado || resto !== '' || confirmado?.seq !== seq || JSON.stringify(confirmado) !== json) {
          throw new Error('O evento gravado não pôde ser confirmado no registro da sessão.');
        }
        return confirmado;
      } finally { fs.closeSync(fd); }
    });
    if (evento) avisa({ evento });
    return evento;
  }

  return {
    arquivo,
    acrescenta: (tipo, payload = {}, opcoes = {}) => escreve(tipo, payload, opcoes, false),
    agendar: payload => escreve('task.schedule', payload, { origem: 'tela' }, true),
    parcial: (dado) => avisa({ parcial: limpaFundo(dado) }),
    eventos: eventosAtuais,
    // Agregados não podem projetar concessões a partir de um prefixo incerto.
    // Só leitura. Não fecha a cauda e não dá acesso ao caminho de append.
    retratoFrio: () => le() && leituraCompleta ? eventos : null,
    desde: (seq, ate) => eventosAtuais().slice(Math.max(0, Math.floor(Number(seq) || 0)), ate),
    assinar(f) { ouvintes.add(f); return () => ouvintes.delete(f); },
  };
}

// Leitura e append frios não reabrem um turno nem criam a sessão.
export function lerLogExistente(arquivo) {
  return abrirLog(arquivo, { sessao: path.basename(arquivo, '.jsonl'), criar: false })?.eventos() ?? null;
}

export function acrescentaAgendaExistente(arquivo, { sessao, payload, agora }) {
  const log = abrirLog(arquivo, { sessao, agora, criar: false });
  const evento = log?.agendar(payload);
  return evento ? { evento, eventos: log.eventos() } : null;
}

// Estado da sessão derivado só dos eventos. O `ok` de cada chamada vem do `tool.end` (calculado pelo servidor);
// o texto do modelo nunca altera esse campo.
export function projetar(eventos) {
  const p = { ultimo_seq: eventos.length, status: 'idle', modo: 'leitura', contaminada: false, fontes_externas: [], concessoes: [], concessoes_desde: {},
    mensagens: [], chamadas: [], aprovacoes: [], perguntas: [], turnos: [], arquivos_alterados: [], tokens: 0, custo: null, controle: null, controle_fim: null, objetivo: null };
  let temCusto = false;
  const chamada = new Map(), aprov = new Map(), turno = new Map();
  const sessao = eventos[0]?.session_id;
  const pega = (e, criar = false) => {
    const id = e.payload.call_id, chave = `${e.turn}:${id}`;
    let c = chamada.get(chave);
    if (!c && criar) {
      c = { call_id: id, turno: e.turn, nome: null, nivel: null, args: null, estado: 'rodando', ok: null };
      chamada.set(chave, c);
      p.chamadas.push(c);
    }
    return c;
  };
  for (const e of eventos) {
    if (e.session_id !== sessao) continue;
    const d = e.payload || {}, t = turno.get(e.turn);
    if (e.type.startsWith('tool.') && (t?.fim != null || e.origin !== 'servidor' || typeof d.call_id !== 'string')) continue;
    switch (e.type) {
      case 'task.marked': if (e.origin === 'tela' && d.objetivo === true && typeof d.proximo === 'string') p.objetivo = { texto: d.proximo, estado: 'andando' }; break;
      case 'objetivo.juiz': if (p.objetivo && d.cumprido === true && e.origin === 'servidor') p.objetivo.estado = 'concluido'; break;
      case 'task.closed': if (p.objetivo && (e.origin === 'tela' || (e.origin === 'servidor' && d.objetivo === true))) p.objetivo.estado = 'concluido'; break;
      case 'task.updated': if (p.objetivo && e.origin === 'servidor' && d.estado === 'parou') p.objetivo.estado = 'parou'; break;
      case 'objetivo.pausado': if (p.objetivo && e.origin === 'servidor' && p.objetivo.estado === 'andando') p.objetivo = { ...p.objetivo, estado: 'pausado', nota: d.nota }; break;
      // Rodada 10C (D512): `controle` só existe enquanto o modo registrado é Controle total; se o prazo já venceu, quem grava a volta é o harness (`vigente`).
      case 'session.meta': if (d.mode) { p.modo = d.mode; p.controle = d.mode === 'controle_total' ? { prazo: d.prazo, ate: d.ate, desde: e.ts, anterior: d.anterior, boot: d.boot, pastas: d.pastas || [], origem: d.origem ?? null, ...(d.bypass === true ? { bypass: true } : {}), ...(d.padrao === true ? { padrao: true } : {}) } : null;
        if (d.controle_fim) p.controle_fim = { motivo: d.controle_fim, em: e.ts, modo: d.mode }; } break;
      case 'session.tainted': p.contaminada = true; if (!p.fontes_externas.includes(d.fonte)) p.fontes_externas.push(d.fonte); p.concessoes = []; p.concessoes_desde = {}; break;
      // rodada 8: "Nesta sessão" cancelada pela tela. Só tira permissão: a próxima escrita volta a pedir o cartão.
      case 'approval.session_revoked': p.concessoes = []; p.concessoes_desde = {}; break;
      case 'turn.start': { const n = { turno: e.turn, estado: 'rodando', erro: null, inicio: e.ts, fim: null, chamadas: 0, usos: 0, falhas: 0, negadas: 0, puladas: 0, guiado: d.guiado === true, arquivos: [], nao_desfaz: [], desfeito: false, nao_voltou: [], vazio: null, aberto_por: d.cliente?.tipo ?? null }; turno.set(e.turn, n); p.turnos.push(n); p.status = 'running'; break; }
      // Rodada 10B (A11): o motor terminou um passo sem texto e sem chamada. Fica o motivo medido; a tela mostra na dobra técnica.
      case 'model.private_route': if(t) t.rotaPrivada = {motivo:d.motivo,modelo:d.modelo}; break;
      case 'model.carga': if (t) t.carga = d; break;
      case 'step.empty': if (t) t.vazio = { tentativa: d.tentativa, tokens: d.tokens ?? null, fim: d.fim ?? null, raciocinio: d.raciocinio ?? 0, causa: d.causa }; break;
      case 'turn.end': if (t) { t.estado = d.reason; if (d.recibo_local) t.recibo_local = d.recibo_local; t.erro = d.erro || null; if (d.falha) t.falha = d.falha; t.fim = e.ts; } p.status = d.reason === 'waiting_approval' ? 'waiting_approval' : 'idle'; break;
      case 'model.context_retained': if (t) t.leiturasRetidas = (t.leiturasRetidas || 0) + (d.retidos?.length || 0); break;
      case 'model.context_prepared': if (t) t.contextoPreventivo = { antesBytes: d.antesBytes, depoisBytes: d.depoisBytes, maxBytes: d.maxBytes }; break;
      case 'model.context_recovery': if (t) t.recuperacoesContexto = (t.recuperacoesContexto || 0) + 1; break;
      case 'model.retry': if (t) t.tentativasModelo = d.tentativa; break;
      case 'message.user': p.mensagens.push({ seq: e.seq, turno: e.turn, papel: 'user', texto: d.text }); if (p.objetivo?.estado === 'pausado' && e.origin === 'tela' && !d.origem) p.objetivo = { texto: p.objetivo.texto, estado: 'andando' }; break;
      case 'message.end': p.mensagens.push({ seq: e.seq, turno: e.turn, papel: 'assistant', texto: d.text, chamadas: (d.tool_calls || []).map((c) => c.id) }); break;
      case 'step.end':
        if (t && d.esforco) t.esforco = d.esforco;
        if (t && !d.vazio && Number(d.ms) > 0) { // D1034: tempo do turno por fonte (local e assinatura): 1ª resposta, tokens e duração de geração
          const m = (t.tempo ||= { passos: 0, primeira_ms: null, tokens: 0, gera_ms: 0, ms: 0, fonte: null });
          m.passos++; m.primeira_ms ??= Number(d.primeira_ms) >= 0 ? Number(d.primeira_ms) : null; m.tokens += Number(d.tokens) || 0;
          m.gera_ms += Math.max(0, Number(d.ms) - (Number(d.primeira_ms) || 0)); m.ms += Number(d.ms); if (d.assinatura) m.fonte = d.assinatura;
        }
        p.tokens += Number(d.tokens) || 0;
        p.medidas = { passos: (p.medidas?.passos || 0) + 1, tps: d.tps ?? null, cache: d.cache ?? null, contexto: d.contexto ?? null, janela: d.janela ?? null };
        if (!d.vazio && custoInformado(d.custo)) temCusto = true;
        break;
      case 'tool.start': {
        if (typeof d.name !== 'string') break;
        const c = pega(e, true);
        if (c.nome !== null || c.estado === 'fim') break;
        Object.assign(c, { nome: d.name, nivel: d.nivel, args: d.args });
        if (t) t.chamadas++;
        break;
      }
      case 'tool.invoked': {
        const c = pega(e);
        if (c && c.estado === 'rodando' && c.nome !== null && c.nome === d.name && !c.situacao) c.invocada = true;
        break;
      }
      case 'tool.refused': {
        const c = pega(e);
        if (c && c.estado !== 'fim') Object.assign(c, { recusada: d.motivo, codigo: d.codigo, situacao: 'recusada' });
        break;
      }
      case 'tool.end': {
        // O encerramento do turno também registra chamadas da fila que ainda não chegaram ao start.
        const c = pega(e, d.pulada === true || d.interrompida === true);
        if (!c || c.estado === 'fim') break;
        Object.assign(c, { estado: 'fim', ok: d.ok === true, resumo: d.resumo, saida: d.saida, ms: d.ms, negado: d.negado || undefined, por: d.por, pulada: d.pulada || undefined, interrompida: d.interrompida || undefined });
        // onda 3: um estado só para a linha do tempo. "pulada" (não rodou: o Fábio guiou ou o turno acabou antes) não é falha, nem recusa, nem negativa.
        c.situacao = Object.hasOwn(c, 'recusada') ? 'recusada' : d.pulada ? 'pulada' : d.negado ? 'negada' : d.interrompida ? 'interrompida' : d.ok === true ? 'ok' : 'falha';
        if (c.situacao === 'interrompida' && c.invocada && d.ok === false && d.interrompida === true && d.desfecho_confirmado === true) c.desfecho_confirmado = true;
        const q = p.perguntas.find((x) => x.turno === e.turn && x.call_id === d.call_id && x.estado === 'pendente');
        if (q) q.estado = 'encerrada';
        if (t) {
          const falhaExecutada = c.situacao === 'falha' && d.ok === false && c.invocada;
          if (c.nome !== null && (c.situacao === 'ok' || falhaExecutada || c.desfecho_confirmado)) t.usos++;
          if (d.pulada) t.puladas++;
          if (d.negado) t.negadas++; else if (d.ok !== true && !d.pulada) t.falhas++;
        }
        break;
      }
      case 'approval.ask': { const a = { id: d.id, call_id: d.call_id, turno: e.turn, ferramenta: d.ferramenta, escolhas: d.escolhas, expira: d.expira, externas: d.externas || [], estado: 'pendente', por: null, ...(d.motivo_cartao ? { motivo_cartao: d.motivo_cartao } : {}), ...(d.mod ? { mod: d.mod } : {}), ...(d.plano ? { plano: d.plano, fora_do_plano: d.fora_do_plano === true } : {}) }; aprov.set(d.id, a); p.aprovacoes.push(a); p.status = 'waiting_approval'; break; }
      case 'approval.reply': {
        const a = aprov.get(d.id);
        if (a) { a.estado = d.choice; a.por = d.by; a.em = e.ts; a.origem = d.origem ?? null; if (d.choice === 'sessao' && !p.contaminada && !p.concessoes.includes(a.ferramenta)) { p.concessoes.push(a.ferramenta); p.concessoes_desde[a.ferramenta] = e.ts; } }
        if (p.status === 'waiting_approval') p.status = 'running';
        break;
      }
      // Onda modelos e entradas (item 1) · pergunta do agente à pessoa. Enquanto aberta, a sessão espera a pessoa (mesmo estado do cartão:
      // `waiting_approval` quer dizer "esperando você"); pergunta NÃO é aprovação e fica em `perguntas`, nunca em `aprovacoes`.
      case 'question.ask': p.perguntas.push({ id: d.id, call_id: d.call_id, turno: e.turn, pergunta: d.pergunta, opcoes: d.opcoes || [], por_que: d.por_que ?? null, expira: d.expira, desde: e.ts, estado: 'pendente', resposta: null }); p.status = 'waiting_approval'; break;
      case 'question.reply': { const q = p.perguntas.find((x) => x.id === d.id); if (q) { q.estado = d.by === 'prazo' ? 'sem_resposta' : 'respondida'; q.resposta = d.texto ?? null; q.em = e.ts; q.cliente = d.cliente ?? null; } if (p.status === 'waiting_approval') p.status = 'running'; break; }
      case 'file.changed': if (t) {
        const ja = t.arquivos.find((a) => a.caminho === d.caminho);
        if (ja) Object.assign(ja, { sha_depois: d.sha_depois, bytes_depois: d.bytes_depois }); // 2ª escrita no turno: a pré-imagem continua a primeira
        else t.arquivos.push({ caminho: d.caminho, existia: d.existia, sha_antes: d.sha_antes, bytes_antes: d.bytes_antes, sha_depois: d.sha_depois, bytes_depois: d.bytes_depois, pre: d.pre });
      } break;
      case 'side.effect': if (t) t.nao_desfaz.push({ tipo: d.tipo, texto: d.texto }); break;
      // núcleo 2 (item 2): o que os mods fizeram neste turno (lembrete posto no contexto, cartão exigido, bloqueio, registro)
      case 'mod.note': if (t) (t.mods ||= []).push({ mod: d.mod, quando: d.quando, acao: d.acao ?? 'avisar', texto: d.texto, call_id: d.call_id ?? null }); break;
      case 'mod.hook': if (t) (t.mods ||= []).push({ mod: d.mod, quando: d.quando, acao: d.acao, texto: d.texto ?? null, call_id: d.call_id ?? null }); break;
      // Rodada 10B (A10): desfazer parcial. `nao_voltou` lista o que ficou como estava, com o motivo.
      case 'turn.reverted': { const alvo = turno.get(d.turn); if (alvo) { alvo.desfeito = true; alvo.nao_voltou = (d.arquivos || []).filter((x) => x.volta === false).map((x) => ({ caminho: x.caminho, motivo: x.acao })); } break; }
      // Onda 19b: aceitar/rejeitar UM arquivo do turno (o turno não fica "desfeito")
      case 'turn.file_decided': { const arq = turno.get(d.turn)?.arquivos.find((x) => x.caminho === d.caminho); if (arq) arq.decisao = d.decisao; break; }
      default: break; // tipo desconhecido não quebra a projeção
    }
  }
  for (const c of p.chamadas) {
    if (c.estado === 'rodando' && turno.get(c.turno)?.fim != null) {
      c.estado = 'fim';
      c.situacao ??= 'interrompida';
    }
  }
  // A projeção escalar só representa uma fonte/modelo da própria sessão.
  if (temCusto) {
    const grupos = usoPorFonte(eventos.filter(e => e.session_id === sessao));
    if (grupos.length === 1) p.custo = grupos[0].custo;
  }
  p.arquivos_alterados = p.turnos.at(-1)?.arquivos || [];
  Object.assign(p, projetarOnda3(eventos));
  if (p.objetivo?.estado === 'andando' && (p.plano.atual?.estado === 'proposto' || p.aprovacoes.some(a => a.estado === 'pendente') || p.perguntas.some(q => q.estado === 'pendente'))) p.objetivo.estado = 'esperando';
  return p; // onda 3: planejar, plano, tarefas, fila
}

export const custoInformado = valor => Number.isFinite(valor) && valor >= 0;
const chaveDoGrupo = linha => JSON.stringify([linha.tipo, linha.fonte ?? linha.nome, linha.modelo]);

// Onda modelos e entradas (item 6) · uso e custo POR FONTE, como a fonte informou. Só leitura do registro. `tokens` e `custo` são `null` quando a
// fonte não informou; `custo` fica na unidade que a fonte manda, sem conversão.
// Quem respondeu cada turno: `ui.fonte` (fonte por chave ou servidor local extra) > `ui.resposta` (modelo local) ; turno por assinatura é `ui.assinatura`.
export function usoPorFonte(eventos) {
  // Conselho 4 (R6b): a fonte é a DA CHAMADA, não a última do turno. `ui.fonte` é gravado no começo de cada chamada a uma fonte; o `step.end`
  // seguinte do mesmo turno é dela. Passo sem `ui.fonte` antes foi respondido por este computador (modelo: `ui.resposta` daquele passo, ou o do turno).
  const fonteDaChamada = new Map(), modeloDoTurno = new Map(), modeloDoPasso = new Map(), por = new Map();
  for (const e of eventos) if (e.type === 'ui.resposta' && e.payload?.modelo) { modeloDoTurno.set(e.turn, e.payload.modelo); if (e.payload.de_seq != null) modeloDoPasso.set(e.payload.de_seq, e.payload.modelo); }
  const linha = base => {
    const chave = chaveDoGrupo(base);
    if (!por.has(chave)) por.set(chave, { ...base, respostas: 0, tokens: null, entrada: null, custo: null, sem_tokens: 0, sem_custo: 0 });
    return por.get(chave);
  };
  for (const e of eventos) {
    if (e.type === 'ui.assinatura') {
      const l = linha({ tipo: 'assinatura', nome: String(e.payload?.nome || 'assinatura'), modelo: null, local: e.payload?.nuvem !== true });
      l.respostas++;
      const u = e.payload?.uso, tk = Number(u?.saida ?? u?.tokens); // D1028: o que a assinatura informou
      if (tk > 0) l.tokens = (l.tokens ?? 0) + tk; else l.sem_tokens++;
      if (Number(u?.entrada) > 0) l.entrada = (l.entrada ?? 0) + Number(u.entrada);
      if (custoInformado(u?.custo_usd)) l.custo = (l.custo ?? 0) + u.custo_usd; else l.sem_custo++;
      continue;
    }
    if (e.type === 'ui.fonte' && e.payload?.nome) { fonteDaChamada.set(e.turn, e.payload); continue; }
    if (e.type !== 'step.end') continue;
    const f = fonteDaChamada.get(e.turn), m = modeloDoPasso.get(e.seq) ?? modeloDoTurno.get(e.turn) ?? null, d = e.payload;
    fonteDaChamada.delete(e.turn); // vale para UMA chamada
    if (d?.vazio) continue;
    const l = d?.assinatura && !f ? linha({ tipo: 'assinatura', nome: String(d.assinatura), modelo: null, local: false }) : f
      ? linha({ tipo: 'fonte', fonte: f.fonte ?? null, nome: String(f.nome), modelo: f.modelo ?? null, local: f.local === true })
      : linha({ tipo: 'local', nome: 'Este computador', modelo: m, local: true });
    l.respostas++;
    if (Number(d.tokens) > 0) l.tokens = (l.tokens ?? 0) + Number(d.tokens); else l.sem_tokens++;
    if (Number(d.entrada) > 0) l.entrada = (l.entrada ?? 0) + Number(d.entrada);
    if (custoInformado(d.custo)) l.custo = (l.custo ?? 0) + d.custo; else l.sem_custo++;
  }
  return [...por.values()];
}
export function usoGeral(harness) {
  const por = new Map(), sessoes = harness.sessoes();
  for (const s of sessoes) for (const l of usoPorFonte(harness.logDe(s.sessao).eventos())) {
    const k = chaveDoGrupo(l), a = por.get(k);
    if (!a) { por.set(k, { ...l, conversas: 1 }); continue; }
    a.conversas++; for (const c of ['respostas', 'sem_tokens', 'sem_custo']) a[c] += l[c];
    for (const c of ['tokens', 'entrada', 'custo']) if (l[c] != null) a[c] = (a[c] ?? 0) + l[c];
  }
  return { conversas: sessoes.length, fontes: [...por.values()] };
}

// D1028 · Motor › Consumo: quanto se gastou HOJE e NO MÊS (hora local), por fonte, e a última cota que cada assinatura informou.
// Soma só o que a fonte informou; `sem_custo`/`sem_tokens` dizem quantas respostas ficaram de fora da soma.
export function usoPeriodo(harness, agora = new Date()) {
  const dia = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate()).getTime(), mes = new Date(agora.getFullYear(), agora.getMonth(), 1).getTime();
  const soma = (linhas) => linhas.reduce((a, l) => ({ respostas: a.respostas + l.respostas, tokens: l.tokens == null ? a.tokens : (a.tokens ?? 0) + l.tokens, entrada: l.entrada == null ? a.entrada : (a.entrada ?? 0) + l.entrada,
    custo_usd: l.custo == null || l.tipo === 'local' ? a.custo_usd : (a.custo_usd ?? 0) + l.custo, sem_tokens: a.sem_tokens + l.sem_tokens, sem_custo: a.sem_custo + (l.tipo === 'local' ? 0 : l.sem_custo) }),
    { respostas: 0, tokens: null, entrada: null, custo_usd: null, sem_tokens: 0, sem_custo: 0 });
  const doMes = [], doDia = [], cotas = new Map();
  for (const s of harness.sessoes()) {
    const ev = harness.logDe(s.sessao).eventos().filter((e) => e.ts >= mes);
    if (!ev.length) continue;
    doMes.push(...usoPorFonte(ev)); doDia.push(...usoPorFonte(ev.filter((e) => e.ts >= dia)));
    for (const e of ev) if ((e.type === 'ui.assinatura' || (e.type === 'step.end' && e.payload?.assinatura)) && Array.isArray(e.payload?.cota) && e.payload.cota.length) {
      const nome = String(e.payload.nome || e.payload.assinatura || 'assinatura'), c = cotas.get(nome);
      if (!c || c.em < e.ts) cotas.set(nome, { nome, em: e.ts, janelas: e.payload.cota });
    }
  }
  const grupos = Map.groupBy(doMes, (l) => (l.tipo === 'local' ? 'Este computador' : l.nome));
  return { hoje: soma(doDia), mes: soma(doMes), dia_inicio: new Date(dia).toISOString(), mes_inicio: new Date(mes).toISOString(),
    fontes_mes: [...grupos.entries()].map(([nome, ls]) => ({ nome, tipo: ls[0].tipo, ...soma(ls) })),
    cotas: [...cotas.values()].sort((a, b) => b.em - a.em).map((c) => ({ ...c, em: new Date(c.em).toISOString() })) };
}
