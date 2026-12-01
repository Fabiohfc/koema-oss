// N4 · bloco de dobra (Notion: expandir e recolher, exibindo/escondendo os filhos). Título e conteúdo são da página e vão na revisão;
// aberto/fechado é só da tela e começa recolhido a cada abertura, como no alvo.
import { useState } from 'react';
import { ChevronRight } from 'lucide-react';

export type BlocoDobra = { blockId: string; tipo: 'dobra'; texto: string; corpo: string };

export default function BlocoDobraDocumento({ b, indice, editavel, mudar }: { b: BlocoDobra; indice: number; editavel: boolean; mudar: (novo: BlocoDobra) => void }) {
    const [aberta, setAberta] = useState(false), corpoId = `docs-dobra-${b.blockId}`;
    return <div className="docs-dobra" data-docs-dobra={aberta ? 'aberta' : 'fechada'}>
        <div className="docs-dobra-cabeca">
            <button type="button" className="k-btn docs-dobra-botao" aria-expanded={aberta} aria-controls={corpoId}
                aria-label={(aberta ? 'Recolher dobra ' : 'Expandir dobra ') + indice} onClick={() => setAberta(!aberta)}>
                <ChevronRight size={15} aria-hidden="true" /></button>
            <input className="docs-texto" data-docs-dobra-titulo value={b.texto} readOnly={!editavel} placeholder="Título da dobra…"
                aria-label={'Título da dobra ' + indice} onChange={e => mudar({ ...b, texto: e.target.value.replace(/\n/g, ' ') })} />
        </div>
        <div id={corpoId} hidden={!aberta}>
            <textarea className="docs-texto" data-docs-dobra-corpo value={b.corpo} rows={3} readOnly={!editavel} placeholder="Conteúdo que aparece ao expandir…"
                aria-label={'Conteúdo da dobra ' + indice} onChange={e => mudar({ ...b, corpo: e.target.value })} />
        </div>
    </div>;
}
