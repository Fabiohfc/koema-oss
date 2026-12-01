// Onda 19b · prévia na tela Arquivos: imagem (png, jpg, gif, webp), CSV em tabela e PDF.
// PDF: a política de conteúdo do app (frame-ancestors 'none', sem frame-src) não deixa embutir o leitor do navegador dentro da tela, e essa
// política não foi afrouxada. O PDF abre no leitor embutido do navegador em OUTRA aba (sem dependência nova). No app de mesa (Electron) a
// janela nova é recusada por política (electron/main.ts, setWindowOpenHandler): lá o PDF fica sem prévia até haver decisão sobre isso.
import { useEffect, useState } from 'react';
import { pega, bytes, erroLegivel } from '../api';
import { Vazio, avisa } from '../kit';
import { csv } from './logica';

interface Bruto { tipo: string; tamanho: number; base64: string }
const urlDe = (b: Bruto) => URL.createObjectURL(new Blob([Uint8Array.from(atob(b.base64), (c) => c.charCodeAt(0))], { type: b.tipo }));
const rota = (raiz: string, caminho: string) => `arquivo/bruto?raiz=${encodeURIComponent(raiz)}&caminho=${encodeURIComponent(caminho)}`;

export function PreviaImagem({ raiz, caminho }: { raiz: string; caminho: string }) {
    const [e, setE] = useState<{ url?: string; erro?: string }>({});
    useEffect(() => {
        let vale = true, url = '';
        setE({});
        pega<Bruto>(rota(raiz, caminho)).then((b) => { if (!vale) return; url = urlDe(b); setE({ url }); }, (x) => { if (vale) setE({ erro: erroLegivel(x) }); });
        return () => { vale = false; if (url) URL.revokeObjectURL(url); };
    }, [raiz, caminho]);
    if (e.erro) return <Vazio erro titulo="Não deu para mostrar a imagem" sub={e.erro} />;
    if (!e.url) return <Vazio titulo="Abrindo a imagem…" />;
    return <div data-previa="imagem" className="flex-1 min-h-0 overflow-auto p-4 flex items-start justify-center"><img src={e.url} alt={caminho.split('/').at(-1)} className="max-w-full h-auto rounded-k-md border border-koema-line/10" /></div>;
}

export function PreviaPdf({ raiz, caminho, tamanho }: { raiz: string; caminho: string; tamanho: number }) {
    const [abrindo, setAbrindo] = useState(false);
    const abre = async () => {
        setAbrindo(true);
        // a aba nasce no clique (senão o navegador bloqueia como pop-up) e recebe o PDF quando os bytes chegam
        const aba = window.open('', '_blank');
        // No app de mesa a janela nova é recusada por política (só endereço https sai, para o navegador): lá o PDF não tem prévia, e a tela diz.
        if (!aba) { setAbrindo(false); return avisa('Aqui não dá para abrir aba nova (o app de mesa não abre janelas; no navegador, libere pop-ups deste endereço): o PDF fica sem prévia.', true); }
        try { const b = await pega<Bruto>(rota(raiz, caminho)); const url = urlDe(b); aba.location.href = url; window.setTimeout(() => URL.revokeObjectURL(url), 60_000); }
        catch (x) { aba?.close(); avisa(`Não deu para abrir o PDF: ${erroLegivel(x)}.`, true); }
        setAbrindo(false);
    };
    return <div data-previa="pdf" className="flex-1 flex items-center justify-center"><Vazio titulo="Documento PDF" sub={`${bytes(tamanho)}. Abre no leitor de PDF do navegador, em outra aba.`}
        acao={<button className="k-btn k-btn-primary" disabled={abrindo} onClick={() => void abre()}>{abrindo ? 'Abrindo…' : 'Abrir o PDF'}</button>} /></div>;
}

export function PreviaCsv({ texto }: { texto: string }) {
    const { linhas, cortado } = csv(texto), [cab, ...resto] = linhas;
    if (!cab) return <Vazio titulo="Planilha vazia" />;
    return <div data-previa="csv" className="flex-1 min-h-0 overflow-auto">
        <table className="min-w-full border-collapse text-k-sm">
            <thead className="sticky top-0 bg-koema-surface"><tr>{cab.map((c, i) => <th key={i} scope="col" className="px-3 py-2 text-left font-semibold text-koema-text border-b border-koema-line/15 whitespace-nowrap">{c}</th>)}</tr></thead>
            <tbody>{resto.map((l, i) => <tr key={i} className="k-rowline">{cab.map((_, j) => <td key={j} className="px-3 py-1.5 text-koema-text align-top whitespace-nowrap max-w-[320px] truncate" title={l[j]}>{l[j] ?? ''}</td>)}</tr>)}</tbody>
        </table>
        <p className="k-meta px-3 py-2">{resto.length} {resto.length === 1 ? 'linha' : 'linhas'} · {cab.length} {cab.length === 1 ? 'coluna' : 'colunas'}{cortado ? ' · mostrando só o começo' : ''}</p>
    </div>;
}
