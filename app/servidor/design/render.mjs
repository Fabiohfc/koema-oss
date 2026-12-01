// Renderizador determinístico: peça (já conferida e com os dados preenchidos) + sistema de design → HTML estático de arquivo único.
// Sem script, sem rede, sem data nem acaso: a mesma entrada dá o mesmo texto. Todo texto da peça entra escapado.
// Escala sem script: toda medida é `calc(var(--u) * N)`; na tela --u acompanha a janela, na impressão vale 1px (página de 1920 × 1080).
import { QUADRO } from './peca.mjs';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const n3 = (n) => +(+n).toFixed(2);
const u = (n) => `calc(var(--u)*${n3(n)})`;
const cor = (t) => `var(--c-${t})`;
import { casas, fmtBase } from './numeros.mjs';
import { escalaGrafico } from './escala_grafico.mjs';
const fmt = fmtBase;
const br = (s) => esc(s).replace(/\n/g, '<br>');
const caixa = ([x, y, w, h]) => `left:${u(x)};top:${u(y)};width:${u(w)};height:${u(h)}`;
const ALIN = { esquerda: 'left', centro: 'center', direita: 'right' };
const alin = (a) => (a ? `;text-align:${ALIN[a]}` : '');
const numerico = (c) => typeof c === 'number' || /^[\s(+\-−]*(R\$|US\$|€)?\s*[\d.,]+\s*(%|x|pp|p\.p\.|mil|mi|bi|MM|k)?\)?$/.test(c);

function css(sis) {
  const fonteTitulo = sis.fonteTitulos || sis.fonte;
  const tipos = Object.entries(sis.tipo).map(([k, t]) => {
    const isTitulo = ['display', 'titulo', 'subtitulo'].includes(k);
    const fam = isTitulo ? fonteTitulo : sis.fonte;
    return `.t-${k}{font-family:${fam};font-size:${u(t.t)};font-weight:${t.p};line-height:${t.a};letter-spacing:${t.e}em;color:${cor(t.cor)}${t.caixa_alta ? ';text-transform:uppercase' : ''}}`;
  }).join('\n');
  return `:root{--u:min(calc(100vw/${QUADRO.largura}),calc(100vh/${QUADRO.altura}));${Object.entries(sis.cor).map(([k, v]) => `--c-${k}:${v}`).join(';')}}
@page{size:${QUADRO.largura}px ${QUADRO.altura}px;margin:0}
@media print{:root{--u:1px}body{background:none!important;display:block!important}.pg{margin:0!important}}
*{box-sizing:border-box}
html,body{margin:0;padding:0}
body{background:${cor('superficie_alt')};font-family:${sis.fonte};display:flex;flex-direction:column;align-items:center;justify-content:center;min-height:100vh;-webkit-print-color-adjust:exact;print-color-adjust:exact;-webkit-font-smoothing:antialiased;font-variant-numeric:tabular-nums}
.pg{position:relative;flex:none;width:${u(QUADRO.largura)};height:${u(QUADRO.altura)};overflow:hidden;background:${cor('fundo')};break-after:page;break-inside:avoid}
.pg+.pg{margin-top:${u(24)}}
.e{position:absolute;margin:0}
.tx{text-wrap:pretty}.tt{text-wrap:balance}
.tx p{margin:0 0 ${u(14)}}.tx p:last-child{margin:0}
.tx ul{margin:0;padding:0;list-style:none}.tx li{position:relative;padding-left:${u(34)};margin:0 0 ${u(14)}}.tx li:last-child{margin:0}
.tx li::before{content:"";position:absolute;left:${u(4)};top:.62em;width:${u(12)};height:${u(3)};background:${cor('acento')}}
.nm{display:flex;flex-direction:column;justify-content:flex-start;gap:${u(12)}}
.tb{width:100%;height:100%;border-collapse:collapse;color:${cor('texto')}}
.tb th{font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:${cor('texto_suave')};border-bottom:${u(2)} solid ${cor('texto')};text-align:left;vertical-align:bottom}
.tb td{border-bottom:${u(1)} solid ${cor('linha')};vertical-align:middle}
.tb .dq td{font-weight:700;background:${cor('superficie')};border-bottom:${u(2)} solid ${cor('texto')}}
.tb .d{text-align:right}.tb .c{text-align:center}.tb .l{text-align:left}
.gf svg{display:block;width:100%;height:100%;overflow:visible}
.im{display:flex;align-items:center;justify-content:center;text-align:center;background:${cor('superficie_alt')};border:${u(2)} dashed ${cor('linha')}}
.im img{width:100%;height:100%;object-fit:cover;display:block}
${tipos}`;
}

function texto(t) { // linhas "- " viram lista; linha em branco separa parágrafo
  const out = []; let itens = [], par = [];
  const fecha = () => { if (itens.length) out.push(`<ul>${itens.map((i) => `<li>${esc(i)}</li>`).join('')}</ul>`); if (par.length) out.push(`<p>${par.map(esc).join('<br>')}</p>`); itens = []; par = []; };
  for (const l of String(t).split('\n')) { if (/^\s*[-•]\s+/.test(l)) { if (par.length) fecha(); itens.push(l.replace(/^\s*[-•]\s+/, '')); } else if (!l.trim()) fecha(); else { if (itens.length) fecha(); par.push(l); } }
  fecha();
  return out.join('');
}

function tabela(e, sis) {
  const [, , , h] = e.caixa, nl = e.linhas.length + 1, alt = h / nl, fs = Math.max(15, Math.min(sis.tipo.corpo.t, alt * 0.42)), pad = Math.max(4, Math.min(18, (alt - fs * 1.3) / 2));
  const classe = e.colunas.map((c, j) => (c.alinhamento ? { esquerda: 'l', centro: 'c', direita: 'd' }[c.alinhamento] : e.linhas.every((l) => l[j] === undefined || l[j] === '' || numerico(l[j])) && e.linhas.some((l) => numerico(l[j] ?? '')) ? 'd' : 'l'));
  const p = `padding:${u(pad)} ${u(18)}`, dc = e.colunas.map((_c, j) => casas(e.linhas.map((l) => l[j])));
  return `<table class="tb" style="font-size:${u(fs)}"><thead><tr>${e.colunas.map((c, j) => `<th class="${classe[j]}" style="${p};font-size:${u(Math.max(13, fs * 0.72))}">${esc(c.titulo)}</th>`).join('')}</tr></thead><tbody>${
    e.linhas.map((l, i) => `<tr${e.destaque === i ? ' class="dq"' : ''}>${e.colunas.map((_c, j) => `<td class="${classe[j]}" style="${p}">${esc(fmt(l[j] ?? '', dc[j]))}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
}

function grafico(e, sis) {
  const [, , W, H] = e.caixa, { categorias: cat, series } = e.dados, n = cat.length, m = series.length, o = [], dg = casas(series.flatMap((s) => s.valores)), fmt = (v) => fmtBase(v, dg);
  const T = (x, y, s, { t = 20, p = 400, c = 'texto_suave', a = 'middle' } = {}) => o.push(`<text x="${n3(x)}" y="${n3(y)}" font-size="${n3(t)}" font-weight="${p}" fill="${cor(c)}" text-anchor="${a}">${esc(s)}</text>`);
  const R = (x, y, w, h, c, extra = '') => o.push(`<rect x="${n3(x)}" y="${n3(y)}" width="${n3(Math.max(w, 0))}" height="${n3(Math.max(h, 0.5))}" fill="${cor(c)}"${extra}/>`);
  const Ln = (x1, y1, x2, y2, c, w = 1.5, extra = '') => o.push(`<line x1="${n3(x1)}" y1="${n3(y1)}" x2="${n3(x2)}" y2="${n3(y2)}" stroke="${cor(c)}" stroke-width="${w}"${extra}/>`);
  let topo = 0;
  if (e.titulo) { T(0, 22, e.titulo.toUpperCase(), { t: 19, p: 600, a: 'start' }); o[o.length - 1] = o.at(-1).replace('<text ', '<text letter-spacing="1.6" '); topo += 48; }
  const corSerie = (i) => (m === 1 ? e.cor || 'acento' : `serie${(i % 6) + 1}`);
  if (m > 1) { let x = 0; series.forEach((s, i) => { R(x, topo + 4, 18, 18, corSerie(i), ' rx="2"'); T(x + 28, topo + 20, s.nome, { t: 20, a: 'start', c: 'texto' }); x += 28 + s.nome.length * 11.5 + 36; }); topo += 52; }
  const fsCat = (banda) => Math.max(13, Math.min(20, banda / (Math.max(...cat.map((c) => c.length), 1) * 0.56)));

  if (e.forma === 'linha') {
    const { lo, hi } = escalaGrafico('linha', series);
    const x0 = 86, x1 = W - 96, y0 = topo + 16, y1 = H - 52, X = (i) => (n === 1 ? (x0 + x1) / 2 : x0 + (i * (x1 - x0)) / (n - 1)), Y = (v) => y1 - ((v - lo) / (hi - lo)) * (y1 - y0);
    for (let k = 0; k <= 4; k++) { const v = lo + ((hi - lo) * k) / 4, y = Y(v); Ln(x0, y, x1, y, k === 0 ? 'texto_suave' : 'linha', k === 0 ? 1.5 : 1); T(x0 - 16, y + 7, fmtBase(v, Math.max(dg, casas([+v.toFixed(1)]))), { a: 'end', t: 19 }); }
    const passo = Math.ceil(n / 12), fc = fsCat(((x1 - x0) / Math.max(n - 1, 1)) * passo);
    cat.forEach((c, i) => { if (i % passo === 0) T(X(i), H - 14, c, { t: fc }); });
    series.forEach((s, i) => {
      o.push(`<polyline fill="none" stroke="${cor(corSerie(i))}" stroke-width="4" stroke-linejoin="round" stroke-linecap="round" points="${s.valores.map((v, j) => `${n3(X(j))},${n3(Y(v))}`).join(' ')}"/>`);
      if (n <= 16) s.valores.forEach((v, j) => o.push(`<circle cx="${n3(X(j))}" cy="${n3(Y(v))}" r="6" fill="${cor('fundo')}" stroke="${cor(corSerie(i))}" stroke-width="3.5"/>`));
      T(x1 + 16, Y(s.valores.at(-1)) + 8, fmt(s.valores.at(-1)), { a: 'start', t: 22, p: 700, c: m === 1 ? 'texto' : corSerie(i) });
    });
  } else {
    // barra e cascata: sem eixo de valor; o valor vai escrito na barra
    const casc = e.forma === 'cascata', barras = [];
    if (casc) {
      let ac = 0;
      series[0].valores.forEach((v, i) => { barras.push({ r: cat[i], de: i === 0 ? 0 : ac, ate: ac + v, v, c: i === 0 ? 'acento_forte' : v >= 0 ? 'positivo' : 'negativo', rot: i === 0 ? fmt(v) : `${v > 0 ? '+' : v < 0 ? '−' : ''}${fmt(Math.abs(v))}` }); ac += v; });
      if (e.total) barras.push({ r: e.total, de: 0, ate: ac, v: ac, c: 'acento_forte', rot: fmt(ac) });
    }
    const { lo, hi } = casc
      ? (() => { const pts = barras.flatMap((b) => [b.de, b.ate]); let mn = Math.min(0, ...pts), mx = Math.max(0, ...pts); if (mn === mx) { if (mn === 0) return { lo: -1, hi: 1 }; const a = Math.abs(mn); return { lo: mn < 0 ? mn : 0, hi: mx > 0 ? mx : a * 2 || 1 }; } const f = mx - mn; if (mx > 0) mx += f * 0.08; if (mn < 0) mn -= f * 0.08; return { lo: mn, hi: mx }; })()
      : escalaGrafico('barra', series);
    const faixa = hi - lo || 1;
    const k = casc ? barras.length : n, banda = W / k, comRot = casc || n * m <= 18, y0 = topo + (comRot ? 40 : 8), y1 = H - 52 - (lo < 0 && comRot ? 30 : 0), Y = (v) => y1 - ((v - lo) / faixa) * (y1 - y0), fc = fsCat(banda * 0.92), fv = Math.max(14, Math.min(22, (banda / m) * 0.36));
    if (casc) {
      const lw = banda * 0.6;
      barras.forEach((b, i) => {
        const x = i * banda + (banda - lw) / 2, ya = Y(Math.max(b.de, b.ate)), yb = Y(Math.min(b.de, b.ate));
        R(x, ya, lw, yb - ya, b.c, ' rx="2"');
        T(x + lw / 2, ya - 12, b.rot, { t: fv, p: 700, c: 'texto' });
        if (i < barras.length - 1) Ln(x + lw, Y(b.ate), (i + 1) * banda + (banda - lw) / 2, Y(b.ate), 'texto_suave', 1.5, ' stroke-dasharray="5 5"');
        T(i * banda + banda / 2, H - 14, b.r, { t: fc });
      });
    } else {
      const gw = banda * (m === 1 ? 0.56 : 0.72), bw = gw / m;
      cat.forEach((c, i) => {
        series.forEach((s, j) => {
          const v = s.valores[i], x = i * banda + (banda - gw) / 2 + j * bw, ya = Y(Math.max(v, 0)), yb = Y(Math.min(v, 0));
          R(x + (m > 1 ? 2 : 0), ya, bw - (m > 1 ? 4 : 0), yb - ya, corSerie(j), ' rx="2"');
          if (comRot) T(x + bw / 2, v >= 0 ? ya - 12 : yb + fv + 6, fmt(v), { t: fv, p: 600, c: 'texto' });
        });
        T(i * banda + banda / 2, H - 14, c, { t: fc });
      });
    }
    Ln(0, Y(0), W, Y(0), 'texto_suave', 1.5);
  }
  return `<svg viewBox="0 0 ${n3(W)} ${n3(H)}" preserveAspectRatio="none" role="img" aria-label="${esc(e.titulo || `gráfico de ${e.forma}`)}">${o.join('')}</svg>`;
}



// Mesmo ajuste na prévia/PDF e no PPTX; escolhe um tamanho do sistema de design.
export function tamanhoNumero(e, sis, irmaos = [], formatar = fmt) {
  const [, , w, h] = e.caixa;
  const limite = Math.min(...irmaos.filter((f) => f.tipo === 'numero' && f.caixa[2] === w && f.caixa[3] === h).concat(e).map((f) => {
    const v = formatar(f.valor); return Math.max(28, Math.min(sis.tipo.numero.t, w / (Math.max(v.length, 1) * 0.6), h * 0.62));
  }));
  const escala = [...new Set(Object.values(sis.tipo).map((t) => t.t))].sort((a, b) => a - b);
  return escala.filter((t) => t <= limite).at(-1) || escala[0];
}

function elemento(e, sis, imagem, irmaos = []) {
  return desenharElemento(e, sis, imagem, irmaos).replace('<div ', `<div data-element-id="${esc(e.id)}" data-element-type="${esc(e.tipo)}" `);
}
function desenharElemento(e, sis, imagem, irmaos = []) {
  const cx = caixa(e.caixa), [, , w, h] = e.caixa;
  switch (e.tipo) {
    case 'titulo': return `<div class="e tt t-${e.estilo || 'titulo'}" style="${cx}${e.cor ? `;color:${cor(e.cor)}` : ''}${alin(e.alinhamento)}">${br(e.texto)}</div>`;
    case 'texto': return `<div class="e tx t-${e.estilo || 'corpo'}" style="${cx}${e.cor ? `;color:${cor(e.cor)}` : ''}${alin(e.alinhamento)}">${texto(e.texto)}</div>`;
    case 'numero': {
      const v = fmt(e.valor), t = tamanhoNumero(e, sis, irmaos);
      const lado = { centro: 'center', direita: 'flex-end' }[e.alinhamento] || 'flex-start';
      return `<div class="e nm" style="${cx};align-items:${lado}${alin(e.alinhamento)}">${e.rotulo ? `<div class="t-sobretitulo">${esc(e.rotulo)}</div>` : ''}<div class="t-numero" style="font-size:${u(t)};white-space:nowrap${e.cor ? `;color:${cor(e.cor)}` : ''}">${esc(v)}</div>${e.nota ? `<div class="t-legenda" style="font-size:${u(sis.tipo.legenda.t)}${e.cor_nota ? `;color:${cor(e.cor_nota)};font-weight:600` : ''}">${esc(e.nota)}</div>` : ''}</div>`;
    }
    case 'tabela': return `<div class="e" style="${cx}">${tabela(e, sis)}</div>`;
    case 'grafico': return `<div class="e gf" style="${cx}">${grafico(e, sis)}</div>`;
    case 'imagem': { const src = imagem(e.origem); return typeof src === 'string' && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(src)
      ? `<div class="e im" style="${cx};border:0"><img alt="${esc(e.legenda || '')}" src="${src}"></div>`
      : `<div class="e im t-legenda" style="${cx}">${esc(e.legenda ? `${e.legenda} · ` : '')}imagem não disponível</div>`; }
    case 'forma': return e.forma === 'regua' ? `<div class="e" style="${cx};background:${cor(e.cor || 'linha')}"></div>`
      : `<div class="e" style="${cx};background:${cor(e.fundo || 'superficie')};border-radius:${u(sis.raio)}${e.cor ? `;border:${u(1.5)} solid ${cor(e.cor)}` : ''}"></div>`;
    case 'grupo': return `<div class="e" style="${cx}${e.fundo ? `;background:${cor(e.fundo)}` : ''}${e.borda ? `;border:${u(1.5)} solid ${cor(e.borda)}` : ''};border-radius:${u(sis.raio)}">${e.elementos.map((f) => elemento(f, sis, imagem, e.elementos)).join('')}</div>`;
    default: throw new Error(`elemento fora do catálogo: ${e.tipo}`); // a conferência barra antes; aqui é cinto de segurança
  }
}

/** renderizar(peca, sistema, { imagem, logo }) → HTML. `imagem(origem)` devolve data URI ou null (padrão: nenhuma imagem disponível).
 *  `logo` (onda 26e) → { dataUri, caixa: [x,y,w,h] } ou null: aparece por cima dos elementos, em todas as páginas. */
export function renderizar(peca, sistema, { imagem = () => null, logo = null } = {}) {
  const logoDiv = logo ? `<img class="e" style="${caixa(logo.caixa)}" src="${esc(logo.dataUri)}" alt="Logo">` : '';
  const paginas = peca.paginas.map((p) => `<section class="pg" id="${esc(p.id)}"${p.fundo ? ` style="background:${cor(p.fundo)}"` : ''}>${p.elementos.map((e) => elemento(e, sistema, imagem, p.elementos)).join('\n')}${logoDiv}</section>`).join('\n');
  return `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(peca.nome || peca.paginas[0]?.titulo || 'Peça')}</title>
<style>
${css(sistema)}
</style></head>
<body>
${paginas}
</body></html>
`;
}
