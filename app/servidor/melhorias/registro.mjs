// Auto-melhoria (D516) · o registro "o que eu melhorei em mim". Arquivo próprio, só de acréscimo, escrito SÓ por código do servidor (a
// pasta fica fora do alcance da escrita do harness). Formato fechado: o quê, por quê, antes × depois, como desfazer, origem. Campo fora
// da lista = recusa. "Antes × depois" sem medida diz "não medido" e o motivo: nunca um número de enfeite.
// Linhas: { tipo: 'melhoria', id, em, … } e { tipo: 'estado', id, em, estado, motivo? }. O estado de cada melhoria é a projeção das linhas.
// Primeiro degrau: registrar e ler. shortcut: cópia isolada, pacote e publicação NÃO existem aqui (ver protegidos.mjs).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { limpa, recusa as recusaPadrao, tenta } from '../onda2/comum.mjs';
import { PROTEGIDOS_APP } from './protegidos.mjs';

export const ORIGENS = Object.freeze(['forja', 'modulo', 'fluxo', 'habilidade', 'publicacao', 'manual']);
export const ORIGENS_DA_TELA = Object.freeze(['publicacao', 'manual']); // as outras só nascem de código do servidor, no ato que as causa
export const ESTADOS = Object.freeze(['feita', 'desfeita', 'recusada', 'barrada']);
const CAMPOS = ['o_que', 'por_que', 'antes', 'depois', 'como_medi', 'nao_medido', 'desfazer', 'origem', 'degrau'];
const TETO = { o_que: 200, por_que: 600, antes: 600, depois: 600, como_medi: 400, nao_medido: 400, desfazer: 600, ref: 120, linhas: 5000 };

export function criarMelhorias({ arquivo, agora = Date.now, recusa = recusaPadrao } = {}) {
  if (!arquivo) throw new Error('criarMelhorias: informe o arquivo do registro');
  const linhas = () => tenta(() => fs.readFileSync(arquivo, 'utf8'), '').split('\n').map((l) => tenta(() => JSON.parse(l), null)).filter(Boolean);
  const acrescenta = (l) => { fs.mkdirSync(path.dirname(arquivo), { recursive: true, mode: 0o700 }); fs.appendFileSync(arquivo, JSON.stringify(l) + '\n', { mode: 0o600 }); return l; };
  // texto de um campo: obrigatório ou não, em até `max` caracteres, sem caractere de controle e sem nada com cara de chave ou token
  const texto = (v, nome, obrigatorio = true) => {
    if (v == null && !obrigatorio) return null;
    const t = typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ').trim() : '';
    if (!t || t.length > TETO[nome]) recusa(400, `melhoria.${nome}: texto de 1 a ${TETO[nome]} caracteres`);
    if (limpa(t) !== t) recusa(400, `melhoria.${nome}: sem chave nem token no registro`);
    return t;
  };
  function projetar() {
    const por = new Map();
    for (const l of linhas()) {
      if (l.tipo === 'melhoria' && typeof l.id === 'string') por.set(l.id, { ...l, estado: 'feita', estado_em: l.em });
      else if (l.tipo === 'estado' && por.has(l.id) && ESTADOS.includes(l.estado)) Object.assign(por.get(l.id), { estado: l.estado, estado_em: l.em, ...(l.motivo ? { estado_motivo: l.motivo } : {}) });
    }
    return [...por.values()].map(({ tipo, ...m }) => m).sort((a, b) => b.em - a.em);
  }

  return {
    arquivo,
    // Inclusão por código do servidor (qualquer origem da lista). corpo no formato fechado; devolve a linha gravada.
    incluir(c = {}) {
      if (!c || typeof c !== 'object' || Array.isArray(c)) recusa(400, 'melhoria: pedido inválido');
      const fora = Object.keys(c).filter((k) => !CAMPOS.includes(k));
      if (fora.length) recusa(400, `melhoria: campo fora do formato (${limpa(fora.join(', ')).slice(0, 80)}). O formato é fechado: ${CAMPOS.join(', ')}`);
      const o = c.origem, tipo = o && typeof o === 'object' && !Array.isArray(o) && Object.keys(o).every((k) => ['tipo', 'ref'].includes(k)) && ORIGENS.includes(o.tipo) ? o.tipo : recusa(400, `melhoria.origem: { tipo: ${ORIGENS.join(' | ')}, ref? }`);
      const ref = o.ref == null ? null : typeof o.ref === 'string' && /^[\w.:@/ -]{1,120}$/.test(o.ref) ? o.ref : recusa(400, 'melhoria.origem.ref: identificador curto (letras, números, ponto, hífen, barra)');
      const como = texto(c.como_medi, 'como_medi', false), sem = texto(c.nao_medido, 'nao_medido', false);
      if (Boolean(como) === Boolean(sem)) recusa(400, 'melhoria: diga `como_medi` (como o antes e o depois foram medidos) OU `nao_medido` (por que não há medida). Um dos dois, nunca nenhum');
      const degrau = c.degrau == null ? 1 : [1, 2, 3].includes(c.degrau) ? c.degrau : recusa(400, 'melhoria.degrau: 1, 2 ou 3');
      if (linhas().length >= TETO.linhas) recusa(409, `o registro de melhorias chegou a ${TETO.linhas} linhas: arquive antes de continuar`);
      const m = acrescenta({ tipo: 'melhoria', id: `m-${new Date(agora()).toISOString().slice(0, 10).replace(/-/g, '')}-${crypto.randomBytes(3).toString('hex')}`, em: agora(),
        o_que: texto(c.o_que, 'o_que'), por_que: texto(c.por_que, 'por_que'), antes: texto(c.antes, 'antes'), depois: texto(c.depois, 'depois'),
        medida: como ? { medido: true, como } : { medido: false, motivo: sem }, desfazer: texto(c.desfazer, 'desfazer'), origem: { tipo, ref }, degrau });
      const { tipo: _linha, ...melhoria } = m;
      return { feito: `melhorias: registrada "${m.o_que.slice(0, 80)}" (${tipo})`, melhoria: { ...melhoria, estado: 'feita' } };
    },
    // Só o estado muda depois (desfeita, recusada, barrada): a linha original nunca é reescrita.
    marcar({ id, ref, estado, motivo } = {}) {
      const alvo = projetar().find((m) => (id ? m.id === id : ref && m.origem.ref === ref)) ?? recusa(404, 'melhoria não encontrada no registro');
      if (!ESTADOS.includes(estado)) recusa(400, `estado: ${ESTADOS.join(', ')}`);
      acrescenta({ tipo: 'estado', id: alvo.id, em: agora(), estado, ...(motivo ? { motivo: limpa(String(motivo)).slice(0, 300) } : {}) });
      return { feito: `melhorias: ${alvo.id} agora está ${estado}`, id: alvo.id, estado };
    },
    listar({ estado, origem, limite } = {}) {
      const todas = projetar(), n = Math.min(500, Math.max(1, Math.trunc(Number(limite)) || 100));
      const melhorias = todas.filter((m) => (!estado || m.estado === estado) && (!origem || m.origem.tipo === origem)).slice(0, n);
      return { melhorias, total: todas.length, por_estado: Object.fromEntries(ESTADOS.map((e) => [e, todas.filter((m) => m.estado === e).length])), formato: CAMPOS, origens: ORIGENS, origens_da_tela: ORIGENS_DA_TELA };
    },
  };
}

export const P = '/api/k/melhorias';
export function registrar(roteador, melhorias) {
  roteador.leitura(`${P}/lista`, (q) => melhorias.listar({ estado: q.get('estado') || undefined, origem: q.get('origem') || undefined, limite: q.get('limite') }));
  roteador.leitura(`${P}/protegidos`, () => ({ protegidos: PROTEGIDOS_APP, nota: 'caminhos relativos à raiz do app; `/**` = a pasta inteira. A Koema não muda nenhum deles sozinha, nem em cópia.' }));
  // Inclusão pela tela: só as origens que são ato do dono. O que nasce de ato do servidor (Forja, módulos, fluxos) é incluído pelo próprio servidor.
  roteador.escrita(`${P}/incluir`, (c) => { if (!ORIGENS_DA_TELA.includes(c?.origem?.tipo)) recusaPadrao(403, `pela tela só se registra origem ${ORIGENS_DA_TELA.join(' ou ')}: as outras nascem do próprio ato, no servidor`); return melhorias.incluir(c); });
  return melhorias;
}
