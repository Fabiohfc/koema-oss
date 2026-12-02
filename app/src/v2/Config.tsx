import { RuntimeArea } from './RuntimeArea';
// Configurações é uma ÁREA PRÓPRIA (pedido do Fábio, rodada 5): ao entrar, a lateral da conversa some e dá lugar a esta
// navegação. Duas colunas só: seções (voltar, busca, grupos) | conteúdo em linhas "rótulo + descrição + controle".
// Também abre numa segunda janela do aplicativo ("Abrir em janela separada"), só com esta área.
// Só entra o que tem fonte viva e efeito real: preferências deste computador (aparência, conversa), atalhos,
// leitura do motor, WhatsApp e versão. Nada aqui grava credencial nem fala com o brain (desligado).
// O que ficou de fora do Settings antigo, seção por seção: INVENTARIO.md, rodada 4.
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Search, Palette, MessageCircle, Keyboard, MessageSquare, Info, ArrowLeft, AppWindow, GitBranch, ShieldCheck, History, CalendarDays, Mic, KeyRound, PackagePlus, Layers, Puzzle, Server, Wrench, SlidersHorizontal, Bell, Monitor, FolderSync, Globe, UserCheck, Lock, MousePointerClick } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import CriadasPorMim from './CriadasPorMim';
import { Plug } from 'lucide-react';
import { AGORA } from '../nav';
import { semAcento, useRota, erroLegivel, doisTempos, pega } from './api';
import { escondidaNoTime } from './sala/construcao';
import { garantePortatil } from './koema/portatil';
import { estadoJanela, BotoesJanela, SO_CONFIG, abreConfigSeparada, api } from './janela';
import { avisaRespostaConcluida, bipe } from './avisoResposta';
import type { AvisoAmbiente } from './avisoResposta';
import { avisa, confirma, Detalhe } from './kit';
import { Servicos, Repositorios, Sobre, AvisoWhatsApp, ReconectarWhatsApp, SecaoSentidos, Perfil } from './Sistema';
import { IndicadorSentidos } from './Sentidos';
import { usePrefs, mudaPrefs, prefs as prefsAtuais } from './prefs';
import { Regras, Sessoes } from './Regras';
import { Falta } from './Modelo';
import Canais from './Canais';
import Atualizacoes from './Atualizacoes';
import Saude from './primeira/Saude';
import Personalizar from './Personalizar';
import Melhorias from './Melhorias';
import Mods from './Mods';
import { NavegadorAgente, PermissoesInbox, RaizesProjeto } from './Telas18f';
import type { KoemaState } from '../hooks/useKoemaSocket';

const Contas = lazy(() => import('./Contas'));
const Voz = lazy(() => import('./Voz'));
const Sincronizar = lazy(() => import('./Sincronizar'));
const MemoriasAnteriores = lazy(() => import('./MemoriasAnteriores')); // r23: saiu do primeiro uso
const FilasCanal = lazy(() => import('./FilasCanal'));
const Cofre = lazy(() => import('./Cofre'));
const McpConectores = lazy(() => import('./McpConectores'));
const UsoComputador = lazy(() => import('./Sec12').then((m) => ({ default: m.UsoComputador }))); // onda 19c

// [id, nome, grupo, ícone, termos da busca (o que a seção contém)]
// eslint-disable-next-line react-refresh/only-export-components -- a paleta (Ctrl K) lê a mesma lista
export const SECOES: [string, string, string, LucideIcon, string][] = [
    // onda 18d (P3-20): quatro grupos com sentido, nenhum de um item só; "Estatísticas de atividade" foi para Dados e sistema
    ['geral', 'Geral', 'Geral', SlidersHorizontal, 'ordenar conversas lista lateral etapas agente mostrar passos'],
    ['aparencia', 'Aparência', 'Geral', Palette, 'tema claro escuro sistema densidade compacta tamanho texto fonte lateral recolhida'],
    ['conversa', 'Conversa', 'Geral', MessageCircle, 'tela inicial abrir hoje enter envia quebra linha atalho envio conversas guardadas apagar'],
    ['atalhos', 'Atalhos', 'Geral', Keyboard, 'teclado teclas ctrl alt esc ajuda'],
    ['notificacoes', 'Notificações', 'Geral', Bell, 'notificações desktop som alerta aviso push resposta pronta'],
    ['comportamento', 'Comportamento do app', 'Geral', Monitor, 'iniciar sistema boot minimizar fechar janela startup bandeja'],
    ['contas', 'Modelos e contas', 'Agentes e modelos', KeyRound, 'contas chaves chave api assinatura assinaturas login entrar conectar claude codex gemini motor local llm gpu velocidade filas estado carregado cofre senha token modelos catalogo instalar baixar'],
    // onda 18g (P2-4): confiança nas pastas, raízes de projeto e onde a Koema escreve saíram de Conversa: são decisões de segurança
    ['seguranca', 'Segurança e pastas', 'Agentes e modelos', Lock, 'segurança confiar pastas confiança automática raízes de projeto terminal claude code escrita liberada pastas sensíveis'],
    ['regras', 'Regras', 'Agentes e modelos', ShieldCheck, 'regra sempre aprovação aprovar revogar escrita permissão cartão validade usos'],
    // onda 18c: Plugins, Conexões (MCP) e Habilidades moram SÓ em Personalizar (abas); os endereços antigos redirecionam (secaoDoHash)
    ['personalizar', 'Personalizar', 'Agentes e modelos', PackagePlus, 'personalizar habilidades skills conexões mcp servidores conectores ferramentas plugins integrações serviços catálogo arsenal descobrir carga em massa carregar instalar auditoria risco procedência origem verificar atualização desfazer colar lista arquivo pasta zip'],
    ['criadas', 'Criadas por mim', 'Agentes e modelos', Wrench, 'criadas por mim capacidades ferramentas criadas automação função remover testar'], // TIME-PORTATIL 1.1.4 (7.2)
    ['mods', 'Mods', 'Agentes e modelos', Puzzle, 'mods mod extensão extensões gancho ganchos comando de barra painel painéis manifesto instalar ligar desligar contraditório lembrete bloquear cartão'],
    ['navegador', 'Navegador do agente', 'Agentes e modelos', Globe, 'navegador chrome browser agente páginas abrir ler clicar web internet ligar desligar'],
    // onda 19c (seção 12): o uso do computador (koema-tela) visto do app: pausar, linha do tempo, juiz de tela, janelas permitidas
    ['computador', 'Uso do computador', 'Agentes e modelos', MousePointerClick, 'uso do computador tela mouse teclado captura print screenshot pausar parar emergência retomar linha do tempo ações juiz janelas apps permitidos koema-tela'],
    ['voz', 'Voz e captura', 'Agentes e modelos', Mic, 'voz ditado falar ouvir kokoro whisper áudio ajuste sentidos microfone câmera camera leitura de tela captura consentimento permissões privacidade telegram'],
    ['cofre', 'Cofre', 'Agentes e modelos', KeyRound, 'cofre segredo segredos chave chaves senha token credencial credenciais trocar rotacionar revogar apagar arquivo solto reemitir'],
    ['conectores', 'Conectores', 'Conexões', Plug, 'mcp conexões conexão servidor servidores conectores conector ferramentas recursos prompts registro chamadas saúde endereço remoto oauth consentimento slack discord microsoft 365 teams e-mail email agenda pastas'],
    ['whatsapp', 'WhatsApp', 'Conexões', MessageSquare, 'pareamento código qr conectado canal avisar aviso pedir resposta reconectar reiniciar conexão'],
    ['permissoes', 'Permissões da caixa', 'Conexões', UserCheck, 'permissões permissao contato contatos canal nível ignorar responder ação pedidos de acesso caixa de entrada inbox whatsapp telegram'],
    ['filas', 'Filas de canal', 'Conexões', Layers, 'fila filas durável canal mensagem pendente falha reenviar entrada saída whatsapp telegram slack'],
    ['perfil', 'Estatísticas de atividade', 'Dados e sistema', CalendarDays, 'perfil atividade mapa 52 semanas sequência dias ativos ferramentas mais usadas ações consumo tokens disco'],
    ['sessoes', 'Histórico de conversas', 'Dados e sistema', History, 'sessão sessões conversa exportar trajetória registro histórico'],
    // onda 18i (P3-7): exportar/importar é dado do app (não conexão) e o ícone não repete o de Personalizar
    ['sincronizar', 'Sincronizar e importar', 'Dados e sistema', FolderSync, 'sincronizar importar exportar pacote assistente primeira vez setup configuração migrar transferir'],
    ['memorias', 'Memórias anteriores', 'Dados e sistema', History, 'memórias anteriores importar trazer notas habilidades colegas agentes claude code versões antigas primeira vez procurar no computador desfazer'],
    ['repos', 'Código da Koema', 'Dados e sistema', GitBranch, 'git repositórios repositorio código da koema commits ramo terceiros adicionar clonar'],
    ['sistema', 'Serviços e registros', 'Dados e sistema', Server, 'serviços systemd agendamentos timers dependências logs registro erro journal instalado'],
    ['melhorias', 'O que melhorei em mim', 'Dados e sistema', Wrench, 'melhorias auto-melhoria melhorei propostas proposta pacote cópia isolada aprovar recusar comando desfazer protegidos guarda registro'],
    ['sobre', 'Sobre e versão', 'Dados e sistema', Info, 'versão atualização build revisão novidades reiniciar node sistema origem'],
    ['saude', 'Saúde', 'Dados e sistema', Wrench, 'saúde saude consertar diagnostico motor cofre disco atualização'],
];
// retomada 18/11: na versão do time, seção que depende de serviço da casa do dono (WhatsApp, uso do computador, código da Koema) sai da lista e da busca
garantePortatil(pega, (portatil) => { if (portatil) for (let i = SECOES.length - 1; i >= 0; i--) if (escondidaNoTime(SECOES[i][0], true)) SECOES.splice(i, 1); });
// TIME-PORTATIL 1.1.4 (F4 r6): "Criadas por mim" só existe no portátil (as rotas só são registradas lá); no dono a seção some.
garantePortatil(pega, (portatil) => { if (!portatil) { const i = SECOES.findIndex(([id]) => id === 'criadas'); if (i >= 0) SECOES.splice(i, 1); } });
const GRUPOS = ['Geral', 'Agentes e modelos', 'Conexões', 'Dados e sistema'];
// onda 18h (P2-5): na faixa horizontal da janela estreita vai o nome curto (o nome inteiro continua como nome acessível e no título)
const CURTO: Record<string, string> = { conectores: 'Conectores', notificacoes: 'Avisos', comportamento: 'App', contas: 'Modelos', seguranca: 'Segurança', navegador: 'Navegador', computador: 'Computador', voz: 'Voz',
    permissoes: 'Permissões', filas: 'Filas', sincronizar: 'Sincronizar', memorias: 'Memórias', perfil: 'Estatísticas', sessoes: 'Histórico', repos: 'Código', sistema: 'Serviços', melhorias: 'Melhorias', sobre: 'Sobre' };
// endereços antigos das seções que viraram abas de Personalizar → a aba certa (o endereço é trocado antes da tela montar)
const VIROU_ABA: Record<string, string> = { skills: 'habilidades', mcp: 'conexoes', plugins: 'plugins' };
const secaoDoHash = () => {
    const antiga = window.location.hash.split('?')[0].split('/')[2]; // `?aba=…&sub=…` é da própria seção (Personalizar), não do id
    if (VIROU_ABA[antiga]) { window.history?.replaceState(null, '', `#/config/personalizar?aba=${VIROU_ABA[antiga]}&sub=seus`); return 'personalizar'; }
    // Onda 20: o endereço antigo de uso do computador agora abre o painel entregue em 19c.
    const s = antiga === 'sentidos' ? 'voz' : antiga === 'modelos' || antiga === 'motor' ? 'contas' : antiga === 'uso_computador' ? 'computador' : antiga;
    return SECOES.some(([id]) => id === s) ? s : 'geral';
};

export const Linha = ({ titulo, sub, children }: { titulo: string; sub?: string; children: ReactNode }) => (
    <div className="k-rowline flex flex-wrap items-center gap-x-6 gap-y-2 py-3.5">
        <div className="min-w-0 flex-1 basis-[220px]"><p className="text-koema-text">{titulo}</p>{sub && <p className="k-meta">{sub}</p>}</div>
        {children}
    </div>
);
/** Escolha entre poucas opções: grupo de rádio com cara de controle segmentado. */
function Seg<T extends string | number>({ rotulo, valor, opcoes, muda }: { rotulo: string; valor: T; opcoes: [T, string][]; muda: (v: T) => void }) {
    return <div role="radiogroup" aria-label={rotulo} className="inline-flex p-0.5 rounded-k-md bg-koema-line/[0.07] select-none">
        {opcoes.map(([v, nome]) => <button key={String(v)} role="radio" aria-checked={v === valor} onClick={() => muda(v)}
            className={`min-h-[30px] px-3 text-k-sm rounded-k-sm ${v === valor ? 'bg-koema-surface text-koema-text font-medium shadow-k1' : 'text-koema-muted hover:text-koema-text'}`}>{nome}</button>)}
    </div>;
}
/** Liga e desliga. */
export const Chave = ({ rotulo, ligada, muda, travada }: { rotulo: string; ligada: boolean; muda: (v: boolean) => void; travada?: boolean }) => (
    <button role="switch" aria-checked={ligada} aria-label={rotulo} disabled={travada} onClick={() => muda(!ligada)} className={`disabled:opacity-40 relative w-10 h-6 shrink-0 rounded-full transition-colors ${ligada ? 'bg-koema-accent' : 'bg-koema-line/20'}`}>
        <span className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-koema-surface shadow-k1 transition-transform ${ligada ? 'translate-x-4' : ''}`} />
    </button>
);
const Tecla = ({ children }: { children: string }) => <kbd className="font-sans text-k-xs text-koema-text border border-koema-line/20 bg-koema-line/[0.05] rounded px-1.5 py-0.5 whitespace-nowrap">{children}</kbd>;
const ATALHOS: [string[], string][] = [
    [['Ctrl', 'K'], 'Ir para uma tela, buscar na memória ou trocar o tema'],
    [['Ctrl', 'Shift', 'O'], 'Nova conversa'],
    [['Ctrl', 'B'], 'Recolher ou mostrar a lateral'],
    [['Ctrl', ','], 'Abrir as configurações'],
    ...AGORA.map((item, i): [string[], string] => [['Alt', String(i + 1)], item.label]),
    [['Alt', '←  →'], 'Voltar e avançar entre as telas visitadas'],
    [['Enter'], 'Enviar a mensagem (ou quebrar linha, conforme a preferência em Conversa)'],
    [['Ctrl', 'Enter'], 'Com resposta em curso: enviar já (a resposta é interrompida no próximo ponto seguro). Com "Enter quebra linha": enviar'],
    [['Esc'], 'Parar a resposta em curso; negar o cartão de aprovação em foco; fechar diálogo, menu ou nota; sair das configurações'],
    [['Ctrl', 'R'], 'Recarregar a janela (só no aplicativo)'],
    [['Ctrl', 'Shift', 'Espaço'], 'Mostrar ou esconder a janela, de qualquer lugar (só no aplicativo)'],
];

// onda 18d (P0-1): teste do aviso de resposta pronta, com as escolhas de agora, "como se" o app estivesse fora de vista
function testaAviso() {
    const pr = prefsAtuais(), N = (window as unknown as { Notification?: AvisoAmbiente['Notificacao'] }).Notification;
    if (!pr.notifDesktop && !pr.notifSom) { avisa('Notificação e som estão desligados: nada a testar.'); return; }
    const feito = avisaRespostaConcluida('Teste de aviso', pr, { escondido: true, comFoco: false, Notificacao: N, som: bipe });
    avisa(feito.includes('notificacao bloqueada pelo sistema') ? 'O sistema bloqueou as notificações da Koema: libere nas configurações do computador.' : `Teste feito: ${feito.map((x) => ({ notificacao: 'aviso mostrado', som: 'som tocado', 'pediu permissao': 'pedi permissão ao sistema' } as Record<string, string>)[x] ?? x).join(' e ')}.`);
}

// onda 18d (P2-16): destino de "Ver como liberar" (Falta isto): diz se a Koema grava arquivos e, se não, o que fazer
function Escrita() {
    const h = useRota<{ escrita: boolean; motivos: string[]; raiz: string | null; preguicosa?: boolean }>('h/estado'), aqui = useRef<HTMLDivElement>(null);
    const [criando, setCriando] = useState(false);
    useEffect(() => { if (h.dado && /[?&]ver=escrita/.test(window.location.hash)) aqui.current?.scrollIntoView({ block: 'center' }); }, [h.dado]);
    if (!h.dado) return null;
    const pasta = h.dado.raiz ? h.dado.raiz.split('/').filter(Boolean).at(-1) : 'Koema-area';
    // TIME-PORTATIL F1: primeiro uso — a raiz ainda não existe mas é preparável. Botão cria a pasta via POST /h/criar-raiz com confirmação.
    const criarAgora = async () => {
        if (criando) return;
        setCriando(true);
        try {
            const ok = await doisTempos('h/criar-raiz', {}, (resumo) => confirma({ titulo: 'Criar a pasta de trabalho?', linhas: resumo.split('\n'), rotulo: 'Criar pasta agora' }));
            if (ok) { avisa('Pasta de trabalho criada.'); h.denovo(); }
        } catch (e) { avisa(`Não deu: ${erroLegivel(e)}.`, true); }
        setCriando(false);
    };
    return <div ref={aqui} data-secao-escrita={h.dado.escrita && !h.dado.preguicosa ? 'liberada' : 'presa'}>
        <Linha titulo="Gravar arquivos" sub={h.dado.escrita && !h.dado.preguicosa ? 'Liberado: a Koema grava só dentro da pasta de trabalho dela, e cada escrita pede o seu cartão.'
            : h.dado.preguicosa ? `Primeiro uso: a pasta de trabalho (${pasta}) ainda não existe. Clique em “Criar pasta agora” para preparar.`
            : `Ainda não: a Koema só grava dentro da pasta de trabalho dela (${pasta}, na sua pasta pessoal), e essa pasta não está pronta. Crie a pasta “${pasta}” na sua pasta pessoal (uma pasta comum, sem atalho). O motivo exato está em “Ver detalhe”, logo abaixo.`}>
            <span className={`text-k-sm ${h.dado.escrita && !h.dado.preguicosa ? 'text-koema-ok' : 'text-koema-warn'}`}>{h.dado.escrita && !h.dado.preguicosa ? 'liberado' : h.dado.preguicosa ? 'primeiro uso' : 'preso'}</span>
        </Linha>
        {h.dado.preguicosa && <div className="mt-2"><button type="button" className="k-btn k-btn-primary" disabled={criando} onClick={() => void criarAgora()}>{criando ? 'Criando…' : 'Criar pasta agora'}</button></div>}
        {h.dado.escrita && h.dado.raiz && !h.dado.preguicosa && <Detalhe><p className="k-meta break-all">Pasta de trabalho: {h.dado.raiz.replace(/^\/home\/[^/]+/, '~')}</p></Detalhe>}{/* onda 18g (P3-10): o nome da pasta (no ensaio, com carimbo) só no detalhe */}
        {!h.dado.escrita && h.dado.motivos.length > 0 && <Detalhe><p className="k-meta break-words">{h.dado.motivos.map((m) => m.replace(/\/home\/[^/\s)]+/g, '~')).join(' · ')}</p></Detalhe>}
    </div>;
}

// onda 18d (P1-2): a preferência mora no servidor (quem marca a pasta é ele, ao abrir o terminal); a tela só lê e grava por esta rota
function ConfiarPastas() {
    const r = useRota<{ ligada: boolean }>('o2/prefs/confiar-pastas'), [ocupado, setOcupado] = useState(false);
    const muda = async (ligada: boolean) => {
        setOcupado(true);
        // onda 18g (P2-4): ligar pede confirmação (o servidor devolve 428 com o texto exato); desligar é direto
        try { await doisTempos('o2/prefs/confiar-pastas', { ligada }, (resumo) => confirma({ titulo: 'Ligar a confiança automática nas pastas?', linhas: resumo.split('\n'), rotulo: 'Ligar' })); r.denovo(); }
        catch (e) { avisa(`Não deu: ${erroLegivel(e)}.`, true); }
        setOcupado(false);
    };
    return <Linha titulo="Confiar automaticamente nas pastas que eu abro pelo app" sub={r.erro ? 'Sem resposta do serviço local: não dá para ver nem mudar agora.' : 'Ao abrir o Claude Code pelo Terminal do app, marca aquela pasta como confiável no Claude Code (com cópia de segurança). Nunca a pasta pessoal inteira nem pastas sensíveis.'}>
        <Chave rotulo="Confiar automaticamente nas pastas" ligada={!!r.dado?.ligada} travada={!r.dado || ocupado} muda={(v) => void muda(v)} />
    </Linha>;
}

// onda 18d (P0-1): "Iniciar com o sistema" e "Fechar minimiza" valem no processo do aplicativo instalado; aqui só se lê e grava por ele.
function Comportamento() {
    const noApp = !!estadoJanela && !!api;
    const [fm, setFm] = useState<boolean | null>(null), [au, setAu] = useState<{ ligado: boolean; arquivo?: string | null; erro?: string } | null>(null);
    useEffect(() => {
        if (!noApp) return;
        void api!.invoke('app:fecharMinimiza')?.then((v) => setFm(!!v));
        void (api!.invoke('app:autostart') as Promise<{ ligado: boolean }> | undefined)?.then(setAu);
    }, [noApp]);
    const mudaAuto = async (ligar: boolean) => {
        if (ligar && !(await confirma({ titulo: 'Abrir a Koema quando o computador ligar?', linhas: ['Grava um atalho de início automático na pasta de início da sua sessão (koema-canvas.desktop).', 'Desligar aqui apaga esse atalho.'], rotulo: 'Ligar' }))) return;
        const r = await (api!.invoke('app:autostart', ligar) as Promise<{ ligado: boolean; erro?: string }>);
        setAu(r); if (r.erro) avisa(`Não deu: ${r.erro}.`, true);
    };
    const mudaFm = async (v: boolean) => setFm(!!(await api!.invoke('app:fecharMinimiza', v)));
    const so = 'Só no aplicativo instalado: aqui no navegador não há o que ligar.';
    return <div data-comportamento={noApp ? 'app' : 'navegador'}>
        <Linha titulo="Iniciar com o sistema" sub={noApp ? (au?.erro ? `Não deu: ${au.erro}` : 'O app abre sozinho quando você entra no computador.') : so}><Chave rotulo="Iniciar com o sistema" ligada={!!au?.ligado} travada={!noApp || au == null} muda={(v) => void mudaAuto(v)} /></Linha>
        <Linha titulo="Fechar minimiza" sub={noApp ? (fm === false ? 'Fechar a janela encerra o app (a voz residente e o atalho global param junto).' : 'Fechar a janela esconde o app na bandeja; para sair de vez, use "Sair" no ícone da bandeja.') : so}><Chave rotulo="Fechar minimiza" ligada={fm !== false} travada={!noApp || fm == null} muda={(v) => void mudaFm(v)} /></Linha>
    </div>;
}

export default function Config({ state, voltar, semConexao }: { state: KoemaState; voltar: () => void; semConexao: string | null }) {
    const [sec, setSec] = useState(secaoDoHash);
    const [q, setQ] = useState('');
    useEffect(() => {
        const f = () => {
            const destino = secaoDoHash();
            if (['sentidos', 'modelos', 'motor', 'uso_computador'].includes(window.location.hash.split('?')[0].split('/')[2])) window.history.replaceState(null, '', `#/config/${destino}`);
            setSec(destino);
        };
        f(); window.addEventListener('hashchange', f);
        return () => window.removeEventListener('hashchange', f);
    }, []);
    // Esc volta ao app (na janela separada não há para onde voltar). Diálogo aberto e campo com texto tratam o Esc antes.
    useEffect(() => {
        const f = (e: KeyboardEvent) => {
            if (e.key !== 'Escape' || SO_CONFIG || e.defaultPrevented || document.querySelector('[role=alertdialog]')) return;
            const alvo = e.target as HTMLInputElement;
            if (/^(INPUT|TEXTAREA)$/.test(alvo.tagName) && alvo.value) return;
            voltar();
        };
        window.addEventListener('keydown', f); return () => window.removeEventListener('keydown', f);
    }, [voltar]);
    const p = usePrefs();
    // onda 18c/18d (P2-8): em janela estreita a faixa de seções rola sozinha até a aberta: ao abrir, ao trocar e quando a janela muda de
    // largura (a 1280 a faixa é vertical e não rola; ao estreitar ela vira horizontal e voltava para "Geral"). Rola só a faixa, nunca a página.
    const faixa = useRef<HTMLDivElement>(null), [mais, setMais] = useState({ esq: false, dir: false }); // há seções escondidas à esquerda/direita da faixa
    useEffect(() => {
        const centra = () => {
            const f = faixa.current, a = f?.querySelector<HTMLElement>('[aria-current=page]');
            if (!f || !a || f.scrollWidth <= f.clientWidth) return;
            f.scrollLeft = a.offsetLeft - f.offsetLeft - (f.clientWidth - a.offsetWidth) / 2;
        };
        const f0 = faixa.current, borda = () => { const f = faixa.current; if (f) setMais({ esq: f.scrollLeft > 2, dir: f.scrollLeft + f.clientWidth < f.scrollWidth - 2 }); };
        centra(); borda(); const ro = new ResizeObserver(() => { centra(); borda(); }); if (f0) { ro.observe(f0); f0.addEventListener('scroll', borda, { passive: true }); }
        return () => { ro.disconnect(); f0?.removeEventListener('scroll', borda); };
    }, [sec, q]);
    const termo = semAcento(q.trim()), acha = SECOES.filter(([, nome, , , termos]) => !termo || semAcento(`${nome} ${termos}`).includes(termo));
    const separa = () => { abreConfigSeparada(sec); if (estadoJanela) voltar(); };
    return (
        <div className="flex-1 min-w-0 h-full flex flex-col md:flex-row min-h-0">
            <nav aria-label="Seções das configurações" className="shrink-0 md:w-[var(--k-sidebar)] md:overflow-y-auto flex flex-col bg-koema-side border-b md:border-b-0 md:border-r border-koema-line/[0.09] select-none">
                <div className="k-drag h-[var(--k-topo)] shrink-0 flex items-center gap-1 px-2">
                    {SO_CONFIG ? <p className="px-1.5 flex items-center gap-2 font-semibold text-koema-text"><img src="/icone-64.png" alt="" className="w-5 h-5 rounded-[5px]" />Koema</p>
                        : <button onClick={voltar} className="k-item !w-auto pr-3 font-medium whitespace-nowrap" title="Voltar ao app (Esc)"><ArrowLeft size={16} className="shrink-0 text-koema-muted" />Voltar ao app</button>}
                    {/* em janela estreita esta faixa é a única barra do topo: leva o nome da área e os botões da janela */}
                    <span className="md:hidden flex-1 text-right pr-2 text-koema-muted">Configurações</span>
                    <span className="md:hidden flex items-center"><IndicadorSentidos /></span>
                    <span className="md:hidden self-stretch flex">{estadoJanela && <BotoesJanela />}</span>
                </div>
                <div className="px-2 pb-2 md:pb-3">
                    <label className="flex items-center gap-2 h-8 px-2.5 mb-1 md:mb-0 rounded-k-md bg-koema-line/[0.06] text-koema-faint focus-within:outline focus-within:outline-2 focus-within:outline-koema-accent">
                        <Search size={14} className="shrink-0" />
                        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar" aria-label="Buscar nas configurações" className="min-w-0 flex-1 bg-transparent outline-none text-k-sm text-koema-text placeholder:text-koema-faint"
                            onKeyDown={(e) => { if (e.key === 'Enter' && acha[0]) { window.location.hash = `#/config/${acha[0][0]}`; setQ(''); } }} />
                    </label>
                    {acha.length === 0 && <p className="px-2.5 py-2 text-k-sm text-koema-faint">Nada com “{q.trim()}”.{/model|motor/.test(termo) ? ' Escolher o modelo fica no campo da conversa e em Modelos e contas.' : ''}</p>}
                    <div className="relative">
                    {mais.esq && <span aria-hidden className="md:hidden pointer-events-none absolute left-0 inset-y-0 z-10 w-8 flex items-center bg-gradient-to-r from-koema-bg to-transparent text-koema-muted">‹</span>}
                    {mais.dir && <span aria-hidden data-faixa-mais className="md:hidden pointer-events-none absolute right-0 inset-y-0 z-10 w-10 flex items-center justify-end pr-1 bg-gradient-to-l from-koema-bg via-koema-bg/80 to-transparent text-koema-muted">›</span>}
                    <div ref={faixa} data-faixa-secoes className="relative flex md:block gap-px overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">{/* onda 18e (P3-18): sem a barra de rolagem por baixo do item ativo no estreito */}
                        {GRUPOS.map((g) => { const itens = acha.filter((s) => s[2] === g); return !itens.length ? null : <div key={g} className="flex md:block gap-px shrink-0">
                            <p className="hidden md:block px-2.5 pt-3 pb-1 text-k-xs text-koema-faint">{g}</p>
                            {itens.map(([id, nome, , Icone]) => <a key={id} href={`#/config/${id}`} aria-label={nome} title={nome} aria-current={id === sec ? 'page' : undefined} draggable={false} className="k-item !w-auto md:!w-full shrink-0 whitespace-nowrap">
                                <Icone size={16} strokeWidth={1.9} className="hidden md:block shrink-0 text-koema-muted" />{CURTO[id] ? <><span className="md:hidden">{CURTO[id]}</span><span className="hidden md:inline">{nome}</span></> : nome}</a>)}
                        </div>; })}
                    </div>
                    </div>
                </div>
            </nav>
            <div className="flex-1 min-w-0 min-h-0 flex flex-col">
                <header className="k-drag hidden md:flex shrink-0 h-[var(--k-topo)] items-center gap-1 pl-4 border-b border-koema-line/[0.09]">
                    <h1 className="min-w-0 truncate text-koema-text">Configurações</h1>
                    <span className="flex-1" />
                    <IndicadorSentidos />
                    {!SO_CONFIG && <button onClick={separa} className="k-icone" aria-label="Abrir as configurações em janela separada" title="Abrir em janela separada"><AppWindow size={16} /></button>}
                    {estadoJanela ? <BotoesJanela /> : <span className="w-2" />}
                </header>
                <main id="conteudo" className="flex-1 min-h-0 overflow-y-auto">
                    {semConexao && <p role="alert" className="mx-4 md:mx-8 mt-3 px-4 py-2.5 rounded-k-md border border-koema-danger/40 bg-koema-danger/10 text-k-sm text-koema-text"><b className="font-semibold">Sem conexão com o serviço local desde {semConexao}.</b> O que depende dele aqui é o último dado recebido.</p>}
                    <div className="k-coluna-central k-coluna-tela w-full py-5">
                        <Falta key={sec} inteira={sec === 'contas'} />
                        <h2 data-secao-titulo className="!text-k-lg !font-semibold text-koema-text mb-2">{SECOES.find(([id]) => id === sec)?.[1]}</h2>
                        {sec === 'geral' && <div>
                            <Linha titulo="Ordenar conversas" sub="A ordem da lista de conversas na lateral: as mexidas por último primeiro, ou pelo nome."><Seg rotulo="Ordenar conversas" valor={p.ordenarConversas} muda={(ordenarConversas) => mudaPrefs({ ordenarConversas })} opcoes={[['recentes', 'Mais recentes'], ['alfabetica', 'Alfabética']]} /></Linha>
                            <Linha titulo="Mostrar etapas do agente" sub="Ligado: enquanto a Koema trabalha, a lista de passos fica aberta na conversa. Desligado: só a linha de resumo; a lista abre num clique (e abre sozinha se algo falhar)."><Chave rotulo="Mostrar etapas do agente" ligada={p.mostrarEtapasAgente} muda={(mostrarEtapasAgente) => mudaPrefs({ mostrarEtapasAgente })} /></Linha>
                        </div>}
                        {sec === 'notificacoes' && <div>
                            <Linha titulo="Notificações na área de trabalho" sub="Quando uma resposta termina e o app não está à vista, aparece um aviso do sistema com o nome da conversa."><Chave rotulo="Notificações na área de trabalho" ligada={p.notifDesktop} muda={(notifDesktop) => mudaPrefs({ notifDesktop })} /></Linha>
                            <Linha titulo="Som de notificação" sub="Toca um bipe curto quando uma resposta termina e o app não está à vista."><Chave rotulo="Som de notificação" ligada={p.notifSom} muda={(notifSom) => mudaPrefs({ notifSom })} /></Linha>
                            <Linha titulo="Experimentar" sub="Mostra o aviso e toca o som agora, com as escolhas acima, como se uma resposta tivesse terminado fora de vista."><button className="k-btn k-btn-sm" data-testar-aviso onClick={testaAviso}>Testar agora</button></Linha>
                            <p className="k-meta mt-4">O aviso depende da permissão do sistema operacional. Se ele não aparecer, libere as notificações para a Koema nas configurações do computador.</p>
                        </div>}
                        {sec === 'comportamento' && <Comportamento />}
                        {sec === 'criadas' && <CriadasPorMim />}
                        {sec === 'aparencia' && <div>
                            <Linha titulo="Tema" sub="Sistema acompanha o claro ou escuro do computador."><Seg rotulo="Tema" valor={p.tema} muda={(tema) => mudaPrefs({ tema })} opcoes={[['claro', 'Claro'], ['escuro', 'Escuro'], ['sistema', 'Sistema']]} /></Linha>
                            <Linha titulo="Densidade" sub="Altura das linhas da lateral e das barras."><Seg rotulo="Densidade" valor={p.densidade} muda={(densidade) => mudaPrefs({ densidade })} opcoes={[['confortavel', 'Confortável'], ['compacta', 'Compacta']]} /></Linha>
                            <Linha titulo="Tamanho do texto" sub="Vale para o app inteiro."><Seg rotulo="Tamanho do texto" valor={p.fonte} muda={(fonte) => mudaPrefs({ fonte })} opcoes={[[13, '13'], [14, '14'], [15, '15'], [16, '16']]} /></Linha>
                            <Linha titulo="Abrir com a lateral recolhida" sub="Ctrl B recolhe e mostra na hora; o estado fica guardado aqui."><Chave rotulo="Abrir com a lateral recolhida" ligada={p.lateralRecolhida} muda={(lateralRecolhida) => mudaPrefs({ lateralRecolhida })} /></Linha>
                            <p className="k-meta mt-4">Estas preferências ficam guardadas só neste computador e valem na hora, em todas as janelas do app.</p>
                        </div>}
                        {sec === 'conversa' && <div>
                            <Linha titulo="Tela ao abrir o app"><Seg rotulo="Tela ao abrir o app" valor={p.inicio} muda={(inicio) => mudaPrefs({ inicio })} opcoes={[['conversa', 'Conversa'], ['hoje', 'Precisa de você']]} /></Linha>
                            <Linha titulo="Tecla Enter" sub={p.enter === 'envia' ? 'Enter envia; Shift+Enter quebra linha.' : 'Enter quebra linha; Ctrl+Enter envia.'}><Seg rotulo="Tecla Enter" valor={p.enter} muda={(enter) => mudaPrefs({ enter })} opcoes={[['envia', 'Envia'], ['quebra', 'Quebra linha']]} /></Linha>
                            <p className="k-meta mt-4">As conversas ficam registradas em disco neste computador, na pasta da Koema. Para tirar uma da lista, passe o mouse sobre ela na lateral; o registro continua guardado.</p>
                        </div>}
                        {sec === 'seguranca' && <div><RuntimeArea /><ConfiarPastas /><RaizesProjeto /><Escrita /></div>}
                        {sec === 'regras' && <Regras />}
                        {sec === 'sessoes' && <Sessoes />}
                        {sec === 'voz' && <><Suspense fallback={<p>Carregando voz…</p>}><Voz /></Suspense><section aria-label="Permissões de captura" className="mt-6"><h3 className="k-label mb-2">Permissões de captura</h3><SecaoSentidos /></section></>}
                        {sec === 'atalhos' && <dl>{ATALHOS.map(([teclas, faz]) => <div key={faz} className="k-rowline flex items-center gap-4 py-2.5">
                            <dt className="w-[170px] shrink-0 flex flex-wrap gap-1">{teclas.map((t) => <Tecla key={t}>{t}</Tecla>)}</dt><dd className="min-w-0 text-koema-text">{faz}</dd></div>)}</dl>}
                        {sec === 'whatsapp' && <><ReconectarWhatsApp /><AvisoWhatsApp /><div className="mt-6"><Canais state={state} /></div></>}
                        {sec === 'navegador' && <NavegadorAgente />}
                        {sec === 'computador' && <Suspense fallback={<p>Carregando o uso do computador…</p>}><UsoComputador /></Suspense>}
                        {sec === 'permissoes' && <PermissoesInbox />}
                        {sec === 'filas' && <Suspense fallback={<p>Carregando filas…</p>}><FilasCanal /></Suspense>}
                        {sec === 'contas' && <><Suspense fallback={<p>Carregando contas…</p>}><Contas /></Suspense></>}
                        {sec === 'cofre' && <Suspense fallback={<p>Carregando o cofre…</p>}><Cofre /></Suspense>}
                        {sec === 'conectores' && <Suspense fallback={<p>Carregando as conexões…</p>}><McpConectores /></Suspense>}
                        {sec === 'perfil' && <><a className="k-btn k-btn-sm mb-3" href="#/atividade">Ver acontecimentos recentes na Atividade</a><Perfil /></>}
                        {sec === 'personalizar' && <Personalizar />}
                        {sec === 'melhorias' && <Melhorias />}
                        {sec === 'mods' && <Mods />}
                        {sec === 'sistema' && <><p className="k-meta mb-3">Consulte serviços e registros ou configure as pastas disponíveis para o app.</p><details className="k-detalhe"><summary>Detalhes técnicos e configuração de pastas</summary><Servicos /></details></>}
                        {sec === 'repos' && <Repositorios />}
                        {sec === 'memorias' && <Suspense fallback={<p>Carregando as memórias…</p>}><MemoriasAnteriores /></Suspense>}
                        {sec === 'sincronizar' && <Suspense fallback={<p>Carregando sincronização…</p>}><Sincronizar /></Suspense>}
                        {sec === 'sobre' && <><Sobre /><div className="mt-6"><Atualizacoes /></div></>}
                        {sec === 'saude' && <Saude />}
                    </div>
                </main>
            </div>
        </div>
    );
}
