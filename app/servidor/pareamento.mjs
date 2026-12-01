// Pareamento de aparelhos para acesso remoto (PWA/celular). O token da ponte é por instância e muda a cada reinício;
// o pareamento gera um token POR APARELHO que sobrevive a reinícios e permite aprovar do celular sem abrir a rede.
// Segurança: código de 6 dígitos + segredo de 32 bytes; o segredo nunca sai da máquina (só o hash vai no QR);
// o token do aparelho só vale para /api/k/h/aprovacao/responder e leitura da caixa; nada mais.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const TTL_MS = 10 * 60 * 1000; // código expira em 10 min
const MAX_APARELHOS = 8;

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

export function criarPareamento({ arquivo, agora = Date.now }) {
  const le = () => { try { return JSON.parse(fs.readFileSync(arquivo, 'utf8')); } catch { return { aparelhos: {}, pendentes: {} }; } };
  const grava = (d) => { fs.mkdirSync(path.dirname(arquivo), { recursive: true, mode: 0o700 }); fs.writeFileSync(arquivo, JSON.stringify(d), { mode: 0o600 }); };
  const limpaPendentes = (d) => { const t = agora(); for (const k of Object.keys(d.pendentes)) if (d.pendentes[k].expira <= t) delete d.pendentes[k]; };

  return {
    // Cria código de pareamento. Retorna { codigo, segredo }. O segredo vai no QR junto com o host; o código é digitado.
    criar() {
      const d = le(); limpaPendentes(d);
      const codigo = String(Math.floor(100000 + Math.random() * 900000));
      const segredo = crypto.randomBytes(32).toString('hex');
      const id = crypto.randomUUID();
      d.pendentes[codigo] = { id, segredoHash: sha(segredo), criado: agora(), expira: agora() + TTL_MS };
      grava(d);
      return { codigo, segredo, id, expira: d.pendentes[codigo].expira };
    },
    // Confirma pareamento: aparelho manda código + segredo. Se bater, ganha token permanente.
    confirmar({ codigo, segredo }) {
      const d = le(); limpaPendentes(d);
      const p = d.pendentes[codigo];
      if (!p) return { erro: 'código inválido ou expirado' };
      if (sha(segredo) !== p.segredoHash) return { erro: 'segredo não confere' };
      delete d.pendentes[codigo];
      const token = crypto.randomBytes(32).toString('hex');
      const nomes = Object.values(d.aparelhos).map((a) => a.nome);
      let nome = `Celular ${Object.keys(d.aparelhos).length + 1}`;
      while (nomes.includes(nome)) nome = `Celular ${parseInt(nome.split(' ').pop()) + 1}`;
      d.aparelhos[p.id] = { tokenHash: sha(token), nome, criado: agora(), ultimoUso: null };
      // Limite de aparelhos: remove o mais antigo se passar
      const ids = Object.entries(d.aparelhos).sort((a, b) => (b[1].ultimoUso || b[1].criado) - (a[1].ultimoUso || a[1].criado));
      while (ids.length > MAX_APARELHOS) { const [rem] = ids.pop(); delete d.aparelhos[rem]; }
      grava(d);
      return { ok: true, token, nome, id: p.id };
    },
    // Valida token de aparelho para ações permitidas. Retorna { ok, aparelhoId, nome } ou null.
    validar(token) {
      if (!token || typeof token !== 'string') return null;
      const h = sha(token);
      const d = le();
      for (const [id, a] of Object.entries(d.aparelhos)) {
        if (a.tokenHash === h) {
          a.ultimoUso = agora(); grava(d);
          return { ok: true, aparelhoId: id, nome: a.nome };
        }
      }
      return null;
    },
    listar: () => { const d = le(); return Object.entries(d.aparelhos).map(([id, a]) => ({ id, nome: a.nome, criado: a.criado, ultimoUso: a.ultimoUso })); },
    revogar(id) { const d = le(); if (!d.aparelhos[id]) return { erro: 'aparelho não existe' }; delete d.aparelhos[id]; grava(d); return { ok: true }; },
  };
}