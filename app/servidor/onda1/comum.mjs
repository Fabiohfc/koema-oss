// Onda 1 · peças comuns. Nada aqui lê caminho fixo: tudo chega por parâmetro (testável com dados de mentira).
import { execFile } from 'node:child_process';
import fs from 'node:fs';

// Mesma régua da ponte (koema-ui.mjs `limpa`). A líder pode injetar a da ponte em registrar() para ficar uma só.
const SEGREDO = /\b(sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|xox[abp]-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{16}|\d{8,10}:AA[A-Za-z0-9_-]{30,}|eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,})\b|((?:token|senha|password|secret|api[_-]?key|authorization)\s*[=:]\s*)\S{6,}/gi;
export const limpa = (s) => String(s ?? '').replace(SEGREDO, (_m, _a, k) => (k || '') + '•••');

export const tenta = (fn, alt) => { try { return fn(); } catch { return alt; } };
export const inteiro = (v, padrao, min, max) => { const n = Math.trunc(Number(v)); return Number.isFinite(n) && v !== null && v !== '' && v !== undefined ? Math.min(max, Math.max(min, n)) : padrao; };

// Recusa com status HTTP: a rota devolve {erro} com esse status, sem detalhe interno.
export class Recusa extends Error { constructor(status, msg) { super(msg); this.status = status; } }

// Sempre execFile com lista de argumentos: nunca shell, nunca concatenação. `exec` é trocável no teste.
export function roda(cmd, args, { timeout = 5000, max = 4 << 20, exec = execFile } = {}) {
  return new Promise((ok) => exec(cmd, args, { timeout, maxBuffer: max }, (e, out) => ok(e ? null : String(out))));
}

export function cauda(p, bytes) {
  const fd = fs.openSync(p, 'r');
  try {
    const tam = fs.fstatSync(fd).size, n = Math.min(bytes, tam), buf = Buffer.alloc(n);
    fs.readSync(fd, buf, 0, n, tam - n);
    return buf.toString('utf8');
  } finally { fs.closeSync(fd); }
}

export async function busca(url, { texto = false, fetchFn = fetch, ms = 2500, sinal } = {}) {
  try {
    const prazo = AbortSignal.timeout(ms);
    const r = await fetchFn(url, { signal: sinal ? AbortSignal.any([sinal, prazo]) : prazo }); // só GET
    if (!r.ok) return null;
    return texto ? await r.text() : await r.json();
  } catch { return null; }
}

// Cache por chave com validade; evita reler o hub ou o índice a cada pedido.
const guardado = new Map();
export function comCache(chave, validadeMs, fn) {
  const g = guardado.get(chave);
  if (g && Date.now() - g.em < validadeMs) return g.v;
  const v = fn();
  guardado.set(chave, { em: Date.now(), v });
  return v;
}
