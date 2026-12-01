// CAL2 · reserva local de um tipo de evento ativo (estilo cal-diy): horário tirado do expediente N1 menos calendários R1 menos reservas,
// UID persistente, repetição segura por opId, uma só confirmação por horário e cancelamento pelo código. Fica na instância local:
// quem reserva é outra janela com o token desta instância. Sem e-mail, convite, vídeo ou calendário externo.
// Conferir e gravar são síncronos no mesmo processo, então duas confirmações do mesmo horário nunca passam juntas.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Recusa } from '../onda2/comum.mjs';

const TETO = 500, TETO_ARQUIVO = 256 * 1024, DIAS = 7;
const UID = /^r_[0-9a-f]{16}$/, OPID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, CONTROLE = /[\u0000-\u001f\u007f]/;
const nega = (status, erro) => { throw new Recusa(status, erro); };
const tenta = (fn) => { try { return fn(); } catch { return false; } };
const valida = (r) => Boolean(r && UID.test(r.uid) && OPID.test(r.opId) && typeof r.tipo === 'string' && Number.isSafeInteger(r.inicio)
  && Number.isSafeInteger(r.fim) && r.fim > r.inicio && typeof r.nome === 'string' && r.nome.length >= 1 && r.nome.length <= 80
  && !CONTROLE.test(r.nome) && ['confirmada', 'cancelada', 'remarcada'].includes(r.estado)
  && (r.serie === undefined || /^s_[0-9a-f]{16}$/.test(r.serie)) // CAL6: série semanal
  && (r.grupo === undefined || /^g_[0-9a-f]{16}$/.test(r.grupo)) // CAL5: assentos do mesmo horário
  && (r.original === undefined || UID.test(r.original)) && (r.remarcadaPara === undefined || UID.test(r.remarcadaPara))); // CAL3: vínculo da remarcação

export function criarReservas({ dados, tipos, agenda, somenteLeitura = false, agora = Date.now, ttlMs = 5 * 60_000, aoMudar = () => {} }) {
  const avisa = (evento, r) => { try { aoMudar(evento, r); } catch { /* CAL7: aviso nunca desfaz a gravação */ } };
  // CAL4: holds só em memória ({cliente → tipo, inicio, fim, expira}); vencido não conta, sem temporizador. Reiniciar solta todos.
  const holds = new Map(), TETO_HOLDS = 200;
  const clienteOk = (x) => typeof x === 'string' && OPID.test(x); // cliente = UUID gerado pela janela (OPID é a regex de UUID)
  const vivos = (exceto) => [...holds].filter(([k, h]) => k !== exceto && h.expira > agora()).map(([, h]) => h);
  const dir = path.join(dados, 'reservas'), arq = path.join(dir, 'reservas.json');
  const escrita = () => { if (somenteLeitura) nega(403, 'modo só leitura: escrita desligada nesta instância'); };
  const ler = () => {
    let bruto;
    try {
      if (fs.statSync(arq).size > TETO_ARQUIVO) nega(503, 'arquivo de reservas grande demais: não foi lido');
      bruto = fs.readFileSync(arq, 'utf8');
    } catch (e) { if (e?.code === 'ENOENT') return []; throw e; }
    const d = tenta(() => JSON.parse(bruto));
    if (!d || d.versao !== 1 || !Array.isArray(d.reservas) || d.reservas.length > TETO || !d.reservas.every(valida)) nega(503, 'arquivo de reservas ilegível: não foi alterado');
    return d.reservas;
  };
  const grava = (lista) => {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const tmp = `${arq}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    const fd = fs.openSync(tmp, 'wx', 0o600);
    try { fs.writeFileSync(fd, JSON.stringify({ versao: 1, reservas: lista })); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    fs.renameSync(tmp, arq);
  };
  const recibo = (r) => ({ uid: r.uid, tipo: r.tipo, inicio: r.inicio, fim: r.fim, nome: r.nome, estado: r.estado,
    ...(r.serie ? { serie: r.serie } : {}), ...(r.grupo ? { grupo: r.grupo } : {}), ...(r.original ? { original: r.original } : {}), ...(r.remarcadaPara ? { remarcadaPara: r.remarcadaPara } : {}) });
  const horarios = (tipoId, cliente, dias = DIAS) => {
    const t = tipos.ver(tipoId); // 404 se não for página ativa
    // CAL5: a agenda só desconta o expediente e os calendários; aqui entram reservas e holds, com lugares por horário.
    const h = agenda.livresPara({ dias, duracao: t.duracao, semExtras: true, ...(dias > 14 ? { horizonteMax: 7 * 6 } : {}) }), lugares = t.lugares ?? 1;
    const conf = ler().filter((r) => r.estado === 'confirmada'), outros = vivos(cliente);
    const mesmo = (x, s) => x.tipo === tipoId && x.inicio === s.inicio;
    const sobrepoe = (x, s) => x.inicio < s.fim && s.inicio < x.fim;
    const slots = h.slots.flatMap((s) => {
      if (conf.some((r) => !mesmo(r, s) && sobrepoe(r, s)) || outros.some((o) => !mesmo(o, s) && sobrepoe(o, s))) return [];
      const ocupados = conf.filter((r) => mesmo(r, s)).length + outros.filter((o) => mesmo(o, s)).length;
      return ocupados < lugares ? [{ ...s, lugares, ocupados }] : [];
    });
    return { fuso: h.fuso, tipo: t, slots };
  };
  const grupoDe = (lista, tipo, inicio) => lista.find((r) => r.estado === 'confirmada' && r.tipo === tipo && r.inicio === inicio && r.grupo)?.grupo
    || 'g_' + crypto.randomBytes(8).toString('hex');
  // CAL6: mesma hora de parede no fuso do expediente, a cada 7 dias (o UTC muda no horário de verão).
  const SEMANA = 7 * 86_400_000;
  const parede = (ms, fuso) => new Intl.DateTimeFormat('en-CA', { timeZone: fuso, hourCycle: 'h23', weekday: 'short', hour: '2-digit', minute: '2-digit' }).format(ms);
  function reservarSerie(c, nome, lista) {
    if (!Number.isInteger(c.semanas) || c.semanas < 2 || c.semanas > 6) nega(400, 'repetir de 2 a 6 semanas');
    if ((tipos.ver(c.tipo).lugares ?? 1) > 1) nega(400, 'série semanal só em tipo de um lugar');
    const mesmas = lista.filter((r) => r.opId === c.opId).sort((a, b) => a.inicio - b.inicio);
    if (mesmas.length) {
      if (mesmas[0].tipo !== c.tipo || mesmas[0].inicio !== c.inicio || mesmas[0].nome !== nome || mesmas.length !== c.semanas) nega(409, 'este opId já fez outra reserva');
      return { serie: mesmas[0].serie, reservas: mesmas.map(recibo) };
    }
    const h = horarios(c.tipo, doCliente(c), 7 * (c.semanas - 1) + DIAS), alvo = parede(c.inicio, h.fuso);
    const ocorr = Array.from({ length: c.semanas }, (_, k) => h.slots.find((s) => Math.abs(s.inicio - (c.inicio + k * SEMANA)) <= 2 * 3_600_000 && parede(s.inicio, h.fuso) === alvo));
    if (ocorr[0]?.inicio !== c.inicio || ocorr.some((s) => !s)) nega(409, 'nem todas as semanas estão livres nesse horário; nada foi reservado');
    if (lista.length + ocorr.length > TETO) nega(409, `limite de ${TETO} reservas`);
    if (c.cliente) holds.delete(c.cliente);
    const serie = 's_' + crypto.randomBytes(8).toString('hex');
    const novas = ocorr.map((s) => ({ uid: 'r_' + crypto.randomBytes(8).toString('hex'), opId: c.opId, tipo: c.tipo, inicio: s.inicio, fim: s.fim, nome, estado: 'confirmada', serie, grupo: grupoDe(lista, c.tipo, s.inicio) }));
    grava([...lista, ...novas]);
    novas.forEach((r) => avisa('RESERVA_CONFIRMADA', r));
    return { serie, reservas: novas.map(recibo) };
  }
  const doCliente = (c) => { if (c.cliente !== undefined && !clienteOk(c.cliente)) nega(400, 'cliente inválido'); return c.cliente; };

  return {
    // F4 CAL2: arquivo ilegível não pode virar "tudo livre" na Agenda; o 503 sobe para quem pede os horários
    ocupados: () => ler().filter((r) => r.estado === 'confirmada').map((r) => ({ inicio: r.inicio, fim: r.fim })),
    horarios,
    reservar(c) {
      escrita();
      if (typeof c?.opId !== 'string' || !OPID.test(c.opId)) nega(400, 'opId ausente ou inválido');
      const nome = typeof c.nome === 'string' ? c.nome.trim() : '';
      if (!nome || nome.length > 80 || CONTROLE.test(nome)) nega(400, 'nome de 1 a 80 caracteres, sem quebra de linha');
      if (!Number.isSafeInteger(c.inicio)) nega(400, 'início inválido');
      const lista = ler();
      if (c.semanas !== undefined) return reservarSerie(c, nome, lista);
      const mesma = lista.find((r) => r.opId === c.opId);
      if (mesma) {
        if (mesma.serie || mesma.tipo !== c.tipo || mesma.inicio !== c.inicio || mesma.nome !== nome) nega(409, 'este opId já fez outra reserva');
        return recibo(mesma);
      }
      const slot = horarios(c.tipo, doCliente(c)).slots.find((s) => s.inicio === c.inicio);
      if (!slot) nega(409, 'horário não está mais livre');
      if (lista.length >= TETO) nega(409, `limite de ${TETO} reservas`);
      const r = { uid: 'r_' + crypto.randomBytes(8).toString('hex'), opId: c.opId, tipo: c.tipo, inicio: slot.inicio, fim: slot.fim, nome, estado: 'confirmada', grupo: grupoDe(lista, c.tipo, slot.inicio) };
      grava([...lista, r]);
      if (c.cliente) holds.delete(c.cliente); // confirmar consome o hold, só depois de gravar
      avisa('RESERVA_CONFIRMADA', r);
      return recibo(r);
    },
    /** CAL3: a original vira "remarcada" e nasce a nova "confirmada" ligada a ela, numa gravação só. O horário da própria reserva não conta como livre. */
    remarcar(c) {
      escrita();
      if (typeof c?.opId !== 'string' || !OPID.test(c.opId)) nega(400, 'opId ausente ou inválido');
      if (!Number.isSafeInteger(c.inicio)) nega(400, 'início inválido');
      const lista = ler(), mesma = lista.find((r) => r.opId === c.opId);
      if (mesma) {
        if (mesma.original !== c.uid || mesma.inicio !== c.inicio) nega(409, 'este opId já fez outra reserva');
        return recibo(mesma);
      }
      const i = typeof c.uid === 'string' && UID.test(c.uid) ? lista.findIndex((r) => r.uid === c.uid) : -1;
      if (i < 0) nega(404, 'reserva não encontrada');
      const orig = lista[i];
      if (orig.estado !== 'confirmada') nega(409, `reserva ${orig.estado}: não dá para remarcar`);
      const slot = horarios(orig.tipo, doCliente(c)).slots.find((s) => s.inicio === c.inicio);
      if (!slot) nega(409, 'horário não está mais livre');
      if (lista.length >= TETO) nega(409, `limite de ${TETO} reservas`);
      const nova = { uid: 'r_' + crypto.randomBytes(8).toString('hex'), opId: c.opId, tipo: orig.tipo, inicio: slot.inicio, fim: slot.fim, nome: orig.nome, estado: 'confirmada', original: orig.uid, grupo: grupoDe(lista, orig.tipo, slot.inicio) };
      grava([...lista.with(i, { ...orig, estado: 'remarcada', remarcadaPara: nova.uid }), nova]);
      if (c.cliente) holds.delete(c.cliente); // só depois de gravar: recusa (409/teto) ou falha de disco não consome a escolha
      avisa('RESERVA_REMARCADA', nova);
      return recibo(nova);
    },
    /** CAL4: segura o horário para esta janela por `ttlMs`; outro cliente não o vê nem confirma até vencer ou liberar. */
    segurar(c) {
      escrita();
      if (!clienteOk(c?.cliente)) nega(400, 'cliente inválido');
      if (!Number.isSafeInteger(c.inicio)) nega(400, 'início inválido');
      const slot = horarios(c.tipo, c.cliente).slots.find((s) => s.inicio === c.inicio);
      if (!slot) nega(409, 'horário não está mais livre');
      for (const [k, h] of holds) if (h.expira <= agora()) holds.delete(k);
      if (!holds.has(c.cliente) && holds.size >= TETO_HOLDS) nega(409, 'muitas escolhas em aberto agora; tente em alguns minutos');
      const h = { tipo: c.tipo, inicio: slot.inicio, fim: slot.fim, expira: agora() + ttlMs };
      holds.set(c.cliente, h);
      return { inicio: h.inicio, fim: h.fim, expiraEm: h.expira };
    },
    liberar(c) {
      escrita();
      if (!clienteOk(c?.cliente)) nega(400, 'cliente inválido');
      return { liberado: holds.delete(c.cliente) };
    },
    ver(uid) {
      const lista = ler(), r = typeof uid === 'string' && UID.test(uid) ? lista.find((x) => x.uid === uid) : null;
      if (!r) nega(404, 'reserva não encontrada');
      const t = tipos.listar().find((x) => x.id === r.tipo);
      const assentos = r.grupo ? { lugares: t?.lugares ?? 1, ocupados: lista.filter((x) => x.grupo === r.grupo && x.estado === 'confirmada').length } : {};
      const serie = r.serie ? { ocorrencias: lista.filter((x) => x.serie === r.serie).sort((a, b) => a.inicio - b.inicio).map((x) => ({ uid: x.uid, inicio: x.inicio, estado: x.estado })) } : {};
      return { ...recibo(r), ...assentos, ...serie, tipo: t ? { id: t.id, titulo: t.titulo, duracao: t.duracao, encontro: t.encontro } : { id: r.tipo, titulo: '(tipo removido)', duracao: null, encontro: null } };
    },
    cancelar(c) {
      escrita();
      const lista = ler(), i = typeof c?.uid === 'string' && UID.test(c.uid) ? lista.findIndex((r) => r.uid === c.uid) : -1;
      if (i < 0) nega(404, 'reserva não encontrada');
      if (c.restantes === true && lista[i].serie) { // CAL6: esta e as próximas da série que ainda não começaram
        const t = agora(), alvo = lista[i].serie, canceladas = [];
        const nova = lista.map((r) => (r.serie === alvo && r.estado === 'confirmada' && r.inicio >= t && r.inicio >= lista[i].inicio ? (canceladas.push(r.uid), { ...r, estado: 'cancelada' }) : r));
        if (canceladas.length) { grava(nova); nova.filter((r) => canceladas.includes(r.uid)).forEach((r) => avisa('RESERVA_CANCELADA', r)); }
        return { uid: lista[i].uid, estado: nova[i].estado, canceladas };
      }
      if (lista[i].estado === 'remarcada') nega(409, 'reserva remarcada: cancele a nova');
      if (lista[i].estado !== 'cancelada') { const c2 = { ...lista[i], estado: 'cancelada' }; grava(lista.with(i, c2)); avisa('RESERVA_CANCELADA', c2); }
      return { uid: lista[i].uid, estado: 'cancelada' };
    },
  };
}

export function registrarReservas(rot, reservas) {
  rot.leitura('/api/k/reservas/horarios', (q) => reservas.horarios(q.get('tipo'), q.get('cliente') || undefined));
  rot.leitura('/api/k/reservas/reserva', (q) => reservas.ver(q.get('uid')));
  rot.escrita('/api/k/reservas/reservar', (c) => ({ reserva: reservas.reservar(c), feito: 'reserva confirmada' }), { limiteCorpo: 4096 });
  rot.escrita('/api/k/reservas/remarcar', (c) => ({ reserva: reservas.remarcar(c), feito: 'reserva remarcada' }), { limiteCorpo: 4096 });
  rot.escrita('/api/k/reservas/segurar', (c) => ({ hold: reservas.segurar(c), feito: 'horário seguro' }), { limiteCorpo: 4096 });
  rot.escrita('/api/k/reservas/liberar', (c) => ({ ...reservas.liberar(c), feito: 'horário liberado' }), { limiteCorpo: 4096 });
  rot.escrita('/api/k/reservas/cancelar', (c) => ({ reserva: reservas.cancelar(c), feito: 'reserva cancelada' }), { limiteCorpo: 4096 });
}
