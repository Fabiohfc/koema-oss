// C2 · tipos prontos de artefato. Cada tipo é um MODELO: recebe o conteúdo (JSON) e devolve uma página HTML autocontida (CSS e JS inline, nenhuma rede, tema claro/escuro,
// sem movimento obrigatório). O conteúdo é DADO: toda string passa por `esc`, nunca vira marcação; limites fixos; entrada fora do formato = 400 (nada é gravado).

export class ConteudoInvalido extends Error { constructor(msg) { super(msg); this.status = 400; } }
const nao = (msg) => { throw new ConteudoInvalido(msg); };

const MAX_TEXTO = 2000;
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const objeto = (v, onde) => (v && typeof v === 'object' && !Array.isArray(v) ? v : nao(`${onde}: esperava um objeto`));
const lista = (v, onde, { min = 0, max }) => { if (!Array.isArray(v)) nao(`${onde}: esperava uma lista`); if (v.length < min) nao(`${onde}: precisa de ao menos ${min}`); if (v.length > max) nao(`${onde}: no máximo ${max}`); return v; };
const texto = (v, onde, { obrig = true } = {}) => {
  if (v == null || v === '') { if (obrig) nao(`${onde}: obrigatório`); return ''; }
  if (typeof v === 'number' && Number.isFinite(v)) v = String(v);
  if (typeof v !== 'string') nao(`${onde}: esperava texto`);
  if (v.length > MAX_TEXTO) nao(`${onde}: passa de ${MAX_TEXTO} caracteres`);
  if (obrig && !v.trim()) nao(`${onde}: obrigatório`);
  return v;
};

const BASE_CSS = `:root{color-scheme:light dark;--fundo:#fff;--texto:#1b1f24;--suave:#5b6570;--linha:#d8dde3;--cartao:#f5f7f9;--acento:#1f6feb;--acento-texto:#fff}
@media (prefers-color-scheme:dark){:root{--fundo:#14171b;--texto:#e8ebef;--suave:#9aa4ae;--linha:#2c333b;--cartao:#1c2127;--acento:#6ea8ff;--acento-texto:#0b0d10}}
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}body{margin:0;background:var(--fundo);color:var(--texto);font:16px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
h1,h2,h3{line-height:1.2;margin:0 0 .5em}h1{font-size:clamp(1.6rem,4vw,2.2rem)}h2{font-size:1.25rem}p{margin:0 0 1em}
button{font:inherit;color:inherit;background:var(--cartao);border:1px solid var(--linha);border-radius:8px;padding:.45rem .9rem;min-height:40px;min-width:40px;cursor:pointer}
button:hover{border-color:var(--acento)}:focus-visible{outline:2px solid var(--acento);outline-offset:2px}
@media (prefers-reduced-motion:reduce){*{transition:none!important;animation:none!important;scroll-behavior:auto!important}}`;

const pagina = (titulo, css, corpo, extra = '') => `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(titulo)}</title><style>${BASE_CSS}${css}</style></head><body>${corpo}${extra}</body></html>`;

// ── documento: texto editável na própria página ──
function documento(c) {
  const titulo = texto(c.titulo, 'titulo'), secoes = lista(c.secoes ?? [], 'secoes', { max: 40 });
  const corpo = secoes.map((s, i) => { objeto(s, `secoes[${i}]`); const ps = lista(s.paragrafos ?? [], `secoes[${i}].paragrafos`, { max: 100 });
    return `<h2>${esc(texto(s.titulo, `secoes[${i}].titulo`))}</h2>${ps.map((p, j) => `<p>${esc(texto(p, `secoes[${i}].paragrafos[${j}]`))}</p>`).join('')}`; }).join('');
  return pagina(titulo, 'main{max-width:46rem;margin:0 auto;padding:2.5rem 1.25rem 4rem;outline:none}h2{margin-top:1.6em}@media print{main{padding:0}}',
    `<main contenteditable="true" spellcheck="true" aria-label="Documento editável"><h1>${esc(titulo)}</h1>${corpo}</main>`);
}

// ── slides: um <section> por slide, navegação por botões e teclado ──
function slides(c) {
  const titulo = texto(c.titulo, 'titulo'), lamina = lista(c.slides, 'slides', { min: 1, max: 60 });
  const secoes = lamina.map((s, i) => { objeto(s, `slides[${i}]`); const pts = lista(s.pontos ?? [], `slides[${i}].pontos`, { max: 20 }), nota = texto(s.nota, `slides[${i}].nota`, { obrig: false });
    return `<section data-slide${i ? ' hidden' : ''}><h2>${esc(texto(s.titulo, `slides[${i}].titulo`))}</h2>${pts.length ? `<ul>${pts.map((p, j) => `<li>${esc(texto(p, `slides[${i}].pontos[${j}]`))}</li>`).join('')}</ul>` : ''}${nota ? `<aside>${esc(nota)}</aside>` : ''}</section>`; }).join('');
  const js = `(function(){var s=[].slice.call(document.querySelectorAll('[data-slide]')),i=0,c=document.querySelector('[data-contador]');function v(n){i=Math.max(0,Math.min(s.length-1,n));s.forEach(function(e,k){e.hidden=k!==i});c.textContent=(i+1)+' / '+s.length}document.querySelector('[data-ant]').onclick=function(){v(i-1)};document.querySelector('[data-prox]').onclick=function(){v(i+1)};document.addEventListener('keydown',function(e){if(e.key==='ArrowRight'||e.key==='PageDown'||e.key===' '){e.preventDefault();v(i+1)}if(e.key==='ArrowLeft'||e.key==='PageUp'){e.preventDefault();v(i-1)}});v(0)})()`;
  return pagina(titulo, 'body{min-height:100vh;display:flex;flex-direction:column}main{flex:1;display:flex;align-items:center;justify-content:center;padding:2rem 1.25rem}[data-slide]{width:min(52rem,100%)}[data-slide] h2{font-size:clamp(1.6rem,5vw,2.6rem)}ul{font-size:clamp(1.05rem,2.6vw,1.5rem);padding-left:1.2em}li{margin:.35em 0}aside{margin-top:1.5rem;color:var(--suave);border-left:3px solid var(--linha);padding-left:.9rem}nav{display:flex;gap:1rem;align-items:center;justify-content:center;padding:1rem;border-top:1px solid var(--linha)}[data-contador]{min-width:5rem;text-align:center;color:var(--suave)}',
    `<main aria-label="${esc(titulo)}">${secoes}</main><nav aria-label="Navegação dos slides"><button type="button" data-ant aria-label="Slide anterior">‹</button><span data-contador aria-live="polite">1 / ${lamina.length}</span><button type="button" data-prox aria-label="Próximo slide">›</button></nav>`, `<script>${js}</script>`);
}

// ── dashboard: indicadores, barras proporcionais e tabela (sem biblioteca, sem rede) ──
function dashboard(c) {
  const titulo = texto(c.titulo, 'titulo'), kpis = lista(c.kpis ?? [], 'kpis', { max: 12 }), series = lista(c.series ?? [], 'series', { max: 50 });
  const tab = c.tabela == null ? null : objeto(c.tabela, 'tabela');
  if (!kpis.length && !series.length && !tab) nao('dashboard: informe kpis, series ou tabela');
  const cartoes = kpis.map((k, i) => { objeto(k, `kpis[${i}]`); const d = texto(k.delta, `kpis[${i}].delta`, { obrig: false });
    return `<div data-kpi><span class="r">${esc(texto(k.rotulo, `kpis[${i}].rotulo`))}</span><strong>${esc(texto(k.valor, `kpis[${i}].valor`))}</strong>${d ? `<span class="d">${esc(d)}</span>` : ''}</div>`; }).join('');
  const nums = series.map((s, i) => { objeto(s, `series[${i}]`); const n = s.valor; if (typeof n !== 'number' || !Number.isFinite(n)) nao(`series[${i}].valor: esperava um número finito`); return n; });
  const maior = Math.max(0, ...nums);
  const barras = series.map((s, i) => `<div class="linha"><span class="r">${esc(texto(s.rotulo, `series[${i}].rotulo`))}</span><div class="trilho"><div data-barra style="width:${maior > 0 ? Math.round(Math.max(0, nums[i]) / maior * 100) : 0}%"></div></div><span class="v">${esc(nums[i])}</span></div>`).join('');
  let tabela = '';
  if (tab) { const cols = lista(tab.colunas, 'tabela.colunas', { min: 1, max: 8 }), linhas = lista(tab.linhas ?? [], 'tabela.linhas', { max: 100 });
    tabela = `<table><thead><tr>${cols.map((h, i) => `<th scope="col">${esc(texto(h, `tabela.colunas[${i}]`))}</th>`).join('')}</tr></thead><tbody>${linhas.map((l, i) => `<tr>${lista(l, `tabela.linhas[${i}]`, { max: cols.length }).map((x, j) => `<td>${esc(texto(x, `tabela.linhas[${i}][${j}]`, { obrig: false }))}</td>`).join('')}</tr>`).join('')}</tbody></table>`; }
  return pagina(titulo, 'main{max-width:64rem;margin:0 auto;padding:2rem 1.25rem 4rem}.grade{display:grid;grid-template-columns:repeat(auto-fit,minmax(11rem,1fr));gap:1rem;margin:1.5rem 0}[data-kpi]{background:var(--cartao);border:1px solid var(--linha);border-radius:12px;padding:1rem;display:flex;flex-direction:column;gap:.2rem}[data-kpi] strong{font-size:1.7rem}.r{color:var(--suave);font-size:.9rem}.d{font-size:.9rem;color:var(--acento)}.linha{display:grid;grid-template-columns:minmax(5rem,10rem) 1fr 4.5rem;gap:.75rem;align-items:center;margin:.45rem 0}.trilho{background:var(--cartao);border:1px solid var(--linha);border-radius:6px;height:16px;overflow:hidden}[data-barra]{background:var(--acento);height:100%}.v{text-align:right;font-variant-numeric:tabular-nums}table{width:100%;border-collapse:collapse;margin-top:1.5rem}th,td{text-align:left;padding:.55rem .6rem;border-bottom:1px solid var(--linha)}th{color:var(--suave);font-weight:600}@media (max-width:30rem){.linha{grid-template-columns:1fr 3rem}.linha .trilho{grid-column:1/-1;order:3}}',
    `<main><h1>${esc(titulo)}</h1>${cartoes ? `<div class="grade">${cartoes}</div>` : ''}${barras ? `<section aria-label="Série">${barras}</section>` : ''}${tabela}</main>`);
}

// ── quadro: colunas com cartões ──
function quadro(c) {
  const titulo = texto(c.titulo, 'titulo'), cols = lista(c.colunas, 'colunas', { min: 1, max: 12 });
  const html = cols.map((col, i) => { objeto(col, `colunas[${i}]`); const cs = lista(col.cartoes ?? [], `colunas[${i}].cartoes`, { max: 40 });
    return `<section data-coluna aria-label="${esc(texto(col.titulo, `colunas[${i}].titulo`))}"><h2>${esc(col.titulo)} <small>${cs.length}</small></h2>${cs.map((k, j) => `<div data-cartao>${esc(texto(objeto(k, `colunas[${i}].cartoes[${j}]`).texto, `colunas[${i}].cartoes[${j}].texto`))}</div>`).join('')}</section>`; }).join('');
  return pagina(titulo, 'main{padding:2rem 1.25rem 3rem}h1{max-width:80rem;margin:0 auto 1.25rem}.quadro{display:flex;gap:1rem;overflow-x:auto;align-items:flex-start;max-width:80rem;margin:0 auto;padding-bottom:1rem}[data-coluna]{flex:0 0 16rem;background:var(--cartao);border:1px solid var(--linha);border-radius:12px;padding:.8rem}[data-coluna] h2{font-size:1rem;display:flex;justify-content:space-between;gap:.5rem}small{color:var(--suave);font-weight:400}[data-cartao]{background:var(--fundo);border:1px solid var(--linha);border-radius:8px;padding:.6rem .7rem;margin:.5rem 0;overflow-wrap:anywhere}',
    `<main><h1>${esc(titulo)}</h1><div class="quadro">${html}</div></main>`);
}

const EXEMPLOS = {
  pagina: { html: '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Minha página</title></head><body><h1>Minha página</h1><p>Edite este HTML.</p></body></html>' },
  documento: { titulo: 'Ata da reunião', secoes: [{ titulo: 'Decisões', paragrafos: ['Fechar o orçamento até sexta.', 'Revisar o contrato com o jurídico.'] }, { titulo: 'Próximos passos', paragrafos: ['Enviar o resumo à equipe.'] }] },
  slides: { titulo: 'Plano do trimestre', slides: [{ titulo: 'Objetivo', pontos: ['Dobrar a base ativa', 'Reduzir o churn'] }, { titulo: 'Como', pontos: ['Três frentes', 'Metas semanais'], nota: 'Falar do piloto.' }, { titulo: 'Próximos passos', pontos: ['Aprovar o orçamento'] }] },
  dashboard: { titulo: 'Vendas do mês', kpis: [{ rotulo: 'Receita', valor: 'R$ 1,2 mi', delta: '+8%' }, { rotulo: 'Pedidos', valor: '320', delta: '-2%' }], series: [{ rotulo: 'Semana 1', valor: 40 }, { rotulo: 'Semana 2', valor: 65 }, { rotulo: 'Semana 3', valor: 52 }], tabela: { colunas: ['Região', 'Total'], linhas: [['Sul', '420'], ['Norte', '310']] } },
  quadro: { titulo: 'Sprint 12', colunas: [{ titulo: 'A fazer', cartoes: [{ texto: 'Revisar proposta' }, { texto: 'Enviar contrato' }] }, { titulo: 'Em andamento', cartoes: [{ texto: 'Fechar orçamento' }] }, { titulo: 'Feito', cartoes: [{ texto: 'Reunião de kickoff' }] }] },
};
export const TIPOS = Object.freeze({
  pagina: { nome: 'Página', descricao: 'HTML livre, como veio da conversa.', exemplo: EXEMPLOS.pagina, render: (c) => (typeof c.html === 'string' && c.html.trim() ? c.html : nao('pagina: informe html')) },
  documento: { nome: 'Documento editável', descricao: 'Título e seções de texto que dá para editar na própria página.', exemplo: EXEMPLOS.documento, render: documento },
  slides: { nome: 'Slides', descricao: 'Apresentação com navegação por botões e teclado (← →).', exemplo: EXEMPLOS.slides, render: slides },
  dashboard: { nome: 'Dashboard', descricao: 'Indicadores, barras e tabela a partir dos números que você passar.', exemplo: EXEMPLOS.dashboard, render: dashboard },
  quadro: { nome: 'Quadro', descricao: 'Colunas com cartões (a fazer, em andamento, feito).', exemplo: EXEMPLOS.quadro, render: quadro },
});

/** Renderiza o conteúdo no modelo do tipo. Tipo desconhecido ou conteúdo fora do formato = ConteudoInvalido (400). */
export function renderizar(tipo, conteudo) {
  if (typeof tipo !== 'string' || !Object.prototype.hasOwnProperty.call(TIPOS, tipo)) nao(`tipo desconhecido: ${String(tipo).slice(0, 40)}`);
  return TIPOS[tipo].render(objeto(conteudo, 'conteudo'));
}
