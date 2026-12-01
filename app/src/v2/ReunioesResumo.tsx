import { createElement, useMemo } from 'react';
import type { ReactNode } from 'react';
import { linkSeguro } from './ReunioesLogica';

// O original conserva listas, ênfase, tabelas e referências sem executar HTML do serviço.
export default function ReunioesResumo({ html }: { html: string }) {
    const conteudo = useMemo(() => {
        const doc = new DOMParser().parseFromString(html, 'text/html');
        function renderiza(no: Node, chave: number): ReactNode {
            if (no.nodeType === Node.TEXT_NODE) return no.textContent;
            if (!(no instanceof Element)) return null;
            const tag = no.tagName.toLowerCase();
            if (['script', 'style', 'iframe', 'object', 'embed', 'form', 'input', 'button'].includes(tag)) return null;
            const filhos = Array.from(no.childNodes).map(renderiza);
            if (tag === 'a') {
                const href = linkSeguro(no.getAttribute('href') || '');
                return href ? <a key={chave} href={href} target="_blank" rel="noopener noreferrer">{filhos}</a> : <span key={chave}>{filhos}</span>;
            }
            if (tag === 'img') {
                const src = no.getAttribute('src') || '';
                return /^https?:\/\//i.test(src) && linkSeguro(src) ? <img key={chave} src={src} alt={no.getAttribute('alt') || 'Imagem do resumo'} loading="lazy" /> : null;
            }
            const permitido = /^(p|div|ul|ol|li|strong|b|em|i|u|s|blockquote|pre|code|table|thead|tbody|tfoot|tr|th|td|br|hr)$/.test(tag);
            if (tag === 'br' || tag === 'hr') return createElement(tag, { key: chave });
            if (/^h[1-6]$/.test(tag)) return <h3 key={chave}>{filhos}</h3>;
            return createElement(permitido ? tag : 'span', { key: chave }, filhos);
        }
        return Array.from(doc.body.childNodes).map(renderiza);
    }, [html]);
    return <div className="reuniao-original">{conteudo}</div>;
}
