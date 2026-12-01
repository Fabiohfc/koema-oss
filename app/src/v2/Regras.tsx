// Configurações › Regras e › Sessões (rodada 6; a seção chama-se "Regras", como o texto da regra que o servidor grava). Regra "Sempre" só nasce no cartão de aprovação da conversa;
// aqui ela é vista e revogada (não existe editar). Sessões: exportar a trajetória de uma conversa para arquivo.
import { useEffect, useState } from 'react';
import { useRota, manda, pega, ha, hora, diaMes, casa, erroLegivel, semNomeTecnico, plural, rotuloFerramenta, num } from './api';
import { Vazio, Esqueleto, Detalhe, confirma, avisa } from './kit';
import { carregaSessoes } from './conversas';

interface Regra { id: string; ferramenta: string; alvo: { tipo: 'arquivo' | 'pasta' | 'ferramenta'; caminho?: string }; origem: { sessao: string }; criada: number; vale_de: number; expira: number; teto_dia: number;
    estado: 'aguardando' | 'vigente' | 'vencida' | 'revogada' | 'adulterada'; usos: number; usos_24h: number; ultimo_uso: number | null }
interface NestaSessao { sessao: string; titulo: string; ferramentas: string[]; desde: number }
interface Resp { ligadas: boolean; motivo?: string; vigentes: Regra[]; historico: Regra[]; nesta_sessao?: NestaSessao[]; sessoes_indisponiveis?: number }
const quando = (t: number) => `${diaMes(t)} às ${hora(t)}`;
const alvo = (r: Regra) => (r.alvo.tipo === 'ferramenta' ? 'toda chamada' : `${r.alvo.tipo === 'pasta' ? 'a pasta' : 'o arquivo'} ${casa(r.alvo.caminho)}`);

export function Regras() {
    const { dado, erro, denovo } = useRota<Resp>('h/regras', 5000);
    const ptEstado = useRota<{ ativo: boolean; desde?: number }>('h/regras/perguntar-tudo', 5000);
    if (!dado) return erro ? <div className="k-card"><Vazio erro titulo="Sem dados das regras" sub="O serviço local não respondeu." acao={<button className="k-btn" onClick={denovo}>Tentar de novo</button>} /></div> : <Esqueleto linhas={2} oQue="a lista de regras" />;
    const perguntarTudoAtivo = !!ptEstado.dado?.ativo;
    const perguntarTudoDesde = ptEstado.dado?.desde || 0;
    const alternaPerguntarTudo = async () => {
        if (perguntarTudoAtivo) {
            const resumo = 'Desligar "Perguntar tudo" reativa as regras vigentes. A próxima escrita volta a seguir as regras existentes.';
            if (!(await confirma({ titulo: 'Desligar "Perguntar tudo"?', linhas: [resumo], rotulo: 'Desligar', perigo: true }))) return;
        }
        manda('h/regras/perguntar-tudo', { ativo: !perguntarTudoAtivo }).then(() => { avisa(perguntarTudoAtivo ? '"Perguntar tudo" desligado: regras voltam a valer.' : '"Perguntar tudo" ligado: toda escrita pede o cartão.'); ptEstado.denovo(); }, (e) => avisa(`Não deu: ${erroLegivel(e)}.`, true));
    };
    const revoga = async (corpo: { id: string } | { todas: true }, linhas: string[]) => {
        if (!(await confirma({ titulo: 'id' in corpo ? 'Revogar esta regra?' : 'Revogar todas as regras?', linhas: [...linhas, 'A próxima escrita volta a pedir o cartão de aprovação. Não dá para desfazer; para ter a regra de novo, crie outra no cartão.'], rotulo: 'id' in corpo ? 'Revogar' : 'Revogar todas', perigo: true }))) return;
        manda('h/regras/revogar', corpo).then(() => { window.dispatchEvent(new Event('koema-vivo')); avisa('id' in corpo ? 'Regra revogada.' : 'Todas as regras foram revogadas.'); denovo(); }, (e) => avisa(`Não deu: ${erroLegivel(e)}.`, true));
    };
    // "Nesta sessão" não é regra, mas também dispensa o cartão (só na conversa em que foi dado): aparece aqui para a tela não afirmar o que não é verdade.
    const nesta = dado.nesta_sessao || [];
    const indisponiveis = dado.sessoes_indisponiveis || 0;
    const cancela = (s: NestaSessao) => manda('h/concessao/cancelar', { sessao: s.sessao }).then(() => { avisa('Cancelado: a próxima escrita dessa conversa volta a pedir o cartão.'); denovo(); }, (e) => avisa(`Não deu: ${erroLegivel(e)}.`, true));
    const valendo = dado.vigentes.filter((r) => r.estado === 'vigente').length;
    const linha = (r: Regra, vigente: boolean) => <div key={r.id} className="k-rowline py-3 flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1 basis-[260px]">
            <p className="text-koema-text break-words">Pode {semNomeTecnico(r.ferramenta)} sem pedir: {alvo(r)}</p>
            <p className="k-meta break-words">{r.estado === 'aguardando' ? `ainda não vale: começa às ${hora(r.vale_de)}` : r.estado === 'vigente' ? `vale até ${quando(r.expira)}` : r.estado === 'vencida' ? `venceu em ${quando(r.expira)}` : r.estado === 'revogada' ? 'revogada por você' : 'alterada por fora do app: não vale'}
                {' · '}{r.usos ? `${plural(r.usos, 'uso', 'usos')} no total (${r.usos_24h} de ${r.teto_dia} nas últimas 24 h) · último ${ha(r.ultimo_uso)}` : `nunca usada · até ${r.teto_dia} usos a cada 24 h`}</p>
            <p className="k-meta">criada em {quando(r.criada)} · <a className="underline" href={`#/conversa/${r.origem.sessao}`}>abrir a conversa de origem</a></p>
        </div>
        {vigente && <button className="k-btn k-btn-sm k-btn-danger" onClick={() => void revoga({ id: r.id }, [`Pode ${semNomeTecnico(r.ferramenta)} sem pedir: ${alvo(r)}`])}>Revogar</button>}
    </div>;
    // Onda 17L item 7: texto nunca vaza do bloco — overflow hidden + ellipsis em todas as linhas.
    return <div className="min-w-0 overflow-hidden">
        <div className="k-card mb-4 flex flex-wrap items-center gap-x-4 gap-y-2 p-4 overflow-hidden min-w-0">
            <div className="min-w-0 flex-1 basis-[260px] overflow-hidden">
                <p className="text-koema-text font-medium truncate overflow-hidden text-ellipsis whitespace-nowrap" title="Perguntar tudo">Perguntar tudo</p>
                <p className="k-meta break-words overflow-hidden text-ellipsis line-clamp-2" title={perguntarTudoAtivo ? `Ligado desde ${quando(perguntarTudoDesde)} · toda escrita pede o cartão, regras ignoradas.` : 'Desligado · as regras vigentes abaixo são aplicadas normalmente.'}>{perguntarTudoAtivo ? `Ligado desde ${quando(perguntarTudoDesde)} · toda escrita pede o cartão, regras ignoradas.` : 'Desligado · as regras vigentes abaixo são aplicadas normalmente.'}</p>
            </div>
            <button className={`k-btn k-btn-sm shrink-0 ${perguntarTudoAtivo ? 'k-btn-danger' : ''}`} onClick={() => void alternaPerguntarTudo()}>{perguntarTudoAtivo ? 'Desligar' : 'Ligar'}</button>
        </div>
        <p className="text-k-sm text-koema-muted">Uma regra nasce quando você responde “Sempre” num cartão de aprovação da conversa. Ela dispensa o cartão para um alvo, por um tempo e até um número de usos. Regra não se edita: revogue e crie outra.</p>
        {!dado.ligadas ? <div className="k-card mt-4"><Vazio titulo="Regras desligadas" sub={/não existe/.test(dado.motivo || '') ? 'Elas só ligam com a escrita liberada. Para liberar, crie a pasta ~/Koema-area (no terminal: mkdir ~/Koema-area) e reabra o app.' : /só leitura/.test(dado.motivo || '') ? 'Esta instância é só de verificação: aqui não há escrita nem regra.' : dado.motivo} /></div>
            : dado.vigentes.length === 0 ? <div className="k-card mt-4"><Vazio titulo="Nenhuma regra em vigor" sub={nesta.length ? `Sem regra, a escrita pede o cartão de aprovação, menos ${nesta.length === 1 ? 'na conversa abaixo' : 'nas conversas abaixo'}, em que você respondeu “Nesta sessão”.` : indisponiveis ? 'Não há regra nem permissão “Nesta sessão” confirmada na lista.' : 'Sem regra e sem “Nesta sessão” em vigor, toda escrita da Koema pede o cartão de aprovação.'} /></div>
                : <><div className="mt-4 flex items-center gap-3"><p className="k-label">{[valendo && plural(valendo, 'regra em vigor', 'regras em vigor'), dado.vigentes.length - valendo && plural(dado.vigentes.length - valendo, 'criada, ainda não vale', 'criadas, ainda não valem')].filter(Boolean).join(' · ')}</p><button className="k-btn k-btn-sm ml-auto" onClick={() => void revoga({ todas: true }, [`${plural(dado.vigentes.length, 'regra', 'regras')} em vigor`])}>Revogar todas</button></div>
                    <div className="mt-1">{dado.vigentes.map((r) => linha(r, true))}</div></>}
        {indisponiveis > 0 && <p className="k-meta mt-4" role="status">{plural(indisponiveis, 'sessão não pôde ser conferida', 'sessões não puderam ser conferidas')}. As permissões “Nesta sessão” desses registros não foram mostradas.</p>}
        {nesta.length > 0 && <section aria-label="Nesta sessão em vigor" className="mt-5">
            <p className="k-label">“Nesta sessão” em vigor · {plural(nesta.length, 'conversa', 'conversas')}</p>
            <p className="k-meta mt-1">Resposta “Nesta sessão” a um cartão: vale só naquela conversa, sem prazo, até você cancelar ou a conversa ler conteúdo de fora.</p>
            <div className="mt-1">{nesta.map((s) => <div key={s.sessao} className="k-rowline py-3 flex flex-wrap items-center gap-x-4 gap-y-2">
                <div className="min-w-0 flex-1 basis-[260px]">
                    <p className="text-koema-text break-words">Pode {s.ferramentas.map(semNomeTecnico).join(', ')} sem pedir, só na conversa “{s.titulo || 'sem título'}”</p>
                    <p className="k-meta">desde {quando(s.desde)} · <a className="underline" href={`#/conversa/${s.sessao}`}>abrir a conversa</a></p>
                </div>
                <button className="k-btn k-btn-sm" onClick={() => void cancela(s)}>Cancelar</button>
            </div>)}</div>
        </section>}
        {dado.historico.length > 0 && <Detalhe className="mt-4" rotulo={`Regras que já não valem (${dado.historico.length})`}>{dado.historico.map((r) => linha(r, false))}</Detalhe>}
    </div>;
}

interface Sessao { sessao: string; titulo: string; turnos: number; atualizado: number | null }

/** Onda uso diário (item 7): a trajetória da sessão na tela, um evento por linha, com busca por ferramenta, arquivo ou tipo. É a mesma
 *  leitura sem conteúdo que a exportação usa (`h/trajetoria`): nomes, resultados, tempos e caminhos; o texto da conversa não vem. */
interface TChamada { nome: string; tipo: string; resultado: string; ms: number | null; seq: [number, number | null] } // seq: [onde começou, onde fechou]
interface TTurno { turno: number; inicio: number; desfecho: string; chamadas: TChamada[]; aprovacoes: { seq: number; ferramenta: string; resposta: string }[]; arquivos: { seq: number; caminho: string; acao: string }[]; efeitos: { seq: number; tipo: string }[] }
const RES: Record<string, string> = { ok: 'deu certo', falha: 'falhou', recusada: 'recusada pelo servidor', negada: 'negada', pulada: 'pulada', interrompida: 'interrompida', rodando: 'rodando' };
const RESP: Record<string, string> = { negar: 'negada', uma_vez: 'aprovada uma vez', sessao: 'aprovada nesta sessão', sempre: 'aprovada com regra Sempre', pendente: 'esperando resposta' };
function Trajetoria({ sessao }: { sessao: string }) {
    const [t, setT] = useState<{ turnos: TTurno[] } | string | null>(null), [q, setQ] = useState('');
    useEffect(() => { pega<{ turnos: TTurno[] }>(`h/trajetoria?id=${sessao}`).then(setT, (e) => setT(`Não deu para ler a trajetória: ${erroLegivel(e)}.`)); }, [sessao]);
    if (t === null) return <p className="k-meta mt-2" role="status">Lendo a trajetória…</p>;
    if (typeof t === 'string') return <p role="alert" className="mt-2 text-k-sm text-koema-danger">{t}</p>;
    const linhas = t.turnos.flatMap((x) => [
        ...x.chamadas.filter((c) => c.tipo === 'ferramenta').map((c) => ({ seq: c.seq[0], turno: x.turno, texto: `${rotuloFerramenta(c.nome)} · ${RES[c.resultado] || c.resultado}${c.ms != null ? ` · ${num(c.ms)} ms` : ''}`, busca: `${c.nome} ${rotuloFerramenta(c.nome)} ${c.resultado} ferramenta` })),
        ...x.aprovacoes.map((a) => ({ seq: a.seq, turno: x.turno, texto: `Cartão: ${rotuloFerramenta(a.ferramenta)} · ${RESP[a.resposta] || a.resposta}`, busca: `${a.ferramenta} ${rotuloFerramenta(a.ferramenta)} cartao aprovacao ${a.resposta}` })),
        ...x.arquivos.map((a) => ({ seq: a.seq, turno: x.turno, texto: `Arquivo ${a.acao}: ${casa(a.caminho)}`, busca: `${a.caminho} arquivo ${a.acao}` })),
        ...x.efeitos.map((f) => ({ seq: f.seq, turno: x.turno, texto: f.tipo === 'pendencia' ? 'Pendência criada' : f.tipo === 'terminal' ? 'Enviado a terminal' : 'Proposta de memória', busca: `${f.tipo} efeito` })),
    ]).sort((a, b) => a.seq - b.seq);
    const sem = (x: string) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(), termo = sem(q.trim());
    const achadas = termo ? linhas.filter((l) => sem(`${l.texto} ${l.busca}`).includes(termo)) : linhas;
    return <div data-trajetoria className="mt-2 basis-full">
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar ferramenta, arquivo ou cartão" aria-label="Buscar na trajetória"
            className="w-full h-8 px-2.5 rounded-k-sm bg-koema-line/[0.07] text-k-sm text-koema-text outline-none focus:outline focus:outline-2 focus:outline-koema-accent" />
        <p className="k-meta mt-1.5" role="status">{termo ? `${plural(achadas.length, 'evento', 'eventos')} de ${linhas.length} para “${q.trim()}”` : `${plural(linhas.length, 'evento', 'eventos')} em ${plural(t.turnos.length, 'turno', 'turnos')}`}</p>
        {linhas.length === 0 ? <p className="k-meta mt-1">Nenhuma ferramenta, cartão ou arquivo nesta sessão: só conversa.</p>
            : achadas.length === 0 ? <p className="k-meta mt-1">Nada com esse nome. A busca olha ferramentas, cartões, arquivos e efeitos; o texto da conversa não entra.</p>
                : <ol className="mt-1 max-h-72 overflow-y-auto">{achadas.map((l, i) => <li key={`${l.seq}-${i}`} className="k-rowline py-1.5 flex flex-wrap items-baseline gap-x-3 text-k-sm">
                    <span className="k-meta whitespace-nowrap shrink-0">turno {l.turno} · evento {l.seq}</span><span className="min-w-0 flex-1 basis-[200px] text-koema-text break-words">{l.texto}</span>
                    <a className="text-k-xs text-koema-accent underline" href={`#/conversa/${sessao}`} draggable={false}>Abrir a conversa</a></li>)}</ol>}
    </div>;
}
export function Sessoes() {
    const { dado, erro, denovo } = useRota<{ sessoes: Sessao[]; sessoes_indisponiveis?: number }>('h/sessoes'), tiradas = useRota<{ sessoes: Sessao[] }>('h/sessoes/ocultas');
    const volta = (s: Sessao) => manda('h/sessao/mostrar', { sessao: s.sessao }).then(() => { void carregaSessoes(); avisa('De volta à lista de conversas.'); denovo(); tiradas.denovo(); }, (e) => avisa(`Não deu: ${erroLegivel(e)}.`, true));
    const [com, setCom] = useState(false), [feitas, setFeitas] = useState<Record<string, string[]>>({}), [vendo, setVendo] = useState<string | null>(null);
    if (!dado) return erro ? <div className="k-card"><Vazio erro titulo="Sem dados das sessões" sub="O serviço local não respondeu." acao={<button className="k-btn" onClick={denovo}>Tentar de novo</button>} /></div> : <Esqueleto linhas={2} oQue="a lista de sessões" />;
    const lista = dado.sessoes.filter((s) => s.turnos > 0);
    const indisponiveis = dado.sessoes_indisponiveis || 0;
    const exporta = (s: Sessao) => manda<{ arquivos: string[] }>('h/trajetoria/exportar', { sessao: s.sessao, com_conteudo: com }).then((r) => { setFeitas((f) => ({ ...f, [s.sessao]: r.arquivos })); avisa('Trajetória exportada.'); }, (e) => avisa(`Não deu: ${erroLegivel(e)}.`, true));
    return <div>
        <p className="text-k-sm text-koema-muted">Cada conversa com a Koema é uma sessão com registro em disco. A trajetória é o resumo do que aconteceu nela: turnos, ferramentas, aprovações e arquivos alterados, em dois arquivos (dados e texto).</p>
        <label className="mt-3 flex items-start gap-2.5 text-k-sm text-koema-text"><input type="checkbox" className="mt-1" checked={com} onChange={(e) => setCom(e.target.checked)} />
            <span>Incluir o texto da conversa<span className="block k-meta">Desmarcado, o arquivo traz só tamanhos e códigos de conferência. Marcado, passa a ter o que foi escrito na conversa.</span></span></label>
        {indisponiveis > 0 && <p className="k-meta mt-3" role="status">{plural(indisponiveis, 'sessão não pôde ser conferida', 'sessões não puderam ser conferidas')} e não {indisponiveis === 1 ? 'aparece' : 'aparecem'} na lista.</p>}
        {lista.length === 0 ? <div className="k-card mt-4"><Vazio titulo={indisponiveis ? 'Nenhuma sessão confirmada' : 'Nenhuma sessão ainda'} sub={indisponiveis ? 'Os registros não conferidos continuam em disco.' : 'A primeira conversa cria a primeira sessão.'} /></div>
            : <div className="mt-3">{lista.map((s) => <div key={s.sessao} className="k-rowline py-3 flex flex-wrap items-center gap-x-4 gap-y-2">
                <div className="min-w-0 flex-1 basis-[240px]"><p className="text-koema-text truncate">{s.titulo || 'conversa sem título'}</p>
                    <p className="k-meta">{plural(s.turnos, 'turno', 'turnos')} · {ha(s.atualizado)}</p>
                    {feitas[s.sessao]?.map((a) => <p key={a} className="k-meta font-mono break-all">{casa(a)}</p>)}</div>
                <button className="k-btn k-btn-sm k-btn-ghost" aria-expanded={vendo === s.sessao} onClick={() => setVendo(vendo === s.sessao ? null : s.sessao)}>{vendo === s.sessao ? 'Fechar a trajetória' : 'Ver trajetória'}</button>
                <button className="k-btn k-btn-sm" onClick={() => void exporta(s)}>Exportar trajetória</button>
                {vendo === s.sessao && <Trajetoria key={s.sessao} sessao={s.sessao} />}
            </div>)}</div>}
        {!!tiradas.dado?.sessoes.length && <Detalhe className="mt-4" rotulo={`Conversas tiradas da lista (${tiradas.dado.sessoes.length})`}>
            <p className="k-meta">Saíram da lateral, mas o registro continua em disco. Trazer de volta devolve a conversa à lista, do jeito que estava.</p>
            {tiradas.dado.sessoes.map((s) => <div key={s.sessao} className="k-rowline py-3 flex flex-wrap items-center gap-x-4 gap-y-2">
                <div className="min-w-0 flex-1 basis-[240px]"><p className="text-koema-text truncate">{s.titulo || 'conversa sem título'}</p><p className="k-meta">{plural(s.turnos, 'turno', 'turnos')} · {ha(s.atualizado)}</p></div>
                <a className="k-btn k-btn-sm k-btn-ghost" href={`#/conversa/${s.sessao}`} draggable={false}>Abrir sem trazer</a>
                <button className="k-btn k-btn-sm" onClick={() => void volta(s)}>Trazer de volta</button>
            </div>)}
        </Detalhe>}
    </div>;
}
