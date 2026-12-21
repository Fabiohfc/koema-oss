// D1043 · Celular como hub, vista do computador: o celular guarda memórias e conversas; este computador é um destino de sincronização
// configurado sozinho (Tailscale + entrada local). Aqui dá para ver o que chegou, continuar uma conversa do celular e ver o endereço do app.
import { useCallback, useEffect, useState } from 'react';
import QRCode from 'react-qr-code';
import { pega, manda } from './api';
import { Vazio, Chip, avisa } from './kit';

interface Conversa { id: string; titulo: string; por: string; mensagens: number; ultima: string }
interface Estado {
    destino: string; registros: number; responde: boolean;
    rede: { rede: boolean; origem: string | null; serve: string | null; entrada: boolean; motivo: string | null };
    conversas: Conversa[]; memorias: { id: string; texto: string; por: string }[];
}
interface Msg { id: string; papel: string; texto: string; por: string; v: string }

export default function CelularHub() {
    const [e, setE] = useState<Estado | null>(null), [erro, setErro] = useState('');
    const [aberta, setAberta] = useState<string | null>(null), [msgs, setMsgs] = useState<Msg[]>([]), [texto, setTexto] = useState('');
    const le = useCallback(() => {
        pega<Estado>('hub/estado').then((d) => { setE(d); setErro(''); }, (x: Error) => setErro(x.message));
        if (aberta) pega<{ mensagens: Msg[] }>(`hub/conversa?id=${encodeURIComponent(aberta)}`).then((d) => setMsgs(d.mensagens), () => {});
    }, [aberta]);
    useEffect(() => { le(); const t = setInterval(le, 3000); return () => clearInterval(t); }, [le]);
    if (erro && !e) return <div className="k-card"><Vazio erro titulo="O hub do celular não respondeu" sub={erro} /></div>;
    if (!e) return null;
    const url = e.rede.origem ? `${e.rede.origem}/celular/` : null;
    const envia = () => { const t = texto.trim(); if (!t) return;
        manda<{ conversa: string }>('hub/escrever', { conversa: aberta, texto: t }).then((r) => { setTexto(''); setAberta(r.conversa); le(); }, (x: Error) => avisa(x.message, true)); };
    return <div className="space-y-3" data-celular-hub>
        <section className="k-card px-4 py-3 flex flex-wrap gap-4 items-start">
            <span className="min-w-0 flex-1 basis-[260px]">
                <span className="font-medium text-koema-text">Koema no celular</span>
                <span className="k-meta block">As memórias e conversas moram no celular; este computador ({e.destino}) é um destino de sincronização e responde as conversas.</span>
                <span className="k-meta block mt-1">{e.rede.rede && e.rede.entrada ? <>Abra no celular, com a Tailscale ligada: <b className="text-koema-text break-all">{url}</b>. Entra sozinho pelo seu login da Tailscale.</> : `Celular sem caminho até aqui: ${e.rede.motivo || 'entrada ainda subindo'}.`}</span>
                <span className="k-meta block mt-1">{e.conversas.length} conversas · {e.memorias.length} memórias · {e.registros} registros recebidos</span>
            </span>
            <Chip tom={e.rede.rede && e.rede.entrada ? 'verde' : 'ambar'}>{e.rede.rede && e.rede.entrada ? 'pronto' : 'sem caminho'}</Chip>
            {url && e.rede.entrada && <span className="bg-white p-2 rounded-k-md shrink-0"><QRCode value={url} size={96} level="L" aria-label="Código QR do app do celular" /></span>}
        </section>
        <div className="grid gap-3 grid-cols-[minmax(0,1fr)] lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] items-start">
            <section className="k-card px-4 py-3" aria-label="Conversas do hub">
                <h2 className="font-semibold text-koema-text mb-2">Conversas</h2>
                {e.conversas.length === 0 ? <p className="k-meta">Nenhuma conversa ainda. Escreva no celular ou aqui ao lado.</p>
                    : <ul className="space-y-1">{e.conversas.map((c) => <li key={c.id}><button onClick={() => { setAberta(c.id); setMsgs([]); }}
                        className={`w-full text-left px-2 py-1.5 rounded-k-md ${aberta === c.id ? 'bg-koema-line/10' : 'hover:bg-koema-line/[0.06]'}`}>
                        <span className="text-koema-text">{c.titulo}</span><span className="k-meta block truncate">{c.mensagens} mensagens · começou em {c.por} · {c.ultima}</span></button></li>)}</ul>}
                <h2 className="font-semibold text-koema-text mt-4 mb-2">Memórias do celular</h2>
                {e.memorias.length === 0 ? <p className="k-meta">Nenhuma memória sincronizada.</p>
                    : <ul className="space-y-1.5">{e.memorias.map((m) => <li key={m.id} className="text-k-sm text-koema-text">{m.texto}<span className="k-meta"> · {m.por}</span></li>)}</ul>}
            </section>
            <section className="k-card px-4 py-3" aria-label="Conversa aberta">
                <h2 className="font-semibold text-koema-text mb-2">{aberta ? 'Continuar daqui' : 'Nova conversa'}</h2>
                <ol className="space-y-2 max-h-[420px] overflow-y-auto mb-3">{msgs.map((m) => <li key={m.id} className={`text-k-sm whitespace-pre-wrap ${m.papel === 'user' ? 'text-koema-text' : 'text-koema-muted'}`}>
                    <b>{m.papel === 'user' ? 'Você' : 'Koema'}</b> <span className="k-meta">({m.por})</span>: {m.texto}</li>)}</ol>
                <textarea className="glass-input w-full" rows={2} value={texto} onChange={(x) => setTexto(x.target.value)} placeholder="Escreva; a conversa vai para o celular" />
                <div className="flex gap-2 mt-2"><button className="k-btn" onClick={envia}>Enviar</button>{aberta && <button className="k-btn k-btn-ghost" onClick={() => { setAberta(null); setMsgs([]); }}>Nova</button>}</div>
            </section>
        </div>
    </div>;
}
