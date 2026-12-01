// R1 (D781 aprovada 26/11) · agenda de Reuniões: fontes ICS (arquivo, URL, caminho local), marcação "gravar sozinho" por reunião ou série
// (nada grava por padrão) e o agendador que começa e para a gravação no horário. Espec: evidencias/retomada-maquina-a/r1-reunioes/F3.md (S2–S4).
// A gravação em si é a do reunioes_auto (`gravador`: ocupado/comecar/parar); aqui só se decide QUANDO.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { recusa, tenta } from '../onda2/comum.mjs';
import { DEPENDE_DO_TI } from '../conectores/rotas.mjs';
import { lerIcs, fusoValido } from './ics.mjs';
import { horariosLivres } from './disponibilidade.mjs';

const MAX_BYTES = 2 * 1024 * 1024, MAX_FONTES = 10, DIA = 86_400_000, SEMANA = 7 * DIA;
const TIPOS = new Set(['arquivo', 'url', 'local']);

/** GET da URL do calendário: só http(s), 15 s, até 2 MB. */
export async function buscarIcs(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(15_000), headers: { accept: 'text/calendar, text/plain;q=0.5' } });
  if (!r.ok) throw new Error(`o servidor do calendário respondeu ${r.status}`);
  if (!/^https?:$/.test(new URL(r.url || url).protocol)) throw new Error('redirecionamento para fora de http(s)');
  if (Number(r.headers.get('content-length')) > MAX_BYTES) throw new Error('calendário maior que 2 MB');
  const t = await r.text();
  if (Buffer.byteLength(t, 'utf8') > MAX_BYTES) throw new Error('calendário maior que 2 MB');
  return t;
}

export function criarAgenda({ dir, buscar = buscarIcs, agora = Date.now, gravador, proibidoAgora = () => false, ocupadosExtra = () => [] } = {}) {
  const arq = (n) => path.join(dir, n), ARQ_FONTES = arq('fontes.json'), ARQ_MARCAS = arq('marcas.json'), ARQ_TRATADAS = arq('tratadas.json');
  const cache = (id) => arq(`fonte-${id}.ics`);
  const le = (p, alt) => tenta(() => JSON.parse(fs.readFileSync(p, 'utf8')), alt);
  function grava(p, dado) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(`${p}.tmp`, typeof dado === 'string' ? dado : JSON.stringify(dado), { mode: 0o600 });
    fs.renameSync(`${p}.tmp`, p);
  }
  const fontes = () => le(ARQ_FONTES, []);
  // N1 · expediente do anfitrião (cal-diy: disponibilidade). Padrão: fuso do processo, seg–sex 09:00–18:00.
  const ARQ_DISP = arq('disponibilidade.json');
  const PADRAO_DISP = () => ({ fuso: tenta(() => Intl.DateTimeFormat().resolvedOptions().timeZone, 'UTC') || 'UTC', semana: Object.fromEntries(['1', '2', '3', '4', '5'].map((d) => [d, [['09:00', '18:00']]])), excecoes: {} });
  const disponibilidade = () => le(ARQ_DISP, null) ?? PADRAO_DISP();
  const marcas = () => { const m = le(ARQ_MARCAS, {}); return { reunioes: m.reunioes ?? {}, series: m.series ?? {} }; };
  let emCurso = null, intervalos = [];

  const confereTexto = (t) => {
    if (typeof t !== 'string' || !t.trim()) recusa(400, 'o calendário veio vazio');
    if (Buffer.byteLength(t, 'utf8') > MAX_BYTES) recusa(400, 'calendário maior que 2 MB');
    if (!/BEGIN:VCALENDAR/i.test(t)) recusa(400, 'isto não é um arquivo de calendário (falta BEGIN:VCALENDAR)');
    try { lerIcs(t, { de: 0, ate: 1 }); } catch (e) { recusa(400, `ICS ilegível: ${e.message}`); }
    return t;
  };
  const urlDe = (bruta) => {
    let u; try { u = new URL(String(bruta ?? '').trim()); } catch { recusa(400, 'endereço do calendário inválido'); }
    if (u.protocol === 'webcal:') u = new URL('https:' + u.href.slice('webcal:'.length));
    if (!['http:', 'https:'].includes(u.protocol)) recusa(400, 'o endereço do calendário precisa ser http, https ou webcal');
    return u;
  };
  const caminhoDe = (c) => {
    if (typeof c !== 'string' || !path.isAbsolute(c)) recusa(400, 'informe o caminho completo do arquivo .ics');
    if (!/\.ics$/i.test(c)) recusa(400, 'o arquivo local precisa terminar em .ics');
    const st = tenta(() => fs.statSync(c), null);
    if (!st?.isFile()) recusa(400, 'arquivo .ics não encontrado');
    if (st.size > MAX_BYTES) recusa(400, 'calendário maior que 2 MB');
    return c;
  };
  async function lerFonte(f) {
    if (f.tipo === 'url') return confereTexto(await buscar(f.url));
    if (f.tipo === 'local') return confereTexto(fs.readFileSync(caminhoDe(f.caminho), 'utf8'));
    return fs.readFileSync(cache(f.id), 'utf8');
  }
  // Mesma reunião em duas fontes aparece uma vez (a da primeira fonte); `porFonte` conta o que cada fonte trouxe, antes de tirar repetidas.
  function ocorrencias(de, ate, porFonte = {}) {
    const vistas = new Set(), lista = [];
    for (const f of fontes()) {
      const t = tenta(() => fs.readFileSync(cache(f.id), 'utf8'), null);
      const dela = t ? tenta(() => lerIcs(t, { de, ate }).ocorrencias, []) : [];
      porFonte[f.id] = dela.length;
      for (const o of dela) if (!vistas.has(o.id)) { vistas.add(o.id); lista.push({ ...o, fonte: f.id }); }
    }
    return lista.sort((a, b) => a.inicio - b.inicio);
  }
  function marcado(o, m = marcas()) {
    if (Object.hasOwn(m.reunioes, o.id)) return m.reunioes[o.id] ? 'reuniao' : null;
    return m.series[o.serie] ? 'serie' : null;
  }

  async function adicionarFonte(c = {}) {
    if (!TIPOS.has(c.tipo)) recusa(400, 'tipo de fonte: arquivo, url ou local');
    const lista = fontes();
    if (lista.length >= MAX_FONTES) recusa(400, `no máximo ${MAX_FONTES} calendários`);
    const id = crypto.randomBytes(6).toString('hex'), nome = String(c.nome ?? '').slice(0, 80);
    let f, t;
    if (c.tipo === 'arquivo') { t = confereTexto(c.conteudo); f = { id, tipo: 'arquivo', nome: nome || 'calendário importado', rotulo: nome || 'arquivo importado' }; }
    else if (c.tipo === 'url') {
      const u = urlDe(c.url);
      f = { id, tipo: 'url', nome: nome || u.host, url: u.href, rotulo: `${u.protocol}//${u.host}` };
      try { t = confereTexto(await buscar(u.href)); } catch (e) { if (e.status) throw e; recusa(400, `não consegui ler o calendário: ${e.message}`); }
    } else { const p = caminhoDe(c.caminho); f = { id, tipo: 'local', nome: nome || path.basename(p), caminho: p, rotulo: path.basename(p) }; t = confereTexto(fs.readFileSync(p, 'utf8')); }
    grava(cache(id), t);
    grava(ARQ_FONTES, [...lista, { ...f, atualizado: agora(), erro: null }]);
    return { feito: `calendário "${f.nome}" adicionado`, ...listar() };
  }
  async function sincronizar() {
    const lista = fontes();
    for (const f of lista) {
      if (f.tipo === 'arquivo') continue;
      try { grava(cache(f.id), await lerFonte(f)); f.atualizado = agora(); f.erro = null; }
      catch (e) { f.erro = String(e.message || e).slice(0, 200); } // falha mantém o último resultado bom
    }
    grava(ARQ_FONTES, lista);
    return { feito: 'calendários sincronizados', ...listar() };
  }
  function removerFonte({ id } = {}) {
    const lista = fontes();
    if (!lista.some((f) => f.id === id)) recusa(404, 'calendário não encontrado');
    tenta(() => fs.unlinkSync(cache(id)));
    grava(ARQ_FONTES, lista.filter((f) => f.id !== id));
    return { feito: 'calendário removido', ...listar() };
  }
  function listar() {
    const t = agora(), m = marcas(), conta = {}, oc = ocorrencias(t, t + SEMANA, conta);
    return {
      reunioes: oc.map((o) => { const por = marcado(o, m); return { ...o, gravar: por !== null, marcada_por: por, serie_marcada: Boolean(m.series[o.serie]) }; }), // F4 R1: série marcada com exceção desta
      fontes: fontes().map(({ id, tipo, nome, rotulo, atualizado, erro }) => ({ id, tipo, nome, rotulo, atualizado, erro, reunioes: conta[id] ?? 0 })),
      trabalho: { id: DEPENDE_DO_TI[0].id, nome: DEPENDE_DO_TI[0].nome, estado: DEPENDE_DO_TI[0].estado, motivo: DEPENDE_DO_TI[0].motivo, falta: DEPENDE_DO_TI[0].falta },
      gravando: emCurso ? { id: emCurso.id, titulo: emCurso.titulo } : null,
    };
  }
  function marcar({ id, serie, gravar } = {}) {
    if (typeof gravar !== 'boolean') recusa(400, '`gravar` precisa ser verdadeiro ou falso');
    const t = agora(), oc = ocorrencias(t - DIA, t + 30 * DIA), m = marcas();
    if (serie !== undefined) {
      if (!oc.some((o) => o.serie === serie)) recusa(404, 'série não encontrada na agenda');
      if (gravar) m.series[serie] = true; else delete m.series[serie];
    } else {
      if (!oc.some((o) => o.id === id)) recusa(404, 'reunião não encontrada na agenda');
      m.reunioes[id] = gravar;
    }
    grava(ARQ_MARCAS, m);
    return { feito: gravar ? 'esta reunião vai gravar sozinha' : 'esta reunião não grava sozinha', ...listar() };
  }
  const HM = /^([01]\d|2[0-3]):[0-5]\d$/;
  const faixasValidas = (lista, onde) => {
    if (!Array.isArray(lista)) recusa(400, `${onde}: lista de faixas`);
    const ord = [...lista].map((f) => { if (!Array.isArray(f) || f.length !== 2 || !f.every((x) => typeof x === 'string' && HM.test(x)) || f[0] >= f[1]) recusa(400, `${onde}: faixa inválida (use ["HH:MM","HH:MM"], início antes do fim)`); return f; })
      .sort((a, b) => a[0].localeCompare(b[0]));
    ord.forEach((f, i) => { if (i && f[0] < ord[i - 1][1]) recusa(400, `${onde}: faixas sobrepostas`); });
    return ord;
  };
  function configurarDisponibilidade({ fuso, semana = {}, excecoes = {} } = {}) {
    if (typeof fuso !== 'string' || !fusoValido(fuso)) recusa(400, 'fuso inválido (use um nome como America/Sao_Paulo)');
    if (!semana || typeof semana !== 'object' || Array.isArray(semana)) recusa(400, 'semana inválida');
    const sem = {};
    for (const [d, l] of Object.entries(semana)) { if (!/^[1-7]$/.test(d)) recusa(400, 'dia da semana de 1 (segunda) a 7 (domingo)'); sem[d] = faixasValidas(l, `dia ${d}`); }
    const exc = {};
    for (const [data, l] of Object.entries(excecoes || {})) {
      const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(data), x = m && new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
      if (!x || x.getUTCMonth() + 1 !== +m[2] || x.getUTCDate() !== +m[3]) recusa(400, `data de exceção inválida: ${data}`);
      exc[data] = faixasValidas(l, data);
    }
    const c = { fuso, semana: sem, excecoes: exc };
    grava(ARQ_DISP, c);
    return { feito: 'expediente gravado', config: c };
  }
  function livres({ dias = 7, duracao = 30, passo = duracao } = {}) {
    if (!Number.isInteger(dias) || dias < 1 || dias > 14) recusa(400, 'dias de 1 a 14');
    if (!Number.isInteger(duracao) || duracao < 15 || duracao > 240) recusa(400, 'duração de 15 a 240 minutos');
    if (!Number.isInteger(passo) || passo < 5 || passo > 120) recusa(400, 'passo de 5 a 120 minutos');
    return livresPara({ dias, duracao, passo });
  }
  // CAL2: também desconta as reservas confirmadas (ocupadosExtra). Faixa própria: o tipo de evento vai de 5 a 240 min (CAL1), o piso de 15 é só da consulta da tela.
  function livresPara({ dias, duracao, passo = duracao, semExtras = false, horizonteMax = 14 }) { // CAL5: semExtras = quem chama desconta as reservas (assentos)
    if (!Number.isInteger(horizonteMax) || horizonteMax < 14 || horizonteMax > 42) recusa(400, 'horizonteMax: inteiro de 14 a 42');
    if (!Number.isInteger(dias) || dias < 1 || dias > horizonteMax) recusa(400, `dias de 1 a ${horizonteMax}`); // CAL6: só a série semanal pede horizonteMax maior (até 7*(6-1)+7 = 42); o padrão continua 14
    if (!Number.isInteger(duracao) || duracao < 5 || duracao > 240) recusa(400, 'duração de 5 a 240 minutos');
    if (!Number.isInteger(passo) || passo < 5 || passo > 240) recusa(400, 'passo de 5 a 240 minutos');
    const t = agora(), c = disponibilidade(), ate = t + dias * DIA;
    return { fuso: c.fuso, config: c, slots: horariosLivres({ de: t, ate, agora: t, ...c, ocupados: [...ocorrencias(t - DIA, ate), ...(semExtras ? [] : ocupadosExtra())], duracaoMin: duracao, passoMin: passo }) };
  }
  async function tique() {
    const t = agora();
    if (emCurso) {
      if (!gravador.ocupado()) { emCurso = null; return; } // parou pela faixa: não recomeça
      if (t >= emCurso.fim) { emCurso = null; await gravador.parar(); }
      return;
    }
    if (gravador.ocupado() || proibidoAgora()) return;
    const tratadas = new Set(le(ARQ_TRATADAS, []));
    const alvo = ocorrencias(t - DIA, t + DIA).find((o) => !o.dia_inteiro && o.inicio <= t && t < o.fim && marcado(o) && !tratadas.has(o.id));
    if (!alvo) return;
    grava(ARQ_TRATADAS, [...tratadas, alvo.id].slice(-500));
    emCurso = { id: alvo.id, fim: alvo.fim, titulo: alvo.titulo };
    try { await gravador.comecar({ titulo: alvo.titulo }); } catch (e) { emCurso = null; throw e; }
  }
  return {
    adicionarFonte, sincronizar, removerFonte, listar, marcar, tique, livres, livresPara, configurarDisponibilidade,
    iniciar({ tiqueMs = 15_000, syncMs = 15 * 60_000 } = {}) {
      if (intervalos.length) return;
      intervalos = [setInterval(() => { tique().catch((e) => tenta(() => console.error('[reunioes_cal]', e.message))); }, tiqueMs).unref(),
        setInterval(() => { sincronizar().catch(() => {}); }, syncMs).unref()];
    },
    parar() { intervalos.forEach(clearInterval); intervalos = []; },
  };
}

export function registrarAgenda(roteador, agenda, { soLeitura = false } = {}) {
  roteador.leitura('/api/k/reunioes/agenda', () => ({ ...agenda.listar(), escrita: !soLeitura })); // F4 R1: a tela esconde as escritas em só leitura
  roteador.leitura('/api/k/reunioes/agenda/livres', (q) => agenda.livres({ dias: Number(q?.get?.('dias') ?? 7), duracao: Number(q?.get?.('duracao') ?? 30) }));
  if (soLeitura) return;
  roteador.escrita('/api/k/reunioes/agenda/disponibilidade', (c) => agenda.configurarDisponibilidade(c || {}));
  roteador.escrita('/api/k/reunioes/agenda/fonte', (c) => agenda.adicionarFonte(c || {}));
  roteador.escrita('/api/k/reunioes/agenda/remover', (c) => agenda.removerFonte(c || {}));
  roteador.escrita('/api/k/reunioes/agenda/sincronizar', () => agenda.sincronizar());
  roteador.escrita('/api/k/reunioes/agenda/marcar', (c) => agenda.marcar(c || {}));
}
