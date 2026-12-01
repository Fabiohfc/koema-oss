import type { ReactNode } from 'react';

// Subconjunto inline de leitura: três marcas simples na mesma linha.
// Nenhum trecho vira HTML, link, imagem ou alteração da revisão.
const padrao = /\\([\\*\x60])|(?<!\x60)\x60([^\x60\r\n]+)\x60(?!\x60)|(?<!\*)\*\*((?:\\[\\*\x60]|[^\\*\r\n])+)\*\*(?!\*)|(?<!\*)\*((?:\\[\\*\x60]|[^\\*\r\n])+)\*(?!\*)/g;
const desescapa = (texto: string) => texto.replace(/\\([\\*\x60])/g, '$1');
export function marcasDeLeitura(texto: string): ReactNode[] | null {
    const saida: ReactNode[] = [];
    let fim = 0;
    for (const m of texto.matchAll(padrao)) {
        const i = m.index!;
        if (i > fim) saida.push(texto.slice(fim, i));
        if (m[1]) saida.push(m[1]);
        else if (m[2]) saida.push(<code key={i}>{m[2]}</code>);
        else if (m[3]) saida.push(<strong key={i}>{desescapa(m[3])}</strong>);
        else if (m[4]) saida.push(<em key={i}>{desescapa(m[4])}</em>);
        fim = i + m[0].length;
    }
    if (!fim) return null;
    if (fim < texto.length) saida.push(texto.slice(fim));
    return saida;
}
