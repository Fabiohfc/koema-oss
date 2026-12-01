// Funções puras do botão "Publicar como artefato" (testadas em teste/artefatos_c1_ui_teste.mjs; só sintaxe apagável pelo Node).

/** HTML publicável de uma resposta: a própria resposta se começa por `<`, ou o PRIMEIRO bloco cercado ```html (com texto antes/depois). `null` = não é página. */
export function htmlDe(texto: string): string | null {
    const t = String(texto ?? '');
    if (t.trimStart().startsWith('<')) return t.trim() || null;
    const m = /```html[ \t]*\r?\n([\s\S]*?)```/i.exec(t);
    const h = m?.[1]?.trim();
    return h ? h : null;
}

/** Nome do artefato a partir do <title> do HTML (cai em um nome neutro). */
export const tituloDe = (html: string): string => (/<title[^>]*>([^<]{1,120})<\/title>/i.exec(html)?.[1] ?? '').trim() || 'Resposta da conversa';

/** Chave curta e estável (djb2) do HTML: guarda o vínculo "esta resposta = este artefato" quando a conversa remonta. */
export function chaveDe(html: string): string {
    let h = 5381;
    for (let i = 0; i < html.length; i++) h = ((h << 5) + h + html.charCodeAt(i)) | 0;
    return (h >>> 0).toString(36) + html.length.toString(36);
}

export interface Vinculo { id: string; versao: number; url: string }
interface Armazem { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void }
const chaveVinculo = (html: string) => `koema_pub:${chaveDe(html)}`;

/** Vínculo resposta→artefato guardado para ESTE html. O registro leva o próprio HTML: chave curta colidida (hash igual, texto diferente) não empresta o artefato de outra resposta. */
export function lerVinculo(st: Armazem, html: string): Vinculo | null {
    try {
        const r = JSON.parse(st.getItem(chaveVinculo(html)) || 'null');
        return r && r.html === html && typeof r.id === 'string' && typeof r.url === 'string' && Number.isInteger(r.versao) ? { id: r.id, versao: r.versao, url: r.url } : null;
    } catch { return null; }
}
export function gravarVinculo(st: Armazem, html: string, v: Vinculo): void { try { st.setItem(chaveVinculo(html), JSON.stringify({ html, ...v })); } catch { /* sem armazenamento: vale só nesta montagem */ } }
export function limparVinculo(st: Armazem, html: string): void { try { st.removeItem(chaveVinculo(html)); } catch { /* idem */ } }
