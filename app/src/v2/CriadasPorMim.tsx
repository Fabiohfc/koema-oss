// TIME-PORTATIL 1.1.4 (7.2): capacidades criadas pela pessoa (funções puras testadas em ambiente isolado). Ver, rodar o teste, remover.
// Indisponível (autoteste da partida falhou ou não é portátil): a ponte responde 503 com o motivo, mostrado aqui.
import { useEffect, useState } from 'react';
import { pega, manda, doisTempos, erroLegivel } from './api';
import { confirma } from './kit';

type Cap = { nome: string; descricao: string; versao: number; criada_em: string };

export default function CriadasPorMim() {
    const [caps, setCaps] = useState<Cap[] | null>(null), [erro, setErro] = useState(''), [aviso, setAviso] = useState(''), [codigo, setCodigo] = useState<{ nome: string; codigo: string } | null>(null);
    const ler = () => pega<{ capacidades: Cap[] }>('h/capacidades').then((r) => { setCaps(r.capacidades); setErro(''); }, (x) => setErro(erroLegivel(x)));
    useEffect(() => { void ler(); }, []);
    const ver = (nome: string) => pega<{ nome: string; codigo: string }>(`h/capacidades/codigo?nome=${encodeURIComponent(nome)}`).then(setCodigo, (x) => setErro(erroLegivel(x)));
    const testar = (nome: string) => manda<{ ok: boolean; motivo?: string }>('h/capacidades/testar', { nome }).then((r) => setAviso(`${nome}: teste ${r.ok ? 'passou' : `falhou${r.motivo ? ` (${r.motivo})` : ''}`}`), (x) => setErro(erroLegivel(x)));
    const remover = (nome: string) => doisTempos('h/capacidades/remover', { nome }, (resumo) => confirma({ titulo: 'Remover esta capacidade?', linhas: resumo.split('\n'), rotulo: 'Remover' }))
        .then((r) => { if (r) { setAviso(`${nome} removida`); void ler(); } }, (x) => setErro(erroLegivel(x)));
    if (erro) return <p className="k-meta" role="alert">{/404|n[ãa]o encontrad/i.test(erro) ? 'Disponível só na versão do time (modo portátil).' : erro}</p>;
    if (!caps) return <p className="k-meta">Carregando…</p>;
    if (!caps.length) return <p className="k-meta">Nenhuma ainda. Quando faltar uma ferramenta para um pedido, a Koema propõe criar uma e mostra o código antes de salvar.</p>;
    return <div className="space-y-2">
        {aviso && <p className="k-meta" role="status">{aviso}</p>}
        {codigo && <div className="k-card !py-2"><p className="k-label">{codigo.nome}</p><pre className="text-k-sm whitespace-pre-wrap break-words max-h-72 overflow-y-auto">{codigo.codigo}</pre></div>}
        {caps.map((c) => <div key={c.nome} className="k-card !py-2">
            <p className="text-koema-text font-semibold">{c.nome} <span className="k-meta">v{c.versao}</span></p>
            <p className="k-meta">{c.descricao}</p>
            <div className="flex gap-2 mt-1">
                <button type="button" className="k-btn k-btn-sm" onClick={() => void ver(c.nome)}>Ver código</button>
                <button type="button" className="k-btn k-btn-sm" onClick={() => void testar(c.nome)}>Rodar o teste</button>
                <button type="button" className="k-btn k-btn-sm" onClick={() => void remover(c.nome)}>Remover</button>
            </div>
        </div>)}
    </div>;
}
