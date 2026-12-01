/* eslint-disable react-refresh/only-export-components -- as duas funções do envio moram junto do painel */
// Onda ação e extensões (item 8) · painel de ENTREGA: o que a conversa produziu (arquivo gravado, plano), com versões, e o comentário do dono
// ancorado num trecho, que segue junto da próxima mensagem. Direção: para o dono; a única ação é ler a entrega e apontar o trecho; o destaque
// é o texto do artefato. Variação baixa, sem movimento, densidade média. O texto do artefato é DADO: vai num <pre> como texto (React escapa;
// nada de HTML cru, nada de markdown interpretado). A âncora (trecho) é conferida no servidor contra aquela versão.
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { PackageCheck, X } from 'lucide-react';
import { pega, manda, posta, erroLegivel, ha, bytes, plural } from './api';
import { leEntrega, listaEntrega } from './entregaSessao';
import type { Artefato, ComentarioE } from './entregaSessao';
import { Chip, avisa, useEsc } from './kit';

/** Os comentários ancorados que ainda não seguiram numa mensagem (até 3 por mensagem), prontos para ir na frente do texto do dono. */
// Só consulta o servidor quando ESTA janela sabe que há comentário esperando naquela conversa (marcado ao comentar e ao abrir a conversa):
// conversa sem comentário não ganha uma ida ao servidor a mais antes de cada mensagem.
const comPendente = new Set<string>();
listaEntrega.inscreve(() => {
    const { sessao, dado } = listaEntrega.retrato();
    if (dado?.comentarios.some((k) => !k.enviado)) comPendente.add(sessao);
});
export async function comentariosParaEnviar(sessao: string): Promise<ComentarioE[]> {
    if (!sessao || !comPendente.has(sessao)) return [];
    return leEntrega(sessao).then((v) => v.comentarios.filter((k) => !k.enviado).slice(0, 3), () => []);
}
export const marcaComentariosEnviados = (sessao: string, ids: string[]) => { if (!ids.length) return; comPendente.delete(sessao); void posta('h/entrega/enviados', { sessao, ids }).catch(() => null); };
const soltaSelecao = () => { const s = window.getSelection(); if (s) s.empty(); };

/** O botão que abre o painel (só aparece quando a conversa produziu algo) e o próprio painel lateral. */
export default function Entrega({ sessao }: { sessao: string }) {
    const r = useSyncExternalStore(listaEntrega.inscreve, listaEntrega.retrato);
    const dado = r.sessao === sessao ? r.dado : null;
    const [aberto, setAberto] = useState(false);
    const [sel, setSel] = useState<{ id: string; n: number; sha: string | null; vistaAte: number } | null>(null);
    const [texto, setTexto] = useState<{ chave: string; t: string | null; erro?: string; cortado?: boolean } | null>(null);
    const [trecho, setTrecho] = useState(''), [coment, setComent] = useState(''), corpo = useRef<HTMLPreElement>(null);
    const edicao = useRef(0);
    const limpaEscolha = () => { ++edicao.current; setTrecho(''); setComent(''); soltaSelecao(); };
    const fecha = () => { setAberto(false); setSel(null); setTexto(null); limpaEscolha(); };
    useEsc(aberto, fecha);
    const arts = dado?.artefatos ?? [], atual = sel ? arts.find((a) => a.id === sel.id) ?? null : null;
    const versao = atual?.versoes.find((v) => v.n === sel?.n && v.sha === sel?.sha);
    const id = atual?.id, n = versao?.n ?? 0, ultima = atual?.versoes.at(-1)?.n ?? 0;
    const chave = versao ? `${id}:${n}:${versao.sha}` : '';
    useEffect(() => {
        if (!aberto || !id || !chave) return;
        let vivo = true;
        pega<{ artefato: string; versao: number; texto: string; cortado: boolean }>(`h/entrega/texto?id=${encodeURIComponent(sessao)}&artefato=${encodeURIComponent(id)}&versao=${n}`).then((d) => {
            if (!vivo) return;
            if (d.artefato !== id || d.versao !== n) { setTexto({ chave, t: null, erro: 'Esta resposta não corresponde à versão aberta.' }); return; }
            setTexto({ chave, t: d.texto, cortado: d.cortado });
        }, (e) => { if (vivo) setTexto({ chave, t: null, erro: erroLegivel(e) }); });
        return () => { vivo = false; };
    }, [aberto, chave, id, n, sessao]);

    const seleciona = (a: Artefato, numero: number) => {
        const v = a.versoes.find((x) => x.n === numero);
        if (!v || (sel?.id === a.id && sel.n === v.n && sel.sha === v.sha)) return;
        limpaEscolha();
        setSel({ id: a.id, n: v.n, sha: v.sha, vistaAte: sel?.id === a.id ? Math.max(sel.vistaAte, v.n) : (a.versoes.at(-1)?.n ?? v.n) });
    };
    const mostra = () => {
        const a = arts.at(-1), v = a?.versoes.at(-1);
        if (!a || !v) return;
        seleciona(a, v.n);
        setAberto(true);
    };
    const teto = dado?.limites.trecho ?? 400;
    const pegaSelecao = () => { const s = window.getSelection(), t = s && corpo.current && s.rangeCount && corpo.current.contains(s.getRangeAt(0).commonAncestorContainer) ? s.toString() : ''; setTrecho(t.slice(0, teto)); ++edicao.current; };
    const comenta = () => {
        if (!id || !versao || texto?.chave !== chave || texto.t === null) return;
        const escrito = coment, envio = edicao.current;
        return manda<{ feito: string }>('h/entrega/comentar', { sessao, artefato: id, versao: n, trecho, comentario: escrito.trim() })
            .then(() => {
                comPendente.add(sessao);
                avisa('Comentário ancorado. Ele segue junto da sua próxima mensagem nesta conversa.');
                // A atualização da lista é consequência do clique, não da renderização.
                if (edicao.current === envio) limpaEscolha();
                void listaEntrega.rele(sessao);
            }, (e) => avisa(`Não deu: ${erroLegivel(e)}.`, true));
    };
    const meus = (dado?.comentarios ?? []).filter((k) => k.artefato === atual?.id), pend = (dado?.comentarios ?? []).filter((k) => !k.enviado).length;
    if (pend) comPendente.add(sessao); // após um envio parcial, conserva a próxima consulta de comentários como antes
    const erro = r.sessao === sessao && r.erro && <span data-entrega-erro className="flex items-center gap-2">
        <span role="alert" className="k-meta text-koema-warn">Não foi possível atualizar a Entrega.</span>
        <button className="k-btn k-btn-sm" disabled={r.carregando} onClick={() => void listaEntrega.rele(sessao)}>Repetir</button>
    </span>;
    if (!arts.length) return erro || null;
    return <>
        <button data-abre-entrega className="flex items-center gap-1.5 text-koema-text hover:text-koema-accent" aria-haspopup="dialog" aria-expanded={aberto} onClick={mostra} title="O que esta conversa produziu: arquivos e planos, com versões">
            <PackageCheck size={13} aria-hidden />Entrega · {arts.length}{pend ? ` · ${plural(pend, 'comentário a enviar', 'comentários a enviar')}` : ''}</button>
        {erro}
        {aberto && atual && versao && <aside role="dialog" aria-label="Entrega desta conversa" data-entrega className="fixed inset-y-0 right-0 z-40 w-full sm:w-[460px] max-w-full flex flex-col bg-koema-surface border-l border-koema-line/15 shadow-k2">
            <header className="shrink-0 flex items-center gap-2 px-4 h-12 border-b border-koema-line/[0.09]"><p className="flex-1 min-w-0 truncate font-semibold text-koema-text">Entrega</p><button className="k-icone" aria-label="Fechar a entrega" onClick={fecha}><X size={16} /></button></header>
            <div className="shrink-0 px-4 py-2.5 space-y-2 border-b border-koema-line/[0.09]">
                <div role="tablist" aria-label="Artefatos" className="flex gap-1 overflow-x-auto">{arts.map((a) => <button key={a.id} role="tab" aria-selected={a.id === atual.id} onClick={() => seleciona(a, a.id === id ? n : (a.versoes.at(-1)?.n ?? 0))}
                    className={`shrink-0 max-w-[220px] truncate h-7 px-2.5 rounded-k-sm text-k-sm ${a.id === atual.id ? 'bg-koema-line/10 text-koema-text font-medium' : 'text-koema-muted hover:text-koema-text'}`}>{a.nome}</button>)}</div>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-k-sm">
                    <label className="flex items-center gap-1.5 text-koema-muted">Versão<select aria-label="Versão do artefato" value={n} onChange={(e) => seleciona(atual, Number(e.target.value))} className="h-7 px-1.5 rounded-k-sm bg-koema-line/[0.07] text-koema-text">
                        {atual.versoes.map((v) => <option key={v.n} value={v.n}>{v.n} de {atual.versoes.length}{v.turno ? ` · turno ${v.turno}` : ''}</option>)}</select></label>
                    <span className="k-meta">{versao.em ? ha(versao.em) : ''} · {bytes(versao.bytes)}{n < ultima ? ' · versão anterior' : ''}</span>
                    {sel && ultima > sel.vistaAte && n < ultima && <span role="status" className="k-meta text-koema-accent">Nova versão disponível</span>}
                    <Chip>{atual.tipo === 'plano' ? 'plano' : 'arquivo'}</Chip>
                </div>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto px-4 py-3">
                {texto?.chave !== chave ? <p className="k-meta">Abrindo…</p> : texto.t === null ? <p role="alert" className="text-k-sm text-koema-warn">{texto.erro}</p>
                    : <><pre ref={corpo} data-artefato-texto onMouseUp={pegaSelecao} onKeyUp={pegaSelecao} tabIndex={0} className="whitespace-pre-wrap break-words font-mono text-k-xs text-koema-text select-text outline-none">{texto.t}</pre>
                        {texto.cortado && <p className="k-meta mt-1">Mostrado só o começo: o artefato é maior que o limite do painel.</p>}</>}
            </div>
            <div className="shrink-0 px-4 py-2.5 border-t border-koema-line/[0.09] space-y-2 max-h-[45vh] overflow-y-auto">
                {trecho.trim() ? <form data-comentar className="space-y-1.5" onSubmit={(e) => { e.preventDefault(); if (coment.trim()) void comenta(); }}>
                    <p className="k-meta">Trecho selecionado</p><p data-trecho className="px-2 py-1 rounded-k-sm bg-koema-line/[0.07] text-k-xs font-mono text-koema-text break-words max-h-16 overflow-y-auto">{trecho}</p>
                    <textarea aria-label="Comentário sobre o trecho" rows={2} maxLength={dado?.limites.comentario ?? 1000} value={coment} onChange={(e) => { ++edicao.current; setComent(e.target.value); }} placeholder="O que mudar ou conferir neste trecho" className="w-full px-2 py-1 rounded-k-sm bg-koema-line/[0.07] text-k-sm text-koema-text outline-none focus:outline focus:outline-2 focus:outline-koema-accent" />
                    <div className="flex justify-end gap-2"><button type="button" className="k-btn k-btn-sm" onClick={limpaEscolha}>Cancelar</button><button type="submit" className="k-btn k-btn-sm k-btn-primary" disabled={!coment.trim()}>Comentar o trecho</button></div>
                </form> : <p className="k-meta">Selecione um trecho do texto para comentar. O comentário segue junto da sua próxima mensagem.</p>}
                {meus.length > 0 && <ul data-comentarios aria-label="Comentários neste artefato">{meus.map((k) => <li key={k.id} className="k-rowline py-1.5 text-k-sm">
                    <span className="k-meta block">versão {k.versao}, linha {k.linha} · {k.enviado ? 'já seguiu numa mensagem' : 'vai na próxima mensagem'}</span>
                    <span className="block font-mono text-k-xs text-koema-muted break-words">“{k.trecho}”</span><span className="block text-koema-text break-words">{k.comentario}</span></li>)}</ul>}
            </div>
        </aside>}
    </>;
}
