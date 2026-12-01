// Automações F1 (D493) · os quatro executores de passo, todos de leitura. Cada um recebe os parâmetros JÁ resolvidos e um
// contexto congelado que só tem: as leituras do catálogo, a função de pedir à Koema, o sinal de parada e o gravador de aviso.
// Não há aqui processo, rede, arquivo nem acesso ao motor ou ao acervo: um passo não consegue criar, mudar nem disparar fluxo.
// O `ok` de cada passo vem do resultado, nunca do texto do modelo.
import { limpa } from '../onda2/comum.mjs';
import { CATALOGO, LIMITES } from './modelo.mjs';

const texto = (v) => (typeof v === 'string' ? v : JSON.stringify(v) ?? '');
const vazio = (v) => v == null || v === '' || (Array.isArray(v) && !v.length) || (typeof v === 'object' && !Array.isArray(v) && !Object.keys(v).length);

export const EXECUTORES = Object.freeze({
  async ler_fonte(p, ctx) {
    const f = Object.hasOwn(ctx.leituras, p.fonte) ? ctx.leituras[p.fonte] : null;
    if (typeof f !== 'function') return { ok: false, erro: `a fonte "${p.fonte}" não está ligada nesta instância` };
    const bruto = await f({ ...(p.args || {}) }, { sinal: ctx.sinal });
    if (bruto == null) return { ok: false, erro: `a fonte "${p.fonte}" não respondeu` };
    const txt = JSON.stringify(bruto);
    if (txt === undefined || txt.length > LIMITES.saida) return { ok: false, erro: `a saída da fonte passa de ${LIMITES.saida} bytes` };
    return { ok: true, saida: JSON.parse(txt), externo: CATALOGO[p.fonte].externo };
  },
  // Um turno do harness em só leitura (o adaptador mora em harness_passo.mjs). `adiar` = sem modelo pronto ou motor ocupado.
  async pedir_koema(p, ctx) {
    if (typeof ctx.pedir !== 'function') return { ok: false, erro: 'o passo "pedir à Koema" não está ligado nesta instância' };
    const r = await ctx.pedir({ pedido: limpa(p.pedido).slice(0, LIMITES.pedido), sinal: ctx.sinal }); // S6: segredo não entra no contexto do modelo
    if (r?.adiar) return { adiar: String(r.adiar) };
    const ok = r?.ok === true, tokens = Number(r?.tokens) || 0;
    return { ok, tokens, pediu: true, externo: r?.contaminada === true, erro: ok ? null : String(r?.erro || 'o turno não terminou bem'),
      saida: { texto: String(r?.texto ?? ''), tokens, sessao: typeof r?.sessao === 'string' ? r.sessao : null } };
  },
  condicao(p, ctx) {
    const a = ctx.bruto.esquerda, b = ctx.bruto.direita, op = p.operador;
    let r;
    if (op === 'vazio' || op === 'nao_vazio') r = vazio(a) === (op === 'vazio');
    else if (op === 'igual' || op === 'diferente') r = (texto(a) === texto(b)) === (op === 'igual');
    else if (op === 'contem') r = Array.isArray(a) ? a.some((x) => texto(x) === texto(b)) : texto(a).includes(texto(b));
    else {
      const n = (v) => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN), x = n(a), y = n(b); // lista ou objeto não é número
      if (!Number.isFinite(x) || !Number.isFinite(y)) return { ok: false, erro: `"${op}" pede dois números` };
      r = op === 'maior' ? x > y : x < y;
    }
    return { ok: true, saida: { resultado: r } };
  },
  // Aviso dentro do app: uma linha no arquivo de avisos do módulo. Não entra no quadro nem na memória (S12). Em teste, não grava.
  aviso_app(p, ctx) {
    if (!ctx.avisar) return { ok: true, saida: { aviso: null, gravado: false, titulo: p.titulo, texto: p.texto } };
    const a = ctx.avisar({ titulo: p.titulo, texto: p.texto });
    return { ok: true, saida: { aviso: a.id, gravado: true, titulo: a.titulo, texto: a.texto } };
  },
  // Esperar até um instante (ISO 8601 ou ms epoch). O motor já aplica prazo no passo; aqui só calcula o delta e dorme.
  // Abortado pelo sinal do motor (cancelamento da execução). Não segura o tique nem outra execução.
  async esperar_ate(p, ctx) {
    const bruto = ctx.bruto?.ate ?? p.ate;
    let alvo = typeof bruto === 'number' ? bruto : typeof bruto === 'string' ? Date.parse(bruto) : NaN;
    if (!Number.isFinite(alvo)) return { ok: false, erro: 'esperar_ate: parâmetro "ate" inválido (esperava ISO 8601 com fuso ou ms epoch)' };
    const agora = typeof ctx.agora === 'function' ? ctx.agora() : Date.now();
    const delta = Math.max(0, alvo - agora);
    if (delta > LIMITES.prazoExecucaoMs) return { ok: false, erro: `esperar_ate: alvo além do prazo máximo da execução (${LIMITES.prazoExecucaoMs} ms)` };
    if (delta <= 0) return { ok: true, saida: { resultado: 'ok', ate: new Date(alvo).toISOString(), esperou_ms: 0 } };
    await new Promise((ok, falha) => {
      const t = setTimeout(ok, delta);
      ctx.sinal?.addEventListener('abort', () => { clearTimeout(t); falha(new Error('cancelada')); }, { once: true });
    });
    return { ok: true, saida: { resultado: 'ok', ate: new Date(alvo).toISOString(), esperou_ms: delta } };
  },
});
