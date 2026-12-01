import { useRef, useState } from 'react';
import { ArrowUpRight, CalendarDays, Pencil } from 'lucide-react';
import { manda, postaAgenda, useRota } from './api';
import { confirma } from './kit';
import type { Tarefa } from './Tarefas';
import AgendaGantt from './AgendaGantt';
import TiposEvento from './TiposEvento';
import './agenda-tarefas.css';

const SEM_DATA = { inicio: null, fim: null, rev: 0, depende_de: [] };
const dia = (iso: string) => iso.split('-').reverse().join('/');
const cmp = (a: string, b: string) => a === b ? 0 : a < b ? -1 : 1;

function ordem(a: Tarefa, b: Tarefa) {
    const A = a.agenda, B = b.agenda;
    if (!A?.inicio || !B?.inicio) return A?.inicio ? -1 : B?.inicio ? 1 : cmp(a.sessao, b.sessao);
    return cmp(A.inicio, B.inicio) || cmp(A.fim || '', B.fim || '') || cmp(a.sessao, b.sessao);
}

function Conversa({ id, children }: { id: string; children: string }) {
    return <a href={`#/conversa/${encodeURIComponent(id)}`}>{children}</a>;
}

function Linha({ tarefa, podeEditar, edita }: { tarefa: Tarefa; podeEditar: boolean; edita: () => void }) {
    const ag = tarefa.agenda || SEM_DATA;
    return <li className="ag-linha" data-agenda-linha={tarefa.sessao}>
        <div className="ag-datas">
            {ag.inicio && ag.fim ? <><time dateTime={ag.inicio}>{dia(ag.inicio)}</time>{ag.inicio !== ag.fim && <> <span aria-hidden>–</span> <time dateTime={ag.fim}>{dia(ag.fim)}</time></>}</> : <span>Sem data</span>}
        </div>
        <div className="ag-corpo">
            <h3>{tarefa.objetivo}</h3>
            {ag.depende_de.length > 0 && <ul className="ag-vinculos" aria-label="Dependências">{ag.depende_de.map(x => <li key={x.sessao}>
                {x.indisponivel ? <>Dependência indisponível <small>{x.sessao}</small></> : <>
                    <span>{x.concluida ? 'Concluída:' : 'Aguardando:'} </span><Conversa id={x.sessao}>{x.titulo || x.sessao}</Conversa>
                </>}
            </li>)}</ul>}
        </div>
        <div className="ag-acoes">
            <a className="k-btn k-btn-sm" data-agenda-abrir href={`#/conversa/${encodeURIComponent(tarefa.sessao)}`}>Abrir conversa <ArrowUpRight size={14} aria-hidden /></a>
            {podeEditar && <button type="button" className="k-btn k-btn-sm" data-agenda-editar onClick={edita}><Pencil size={14} aria-hidden /> Editar agenda</button>}
        </div>
    </li>;
}

function Editar({ tarefa, tarefas, fecha, mudou }: { tarefa: Tarefa; tarefas: Tarefa[]; fecha: () => void; mudou: () => void }) {
    const ag = tarefa.agenda || SEM_DATA;
    // O polling pode atualizar a lista enquanto este formulário conserva um
    // rascunho. A base da edição não muda sem fechar e reabrir o editor.
    const [revDeEdicao] = useState(ag.rev);
    const [inicio, setInicio] = useState(ag.inicio || '');
    const [fim, setFim] = useState(ag.fim || '');
    const [deps, setDeps] = useState(ag.depende_de.map(d => d.sessao));
    const [gravando, setGravando] = useState(false);
    const [erro, setErro] = useState('');
    const trava = useRef(false);
    const alternativas = tarefas.filter(t => t.sessao !== tarefa.sessao).sort((a, b) => a.objetivo.localeCompare(b.objetivo));

    function mudarDep(id: string) {
        setDeps(atual => atual.includes(id) ? atual.filter(x => x !== id) : atual.length >= 5 ? atual : [...atual, id]);
    }

    async function gravar(limpa: boolean) {
        if (trava.current) return;
        const corpo = { sessao: tarefa.sessao, inicio: limpa ? null : inicio || null, fim: limpa ? null : fim || null,
            depende_de: limpa ? [] : deps, rev: revDeEdicao };
        if (!limpa && ((!inicio !== !fim) || (inicio && fim && inicio > fim))) {
            setErro('Informe as duas datas em ordem ou deixe as duas vazias.'); return;
        }
        trava.current = true; setGravando(true); setErro('');
        try {
            let r = await postaAgenda(corpo), d = await r.json();
            if (r.status === 428 && typeof d.pedido === 'string' && typeof d.resumo === 'string') {
                if (!(await confirma({ titulo: limpa ? 'Limpar esta agenda?' : 'Guardar na agenda?', linhas: [d.resumo],
                    rotulo: limpa ? 'Limpar agenda' : 'Guardar na agenda', pedido: d.pedido, agenda: true }))) return;
                // O diálogo padrão libera somente o pedido mostrado. posta/comToken
                // troca o resumo pelo token opaco já liberado na própria janela.
                r = await postaAgenda({ ...corpo, confirmacao: d.resumo });
                d = await r.json();
            }
            if (!r.ok) {
                setErro(typeof d.erro === 'string' ? d.erro : 'Não foi possível guardar a agenda.'); return;
            }
            mudou(); fecha();
        } catch {
            setErro('Não foi possível confirmar a agenda. Suas alterações continuam aqui.');
        } finally {
            trava.current = false; setGravando(false);
        }
    }

    return <section className="ag-editar k-card" aria-label="Editar datas e vínculos">
        <header><p className="k-label">Editar agenda</p><h3>{tarefa.objetivo}</h3></header>
        <form onSubmit={e => { e.preventDefault(); void gravar(false); }}>
            <fieldset disabled={gravando}>
                <div className="ag-campos">
                    <label>Data inicial<input type="date" data-agenda-inicio value={inicio} min="1900-01-01" max="9999-12-31" onChange={e => setInicio(e.target.value)} /></label>
                    <label>Data final<input type="date" data-agenda-fim value={fim} min="1900-01-01" max="9999-12-31" onChange={e => setFim(e.target.value)} /></label>
                </div>
                <fieldset className="ag-dependencias">
                    <legend>Depende de outras tarefas</legend>
                    <p className="k-meta">Até 5 vínculos. Eles informam a ordem, não impedem trabalhar.</p>
                    {alternativas.map(t => <label key={t.sessao}><input type="checkbox" data-agenda-dependencia={t.sessao} checked={deps.includes(t.sessao)}
                        disabled={deps.length >= 5 && !deps.includes(t.sessao)} onChange={() => mudarDep(t.sessao)} />{t.objetivo}</label>)}
                    {deps.filter(id => !alternativas.some(x => x.sessao === id)).map(id => <label key={id}><input type="checkbox" checked onChange={() => mudarDep(id)} />Dependência indisponível ({id})</label>)}
                </fieldset>
            </fieldset>
            {erro && <p role="alert" className="ag-erro">{erro}</p>}
            <div className="ag-acoes">
                <button type="submit" className="k-btn k-btn-primary" data-agenda-salvar disabled={gravando}>{gravando ? 'Conferindo…' : 'Salvar agenda'}</button>
                {!!ag.rev && <button type="button" className="k-btn" disabled={gravando} onClick={() => void gravar(true)}>Limpar agenda</button>}
                <button type="button" className="k-btn" disabled={gravando} onClick={fecha}>Cancelar</button>
            </div>
        </form>
    </section>;
}

// P1 · feed ICS privado: o link (com token próprio) aparece uma vez; trocar invalida o anterior; revogar desliga.
function AssinarCalendario() {
    const e = useRota<{ ativo: boolean; desde: number | null }>('h/agenda/feed');
    const [url, setUrl] = useState(''), [erro, setErro] = useState('');
    const faz = async (acao: 'gerar' | 'revogar') => {
        setErro('');
        try { const r = await manda<{ url?: string }>('h/agenda/feed', { acao }); setUrl(r.url ?? ''); e.denovo(); }
        catch (x) { setErro(x instanceof Error ? x.message : 'não deu'); }
    };
    return <details className="ag-tipos-detalhe" data-agenda-feed={e.dado?.ativo ? 'ativo' : 'inativo'}><summary>Assinar no calendário</summary>
        <p className="k-meta">Um link privado em formato ICS com as tarefas que têm data. Qualquer calendário desta máquina pode assinar; nada volta para a Agenda.</p>
        <p className="ag-acoes">
            <button type="button" className="k-btn k-btn-sm" onClick={() => void faz('gerar')}>{e.dado?.ativo ? 'Trocar link' : 'Gerar link privado'}</button>
            {e.dado?.ativo && <button type="button" className="k-btn k-btn-sm" onClick={() => void faz('revogar')}>Revogar link</button>}
        </p>
        {url && <p role="status" data-agenda-feed-url>Link (copie agora; quem tiver o link vê títulos e datas): <code>{url}</code></p>}
        {erro && <p role="alert" className="ag-erro">{erro}</p>}
    </details>;
}

export default function AgendaTarefas({ tarefas, podeEditar, mudou }: { tarefas: Tarefa[]; podeEditar: boolean; mudou: () => void }) {
    const [id, setId] = useState<string | null>(null);
    const editada = podeEditar && tarefas.find(t => t.sessao === id);
    const ordenadas = tarefas.slice().sort(ordem);
    const comData = ordenadas.filter(t => t.agenda?.inicio);
    const semData = ordenadas.filter(t => !t.agenda?.inicio);
    const linhas = (l: Tarefa[]) => <ul className="ag-lista">{l.map(t => <Linha key={t.sessao} tarefa={t} podeEditar={podeEditar} edita={() => setId(t.sessao)} />)}</ul>;
    return <section data-agenda className="ag-tarefas" aria-labelledby="ag-titulo">
        <header className="ag-cabecalho">
            <CalendarDays size={22} aria-hidden /><div><h2 id="ag-titulo">Agenda de tarefas</h2><p>Datas e vínculos das tarefas que você já acompanha. Nenhum convite ou aviso é enviado.</p></div>
        </header>
        <AgendaGantt tarefas={ordenadas} />
        {editada && <Editar key={editada.sessao} tarefa={editada} tarefas={tarefas} fecha={() => setId(null)} mudou={mudou} />}
        {comData.length > 0 && <section aria-label="Tarefas com data">{linhas(comData)}</section>}
        {semData.length > 0 && <section aria-label="Tarefas sem data"><h3 className="ag-grupo">Sem data</h3>{linhas(semData)}</section>}
        {!tarefas.length && <p className="k-meta">Nenhuma tarefa acompanhada para mostrar ainda.</p>}
        <details className="ag-tipos-detalhe"><summary>Tipos de evento</summary><TiposEvento /></details>
        {podeEditar && <AssinarCalendario />}
    </section>;
}
