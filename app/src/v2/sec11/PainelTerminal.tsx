// Onda 19b · o miolo do terminal acoplado: escolhe a sessão, "Assumir o terminal da Koema" (a sessão que ela usou por último nesta
// conversa), dividir, e o atalho para a tela cheia. As sessões e a confirmação de abrir são as mesmas da tela Terminal.
import { useRota, casa } from '../api';
import { Vazio } from '../kit';
import { Maximize2, X, Plus } from 'lucide-react';
import { Paineis, comConfirmacao, type Catalogo, type Sessao } from '../Terminal';
import { useAcoplado, fechaTerminal, escolheSessao } from './acoplado';
import { sessaoDaKoema } from './logica';

export default function PainelTerminal({ chamadas }: { chamadas: { nome: string | null; args?: unknown; resumo?: string }[] }) {
    const a = useAcoplado(), lista = useRota<{ sessoes: Sessao[] }>('o2/terminal/sessoes', 4000), cat = useRota<Catalogo>('o2/terminal/catalogo');
    const sessoes = lista.dado?.sessoes || [], doApp = sessoes.filter((x) => x.do_app), outras = sessoes.filter((x) => !x.do_app);
    // Onda 29c (defeito 3): sem sessão escolhida (ou a escolhida sumiu), o painel NUNCA cai sozinho numa sessão de FORA do app — só na
    // mais recente que o próprio app abriu. Uma sessão de fora só aparece se a pessoa a escolher de propósito (dropdown acima, ou a
    // lista dobrada "Outros terminais deste computador" no estado vazio); essa escolha continua valendo enquanto durar (`a.sessao`).
    const recente = [...doApp].sort((x, y) => (y.criada ?? 0) - (x.criada ?? 0))[0];
    const s = sessoes.find((x) => x.nome === a.sessao) || recente;
    const daKoema = sessaoDaKoema(chamadas), viva = sessoes.find((x) => x.nome === daKoema);
    const abre = async () => {
        const l = cat.dado?.lancadores.find((x) => x.id === 'shell' && x.instalado) || cat.dado?.lancadores.find((x) => x.instalado), pasta = cat.dado?.raizes[0];
        if (!l || !pasta) return;
        const d = await comConfirmacao('abrir', { lancador: l.id, pasta }, 'Abrir um terminal?', 'Abrir o terminal');
        if (d) { lista.denovo(); escolheSessao(String(d.sessao)); }
    };
    const icone = 'k-icone !w-7 !h-7';
    return <>
        <header className="shrink-0 mb-2 flex flex-wrap items-center gap-1.5">
            <b className="text-k-sm font-semibold text-koema-text">Terminal</b>
            {/* onda 29c (defeito 3): só aparece com um terminal de fato selecionado — sem isto, o <select> HTML, sem opção vazia, mostrava a
                primeira sessão da lista (de fora, nos testes) como "escolhida" mesmo com o painel vazio: a seta dizia uma coisa, o corpo outra. */}
            {s && <select aria-label="Sessão do terminal" value={s.nome} onChange={(e) => escolheSessao(e.target.value)} className="h-7 min-w-0 flex-1 basis-[120px] max-w-[220px] px-2 rounded-k-sm bg-koema-line/[0.07] text-k-xs text-koema-text">
                {sessoes.map((x) => <option key={x.nome} value={x.nome}>{x.nome}{x.do_app ? '' : ' (leitura)'}</option>)}</select>}
            <span className="ml-auto flex items-center gap-0.5">
                <button className={icone} aria-label="Abrir outro terminal" title={cat.dado?.raizes[0] ? `Abre um terminal em ${casa(cat.dado.raizes[0])}; o servidor confirma antes` : 'Abrir outro terminal'} disabled={!cat.dado} onClick={() => void abre()}><Plus size={14} /></button>
                <a className={icone} aria-label="Abrir o terminal em tela cheia" title="Tela cheia" href={s ? `#/terminal/${encodeURIComponent(s.nome)}` : '#/terminal'}><Maximize2 size={14} /></a>
                <button className={icone} aria-label="Fechar o terminal ao lado da conversa" title="Fechar o painel (o terminal continua rodando)" onClick={fechaTerminal}><X size={14} /></button>
            </span>
            {/* a sessão que a Koema usou por último nesta conversa: um clique e o painel passa a mostrar (e a escrever) nela */}
            <button data-assumir className="k-btn k-btn-sm basis-full sm:basis-auto" disabled={!viva || viva.nome === s?.nome}
                title={!daKoema ? 'A Koema ainda não usou um terminal nesta conversa' : !viva ? `O terminal ${daKoema} não está mais aberto` : viva.nome === s?.nome ? 'Este painel já está no terminal que a Koema usou' : `Passa este painel para ${viva.nome}: você vê e digita na mesma sessão em que a Koema está trabalhando`}
                onClick={() => viva && escolheSessao(viva.nome)}>{viva && viva.nome === s?.nome ? 'No terminal da Koema' : 'Assumir o terminal da Koema'}</button>
        </header>
        {lista.erro ? <Vazio erro titulo="Não consegui consultar os terminais" sub="O serviço local não respondeu a esta consulta." acao={<button className="k-btn" onClick={lista.denovo}>Tentar novamente</button>} />
            : !lista.dado ? <p role="status" className="k-meta p-2">Lendo os terminais…</p>
                : s ? <Paineis key={s.nome} sessoes={sessoes} s={s} compacto empilha />
                    // onda 29c (defeito 3): sem terminal do app aberto nesta conversa, o estado vazio oferece "Abrir terminal" e, dobrada
                    // (quem quiser olhar de propósito), a lista das sessões de fora — nenhuma delas aparece sozinha na tela.
                    : <div data-vazio-terminal className="flex-1 min-h-0 overflow-y-auto rounded-k-lg border border-dashed border-koema-line/20 flex flex-col items-center justify-center gap-2 p-3">
                        <Vazio titulo="Nenhum terminal aberto" sub="Abra um aqui e ele fica ao lado da conversa. Fechar o painel não encerra o terminal." acao={<button className="k-btn k-btn-primary" disabled={!cat.dado} onClick={() => void abre()}>Abrir um terminal</button>} />
                        {outras.length > 0 && <details className="k-detalhe w-full text-center">
                            <summary>{outras.length === 1 ? 'Outro terminal deste computador' : `Outros terminais deste computador (${outras.length})`}</summary>
                            <ul className="mt-1 text-left">{outras.map((x) => <li key={x.nome}><button data-outro-terminal={x.nome} className="k-btn k-btn-sm k-btn-ghost w-full justify-start" title={`${x.nome} · sessão que já existia, fora do app: abre só leitura`} onClick={() => escolheSessao(x.nome)}>{x.nome} <span className="k-meta">leitura</span></button></li>)}</ul>
                        </details>}
                    </div>}
    </>;
}
