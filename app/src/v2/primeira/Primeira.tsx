// r23 · o primeiro uso SEM guia. Conta já logada (Claude, Antigravity, Codex, Gemini) → a tela some e abre a conversa.
//   · sem conta pronta → "Como você quer conversar comigo?": um botão por motor que existe nesta máquina (conta instalada, motor local
//     respondendo) e o grátis sem cadastro; a lista vem do servidor (11/12: não se limita ao Claude). O app segue conferindo sozinho.
// Nome, inventário do computador, permissões, primeira tarefa e escolha manual do motor saíram daqui (o motor manual continua em
// Configurações › Modelos e contas; memórias de antes, em Configurações › Memórias anteriores).
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Loader2 } from 'lucide-react';
import Avatar from '../agentes/Avatar';
import { manda, erroLegivel } from '../api';
import { Avisos, Dialogo, confirma } from '../kit';
import { estadoJanela, BotoesJanela } from '../janela';
import type { EstadoPrimeira } from './api';
import { criarConsulta } from './consulta';

type Fase = 'conferindo' | 'precisa_entrar' | 'esperando' | 'sem_claude' | 'erro';
interface Opcao { id: string; nome: string; tipo: 'conta' | 'local' | 'gratis'; logado?: boolean }
interface Resposta { estado: 'pronto' | Fase; sessao?: string; texto?: string; endereco?: string; erro?: string; frase?: string; opcoes?: Opcao[] }
// Servidor que não mandou a lista (versão antiga ainda no ar, caso real 11/12): a tela nunca fica sem botão.
const RESERVA: Opcao[] = [{ id: 'conta:claude', nome: 'Claude', tipo: 'conta' }, { id: 'gratis', nome: 'grátis', tipo: 'gratis' }];
const sobre = (o: Opcao) => o.tipo === 'gratis' ? 'Sem cadastro. O que você escrever sai deste computador.' : o.tipo === 'local' ? 'Roda neste computador, sem mandar nada para fora.' : o.id === 'conta:claude' && !o.logado ? 'Abro o login no navegador; entre e volte para cá.' : 'Usa a conta já instalada neste computador.';
const A_CADA_MS = 4000; // sem_claude e esperando: nova checagem sozinha

function Fala({ children, estado = 'parado' }: { children: ReactNode; estado?: 'parado' | 'trabalhando' | 'esperando' }) {
    return <div className="flex items-start gap-3 sm:gap-4">
        <span className="shrink-0 rounded-full overflow-hidden" aria-hidden="true"><Avatar id="koema" nome="Koema" tamanho={52} estado={estado} /></span>
        <div data-fala className="k-card min-w-0 flex-1 !py-3.5 text-koema-text leading-relaxed [&>p+p]:mt-2">{children}</div>
    </div>;
}

export default function Primeira({ aoConcluir }: { estado: EstadoPrimeira; aoConcluir: (sessao: string) => void }) {
    const [fase, setFase] = useState<Fase>('conferindo'), [texto, setTexto] = useState(''), [endereco, setEndereco] = useState(''), [erro, setErro] = useState(''), [ocupado, setOcupado] = useState(false), [opcoes, setOpcoes] = useState<Opcao[]>([]);
    const vivo = useRef(true), consulta = useRef(criarConsulta());
    useEffect(() => { vivo.current = true; return () => { vivo.current = false; }; }, []);
    // `forcar` (botões) sempre roda e vale mais que uma consulta antiga ainda no ar; a consulta periódica não empilha.
    const confere = useCallback(async (forcar = false) => {
        const meu = consulta.current.inicia(forcar); if (meu === null) return;
        try {
            const r = await manda<Resposta>('o2/primeira/automatico', {});
            if (!vivo.current || !consulta.current.vale(meu)) return;
            if (r.estado === 'pronto') { if (r.sessao) aoConcluir(r.sessao); else { window.location.hash = '#/conversa'; window.location.reload(); } return; }
            setFase(r.estado); setTexto(r.texto || r.frase || ''); setEndereco(r.endereco || ''); if (r.opcoes) setOpcoes(r.opcoes); if (r.erro) setErro(r.erro);
        } catch (x) { if (vivo.current && consulta.current.vale(meu)) { setFase('erro'); setTexto(''); setErro(erroLegivel(x)); } }
        finally { consulta.current.termina(meu); }
    }, [aoConcluir]);
    useEffect(() => { void confere(); }, [confere]);
    useEffect(() => {
        if (fase !== 'sem_claude' && fase !== 'esperando' && fase !== 'precisa_entrar') return; // precisa_entrar também: se a pessoa entrou por outro caminho, o app percebe
        const t = window.setInterval(() => void confere(), A_CADA_MS);
        return () => window.clearInterval(t);
    }, [fase, confere]);
    const entrar = async () => {
        setOcupado(true); setErro('');
        consulta.current.invalida(); // uma consulta antiga ainda no ar não pode desfazer o que o clique acabou de fazer, nem deixar a consulta periódica presa
        try { const r = await manda<Resposta>('o2/primeira/motor/conta/entrar', {}); if (r.estado === 'pronto' && r.sessao) { aoConcluir(r.sessao); return; } setFase(r.estado === 'esperando' ? 'esperando' : 'precisa_entrar'); if (r.erro) setErro(r.erro); }
        catch (x) { setErro(erroLegivel(x)); } finally { setOcupado(false); }
    };
    // Sem conta de IA nenhuma: modelo grátis na internet. A tela mostra o resumo do servidor (a conversa sai da máquina) e só segue com o sim.
    const usarGratis = async () => {
        setOcupado(true); setErro(''); consulta.current.invalida();
        try {
            if (!(await confirma({ titulo: 'Usar o modelo grátis?', rotulo: 'Usar grátis', linhas: ['Uso um modelo gratuito da internet (Pollinations), sem cadastro.', 'O que você escrever nas conversas sai deste computador e vai para esse serviço. Não use para assunto confidencial.', 'Dá para trocar depois em Configurações › Modelos e contas.'] }))) return;
            const r = await manda<Resposta>('o2/primeira/motor/gratis', {});
            if (r.estado === 'pronto' && r.sessao) { aoConcluir(r.sessao); return; }
            setFase('erro'); setTexto(r.frase || ''); if (r.erro) setErro(r.erro);
        } catch (x) { setErro(erroLegivel(x)); } finally { setOcupado(false); }
    };
    const escolher = async (o: Opcao) => {
        if (o.tipo === 'gratis') return usarGratis();
        if (o.id === 'conta:claude') return entrar(); // login do Claude: o fluxo de sempre (abre o navegador e espera)
        setOcupado(true); setErro(''); consulta.current.invalida();
        try {
            const r = await manda<Resposta>('o2/primeira/motor/escolher', { id: o.id });
            if (r.estado === 'pronto' && r.sessao) { aoConcluir(r.sessao); return; }
            if (r.estado === 'esperando') { setFase('esperando'); return; }
            setErro(r.frase || r.erro || 'Não deu certo com essa opção. Tente outra.');
        } catch (x) { setErro(erroLegivel(x)); } finally { setOcupado(false); }
    };
    const escolha = <>
        <div className="grid gap-2" role="list">{(opcoes.length ? opcoes : RESERVA).map((o) => <button key={o.id} role="listitem" data-opcao={o.id} disabled={ocupado} onClick={() => void escolher(o)}
            className="k-card text-left !py-3 hover:bg-koema-line/[0.06] disabled:opacity-50"><span className="block font-semibold text-koema-text">{o.tipo === 'gratis' ? 'Usar grátis, sem conta' : o.nome}</span><span className="k-meta">{sobre(o)}</span></button>)}</div>
        {ocupado && <p className="k-meta flex items-center gap-2" role="status"><Loader2 size={14} className="animate-spin" aria-hidden="true" />Configurando e testando…</p>}
        {erro && <p role="alert" className="text-k-sm text-koema-danger break-words">{erro}</p>}
    </>;
    const tentarDeNovo = () => { setFase('conferindo'); setErro(''); void confere(true); };

    return <div data-primeira={fase} className="h-screen flex flex-col bg-koema-bg text-k-md">
        <Dialogo /><Avisos />
        <header className="k-drag shrink-0 h-[var(--k-topo)] flex items-center gap-2 pl-4 pr-2 border-b border-koema-line/[0.09]">
            <img src="/icone-32.png" alt="" width={18} height={18} className="rounded-[5px]" /><span className="font-semibold text-koema-text">Koema</span>
            <span className="flex-1" />{estadoJanela && <BotoesJanela />}
        </header>
        <main className="flex-1 min-h-0 overflow-y-auto">
            <div className="mx-auto w-full max-w-[680px] px-4 sm:px-6 py-6 sm:py-10 space-y-5">
                <h1 className="sr-only">Primeiro uso da Koema</h1>
                {fase === 'conferindo' && <Fala estado="trabalhando"><p className="flex items-center gap-2" role="status"><Loader2 size={16} className="animate-spin" aria-hidden="true" />Preparando a Koema…</p></Fala>}
                {fase === 'precisa_entrar' && <>
                    <Fala estado="esperando"><p className="font-semibold">{texto || 'Como você quer conversar comigo?'}</p>
                        <p>Escolha qualquer uma. Dá para trocar depois em Configurações › Modelos e contas.</p></Fala>
                    {escolha}
                </>}
                {fase === 'esperando' && <>
                    <Fala estado="esperando"><p className="flex items-center gap-2" role="status"><Loader2 size={16} className="animate-spin" aria-hidden="true" />Esperando você entrar na conta, no navegador…</p>
                        <p className="k-meta">Quando terminar o login, volte para esta janela. Eu confiro sozinha.</p></Fala>
                </>}
                {fase === 'sem_claude' && <>
                    <Fala estado="esperando"><p className="font-semibold" data-sem-claude>Como você quer conversar comigo?</p>
                        <p>Escolha qualquer uma. Dá para trocar depois em Configurações › Modelos e contas.</p>
                        <p className="k-meta">Tem conta Claude? Instale o Claude Code {endereco ? <a className="underline" href={endereco} target="_blank" rel="noreferrer">pelo site oficial</a> : 'pelo site oficial'} e eu percebo sozinha.</p></Fala>
                    {escolha}
                </>}
                {fase === 'erro' && <>
                    <Fala><p className="font-semibold">Não consegui terminar a configuração.</p>{(texto || erro) && <p className="break-words">{texto || erro}</p>}</Fala>
                    <div className="flex justify-end"><button className="k-btn k-btn-primary" onClick={tentarDeNovo}>Tentar de novo</button></div>
                </>}
            </div>
        </main>
    </div>;
}
