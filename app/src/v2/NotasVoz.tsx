// W1 · notas de voz em Reuniões: o original fica guardado (só leitura) e o resultado é editável; busca por texto ou ID; Markdown baixado.
import { useRef, useState } from 'react';
import { criarUltimaResposta } from './ultimaResposta';
import { comToken, manda, pega, useRota } from './api';

interface Item { id: string; titulo: string; trecho: string; rev: number; origem: { reuniao: string } | null }
interface Nota extends Item { original: string; resultado: string }

/** Na reunião aberta: cria a nota com a transcrição como original. */
export function CriarNotaDaReuniao({ pasta, titulo }: { pasta: string; titulo: string }) {
    const [msg, setMsg] = useState(''), [opId] = useState(() => crypto.randomUUID());
    return <p className="reuniao-meta" data-nota-da-reuniao>
        <button type="button" className="k-btn" onClick={() => manda<{ nota: Nota }>('notas-voz/criar', { opId, titulo: (titulo || 'Nota da reunião').slice(0, 120), reuniao: pasta })
            .then((r) => setMsg(`Nota criada: ${r.nota.id}`), (e) => setMsg(e instanceof Error ? e.message : 'não deu'))}>Criar nota desta reunião</button> {msg && <span role="status">{msg}</span>}
    </p>;
}

export default function NotasVoz() {
    const [q, setQ] = useState(''), l = useRota<{ itens: Item[] }>(`notas-voz/lista?q=${encodeURIComponent(q.slice(0, 200))}`);
    const [aberta, setAberta] = useState<Nota | null>(null), [rascunho, setRascunho] = useState(''), [erro, setErro] = useState('');
    const [novo, setNovo] = useState<{ titulo: string; texto: string; opId: string } | null>(null);
    const ultima = useRef(criarUltimaResposta()); // a resposta que chega depois de o dono abrir/criar OUTRA nota não pode trocar a nota na tela
    const abre = async (id: string) => { setErro(''); const t = ultima.current.nova(); try { const n = await pega<Nota>(`notas-voz/nota?id=${encodeURIComponent(id.trim())}`); if (!ultima.current.vale(t)) return; setAberta(n); setRascunho(n.resultado); } catch { if (ultima.current.vale(t)) setErro('Nota não encontrada.'); } };
    async function cria() {
        if (!novo) return;
        const t = ultima.current.nova();
        try { const r = await manda<{ nota: Nota }>('notas-voz/criar', { opId: novo.opId, titulo: novo.titulo, original: novo.texto }); setNovo(null); l.denovo(); if (!ultima.current.vale(t)) return; setAberta(r.nota); setRascunho(r.nota.resultado); }
        catch (e) { setErro(e instanceof Error ? e.message : 'não deu'); }
    }
    async function salva() {
        if (!aberta) return;
        const t = ultima.current.nova(), id = aberta.id;
        try { const r = await manda<{ nota: Nota }>('notas-voz/editar', { id, rev: aberta.rev, resultado: rascunho }); l.denovo(); if (!ultima.current.vale(t)) return; setAberta(r.nota); setErro(''); }
        catch (e) { setErro(e instanceof Error ? e.message : 'não deu'); }
    }
    async function baixa() {
        if (!aberta) return;
        const r = await comToken(`/api/k/notas-voz/markdown?id=${aberta.id}`);
        if (!r.ok) { setErro('Não deu para gerar o Markdown.'); return; }
        const url = URL.createObjectURL(await r.blob()), a = document.createElement('a');
        a.href = url; a.download = (aberta.titulo.replace(/[^\p{L}\p{N} ._-]/gu, '').trim().slice(0, 80) || 'nota') + '.md'; a.click(); URL.revokeObjectURL(url);
    }
    return <section className="reuniao-secao" aria-label="Notas de voz" data-notas-voz>
        <h2>Notas de voz</h2>
        <p className="reuniao-meta">O original (ditado ou transcrição) fica guardado; você trabalha no resultado.</p>
        <div className="reunioes-filtros">
            <label className="reunioes-busca"><span>Buscar notas (texto ou ID)</span><input aria-label="Buscar notas" value={q} maxLength={200} onChange={(e) => setQ(e.target.value)} /></label>
            {/^n_[0-9a-f]{16}$/.test(q.trim()) && <button type="button" className="k-btn" onClick={() => void abre(q)}>Abrir por ID</button>}
            <button type="button" className="k-btn" onClick={() => setNovo({ titulo: '', texto: '', opId: crypto.randomUUID() })}>Nova nota</button>
        </div>
        {novo && <form className="reuniao-titulo-editar" onSubmit={(e) => { e.preventDefault(); void cria(); }}>
            <label>Título da nota <input aria-label="Título da nota" value={novo.titulo} maxLength={120} required onChange={(e) => setNovo({ ...novo, titulo: e.target.value })} /></label>
            <label>Texto original <textarea aria-label="Texto original" rows={4} value={novo.texto} required onChange={(e) => setNovo({ ...novo, texto: e.target.value })} /></label>
            <button className="k-btn">Criar nota</button>
        </form>}
        {erro && <p role="alert" className="reuniao-entrada-erro">{erro}</p>}
        <ul className="reunioes-lista">{(l.dado?.itens ?? []).map((n) => <li key={n.id} data-nota={n.id}><button className="reunioes-linha" onClick={() => void abre(n.id)}>
            <span className="reunioes-linha-conteudo"><span className="reunioes-linha-titulo">{n.titulo}</span><span className="reuniao-meta">{n.trecho}</span></span></button></li>)}</ul>
        {l.dado && !l.dado.itens.length && <p className="reuniao-meta">Nenhuma nota.</p>}
        {aberta && <article aria-label={'Nota ' + aberta.titulo} data-nota-aberta={aberta.id} data-nota-rev={aberta.rev}>
            <h3>{aberta.titulo} <small className="reuniao-meta">{aberta.id} · revisão {aberta.rev}</small></h3>
            <label>Original (guardado) <textarea aria-label="Original da nota" readOnly rows={4} value={aberta.original} /></label>
            <label>Resultado <textarea aria-label="Resultado da nota" rows={6} value={rascunho} onChange={(e) => setRascunho(e.target.value)} /></label>
            <p><button type="button" className="k-btn" disabled={rascunho === aberta.resultado} onClick={() => void salva()}>Salvar resultado</button> <button type="button" className="k-btn" onClick={() => void baixa()}>Baixar Markdown</button></p>
        </article>}
    </section>;
}
