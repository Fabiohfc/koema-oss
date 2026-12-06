// D1037 · Sessão remota pela Tailscale: escolhe uma máquina do próprio tailnet, roda uma tarefa com cartão e mostra o resultado.
// O servidor só abre com o aparelho online e caminho direto (relay recusa); a tela só mostra o que ele devolve.
import { useState } from 'react';
import { useRota, doisTempos, erroLegivel } from './api';
import { Chip, avisa, confirma } from './kit';

interface Host { nome: string; ip: string; achado: boolean; nome_ts?: string; online: boolean; direto: boolean; caminho: string | null }
interface Feita { em: string; host: string; caminho: string; comando: string; ok: boolean; codigo: number; ms: number; saida: string; erro?: string }
interface Situacao { tailscale: boolean; eu: string | null; hosts: Host[]; ultimas: Feita[] }

export default function SessaoRemota() {
    const sit = useRota<Situacao>('remoto/situacao', 15_000);
    const [host, setHost] = useState(''), [comando, setComando] = useState(''), [indo, setIndo] = useState(false), [res, setRes] = useState<Feita | null>(null);
    const s = sit.dado, h = s?.hosts.find((x) => x.nome === (host || s?.hosts[0]?.nome));
    const rodar = async () => {
        if (!h || !comando.trim()) return;
        setIndo(true);
        try {
            const d = await doisTempos<Feita>('remoto/rodar', { host: h.nome, comando: comando.trim() }, (resumo) => confirma({ titulo: `Rodar em ${h.nome}?`, linhas: resumo.split('\n'), rotulo: 'Rodar', perigo: true }));
            if (d) { setRes(d); sit.denovo(); }
        } catch (e) { avisa(erroLegivel(e), true); } finally { setIndo(false); }
    };
    const campo = 'h-8 px-2 rounded-k-sm bg-koema-line/[0.07] text-k-sm text-koema-text';
    return <details className="k-card shrink-0 p-3 text-k-sm" data-sessao-remota>
        <summary className="cursor-pointer font-medium text-koema-text">Sessão remota (Tailscale)</summary>
        {!s ? <p className="k-meta mt-2">Consultando a Tailscale…</p> : <div className="mt-2 space-y-2">
            <p className="k-meta">Roda uma tarefa numa máquina sua pela Tailscale, por ssh. Só abre com o aparelho online e caminho direto: por relay (servidor da Tailscale) recusa. {s.tailscale ? `Esta máquina: ${s.eu}.` : 'A Tailscale não respondeu nesta máquina.'}</p>
            {s.hosts.length === 0 ? <p className="k-meta">Nenhuma máquina do ~/.ssh/config com IP da Tailscale.</p> : <>
                <div className="flex flex-wrap items-end gap-2">
                    <label className="text-koema-muted">Máquina
                        <select aria-label="Máquina remota" className={`${campo} ml-2`} value={h?.nome} onChange={(e) => setHost(e.target.value)}>{s.hosts.map((x) => <option key={x.nome} value={x.nome}>{x.nome} · {x.ip}</option>)}</select></label>
                    {h && (!h.online ? <Chip tom="neutro">fora do ar</Chip> : h.direto ? <Chip tom="verde" ponto>online · direto {h.caminho}</Chip> : <Chip tom="ambar">só por relay ({h.caminho}): não abre</Chip>)}
                </div>
                <div className="flex flex-wrap items-end gap-2">
                    <input aria-label="Tarefa remota" className={`${campo} flex-1 min-w-[220px]`} value={comando} onChange={(e) => setComando(e.target.value)} placeholder="ex.: hostname" onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void rodar(); } }} />
                    <button className="k-btn k-btn-sm k-btn-primary" disabled={indo || !comando.trim() || !h?.online || !h?.direto} onClick={() => void rodar()}>{indo ? 'Rodando…' : 'Rodar'}</button>
                </div>
            </>}
            {res && <div className="rounded-k-sm bg-koema-line/[0.05] p-2" data-resultado-remoto>
                <p className="k-meta">{res.host} · {res.ok ? 'terminou' : `saiu com código ${res.codigo}`} em {(res.ms / 1000).toFixed(1).replace('.', ',')} s · caminho {res.caminho}</p>
                <pre className="mt-1 whitespace-pre-wrap break-all text-koema-text">{res.saida || res.erro || '(sem saída)'}</pre>
            </div>}
            {s.ultimas.length > 0 && <p className="k-meta">Últimas: {s.ultimas.map((u) => `${u.host} “${u.comando}” ${u.ok ? 'ok' : 'falhou'}`).join(' · ')}</p>}
        </div>}
    </details>;
}
