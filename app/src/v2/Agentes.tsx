// Para Fábio: ver quem está trabalhando em quê, agora.
// Destaque: agentes como pessoas, com identidade própria e conversa ao lado.
// Variação 2 / movimento 3 / densidade 5; sistema de tokens da Koema.
import { useEffect, useState } from 'react';
import { useVivo, ha, casa, agoraMs, semMarca } from './api';
import Sala, { ColegasInicio } from './Sala';
import Tarefas from './Tarefas';
import type { Tmux } from './api';
import { Vazio, Esqueleto, Fonte, Detalhe, avisa } from './kit';
import Avatar from './agentes/Avatar';
import { Bolha, LinhaPessoa } from './agentes/ConversaAgente';
import Progresso, { Presencas } from './agentes/Progresso';
import { pessoas, ultimaFala, estadoTerminal } from './agentes/modelo';
const TECLA: [RegExp, string][] = [[/enter/i, 'você apertar Enter'], [/y\/n|proceed|allow/i, 'você responder sim ou não']];

/** Estado da sessão em uma frase, derivado só do que a ponte leu do terminal. */
const estado = (s: Tmux, recente: boolean): [string, string] => {
    const fala = ultimaFala(s.tela);
    if (s.precisa) {
        const k = s.nome + s.precisa, av = aviso(s.tela);
        if (!fixa.has(k)) fixa.set(k, [av && `O aviso começa assim: “${av}”`, fala && `Antes de parar: ${fala}`].filter(Boolean).join(' · '));
        return [`Parou num aviso e espera ${TECLA.find(([r]) => r.test(s.precisa!))?.[1] || 'uma tecla sua'}.`, fixa.get(k)!];
    }
    if (recente) return ['Trabalhando agora.', fala];
    return [`Sem atividade ${ha(s.atividade)}.`, fala ? `Última fala: ${fala}` : 'Sem fala do agente nas últimas linhas do terminal.'];
};

/** O aviso em que a sessão parou: a primeira linha do bloco que vem depois da última régua do terminal. */
const aviso = (tela: string[]) => { const i = tela.map((l) => /^[─━-]{10,}/.test(l.trim())).lastIndexOf(true); return i >= 0 ? (tela[i + 1] || '').trim() : ''; };
// A marca de narração pisca no terminal, então a "última fala" de uma sessão parada mudava entre leituras: a frase fica a que foi lida primeiro enquanto o aviso for o mesmo.
const fixa = new Map<string, string>();

const copia = (texto: string) => navigator.clipboard.writeText(texto).then(() => avisa('Comando copiado. Cole num terminal.'), () => avisa('Não deu para copiar; selecione o comando à mão.', true));

function Sessao({ s }: { s: Tmux }) {
    const recente = agoraMs() - s.atividade < 90e3, [frase, sub] = estado(s, recente), cmd = `tmux attach -t ${s.nome}`;
    return (
        <article>
            <header className="av-cabecalho">
                <Avatar id={s.nome} nome={s.nome} estado={estadoTerminal(s, agoraMs())} />
                <div className="min-w-0"><h2>{s.pasta?.split('/').filter(Boolean).pop() || s.nome}</h2><p>{s.nome} · aberta {ha(s.criada)}</p></div>
                <span className="av-papel ml-auto">{s.precisa ? 'esperando você' : recente ? 'trabalhando' : 'parado'}</span>
            </header>
            <Bolha nome={s.nome}>{sub || frase}</Bolha>
            <p className="k-meta">{frase}</p>
            {recente && !s.precisa && <div className="av-atividade"><Avatar id={s.nome} nome={s.nome} estado="trabalhando" /><span>{s.comando || 'Atividade no terminal'} · trabalhando agora</span></div>}
            <div className="mt-4 flex flex-wrap items-center gap-2">
                <a className="k-btn k-btn-primary" href={`#/terminal/${encodeURIComponent(s.nome)}`}>Abrir terminal desta sessão</a>
                <button className="k-btn k-btn-sm" onClick={() => copia(cmd)}>Copiar comando para responder</button>
                <span className="k-meta">Sessões externas abrem só para leitura. A cópia do comando continua disponível para um terminal externo.</span>
            </div>
            <Detalhe className="mt-3" rotulo={`Ver terminal (${s.tela.length} linha${s.tela.length === 1 ? '' : 's'})`}>
                <p className="k-meta break-words">{[casa(s.pasta), s.comando].filter(Boolean).join(' · ') || 'fora do manifesto sessoes.tsv'} · para entrar: <code className="font-mono">{cmd}</code></p>
                <div className="k-term px-3 py-2 overflow-x-auto" role="log" aria-label={`Últimas linhas de ${s.nome}`}>
                    {s.tela.length ? s.tela.map((l, i) => <div key={i} className="whitespace-pre">{l}</div>) : <div>(tela vazia)</div>}
                </div>
            </Detalhe>
        </article>
    );
}

/** Onda ação (item 3): a Sala entra como aba AO LADO das sessões; a aba de sempre continua sendo a que abre. Endereço direto: #/agentes/sala. */
export default function Agentes() {
    // núcleo 2 (item 3): terceira aba, Tarefas (#/agentes/tarefas e #/agentes/tarefas/<conversa>); a aba de sempre continua sendo a que abre
    // R2 (26/11): o OpenBot virou colega fixo da Sala; o endereço antigo da aba abre a Sala com ele selecionado.
    if (window.location.hash.startsWith('#/agentes/openbot')) window.history.replaceState(null, '', '#/agentes/sala/colega/openbot');
    const abaDoHash = () => (window.location.hash.startsWith('#/agentes/sala') ? 'sala' : window.location.hash.startsWith('#/agentes/tarefas') ? 'tarefas' : 'sessoes');
    const [aba, setAba] = useState<'sessoes' | 'sala' | 'tarefas'>(abaDoHash);
    useEffect(() => { const f = () => { if (window.location.hash.startsWith('#/agentes')) setAba(abaDoHash()); }; window.addEventListener('hashchange', f); return () => window.removeEventListener('hashchange', f); }, []);
    // P1-7: padding-bottom para evitar que a barra de status cubra a última fileira em 1280.
    return <div className="av-tela pb-16">
        <div role="tablist" aria-label="Agentes, Sala e Tarefas" className="inline-flex p-0.5 mb-3 rounded-k-md bg-koema-line/[0.07] select-none">
            {([['sessoes', 'Sessões'], ['sala', 'Sala'], ['tarefas', 'Tarefas']] as const).map(([id, nome]) => <button key={id} role="tab" id={`agentes-tab-${id}`} aria-controls="agentes-painel" tabIndex={aba === id ? 0 : -1} aria-selected={aba === id} onKeyDown={(e) => {
                    const ids = ['sessoes', 'sala', 'tarefas'] as const;
                    const n = ids.indexOf(id);
                    const proxima = e.key === 'ArrowRight' ? ids[(n + 1) % ids.length] : e.key === 'ArrowLeft' ? ids[(n + ids.length - 1) % ids.length] : e.key === 'Home' ? ids[0] : e.key === 'End' ? ids[ids.length - 1] : null;
                    if (proxima) { e.preventDefault(); document.getElementById(`agentes-tab-${proxima}`)?.click(); document.getElementById(`agentes-tab-${proxima}`)?.focus(); }
                }} onClick={() => { setAba(id); window.history.replaceState(null, '', id === 'sessoes' ? '#/agentes' : `#/agentes/${id}`); window.dispatchEvent(new HashChangeEvent('hashchange')); }}
                className={`min-h-[30px] px-3 text-k-sm rounded-k-sm ${aba === id ? 'bg-koema-surface text-koema-text font-medium shadow-k1' : 'text-koema-muted hover:text-koema-text'}`}>{nome}</button>)}
        </div>
        {/* 24/11: abas no topo; com a lista de colegas antes, o OpenBot ficava no fim da página */}
        {aba === 'sessoes' && <ColegasInicio />}
        <div id="agentes-painel" role="tabpanel" aria-labelledby={`agentes-tab-${aba}`}>{aba === 'sala' ? <Sala /> : aba === 'tarefas' ? <Tarefas /> : <Detalhe rotulo="Sessões de agentes e histórico"><Sessoes /></Detalhe>}</div>
    </div>;
}
function Sessoes() {
    const { agentes: d, carregou, recarrega, semConexao } = useVivo();
    const [selecionado, seleciona] = useState('');
    if (!d) return carregou ? <Vazio erro titulo="Sem dados dos agentes" sub="O serviço local que alimenta esta tela não respondeu." acao={<button className="k-btn" onClick={recarrega}>Tentar de novo</button>} /> : <Esqueleto />;
    const lista = pessoas(d, agoraMs());
    const pessoa = lista.find((p) => p.id === selecionado) ?? lista.find((p) => p.estado === 'esperando') ?? lista[0];
    return <div className="space-y-3">
        {semConexao && <p role="status" className="k-meta">A atualização parou. Os estados visíveis podem estar desatualizados. <button className="underline" onClick={recarrega}>Tentar de novo</button></p>}
        <div className="av-layout">
            <aside className="av-lista" aria-label="Conversas dos agentes">
                {['Terminais abertos', 'Sessões em 24 h', 'Conversas recentes'].map((grupo) => <section key={grupo} aria-label={grupo}>
                    <h2 className="av-grupo">{grupo} <span className="av-hora">{lista.filter((p) => p.grupo === grupo).length}</span></h2>
                    {grupo === 'Terminais abertos' && !d.tmux?.length && <p className="k-meta px-2 py-3">Nenhum terminal de agente aberto agora</p>}
                    {lista.filter((p) => p.grupo === grupo).map((p) => <LinhaPessoa key={p.id} id={p.avatarId} nome={p.nome} papel={p.papel} previa={semMarca(p.previa)} hora={ha(p.em)} estado={p.estado} selecionada={pessoa?.id === p.id} aoAbrir={() => seleciona(p.id)} />)}
                    {grupo !== 'Terminais abertos' && !lista.some((p) => p.grupo === grupo) && <p className="k-meta px-2">Nenhum registro.</p>}
                </section>)}
                {!!d.antigas && <p className="k-meta px-2 mt-4">{d.antigas} sessões mais antigas fora da lista.</p>}
            </aside>
            <div className="av-conversa">
                {pessoa?.terminal ? <Sessao key={pessoa.id} s={pessoa.terminal} /> : pessoa ? <article>
                    <header className="av-cabecalho"><Avatar id={pessoa.avatarId} nome={pessoa.nome} estado={pessoa.estado} /><div className="min-w-0"><h2>{pessoa.nome}</h2><p>{pessoa.papel} · {ha(pessoa.em)} · {pessoa.estado === 'esperando' ? 'esperando você' : pessoa.estado}</p></div></header>
                    <Bolha dono={pessoa.dono} nome={pessoa.dono ? 'Você' : pessoa.grupo === 'Sessões em 24 h' ? 'Último comando registrado' : pessoa.nome}>{semMarca(pessoa.previa)}</Bolha>
                </article> : <Vazio titulo="Nenhum terminal de agente aberto agora" sub="As conversas e a atividade aparecem aqui quando houver registros." />}
                <Detalhe rotulo="Presenças e progresso das tarefas"><Presencas /><Progresso /></Detalhe>
                <p className="av-legenda mt-4">Para responder a uma sessão, abra o terminal. Colegas e suas falas ficam na aba Sala.</p>
            </div>
        </div>
        <Fonte partes={[d.fontes?.tmux, casa(d.fontes?.sessoes), casa(d.fontes?.claude)]} />
    </div>;
}
