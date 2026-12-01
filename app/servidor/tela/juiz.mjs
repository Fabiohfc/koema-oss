// Onda 19c (seção 12) · juiz de tela: compara o print de ANTES e o de DEPOIS de uma ação e diz se o efeito esperado apareceu.
// Heurística de diferença de pixels, sem modelo: % da área que mudou, a região que mudou e a detecção de "nada mudou".
// Tudo aqui é função pura (bytes ou pixels entram, veredito sai): os testes usam imagens sintéticas.
// shortcut: lê só PNG de 8 bits sem entrelaçamento (cinza, RGB, RGBA; é o que o koema-tela e o Chrome gravam); outro formato devolve
// null e a linha do tempo mostra "sem imagem para comparar". Trocar por um juiz com modelo de visão quando a heurística errar na prática.
import zlib from 'node:zlib';

const CANAIS = { 0: 1, 2: 3, 4: 2, 6: 4 };
/** PNG → { w, h, canais, px } (px = Buffer com `canais` bytes por pixel) ou null se não der para ler. */
export function lerPng(buf) {
  try {
    if (!Buffer.isBuffer(buf) || buf.length < 33 || !buf.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return null;
    let o = 8, w = 0, h = 0, canais = 0, fim = false; const idat = [];
    while (o + 8 <= buf.length) {
      const n = buf.readUInt32BE(o), tipo = buf.toString('latin1', o + 4, o + 8), dado = buf.subarray(o + 8, o + 8 + n);
      if (o + n + 12 > buf.length || (!w && tipo !== 'IHDR')) return null;
      if (tipo === 'IHDR') { if (w || n !== 13) return null; w = dado.readUInt32BE(0); h = dado.readUInt32BE(4); canais = CANAIS[dado[9]]; if (dado[8] !== 8 || !canais || dado[10] !== 0 || dado[11] !== 0 || dado[12] !== 0) return null; }
      else if (tipo === 'IDAT') idat.push(dado); else if (tipo === 'IEND') { fim = n === 0; break; }
      o += 12 + n;
    }
    if (!fim || !idat.length || !w || !h || w * h > 40e6) return null;
    const linha = w * canais, esperado = h * (linha + 1), cru = zlib.inflateSync(Buffer.concat(idat), { maxOutputLength: esperado });
    if (cru.length !== esperado) return null;
    const px = Buffer.alloc(h * linha);
    for (let y = 0; y < h; y++) {
      const f = cru[y * (linha + 1)], e = y * (linha + 1) + 1, d = y * linha;
      if (f > 4) return null;
      for (let i = 0; i < linha; i++) {
        const a = i >= canais ? px[d + i - canais] : 0, b = y ? px[d - linha + i] : 0, c = y && i >= canais ? px[d - linha + i - canais] : 0;
        let p = 0;
        if (f === 1) p = a; else if (f === 2) p = b; else if (f === 3) p = (a + b) >> 1;
        else if (f === 4) { const t = a + b - c, pa = Math.abs(t - a), pb = Math.abs(t - b), pc = Math.abs(t - c); p = pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
        px[d + i] = (cru[e + i] + p) & 255;
      }
    }
    return { w, h, canais, px };
  } catch { return null; }
}

const LIMIAR_PIXEL = 36;   // soma das diferenças de cor que conta como "este pixel mudou" (ruído de compressão e antisserrilhado ficam abaixo)
const MIN_PIXELS = 1200;   // menos que isto é o cursor do mouse piscando ou andando, não efeito de ação
const MIN_PCT = 0.05;
/** Diferença entre duas imagens já lidas: { pct, pixels, regiao: {x,y,w,h} | null, tamanho_mudou }. */
export function diferenca(a, b) {
  if (a.w !== b.w || a.h !== b.h) return { pct: 100, pixels: a.w * a.h, regiao: { x: 0, y: 0, w: b.w, h: b.h }, tamanho_mudou: true };
  const cor = (i) => (i.canais >= 3 ? 3 : 1);
  let n = 0, x0 = a.w, y0 = a.h, x1 = -1, y1 = -1;
  for (let y = 0; y < a.h; y++) for (let x = 0; x < a.w; x++) {
    const ia = (y * a.w + x) * a.canais, ib = (y * b.w + x) * b.canais;
    let d = 0;
    for (let c = 0; c < 3; c++) d += Math.abs(a.px[ia + (cor(a) === 3 ? c : 0)] - b.px[ib + (cor(b) === 3 ? c : 0)]);
    if (d > LIMIAR_PIXEL) { n++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  return { pct: Math.round((n / (a.w * a.h)) * 10000) / 100, pixels: n, regiao: n ? { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 } : null, tamanho_mudou: false };
}

const TEXTO = { ok: 'ok', nao_mudou: 'não mudou', fora: 'mudou fora do esperado' };
/** O veredito de UMA ação. `acao` = { ferramenta, args } como o koema-tela anota (tela_click, tela_type, tela_key, tela_scroll, tela_move).
 *  Esperado por ação: clique → a mudança toca a vizinhança do ponto clicado; digitar → mudança pequena (um campo, não a tela inteira);
 *  mover → quase nada muda; tecla e rolagem → qualquer mudança serve. */
export function julgar(antes, depois, acao = {}) {
  const d = diferenca(antes, depois), f = String(acao.ferramenta || ''), a = acao.args || {};
  const base = { pct: d.pct, regiao: d.regiao };
  const sai = (veredito, motivo) => ({ veredito, rotulo: TEXTO[veredito], motivo, ...base });
  if (d.tamanho_mudou) return sai('fora', 'o tamanho da tela mudou entre os dois prints');
  const mudou = d.pixels >= MIN_PIXELS && d.pct >= MIN_PCT;
  if (f === 'tela_move') return d.pct > 20 ? sai('fora', `mover o mouse mudou ${d.pct}% da tela`) : sai('ok', 'mover o mouse não deve mudar a tela');
  if (!mudou) return sai('nao_mudou', 'os dois prints são iguais (fora o cursor)');
  if (f === 'tela_click' && Number.isFinite(a.x) && Number.isFinite(a.y)) {
    const m = Math.round(Math.max(antes.w, antes.h) * 0.12), r = d.regiao; // vizinhança do clique: 12% do lado maior
    const toca = a.x + m >= r.x && a.x - m <= r.x + r.w && a.y + m >= r.y && a.y - m <= r.y + r.h;
    return toca ? sai('ok', `mudou ${d.pct}% da tela, junto do ponto clicado`) : sai('fora', `mudou ${d.pct}% da tela, longe do ponto clicado`);
  }
  if (f === 'tela_type') return d.pct > 60 ? sai('fora', `digitar mudou ${d.pct}% da tela (esperado: só um campo)`) : sai('ok', `mudou ${d.pct}% da tela`);
  return sai('ok', `mudou ${d.pct}% da tela`);
}
/** O mesmo, a partir dos bytes dos dois PNG. null = não deu para ler um deles. */
export function julgarPng(bufAntes, bufDepois, acao) {
  const a = lerPng(bufAntes), b = lerPng(bufDepois);
  return a && b ? julgar(a, b, acao) : null;
}
