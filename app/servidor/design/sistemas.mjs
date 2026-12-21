// Sistemas de design: os NOMES de token são fixos (peca.mjs); cada sistema dá o valor.
// De fábrica: "koema" (o do próprio app, valores copiados de src/tokens.css, tema claro) e os que estiverem em pastas configuradas
// (`<pasta>/<id>/sistema.json`), que apontam para um arquivo de tokens CSS por caminho. Marca e fonte proprietária NÃO são embutidas:
// arquivo ausente = sistema listado como "não disponível: <motivo>".
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { TOKENS_COR, TOKENS_TIPO } from './peca.mjs';

// Escala de tipo em unidades do quadro (1920 de largura). t = tamanho, p = peso, a = altura de linha, e = espaçamento (em), cor = token padrão.
export const TIPO_PADRAO = Object.freeze({
  display: { t: 84, p: 700, a: 1.06, e: -0.022, cor: 'texto' },
  titulo: { t: 56, p: 700, a: 1.12, e: -0.018, cor: 'texto' },
  subtitulo: { t: 32, p: 500, a: 1.3, e: -0.005, cor: 'texto_suave' },
  sobretitulo: { t: 20, p: 600, a: 1.3, e: 0.09, caixa_alta: true, cor: 'texto_suave' },
  corpo_grande: { t: 30, p: 400, a: 1.45, e: 0, cor: 'texto' },
  corpo: { t: 24, p: 400, a: 1.5, e: 0, cor: 'texto' },
  legenda: { t: 19, p: 400, a: 1.4, e: 0.005, cor: 'texto_suave' },
  numero: { t: 112, p: 700, a: 1, e: -0.03, cor: 'acento_forte' },
});

export const KOEMA = Object.freeze({
  id: 'koema', nome: 'Koema (o do app)', origem: 'de fábrica: valores de src/tokens.css, tema claro',
  fonte: 'Inter, "Noto Sans", "Liberation Sans", Arial, sans-serif', raio: 8,
  cor: { texto: '#0f1115', texto_suave: '#4e535e', acento: '#0058be', acento_forte: '#0f1115', positivo: '#0a682c', negativo: '#b41c1c', alerta: '#8a4800',
    fundo: '#ffffff', superficie: '#f7f8fa', superficie_alt: '#f0f1f3', linha: '#dcdde0', sobre_acento: '#ffffff',
    serie1: '#0058be', serie2: '#6d3ed6', serie3: '#0a682c', serie4: '#8a4800', serie5: '#b41c1c', serie6: '#5c616d' },
  tipo: TIPO_PADRAO,
});

const HEX = /^#[0-9a-f]{3,8}$/i;
const naoDisp = (id, nome, motivo) => ({ id, nome, disponivel: false, motivo: `não disponível: ${motivo}` });

/** Lê `--nome: valor;` de um CSS. Só o que precisa: sem cascata, sem @media. */
export const variaveisCss = (css) => Object.fromEntries([...String(css).matchAll(/(--[a-z0-9-]+)\s*:\s*([^;}]+);/gi)].map((m) => [m[1], m[2].trim()]));

/** sistema.json → sistema pronto ou { disponivel: false, motivo }.
 *  { id, nome, tokens_css | tokens_css_env, fonte_var, raio_var, cor: { <token>: "--variavel" | "#hex" }, tipo?: { <token>: { t?, p?, ... } } } */
export function carregar(def, { env = process.env, home = os.homedir(), base = '', ler = (p) => fs.readFileSync(p, 'utf8') } = {}) {
  const id = String(def?.id || ''), nome = String(def?.nome || id);
  if (!/^[a-z][a-z0-9_-]{0,39}$/.test(id)) return naoDisp(id || '?', nome, 'sistema.json sem "id" válido');
  let arq = def.tokens_css_env ? env[def.tokens_css_env] : def.tokens_css;
  if (!arq) return naoDisp(id, nome, def.tokens_css_env ? `defina a variável ${def.tokens_css_env} com o caminho do arquivo de tokens` : 'sistema.json sem "tokens_css"');
  arq = arq.startsWith('~/') ? path.join(home, arq.slice(2)) : path.resolve(base, arq);
  let vars, arquivo;
  try { arquivo = ler(arq); vars = variaveisCss(arquivo); } catch { return naoDisp(id, nome, 'o arquivo de tokens configurado não foi achado ou não abre'); }
  const cor = {}, faltam = [];
  for (const t of TOKENS_COR) { const v = def.cor?.[t], hex = typeof v === 'string' && v.startsWith('--') ? vars[v] : v; if (typeof hex === 'string' && HEX.test(hex)) cor[t] = hex.toLowerCase(); else faltam.push(t); }
  if (faltam.length) return naoDisp(id, nome, `faltam tokens de cor no mapa ou no arquivo: ${faltam.join(', ')}`);
  const fonte = String(vars[def.fonte_var] || '').replace(/[^\w\s",.-]/g, '') || KOEMA.fonte; // fonte só por nome: instalada na máquina ou a reserva da pilha
 const fonteTitulos = def.fonte_titulos_var ? (String(vars[def.fonte_titulos_var] || '').replace(/[^\w\s",.-]/g, '') || null) : null;
  const raio = Number.parseFloat(vars[def.raio_var]); // px do sistema → unidade do quadro (quadro é ~1,5× uma tela de 1280)
  const tipo = Object.fromEntries(TOKENS_TIPO.map((t) => [t, { ...TIPO_PADRAO[t], ...(def.tipo?.[t] || {}) }]));
 return { id, nome, origem: 'arquivo de tokens configurado', disponivel: true, tokensCssArquivo: String(arquivo).slice(0, 20000), fonte, ...(fonteTitulos ? { fonteTitulos } : {}), raio: Number.isFinite(raio) ? raio * 1.5 : 6, cor, tipo };
}

/** criarSistemas({ pastas }) → { listar(), pegar(id) }. Relê a cada chamada: pasta copiada aparece sem reiniciar. */
export function criarSistemas({ pastas = [], env = process.env, home = os.homedir() } = {}) {
  const todos = () => {
    const out = new Map([[KOEMA.id, { ...KOEMA, disponivel: true }]]);
    for (const pasta of pastas) for (const d of (() => { try { return fs.readdirSync(pasta).sort(); } catch { return []; } })()) {
      const arq = path.join(pasta, d, 'sistema.json');
      if (!fs.existsSync(arq) || out.has(d)) continue;
      let def; try { def = JSON.parse(fs.readFileSync(arq, 'utf8')); } catch { out.set(d, naoDisp(d, d, 'sistema.json não é JSON válido')); continue; }
      const s = carregar({ ...def, id: d }, { env, home, base: path.dirname(arq) });
      out.set(d, s);
    }
    return out;
  };
  return {
    // Para a tela e para o modelo: nomes de token, nunca os valores.
    listar: () => [...todos().values()].map((s) => ({ id: s.id, nome: s.nome, disponivel: s.disponivel, ...(s.disponivel ? { origem: s.origem, tokens: { tipo: [...TOKENS_TIPO], cor: [...TOKENS_COR] } } : { motivo: s.motivo }) })),
    pegar: (id) => todos().get(id) || null,
  };
}
