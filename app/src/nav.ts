import { Inbox, MessageCircle, SquareTerminal, Waypoints, Activity, MessageSquare, Settings, FolderOpen, Terminal, Workflow, ScanSearch, Headphones, Palette, GitBranch, HeartPulse } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

export type NavGroup = 'Trabalho' | 'Criação' | 'Conhecimento' | 'Canais' | 'Sistema' | 'Configurações';

export interface NavItem {
    slug: string;
    label: string;
    sub: string;
    Icon: LucideIcon;
    group: NavGroup;
    /** termos extra pra busca do comando rápido (Ctrl+K) */
    hints?: string;
}

/** Grupos da lateral: ordem fixa dos cabeçalhos. A ordem dentro de cada grupo
 *  se ajusta ao uso (mais usados primeiro), persistida em localStorage pelo Sidebar. */
export const NAV_GROUP_ORDER: NavGroup[] = ['Trabalho', 'Criação', 'Conhecimento', 'Canais'];
export const NAV_GROUPS_MAP: Record<string, NavGroup> = {
    // 'hoje' mora fixo no topo da lateral (fora dos grupos); removido daqui para evitar duplicação.
    agentes: 'Trabalho', automacoes: 'Trabalho', repositorio: 'Trabalho', // onda 18c: Repositório é trabalho, não canal
    criar: 'Criação', predador: 'Criação',
    memoria: 'Conhecimento', reunioes: 'Conhecimento', arquivos: 'Conhecimento', atividade: 'Conhecimento',
    canais: 'Canais', terminal: 'Canais',
};

/** Fonte única da navegação: lateral, barra de abas do celular, comando rápido e link direto (#/slug) leem daqui.
 *  Destino de cada tela antiga: INVENTARIO.md. As telas cuja fonte (brain) está desligada por D265 não são montadas:
 *  o código fica no disco e o endereço antigo cai na tela nova mais próxima.
 *  `TODOS` é a lista inteira, sempre completa (quem resolve uma rota — `itemDoSlug` — precisa achar a tela mesmo
 *  "em construção", para mostrar a mensagem honesta em vez de cair, calado, em outra tela). */
const TODOS: NavItem[] = [
    { slug: 'hoje', label: 'Precisa de você', sub: 'O que espera você agora', Icon: Inbox, group: 'Trabalho', hints: 'hoje inicio decisoes aprovar pendencias frentes overview approvals pending projects' },
    { slug: 'agentes', label: 'Agentes', sub: 'O que cada agente está fazendo e quem espera você', Icon: SquareTerminal, group: 'Trabalho', hints: 'tmux claude codex sessoes orchestra terminal workspace' },
    { slug: 'automacoes', label: 'Automações', sub: 'Rotinas que leem a casa e avisam aqui dentro', Icon: Workflow, group: 'Trabalho', hints: 'automacao automações fluxo fluxos rotina agendar horario gatilho passos resumo da manha timers automations' },

    { slug: 'criar', label: 'Criar', sub: 'Lâminas e imagens por conversa, canvas e versões', Icon: Palette, group: 'Criação', hints: 'design imagens imagem gerar desenho foto lamina lâmina deck canvas png pdf biblioteca galeria' },
    { slug: 'opendesign', label: 'OpenDesign', sub: 'Aplicativo OpenDesign original integrado', Icon: Palette, group: 'Criação', hints: 'open design original projetos prototipos slides editor' },
    { slug: 'predador', label: 'Predador', sub: 'Estudar um alvo e propor o que criar, sem baixar nem executar', Icon: ScanSearch, group: 'Criação', hints: 'predador absorver engolir rea alvo caso estudo clean-room cleanroom licenca repositorio' },

    { slug: 'memoria', label: 'Memória', sub: 'Busca nas notas e mapa das ligações', Icon: Waypoints, group: 'Conhecimento', hints: 'memory recall notas grafo' },
    { slug: 'reunioes', label: 'Reuniões', sub: 'Reuniões gravadas, transcrição e áudio do case', Icon: Headphones, group: 'Conhecimento', hints: 'fone reuniao reunioes gravacao transcricao audio liberty headphone microfone' },
    { slug: 'arquivos', label: 'Arquivos', sub: 'Navegar, ler e buscar nas pastas liberadas', Icon: FolderOpen, group: 'Conhecimento', hints: 'files pastas arquivo ler buscar work' },
    { slug: 'atividade', label: 'Atividade', sub: 'O que a Koema fez nas últimas 24 horas', Icon: Activity, group: 'Conhecimento', hints: 'log eventos historico' },

    { slug: 'canais', label: 'WhatsApp', sub: 'Quem espera resposta no WhatsApp', Icon: MessageSquare, group: 'Canais', hints: 'whatsapp caixa de entrada inbox responder mensagens qr channels telegram' },
    { slug: 'terminal', label: 'Terminal', sub: 'Abrir um terminal aqui dentro: shell ou um agente', Icon: Terminal, group: 'Canais', hints: 'shell bash tmux console claude code codex opencode hermes gemini linha de comando' },
    { slug: 'repositorio', label: 'Repositório', sub: 'Status, diff, commit, push e PR do git local', Icon: GitBranch, group: 'Trabalho', hints: 'git repo repositorio branch commit push pr diff status' },

    // Onda 19e: Saúde (o app confere a si mesmo). Fora dos grupos da lateral; abre pelo comando rápido (Ctrl K) e pelo endereço #/saude.
    { slug: 'saude', label: 'Saúde', sub: 'O app confere a si mesmo e conserta o que consegue', Icon: HeartPulse, group: 'Sistema', hints: 'saude health doctor diagnostico conserto consertar verificar problema erro atualizacao versao porta cofre disco' },
    // Conversa não entra nos grupos da lateral: tem botão próprio no topo.
    { slug: 'conversa', label: 'Conversa', sub: 'Fale com a Koema no modelo local', Icon: MessageCircle, group: 'Sistema', hints: 'chat falar perguntar' },
    // Configurações mora no rodapé da lateral (não na lista de telas); a antiga tela Versão virou a seção "Sobre e versão" dela
    { slug: 'config', label: 'Configurações', sub: 'Preferências deste computador, atalhos e versão', Icon: Settings, group: 'Sistema', hints: 'settings preferencias tema aparencia atalhos versao sobre updates atualizacoes atualizar densidade fonte sistema servicos logs repositorios mcp skills' },
];

export const NAV_GROUPS: NavGroup[] = ['Trabalho', 'Criação', 'Conhecimento', 'Canais', 'Sistema', 'Configurações'];
// As telas com atalho Alt 1 a 7 e lugar na barra de abas do celular. Ordem fixa: Trabalho primeiro,
// Criação depois, Conhecimento em seguida; Predador sempre por último dentro de Criação.
// Conversa e Configurações ficam fora (botões próprios no topo/rodapé da lateral).
const AGORA_SLUGS = ['hoje', 'agentes', 'automacoes', 'criar', 'predador', 'memoria', 'reunioes', 'arquivos', 'atividade', 'canais', 'terminal'] as const;
export const AGORA: NavItem[] = AGORA_SLUGS.map((s) => TODOS.find((i) => i.slug === s)!).filter(Boolean);

/** Itens de um grupo da lateral, na ordem atual (mais usados primeiro quando há histórico). A lista inteira: quem
 *  monta a lateral (Sidebar.tsx) aplica por cima, com `emConstrucao`/`usePortatil`, o que esconde ou marca. */
export const itensDoGrupo = (grupo: NavGroup): NavItem[] => TODOS.filter((i) => i.group === grupo && i.slug !== 'conversa' && i.slug !== 'config' && i.slug !== 'hoje');

/** B1 (D619): cópia mutável de `TODOS`, só para quem busca por texto (CommandPalette, Ctrl K) sem passar pelo helper de
 *  rota — essa tela não sabe de "em construção" nem de modo portátil. `src/v2/sala/construcao.ts` (importado pela tela, não
 *  por este arquivo: nav.ts fica sem import de React/rede, o que um teste de outra frente que carrega este arquivo em SSR
 *  precisa) poda este array, por referência, assim que souber que esta instalação é a versão do time. `itemDoSlug`/
 *  `itensDoGrupo`/`AGORA` continuam na lista INTEIRA (`TODOS`): a rota direta e a lateral decidem por conta própria o que
 *  esconder ou marcar. */
export const NAV: NavItem[] = [...TODOS];

/** Endereço antigo → tela que absorveu a função (INVENTARIO.md, coluna Destino). Link salvo não quebra. */
const FUNDIDAS: Record<string, string> = {
    overview: 'hoje', approvals: 'hoje', pending: 'hoje', projects: 'hoje', companion: 'hoje', chat: 'conversa',
    orchestra: 'agentes', sessions: 'agentes', workspace: 'agentes', memory: 'memoria', system: 'config', usage: 'config',
    channels: 'canais', settings: 'config', configuracoes: 'config', atualizacoes: 'config', updates: 'config',
    design: 'criar', imagens: 'criar',
    fone: 'reunioes', headphone: 'reunioes', reuniao: 'reunioes',
    // telas antigas de fonte desligada (D265): fora do app nesta rodada; ver INVENTARIO.md
    files: 'arquivos', logs: 'config', skills: 'config', mcp: 'config', calendar: 'hoje', automations: 'automacoes', fluxos: 'automacoes', cognition: 'memoria', threads: 'canais', vision: 'agentes', roadmap: 'hoje',
};
export const itemDoSlug = (bruto: string) => {
    const s = bruto.toLowerCase();
    return TODOS.find((i) => i.slug === (FUNDIDAS[s] || s));
};

/** Endereços antigos preservados; a paleta usa as seções de Configurações. */
// onda 18c: Motor local virou a seção LOCAL de Modelos e contas; os endereços antigos caem lá
export const CONFIG_DESTINOS: Record<string, string> = { motor: 'contas', system: 'contas', usage: 'contas', contas: 'contas', personalizar: 'personalizar', voz: 'voz' };
