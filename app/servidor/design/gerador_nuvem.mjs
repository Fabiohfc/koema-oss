// Criar usa as mesmas fontes/cofre e launchers da Conversa. O destino resolvido é
// gravado com a peça e reutilizado em todas as tentativas e revisões.
import { criarAssinaturas } from '../assinaturas/assinaturas.mjs';
import { naAssinatura } from '../identidade/identidade.mjs';
import { LANCADOR } from '../assinaturas/tabela.mjs';
import { esquemaRoteiro, esquemaPeca } from './esquema_saida.mjs';
import { validarEsquema, compativelComEstrito, extrairObjeto, temInteiroInseguro } from './esquema_valida.mjs';
import { clienteMensagens } from '../fontes/conversa.mjs';
import { comImagens } from '../fontes/visao.mjs';
import { sistemaPrompt, sistemaRoteiroDeck, usuarioPrompt } from './gerador_local.mjs';
// D887 fatia 5: saída estruturada por família. Claude: nativa (CLI). Codex: nativa só se o esquema serve ao modo estrito (todos os campos obrigatórios). Demais (API, local, Gemini…): sem nativa.
// Em qualquer caso o APP confere a resposta contra o esquema e devolve JSON normalizado; fora do esquema = erro dito (nunca JSON "quase certo" adiante).
const nativa = (familia, esquema) => !!esquema && (familia === 'claude' || (familia === 'codex' && compativelComEstrito(esquema)));
function conferir(texto, esquema) {
  const o = extrairObjeto(texto); if (!o) throw new Error('saída fora do esquema: a resposta não é um objeto JSON');
  if (temInteiroInseguro(o)) throw new Error('saída fora do esquema: inteiro grande demais para representar sem perda');
  const erros = validarEsquema(o, esquema); if (erros.length) throw new Error(`saída fora do esquema: ${erros.slice(0, 5).map((e) => `${e.onde} ${e.mensagem}`).join('; ')}${erros.length > 5 ? ` (+${erros.length - 5})` : ''}`);
  return JSON.stringify(o);
}
const TIMEOUT_MS = Number(process.env.KOEMA_DESIGN_NUVEM_TIMEOUT_MS) || 600000;
export function criarGeradorNuvem({ assinaturaId = null, timeoutMs = TIMEOUT_MS, assinaturas: api,
  fontes: getFontes = null, cofre = null, visao = null, memoria = null, identidade = null, buscar = fetch } = {}) {
  const assinaturas = api || criarAssinaturas();
  const fontesApi = () => typeof getFontes === 'function' ? getFontes() : getFontes;
  async function catalogo() {
    const fs = fontesApi(), lista = fs ? (await fs.listar()).fontes : [];
    const cat = await assinaturas.catalogo();
    return { opcoes: [
      ...lista.filter((f) => f.ligada).flatMap((f) => (f.modelos || []).map((m) => ({ tipo: 'fonte', fonte: f.id, modelo: typeof m === 'string' ? m : m.id, nome: `${f.nome} · ${typeof m === 'string' ? m : m.id}`, favorito: m.favorito === true }))),
      ...(cat.assinaturas || []).filter((a) => a.nuvem && a.estado === 'conectado' && !a.bloqueada).map((a) => ({ tipo: 'assinatura', assinatura: a.id, nome: a.nome })),
    ] };
  }
  async function resolver(destino) {
    const lista = (await catalogo()).opcoes;
    const pedido = destino || (assinaturaId ? { tipo: 'assinatura', assinatura: assinaturaId } : null);
    const escolhido = pedido ? lista.find((d) => pedido.tipo === d.tipo && (d.tipo === 'fonte' ? pedido.fonte === d.fonte && pedido.modelo === d.modelo : pedido.assinatura === d.assinatura)) : lista.find((d) => d.favorito) || lista[0];
    if (!escolhido) throw new Error('não disponível: o provedor/modelo escolhido não está conectado; escolha outro modelo');
    const { nome, favorito, ...d } = escolhido; return d;
  }
  // Transporte genérico: recebe prompt pronto + schema JSON opcional. Reusa as mesmas fontes/cofre/assinaturas/visão/memória/identidade
  // e o mesmo tratamento de timeout/vazio do caminho Design. Usado por Artefatos (schema {html:string}) e outros callers fora do Design.
  async function gerarTexto({ prompt, destino, imagens = [], prazoMs = timeoutMs, esquema = null, sistemaTexto = null }) {
    if (!prompt || typeof prompt !== 'string' || !prompt.trim()) throw new Error('prompt vazio');
    const d = destino || await resolver();
    let texto = prompt;
    if (memoria) { const lembr = await memoria({ texto: prompt, destino: 'fora', pode: (x) => !assinaturas.trava({ mensagens: [{ role: 'user', content: String(x.texto ?? '') }] }).confidencial }).catch(() => null); if (lembr) texto += `\n\n${lembr}`; }
    if (identidade) texto = naAssinatura({ mensagens: [{ role: 'user', content: texto }] }, typeof identidade === 'function' ? identidade() : identidade).mensagens[0].content;
    const prazo = Math.max(1000, Number(prazoMs) || timeoutMs);
    if (d.tipo === 'fonte') {
      const f = fontesApi().paraUso({ fonte: d.fonte });
      if (!f.modelos.includes(d.modelo)) throw new Error('modelo escolhido saiu da lista da fonte');
      if (imagens.length && visao && !visao().declarado(f.id, d.modelo)) throw new Error('o modelo escolhido não está declarado como modelo que lê imagem');
      let chave = null;
      if (f.tipo === 'api') { const c = await cofre.ler(f.id); if (!c.ok) throw new Error(`cofre indisponível: ${c.motivo}`); chave = c.segredo; }
      let saida = '', fim = null;
      for await (const e of clienteMensagens({ protocolo: f.protocolo, base: f.base, chave, modelo: d.modelo,
        mensagens: comImagens([{ role: 'user', content: texto }], imagens), sinal: AbortSignal.timeout(prazo), buscar })) {
        if (e.tipo === 'texto') saida += e.delta;
        if (e.tipo === 'fim') fim = e.motivo;
      }
      if (fim !== 'stop' || !saida.trim()) throw new Error(`resposta ${!saida.trim() ? 'vazia' : 'interrompida'} da fonte (${fim})`);
      return { texto: esquema ? conferir(saida, esquema) : saida, destino: d };
    }
    const estrutura = nativa(LANCADOR[d.assinatura]?.familia, esquema)
      ? { esquema, sistema: sistemaTexto || 'Você gera o objeto JSON solicitado pelo aplicativo Koema. Devolva SOMENTE JSON válido conforme o schema fornecido, sem prosa, sem markdown e sem texto antes ou depois do JSON.' }
      : {};
    const resultado = await assinaturas.conversar({ assinatura: d.assinatura, mensagens: [{ role: 'user', content: texto }], imagens, confidencial: false, tempoLimiteMs: prazo, ...estrutura });
    if (!resultado?.pedido) throw new Error('assinatura não devolveu pedido');
    const inicio = Date.now();
    while (Date.now() - inicio < prazo) {
      const saida = assinaturas.saida(resultado.pedido);
      if (!saida) break;
      if (saida.acabou || saida.erro) {
        if (saida.erro) throw new Error(`assinatura devolveu erro: ${saida.erro}`);
        if (saida.estado && saida.estado !== 'fim') throw new Error(`resposta interrompida (${saida.estado}): ${saida.aviso || 'sem conclusão'}`);
        if (!saida.texto?.trim()) throw new Error('resposta vazia da assinatura');
        return { texto: esquema ? conferir(saida.texto, esquema) : saida.texto, destino: d };
      }
      await new Promise((r) => setTimeout(r, Math.min(500, prazo)));
    }
    try { assinaturas.cancelar({ pedido: resultado.pedido }); } catch { /* já pode ter terminado */ }
    throw new Error(`timeout após ${prazo}ms esperando resposta da assinatura`);
  }
  async function gerar({ pedido, brief, contrato, erros = [], tentativa = 1, peca, sistema, fontes, destino, imagens = [], roteiro, fase, quantidade, rascunho }) {
    const prazo = fase === 'roteiro' ? Math.min(timeoutMs, 120000) : timeoutMs;
    const d = destino || await resolver();
    let texto = `${fase === 'roteiro' ? sistemaRoteiroDeck : sistemaPrompt(sistema, roteiro)}\n\n---\n\n${usuarioPrompt({ pedido, brief, contrato, erros, tentativa, peca, fontes, roteiro, fase, rascunho })}`;
    if (memoria) { const lembr = await memoria({ texto: pedido, destino: 'fora', pode: (x) => !assinaturas.trava({ mensagens: [{ role: 'user', content: String(x.texto ?? '') }] }).confidencial }).catch(() => null); if (lembr) texto += `\n\n${lembr}`; }
    if (identidade) texto = naAssinatura({ mensagens: [{ role: 'user', content: texto }] }, typeof identidade === 'function' ? identidade() : identidade).mensagens[0].content;
    if (d.tipo === 'fonte') {
      const f = fontesApi().paraUso({ fonte: d.fonte });
      if (!f.modelos.includes(d.modelo)) throw new Error('modelo escolhido saiu da lista da fonte');
      if (imagens.length && visao && !visao().declarado(f.id, d.modelo)) throw new Error('o modelo escolhido não está declarado como modelo que lê imagem');
      let chave = null;
      if (f.tipo === 'api') { const c = await cofre.ler(f.id); if (!c.ok) throw new Error(`cofre indisponível: ${c.motivo}`); chave = c.segredo; }
      let saida = '', fim = null;
      for await (const e of clienteMensagens({ protocolo: f.protocolo, base: f.base, chave, modelo: d.modelo,
        mensagens: comImagens([{ role: 'user', content: texto }], imagens), sinal: AbortSignal.timeout(prazo), buscar })) {
        if (e.tipo === 'texto') saida += e.delta;
        if (e.tipo === 'fim') fim = e.motivo;
      }
      if (fim !== 'stop' || !saida.trim()) throw new Error(`resposta ${!saida.trim() ? 'vazia' : 'interrompida'} da fonte (${fim})`);
      return saida;
    }
    // A CLI valida o envelope JSON, em vez de devolver prosa seguida de JSON
    // quase válido (uma aspas ausente fazia o app repetir a geração inteira).
    const esquemaSaida = peca ? null : fase === 'roteiro' ? esquemaRoteiro(quantidade) : esquemaPeca({ tipo: brief?.tipo, sistema: sistema?.id, quantidade: roteiro?.slides?.length });
    const estrutura = nativa(LANCADOR[d.assinatura]?.familia, esquemaSaida)
      ? { esquema: esquemaSaida, sistema: 'Você gera o objeto JSON solicitado pelo aplicativo Koema, conforme o contrato e os dados do pedido. Preencha os campos tipados da saída estruturada diretamente, com listas e objetos, sem serializar JSON em campos de texto. formato, largura, altura e coordenadas são números JSON, nunca strings. Grupos só podem conter elementos simples: nunca coloque grupo dentro de grupo. Para sequências e cronogramas, use elementos simples na página ou um único nível de grupos. Não há execução de ferramentas nesta chamada.' }
      : {};
    const resultado = await assinaturas.conversar({ assinatura: d.assinatura, mensagens: [{ role: 'user', content: texto }], imagens, confidencial: false, tempoLimiteMs: prazo, ...estrutura });
    if (!resultado?.pedido) throw new Error('assinatura não devolveu pedido');
    const inicio = Date.now();
    while (Date.now() - inicio < prazo) {
      const saida = assinaturas.saida(resultado.pedido);
      if (!saida) break;
      if (saida.acabou || saida.erro) {
        if (saida.erro) throw new Error(`assinatura devolveu erro: ${saida.erro}`);
        if (saida.estado && saida.estado !== 'fim') throw new Error(`resposta interrompida (${saida.estado}): ${saida.aviso || 'sem conclusão'}`);
        if (!saida.texto?.trim()) throw new Error('resposta vazia da assinatura');
        return saida.texto;
      }
      await new Promise((r) => setTimeout(r, Math.min(500, prazo)));
    }
    try { assinaturas.cancelar({ pedido: resultado.pedido }); } catch { /* já pode ter terminado */ }
    throw new Error(`timeout após ${prazo}ms esperando resposta da assinatura`);
  }
  return Object.assign(gerar, { resolver, catalogo, planejaDeck: true, gerarTexto });
}
