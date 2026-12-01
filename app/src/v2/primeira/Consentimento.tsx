import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { pega, manda, erroLegivel } from '../api';
import { useLoja, sessaoGarantida } from '../conversas';
import Avatar from '../agentes/Avatar';
import type { EstadoPrimeira } from './api';

/** O motor escolhido pode ser de fora, mas a escolha vale para cada conversa, nunca para todos os casos futuros. */
export default function Consentimento({ estado, children }: { estado: EstadoPrimeira | null; children: ReactNode }) {
    const { id } = useLoja(), [liberada, setLiberada] = useState<string | null>(null), [erro, setErro] = useState(''), [ocupada, setOcupada] = useState(false);
    const externo = estado?.concluida && estado.motor && !estado.motor.local;
    useEffect(() => {
        if (!externo || !id) return;
        let atual = true;
        pega<{ precisa: boolean }>(`o2/primeira/consentimento?sessao=${encodeURIComponent(id)}`).then((r) => { if (atual && !r.precisa) setLiberada(id); }, () => {});
        return () => { atual = false; };
    }, [id, externo]);
    if (!externo || (id && liberada === id)) return children;
    const aceitar = async () => {
        setOcupada(true); setErro('');
        try { const sessao = await sessaoGarantida(); if (!sessao) throw new Error('Não consegui abrir a conversa. Tente de novo.'); await manda('o2/primeira/consentir', { sessao, aceito: true }); setLiberada(sessao); }
        catch (e) { setErro(erroLegivel(e)); } finally { setOcupada(false); }
    };
    return <section className="k-coluna-central py-8 space-y-4" aria-label="Escolha do motor nesta conversa">
        <div className="flex gap-3 items-start"><span className="shrink-0"><Avatar id="koema" nome="Koema" tamanho={52} estado="esperando" /></span><div className="min-w-0"><h2 className="text-k-lg font-semibold">Usar {estado.motor?.nome} nesta conversa?</h2><p className="text-koema-muted mt-2">Este motor funciona fora do computador. As mensagens desta conversa serão enviadas a ele. A escolha vale só para esta conversa; conteúdo confidencial continua bloqueado.</p></div></div>
        <button className="k-btn k-btn-primary" disabled={ocupada} onClick={() => void aceitar()}>{ocupada ? 'Preparando…' : 'Usar nesta conversa'}</button>
        <a className="k-btn" href="#/config/contas">Escolher um motor local</a>
        {erro && <p role="alert" className="text-koema-danger">{erro}</p>}
    </section>;
}
