// P1 · feed ICS privado das tarefas com data da Agenda (estilo OpenProject): token próprio do feed (só o SHA-256 fica no disco),
// UID estável por tarefa, dias inteiros. Sem token, token errado ou revogado = 404 (não revela que existe). Só leitura: nada volta para a Agenda.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const falha = (status, erro) => Object.assign(new Error(erro), { status });
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');
const esc = (t) => String(t).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const dia = (iso) => iso.replace(/-/g, '');
const diaSeguinte = (iso) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10).replace(/-/g, ''); };
const carimbo = (ms) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
/** Dobra em 75 octetos sem partir caractere UTF-8 (RFC 5545 §3.1). */
function dobra(linha) {
  const partes = []; let atual = '', bytes = 0;
  for (const ch of linha) {
    const n = Buffer.byteLength(ch);
    if (bytes + n > 75) { partes.push(atual); atual = ' '; bytes = 1; }
    atual += ch; bytes += n;
  }
  partes.push(atual);
  return partes.join('\r\n');
}

export function icsDeTarefas(tarefas, agora) {
  const linhas = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Koema//Agenda de tarefas//PT', 'CALSCALE:GREGORIAN', 'X-WR-CALNAME:Koema · Agenda de tarefas'];
  for (const t of tarefas) {
    const a = t.agenda;
    if (!a?.inicio || !a?.fim || !/^\d{4}-\d{2}-\d{2}$/.test(a.inicio) || !/^\d{4}-\d{2}-\d{2}$/.test(a.fim)) continue;
    linhas.push('BEGIN:VEVENT', `UID:tarefa-${t.sessao}@koema.local`, `DTSTAMP:${carimbo(agora)}`, `DTSTART;VALUE=DATE:${dia(a.inicio)}`,
      `DTEND;VALUE=DATE:${diaSeguinte(a.fim)}`, `SUMMARY:${esc(t.objetivo || 'Tarefa')}`, ...(t.estado === 'concluida' ? ['STATUS:COMPLETED'] : []), 'END:VEVENT');
  }
  linhas.push('END:VCALENDAR');
  return linhas.map(dobra).join('\r\n') + '\r\n';
}

export function criarFeedAgenda({ dados, listar, agora = Date.now, somenteLeitura = false }) {
  const arq = path.join(dados, 'agenda-feed.json');
  const ler = () => { try { const d = JSON.parse(fs.readFileSync(arq, 'utf8')); return d?.versao === 1 && /^[0-9a-f]{64}$/.test(d.hash) ? d : null; } catch { return null; } };
  const grava = (d) => {
    fs.mkdirSync(dados, { recursive: true, mode: 0o700 });
    const tmp = `${arq}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    const fd = fs.openSync(tmp, 'wx', 0o600);
    try { fs.writeFileSync(fd, JSON.stringify(d)); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    fs.renameSync(tmp, arq);
  };
  const escrita = () => { if (somenteLeitura) throw falha(403, 'modo só leitura: escrita desligada nesta instância'); };
  return {
    estado() { const d = ler(); return { ativo: Boolean(d), desde: d?.desde ?? null }; },
    gerar() { escrita(); const token = crypto.randomBytes(32).toString('hex'); grava({ versao: 1, hash: sha(token), desde: agora() }); return { token }; },
    revogar() { escrita(); fs.rmSync(arq, { force: true }); return { ativo: false }; },
    ics(token) {
      const d = ler();
      if (!d || typeof token !== 'string' || !/^[0-9a-f]{64}$/.test(token) || !crypto.timingSafeEqual(Buffer.from(sha(token), 'hex'), Buffer.from(d.hash, 'hex'))) throw falha(404, 'não encontrado');
      return icsDeTarefas(listar(), agora());
    },
  };
}
