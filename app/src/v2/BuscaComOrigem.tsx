import { useRef, useState } from 'react';
import { erroLegivel, manda, useRota } from './api';

type Documento = { docId: string; titulo: string; rev: number };
type Origem =
    | { tipo: 'pagina'; titulo: string; rotulo: string; url: string }
    | { tipo: 'documento'; titulo: string; rotulo: string; id: string; rev: number; bloco: number };
type Link = { rotulo: string; url: string };
type Resultado = { trecho: string; origem: Origem; links?: Link[] };
function linksMostraveis(links: Link[] | undefined, fonte: string) {
    if (!Array.isArray(links)) return [];
    try {
        const origem = new URL(fonte);
        return links.slice(0, 4).filter(l => {
            if (!l || typeof l.rotulo !== 'string' || !l.rotulo.trim() || l.rotulo.length > 120 ||
                typeof l.url !== 'string' || l.url.length > 512) return false;
            try {
                const u = new URL(l.url);
                return u.protocol === 'https:' && u.origin === origem.origin && !u.search && !u.username && !u.password;
            } catch { return false; }
        });
    } catch { return []; }
}
const campo = 'rounded-k-sm border border-koema-line/20 px-2 py-1.5 bg-koema-surface text-koema-text';
const erros: Record<string, string> = {
    origem_url_invalida: 'Use o endereço HTTPS de uma página pública, sem usuário ou senha.',
    origem_indisponivel: 'Não foi possível ler essa página como texto. Nenhum trecho foi sugerido.',
    modo_somente_leitura: 'Esta janela não permite fazer essa consulta.',
};

const referencia = (o: Origem) => o.tipo === 'pagina'
    ? `${o.titulo} · ${o.rotulo} · ${o.url}`
    : `${o.titulo} · revisão ${o.rev} · bloco ${o.bloco} · documento ${o.id}`;

export default function BuscaComOrigem({ aoUsar }: { aoUsar: (texto: string) => void }) {
    const [aberto, abre] = useState(false), [tipo, mudaTipo] = useState<'documento' | 'pagina'>('documento');
    const [id, mudaId] = useState(''), [url, mudaUrl] = useState(''), [consulta, mudaConsulta] = useState('');
    const [resultados, guarda] = useState<Resultado[] | null>(null), [erro, falha] = useState(''), [ocupado, ocupa] = useState(false);
    const [inserido, marca] = useState(false);
    const pedido = useRef(0);
    const documentos = useRota<{ itens: Documento[] }>(aberto && tipo === 'documento' ? 'docs/listar?limite=50' : null);
    const d = documentos.dado?.itens.find(x => x.docId === id);
    const altera = () => { ++pedido.current; ocupa(false); guarda(null); falha(''); marca(false); };
    const busca = async () => {
        const n = ++pedido.current;
        ocupa(true); guarda(null); falha(''); marca(false);
        try {
            const fonte = tipo === 'pagina' ? { tipo, url: url.trim() } : { tipo, id, rev: d?.rev };
            const r = await manda<{ resultados: Resultado[] }>('docs/buscar-origem', { consulta: consulta.trim(), fonte });
            if (pedido.current === n) guarda(r.resultados);
        } catch (e) {
            const f = erroLegivel(e);
            if (pedido.current === n) falha(erros[f] || 'Não foi possível consultar essa origem.');
        } finally { if (pedido.current === n) ocupa(false); }
    };
    return <details className="mb-2 text-k-sm" data-busca-origem onToggle={e => { abre(e.currentTarget.open); if (!e.currentTarget.open) altera(); }}>
        <summary className="text-koema-muted cursor-pointer">Buscar com origem</summary>
        {aberto && <div className="mt-2 p-2 rounded-k-sm border border-koema-line/20 space-y-2">
            <form className="grid gap-2" onSubmit={e => { e.preventDefault(); if (!ocupado) void busca(); }}>
                <label className="grid gap-1">Origem
                    <select className={campo} value={tipo} onChange={e => { mudaTipo(e.target.value as 'documento' | 'pagina'); altera(); }}>
                        <option value="documento">Documento</option><option value="pagina">Página pública</option>
                    </select>
                </label>
                {tipo === 'pagina' ? <label className="grid gap-1">Endereço HTTPS
                    <input className={campo} type="url" required maxLength={512} value={url} onChange={e => { mudaUrl(e.target.value); altera(); }} />
                </label> : <label className="grid gap-1">Documento
                    <select aria-label="Documento" className={campo} required value={id} onChange={e => { mudaId(e.target.value); altera(); }}>
                        <option value="">Escolha um documento</option>
                        {documentos.dado?.itens.map(x => <option key={x.docId} value={x.docId}>{x.titulo} · rev. {x.rev}</option>)}
                    </select>
                    {documentos.erro ? <span className="k-meta">Não deu para abrir a lista de documentos.</span> : null}
                </label>}
                <label className="grid gap-1">Termos para buscar
                    <input className={campo} required maxLength={160} value={consulta} onChange={e => { mudaConsulta(e.target.value); altera(); }} />
                </label>
                <button type="submit" className="k-btn k-btn-sm justify-self-start" disabled={ocupado || !consulta.trim() || (tipo === 'pagina' ? !url.trim() : !d)}>{ocupado ? 'Buscando…' : 'Encontrar trechos'}</button>
            </form>
            {erro && <p role="alert" className="text-koema-danger">{erro}</p>}
            {resultados?.length === 0 && <p role="status" className="k-meta">Sem trechos nessa origem para os termos informados.</p>}
            {inserido && <p role="status" className="k-meta">Trecho no campo da conversa. Nada foi enviado.</p>}
            {!!resultados?.length && <ul className="space-y-2">
                {resultados.map(({ trecho, origem, links }, i) => <li className="p-2 rounded-k-sm border border-koema-line/20 space-y-1" key={i}>
                    <blockquote className="break-words text-koema-text">{trecho}</blockquote>
                    {origem.tipo === 'pagina' ? <a className="underline break-all" href={origem.url} target="_blank" rel="noreferrer">{origem.titulo} · {origem.rotulo}</a>
                      : <a className="underline break-all" href={`#/criar/documentos/${origem.id}`}>{origem.titulo} · rev. {origem.rev} · bloco {origem.bloco}</a>}
                    {origem.tipo === 'pagina' && linksMostraveis(links, url).length > 0 &&
                        <ul aria-label="Links no trecho" className="space-y-1">
                            {linksMostraveis(links, url).map(l => <li key={l.url}>
                                <a className="underline break-words" href={l.url} title={l.url} target="_blank" rel="noopener noreferrer">{l.rotulo}</a>
                            </li>)}
                        </ul>}
                    <div><button type="button" className="k-btn k-btn-sm" onClick={() => { aoUsar(`> ${trecho}\n\nFonte: ${referencia(origem)}`); marca(true); }}>Usar trecho</button></div>
                </li>)}
            </ul>}
        </div>}
    </details>;
}
