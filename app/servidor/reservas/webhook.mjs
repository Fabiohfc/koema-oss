// CAL7 · webhook de reserva assinado (HMAC-SHA256) para um destino LOCAL (127.0.0.1, localhost ou [::1]); nada sai da máquina.
// O dono liga/desliga; a entrega é depois da gravação, sem seguir redirecionamento, prazo de 5 s, e nunca desfaz a reserva.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Recusa } from '../onda2/comum.mjs';

const LOCAIS = new Set(['127.0.0.1', 'localhost', '[::1]']);
const nega = (status, erro) => { throw new Recusa(status, erro); };
const tenta = (fn) => { try { return fn(); } catch { return null; } };

export function urlLocal(v) {
  const u = typeof v === 'string' && v.length <= 500 ? tenta(() => new URL(v)) : null;
  const portaExplicita = typeof v === 'string' && /^http:\/\/[^/?#]*:\d+(?=[/?#]|$)/i.test(v); // `:80` explícito some em `u.port`, mas continua sendo porta informada
  if (!u || u.protocol !== 'http:' || !LOCAIS.has(u.hostname) || u.username || u.password || !portaExplicita) nega(400, 'webhook só para http://127.0.0.1, localhost ou [::1] com porta (destino local)');
  if (u.hostname === 'localhost') u.hostname = '127.0.0.1'; // IP literal: o nome não é resolvido de novo na hora de conectar (hosts/DNS poderiam apontar para fora)
  return u.href;
}

export function criarWebhook({ dados, somenteLeitura = false, agora = Date.now, buscar = fetch }) {
  const dir = path.join(dados, 'reservas'), arq = path.join(dir, 'webhook.json');
  let ultima = null;
  const ler = () => {
    const d = tenta(() => JSON.parse(fs.readFileSync(arq, 'utf8')));
    return d && d.versao === 1 && typeof d.segredo === 'string' && /^[0-9a-f]{64}$/.test(d.segredo) ? d : null;
  };
  const grava = (d) => {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const tmp = `${arq}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    const fd = fs.openSync(tmp, 'wx', 0o600);
    try { fs.writeFileSync(fd, JSON.stringify(d)); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    fs.renameSync(tmp, arq);
  };
  async function entrega(cfg, corpo) {
    const texto = JSON.stringify(corpo);
    const assinatura = 'sha256=' + crypto.createHmac('sha256', Buffer.from(cfg.segredo, 'hex')).update(texto).digest('hex');
    try {
      const r = await buscar(cfg.url, { method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(5000),
        headers: { 'content-type': 'application/json', 'x-koema-assinatura': assinatura }, body: texto });
      ultima = { evento: corpo.evento, uid: corpo.uid, status: r.status, em: agora() };
    } catch (e) { ultima = { evento: corpo.evento, uid: corpo.uid, erro: String(e?.cause?.code || e?.name || 'falha'), em: agora() }; }
  }
  return {
    estado() { const d = ler(); return { url: d?.url ?? null, ativo: d?.ativo === true, segredo_definido: Boolean(d), ultima }; },
    configurar(c) {
      if (somenteLeitura) nega(403, 'modo só leitura: escrita desligada nesta instância');
      if (typeof c?.ativo !== 'boolean') nega(400, 'ativo precisa ser verdadeiro ou falso');
      const url = urlLocal(c.url), atual = ler(), novo = !atual;
      const d = { versao: 1, url, ativo: c.ativo, segredo: atual?.segredo ?? crypto.randomBytes(32).toString('hex') };
      grava(d);
      return { url, ativo: d.ativo, segredo_definido: true, ...(novo ? { segredo: d.segredo } : {}) };
    },
    /** Chamado por reservas depois de gravar. Não espera a entrega nem lança: a reserva já está feita. */
    emitir(evento, r) {
      const cfg = ler();
      if (!cfg?.ativo || !cfg.url) return;
      const corpo = { evento, uid: r.uid, tipo: r.tipo, inicio: r.inicio, fim: r.fim, estado: r.estado,
        ...(r.original ? { original: r.original } : {}), ...(r.serie ? { serie: r.serie } : {}), ...(r.grupo ? { grupo: r.grupo } : {}), em: agora() };
      void entrega(cfg, corpo);
    },
  };
}

export function registrarWebhook(rot, webhook) {
  rot.leitura('/api/k/reservas/webhook', () => webhook.estado());
  rot.escrita('/api/k/reservas/webhook', (c) => ({ ...webhook.configurar(c), feito: 'webhook gravado' }), { limiteCorpo: 2048 });
}
