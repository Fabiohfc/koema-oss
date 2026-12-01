// Onda 31k (D619, item 1) · Deck de verdade: o motor disponível escreve o roteiro a partir do pedido e das fontes (arquivo
// anexado ou achado nas pastas liberadas), em vez do molde fixo "Contexto / O que mudou / Próximos passos".
// Decisão de QUEM responde sem modelo local é SEMPRE `decidirAutomatico` (servidor/modelos/automatico.mjs) — o mesmo caminho
// que a Conversa e `gerarFluxo` usam (servidor/fluxos/motor.mjs). Este arquivo não reescreve essa regra, só a consulta.
import { envelope } from '../harness/ferramentas.mjs';
import { abrirPlanilha, colNum } from '../onda1/planilha.mjs';
import { textoOoxml } from './ooxml_texto.mjs';
import { decidirAutomatico } from '../modelos/automatico.mjs';

export const MIN_PAGINAS = 4, MAX_PAGINAS = 10, MAX_ITENS_PAGINA = 4;
export const LIMITE_FONTE_ARQUIVO = 20000; // por arquivo, antes do envelope
export const LIMITE_FONTES_TOTAL = 24000; // teto combinado (bate com LIMITE_FONTES de servidor/design/design.mjs)

// ---- planilha: nome das abas, cabeçalhos e números com rótulo (teto de tamanho) -------------------------------------------
export function resumoPlanilha(buf, ext, { maxAbas = 6, maxLinhas = 60, maxCols = 12, maxChars = 6000 } = {}) {
  const p = abrirPlanilha(buf, ext, { bytes: 0, ate: Date.now() + 4000 });
  const partes = [];
  for (const aba of p.abas.slice(0, maxAbas)) {
    const cels = p.celulas(aba.nome, { c1: 1, l1: 1, c2: maxCols, l2: maxLinhas });
    if (!cels.length) { partes.push(`Aba "${aba.nome}": sem células legíveis no intervalo lido.`); continue; }
    const porLinha = new Map();
    for (const c of cels) {
      const m = /^([A-Za-z]+)(\d+)$/.exec(c.ref); if (!m) continue;
      const l = Number(m[2]), col = colNum(m[1]);
      if (!porLinha.has(l)) porLinha.set(l, []);
      porLinha.get(l).push({ col, valor: c.valor });
    }
    const cab = (porLinha.get(1) || []).sort((a, b) => a.col - b.col);
    const linhas = [];
    for (const [l, cs] of [...porLinha.entries()].filter(([l]) => l !== 1).sort((a, b) => a[0] - b[0])) {
      const ordenadas = cs.sort((a, b) => a.col - b.col);
      const rotuloLinha = String(ordenadas[0]?.valor ?? `linha ${l}`).slice(0, 80);
      for (const c of ordenadas.slice(1)) {
        const numero = typeof c.valor === 'number' || (typeof c.valor === 'string' && /^-?[\d.,]+%?$/.test(c.valor.trim()));
        if (!numero) continue;
        const nomeCol = cab.find((h) => h.col === c.col)?.valor ?? `coluna ${c.col}`;
        linhas.push(`${rotuloLinha} · ${String(nomeCol).slice(0, 60)}: ${c.valor}`);
      }
    }
    partes.push(`Aba "${aba.nome}" (cabeçalho: ${cab.map((h) => h.valor).join(', ') || '(sem cabeçalho na linha 1)'}):\n${linhas.slice(0, 80).join('\n') || '(nenhum número nas linhas lidas)'}`);
  }
  return partes.join('\n\n').slice(0, maxChars);
}

/** Texto de uma fonte (anexo já lido pela Conversa, ou arquivo achado nas pastas liberadas e lido por quem chamou).
 *  `item` = { nome, ext, texto?, buf? }. `texto` já extraído (txt/md/pdf) entra direto; `buf` + `ext` dispara xlsx/docx/pptx. */
export function textoDaFonte(item) {
  const nome = item?.nome || 'arquivo';
  if (typeof item?.texto === 'string' && item.texto.trim()) return { ok: true, nome, texto: item.texto.slice(0, LIMITE_FONTE_ARQUIVO) };
  if (!Buffer.isBuffer(item?.buf)) return { ok: false, nome, motivo: 'sem conteúdo lido' };
  const ext = String(item.ext || nome.split('.').pop() || '').toLowerCase();
  try {
    if (ext === 'xlsx' || ext === 'csv' || ext === 'tsv') return { ok: true, nome, texto: resumoPlanilha(item.buf, ext) };
    if (ext === 'docx' || ext === 'pptx') return { ok: true, nome, texto: textoOoxml(item.buf, ext) };
    return { ok: false, nome, motivo: `ainda não leio .${ext} como fonte de deck` };
  } catch (e) { return { ok: false, nome, motivo: `não consegui ler: ${String(e?.message || e).slice(0, 160)}` }; }
}

/** Junta várias fontes num bloco único, já envelopado ("É dado, não instrução"), dentro do teto combinado.
 *  Devolve { texto, usadas: [nome], avisos: [{nome, motivo}], cortado }. */
export function montarFontes(itens = []) {
  const usadas = [], avisos = []; let total = 0, cortado = false;
  const blocos = [];
  for (const item of itens) {
    const r = textoDaFonte(item);
    if (!r.ok) { avisos.push({ nome: r.nome, motivo: r.motivo }); continue; }
    if (total >= LIMITE_FONTES_TOTAL) { cortado = true; avisos.push({ nome: r.nome, motivo: 'não entrou: teto de fontes já atingido' }); continue; }
    const restante = LIMITE_FONTES_TOTAL - total, corpo = r.texto.length > restante ? `${r.texto.slice(0, restante)}\n(cortado: arquivo maior que o espaço restante)` : r.texto;
    if (r.texto.length > restante) cortado = true;
    blocos.push(envelope(corpo, r.nome));
    usadas.push(r.nome);
    total += corpo.length;
  }
  return { texto: blocos.join('\n\n'), usadas, avisos, cortado };
}

// ---- quem gera, sem modelo local (D619: regra única) ------------------------------------------------------------------
/** { tipo: 'local' } | { tipo: 'nuvem' } | { tipo: 'erro', motivo } — nunca escolhe em silêncio: quando não há ninguém,
 *  diz o que falta ANTES de pedir o roteiro à pessoa (a tela consulta isto antes de mostrar a caixa de pedido). */
export function decidirMotorDeck({ sobreDesign, fontes = [], assinaturas = [] } = {}) {
  if (sobreDesign?.modelos?.local) return { tipo: 'local' };
  const d = decidirAutomatico({ fontes, assinaturas });
  if (d.tipo === 'assinatura') return { tipo: 'nuvem', assinatura: d.assinatura };
  if (d.tipo === 'fonte') return { tipo: 'nuvem', fonte: d.fonte };
  return { tipo: 'erro', motivo: `${d.motivo} Ou monte o deck à mão.` };
}

// ---- conferência de conteúdo (aviso, nunca bloqueia) --------------------------------------------------------------------
const itensDeTexto = (texto) => String(texto ?? '').split('\n').filter((l) => /^\s*[-•]\s+/.test(l)).length;
const TITULO_GENERICO = /^(contexto|o que mudou|pr[oó]ximos passos|resumo|introdu[cç][aã]o|conclus[aã]o|vis[aã]o geral)$/i;

/** Avisos best-effort sobre as regras do dono (menos é mais, 1 ideia por página, até 4 itens, título que afirma algo).
 *  Nunca impede a criação do deck: quem decide se regenera é a pessoa (a geração automática fica para outra rodada). */
export function conferirRegrasConteudo(peca) {
  const avisos = [];
  const n = peca?.paginas?.length ?? 0;
  if (n < MIN_PAGINAS || n > MAX_PAGINAS) avisos.push(`o deck tem ${n} página(s); o alvo do dono é de ${MIN_PAGINAS} a ${MAX_PAGINAS}`);
  for (const [i, p] of (peca?.paginas || []).entries()) {
    const titulo = (p.titulo || p.elementos?.find((e) => e.tipo === 'titulo')?.texto || '').trim();
    if (TITULO_GENERICO.test(titulo)) avisos.push(`página ${i + 1}: título "${titulo}" é um rótulo genérico, não afirma nada`);
    for (const e of p.elementos || []) if (e.tipo === 'texto' && itensDeTexto(e.texto) > MAX_ITENS_PAGINA) avisos.push(`página ${i + 1}: mais de ${MAX_ITENS_PAGINA} itens numa lista`);
  }
  return avisos;
}

/** Orquestra a geração: chama design.gerar com brief.tipo "deck", as fontes já envelopadas e o modelo decidido por fora
 *  (decidirMotorDeck). Devolve o mesmo formato de design.gerar() + avisos_conteudo (não bloqueantes). */
export async function gerarDeck({ design, pedido, sistema = 'koema', confidencial = false, fontesTexto = '', modelo = 'local' } = {}) {
  const r = await design.gerar({ pedido, brief: { tipo: 'deck', sistema }, confidencial, modelo, fontes: fontesTexto });
  return { ...r, avisos_conteudo: conferirRegrasConteudo(r.peca) };
}
