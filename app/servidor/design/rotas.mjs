// Rotas do Design sobre o roteador da ponte (`criarRoteador`, onda2/comum.mjs): leitura só com Host; escrita com Origin, token e fora do só leitura.
import fs from 'node:fs';
import path from 'node:path';
import { lerImagem } from '../fontes/visao.mjs';
import { montarFontes, decidirMotorDeck } from '../criar/gerar_deck.mjs';
import { buscarUltimo, lerFonteDaRaiz } from '../criar/fontes_raizes.mjs';
import { recusa } from '../onda2/comum.mjs';

export const P = '/api/k/d';
const MIME_IMAGEM = /\.(png|jpe?g|webp|gif)$/i;
const ID_ANEXO = /^[a-f0-9]{16}-[^/\\]{1,120}$/;

/** Lê um anexo já guardado (pasta global de anexos da Conversa/`/api/k/anexo`) pelo id, sem seguir link.
 *  Devolve { buf, nome } ou null — quem chama decide o que fazer (aviso, nunca falha em silêncio). */
function lerAnexoPorId(dir, id) {
  if (!dir || typeof id !== 'string' || !ID_ANEXO.test(id)) return null;
  let fd;
  try { fd = fs.openSync(path.join(dir, id), fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW); } catch { return null; }
  try {
    const st = fs.fstatSync(fd);
    if (!st.isFile() || st.size > 8 * 1024 * 1024) return null;
    const buf = Buffer.alloc(st.size); let n = 0;
    while (n < st.size) { const k = fs.readSync(fd, buf, n, st.size - n, n); if (!k) break; n += k; }
    return { buf: buf.subarray(0, n), nome: id.slice(17) };
  } catch { return null; } finally { fs.closeSync(fd); }
}

/** `anexos` (id, ou {id, nome?, texto?}) + `fonteRaiz` ({raiz, caminho}, já confirmado pela pessoa) → bloco único de
 *  fontes para design.gerar(). Onda 31k (entrega 1+2): Deck/Criar chama via { ...corpo, anexos, fonteRaiz }; Lâmina (sem
 *  esses campos) continua chamando design.gerar(c) direto, sem nenhuma mudança de comportamento. */
async function resolverFontes(c, { anexosDir, raizes, exec } = {}) {
  const semAnexos = !Array.isArray(c.anexos) || !c.anexos.length;
  if (semAnexos && !c.fonteRaiz) return { fontes: typeof c.fontes === 'string' ? c.fontes : '', usadas: [], avisos: [], imagens: [] };
  const itens = [], imagens = [];
  for (const a of c.anexos || []) {
    const item = typeof a === 'string' ? { id: a } : (a && typeof a === 'object' ? a : {});
    if (typeof item.texto === 'string' && item.texto.trim()) { itens.push({ nome: item.nome || item.id || 'anexo', texto: item.texto }); continue; }
    const lido = lerAnexoPorId(anexosDir, item.id);
    if (!lido) { itens.push({ nome: item.nome || item.id || 'anexo' }); continue; } // sem leitor nem texto: textoDaFonte devolve aviso, não inventa
    const nome = lido.nome;
    if (MIME_IMAGEM.test(nome)) { imagens.push(lerImagem(item.id, { anexos: anexosDir })); continue; }
    itens.push({ nome, ext: nome.includes('.') ? nome.split('.').pop() : '', buf: lido.buf });
  }
  if (c.fonteRaiz && typeof c.fonteRaiz === 'object') {
    const r = await lerFonteDaRaiz(raizes || {}, c.fonteRaiz.raiz, c.fonteRaiz.caminho, { exec });
    itens.push(r.ok ? { nome: r.nome, texto: r.texto } : { nome: r.nome });
  }
  const m = montarFontes(itens);
  if (imagens.length > 4 || imagens.reduce((n, i) => n + i.bytes, 0) > 12 * 1024 * 1024) throw Object.assign(new Error('até 4 imagens e 12 MiB por pedido'), { status: 413 });
  return { fontes: m.texto, usadas: [...m.usadas, ...imagens.map((i) => i.nome)], avisos: m.avisos, imagens };
}

export function registrar(roteador, design, { anexosDir, raizes, exec, assinaturasCatalogo, fontesCatalogo, tetoDeckHttp } = {}) {
  const q = (s, k) => s.get(k) ?? undefined;
  roteador.leitura(`${P}/motores`, () => design.motores());
  roteador.leitura(`${P}/sobre`, () => design.sobre());
  roteador.leitura(`${P}/sistemas`, () => design.sistemas());
  roteador.leitura(`${P}/pecas`, () => design.pecas());
  roteador.leitura(`${P}/peca`, (s) => design.peca(q(s, 'id'), q(s, 'versao')));
  roteador.leitura(`${P}/versoes`, (s) => design.versoes(q(s, 'id')));
  roteador.leitura(`${P}/diferenca`, (s) => design.diferenca(q(s, 'id'), q(s, 'a'), q(s, 'b')));
  roteador.leitura(`${P}/html`, (s) => design.html(q(s, 'id'), q(s, 'versao'), q(s, 'sistema'))); // a tela põe num <iframe sandbox srcdoc>; não há script dentro
  // p143 (correção): só /salvar recebe o teto elevado (peça inteira de deck vem no corpo). /gerar e /pedir são pedidos de geração
  // (texto + referências), não a peça montada; elevar esses tetos sem necessidade amplia a superfície de abuso. As demais rotas
  // mantêm o padrão do roteador.
  const opcDeck = typeof tetoDeckHttp === 'number' ? { limiteCorpo: tetoDeckHttp } : {};
  roteador.escrita(`${P}/gerar`, async (c) => {
    const { fontes, usadas, avisos, imagens } = await resolverFontes(c, { anexosDir, raizes, exec });
    const pedidoNormalizado = String(c.pedido || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const referencia = /\b(?:mr|bp|relatorio|planilha|documento)\b/i.test(pedidoNormalizado);
    const fonteSolicitada = referencia && /\b(?:ultim[oa]|atualiz\w*|deste|desse|neste|nesse|meu|minha|nosso|nossa)\b/i.test(pedidoNormalizado);
    if (c.brief?.tipo === 'deck' && fonteSolicitada && !fontes.trim()) {
      recusa(422, 'Selecione ou anexe o relatório e os dados da atualização. Ainda não li a fonte desse pedido; não vou substituir seu relatório por slides genéricos.', { precisa_fonte: true, fontes_avisos: avisos });
    }
    const r = await design.gerar({ ...c, fontes, imagens });
    return { ...r, ...(usadas.length || avisos.length ? { fontes_usadas: usadas, fontes_avisos: avisos } : {}) };
  });
  roteador.escrita(`${P}/salvar`, (c) => design.salvar(c), opcDeck);
  roteador.escrita(`${P}/exportar`, (c) => design.exportar(c));
  roteador.escrita(`${P}/arquivo`, (c) => design.arquivoExportado(c.id, c.nome)); // onda 18f: POST com token (o conteúdo vai para a tela baixar)
  roteador.escrita(`${P}/confidencial`, (c) => design.marcarConfidencial(c));
  roteador.escrita(`${P}/pedir`, (c) => design.pedir(c));
  // Onda 26e: logo do deck (PNG/JPG, conferido pelo conteúdo), em todas as lâminas e em toda exportação, inclusive o .pptx.
  roteador.escrita(`${P}/logo/definir`, (c) => design.definirLogo(c));
  roteador.escrita(`${P}/logo/ajustar`, (c) => design.ajustarLogo(c));
  roteador.escrita(`${P}/logo/remover`, (c) => design.removerLogo(c));

  // ── Onda 31k (D619, item 1) · Deck de verdade: a tela consulta ANTES de pedir o roteiro à pessoa; "último X" busca e lê
  // só depois de confirmação em um clique (ambas leitura: Host + token, sem escrever nada). ──────────────────────────────
  roteador.leitura(`${P}/criar/deck/motor`, async () => {
    const sobreDesign = design.sobre();
    const [assinaturas, fontes] = await Promise.all([assinaturasCatalogo ? assinaturasCatalogo() : [], fontesCatalogo ? fontesCatalogo() : []]);
    const d = decidirMotorDeck({ sobreDesign, assinaturas, fontes });
    return d.tipo === 'erro' ? { disponivel: false, motivo: d.motivo } : { disponivel: true, tipo: d.tipo };
  });
  roteador.leitura(`${P}/criar/deck/fontes/buscar`, (s) => buscarUltimo(raizes || {}, q(s, 'raiz'), q(s, 'q') ?? ''));
}
