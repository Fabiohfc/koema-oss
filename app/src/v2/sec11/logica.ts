// Onda 19b · seção 11 (terminal, arquivos e código): a lógica pura das telas, sem React, para o teste importar direto.

export interface LinhaDif { t: ' ' | '-' | '+' | '…'; s: string }
export interface ParDif { e: string | null; d: string | null; pulo?: boolean }

/** Diferença unificada → pares lado a lado: o que saiu à esquerda, o que entrou à direita, na mesma linha quando é troca. */
export function ladoALado(linhas: LinhaDif[]): ParDif[] {
    const pares: ParDif[] = [];
    let sai: string[] = [], entra: string[] = [];
    const fecha = () => {
        for (let i = 0; i < Math.max(sai.length, entra.length); i++) pares.push({ e: sai[i] ?? null, d: entra[i] ?? null });
        sai = []; entra = [];
    };
    for (const l of linhas) {
        if (l.t === '-') sai.push(l.s);
        else if (l.t === '+') entra.push(l.s);
        else { fecha(); pares.push(l.t === '…' ? { e: null, d: null, pulo: true } : { e: l.s, d: l.s }); }
    }
    fecha();
    return pares;
}

export interface ItemGit { caminho: string; xy: string; preparado: boolean; pendente: boolean; novo: boolean }
export interface EstadoGit { ramo: string; ahead: number; behind: number; itens: ItemGit[] }

/** `git status --porcelain=v2 --branch`: ramo, à frente/atrás e cada arquivo com o que está preparado (índice) e o que está pendente (pasta). */
export function estadoGit(texto?: string | null): EstadoGit {
    const r: EstadoGit = { ramo: '—', ahead: 0, behind: 0, itens: [] };
    for (const l of (texto || '').split('\n')) {
        if (l.startsWith('# branch.head ')) r.ramo = l.slice(14).trim();
        else if (l.startsWith('# branch.ab ')) { const m = /\+([0-9]+)\s+-([0-9]+)/.exec(l); if (m) { r.ahead = Number(m[1]); r.behind = Number(m[2]); } }
        else if (l.startsWith('? ')) r.itens.push({ caminho: l.slice(2), xy: '??', preparado: false, pendente: true, novo: true });
        else if (/^[12u] /.test(l)) {
            // 1 = 8 campos e o caminho; 2 (renomeado) = 9 campos e "novo\tantigo"; u (conflito) = 10 campos e o caminho. O caminho pode ter espaço.
            const campos = l[0] === '1' ? 8 : l[0] === '2' ? 9 : 10, p = l.split(' '), xy = p[1] || '..';
            const caminho = p.slice(campos).join(' ').split('\t')[0];
            if (caminho) r.itens.push({ caminho, xy, preparado: xy[0] !== '.', pendente: xy[1] !== '.' || l[0] === 'u', novo: false });
        }
    }
    return r;
}

/** CSV simples (aspas duplas, vírgula ou ponto e vírgula, o que aparecer mais na 1ª linha). Devolve até `max` linhas. */
export function csv(texto: string, max = 200): { linhas: string[][]; cortado: boolean } {
    const primeira = texto.slice(0, texto.indexOf('\n') < 0 ? undefined : texto.indexOf('\n'));
    const sep = primeira.split('\t').length > Math.max(primeira.split(';').length, primeira.split(',').length) ? '\t' : primeira.split(';').length > primeira.split(',').length ? ';' : ',';
    const linhas: string[][] = [];
    let campo = '', linha: string[] = [], aspas = false;
    for (let i = 0; i < texto.length; i++) {
        const c = texto[i];
        if (aspas) { if (c === '"' && texto[i + 1] === '"') { campo += '"'; i++; } else if (c === '"') aspas = false; else campo += c; }
        else if (c === '"') aspas = true;
        else if (c === sep) { linha.push(campo); campo = ''; }
        else if (c === '\n') { linha.push(campo.replace(/\r$/, '')); linhas.push(linha); linha = []; campo = ''; if (linhas.length >= max) return { linhas, cortado: i + 1 < texto.length }; }
        else campo += c;
    }
    if (campo || linha.length) { linha.push(campo); linhas.push(linha); }
    return { linhas, cortado: false };
}

export const tipoPrevia = (nome: string): 'imagem' | 'pdf' | 'csv' | null =>
    (/\.(png|jpe?g|gif|webp)$/i.test(nome) ? 'imagem' : /\.pdf$/i.test(nome) ? 'pdf' : /\.(csv|tsv)$/i.test(nome) ? 'csv' : null);

/** O terminal que a Koema usou por último nesta conversa: o nome da sessão (prefixo do app) nas chamadas de terminal, da mais nova para a mais velha. */
export function sessaoDaKoema(chamadas: { nome: string | null; args?: unknown; resumo?: string }[]): string | null {
    for (const c of [...chamadas].reverse()) {
        if (c.nome !== 'terminal_enviar' && c.nome !== 'terminal_abrir') continue;
        const m = `${c.resumo || ''} ${JSON.stringify(c.args ?? '')}`.match(/\bkapp-[a-z0-9-]+\b/);
        if (m) return m[0];
    }
    return null;
}

/** Tamanho do painel acoplado, preso entre um mínimo e o que sobra para a conversa. */
export const prende = (px: number, total: number, min = 240, sobra = 320) => Math.round(Math.max(min, Math.min(px, Math.max(min, total - sobra))));
