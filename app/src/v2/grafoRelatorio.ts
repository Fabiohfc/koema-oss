import { projetarCapturaGrafo } from './grafoCaptura.ts';
import type { ArestaGrafo, NoGrafo, ProjecaoGrafo } from './grafoCaptura.ts';

const maxBytes = 2 * 1024 * 1024;
const entidades: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const html = (s: string) => s.replace(/[&<>"']/g, c => entidades[c]);
function codigo(s: string) {
    const comprimento = Math.max(0, ...Array.from(s.matchAll(/`+/g), x => x[0].length));
    const cerca = '`'.repeat(comprimento + 1);
    return cerca + ' ' + s + ' ' + cerca;
}

export function gerarRelatorioGrafo(projecao: ProjecaoGrafo, formato: 'md' | 'html'): Blob {
    const g = projetarCapturaGrafo(projecao);
    const nos = new Map<string, { no: NoGrafo; entradas: ArestaGrafo[]; saidas: ArestaGrafo[] }>(
        g.nos.map(no => [no.arquivo, { no, entradas: [], saidas: [] }]),
    );
    for (const a of g.arestas) {
        nos.get(a.origem)?.saidas.push(a);
        nos.get(a.destino)?.entradas.push(a);
    }
    const resumo = `${g.arquivos} arquivos lidos · ${g.arestas.length} relações${g.parcial ? ' · leitura parcial' : ''}`;
    const secoes = [...nos.values()];
    let texto: string;
    if (formato === 'md') {
        const lista = (as: ArestaGrafo[], entrada: boolean) =>
            as.map(a => `- ${a.tipo} · ${codigo(entrada ? a.origem : a.destino)} · linha ${a.linha}`).join('\n') || '- Nenhuma';
        texto = [
            '# Relatório do grafo', `Commit ${codigo(g.commit)}`, resumo,
            ...secoes.map(({ no, entradas, saidas }) => [
                `## ${codigo(no.arquivo)}`, 'Entradas', lista(entradas, true), 'Saídas', lista(saidas, false),
            ].join('\n\n')),
        ].join('\n\n') + '\n';
    } else {
        const link = (no: NoGrafo) => `<a href="#n-${no.id}">${html(no.arquivo)}</a>`;
        const lista = (nome: string, as: ArestaGrafo[], entrada: boolean) =>
            `<h3>${nome}</h3><ul aria-label="${nome}">${as.map(a => {
                const vizinho = nos.get(entrada ? a.origem : a.destino)?.no;
                if (!vizinho) throw new Error('Relação não reconhecida.');
                return `<li>${a.tipo} · ${link(vizinho)} · linha ${a.linha}</li>`;
            }).join('') || '<li>Nenhuma</li>'}</ul>`;
        texto = [
            '<!doctype html><html lang="pt-BR"><meta charset="utf-8">',
            `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">`,
            '<meta name="viewport" content="width=device-width, initial-scale=1"><title>Relatório do grafo</title>',
            '<style>body{font:1rem/1.55 system-ui,sans-serif;max-width:70rem;margin:auto;padding:1rem}section{padding:1rem;border-top:1px solid #aaa;overflow-wrap:anywhere}section:target{outline:2px solid currentColor}</style>',
            `<header><h1>Relatório do grafo</h1><p>Commit <code>${g.commit}</code></p><p>${resumo}</p></header>`,
            `<nav aria-label="Arquivos"><h2>Arquivos</h2><ul>${secoes.map(({ no }) => `<li>${link(no)}</li>`).join('') || '<li>Nenhum nó nesta captura</li>'}</ul></nav><main>`,
            ...secoes.map(({ no, entradas, saidas }) => `<section id="n-${no.id}"><h2>${html(no.arquivo)}</h2>${lista('Entradas', entradas, true)}${lista('Saídas', saidas, false)}</section>`),
            '</main></html>',
        ].join('\n');
    }
    const blob = new Blob([texto], { type: formato === 'md' ? 'text/markdown;charset=utf-8' : 'text/html;charset=utf-8' });
    if (blob.size > maxBytes) throw new Error('O relatório excede 2 MiB.');
    return blob;
}
