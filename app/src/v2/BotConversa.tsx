// BotConversa — componente reutilizável de bot conversacional com personagem animado.
// API (10 linhas):
//   Props: { botId, nome, saudacao, classificar, maxPerguntas?, onConfirmar, renderizarResumo?, estadoErro? }
//   - botId: string (id do personagem em AvatarVivo)
//   - nome: string (nome exibido)
//   - saudacao: string (mensagem inicial do bot)
//   - classificar: (texto, itens) => Promise<Classificacao> (motor do app)
//   - maxPerguntas: number (padrão 3; perguntas curtas com opções clicáveis)
//   - onConfirmar: (escopo) => Promise<void> (abre caso / executa ação)
//   - renderizarResumo?: (escopo) => ReactNode (cartão "Vou fazer isto")
//   - estadoErro?: { titulo, sub, detalhe?, acaoRotulo, onAcao } (vira fala do bot com o botão; caminho só em "ver detalhe")
// Exporta: default BotConversa; tipos Classificacao, Escopo, Pergunta.
import { useEffect, useRef, useState } from 'react';
import AvatarVivo from './agentes/AvatarVivo';
import { EntradaFicha } from './agentes/FichaAgente';
import { erroLegivel } from './api';
import { avisa, Detalhe } from './kit';

export type Classificacao = {
    intencao: string;
    confianca: 'alta' | 'media' | 'baixa';
    escopo?: Escopo;
    perguntas?: Pergunta[];
    resumo?: string;
    alvo?: string | null;
    tipo?: string | null;
    tipoNome?: string | null;
};
export type Escopo = { intencao: string; alvo: string; ateOnde: string; naoFazer: string; extra?: Record<string, string> };
export type Pergunta = { id: string; texto: string; opcoes: { id: string; rotulo: string }[] };

type Msg = { dono: boolean; texto: string; opcoes?: { id: string; rotulo: string }[]; tipo?: 'pergunta' | 'resumo' };

interface Props {
    botId: string;
    nome: string;
    saudacao: string;
    classificar: (texto: string, itens: { url?: string; texto?: string; nome?: string }[]) => Promise<Classificacao>;
    maxPerguntas?: number;
    onConfirmar: (escopo: Escopo) => Promise<void>;
    renderizarResumo?: (escopo: Escopo) => React.ReactNode;
    estadoErro?: { titulo: string; sub: string; detalhe?: string; acaoRotulo: string; onAcao: () => Promise<void> | void };
    /** a página já tem o nome no título: o nome do bot fica só para leitor de tela (onda 18f, P3-13) */
    tituloOculto?: boolean;
    /** onda 19a: o texto de exemplo da caixa (o padrão é o do Predador) */
    placeholder?: string;
}

export default function BotConversa({ botId, nome, saudacao, classificar, maxPerguntas = 3, onConfirmar, renderizarResumo, estadoErro, tituloOculto, placeholder }: Props) {
    const [msgs, setMsgs] = useState<Msg[]>([{ dono: false, texto: saudacao }]);
    const [entrada, setEntrada] = useState('');
    const [ocupado, setOcupado] = useState(false);
    const [estadoBot, setEstadoBot] = useState<'parado' | 'pensando' | 'trabalhando' | 'esperando'>('parado');
    const [escopo, setEscopo] = useState<Escopo | null>(null);
    const [perguntasFeitas, setPerguntasFeitas] = useState(0);

    // onda 18f (P3-13): rola SÓ a lista da conversa, na hora (sem animação e sem mexer na página): a última escolha fica sempre à vista
    const logRef = useRef<HTMLDivElement>(null);
    useEffect(() => {
        const desce = () => { const l = logRef.current; if (l) l.scrollTop = l.scrollHeight; };
        desce(); const r = requestAnimationFrame(desce), t = window.setTimeout(desce, 250); // de novo depois do leiaute (resumo e fonte entram depois)
        return () => { cancelAnimationFrame(r); window.clearTimeout(t); };
    }, [msgs, ocupado, escopo]);
    // a janela mudou de largura (ou a lista mudou de altura): se estava no fim, continua no fim
    useEffect(() => {
        const l = logRef.current; if (!l || typeof ResizeObserver === 'undefined') return;
        let noFim = true; const marca = () => { noFim = l.scrollHeight - l.scrollTop - l.clientHeight < 48; };
        const o = new ResizeObserver(() => { if (noFim) l.scrollTop = l.scrollHeight; }); o.observe(l); l.addEventListener('scroll', marca);
        return () => { o.disconnect(); l.removeEventListener('scroll', marca); };
    }, []);

    const adiciona = (texto: string, dono: boolean, opcoes?: Msg['opcoes'], tipo?: Msg['tipo']) =>
        setMsgs((m) => [...m, { dono, texto, opcoes, tipo }]);

    const envia = async () => {
        const t = entrada.trim();
        if (!t && !escopo) return;
        if (t) { adiciona(t, true); setEscopo(null); } // 18n: uma nova frase invalida o resumo e o texto confirmado anteriores
        setEntrada('');
        setOcupado(true);
        setEstadoBot('pensando');
        try {
            const itens = t ? (/^https?:\/\/\S+$/i.test(t) ? [{ url: t }] : [{ texto: t }]) : [];
            const c = await classificar(t, itens);
            if (t) setPerguntasFeitas(0); // frase nova = conversa nova: a contagem de perguntas recomeça
            if (c.perguntas && c.perguntas.length > 0 && (t ? 0 : perguntasFeitas) < maxPerguntas) {
                const p = c.perguntas[0];
                adiciona(p.texto, false, p.opcoes.map((o) => ({ id: `${p.id}:${o.id}`, rotulo: o.rotulo })), 'pergunta');
                setEstadoBot('esperando');
            } else if (c.escopo) {
                setEscopo(c.escopo);
                adiciona(c.resumo || 'Entendi. Confirme para continuar.', false, [
                    { id: '__confirmar', rotulo: 'Confirmar' },
                    { id: '__ajustar', rotulo: 'Ajustar' },
                ], 'resumo');
                setEstadoBot('parado');
            } else {
                adiciona('Não entendi. Tente descrever o que quer estudar ou criar.', false);
                setEstadoBot('parado');
            }
        } catch (e) {
            adiciona(`Erro: ${erroLegivel(e)}.`, false);
            setEstadoBot('parado');
            avisa(`Falha ao classificar: ${erroLegivel(e)}.`, true);
        }
        setOcupado(false);
    };

    const escolhe = async (id: string) => {
        if (id === '__confirmar' && escopo) {
            setOcupado(true);
            setEstadoBot('trabalhando');
            adiciona('Confirmando…', true);
            try { await onConfirmar(escopo); }
            catch (e) { adiciona(`Não deu: ${erroLegivel(e)}.`, false); avisa(`Falha: ${erroLegivel(e)}.`, true); }
            setOcupado(false);
            setEstadoBot('parado');
        } else if (id === '__ajustar') {
            setEscopo(null);
            setPerguntasFeitas(0);
            adiciona('Ok, ajuste o que quiser.', false);
        } else if (id.includes(':')) {
            const [pid, oid] = id.split(':');
            setPerguntasFeitas((n) => n + 1);
            adiciona(msgs[msgs.length - 1]?.opcoes?.find((o) => o.id === id)?.rotulo || oid, true);
            setOcupado(true);
            setEstadoBot('pensando');
            try {
                const c = await classificar(`${pid}=${oid}`, []);
                if (c.perguntas && c.perguntas.length > 0 && perguntasFeitas + 1 < maxPerguntas) {
                    const p = c.perguntas.find((q) => q.id !== pid) || c.perguntas[0];
                    adiciona(p.texto, false, p.opcoes.map((o) => ({ id: `${p.id}:${o.id}`, rotulo: o.rotulo })), 'pergunta');
                    setEstadoBot('esperando');
                } else if (c.escopo) {
                    setEscopo(c.escopo);
                    adiciona(c.resumo || 'Pronto. Confirme para continuar.', false, [
                        { id: '__confirmar', rotulo: 'Confirmar' },
                        { id: '__ajustar', rotulo: 'Ajustar' },
                    ], 'resumo');
                    setEstadoBot('parado');
                }
            } catch (e) {
                adiciona(`Erro: ${erroLegivel(e)}.`, false);
                setEstadoBot('parado');
            }
            setOcupado(false);
        }
    };

    const resolveErro = async () => {
        if (!estadoErro) return;
        setOcupado(true);
        setEstadoBot('trabalhando');
        try { await estadoErro.onAcao(); adiciona('Pronto, pasta criada. Agora me diga o que quer estudar ou criar.', false); }
        catch (e) { adiciona(`Não deu: ${erroLegivel(e)}.`, false); }
        setOcupado(false);
        setEstadoBot('parado');
    };

    return <section aria-label={`Conversa com ${nome}`} className="k-hero p-5 sm:p-6 space-y-3">
        <div className="av-grande flex flex-col items-center gap-2 mb-2">
            <EntradaFicha id={botId}><AvatarVivo id={botId} nome={nome} estado={estadoErro && !ocupado ? 'esperando' : estadoBot} /><span className={tituloOculto ? 'sr-only' : '!text-k-lg !font-semibold text-koema-text'}>{nome}</span></EntradaFicha>
        </div>
        {/* onda 18h (P2-5): na janela estreita a conversa não rola dentro de uma caixa (o texto ficava cortado logo abaixo do avatar): a página rola */}
        <div ref={logRef} className="space-y-2 md:max-h-[50vh] md:overflow-y-auto pr-1" role="log" aria-live="polite">
            {msgs.map((m, i) => <div key={i} className={`flex ${m.dono ? 'justify-end' : 'justify-start'}`}>
                <div className={`max-w-[85%] px-3.5 py-2.5 rounded-2xl text-k-sm whitespace-pre-wrap break-words ${m.dono ? 'bg-koema-accent text-white rounded-br-md' : 'bg-koema-line/[0.07] text-koema-text rounded-bl-md'}`}>{m.texto}</div>
            </div>)}
            {/* Bloqueio de partida (ex.: falta a pasta) é uma fala do bot, com a ação dentro da conversa; o técnico fica dobrado. */}
            {estadoErro && <div data-bot-bloqueio className="flex justify-start"><div className="max-w-[85%] px-3.5 py-2.5 rounded-2xl rounded-bl-md bg-koema-line/[0.07] text-k-sm text-koema-text space-y-2.5">
                <p className="whitespace-pre-wrap break-words">{estadoErro.sub}</p>
                <button className="k-btn k-btn-primary" disabled={ocupado} onClick={() => void resolveErro()}>{estadoErro.acaoRotulo}</button>
                {estadoErro.detalhe && <Detalhe><p className="k-meta break-words">{estadoErro.detalhe}</p></Detalhe>}
            </div></div>}
            {ocupado && <div className="flex justify-start"><div className="px-3.5 py-2.5 rounded-2xl rounded-bl-md bg-koema-line/[0.07] text-k-sm text-koema-muted"><span className="af-pontos inline-flex gap-1"><i /><i /><i /></span></div></div>}

        </div>
        {escopo && renderizarResumo && <div className="rounded-k-sm border border-koema-line/10 px-3 py-2.5">{renderizarResumo(escopo)}</div>}
        {msgs[msgs.length - 1]?.opcoes && <div className="flex flex-wrap gap-1.5 pt-1">{msgs[msgs.length - 1].opcoes!.map((o) => <button key={o.id} className="k-btn k-btn-sm" disabled={ocupado} onClick={() => void escolhe(o.id)}>{o.rotulo}</button>)}</div>}
        <div className="flex gap-2 items-end">
            <textarea aria-label={`Mensagem para ${nome}`} rows={2} maxLength={20000} value={entrada} disabled={!!estadoErro} placeholder={estadoErro ? 'Primeiro libere a pasta aqui em cima.' : placeholder || 'O que quer estudar? Link, arquivo ou ideia'} className="glass-input !py-2 text-k-md flex-1 resize-none leading-snug"
                onChange={(e) => setEntrada(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void envia(); } }} />
            <button className={`k-btn shrink-0 ${estadoErro ? '' : 'k-btn-primary'}`} disabled={ocupado || !entrada.trim() || !!estadoErro} onClick={() => void envia()}>Enviar</button>
        </div>
    </section>;
}
