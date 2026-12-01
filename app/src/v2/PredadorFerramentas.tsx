// Predador · as ferramentas que vêm DENTRO da Koema (REA, Craft Anything, CLI-Anything), faladas pela ponte como MCP (servidor/predador/ferramentas.mjs).
// A tela mostra o estado de cada uma e deixa usar: escolher a ferramenta do MCP, preencher os argumentos e executar. O que roda código do alvo
// (ou age fora dele) volta 428 e passa pelo diálogo de confirmação do app; o resultado vem do alvo e é TEXTO PURO (<pre>, nunca HTML).
import { useEffect, useState } from 'react';
import { useRota, doisTempos, manda, pega, erroLegivel, abrePedido } from './api';
import { Chip, confirma, avisa } from './kit';
import { useLoja, loja, novaConversa, sessaoGarantida, mudaModo, enviar, respondeAprovacao } from './conversas';
import type { Aprovacao } from './conversas';

interface Estado { runtime: { plataforma: string; versoes: Record<string, string> } | null;
    ferramentas: { id: string; nome: string; faz: string; licenca: string; versao: string | null; pronta: boolean; falta: string[]; ligada: boolean; preparando?: boolean; erro?: string | null; dados: string }[] }
interface Lista { id: string; servidor: { name?: string; version?: string } | null; ferramentas: { nome: string; descricao: string; entrada: { properties?: Record<string, unknown> } | null; pede_aprovacao: boolean }[] }
interface Resultado { ferramenta: string; tool: string; erro: boolean; texto: string; cortado: boolean }

const campo = 'w-full min-h-[32px] px-2 py-1 rounded-k-sm bg-koema-line/[0.07] text-k-sm text-koema-text outline-none focus:outline focus:outline-2 focus:outline-koema-accent';
const casaCurta = (p: string) => p.replace(/^\/home\/[^/]+/, '~').replace(/^[A-Z]:\\Users\\[^\\]+/i, '~');
const esqueleto = (t?: Lista['ferramentas'][number]) => JSON.stringify(Object.fromEntries(Object.keys(t?.entrada?.properties ?? {}).slice(0, 4).map((k) => [k, ''])), null, 1);

function Ferramenta({ f }: { f: Estado['ferramentas'][number] }) {
    const [lista, setLista] = useState<Lista | null>(null), [tool, setTool] = useState(''), [args, setArgs] = useState('{}'), [alvo, setAlvo] = useState('');
    const [res, setRes] = useState<Resultado | null>(null), [ocupado, setOcupado] = useState(false);
    const escolhida = lista?.ferramentas.find((t) => t.nome === tool);
    const abre = async () => {
        setOcupado(true);
        try { const l = await pega<Lista>(`p/ferramentas/lista?id=${encodeURIComponent(f.id)}`);
            setLista(l); const t = l.ferramentas.find((x) => !x.pede_aprovacao) ?? l.ferramentas[0]; setTool(t?.nome ?? ''); setArgs(esqueleto(t)); }
        catch (x) { avisa(`${f.nome} não respondeu: ${erroLegivel(x)}.`, true); } finally { setOcupado(false); }
    };
    const executa = async () => {
        let corpo: Record<string, unknown>;
        try { corpo = JSON.parse(args || '{}'); } catch { return avisa('Os argumentos precisam ser JSON (um objeto).', true); }
        setOcupado(true);
        try {
            const r = await doisTempos<Resultado>('p/ferramentas/chamar', { ferramenta: f.id, tool, args: corpo },
                (resumo) => confirma({ titulo: `Aprovar ${f.nome}?`, linhas: resumo.split('\n'), rotulo: 'Aprovar e executar', perigo: true }));
            if (r) setRes(r);
        } catch (x) { avisa(`Não deu: ${erroLegivel(x)}.`, true); } finally { setOcupado(false); }
    };
    const entregaAlvo = async () => {
        setOcupado(true);
        try { const r = await manda<{ alvo: { kind: string; sha256: string } }>('p/ferramentas/alvo', { caminho: alvo.trim() }); avisa(`Alvo entregue ao Craft (${r.alvo.kind}, ${r.alvo.sha256.slice(0, 12)}…).`); await abre(); }
        catch (x) { avisa(`Não deu: ${erroLegivel(x)}.`, true); } finally { setOcupado(false); }
    };
    return <article data-ferramenta={f.id} data-estado={f.pronta ? 'pronta' : 'faltando'} className="rounded-k-sm border border-koema-line/10 p-3 space-y-2 min-w-0">
        <header className="flex flex-wrap items-center gap-2">
            <h3 className="text-k-md font-medium text-koema-text">{f.nome}</h3>
            <Chip tom={f.pronta ? 'verde' : 'vermelho'} ponto>{f.pronta ? 'pronta' : 'faltando'}</Chip>
            {f.ligada && <Chip tom="azul">ligada</Chip>}
            <span className="k-meta">{f.versao ? `versão ${f.versao} · ` : ''}{f.licenca} · embarcada no app</span>
        </header>
        <p className="text-k-sm text-koema-muted">{f.faz}</p>
        {f.falta.length > 0 && <ul className="text-k-sm text-koema-text list-disc pl-5">{f.falta.map((x) => <li key={x}>{x}</li>)}</ul>}
        <p className="k-meta">Dados em {casaCurta(f.dados)}</p>
        {f.pronta && !lista && <button className="k-btn" disabled={ocupado} onClick={abre}>{ocupado ? 'Ligando…' : 'Usar'}</button>}
        {lista && <div className="space-y-2">
            <p className="k-meta">{lista.servidor?.name} {lista.servidor?.version} · {lista.ferramentas.length} ferramentas · as marcadas com “aprovação” pedem o seu OK antes de rodar</p>
            {f.id === 'craft' && <div className="flex gap-2 max-sm:flex-col">
                <input aria-label="Caminho do alvo para o Craft" className={campo} placeholder="Caminho absoluto do arquivo (clean-room: o Craft não lê o conteúdo)" value={alvo} onChange={(e) => setAlvo(e.target.value)} />
                <button className="k-btn shrink-0" disabled={ocupado || !alvo.trim()} onClick={entregaAlvo}>Entregar alvo</button>
            </div>}
            <label className="block text-k-sm"><span className="text-koema-muted">Ferramenta</span>
                <select aria-label={`Ferramenta do ${f.nome}`} className={`${campo} mt-1`} value={tool} onChange={(e) => { setTool(e.target.value); setArgs(esqueleto(lista.ferramentas.find((t) => t.nome === e.target.value))); }}>
                    {lista.ferramentas.map((t) => <option key={t.nome} value={t.nome}>{t.nome}{t.pede_aprovacao ? ' · aprovação' : ''}</option>)}
                </select></label>
            {escolhida && <p className="k-meta break-words">{escolhida.descricao}</p>}
            <label className="block text-k-sm"><span className="text-koema-muted">Argumentos (JSON)</span>
                <textarea aria-label={`Argumentos do ${f.nome}`} rows={3} className={`${campo} mt-1 font-mono`} value={args} onChange={(e) => setArgs(e.target.value)} /></label>
            <button className="k-btn" disabled={ocupado || !tool} onClick={executa}>{ocupado ? 'Executando…' : escolhida?.pede_aprovacao ? 'Executar (pede aprovação)' : 'Executar'}</button>
        </div>}
        {res && <div data-resultado={res.tool} className="space-y-1">
            <p className="k-meta">{res.tool}{res.erro ? ' · a ferramenta devolveu erro' : ''}{res.cortado ? ' · cortado' : ''} · conteúdo não confiável (vem do alvo)</p>
            <pre className="k-term px-3 py-2 whitespace-pre-wrap break-words max-h-80 !overflow-y-auto">{res.texto}</pre>
        </div>}
    </article>;
}

// ── Pedido em linguagem natural: a Koema escolhe a ferramenta e os argumentos numa conversa do harness (predador_* e mcp_chamar "predador:*").
// O que roda código do alvo chega como cartão: um clique em "Aprovar" aqui mesmo. A conversa inteira continua em Conversa.
const SUFIXO = '\n\n(Pedido feito na tela Predador. Atenda usando as ferramentas embarcadas (predador_ferramentas e predador_analisar; o que rodar código do alvo vai por mcp_chamar com servidor "predador:<ferramenta>"). Escolha você a ferramenta e os argumentos, sem me perguntar o que dá para descobrir. Responda curto, em português, dizendo o que a ferramenta mostrou.)';
const textoDoPedido = (t: string) => t.endsWith(SUFIXO) ? t.slice(0, -SUFIXO.length) : t;

/** Cartão de aprovação aqui mesmo: ao aparecer marca o pedido como aberto na tela (como o cartão da Conversa); um clique aprova. */
function Cartao({ a }: { a: Aprovacao }) {
    useEffect(() => { if (a.pedido) void abrePedido(a.pedido); }, [a.pedido]);
    return <div data-predador-aprovacao className="rounded-k-sm border border-koema-warn/40 p-3 space-y-2">
        <p className="text-k-sm text-koema-text whitespace-pre-wrap break-words">{a.texto || a.ferramenta}</p>
        <div className="flex gap-2"><button className="k-btn k-btn-primary" onClick={() => void respondeAprovacao(a, 'uma_vez')}>Aprovar</button>
            <button className="k-btn" onClick={() => void respondeAprovacao(a, 'negar')}>Não</button></div>
    </div>;
}

function Pedido() {
    const { h } = useLoja(), [texto, setTexto] = useState(''), [sessao, setSessao] = useState(''), [indo, setIndo] = useState(false);
    const nossa = sessao && loja.id === sessao ? h : null;
    const pede = async () => {
        const t = texto.trim(); if (!t || indo) return;
        setIndo(true);
        try {
            novaConversa();
            const id = await sessaoGarantida(); if (!id) return;
            setSessao(id);
            await mudaModo('escrita_aprovada').catch(() => {}); // sem pasta de trabalho liberada a escrita não liga: as leituras por fora seguem valendo
            if (await enviar(t + SUFIXO)) setTexto('');
        } finally { setIndo(false); }
    };
    const msgs = (nossa?.mensagens ?? []).filter((m) => m.texto.trim()), cartoes = (nossa?.aprovacoes ?? []).filter((a) => a.estado === 'pendente');
    const chamadas = (nossa?.chamadas ?? []).filter((c) => c.nome && /^(predador_|mcp_chamar)/.test(c.nome));
    const rodando = nossa?.status === 'running' || indo;
    return <section aria-label="Pedido ao Predador" data-predador-pedido className="k-hero p-5 space-y-3">
        <h2 className="text-k-md font-semibold text-koema-text">O que você quer analisar ou conectar?</h2>
        <textarea aria-label="Pedido ao Predador" rows={3} className={campo} value={texto} onChange={(e) => setTexto(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void pede(); }}
            placeholder="Ex.: analisa o app /opt/Programa/programa e diz o que ele faz · cria uma ponte para o sistema de chamados" />
        <div className="flex items-center gap-3"><button className="k-btn k-btn-primary" disabled={!texto.trim() || rodando} onClick={pede}>{rodando ? 'Trabalhando…' : 'Pedir'}</button>
            {sessao && <a className="k-meta underline" href={`#/conversa/${sessao}`}>Abrir na conversa</a>}</div>
        {nossa && <div data-predador-resultado className="space-y-2">
            {msgs.map((m) => <div key={m.seq} className={m.papel === 'user' ? 'text-k-sm text-koema-muted' : 'text-k-sm text-koema-text whitespace-pre-wrap break-words'} data-papel={m.papel}>
                {m.papel === 'user' ? `Você: ${textoDoPedido(m.texto)}` : m.texto}</div>)}
            {chamadas.length > 0 && <ul className="k-meta space-y-0.5" data-predador-chamadas>{chamadas.map((c) => <li key={c.call_id}>{c.ok === null ? '…' : c.ok ? '✓' : '✗'} {c.resumo || c.nome}</li>)}</ul>}
            {cartoes.map((a) => <Cartao key={a.id} a={a} />)}
            {rodando && <p className="k-meta" role="status">A Koema está escolhendo a ferramenta e trabalhando…</p>}
        </div>}
    </section>;
}

export default function PredadorFerramentas() {
    const { dado, erro } = useRota<Estado>('p/ferramentas', 5000);
    const tom = (f: Estado['ferramentas'][number]) => f.erro || !f.pronta ? 'vermelho' : f.ligada ? 'verde' : 'neutro';
    return <div className="space-y-3">
        <Pedido />
        <p className="k-meta flex flex-wrap items-center gap-2" data-predador-ferramentas-estado>
            {!dado ? (erro ? 'O serviço local não respondeu.' : 'Ligando as ferramentas…') : dado.ferramentas.map((f) =>
                <span key={f.id} data-ferramenta-estado={f.id} data-estado={f.erro || !f.pronta ? 'erro' : f.ligada ? 'pronta' : 'ligando'} title={f.erro || f.falta.join('; ') || f.faz}>
                    <Chip tom={tom(f)} ponto>{f.nome} · {f.erro || !f.pronta ? 'com problema' : f.ligada ? 'pronta' : 'ligando'}</Chip></span>)}
        </p>
        {dado?.ferramentas.filter((f) => f.erro || !f.pronta).map((f) => <p key={f.id} className="text-k-sm text-koema-text">{f.erro || `${f.nome} não veio completa neste pacote. Reinstale a Koema.`}</p>)}
        <details className="k-detalhe"><summary className="text-k-xs text-koema-faint select-none cursor-pointer hover:text-koema-muted">Avançado: usar uma ferramenta à mão</summary>
            <AvancadoFerramentas dado={dado} /></details>
    </div>;
}

function AvancadoFerramentas({ dado }: { dado: Estado | null }) {
    return <section aria-label="Ferramentas do Predador" data-predador-ferramentas className="k-card p-4 space-y-3 mt-2">
        <div>
            <h2 className="text-k-md font-semibold text-koema-text">Ferramentas de engenharia reversa e ponte</h2>
            <p className="k-meta">Vêm dentro da Koema; nada depende do que está instalado neste computador. Craft roda em clean-room. O que roda código do alvo pede a sua aprovação.</p>
        </div>
        {dado && <div className="grid gap-3 lg:grid-cols-3">{dado.ferramentas.map((f) => <Ferramenta key={f.id} f={f} />)}</div>}
    </section>;
}
