import { useState } from 'react';
import { manda, doisTempos, erroLegivel, useRota } from './api';
import { avisa, confirma } from './kit';
import { CartaoVerificacao, type CartaoConexao } from './ConexoesFluxo';
import { prepararMcpDePacote } from './passagensDePacote';
type Previa = { id: string; sha: string; licenca: string; destinos: string[]; arquivos: { nome: string; bytes: number }[]; verificacao: { veredito: string; cartao: CartaoConexao } };
export default function RepositoriosExternos() {
    const [url, setUrl] = useState(''), [pre, setPre] = useState<Previa | null>(null), [ocupado, setOcupado] = useState(false), [erro, setErro] = useState('');
    const propostas = useRota<{ propostas: { id: string; url: string }[] }>('mods/repositorios/propostas', 5000);
    const age = async (fn: () => Promise<void>) => { setOcupado(true); setErro(''); try { await fn(); } catch (e) { setErro(erroLegivel(e)); } finally { setOcupado(false); } };
    return <section aria-label="Instalar de um repositório" className="space-y-3">
        <h3 className="k-label">Trazer de um repositório</h3>
        <p className="text-koema-muted">Cole o endereço. O app baixa uma cópia separada e confere os arquivos. Você decide o que entra.</p>
        {!pre && <><form className="space-y-2" onSubmit={(e) => { e.preventDefault(); void age(async () => setPre(await manda('mods/repositorios/previa', { url }))); }}>
            <label className="block">Endereço do repositório<input className="glass-input w-full" value={url} onChange={(e) => setUrl(e.target.value)} maxLength={500} spellCheck={false} /></label>
            <button className="k-btn" disabled={ocupado || !url.trim()}>{ocupado ? 'Conferindo os arquivos…' : 'Baixar e conferir'}</button>
            <button type="button" className="k-btn k-btn-ghost" disabled={ocupado} onClick={() => void age(async () => {
                const r = await doisTempos<{ feito: string }>('mods/repositorios/limpar', {}, (resumo) => confirma({ titulo: 'Descartar conferências antigas?', linhas: resumo.split('\n'), rotulo: 'Descartar conferências' })); if (r) avisa(r.feito);
            })}>Descartar conferências antigas…</button>
        </form>{propostas.dado?.propostas.map((p) => <button className="k-btn k-btn-ghost break-all" key={p.id} onClick={() => setUrl(p.url)}>Usar endereço proposto: {p.url}</button>)}</>}
        {pre && <><CartaoVerificacao cartao={pre.verificacao.cartao} />
            <details className="k-detalhe"><summary>Licença encontrada</summary><pre className="whitespace-pre-wrap break-words">{pre.licenca}</pre></details>
            <p>Endereços encontrados no texto: {pre.destinos.join(', ') || 'nenhum'}. Esta lista não libera acesso à internet.</p>
            <details className="k-detalhe"><summary>Detalhe técnico</summary><p>{pre.sha}</p>{pre.arquivos.map((a) => <p key={a.nome}>{a.nome} · {a.bytes} bytes</p>)}</details>
            {pre.verificacao.veredito !== 'nao_ligo' && <button className="k-btn k-btn-primary" disabled={ocupado} onClick={() => void age(async () => {
                const r = await doisTempos<{ feito: string; bloco?: unknown }>('mods/repositorios/instalar', { id: pre.id, sha: pre.sha }, (resumo) => confirma({ titulo: 'Instalar deste repositório?', linhas: resumo.split('\n'), rotulo: 'Confirmar instalação', perigo: true }));
                if (r) { setPre(null); avisa(r.feito); if (r.bloco) { prepararMcpDePacote(r.bloco); location.hash = '/config/conectores'; } }
            })}>Instalar após conferir…</button>}
            <button className="k-btn" disabled={ocupado} onClick={() => void age(async () => { await manda('mods/repositorios/descartar', { id: pre.id }); setPre(null); })}>Descartar conferência</button>
        </>}
        {erro && <p role="alert" className="text-koema-danger">{erro}</p>}
    </section>;
}
