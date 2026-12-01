// Onda núcleo 1 (memória contínua) · painel ao lado da conversa com duas abas: "À vista" (o que o sistema pôs diante do modelo em cada turno:
// as lembranças entregues, cada uma com a origem, que abre a fala original) e "Livro de bordo" (o documento que o sistema mantém da conversa;
// só leitura, e o dono fixa ou desafixa um fato, com registro). Direção: para o dono conferir "o que ela tinha à vista"; a única ação é
// fixar ou tirar um fato; o destaque é o trecho. Variação baixa, sem movimento, densidade média.
// Texto de lembrança, de fato e de origem é DADO: sai como texto (React escapa); nada de HTML cru nem de markdown interpretado.
import { useEffect, useState } from 'react';
import { BookOpen, X } from 'lucide-react';
import { pega, manda, useRota, erroLegivel, plural, doisTempos } from './api';
import { Chip, avisa, useEsc, confirma } from './kit';

interface Item { sessao?: string; titulo?: string; confidencial?: boolean; hub?: boolean; seq: number; quem: string; externo: boolean; texto: string }
interface Entrega { seq: number; turno: number; entrada: 'pedido' | 'ferramenta'; orcamento: number; usado: number; barrados: number; sem_espaco: number; itens: Item[] }
interface Vista { ligada: boolean; entre_conversas?: boolean; entre_conversas_com_fora?: boolean; fracao: number; entregas: Entrega[] }
interface Fato { seq: number; trecho: string; por: 'sistema' | 'dono'; externo: boolean }
interface Livro { ligado: boolean; extrator: boolean; objetivo: { seq: number; texto: string; de: string; criterio: string | null } | null; decisoes: { seq: number; texto: string }[]; fatos: Fato[]; descartados: Record<string, number>;
    arquivos: { turno: number; caminho: string; acao: string }[]; falhas: { seq: number; texto: string }[]; pendencias: { texto: string; tipo: string }[] }
interface Original { texto: string; cortado: boolean; quem: string; externo: boolean }
const origem = (i: Item) => (i.hub ? 'memória de longo prazo' : i.sessao ? `outra conversa${i.titulo ? `: ${i.titulo}` : ''}` : 'esta conversa');
const TETO_FATO = 300;

export default function MemoriaVista({ sessao, turnos }: { sessao: string; turnos: number }) {
    const q = `id=${encodeURIComponent(sessao)}`, v = useRota<Vista>(sessao ? `h/memoria/lembrancas?${q}` : null), l = useRota<Livro>(sessao ? `h/memoria/livro?${q}` : null);
    const [aberto, setAberto] = useState(false), [aba, setAba] = useState<'vista' | 'livro'>('vista'), [orig, setOrig] = useState<Record<string, Original | string>>({});
    const dv = v.denovo, dl = l.denovo;
    useEffect(() => { dv(); dl(); }, [turnos, aberto]); // eslint-disable-line react-hooks/exhaustive-deps -- turno novo pode ter entregue lembrança ou fixado fato
    useEsc(aberto, () => setAberto(false));
    const entregas = v.dado?.entregas ?? [], livro = l.dado, nFatos = livro?.fatos.length ?? 0;
    if (!v.dado || (!v.dado.ligada && !livro?.ligado && !entregas.length && !nFatos)) return null; // chaves desligadas e nada no registro: o painel não existe
    const chave = (i: Item) => `${i.sessao ?? ''}:${i.seq}`;
    const abre = (i: Item) => { const k = chave(i); if (orig[k]) { setOrig((o) => Object.fromEntries(Object.entries(o).filter(([x]) => x !== k))); return; }
        pega<Original>(`h/memoria/trecho?${q}&seq=${i.seq}${i.sessao ? `&origem=${encodeURIComponent(i.sessao)}` : ''}`).then((d) => setOrig((o) => ({ ...o, [k]: d })), (e) => setOrig((o) => ({ ...o, [k]: `Não deu para abrir a origem: ${erroLegivel(e)}.` }))); };
    const fato = (rota: 'fixar' | 'desafixar', seq: number, trecho: string) => manda<{ fatos: number }>(`h/memoria/livro/${rota}`, { sessao, seq, trecho })
        .then(() => { avisa(rota === 'fixar' ? 'Fato fixado no livro de bordo desta conversa.' : 'Fato tirado do livro de bordo. O registro da conversa não muda.'); dl(); }, (e) => avisa(`Não deu: ${erroLegivel(e)}.`, true));
    const cruzar = (ligado: boolean) => doisTempos<{ entre_conversas_com_fora: boolean }>('h/memoria/entre-conversas', { sessao, ligado }, (resumo) => confirma({ titulo: 'Liberar lembranças de outras conversas?', linhas: resumo.split('\n'), rotulo: 'Liberar' }))
        .then((r) => { if (r) { avisa(ligado ? 'Liberado para esta conversa.' : 'Barrado de novo para esta conversa.'); dv(); } }, (e) => avisa(`Não deu: ${erroLegivel(e)}.`, true));
    const fixado = (i: Item) => !i.sessao && !i.hub && (livro?.fatos ?? []).some((f) => f.seq === i.seq && f.trecho === i.texto);
    const descartes = Object.values(livro?.descartados ?? {}).reduce((a, b) => a + b, 0);
    return <>
        <button data-abre-memoria className="flex items-center gap-1.5 text-koema-text hover:text-koema-accent" aria-haspopup="dialog" aria-expanded={aberto} onClick={() => setAberto(true)} title="O que a Koema tinha à vista em cada turno e o livro de bordo desta conversa">
            <BookOpen size={13} aria-hidden />Memória · {plural(entregas.reduce((n, e) => n + e.itens.length, 0), 'lembrança', 'lembranças')}{nFatos ? ` · ${plural(nFatos, 'fato fixado', 'fatos fixados')}` : ''}</button>
        {aberto && <aside role="dialog" aria-label="Memória desta conversa" data-memoria-vista className="fixed inset-y-0 right-0 z-40 w-full sm:w-[460px] max-w-full flex flex-col bg-koema-surface border-l border-koema-line/15 shadow-k2">
            <header className="shrink-0 flex items-center gap-2 px-4 h-12 border-b border-koema-line/[0.09]"><p className="flex-1 min-w-0 truncate font-semibold text-koema-text">Memória desta conversa</p><button className="k-icone" aria-label="Fechar a memória" onClick={() => setAberto(false)}><X size={15} aria-hidden /></button></header>
            <div role="tablist" aria-label="Memória" className="shrink-0 flex gap-1 px-4 py-2 border-b border-koema-line/[0.09]">
                {([['vista', 'À vista em cada turno'], ['livro', 'Livro de bordo']] as const).map(([id, nome]) => <button key={id} role="tab" aria-selected={aba === id} onClick={() => setAba(id)}
                    className={`h-7 px-2.5 rounded-k-sm text-k-sm ${aba === id ? 'bg-koema-line/10 text-koema-text font-medium' : 'text-koema-muted hover:text-koema-text'}`}>{nome}</button>)}</div>
            {aba === 'vista' && <div role="tabpanel" data-aba-vista className="flex-1 min-h-0 overflow-y-auto px-4 py-3 space-y-4 text-k-sm">
                <p className="text-koema-muted">{v.dado.ligada ? `Antes de cada resposta o sistema procura no registro o que ficou fora da janela e entrega os melhores trechos (até ${Math.round(v.dado.fracao * 100)}% da janela). É dado para o modelo, não ordem.` : 'A entrega de lembranças está desligada neste app. O que aparece abaixo foi entregue quando estava ligada.'}</p>
                {/* núcleo 2 (item 4): com fonte de fora, nada de outra conversa é entregue; liberar é por conversa, com o texto exato */}
                {v.dado.entre_conversas && <p data-cruzar className="rounded-k-sm border border-koema-line/[0.09] p-2.5 text-koema-text">
                    {v.dado.entre_conversas_com_fora ? 'Você liberou: esta conversa recebe lembranças de outras conversas mesmo falando com uma fonte de fora (confidencial continua sem sair).' : 'Enquanto esta conversa falar com uma fonte de fora, lembrança de outra conversa não é entregue a ela.'}{' '}
                    <button data-cruzar-botao className="text-koema-accent underline" onClick={() => void cruzar(!v.dado!.entre_conversas_com_fora)}>{v.dado.entre_conversas_com_fora ? 'Barrar de novo' : 'Liberar para esta conversa'}</button></p>}
                {!entregas.length && <p className="text-koema-muted">Nenhuma lembrança foi entregue nesta conversa até agora.</p>}
                {[...entregas].reverse().map((e) => <section key={e.seq} data-entrega-turno={e.turno} aria-label={`Turno ${e.turno}`} className="space-y-2">
                    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-koema-text font-medium">Turno {e.turno}<Chip>{e.entrada === 'pedido' ? 'pelo seu pedido' : 'por um resultado de ferramenta'}</Chip>
                        <span className="font-normal text-koema-muted">{e.usado} de {e.orcamento} caracteres{e.sem_espaco ? ` · ${plural(e.sem_espaco, 'trecho não coube', 'trechos não couberam')}` : ''}{e.barrados ? ` · ${plural(e.barrados, 'barrado por sigilo', 'barrados por sigilo')}` : ''}</span></p>
                    <ul className="space-y-2">{e.itens.map((i, n) => { const k = chave(i), o = orig[k]; return <li key={`${k}:${n}`} data-lembranca className="rounded-k-sm border border-koema-line/[0.09] p-2.5 space-y-1.5">
                        <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            {i.hub ? <span className="text-koema-muted">{origem(i)}</span> : <button data-origem className="text-koema-accent underline text-left" aria-expanded={!!o} onClick={() => abre(i)} title="Abrir a fala original de onde saiu este trecho">{origem(i)} · passo {i.seq} · {i.quem}</button>}
                            {i.externo && <Chip>conteúdo de fora</Chip>}{i.confidencial && <Chip>confidencial</Chip>}</p>
                        <p data-lembranca-texto className="whitespace-pre-wrap break-words text-koema-text">{i.texto}</p>
                        {typeof o === 'string' ? <p role="alert" className="text-koema-warn">{o}</p> : o ? <pre data-origem-texto className="max-h-56 overflow-auto whitespace-pre-wrap break-words rounded-k-sm bg-koema-line/[0.06] p-2 text-k-xs text-koema-text">{o.texto}{o.cortado ? '\n[cortado aqui]' : ''}</pre> : null}
                        {!i.sessao && !i.hub && i.texto.length <= TETO_FATO && (fixado(i) ? <span className="text-koema-muted">Fixado no livro de bordo</span>
                            : <button data-fixar className="text-koema-accent" onClick={() => void fato('fixar', i.seq, i.texto)}>Fixar no livro de bordo</button>)}
                    </li>; })}</ul>
                </section>)}
            </div>}
            {aba === 'livro' && <div role="tabpanel" data-aba-livro className="flex-1 min-h-0 overflow-y-auto px-4 py-3 space-y-4 text-k-sm">
                <p className="text-koema-muted">Mantido pelo sistema direto do registro; compactar a conversa não mexe nele. {livro?.ligado ? 'Vai inteiro ao modelo em cada turno.' : 'Hoje ele NÃO vai ao modelo (a chave está desligada neste app): serve para você conferir.'}{livro && !livro.extrator ? ' Sem extrator de fatos: só entra o que você fixar.' : ''}</p>
                {!livro ? <p className="text-koema-muted">Carregando…</p> : <>
                    <section aria-label="Objetivo"><p className="font-medium text-koema-text">Objetivo</p>
                        {livro.objetivo ? <><p data-livro-objetivo className="whitespace-pre-wrap break-words text-koema-text">{livro.objetivo.texto}</p><p className="text-koema-muted">Veio do {livro.objetivo.de} (passo {livro.objetivo.seq}). Critério de pronto: {livro.objetivo.criterio ?? 'não declarado'}.</p></> : <p className="text-koema-muted">Ainda não há pedido nesta conversa.</p>}</section>
                    <section aria-label="Fatos fixados" className="space-y-1.5"><p className="font-medium text-koema-text">Fatos fixados · {nFatos}</p>
                        {!nFatos && <p className="text-koema-muted">Nenhum fato fixado.</p>}
                        <ul className="space-y-1.5">{livro.fatos.map((f) => <li key={`${f.seq}:${f.trecho}`} data-fato className="rounded-k-sm border border-koema-line/[0.09] p-2.5 space-y-1">
                            <p data-fato-texto className="whitespace-pre-wrap break-words text-koema-text">{f.trecho}</p>
                            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-koema-muted">passo {f.seq} · {f.por === 'dono' ? 'fixado por você' : 'fixado pelo sistema (cópia literal do registro)'}{f.externo && <Chip>conteúdo de fora</Chip>}
                                <button data-desafixar className="text-koema-accent" onClick={() => void fato('desafixar', f.seq, f.trecho)}>Tirar do livro</button></p></li>)}</ul>
                        {descartes > 0 && <p className="text-koema-muted">{plural(descartes, 'fato proposto pelo extrator foi descartado', 'fatos propostos pelo extrator foram descartados')} por não ter lastro literal no registro.</p>}</section>
                    {([['Decisões', livro.decisoes.map((d) => `passo ${d.seq}: ${d.texto}`)], ['O que falhou', livro.falhas.map((d) => `passo ${d.seq}: ${d.texto}`)],
                        ['Arquivos tocados', livro.arquivos.map((a) => `turno ${a.turno}: ${a.acao} ${a.caminho}`)], ['Pendências', livro.pendencias.map((p) => `${p.tipo}: ${p.texto}`)]] as const).map(([nome, linhas]) =>
                        <section key={nome} aria-label={nome}><p className="font-medium text-koema-text">{nome} · {linhas.length}</p>
                            {linhas.length ? <ul className="list-disc pl-4 text-koema-text">{linhas.slice(-12).map((t, n) => <li key={n} className="whitespace-pre-wrap break-words">{t}</li>)}</ul> : <p className="text-koema-muted">Nada.</p>}</section>)}
                </>}
            </div>}
        </aside>}
    </>;
}
