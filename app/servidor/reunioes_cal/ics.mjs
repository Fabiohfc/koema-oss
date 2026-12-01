// R1 (D781) · leitor ICS puro (sem rede, sem disco): VEVENT → ocorrências numa janela. Espec: evidencias/retomada-maquina-a/r1-reunioes/F3.md (S1).
// Hora: UTC (Z), TZID IANA (Intl, hora de parede certa no horário de verão) ou flutuante (fuso do processo). Repetição: DAILY/WEEKLY com
// INTERVAL, COUNT, UNTIL, BYDAY, EXDATE e RECURRENCE-ID. O resto vira aviso, nunca chute.
const MAX_BYTES = 2 * 1024 * 1024, MAX_OCORRENCIAS = 2000, MAX_PASSOS = 100_000, DIA = 86_400_000;
const DIAS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

export const fusoValido = (tz) => { try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return true; } catch { return false; } };
// Diferença (ms) entre a hora de parede no fuso e o UTC, no instante `ms`.
function deslocamento(ms, tz) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' })
    .formatToParts(new Date(ms)).filter((x) => x.type !== 'literal').map((x) => [x.type, Number(x.value)]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ms / 1000) * 1000;
}
// Hora de parede {a,m,d,h,mi,s} → ms. tz: 'UTC' | IANA | null (flutuante = fuso do processo).
export function paraMs(w, tz) {
  if (tz === null) return new Date(w.a, w.m - 1, w.d, w.h, w.mi, w.s).getTime();
  const base = Date.UTC(w.a, w.m - 1, w.d, w.h, w.mi, w.s);
  if (tz === 'UTC') return base;
  let t = base - deslocamento(base, tz);
  t = base - deslocamento(t, tz);
  return t;
}
const somaDias = (w, n) => { const x = new Date(Date.UTC(w.a, w.m - 1, w.d) + n * DIA); return { ...w, a: x.getUTCFullYear(), m: x.getUTCMonth() + 1, d: x.getUTCDate() }; };
const diaDaSemana = (w) => new Date(Date.UTC(w.a, w.m - 1, w.d)).getUTCDay();

// "Nome;P1=v;P2="a:b":valor" → { nome, params, valor }
function propriedade(linha) {
  let i = 0, aspas = false;
  for (; i < linha.length; i++) { const c = linha[i]; if (c === '"') aspas = !aspas; else if (c === ':' && !aspas) break; }
  if (i >= linha.length) return null;
  const [nome, ...ps] = linha.slice(0, i).split(';');
  const params = Object.fromEntries(ps.map((p) => { const k = p.indexOf('='); return [p.slice(0, k).toUpperCase(), p.slice(k + 1).replace(/^"|"$/g, '')]; }));
  return { nome: nome.toUpperCase(), params, valor: linha.slice(i + 1) };
}
const texto = (v) => v.replace(/\\([nN])/g, '\n').replace(/\\([,;\\])/g, '$1').trim();

function horario(prop, avisos) {
  const v = prop.valor.trim(), m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/.exec(v);
  if (!m) return null;
  const w = { a: +m[1], m: +m[2], d: +m[3], h: +(m[4] ?? 0), mi: +(m[5] ?? 0), s: +(m[6] ?? 0) };
  if (!m[4] || prop.params.VALUE === 'DATE') return { w, tz: null, diaInteiro: true };
  let tz = m[7] ? 'UTC' : prop.params.TZID ?? null;
  if (tz && tz !== 'UTC' && !fusoValido(tz)) { avisos.add(`fuso "${tz}" desconhecido: tratado como hora local`); tz = null; }
  return { w, tz, diaInteiro: false };
}
function duracao(v) {
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec((v || '').trim());
  if (!m) return null;
  const ms = ((+(m[2] ?? 0) * 7 + +(m[3] ?? 0)) * 86400 + +(m[4] ?? 0) * 3600 + +(m[5] ?? 0) * 60 + +(m[6] ?? 0)) * 1000;
  return m[1] === '-' ? -ms : ms;
}

function eventos(textoIcs) {
  const linhas = textoIcs.replace(/\r?\n[ \t]/g, '').split(/\r?\n/);
  const lista = []; let ev = null;
  for (const l of linhas) {
    if (/^BEGIN:VEVENT$/i.test(l)) { ev = { props: [] }; continue; }
    if (/^END:VEVENT$/i.test(l)) { if (ev) lista.push(ev); ev = null; continue; }
    if (!ev) continue;
    const p = propriedade(l); if (p) ev.props.push(p);
  }
  return lista.map((e) => ({ um: (n) => e.props.find((p) => p.nome === n), todos: (n) => e.props.filter((p) => p.nome === n) }));
}

function regra(v) { return Object.fromEntries(v.split(';').map((x) => x.split('=')).map(([k, val]) => [k.toUpperCase(), val])); }

/** Ocorrências que tocam [de, ate). Lança Error se o texto passar de 2 MB. */
export function lerIcs(textoIcs, { de, ate }) {
  if (typeof textoIcs !== 'string') throw new Error('ICS precisa ser texto');
  if (Buffer.byteLength(textoIcs, 'utf8') > MAX_BYTES) throw new Error('ICS maior que 2 MB');
  const avisos = new Set(), saida = [], trocas = new Map(), mestres = [];
  for (const e of eventos(textoIcs)) {
    const uid = texto(e.um('UID')?.valor ?? ''), ini = e.um('DTSTART') && horario(e.um('DTSTART'), avisos);
    if (!uid || !ini) continue;
    const rid = e.um('RECURRENCE-ID');
    if (rid) { const r = horario(rid, avisos); if (r) trocas.set(`${uid}@${paraMs(r.w, r.tz)}`, e); continue; }
    mestres.push({ e, uid, ini });
  }
  const montar = (e, uid, ini, idMs, recorrente) => {
    if (/^CANCELLED$/i.test(e.um('STATUS')?.valor?.trim() ?? '')) return null;
    const inicio = paraMs(ini.w, ini.tz), f = e.um('DTEND') && horario(e.um('DTEND'), avisos);
    const dur = duracao(e.um('DURATION')?.valor);
    const fim = f ? paraMs(f.w, f.tz) : dur != null ? inicio + dur : ini.diaInteiro ? paraMs(somaDias(ini.w, 1), null) : inicio + 3600_000;
    return { id: `${uid}@${new Date(idMs).toISOString()}`, serie: uid, titulo: texto(e.um('SUMMARY')?.valor ?? '(sem título)') || '(sem título)', inicio, fim: Math.max(fim, inicio), dia_inteiro: ini.diaInteiro, recorrente };
  };
  const entra = (o) => o && o.fim > de && o.inicio < ate && saida.length < MAX_OCORRENCIAS && saida.push(o);
  for (const { e, uid, ini } of mestres) {
    const rr = e.um('RRULE') && regra(e.um('RRULE').valor.trim());
    const base = montar(e, uid, ini, paraMs(ini.w, ini.tz), Boolean(rr));
    if (!base) continue;
    if (!rr) { entra(base); continue; }
    if (!['DAILY', 'WEEKLY'].includes(rr.FREQ)) { avisos.add(`repetição ${rr.FREQ} ainda não suportada em "${base.titulo}": só a primeira ocorrência aparece`); entra({ ...base, recorrente: false }); continue; }
    const exc = new Set(e.todos('EXDATE').flatMap((p) => p.valor.split(',').map((v) => horario({ ...p, valor: v }, avisos)).filter(Boolean).map((h) => paraMs(h.w, h.tz ?? ini.tz))));
    const intervalo = Math.max(1, Number(rr.INTERVAL) || 1), conta = rr.COUNT ? Number(rr.COUNT) : Infinity;
    const ate_ = rr.UNTIL ? (() => { const h = horario({ params: {}, valor: rr.UNTIL }, avisos); return h ? paraMs(h.w, h.tz ?? ini.tz) : Infinity; })() : Infinity;
    const dias = rr.FREQ === 'WEEKLY' ? (rr.BYDAY ? rr.BYDAY.split(',').map((d) => DIAS.indexOf(d.replace(/^[+-]?\d+/, ''))).filter((d) => d >= 0) : [diaDaSemana(ini.w)]) : null;
    const dur = base.fim - base.inicio;
    let n = 0, passos = 0;
    const segunda = somaDias(ini.w, -((diaDaSemana(ini.w) + 6) % 7)); // semana começa na segunda (WKST=MO)
    for (let k = 0; n < conta && passos < MAX_PASSOS; k++) {
      const candidatos = rr.FREQ === 'DAILY' ? [somaDias(ini.w, k * intervalo)]
        : [...dias].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map((d) => somaDias(segunda, k * 7 * intervalo + ((d + 6) % 7))).filter((w) => Date.UTC(w.a, w.m - 1, w.d) >= Date.UTC(ini.w.a, ini.w.m - 1, ini.w.d));
      let parar = false;
      for (const w of candidatos) {
        passos++;
        const ms = paraMs(w, ini.tz);
        if (ms > ate_ || ms >= ate) { parar = true; break; }
        n++;
        if (!exc.has(ms)) {
          const troca = trocas.get(`${uid}@${ms}`);
          if (troca) { const ti = horario(troca.um('DTSTART'), avisos); entra(ti && montar(troca, uid, ti, ms, true)); }
          else entra({ ...base, id: `${uid}@${new Date(ms).toISOString()}`, inicio: ms, fim: ms + dur });
        }
        if (n >= conta) break;
      }
      if (parar) break;
    }
  }
  return { ocorrencias: saida.sort((a, b) => a.inicio - b.inicio || a.id.localeCompare(b.id)), avisos: [...avisos] };
}

/** Microsoft Graph `calendarView` → mesmo formato. Pronto para ligar quando o TI liberar Calendars.Read; nada aqui chama a rede. */
export function eventosDoGraph(resposta) {
  return (resposta?.value ?? []).filter((v) => v && !v.isCancelled && v.start?.dateTime && v.end?.dateTime).map((v) => {
    const conv = (x) => {
      const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})/.exec(x.dateTime);
      const tz = x.timeZone === 'UTC' || !x.timeZone ? 'UTC' : fusoValido(x.timeZone) ? x.timeZone : null;
      return paraMs({ a: +m[1], m: +m[2], d: +m[3], h: +m[4], mi: +m[5], s: +m[6] }, tz);
    };
    const serie = String(v.seriesMasterId || v.iCalUId || v.id), inicio = conv(v.start);
    return { id: `${serie}@${new Date(inicio).toISOString()}`, serie, titulo: String(v.subject || '(sem título)'), inicio, fim: conv(v.end), dia_inteiro: Boolean(v.isAllDay), recorrente: Boolean(v.seriesMasterId) };
  }).sort((a, b) => a.inicio - b.inicio);
}
