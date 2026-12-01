import { useState } from 'react';
import { ExternalLink, UploadCloud } from 'lucide-react';
import { comToken } from '../api';
import { cliente } from './cliente';
import { mensagemErro } from './modelo';
import { gravarVinculo, lerVinculo, limparVinculo, tituloDe } from './publicarHtml';
import type { Vinculo } from './publicarHtml';

const api = cliente(comToken);

/** Botão da conversa: publica o HTML da resposta como artefato com URL local ESTÁVEL; clicar de novo republica no MESMO endereço (nova versão). */
export function PublicarArtefato({ html }: { html: string }) {
    // O vínculo resposta→artefato sobrevive à remontagem da conversa (sessionStorage; o registro leva o HTML para não confundir respostas): publicar de novo versiona no MESMO endereço.
    const [pub, setPubEstado] = useState<Vinculo | null>(() => lerVinculo(window.sessionStorage, html));
    const setPub = (v: Vinculo | null) => { setPubEstado(v); if (v) gravarVinculo(window.sessionStorage, html, v); else limparVinculo(window.sessionStorage, html); };
    const [ocupado, setOcupado] = useState(false);
    const [erro, setErro] = useState('');
    const publicar = async () => {
        setOcupado(true); setErro('');
        const enviar = (id?: string) => api.enviar<{ id: string; versao: number; url_estavel: string }>('d/artefatos/publicar', { ...(id ? { id } : { nome: tituloDe(html) }), html });
        try {
            let r;
            try { r = await enviar(pub?.id); }
            catch (e) { // o artefato foi apagado na galeria: solta o vínculo e publica como novo, em vez de insistir num id que não existe mais
                if (pub && /não existe/i.test(mensagemErro(e))) { setPub(null); r = await enviar(); } else throw e;
            }
            setPub({ id: r.id, versao: r.versao, url: r.url_estavel });
        } catch (e) { setErro(mensagemErro(e)); } finally { setOcupado(false); }
    };
    return <span data-publicar-artefato className="inline-flex flex-wrap items-center gap-x-3 gap-y-1">
        <button type="button" className="k-btn k-btn-sm" disabled={ocupado} title="Publicar esta página com endereço local estável" onClick={() => void publicar()}><UploadCloud size={13} />{pub ? 'Republicar (nova versão)' : 'Publicar como artefato'}</button>
        {pub && <>
            <span data-publicado>v{pub.versao}</span>
            <a data-url-estavel className="underline inline-flex items-center gap-1" href={pub.url} target="_blank" rel="noopener noreferrer"><ExternalLink size={13} />Link estável</a>
            <a className="underline" href={`#/criar/artefato/${encodeURIComponent(pub.id)}`}>Meus artefatos</a>
        </>}
        {erro && <span role="alert" className="criar-erro">{erro}</span>}
    </span>;
}
