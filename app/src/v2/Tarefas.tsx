// Onda núcleo 2 (item 3) · VISÃO ÚNICA DE TAREFA (Agentes › Tarefas). A tarefa é projeção de leitura do registro da conversa: esta tela só lê
// (`h/tarefas`, `h/tarefa`) e tem dois gestos com registro: "acompanhar como tarefa" e "encerrar" (marcar de novo reabre).
// Direção: para o dono saber, num lugar só, o que anda, o que espera por ele e o que parou; a única ação é abrir o ponto que espera decisão;
// o destaque é o bloqueio. Variação baixa, sem movimento, densidade média.
// Objetivo, etapa, bloqueio, comando, saída e entrega são DADO do registro: saem como texto (React escapa); nada de HTML cru nem markdown interpretado.
import { useEffect, useRef, useState } from 'react';
import { ListChecks } from 'lucide-react';
import { pega, manda, useRota, erroLegivel, plural, ha, hora, casa } from './api';
import { Chip, Vazio, Esqueleto, TituloTela, avisa, confirma } from './kit';
import type { Tom } from './kit';
import { loja } from './conversas';
import AgendaTarefas from './AgendaTarefas';

interface Bloqueio { tipo: 'cartao' | 'pergunta' | 'plano' | 'fila' | 'erro' | 'conferir'; texto: string; desde: number | null; prazo: number | null; turno: number | null; seq: number | null }
export interface Tarefa { sessao: string; objetivo: string; criterio: string | null; origem: string; estado: 'esperando' | 'andando' | 'parou' | 'concluida'; desde: number; atualizada: number;
    agenda?: { inicio: string | null; fim: string | null; rev: number; depende_de: { sessao: string; titulo?: string; concluida: boolean; indisponivel: boolean }[] };
    encerrada: { em: number; nota: string | null } | null; etapa: { n: number; de: number; texto: string; estado: string } | null; etapas_feitas: number; etapas_total: number; bloqueio: Bloqueio | null }
interface Detalhe extends Tarefa { etapas: { n: number; texto: string; estado: string }[]; tempo: { seq: number; em: number; turno: number | null; tipo: string; texto: string }[]; tempo_cortada: boolean;
    resultado: { arquivos: { turno: number; caminho: string; acao: string; bytes: number; desfeito: boolean }[]; comandos: { turno: number; comando: string; ok: boolean; resumo: string; saida: string }[];
        fontes: { turno: number; ferramenta: string; alvo: string; de_fora: boolean }[]; fontes_de_fora: string[]; entrega: { seq: number; turno: number; texto: string; cortada: boolean } | null } }
interface Lista { tarefas: Tarefa[]; por_estado: Record<string, number>; agenda_escrita?: boolean }
interface Dif { linhas: { t: string; s: string }[]; mais: number; menos: number; estado: string }

const ESTADO: Record<Tarefa['estado'], [Tom, string, string]> = { esperando: ['ambar', 'esperando você', 'Esperando você'], andando: ['azul', 'andando', 'Andando'], parou: ['vermelho', 'parou', 'Parou'], concluida: ['neutro', 'concluída', 'Concluídas'] };
const BLOQUEIO: Record<Bloqueio['tipo'], string> = { cartao: 'Pede a sua aprovação', pergunta: 'Fez uma pergunta', plano: 'Plano para você decidir', fila: 'Fila de mensagens parada', erro: 'Parou', conferir: 'Para você conferir' };
const ETAPA: Record<string, string> = { feita: 'feita', em_andamento: 'em andamento', pendente: 'por fazer', pulada: 'pulada', parou: 'parou', 'a decidir': 'espera o plano ser decidido' };
const TEMPO: Record<string, string> = { tarefa: 'Tarefa', pedido: 'Você pediu', resposta: 'Koema respondeu', plano: 'Plano', cartao: 'Aprovação', pergunta: 'Pergunta', arquivo: 'Arquivo', comando: 'Comando', efeito: 'Efeito', recusa: 'Recusa', erro: 'Parou' };
const irPara = (hash: string) => window.location.assign(hash); // troca só o endereço depois do '#': o roteador do app ouve a mudança
const abreNaConversa = (sessao: string, turno: number | null) => { if (turno) loja.irTurno = { sessao, turno }; irPara(`#/conversa/${encodeURIComponent(sessao)}`); };
const sessaoDoHash = () => decodeURIComponent(window.location.hash.match(/^#\/agentes\/tarefas\/([^/?]+)/)?.[1] ?? '');

function Diferenca({ sessao, turno, caminho }: { sessao: string; turno: number; caminho: string }) {
    const [d, setD] = useState<Dif | string | null>(null), [aberto, setAberto] = useState(false);
    const abre = () => { setAberto(!aberto); if (!aberto && !d) pega<Dif>(`h/diferenca?id=${sessao}&turno=${turno}&caminho=${encodeURIComponent(caminho)}`).then(setD, (e) => setD(`Não deu para abrir a diferença: ${erroLegivel(e)}.`)); };
    return <>
        <button type="button" data-diferenca className="text-koema-accent underline" aria-expanded={aberto} onClick={abre}>{aberto ? 'Fechar a diferença' : 'Ver a diferença'}</button>
        {aberto && (d === null ? <p className="k-meta">Abrindo…</p> : typeof d === 'string' ? <p role="alert" className="text-koema-danger">{d}</p>
            : <pre data-diferenca-texto className="mt-1 max-h-64 overflow-auto rounded-k-sm bg-koema-line/[0.06] p-2 text-k-xs whitespace-pre-wrap break-words">{d.linhas.map((l, i) => <span key={i} className={`block ${l.t === '+' ? 'text-koema-ok' : l.t === '-' ? 'text-koema-danger' : 'text-koema-muted'}`}>{l.t} {l.s}</span>)}<span className="block k-meta mt-1">+{d.mais} −{d.menos} · {d.estado}</span></pre>)}
    </>;
}

function Aberta({ sessao, fecha, mudou }: { sessao: string; fecha: () => void; mudou: () => void }) {
    const r = useRota<{ tarefa: Detalhe | null }>(`h/tarefa?id=${encodeURIComponent(sessao)}`, 6000), t = r.dado?.tarefa, ponto = useRef<HTMLDivElement>(null);
    const [crit, setCrit] = useState('');
    useEffect(() => { if (t?.bloqueio) ponto.current?.scrollIntoView({ block: 'nearest' }); }, [t?.sessao, t?.bloqueio?.seq]); // chegou do cartão em "Precisa de você": o ponto que espera decisão fica à vista
    const faz = (rota: 'encerrar' | 'marcar') => manda(`h/tarefa/${rota}`, { sessao }).then(() => { avisa(rota === 'encerrar' ? 'Tarefa encerrada. Fica no registro da conversa.' : 'Tarefa reaberta.'); r.denovo(); mudou(); }, (e) => avisa(`Não deu: ${erroLegivel(e)}.`, true));
    const encerra = async () => { if (await confirma({ titulo: 'Encerrar esta tarefa?', linhas: ['A conversa e tudo o que foi feito continuam como estão. A tarefa vai para "Concluídas" e dá para reabrir.'], rotulo: 'Encerrar a tarefa' })) void faz('encerrar'); };
    if (r.dado && !t) return <Vazio titulo="Esta conversa não é acompanhada como tarefa" sub="Abra a conversa e use “Acompanhar como tarefa”." acao={<button className="k-btn k-btn-sm" onClick={fecha}>Voltar às tarefas</button>} />;
    if (!t) return <Esqueleto oQue="a tarefa" />;
    const [tom, rotulo] = ESTADO[t.estado], R = t.resultado;
    return <article data-tarefa-aberta={t.sessao} className="space-y-4 text-k-sm">
        <header className="space-y-1.5">
            <p><button className="text-koema-accent underline" onClick={fecha}>Todas as tarefas</button></p>
            <h2 data-tarefa-objetivo className="text-k-lg font-semibold text-koema-text break-words">{t.objetivo}</h2>
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-koema-muted"><Chip tom={tom} ponto>{rotulo}</Chip><span>{t.etapas_feitas} de {plural(t.etapas_total, 'etapa feita', 'etapas feitas')}</span><span>· começou {ha(t.desde)}</span><span>· última atividade {ha(t.atualizada)}</span></p>
            <p className="text-koema-text"><span className="k-label mr-1.5">Critério de pronto</span>{t.criterio ?? <span className="text-koema-muted">não informado</span>}</p>
            {!t.encerrada && <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); const c = crit.trim(); if (c) void manda('h/tarefa/marcar', { sessao, criterio: c }).then(() => { setCrit(''); avisa('Critério de pronto guardado no registro da conversa.'); r.denovo(); }, (er) => avisa(`Não deu: ${erroLegivel(er)}.`, true)); }}>
                <input data-criterio aria-label="Critério de pronto desta tarefa" value={crit} maxLength={300} onChange={(e) => setCrit(e.target.value)} placeholder={t.criterio ? 'Trocar o critério de pronto' : 'Como você vai saber que está pronto?'} className="min-w-0 flex-1 basis-[220px] h-8 px-2 rounded-k-sm bg-koema-line/[0.07] text-k-sm text-koema-text" />
                <button className="k-btn k-btn-sm" disabled={!crit.trim()}>Guardar</button></form>}
        </header>
        {t.bloqueio && <div ref={ponto} data-tarefa-bloqueio={t.bloqueio.tipo} className={`rounded-k-md border p-3 space-y-1.5 ${t.estado === 'parou' ? 'border-koema-danger/40' : 'border-koema-warn/50'}`}>
            <p className="font-medium text-koema-text">{BLOQUEIO[t.bloqueio.tipo]}{t.bloqueio.turno ? ` · turno ${t.bloqueio.turno}` : ''}</p>
            <p className="text-koema-text break-words">{t.bloqueio.texto}</p>
            {t.bloqueio.prazo && <p className="font-medium text-koema-warn">Sem resposta, fecha às {hora(t.bloqueio.prazo)}.</p>}
            <p><button data-abre-ponto className="k-btn k-btn-sm k-btn-primary" onClick={() => abreNaConversa(t.sessao, t.bloqueio!.turno)}>{t.bloqueio.tipo === 'conferir' ? 'Abrir a resposta na conversa' : 'Abrir na conversa neste ponto'}</button></p>
        </div>}
        {t.encerrada && <p data-tarefa-encerrada className="text-koema-text">Encerrada por você {ha(t.encerrada.em)}{t.encerrada.nota ? `: ${t.encerrada.nota}` : ''}. <button className="text-koema-accent underline" onClick={() => void faz('marcar')}>Reabrir</button></p>}
        <section aria-label="Etapas"><p className="k-label mb-1">Etapas</p>
            <ol className="space-y-1">{t.etapas.map((e) => <li key={e.n} className="flex gap-2"><span className="w-5 shrink-0 text-koema-faint tabular-nums">{e.n}</span><span className={`min-w-0 flex-1 break-words ${e.estado === 'feita' ? 'text-koema-muted' : 'text-koema-text'}`}>{e.texto}</span><span className="shrink-0 k-meta">{ETAPA[e.estado] ?? e.estado}</span></li>)}</ol></section>
        <section aria-label="Resultado" data-tarefa-resultado className="space-y-2"><p className="k-label">Resultado até agora</p>
            {R.entrega ? <div><p className="text-koema-muted">Entrega (a última resposta, turno {R.entrega.turno}) · <button className="text-koema-accent underline" onClick={() => abreNaConversa(t.sessao, R.entrega!.turno)}>abrir na conversa</button></p>
                <p data-tarefa-entrega className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-k-sm bg-koema-line/[0.06] p-2 text-koema-text">{R.entrega.texto}{R.entrega.cortada ? '\n[cortado aqui]' : ''}</p></div> : <p className="text-koema-muted">Ainda sem resposta.</p>}
            <div><p className="text-koema-muted">{R.arquivos.length ? plural(R.arquivos.length, 'arquivo alterado', 'arquivos alterados') : 'Nenhum arquivo alterado pelas ferramentas de arquivo.'}</p>
                <ul className="mt-1 space-y-1.5">{R.arquivos.map((a, i) => <li key={i} data-tarefa-arquivo><span className="font-mono text-k-xs text-koema-text break-all">{casa(a.caminho)}</span> <span className="k-meta">· {a.acao} no turno {a.turno}{a.desfeito ? ' · turno desfeito' : ''}</span> <Diferenca sessao={t.sessao} turno={a.turno} caminho={a.caminho} /></li>)}</ul></div>
            <div><p className="text-koema-muted">{R.comandos.length ? `${plural(R.comandos.length, 'comando rodado', 'comandos rodados')} em caixa de areia (testes e conferências), com a saída:` : 'Nenhum comando rodado.'}</p>
                <ul className="mt-1 space-y-1.5">{R.comandos.map((c, i) => <li key={i} data-tarefa-comando><p className="flex flex-wrap items-center gap-x-2"><span className="font-mono text-k-xs text-koema-text break-all">{c.comando}</span><Chip tom={c.ok ? 'verde' : 'vermelho'}>{c.ok ? 'saiu com 0' : 'saiu com erro'}</Chip><span className="k-meta">turno {c.turno}</span></p>
                    <details className="k-detalhe"><summary>Ver a saída</summary><pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words text-k-xs">{c.saida}</pre></details></li>)}</ul></div>
            <div><p className="text-koema-muted">{R.fontes.length ? `${plural(R.fontes.length, 'fonte lida', 'fontes lidas')}${R.fontes_de_fora.length ? ' (a conversa leu conteúdo de fora)' : ''}:` : 'Nenhuma fonte lida por ferramenta.'}</p>
                <ul className="mt-1 space-y-0.5">{R.fontes.map((f, i) => <li key={i} className="break-words"><span className="text-koema-text">{f.ferramenta.replace(/_/g, ' ')}</span>{f.alvo ? <span className="text-koema-muted"> · {f.alvo}</span> : null}{f.de_fora && <> <Chip>de fora</Chip></>}<span className="k-meta"> · turno {f.turno}</span></li>)}</ul></div>
        </section>
        <section aria-label="Linha do tempo" data-tarefa-tempo><p className="k-label mb-1">Linha do tempo{t.tempo_cortada ? ' (as mais recentes)' : ''}</p>
            <ol className="space-y-1">{t.tempo.map((x) => <li key={x.seq} className="flex gap-2"><span className="w-12 shrink-0 k-meta tabular-nums">{hora(x.em)}</span><span className="min-w-0 flex-1 break-words"><span className="text-koema-muted">{TEMPO[x.tipo] ?? x.tipo}: </span><span className="text-koema-text">{x.texto}</span></span>
                {x.turno ? <button className="shrink-0 text-koema-accent underline" title="Abrir a conversa neste turno" onClick={() => abreNaConversa(t.sessao, x.turno)}>turno {x.turno}</button> : null}</li>)}</ol></section>
        {!t.encerrada && <p><button data-encerrar className="k-btn k-btn-sm" onClick={() => void encerra()}>Encerrar a tarefa</button></p>}
    </article>;
}

export default function Tarefas() {
    const l = useRota<Lista>('h/tarefas', 6000), [aberta, setAberta] = useState(sessaoDoHash);
    const [agenda, setAgenda] = useState(false);
    useEffect(() => { const f = () => setAberta(sessaoDoHash()); window.addEventListener('hashchange', f); return () => window.removeEventListener('hashchange', f); }, []);
    const vai = (s: string) => irPara(s ? `#/agentes/tarefas/${encodeURIComponent(s)}` : '#/agentes/tarefas');
    if (aberta) return <Aberta sessao={aberta} fecha={() => vai('')} mudou={l.denovo} />;
    if (!l.dado) return l.erro ? <Vazio erro titulo="Não deu para ler as tarefas" sub={l.erro} /> : <Esqueleto oQue="as tarefas" />;
    const ts = l.dado.tarefas;
    return <div data-tarefas className="space-y-5">
        <TituloTela className="sr-only">Tarefas</TituloTela>
        <nav aria-label="Visão das tarefas" className="flex flex-wrap gap-2">
            <button type="button" className="k-btn k-btn-sm" aria-pressed={!agenda} onClick={() => setAgenda(false)}>Lista</button>
            <button type="button" className="k-btn k-btn-sm" data-agenda-aba aria-pressed={agenda} onClick={() => setAgenda(true)}>Agenda</button>
        </nav>
        {agenda ? <AgendaTarefas tarefas={ts} podeEditar={l.dado.agenda_escrita === true} mudou={l.denovo} />
        : !ts.length ? <Vazio titulo="Nenhuma tarefa acompanhada" sub="Uma conversa vira tarefa quando você usa “Acompanhar como tarefa” (na linha sob o campo da conversa) ou quando a Koema propõe um plano." />
        : (Object.keys(ESTADO) as Tarefa['estado'][]).filter((e) => ts.some((t) => t.estado === e)).map((e) => <section key={e} aria-label={ESTADO[e][2]} data-grupo={e}>
            <p className="flex items-center gap-2 mb-1.5"><span className="k-label">{ESTADO[e][2]}</span><Chip tom={ESTADO[e][0]}>{ts.filter((t) => t.estado === e).length}</Chip></p>
            <ul className="k-card divide-y divide-koema-line/[0.09]">{ts.filter((t) => t.estado === e).map((t) => <li key={t.sessao}>
                <button data-tarefa={t.sessao} className="w-full text-left px-3.5 py-2.5 hover:bg-koema-line/[0.05] flex flex-wrap items-baseline gap-x-3 gap-y-0.5" onClick={() => vai(t.sessao)}>
                    <span className="min-w-0 flex-1 basis-[240px]"><span className="block font-medium text-koema-text break-words">{t.objetivo}</span>
                        <span className="block k-meta break-words">{t.etapa ? `Etapa ${t.etapa.n} de ${t.etapa.de}: ${t.etapa.texto}` : 'sem etapa ainda'}</span>
                        {t.bloqueio && <span className={`block text-k-xs break-words ${t.estado === 'parou' ? 'text-koema-danger' : t.bloqueio.tipo === 'conferir' ? 'text-koema-muted' : 'font-medium text-koema-warn'}`}>{BLOQUEIO[t.bloqueio.tipo]}: {t.bloqueio.texto}</span>}</span>
                    <span className="shrink-0 k-meta">{t.estado === 'concluida' && t.encerrada ? `encerrada ${ha(t.encerrada.em)}` : ha(t.bloqueio?.desde ?? t.atualizada)}</span>
                </button></li>)}</ul>
        </section>)}
    </div>;
}

/** Na linha sob o campo da conversa: o gesto "acompanhar como tarefa" e, depois, o estado da tarefa com o atalho para a visão única. */
export function TarefaDaConversa({ sessao, turnos, parada }: { sessao: string; turnos: number; parada: boolean }) {
    const r = useRota<{ tarefa: Tarefa | null }>(sessao ? `h/tarefa?id=${encodeURIComponent(sessao)}` : null), dn = r.denovo;
    useEffect(() => { dn(); }, [turnos, parada]); // eslint-disable-line react-hooks/exhaustive-deps -- turno novo ou cartão respondido muda o estado da tarefa
    if (!r.dado || !turnos) return null;
    const t = r.dado.tarefa;
    if (t) return <a data-tarefa-conversa={t.estado} href={`#/agentes/tarefas/${encodeURIComponent(sessao)}`} draggable={false} className="flex items-center gap-1.5 text-koema-text hover:text-koema-accent" title="Abrir a visão única desta tarefa: etapas, bloqueio e resultado"><ListChecks size={13} aria-hidden />Tarefa · {ESTADO[t.estado][1]}</a>;
    return <button data-tarefa-marcar className="flex items-center gap-1.5 hover:text-koema-text" title="Acompanhar esta conversa como tarefa: objetivo, etapas, bloqueio e resultado num lugar só (Agentes › Tarefas)"
        onClick={() => manda('h/tarefa/marcar', { sessao }).then(() => { avisa('Conversa acompanhada como tarefa. Veja em Agentes › Tarefas.'); dn(); }, (e) => avisa(`Não deu: ${erroLegivel(e)}.`, true))}><ListChecks size={13} aria-hidden />Acompanhar como tarefa</button>;
}
