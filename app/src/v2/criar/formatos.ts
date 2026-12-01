// Onda 19a · lógica pura dos módulos do Criar (sem import): Deck (slides no formato das lâminas), Design system (cores de fábrica),
// Quadro (SVG de exportação) e Animação (interpolação, CSS, HTML e SVG animados). A tela e teste/onda19a_criar_teste.mjs usam ESTE arquivo.

// ───────── Deck ─────────
export type ElementoPeca = { id: string; tipo: string; caixa: [number, number, number, number]; texto?: string; elementos?: ElementoPeca[]; [k: string]: unknown };
// "notas" (onda 31k, entrega 2): de onde veio um número ou afirmação tirada de arquivo (arquivo + aba/página). Metadado da
// página — nunca desenhado no slide nem no .pptx exportado; aparece só no editor, para quem revisa o deck depois.
export type Pagina = { id: string; titulo?: string; fundo?: string; elementos: ElementoPeca[]; notas?: string };
export type PecaDeck = { formato: number; tipo: string; quadro: { largura: number; altura: number }; sistema: string; nome?: string; paginas: Pagina[]; dados?: unknown };
export const MAX_SLIDES = 96; // Mesmo teto de páginas do servidor em design/peca.mjs.

export const novoIdSlide = () => `s${Math.random().toString(36).slice(2, 8)}`;
const corta = (t: string, n: number) => (t.length > n ? `${t.slice(0, n - 1)}…` : t);

/** Slide de texto feito por regra (motor desligado): sobretítulo com o nome do deck, título, régua e corpo ("- " vira lista). */
export function slideDeTexto(id: string, deck: string, titulo: string, texto = ''): Pagina {
    const els: ElementoPeca[] = [
        { id: `${id}-so`, tipo: 'titulo', estilo: 'sobretitulo', caixa: [120, 110, 1680, 32], texto: corta(deck.trim() || 'Deck', 200) },
        { id: `${id}-ti`, tipo: 'titulo', estilo: 'display', caixa: [120, 170, 1680, 260], texto: corta(titulo.trim() || 'Slide', 200) },
        { id: `${id}-re`, tipo: 'forma', forma: 'regua', caixa: [120, 460, 160, 6], cor: 'acento' }];
    if (texto.trim()) els.push({ id: `${id}-tx`, tipo: 'texto', estilo: 'corpo_grande', caixa: [120, 520, 1560, 460], texto: corta(texto.trim(), 2000) });
    return { id, titulo: corta(titulo.trim() || 'Slide', 200), elementos: els };
}

/** "Título — texto" (ou "Título: texto") por linha; linhas que começam com "-" entram como item do slide anterior. */
export function linhasParaSlides(entrada: string): { titulo: string; texto: string }[] {
    const out: { titulo: string; texto: string }[] = [];
    for (const bruta of entrada.split('\n')) {
        const l = bruta.trim(); if (!l) continue;
        if (/^[-•]\s*/.test(l) && out.length) { out[out.length - 1].texto += `${out[out.length - 1].texto ? '\n' : ''}- ${l.replace(/^[-•]\s*/, '')}`; continue; }
        const m = /^(.+?)\s+(?:—|–|-|:)\s+(.+)$/.exec(l);
        out.push(m ? { titulo: m[1], texto: m[2] } : { titulo: l, texto: '' });
    }
    if (out.length > MAX_SLIDES) throw new Error(`O roteiro tem ${out.length} slides e o limite é ${MAX_SLIDES}. Divida o roteiro em dois decks.`);
    return out;
}

export function deckDeTexto(nome: string, sistema: string, entrada: string): PecaDeck {
    const slides = linhasParaSlides(entrada), n = nome.trim() || 'Deck sem nome';
    return { formato: 1, tipo: 'deck', quadro: { largura: 1920, altura: 1080 }, sistema, nome: n,
        paginas: (slides.length ? slides : [{ titulo: n, texto: '' }]).map((s, i) => slideDeTexto(`s${i + 1}${Math.random().toString(36).slice(2, 5)}`, n, s.titulo, s.texto)) };
}

/** Página vinda do gerador de lâminas: troca os ids (elementos e filhos de grupo) para não colidir com os do deck. */
export function importarPagina(p: Pagina, id: string): Pagina {
    const re = (e: ElementoPeca): ElementoPeca => ({ ...e, id: `${id}-${e.id}`.slice(0, 40), ...(e.elementos ? { elementos: e.elementos.map(re) } : {}) });
    return { ...p, id, elementos: p.elementos.map(re) };
}

export const moverSlide = (ps: Pagina[], i: number, delta: number): Pagina[] => {
    const j = i + delta; if (j < 0 || j >= ps.length) return ps;
    const c = [...ps]; [c[i], c[j]] = [c[j], c[i]]; return c;
};

/** Textos editáveis do slide: os do molde ou o primeiro título/texto da página. */
export function textosDoSlide(p: Pagina) {
    const t = p.elementos.find((e) => e.id === `${p.id}-ti`) || p.elementos.find((e) => e.tipo === 'titulo' && e.estilo !== 'sobretitulo');
    const x = p.elementos.find((e) => e.id === `${p.id}-tx`) || p.elementos.find((e) => e.tipo === 'texto');
    return { titulo: (t?.texto as string) || '', texto: (x?.texto as string) || '', idTitulo: t?.id || null, idTexto: x?.id || null };
}
export function editarSlide(p: Pagina, titulo: string, texto: string): Pagina {
    const { idTitulo, idTexto } = textosDoSlide(p), molde = p.elementos.some((e) => e.id === `${p.id}-ti`);
    let els = p.elementos.map((e) => (e.id === idTitulo && titulo.trim() ? { ...e, texto: corta(titulo.trim(), 200) } : e.id === idTexto && texto.trim() ? { ...e, texto: corta(texto.trim(), 2000) } : e));
    if (idTexto && !texto.trim() && molde) els = els.filter((e) => e.id !== idTexto);
    if (!idTexto && texto.trim() && molde) els = [...els, { id: `${p.id}-tx`, tipo: 'texto', estilo: 'corpo_grande', caixa: [120, 520, 1560, 460], texto: corta(texto.trim(), 2000) }];
    return { ...p, ...(titulo.trim() ? { titulo: corta(titulo.trim(), 200) } : {}), elementos: els };
}

/** O HTML do deck (todas as páginas) mostrando só uma: a prévia do slide atual sem pedir outro render ao servidor. */
export const soUmaPagina = (html: string, id: string) => html.replace('</head>', `<style>.pg{display:none!important}#${id.replace(/[^a-z0-9_-]/g, '')}{display:block!important;margin:0!important}</style></head>`);

// ───────── Design system ─────────
// Valores de fábrica = o sistema "koema" do Design (servidor/design/sistemas.mjs, KOEMA.cor); a tela mostra os 8 principais.
export const CORES_PADRAO: Record<string, string> = { texto: '#0f1115', texto_suave: '#4e535e', acento: '#0058be', acento_forte: '#0f1115', positivo: '#0a682c', negativo: '#b41c1c', alerta: '#8a4800',
    fundo: '#ffffff', superficie: '#f7f8fa', superficie_alt: '#f0f1f3', linha: '#dcdde0', sobre_acento: '#ffffff',
    serie1: '#0058be', serie2: '#6d3ed6', serie3: '#0a682c', serie4: '#8a4800', serie5: '#b41c1c', serie6: '#5c616d' };
export const CORES_EDITAVEIS: { id: string; rotulo: string }[] = [{ id: 'acento', rotulo: 'Cor principal' }, { id: 'texto', rotulo: 'Texto' }, { id: 'texto_suave', rotulo: 'Texto suave' },
    { id: 'fundo', rotulo: 'Fundo' }, { id: 'superficie', rotulo: 'Superfície' }, { id: 'linha', rotulo: 'Linhas' }, { id: 'positivo', rotulo: 'Positivo' }, { id: 'negativo', rotulo: 'Negativo' }];
export const TAMANHOS_PADRAO: Record<string, number> = { display: 84, titulo: 56, subtitulo: 32, corpo: 24, numero: 112 };
/** Contraste WCAG entre duas cores #rrggbb (a prévia avisa quando texto sobre fundo fica abaixo de 4,5). */
export function contraste(a: string, b: string) {
    const lum = (h: string) => { const v = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
    const [x, y] = [lum(a), lum(b)]; return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

// ───────── Quadro ─────────
export type Nota = { id: string; x: number; y: number; w: number; h: number; texto: string; cor: string };
export type Ligacao = { de: string; para: string };
export type DadosQuadro = { notas: Nota[]; ligacoes: Ligacao[]; vista: { x: number; y: number; zoom: number } };
export const CORES_NOTA = ['#fff1b8', '#d9f2e0', '#dde8ff', '#fde0de', '#ece3ff'];
export const quadroVazio = (assunto = ''): DadosQuadro => ({ notas: assunto ? [{ id: 'n1', x: 80, y: 80, w: 220, h: 120, texto: assunto, cor: CORES_NOTA[0] }] : [], ligacoes: [], vista: { x: 0, y: 0, zoom: 1 } });
export const centroNota = (n: Nota) => ({ x: n.x + n.w / 2, y: n.y + n.h / 2 });
const escXml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
/** Quebra o texto da nota em linhas de até `max` caracteres (por palavra); a última linha leva "…" se sobrar texto. */
export function quebrarLinhas(texto: string, max: number, linhas: number): string[] {
    const out: string[] = [];
    for (const par of texto.split('\n')) {
        let atual = '';
        for (const p of par.split(/\s+/).filter(Boolean)) { if ((`${atual} ${p}`).trim().length > max && atual) { out.push(atual); atual = p; } else atual = `${atual} ${p}`.trim(); }
        out.push(atual);
    }
    return out.length > linhas ? [...out.slice(0, linhas - 1), `${corta(out[linhas - 1], max)}…`] : out;
}
/** O quadro inteiro em SVG (exporta SVG e serve de base para o PNG). */
export function quadroSvg(q: DadosQuadro): string {
    const m = 40, ns = q.notas;
    const x0 = Math.min(0, ...ns.map((n) => n.x)) - m, y0 = Math.min(0, ...ns.map((n) => n.y)) - m;
    const w = Math.max(400, ...ns.map((n) => n.x + n.w)) - x0 + m, h = Math.max(300, ...ns.map((n) => n.y + n.h)) - y0 + m;
    const porId = new Map(ns.map((n) => [n.id, n]));
    const linhas = q.ligacoes.map((l) => { const a = porId.get(l.de), b = porId.get(l.para); if (!a || !b) return ''; const p = centroNota(a), r = centroNota(b);
        return `<line x1="${p.x}" y1="${p.y}" x2="${r.x}" y2="${r.y}" stroke="#5c616d" stroke-width="2" marker-end="url(#seta)"/>`; }).join('');
    const notas = ns.map((n) => { const ls = quebrarLinhas(n.texto, Math.max(6, Math.floor((n.w - 24) / 8.4)), Math.max(1, Math.floor((n.h - 20) / 20)));
        return `<g><rect x="${n.x}" y="${n.y}" width="${n.w}" height="${n.h}" rx="10" fill="${escXml(n.cor)}" stroke="#0f1115" stroke-opacity=".12"/>${ls.map((l, i) => `<text x="${n.x + 12}" y="${n.y + 26 + i * 20}" font-size="15" fill="#0f1115">${escXml(l)}</text>`).join('')}</g>`; }).join('');
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${x0} ${y0} ${w} ${h}" font-family="Inter, 'Noto Sans', Arial, sans-serif"><defs><marker id="seta" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="#5c616d"/></marker></defs><rect x="${x0}" y="${y0}" width="${w}" height="${h}" fill="#ffffff"/>${linhas}${notas}</svg>`;
}
/** Ponto onde a linha entre os centros sai da borda da nota (a seta não fica escondida embaixo dela). */
export function bordaNota(n: Nota, alvo: { x: number; y: number }) {
    const c = centroNota(n), dx = alvo.x - c.x, dy = alvo.y - c.y; if (!dx && !dy) return c;
    const k = Math.min(Math.abs(n.w / 2 / (dx || 1e-9)), Math.abs(n.h / 2 / (dy || 1e-9)));
    return { x: c.x + dx * k, y: c.y + dy * k };
}

// ───────── Animação ─────────
export type Chave = { t: number; x: number; y: number; escala: number; opacidade: number };
export type ElementoAnim = { id: string; texto: string; tamanho: number; cor: string; quadros: Chave[] };
export type DadosAnimacao = { duracao: number; fundo: string; largura: number; altura: number; elementos: ElementoAnim[] };
const arred = (v: number, c = 100) => Math.round(v * c) / c;

/** Estado do elemento no tempo t: interpolação linear entre os quadros-chave (antes do 1º e depois do último, fica parado). */
export function estadoEm(e: ElementoAnim, t: number): Omit<Chave, 't'> {
    const q = [...e.quadros].sort((a, b) => a.t - b.t);
    if (t <= q[0].t) return { x: q[0].x, y: q[0].y, escala: q[0].escala, opacidade: q[0].opacidade };
    const fim = q[q.length - 1]; if (t >= fim.t) return { x: fim.x, y: fim.y, escala: fim.escala, opacidade: fim.opacidade };
    const i = q.findIndex((k) => k.t > t), a = q[i - 1], b = q[i], f = (t - a.t) / (b.t - a.t);
    const l = (u: number, v: number) => u + (v - u) * f;
    return { x: l(a.x, b.x), y: l(a.y, b.y), escala: l(a.escala, b.escala), opacidade: l(a.opacidade, b.opacidade) };
}

/** Texto → animação: cada linha entra de baixo, aparecendo, uma depois da outra. */
export function animacaoDeTexto(texto: string, duracao = 4): DadosAnimacao {
    const linhas = texto.split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 8);
    const passo = Math.min(0.6, (duracao - 0.8) / Math.max(1, linhas.length));
    return { duracao, fundo: '#0f1115', largura: 960, altura: 540, elementos: linhas.map((l, i) => {
        const tamanho = i === 0 ? 48 : 30, y = 150 + i * (i === 0 ? 0 : 52) + (i ? 40 : 0), t0 = arred(i * passo, 10);
        return { id: `e${i + 1}`, texto: corta(l, 300), tamanho, cor: i === 0 ? '#ffffff' : '#c8ccd4',
            quadros: [{ t: t0, x: 80, y: y + 40, escala: 1, opacidade: 0 }, { t: arred(Math.min(duracao, t0 + 0.8), 10), x: 80, y, escala: 1, opacidade: 1 }] };
    }) };
}

/** Grava (ou troca) o quadro-chave do elemento no tempo t. */
export function definirChave(e: ElementoAnim, t: number, v: Partial<Omit<Chave, 't'>>): ElementoAnim {
    const tt = arred(t, 10), atual = estadoEm(e, tt), nova: Chave = { t: tt, ...atual, ...v };
    return { ...e, quadros: [...e.quadros.filter((q) => Math.abs(q.t - tt) > 0.05), nova].sort((a, b) => a.t - b.t) };
}
export const tirarChave = (e: ElementoAnim, t: number): ElementoAnim => (e.quadros.length <= 1 ? e : { ...e, quadros: e.quadros.filter((q) => Math.abs(q.t - t) > 0.05) });

const transforma = (s: Omit<Chave, 't'>) => `transform:translate(${arred(s.x)}px,${arred(s.y)}px) scale(${arred(s.escala)});opacity:${arred(s.opacidade)}`;
/** @keyframes por elemento + estado final como estilo base: com movimento reduzido a animação sai e fica o quadro final. */
export function animacaoCss(a: DadosAnimacao, seletor: (i: number) => string): string {
    return a.elementos.map((e, i) => {
        const q = [...e.quadros].sort((x, y) => x.t - y.t), fim = estadoEm(e, a.duracao);
        const passos = [{ ...q[0], t: 0 }, ...q, { ...q[q.length - 1], t: a.duracao }];
        const kf = passos.map((k) => `${arred(k.t / a.duracao * 100, 1000)}%{${transforma(k)}}`).join('');
        return `@keyframes k${i}{${kf}}${seletor(i)}{${transforma(fim)};transform-origin:0 0;animation:k${i} ${a.duracao}s linear 1 both}`;
    }).join('\n') + `\n@media (prefers-reduced-motion: reduce){${a.elementos.map((_e, i) => seletor(i)).join(',') || '.nada'}{animation:none!important}}`;
}
export function animacaoHtml(a: DadosAnimacao, nome = 'Animação'): string {
    const els = a.elementos.map((e, i) => `<div class="e e${i}" style="font-size:${e.tamanho}px;color:${escXml(e.cor)}">${escXml(e.texto)}</div>`).join('');
    return `<!doctype html>\n<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escXml(nome)}</title><style>
html,body{margin:0;height:100%;background:#000;display:grid;place-items:center}
.palco{position:relative;width:${a.largura}px;height:${a.altura}px;max-width:100vw;aspect-ratio:${a.largura}/${a.altura};overflow:hidden;background:${escXml(a.fundo)};font-family:Inter,'Noto Sans',Arial,sans-serif}
.e{position:absolute;left:0;top:0;white-space:pre;font-weight:600;line-height:1.15}
${animacaoCss(a, (i) => `.e${i}`)}
</style></head><body><div class="palco" role="img" aria-label="${escXml(a.elementos.map((e) => e.texto).join(' · '))}">${els}</div></body></html>\n`;
}
export function animacaoSvg(a: DadosAnimacao): string {
    const els = a.elementos.map((e, i) => `<text class="e${i}" x="0" y="0" dominant-baseline="hanging" font-size="${e.tamanho}" font-weight="600" fill="${escXml(e.cor)}">${escXml(e.texto)}</text>`).join('');
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${a.largura}" height="${a.altura}" viewBox="0 0 ${a.largura} ${a.altura}" font-family="Inter, 'Noto Sans', Arial, sans-serif"><style>${animacaoCss(a, (i) => `.e${i}`)}</style><rect width="100%" height="100%" fill="${escXml(a.fundo)}"/>${els}</svg>`;
}
