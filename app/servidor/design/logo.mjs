// Onda 26e · Logo do Deck: PNG/JPG do computador da pessoa, uma por deck, em todas as lâminas (prévia e exportação).
// Confere pelo CONTEÚDO (assinatura de bytes), nunca pela extensão. SVG é recusado com motivo (pode carregar código).
// Mesmo teto de servidor/criar/criar.mjs (LIMITES.logo = 200e3) para ficar consistente com o logo do sistema de design.
export const MAX_LOGO_BYTES = 200e3;
export const CANTOS_LOGO = Object.freeze(['sup-esq', 'sup-dir', 'inf-esq', 'inf-dir']);
// Largura em unidades do quadro (1920 × 1080); a altura vem da proporção real da imagem (não esmaga o logo).
export const TAMANHOS_LOGO = Object.freeze({ pequeno: 160, medio: 260 });
const MARGEM = 48;
const QUADRO = { largura: 1920, altura: 1080 };

/** Lê a assinatura (primeiros bytes) e, para PNG/JPEG, a largura/altura reais. Nunca confia na extensão do arquivo. */
export function sniffarImagem(buf) {
  try {
    if (buf.length >= 24 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 && buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a) {
      if (buf.toString('ascii', 12, 16) !== 'IHDR') return { ok: false, motivo: 'PNG inválido: não achei o bloco IHDR' };
      return { ok: true, mime: 'image/png', ext: 'png', largura: buf.readUInt32BE(16), altura: buf.readUInt32BE(20) };
    }
    if (buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
      let p = 2;
      while (p + 4 <= buf.length) {
        if (buf[p] !== 0xff) { p++; continue; }
        const marcador = buf[p + 1];
        if (marcador === 0xff) { p++; continue; } // byte de preenchimento
        if (marcador === 0xd8 || marcador === 0xd9 || (marcador >= 0xd0 && marcador <= 0xd7)) { p += 2; continue; }
        const tam = buf.readUInt16BE(p + 2);
        const ehSOF = marcador >= 0xc0 && marcador <= 0xcf && marcador !== 0xc4 && marcador !== 0xc8 && marcador !== 0xcc;
        if (ehSOF) { if (p + 9 > buf.length) break; return { ok: true, mime: 'image/jpeg', ext: 'jpg', altura: buf.readUInt16BE(p + 5), largura: buf.readUInt16BE(p + 7) }; }
        p += 2 + tam;
      }
      return { ok: false, motivo: 'JPEG inválido: não achei as dimensões' };
    }
    const inicio = buf.subarray(0, 256).toString('utf8').replace(/^﻿/, '').trimStart().toLowerCase();
    if (inicio.startsWith('<?xml') || inicio.startsWith('<svg')) return { ok: false, motivo: 'SVG não é aceito, por segurança (pode conter código); envie PNG ou JPG' };
    return { ok: false, motivo: 'tipo de arquivo não reconhecido pelo conteúdo; envie PNG ou JPG' };
  } catch { return { ok: false, motivo: 'arquivo de imagem corrompido ou incompleto' }; }
}

/** Caixa [x, y, largura, altura] do logo em unidades do quadro, dado o canto, o tamanho (pequeno/médio) e a proporção real da imagem. */
export function caixaLogo({ canto, tamanho, aspecto }) {
  const largura = TAMANHOS_LOGO[tamanho] || TAMANHOS_LOGO.pequeno;
  const altura = largura / (Number.isFinite(aspecto) && aspecto > 0 ? aspecto : 1);
  const x = canto === 'sup-esq' || canto === 'inf-esq' ? MARGEM : QUADRO.largura - MARGEM - largura;
  const y = canto === 'sup-esq' || canto === 'sup-dir' ? MARGEM : QUADRO.altura - MARGEM - altura;
  return [x, y, largura, altura];
}
