// TIME-PORTATIL 1.1.4 (6.3): ao abrir, uma faixa com o que está pendente (retomada, aprovação, tarefa parada), um botão por conversa.
// Sem pendência, nada aparece. Lista e contagem vêm prontas da ponte (/api/k/o2/abertura, deduplicada por conversa).
import { useEffect, useState } from 'react';
import { pega } from './api';
import { garantePortatil } from './koema/portatil';

type Item = { conversa: string; titulo: string; tipo: 'retomada' | 'aprovacao' | 'tarefa_parada' };
const ROTULO: Record<Item['tipo'], string> = { retomada: 'retomando', aprovacao: 'espera sua aprovação', tarefa_parada: 'parada' };

export default function AberturaFaixa() {
    const [itens, setItens] = useState<Item[]>([]);
    useEffect(() => { // F4: relê depois da retomada da partida e quando a janela volta ao foco; só no portátil (a rota só existe lá)
        let vivo = true, seq = 0, t: ReturnType<typeof setTimeout> | undefined, ligado = false;
        const ler = () => { const meu = ++seq; void pega<{ itens: Item[] }>('o2/abertura').then((r) => { if (vivo && meu === seq) setItens(r.itens || []); }, () => { if (vivo && meu === seq) setItens([]); }); }; // F4 r6: resposta antiga não sobrescreve a nova
        garantePortatil(pega, (portatil) => { if (!vivo || !portatil) return; ligado = true; ler(); t = setTimeout(ler, 5000); window.addEventListener('focus', ler); });
        return () => { vivo = false; clearTimeout(t); if (ligado) window.removeEventListener('focus', ler); };
    }, []);
    if (!itens.length) return null;
    return <div role="status" data-abertura className="k-card !py-2 space-y-1">
        <p className="k-label">Ao abrir: {itens.length} {itens.length === 1 ? 'pendência' : 'pendências'}</p>
        {itens.map((i) => <a key={i.conversa} className="k-btn k-btn-sm mr-2" href={`#/conversa/${i.conversa}`}>{i.titulo.slice(0, 60)} · {ROTULO[i.tipo]}</a>)}
    </div>;
}
