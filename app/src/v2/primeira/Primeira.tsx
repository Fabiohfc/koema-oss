// r23 · o primeiro uso SEM guia. O app se configura sozinho com a conta Claude que a pessoa já tem (Claude Code): ela não escolhe nada.
//   · instalado e logado → a tela some e abre a conversa (esta tela só mostra "Preparando…" por um instante);
//   · instalado e sem login → UM botão, "Entrar com a conta Claude" (abre o login oficial no navegador); o app confere sozinho e entra;
//   · Claude Code não encontrado → aviso claro (o app não instala nada) e nova checagem a cada poucos segundos.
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
interface Resposta { estado: 'pronto' | Fase; sessao?: string; texto?: string; endereco?: string; erro?: string; frase?: string }
const A_CADA_MS = 4000; // sem_claude e esperando: nova checagem sozinha

function Fala({ children, estado = 'parado' }: { children: ReactNode; estado?: 'parado' | 'trabalhando' | 'esperando' }) {
    return <div className="flex items-start gap-3 sm:gap-4">
        <span className="shrink-0 rounded-full overflow-hidden" aria-hidden="true"><Avatar id="koema" nome="Koema" tamanho={52} estado={estado} /></span>
        <div data-fala className="k-card min-w-0 flex-1 !py-3.5 text-koema-text leading-relaxed [&>p+p]:mt-2">{children}</div>
    </div>;
}

export default function Primeira({ aoConcluir }: { estado: EstadoPrimeira; aoConcluir: (sessao: string) => void }) {
    const [fase, setFase] = useState<Fase>('conferindo'), [texto, setTexto] = useState(''), [endereco, setEndereco] = useState(''), [erro, setErro] = useState(''), [ocupado, setOcupado] = useState(false);
    const vivo = useRef(true), consulta = useRef(criarConsulta());
    useEffect(() => { vivo.current = true; return () => { vivo.current = false; }; }, []);
    // `forcar` (botões) sempre roda e vale mais que uma consulta antiga ainda no ar; a consulta periódica não empilha.
    const confere = useCallback(async (forcar = false) => {
        const meu = consulta.current.inicia(forcar); if (meu === null) return;
        try {
            const r = await manda<Resposta>('o2/primeira/automatico', {});
            if (!vivo.current || !consulta.current.vale(meu)) return;
            if (r.estado === 'pronto') { if (r.sessao) aoConcluir(r.sessao); else { window.location.hash = '#/conversa'; window.location.reload(); } return; }
            setFase(r.estado); setTexto(r.texto || r.frase || ''); setEndereco(r.endereco || ''); if (r.erro) setErro(r.erro);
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
    const botaoGratis = <button className="k-btn" data-gratis disabled={ocupado} onClick={() => void usarGratis()}>Usar grátis, sem conta</button>;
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
                        <p><strong>Tem conta Claude?</strong> Eu abro o login no navegador; entre e volte para cá, que eu percebo sozinha.</p>
                        <p><strong>Não tem?</strong> Comece grátis, sem cadastro: uso um modelo gratuito da internet. Dá para trocar depois.</p></Fala>
                    <div className="flex justify-end gap-2">{botaoGratis}<button className="k-btn k-btn-primary" data-entrar disabled={ocupado} onClick={() => void entrar()}>{ocupado ? 'Abrindo…' : 'Entrar com a conta Claude'}</button></div>
                    {erro && <p role="alert" className="text-k-sm text-koema-danger break-words">{erro}</p>}
                </>}
                {fase === 'esperando' && <>
                    <Fala estado="esperando"><p className="flex items-center gap-2" role="status"><Loader2 size={16} className="animate-spin" aria-hidden="true" />Esperando você entrar na conta, no navegador…</p>
                        <p className="k-meta">Quando terminar o login, volte para esta janela. Eu confiro sozinha.</p></Fala>
                </>}
                {fase === 'sem_claude' && <>
                    <Fala estado="esperando"><p className="font-semibold" data-sem-claude>{texto || 'O Claude Code não foi encontrado neste computador. Para usar a sua conta Claude, instale pelo site oficial da Anthropic; ou comece agora, grátis e sem cadastro.'}</p>
                        {endereco && <p><a className="k-btn inline-flex" href={endereco} target="_blank" rel="noreferrer">Abrir o site oficial</a></p>}
                        <p className="k-meta">Assim que o Claude Code estiver instalado, eu percebo sozinha.</p></Fala>
                    <div className="flex justify-end gap-2">{botaoGratis}<button className="k-btn k-btn-primary" onClick={tentarDeNovo}>Já instalei</button></div>
                </>}
                {fase === 'erro' && <>
                    <Fala><p className="font-semibold">Não consegui terminar a configuração.</p>{(texto || erro) && <p className="break-words">{texto || erro}</p>}</Fala>
                    <div className="flex justify-end"><button className="k-btn k-btn-primary" onClick={tentarDeNovo}>Tentar de novo</button></div>
                </>}
            </div>
        </main>
    </div>;
}
