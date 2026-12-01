// CAL1 · Tipo pessoal de evento (estilo cal-diy) com página de consulta LOCAL. Rascunho só o dono vê; "Ativar página local" publica a
// revisão vigente para quem tem o token desta instância (outra janela, só leitura). Nada sai da máquina: sem slots, convidados, e-mail
// ou serviço de terceiros. Guarda num arquivo próprio do perfil (<dados>/reservas/tipos.json, 0600, troca atômica) e relê a cada pedido,
// com conferência de tamanho e de forma; não toca em Documentos nem em tarefas.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Recusa } from '../onda2/comum.mjs';

export const ENCONTROS = { a_combinar: 'A combinar', presencial: 'Presencial', online: 'Online' };
export const LIMITE_TIPOS = 24;
const TETO_ARQUIVO = 64 * 1024, TETO_TITULO = 80;
const ID = /^t_[0-9a-f]{16}$/, OPID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, CONTROLE = /[\u0000-\u001f\u007f]/;
const nega = (status, erro) => { throw new Recusa(status, erro); };
const tenta = (fn) => { try { return fn(); } catch { return false; } };

function titulo(v) {
  const t = typeof v === 'string' ? v.trim() : '';
  if (!t || t.length > TETO_TITULO || CONTROLE.test(t)) nega(400, `título de 1 a ${TETO_TITULO} caracteres, sem quebra de linha`);
  return t;
}
function duracao(v) {
  if (!Number.isInteger(v) || v < 5 || v > 240 || v % 5) nega(400, 'duração de 5 a 240 minutos, em múltiplos de 5');
  return v;
}
function encontro(v) {
  if (typeof v !== 'string' || !Object.hasOwn(ENCONTROS, v)) nega(400, 'encontro: A combinar, Presencial ou Online');
  return v;
}
// CAL5: lugares por horário (1–20); 1 não é gravado nem devolvido, para a forma do CAL1 ficar igual.
const lugaresDe = (v) => { if (!Number.isInteger(v) || v < 1 || v > 20) nega(400, 'lugares por horário de 1 a 20'); return v; };
const comLugares = (t) => (t.lugares > 1 ? { lugares: t.lugares } : {});
const valido = (t) => Boolean(t && typeof t === 'object' && ID.test(t.id) && OPID.test(t.opId) && Number.isInteger(t.rev) && t.rev >= 1
  && typeof t.ativo === 'boolean' && (t.lugares === undefined || tenta(() => lugaresDe(t.lugares) >= 1)) && tenta(() => titulo(t.titulo) === t.titulo && duracao(t.duracao) && encontro(t.encontro)));

export function criarTiposEvento({ dados, somenteLeitura = false }) {
  const dir = path.join(dados, 'reservas'), arq = path.join(dir, 'tipos.json');
  const soLeitura = () => { if (somenteLeitura) nega(403, 'modo só leitura: escrita desligada nesta instância'); };
  const ler = () => {
    let bruto;
    try {
      if (fs.statSync(arq).size > TETO_ARQUIVO) nega(503, 'arquivo de tipos de evento grande demais: não foi lido');
      bruto = fs.readFileSync(arq, 'utf8');
    } catch (e) { if (e?.code === 'ENOENT') return []; throw e; }
    const d = tenta(() => JSON.parse(bruto));
    if (!d || d.versao !== 1 || !Array.isArray(d.tipos) || d.tipos.length > LIMITE_TIPOS || !d.tipos.every(valido)) nega(503, 'arquivo de tipos de evento ilegível: não foi alterado');
    return d.tipos;
  };
  const grava = (tipos) => {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const tmp = `${arq}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    const fd = fs.openSync(tmp, 'wx', 0o600);
    try { fs.writeFileSync(fd, JSON.stringify({ versao: 1, tipos })); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    fs.renameSync(tmp, arq);
  };
  const recibo = (t) => ({ id: t.id, rev: 1, ativo: false, titulo: t.titulo, duracao: t.duracao, encontro: t.encontro, ...comLugares(t) });
  const publico = (t) => ({ id: t.id, rev: t.rev, titulo: t.titulo, duracao: t.duracao, encontro: t.encontro, ...comLugares(t) });

  return {
    escrita: !somenteLeitura,
    listar: () => ler().map((t) => ({ ...publico(t), ativo: t.ativo })),
    /** Só a página ativa responde; rascunho, desativado, id de outro perfil ou id malformado dão o mesmo 404, sem corpo do rascunho. */
    ver(id) {
      const t = typeof id === 'string' && ID.test(id) ? ler().find((x) => x.id === id) : null;
      if (!t?.ativo) nega(404, 'página de tipo de evento não encontrada');
      return publico(t);
    },
    /** Rascunho novo. Mesmo opId com os mesmos dados devolve o mesmo recibo (repetição segura); com dados diferentes, 409. */
    criar(c) {
      soLeitura();
      if (typeof c?.opId !== 'string' || !OPID.test(c.opId)) nega(400, 'opId ausente ou inválido');
      const lug = c.lugares === undefined ? 1 : lugaresDe(c.lugares);
      const novo = { titulo: titulo(c.titulo), duracao: duracao(c.duracao), encontro: encontro(c.encontro), ...(lug > 1 ? { lugares: lug } : {}) };
      const tipos = ler(), mesmo = tipos.find((t) => t.opId === c.opId);
      if (mesmo) {
        if (mesmo.titulo !== novo.titulo || mesmo.duracao !== novo.duracao || mesmo.encontro !== novo.encontro || (mesmo.lugares ?? 1) !== lug) nega(409, 'este opId já criou outro tipo de evento');
        return { ...publico(mesmo), ativo: mesmo.ativo }; // F4 CAL1: repetição devolve o estado atual (rev/ativo), não o da criação
      }
      if (tipos.length >= LIMITE_TIPOS) nega(409, `limite de ${LIMITE_TIPOS} tipos de evento`);
      const t = { id: 't_' + crypto.randomBytes(8).toString('hex'), opId: c.opId, rev: 1, ativo: false, ...novo };
      grava([...tipos, t]);
      return recibo(t);
    },
    /** Ativar ou desativar a página local: só a revisão vigente; revisão velha = 409 e nada muda. */
    estado(c) {
      soLeitura();
      if (typeof c?.ativo !== 'boolean' || !Number.isInteger(c?.rev)) nega(400, 'pedido de estado inválido');
      const tipos = ler(), i = typeof c.id === 'string' ? tipos.findIndex((t) => t.id === c.id) : -1;
      if (i < 0) nega(404, 'tipo de evento não encontrado');
      if (tipos[i].rev !== c.rev) nega(409, 'o tipo mudou desde que a tela leu: recarregue');
      const t = { ...tipos[i], rev: tipos[i].rev + 1, ativo: c.ativo };
      grava(tipos.with(i, t));
      return { id: t.id, rev: t.rev, ativo: t.ativo };
    },
  };
}

export function registrarTiposEvento(rot, tipos) {
  rot.leitura('/api/k/reservas/tipos', () => ({ tipos: tipos.listar(), escrita: tipos.escrita, limite: LIMITE_TIPOS }));
  rot.leitura('/api/k/reservas/tipo', (q) => tipos.ver(q.get('id')));
  rot.escrita('/api/k/reservas/tipos/criar', (c) => ({ tipo: tipos.criar(c), feito: 'tipo de evento criado em rascunho' }), { limiteCorpo: 4096 });
  rot.escrita('/api/k/reservas/tipos/estado', (c) => { const r = tipos.estado(c); return { tipo: r, feito: r.ativo ? 'página local ativada' : 'página local desativada' }; }, { limiteCorpo: 4096 });
}
