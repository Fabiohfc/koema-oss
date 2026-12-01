import { useEffect, useRef, useState } from 'react';
import { comToken, posta } from './api';

const ROTA = 'h/plano/revisar-diff';
const REGRAS = {
    teste_focado: 'Marca textual de teste focado (.only)',
    teste_omitido: 'Marca textual de teste omitido (.skip)',
    conflito_textual: 'Marcador textual de conflito',
};
type Relatorio = {
    base: string;
    commit: string;
    shaDiff: string;
    parcial: boolean;
    achados: { arquivo: string; linha: number; regra: keyof typeof REGRAS; shaLinha: string }[];
};

export default function RevisaoDiff({ sessao, plano }: { sessao: string; plano: string }) {
    const [repos, recebeRepos] = useState<string[] | null>(null);
    const [repo, escolhe] = useState('');
    const [ocupada, ocupa] = useState(false);
    const [dado, recebe] = useState<Relatorio | null>(null);
    const [erro, falha] = useState('');
    const pedido = useRef<AbortController | null>(null);

    useEffect(() => {
        const controle = new AbortController();
        void (async () => {
            try {
                const r = await comToken('/api/k/' + ROTA + '/repositorios', { signal: controle.signal });
                if (!r.ok) throw new Error();
                const { repositorios }: { repositorios: string[] } = await r.json();
                if (!controle.signal.aborted) recebeRepos(repositorios);
            } catch {
                if (!controle.signal.aborted) falha('Não consegui listar os repositórios cadastrados.');
            }
        })();
        return () => { controle.abort(); pedido.current?.abort(); };
    }, []);

    async function revisar() {
        if (!repo || pedido.current && !pedido.current.signal.aborted) return;
        const controle = new AbortController();
        pedido.current = controle;
        ocupa(true); recebe(null); falha('');
        try {
            const r = await posta(ROTA, { sessao, plano, repositorio: repo }, controle.signal);
            const corpo = await r.json();
            if (controle.signal.aborted) return;
            if (r.ok) recebe(corpo as Relatorio);
            else falha(r.status === 409 || r.status === 422 || r.status === 404 ? corpo.erro : 'Não consegui revisar o diff local.');
        } catch {
            if (!controle.signal.aborted) falha('Não consegui revisar o diff local.');
        } finally {
            if (pedido.current === controle) { pedido.current = null; ocupa(false); }
        }
    }

    return (
        <div className="mt-2 border-b border-koema-line/20 pb-2" aria-label="Revisão local de diff">
            <p className="k-meta mb-1">Só alterações já commitadas, do primeiro pai ao HEAD. O plano e o repositório não mudam.</p>
            <div className="flex min-w-0 flex-wrap items-center gap-2">
                <select aria-label="Repositório da revisão" className="max-w-full min-w-0 rounded-k-sm bg-koema-line/[0.06] text-k-sm"
                    disabled={!repos?.length} value={repo} onChange={e => {
                        pedido.current?.abort(); pedido.current = null;
                        ocupa(false); escolhe(e.target.value); recebe(null); falha('');
                    }}>
                    <option value="">{repos && !repos.length ? 'Nenhum repositório cadastrado' : 'Escolher repositório'}</option>
                    {repos?.map(nome => <option key={nome} value={nome}>{nome}</option>)}
                </select>
                <button type="button" className="k-btn" disabled={!repo || ocupada} onClick={() => { void revisar(); }}>Revisar diff</button>
            </div>
            {ocupada && <p className="k-meta mt-1" role="status">Conferindo o diff local…</p>}
            {erro && <p className="k-meta mt-1" role="alert">{erro}</p>}
            {dado && <div className="mt-2" aria-label="Resultado da revisão do diff">
                <p className="k-meta" role="status">{dado.achados.length ? dado.achados.length + (dado.achados.length === 1 ? ' marca textual' : ' marcas textuais') : 'Nenhum achado neste recorte'}{dado.parcial ? ' · recorte parcial' : ''}</p>
                <ul className="mt-1 divide-y divide-koema-line/15">
                    {dado.achados.map((a, i) => <li key={a.arquivo + ':' + a.linha + ':' + i} className="py-1 text-k-sm">
                        <code className="break-all">{a.arquivo}:{a.linha}</code> <span className="k-meta">{REGRAS[a.regra]}</span>
                        <details className="k-meta"><summary className="cursor-pointer">Prova desta linha</summary><code className="break-all">SHA-256 {a.shaLinha}</code></details>
                    </li>)}
                </ul>
                <details className="mt-1 k-meta">
                    <summary className="cursor-pointer">Prova do diff</summary>
                    <p>Marca textual não confirma que o código esteja ativo. Binários e caminhos fora do recorte não são examinados.</p>
                    <p className="break-all">Base <code>{dado.base}</code></p>
                    <p className="break-all">Commit <code>{dado.commit}</code></p>
                    <p className="break-all">SHA-256 do diff <code>{dado.shaDiff}</code></p>
                </details>
            </div>}
        </div>
    );
}
