import { useCallback, useEffect, useState } from 'react';
import { pega, manda, doisTempos, erroLegivel } from '../api';
import { confirma } from '../kit';
import type { FonteMemoria } from './api';

interface Varredura {
    status: string; completa: boolean; entradas: number; diretorios: number; inacessiveis: number; ignorados: number;
    pendentes: number; fontes: FonteMemoria[]; motivo?: string;
    raizesDisponiveis: { id: string; caminho: string }[];
}

export default function BuscaMemoriasComputador({ aoEncontrar }: { aoEncontrar: (fontes: FonteMemoria[]) => void }) {
    const [estado, setEstado] = useState<Varredura | null>(null);
    const [selecionadas, setSelecionadas] = useState<string[] | null>(null);
    const [erro, setErro] = useState(''), [ocupado, setOcupado] = useState(false);
    const atualizar = useCallback(async () => {
        try {
            const atual = await pega<Varredura>('h/memoria-fontes/varredura');
            setEstado(atual); aoEncontrar(atual.fontes); setErro('');
        } catch (falha) { setErro(erroLegivel(falha)); }
    }, [aoEncontrar]);
    useEffect(() => { void atualizar(); }, [atualizar]);
    useEffect(() => {
        if (estado?.status !== 'andando') return;
        const timer = window.setInterval(() => { void atualizar(); }, 1500);
        return () => window.clearInterval(timer);
    }, [estado?.status, atualizar]);
    const iniciar = async (retomar = false) => {
        setOcupado(true); setErro('');
        try {
            const resultado = await doisTempos('h/memoria-fontes/varrer', {
                raizes: selecionadas ?? estado?.raizesDisponiveis.map(raiz => raiz.id), retomar,
            }, resumo => confirma({ titulo: retomar ? 'Retomar a busca?' : 'Procurar memórias neste computador?', linhas: resumo.split('\n'), rotulo: 'Procurar' }));
            if (resultado) await atualizar();
        } catch (falha) { setErro(erroLegivel(falha)); } finally { setOcupado(false); }
    };
    return <section className="k-card space-y-3" aria-label="Busca de memórias no computador">
        <p className="font-semibold text-koema-text">Procurar além das pastas conhecidas</p>
        <p className="k-meta">Posso procurar memórias, instruções de projetos e registros de agentes nas unidades acessíveis deste computador. Primeiro localizo os arquivos; você escolhe o que importar. Credenciais e perfis de navegador ficam de fora.</p>
        {estado && <details><summary className="k-meta cursor-pointer">Locais da busca</summary>
            <div className="space-y-2 mt-2">{estado.raizesDisponiveis.map(raiz => <label key={raiz.id} className="flex gap-2 text-k-sm break-all">
                <input type="checkbox" disabled={ocupado || estado.status === 'andando'} checked={(selecionadas ?? estado.raizesDisponiveis.map(item => item.id)).includes(raiz.id)}
                    onChange={evento => setSelecionadas(anteriores => {
                        const ids = anteriores ?? estado.raizesDisponiveis.map(item => item.id);
                        return evento.target.checked ? [...ids, raiz.id] : ids.filter(id => id !== raiz.id);
                    })} />{raiz.caminho}
            </label>)}</div>
        </details>}
        {estado?.status === 'andando' ? <>
            <p className="k-meta" role="status">Procurando: {estado.diretorios} pastas examinadas, {estado.fontes.length} fontes encontradas. A busca continua mesmo se você mudar de tela.</p>
            <button className="k-btn" onClick={() => { void manda('h/memoria-fontes/parar-varredura', {}).then(atualizar, falha => setErro(erroLegivel(falha))); }}>Interromper busca</button>
        </> : <div className="flex flex-wrap gap-2">
            <button className="k-btn" disabled={ocupado || !estado || selecionadas?.length === 0} onClick={() => { void iniciar(); }}>{ocupado ? 'Preparando…' : 'Procurar no computador'}</button>
            {!!estado?.pendentes && <button className="k-btn" disabled={ocupado} onClick={() => { void iniciar(true); }}>Continuar busca pendente</button>}
        </div>}
        {estado?.motivo && <p className="k-meta" role="status">{estado.motivo}</p>}
        {!!estado?.inacessiveis && <p className="k-meta">{estado.inacessiveis} locais não puderam ser lidos. A busca não cobre esses locais.</p>}
        {erro && <p role="alert" className="text-koema-danger text-k-sm">{erro}</p>}
    </section>;
}
