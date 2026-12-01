// CAL1 · Tipos de evento (estilo cal-diy) na Agenda: rascunho com título, duração e encontro; "Ativar página local" publica a revisão
// vigente só dentro desta instância (outra janela com o mesmo token abre a página). Sem slots, convidados, e-mail ou link público.
import { useState } from 'react';
import { manda, pega, useRota } from './api';
import ReservaLocal from './ReservaLocal';

type Encontro = 'a_combinar' | 'presencial' | 'online';
interface Tipo { id: string; rev: number; ativo: boolean; titulo: string; duracao: number; encontro: Encontro; lugares?: number }
interface Pagina { id: string; rev: number; titulo: string; duracao: number; encontro: Encontro }
const ENCONTRO: Record<Encontro, string> = { a_combinar: 'A combinar', presencial: 'Presencial', online: 'Online' };

// CAL7 · webhook local assinado: só destino na própria máquina; o segredo aparece uma vez.
function WebhookLocal() {
    const w = useRota<{ url: string | null; ativo: boolean; segredo_definido: boolean; ultima: { evento: string; uid: string; status?: number; erro?: string } | null }>('reservas/webhook');
    const [url, setUrl] = useState<string | null>(null), [ativo, setAtivo] = useState<boolean | null>(null), [segredo, setSegredo] = useState(''), [erro, setErro] = useState('');
    const u = url ?? w.dado?.url ?? '', a = ativo ?? w.dado?.ativo ?? false;
    async function salva() {
        setErro('');
        try { const r = await manda<{ segredo?: string }>('reservas/webhook', { url: u, ativo: a }); if (r.segredo) setSegredo(r.segredo); setUrl(null); setAtivo(null); w.denovo(); }
        catch (e) { setErro(e instanceof Error ? e.message : 'não deu'); }
    }
    return <details className="ag-tipos-detalhe"><summary>Webhook local</summary>
        <form className="ag-campos" onSubmit={(e) => { e.preventDefault(); void salva(); }}>
            <label>URL do receptor <input aria-label="URL do webhook" value={u} placeholder="http://127.0.0.1:8080/reservas" onChange={(e) => setUrl(e.target.value)} /></label>
            <label><input type="checkbox" aria-label="Webhook ativo" checked={a} onChange={(e) => setAtivo(e.target.checked)} /> Ativo</label>
            <button type="submit" className="k-btn k-btn-sm">Salvar webhook</button>
        </form>
        <p className="k-meta">Só destinos nesta máquina (127.0.0.1, localhost). Cada confirmação, cancelamento ou remarcação é enviado assinado com HMAC-SHA256 no cabeçalho x-koema-assinatura.</p>
        {segredo && <p role="status" data-webhook-segredo>Segredo (copie agora, não aparece de novo): <code>{segredo}</code></p>}
        {erro && <p role="alert" className="ag-erro">{erro}</p>}
        {w.dado?.ultima && <p className="k-meta" data-webhook-ultima>Última entrega: {w.dado.ultima.evento} · {w.dado.ultima.uid} · {w.dado.ultima.status ?? w.dado.ultima.erro}</p>}
    </details>;
}

export default function TiposEvento() {
    const l = useRota<{ tipos: Tipo[]; escrita: boolean; limite: number }>('reservas/tipos');
    const [titulo, setTitulo] = useState(''), [duracao, setDuracao] = useState('30'), [encontro, setEncontro] = useState<Encontro>('a_combinar'), [lugares, setLugares] = useState('1');
    const [opId, setOpId] = useState(() => crypto.randomUUID());
    const [erro, setErro] = useState(''), [ocupado, setOcupado] = useState(false), [pagina, setPagina] = useState<Pagina | null>(null);
    const faz = async (rota: string, corpo: unknown, depois?: () => void) => {
        setErro(''); setOcupado(true);
        try { await manda(rota, corpo); depois?.(); }
        catch (e) { setErro(e instanceof Error ? e.message : 'não deu'); }
        finally { setOcupado(false); l.denovo(); }
    };
    const abre = (id: string) => pega<Pagina>(`reservas/tipo?id=${encodeURIComponent(id)}`)
        .then((p) => { setErro(''); setPagina(p); }, () => { setPagina(null); setErro('Esta página local não está ativa.'); });
    const tipos = l.dado?.tipos ?? [], ativos = tipos.filter((t) => t.ativo);
    return <section className="ag-tipos" aria-label="Tipos de evento" data-tipos-evento>
        <p className="k-meta">Um tipo descreve um encontro seu (título, duração, como acontece). A página fica só nesta instância do app: nenhum convite, horário ou link sai daqui.</p>
        {l.dado?.escrita && <form className="ag-campos" onSubmit={(e) => { e.preventDefault(); void faz('reservas/tipos/criar', { opId, titulo, duracao: Number(duracao), encontro, ...(Number(lugares) > 1 ? { lugares: Number(lugares) } : {}) }, () => { setTitulo(''); setLugares('1'); setOpId(crypto.randomUUID()); }); }}>
            <label>Título do tipo <input aria-label="Título do tipo" value={titulo} maxLength={80} required onChange={(e) => setTitulo(e.target.value)} /></label>
            <label>Duração em minutos <input aria-label="Duração em minutos" type="number" min={5} max={240} step={5} required value={duracao} onChange={(e) => setDuracao(e.target.value)} /></label>
            <label>Lugares por horário <input aria-label="Lugares por horário" type="number" min={1} max={20} step={1} required value={lugares} onChange={(e) => setLugares(e.target.value)} /></label>
            <label>Encontro <select aria-label="Encontro" value={encontro} onChange={(e) => setEncontro(e.target.value as Encontro)}>
                {(Object.keys(ENCONTRO) as Encontro[]).map((k) => <option key={k} value={k}>Encontro: {ENCONTRO[k].toLowerCase()}</option>)}</select></label>
            <button type="submit" className="k-btn k-btn-sm" disabled={ocupado || !l.dado || tipos.length >= l.dado.limite}>Salvar rascunho</button>
        </form>}
        {l.dado?.escrita && <WebhookLocal />}
        {erro && <p role="alert" className="ag-erro">{erro}</p>}
        {!l.dado ? <p className="k-meta">{l.erro ? 'Não deu para ler os tipos de evento.' : 'Lendo os tipos de evento…'}</p>
            : !tipos.length ? <p className="k-meta">Nenhum tipo de evento ainda.</p>
            : <ul className="ag-lista">{tipos.map((t) => <li key={t.id} className="ag-tipo" data-tipo={t.id}>
                <span>{`${t.titulo} · ${t.ativo ? 'Página local ativa' : 'Rascunho'}`}</span>
                <span className="k-meta">{t.duracao} min · {ENCONTRO[t.encontro]}{t.lugares ? ` · ${t.lugares} lugares` : ''}</span>
                {l.dado!.escrita && <button type="button" className="k-btn k-btn-sm" disabled={ocupado}
                    onClick={() => void faz('reservas/tipos/estado', { id: t.id, rev: t.rev, ativo: !t.ativo }, () => setPagina(null))}>{t.ativo ? 'Desativar página local' : 'Ativar página local'}</button>}
            </li>)}</ul>}
        {ativos.length > 0 && <nav aria-label="Páginas locais ativas"><p className="ag-grupo">Páginas locais ativas</p>
            <ul className="ag-vinculos">{ativos.map((t) => <li key={t.id}><a href="#/agentes/tarefas" onClick={(e) => { e.preventDefault(); void abre(t.id); }}>{t.titulo}</a></li>)}</ul></nav>}
        {pagina && <article className="ag-editar k-card" aria-label={`Página local: ${pagina.titulo}`} data-tipo-pagina={pagina.id}>
            <h3>{pagina.titulo}</h3>
            <dl className="ag-campos"><div><dt className="k-meta">Duração</dt><dd>{`${pagina.duracao} minutos`}</dd></div><div><dt className="k-meta">Encontro</dt><dd>{ENCONTRO[pagina.encontro]}</dd></div></dl>
            <ReservaLocal key={pagina.id} tipo={pagina.id} />
            <p><button type="button" className="k-btn k-btn-sm" onClick={() => setPagina(null)}>Fechar página</button></p>
        </article>}
    </section>;
}
