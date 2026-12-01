// N6 · galeria LOCAL de modelos de página (sem rede, sem conta). Só tipos aceitos no criar: parágrafo, subtítulo, citação e tarefa.
// Os blockIds da página criada saem do opId (sha256 → uuid v4), então repetir o mesmo opId devolve a mesma página.
import crypto from 'node:crypto';

const p = (texto) => ({ tipo: 'paragrafo', texto }), s = (texto) => ({ tipo: 'subtitulo', texto }), t = (texto) => ({ tipo: 'tarefa', texto, feita: false });
export const MODELOS = [
  { id: 'm_ata', titulo: 'Ata de reunião', descricao: 'Participantes, pauta, decisões e próximos passos.', etiquetas: ['reunião', 'decisões'],
    blocos: [s('Participantes'), p(''), s('Pauta'), p(''), s('Decisões'), p(''), s('Próximos passos'), t('Responsável · prazo')] },
  { id: 'm_plano', titulo: 'Plano de projeto', descricao: 'Objetivo, escopo, marcos e riscos.', etiquetas: ['projeto', 'planejamento'],
    blocos: [s('Objetivo'), p(''), s('Escopo'), p(''), s('Marcos'), t('Marco 1'), t('Marco 2'), s('Riscos'), { tipo: 'citacao', texto: 'O que pode dar errado e como evitar.' }] },
  { id: 'm_semana', titulo: 'Lista de tarefas da semana', descricao: 'Tarefas marcáveis de segunda a sexta.', etiquetas: ['tarefas', 'semana'],
    blocos: [s('Segunda'), t(''), s('Terça'), t(''), s('Quarta'), t(''), s('Quinta'), t(''), s('Sexta'), t('')] },
  { id: 'm_campo', titulo: 'Diário de campo', descricao: 'Registro do dia: local, condições, observações e pendências.', etiquetas: ['campo', 'diário'],
    blocos: [s('Local e data'), p(''), s('Condições'), p(''), s('Observações'), p(''), s('Pendências'), t('')] },
  { id: 'm_retro', titulo: 'Retrospectiva', descricao: 'O que funcionou, o que melhorar e ações.', etiquetas: ['equipe', 'melhoria'],
    blocos: [s('O que funcionou'), p(''), s('O que melhorar'), p(''), s('Ações'), t('')] },
];
const simples = (x) => String(x).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const falha = (status, codigo) => Object.assign(new Error(codigo), { status, codigo });
const resumo = (m) => ({ id: m.id, titulo: m.titulo, descricao: m.descricao, etiquetas: m.etiquetas, blocos: m.blocos.length });

export function buscarModelos(q = '') {
  if (typeof q !== 'string' || q.length > 80) throw falha(400, 'entrada_invalida');
  const termo = simples(q.trim());
  return { itens: MODELOS.filter((m) => !termo || simples([m.titulo, m.descricao, ...m.etiquetas].join(' ')).includes(termo)).map(resumo) };
}
export function verModelo(id) {
  const m = MODELOS.find((x) => x.id === id);
  if (!m) throw falha(404, 'nao_encontrado');
  return { ...resumo(m), blocos: m.blocos };
}
const uuidDe = (semente) => {
  const h = crypto.createHash('sha256').update(semente).digest();
  h[6] = (h[6] & 0x0f) | 0x40; h[8] = (h[8] & 0x3f) | 0x80;
  const x = h.subarray(0, 16).toString('hex');
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20, 32)}`;
};
/** Parâmetros do `criar` do repositório para a página nascida do modelo. */
export function paginaDoModelo(c) {
  if (!c || typeof c !== 'object' || Array.isArray(c) || Object.keys(c).some((k) => !['opId', 'modelo', 'titulo'].includes(k))) throw falha(400, 'entrada_invalida');
  const m = MODELOS.find((x) => x.id === c.modelo);
  if (!m) throw falha(404, 'nao_encontrado');
  if (typeof c.opId !== 'string') throw falha(400, 'entrada_invalida');
  const titulo = c.titulo === undefined ? m.titulo : c.titulo;
  return { opId: c.opId, titulo, blocos: m.blocos.map((b, i) => ({ blockId: uuidDe(`${c.opId}:${m.id}:${i}`), ...b })) };
}
