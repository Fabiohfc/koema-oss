import { useEffect, useRef, useState } from 'react';
import { erroLegivel, pega } from './api';

interface Medicao {
    atual: boolean;
    captura: string;
    head: string;
    parcial: boolean;
    arquivos: { adicionados: number; alterados: number; removidos: number };
    distancia: { soNaCaptura: number; soNoHead: number } | null;
}

export default function AtualidadeGrafo({ repo, indice, commit }: { repo: string; indice: string; commit: string }) {
    const [medicao, mostrar] = useState<Medicao | null>(null);
    const [erro, mostrarErro] = useState('');
    const [ocupado, setOcupado] = useState(false);
    const versao = useRef(0);
    useEffect(() => () => { ++versao.current; }, [indice, repo]);
    const medir = async () => {
        const pedido = ++versao.current;
        setOcupado(true);
        mostrar(null);
        mostrarErro('');
        try {
            const q = new URLSearchParams({ repositorio: repo, indice });
            const nova = await pega<Medicao>(`git/grafo/atualidade?${q}`);
            if (pedido !== versao.current) return;
            if (nova.captura !== commit) throw new Error('A medição não corresponde a esta captura.');
            mostrar(nova);
        } catch (e) {
            if (pedido === versao.current) mostrarErro(erroLegivel(e));
        } finally {
            if (pedido === versao.current) setOcupado(false);
        }
    };
    return <div className="k-card space-y-2 p-3">
        <button className="k-btn k-btn-sm" type="button" onClick={() => void medir()} disabled={ocupado}>Conferir atualidade</button>
        {ocupado && <p role="status" className="k-meta">Comparando as revisões locais…</p>}
        {erro && <p role="alert" className="text-k-sm text-koema-warn">{erro}</p>}
        {medicao && <div role="status" className="k-meta">
            <p className="font-semibold">{medicao.atual ? 'Atualizado na verificação' : 'Desatualizado na verificação'}</p>
            <p>Captura <code title={medicao.captura}>{medicao.captura.slice(0, 12)}</code> · HEAD <code title={medicao.head}>{medicao.head.slice(0, 12)}</code></p>
            <p>{medicao.arquivos.adicionados} adicionados · {medicao.arquivos.alterados} alterados · {medicao.arquivos.removidos} removidos
                {medicao.parcial && ' · comparação parcial no recorte'}</p>
            <p>{medicao.distancia ? `${medicao.distancia.soNaCaptura} commits só na captura · ${medicao.distancia.soNoHead} só no HEAD` : 'Distância de commits indisponível'}</p>
        </div>}
    </div>;
}
