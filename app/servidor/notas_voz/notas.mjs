// W1 · notas de voz (estilo OpenWhispr) em Reuniões: o ORIGINAL (texto ditado ou transcrição de uma reunião) fica guardado e nunca muda;
// o RESULTADO é a versão trabalhada, editável com revisão. Busca por texto (sem acento/caixa) ou por ID e Markdown com as duas versões.
// Arquivo próprio do perfil, 0600, troca atômica, relido com validação a cada pedido. Nada sai da máquina.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Recusa } from '../onda2/comum.mjs';

const TETO = 500, TETO_TEXTO = 64 * 1024, TETO_ARQ = 8 * 1024 * 1024;
const ID = /^n_[0-9a-f]{16}$/, OPID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const nega = (status, erro) => { throw new Recusa(status, erro); };
const tenta = (fn) => { try { return fn(); } catch { return null; } };
const simples = (x) => String(x).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const titulo = (v) => { const t = typeof v === 'string' ? v.trim() : ''; if (!t || t.length > 120 || /[\u0000-\u001f\u007f]/.test(t)) nega(400, 'título de 1 a 120 caracteres, sem quebra'); return t; };
const texto = (v, nome) => { if (typeof v !== 'string' || !v.trim() || Buffer.byteLength(v) > TETO_TEXTO || v.includes('\u0000')) nega(400, `${nome} de 1 caractere a 64 KiB`); return v.replace(/\r\n?/g, '\n'); };
const valida = (n) => n && ID.test(n.id) && OPID.test(n.opId) && typeof n.titulo === 'string' && typeof n.original === 'string' && typeof n.resultado === 'string'
  && Number.isInteger(n.rev) && n.rev >= 1 && (n.origem === null || (n.origem && typeof n.origem.reuniao === 'string'));
const md = (t) => t.split('\n').map((l) => l.replace(/[\\`*_{}[\]<>()#+\-!|]/g, '\\$&')).join('\n');
const publica = ({ opId: _o, ...n }) => n;

export function criarNotasVoz({ dados, lerReuniao, agora = Date.now, somenteLeitura = false }) {
  const dir = path.join(dados, 'notas_voz'), arq = path.join(dir, 'notas.json');
  const escrita = () => { if (somenteLeitura) nega(403, 'modo só leitura: escrita desligada nesta instância'); };
  const ler = () => {
    let bruto;
    try { if (fs.statSync(arq).size > TETO_ARQ) nega(503, 'arquivo de notas grande demais: não foi lido'); bruto = fs.readFileSync(arq, 'utf8'); }
    catch (e) { if (e?.code === 'ENOENT') return []; throw e; }
    const d = tenta(() => JSON.parse(bruto));
    if (!d || d.versao !== 1 || !Array.isArray(d.notas) || !d.notas.every(valida)) nega(503, 'arquivo de notas ilegível: não foi alterado');
    return d.notas;
  };
  const grava = (notas) => {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const tmp = `${arq}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    const fd = fs.openSync(tmp, 'wx', 0o600);
    try { fs.writeFileSync(fd, JSON.stringify({ versao: 1, notas })); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    fs.renameSync(tmp, arq);
  };
  const achar = (id) => { const n = typeof id === 'string' && ID.test(id) ? ler().find((x) => x.id === id) : null; if (!n) nega(404, 'nota não encontrada'); return n; };
  return {
    listar({ q = '' } = {}) {
      if (typeof q !== 'string' || q.length > 200) nega(400, 'busca até 200 caracteres');
      const alvo = simples(q.trim());
      return { itens: ler().filter((n) => !alvo || simples([n.titulo, n.original, n.resultado].join('\n')).includes(alvo))
        .sort((a, b) => b.atualizadaEm - a.atualizadaEm).map((n) => ({ id: n.id, titulo: n.titulo, trecho: n.resultado.slice(0, 160), origem: n.origem, rev: n.rev, atualizadaEm: n.atualizadaEm })) };
    },
    ver: (id) => publica(achar(id)),
    criar(c) {
      escrita();
      if (typeof c?.opId !== 'string' || !OPID.test(c.opId)) nega(400, 'opId ausente ou inválido');
      const t = titulo(c.titulo);
      if ((c.original !== undefined) === (c.reuniao !== undefined)) nega(400, 'informe o texto original OU uma reunião');
      let original, origem = null;
      if (c.reuniao !== undefined) {
        if (typeof c.reuniao !== 'string' || c.reuniao.length > 200) nega(400, 'reunião inválida');
        const r = lerReuniao(c.reuniao);
        if (!r) nega(404, 'reunião não encontrada');
        if (!r.falas?.length) nega(409, 'a reunião ainda não tem transcrição');
        original = texto(r.falas.map((f) => `${f.quem}: ${f.txt}`).join('\n'), 'transcrição'); origem = { reuniao: c.reuniao };
      } else original = texto(c.original, 'texto original');
      const notas = ler(), mesma = notas.find((n) => n.opId === c.opId);
      if (mesma) {
        if (mesma.titulo !== t || mesma.original !== original || JSON.stringify(mesma.origem) !== JSON.stringify(origem)) nega(409, 'este opId já criou outra nota');
        return publica(mesma);
      }
      if (notas.length >= TETO) nega(409, `limite de ${TETO} notas`);
      const em = agora(), n = { id: 'n_' + crypto.randomBytes(8).toString('hex'), opId: c.opId, titulo: t, original, resultado: original, origem, rev: 1, criadaEm: em, atualizadaEm: em };
      grava([...notas, n]);
      return publica(n);
    },
    editar(c) {
      escrita();
      if (!c || Object.keys(c).some((k) => !['id', 'rev', 'titulo', 'resultado'].includes(k))) nega(400, 'só título e resultado mudam; o original é guardado');
      const notas = ler(), i = typeof c.id === 'string' && ID.test(c.id) ? notas.findIndex((n) => n.id === c.id) : -1;
      if (i < 0) nega(404, 'nota não encontrada');
      if (notas[i].rev !== c.rev) nega(409, 'a nota mudou desde que a tela leu: recarregue');
      const n = { ...notas[i], ...(c.titulo !== undefined ? { titulo: titulo(c.titulo) } : {}), resultado: texto(c.resultado, 'resultado'), rev: notas[i].rev + 1, atualizadaEm: agora() };
      grava(notas.with(i, n));
      return publica(n);
    },
    markdown(id) {
      const n = achar(id);
      const nome = (n.titulo.replace(/[^\p{L}\p{N} ._-]/gu, '').trim().slice(0, 80) || 'nota') + '.md';
      return { nome, texto: `# ${md(n.titulo)}\n\n## Resultado\n\n${md(n.resultado)}\n\n## Original\n\n${md(n.original)}\n` };
    },
  };
}

export function registrarNotasVoz(rot, notas) {
  rot.leitura('/api/k/notas-voz/lista', (q) => notas.listar({ q: q.get('q') ?? '' }));
  rot.leitura('/api/k/notas-voz/nota', (q) => notas.ver(q.get('id')));
  rot.escrita('/api/k/notas-voz/criar', (c) => ({ nota: notas.criar(c), feito: 'nota criada' }), { limiteCorpo: 200_000 });
  rot.escrita('/api/k/notas-voz/editar', (c) => ({ nota: notas.editar(c), feito: 'nota salva' }), { limiteCorpo: 200_000 });
}
