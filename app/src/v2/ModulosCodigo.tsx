import { useEffect, useRef, useState } from 'react';
import { montaQuadro } from '../../servidor/modulos/hospedeiro.js';
import { useRota, manda, doisTempos, erroLegivel } from './api';
import { avisa, confirma } from './kit';

type Modulo = { nome: string; versao: string; entrada: string; titulo: string; ligado?: boolean; faixa?: string; defeito?: string; rede?: string[]; rede_aprovada?: string[] };
type Pedido = { id: string; pedido: string; estado: string; motivo?: string; plano?: { texto: string }; proposta?: { texto: string; sha: string } };
const ESTADOS: Record<string, string> = { novo: 'Pedido recebido', espec_pronta: 'Descrição pronta', plano_proposto: 'Confira o plano', construindo: 'Criando a tela', checando: 'Conferindo os arquivos', auditando: 'Revendo os riscos', proposto: 'Confira a proposta', instalado: 'Instalado', cancelado: 'Cancelado', recusado: 'Recusado', plano_recusado: 'Plano recusado', parado: 'Parou: precisa de revisão', desfeito: 'Instalação desfeita' };
const confirmar = (resumo: string) => confirma({ titulo: 'Conferir esta mudança', linhas: resumo.split('\n'), rotulo: 'Confirmar', perigo: true });
function Vista({ modulo }: { modulo: Modulo }) {
    const alvo = useRef<HTMLDivElement>(null);
    useEffect(() => { if (!alvo.current) return; const v = montaQuadro(alvo.current, modulo); return () => v.desmonta(); }, [modulo]);
    return <div ref={alvo} className="rounded-k-sm border border-koema-line/15 overflow-hidden" />;
}
export default function ModulosCodigo() {
    const lista = useRota<{ modulos: Modulo[] }>('modulos', 5000), forja = useRota<{ pedidos: Pedido[] }>('forja', 3000);
    const [aberto, setAberto] = useState<Modulo | null>(null), [pedido, setPedido] = useState(''), [erro, setErro] = useState(''), [ocupado, setOcupado] = useState(false);
    const age = async (fn: () => Promise<void>) => { setOcupado(true); setErro(''); try { await fn(); lista.denovo(); forja.denovo(); } catch (e) { setErro(erroLegivel(e)); } finally { setOcupado(false); } };
    return <section aria-label="Módulos com tela própria" className="space-y-3">
        <h3 className="k-label">Telas que você acrescenta</h3>
        {!window.koemaModulos && <p>Módulos com código só abrem no app Koema, que isola cada um da internet.</p>}
        {(lista.dado?.modulos ?? []).map((m) => <article key={m.nome} className="k-card p-3 space-y-2">
            <p>{m.titulo || m.nome} · {m.ligado ? 'ligado' : 'desligado'}</p>{m.defeito && <p role="alert">{m.defeito}</p>}
            <p className="text-koema-muted">Internet: {m.rede_aprovada?.join(', ') || 'nenhum site liberado'}.</p>
            {(m.rede ?? []).map((host) => <div key={host} className="flex flex-wrap items-center gap-2"><span>Site solicitado: {host}</span>
                <button className="k-btn" disabled={ocupado} onClick={() => void age(async () => { setAberto(null); await window.koemaModulos?.permissoesMudando(m.nome); await doisTempos('modulos/rede', { nome: m.nome, host, permitir: !m.rede_aprovada?.includes(host) }, confirmar); })}>{m.rede_aprovada?.includes(host) ? 'Revogar acesso' : 'Conferir e permitir este site…'}</button></div>)}
            <div className="flex flex-wrap gap-2"><button className="k-btn" disabled={ocupado} onClick={() => void age(async () => { setAberto(null); await manda(`modulos/${m.ligado ? 'desligar' : 'ligar'}`, { nome: m.nome }); })}>{m.ligado ? 'Desligar' : 'Ligar'}</button>
                {m.ligado && window.koemaModulos && <button className="k-btn" onClick={() => setAberto(m)}>Abrir tela</button>}
                <button className="k-btn k-btn-ghost" disabled={ocupado} onClick={() => void age(async () => { setAberto(null); await doisTempos('modulos/remover', { nome: m.nome }, confirmar); })}>Remover…</button></div>
        </article>)}
        {aberto && <><button className="k-btn" onClick={() => setAberto(null)}>Fechar módulo e liberar a área</button><Vista modulo={aberto} /></>}
        <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); void age(async () => { await manda('forja/criar', { pedido }); setPedido(''); }); }}>
            <label className="block">Peça e eu crio<textarea className="glass-input w-full" aria-label="Descreva a tela que deseja" value={pedido} onChange={(e) => setPedido(e.target.value)} maxLength={2000} /></label>
            <button className="k-btn" disabled={ocupado || pedido.trim().length < 3}>Propor uma nova tela</button>
        </form>
        {(forja.dado?.pedidos ?? []).map((p) => <PedidoForja key={p.id} id={p.id} age={age} ocupado={ocupado} abrir={setAberto} />)}
        {erro && <p role="alert" className="text-koema-danger">{erro}</p>}
    </section>;
}
function PedidoForja({ id, age, ocupado, abrir }: { id: string; age: (fn: () => Promise<void>) => Promise<void>; ocupado: boolean; abrir: (m: Modulo | null) => void }) {
    const r = useRota<Pedido>(`forja/pedido?id=${id}`, 3000), p = r.dado;
    if (!p) return null;
    return <article className="k-card p-3 space-y-2"><p>{p.pedido}</p><p className="text-koema-muted">{ESTADOS[p.estado] || 'Aguardando conferência'}{p.motivo ? `: ${p.motivo}` : ''}</p>
        {p.estado === 'plano_proposto' && <><pre className="whitespace-pre-wrap">{p.plano?.texto}</pre><button className="k-btn" disabled={ocupado} onClick={() => void age(async () => {
            await doisTempos('forja/plano', { id, decisao: 'aprovar' }, confirmar); r.denovo();
        })}>Aprovar plano…</button></>}
        {p.estado === 'proposto' && <><p>A tela está pronta para sua conferência. Nada foi instalado.</p><details className="k-detalhe"><summary>Detalhe técnico</summary><pre className="whitespace-pre-wrap break-words">{p.proposta?.texto}</pre></details>
            {window.koemaModulos && <button className="k-btn" onClick={() => void age(async () => { const pr = await manda<{ modulo: Modulo; faixa: string }>('forja/previa/abrir', { id }); abrir({ ...pr.modulo, faixa: pr.faixa }); })}>Ver prévia</button>}
            <button className="k-btn" disabled={ocupado} onClick={() => void age(async () => { abrir(null); const v = await doisTempos<{ feito: string }>('forja/aprovar', { id, sha: p.proposta?.sha }, confirmar); if (v) avisa(v.feito); r.denovo(); })}>Instalar esta tela…</button></>}
        {!['instalado', 'cancelado', 'recusado', 'desfeito'].includes(p.estado) && <button className="k-btn k-btn-ghost" onClick={() => void age(async () => { await manda('forja/cancelar', { id }); r.denovo(); })}>Cancelar pedido</button>}
    </article>;
}
