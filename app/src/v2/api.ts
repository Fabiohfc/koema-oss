// Camada de dados da v2: fala só com /api/k/* (ponte servidor/koema-ui.mjs). Tipos = contrato JSON da ponte.
import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { escolhePedido, type Pendente } from './confirmacaoEscolha';

export interface Comentario { texto: string; em: number | null; origem?: string }
/** prazo e escopo são opcionais: a ponte só os repassa se o serviço de decisões os tiver (em 12/11/2026 nenhuma decisão tem). */
export interface Decisao { id: string; titulo: string; contexto?: string; proposta: string; criada: number | null; origem?: string; prazo?: number | null; escopo?: string; comentarios?: Comentario[] }
export interface Frente { id: string; sessao?: string; assunto: string; status?: string; proximo?: string; agente?: string; atualizado: number | null; etapas: { feitas: number; total: number } | null }
export interface Pendencia { texto: string; em: number | null }
export interface PendenciaArquivada { id: string; texto: string; arquivado_em: number }
export interface Hoje { decisoes: Decisao[] | null; pendencias: Pendencia[] | null; frentes: Frente[] | null; escrita?: boolean; pendencias_arquivadas?: PendenciaArquivada[] | null; pendencias_escrita?: boolean; fontes?: { decisoes?: string | null; quadro?: string | null } }
export interface Tmux { nome: string; criada: number; atividade: number; anexada: boolean; pasta: string | null; comando: string | null; tela: string[]; precisa: string | null }
export interface Agentes {
    tmux: Tmux[] | null; antigas: number;
    sessoes: { id: string; origem: string; estado: string; pasta: string; fazendo: string; atualizado: number }[];
    claude: { id: string; projeto: string; atualizado: number; passo: string | null; tipo: string | null }[];
    fontes?: Record<string, string>;
}
export interface Ativo { id: string; nome?: string; estado: string; ttl?: number; contexto: number | null; ocupado: boolean | null; tps_geracao: number | null; tps_leitura: number | null }
export function estadoModeloLocal(a: Ativo) {
    if (a.estado === 'starting') return 'carregando';
    if (a.estado !== 'ready') return 'sem prontidão confirmada';
    return a.ocupado === true ? 'respondendo' : a.ocupado === false ? 'pronto' : 'carregado, disponibilidade não verificada';
}
export interface Fila { arquivo: string; atualizado: number; linhas: string[]; viva: boolean; pid: number | null }
export interface Motor {
    ativos: Ativo[] | null; modelos: { id: string; nome?: string; estado?: string; contexto: number | null }[] | null; filas: Fila[];
    maquina: { gpu_pct: number | null; ram_livre_gib: number | null; ram_total_gib: number | null; carga: number; nucleos?: number };
    fontes?: Record<string, string>;
}
export interface Evento { ts: number; acao: string; superficie?: string; ok: boolean; ms?: number }
export interface Atividade {
    eventos: Evento[] | null;
    /** todas as falhas das últimas 24 h: a mesma régua do número do topo e do gráfico */
    falhas24?: Evento[] | null;
    horas: { n: number; falhas: number }[] | null;
    /** consultas automáticas de decisões (uma por minuto) em 24 h: ficam fora de `horas`, `eventos` e do total */
    sondagens24?: number | null;
    historico: { id: string; titulo: string; status: string; resolvida: number | null }[] | null;
    totais: Record<string, number> | null;
    fontes?: Record<string, string>;
}
export interface Grafo { total_notas: number; total_ligacoes: number; nos: { id: string; tag: string; grau: number }[]; arestas: [string, string][]; fonte: string }
export interface Nota { id: string; tag?: string; data?: string | null; texto?: string; links?: string[]; erro?: boolean; semServico?: boolean }
export interface Resultado { id: string; pontos: number; tag: string; data: string | null; desc: string; trecho: string }

// Token entregue só no HTML servido pela ponte. Servido por outro caminho (vite dev, gateway), fica o marcador: escrita desligada.
const meta = () => document.querySelector<HTMLMetaElement>('meta[name="koema-token"]');
const bruto = meta()?.content || '';
let token = bruto.trim(); // porta de apps/daemon/src/api-token-auth.ts:16
/** O token em vigor (muda se a ponte reiniciar com a janela aberta): quem abre canal próprio (WebSocket do terminal) lê na hora de abrir. */
export const tokenAtual = () => token;
/** Onda 18h (P0-1): toda rota /api/k pede o token, leitura também. Quem não manda cabeçalho (EventSource, <img>, <audio>, link de download) leva na URL. */
export const naUrl = (u: string) => `${u}${u.includes('?') ? '&' : '?'}kt=${encodeURIComponent(token)}`;
/** O identificador desta janela (vai em toda chamada): serve para dizer "respondida em outra janela". */
export const origemDaJanela = () => ORIGEM;

// A ponte sorteia um token a cada partida. Se ela reinicia com a janela aberta, o token da página fica velho e toda chamada protegida
// volta 403. A tela busca o token novo do mesmo jeito que o recebeu (o HTML servido pela ponte, nunca em endereço) UMA vez e repete a
// chamada; sem conseguir, a resposta diz o que fazer em vez de "token inválido".
export const PONTE_REINICIOU = 'A ponte reiniciou e esta janela ficou com o acesso antigo; recarregue a janela (Ctrl R)';
let renovando: Promise<boolean> | null = null;
const renova = () => (renovando ||= fetch('/index.html', { cache: 'no-store' }).then((r) => r.text()).then((h) => {
    const novo = new DOMParser().parseFromString(h, 'text/html').querySelector<HTMLMetaElement>('meta[name="koema-token"]')?.content.trim();
    if (!novo || novo === token) return false;
    token = novo; meta()?.setAttribute('content', novo); return true;
}).catch(() => false).finally(() => { renovando = null; }));
// Rodada 10B (A8): cada janela sorteia um id ao abrir e manda em toda chamada. Não identifica pessoa: serve para o servidor saber se a
// resposta a um cartão veio da mesma janela que abriu o pedido, e para o registro dizer de onde veio o clique.
const ORIGEM = (crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('')).slice(0, 36);
// Onda 18e (P2-7) · confirmação por token de uso único. O 428/409 do servidor traz `pedido`; o diálogo (kit.tsx) avisa o servidor quando
// ABRE (`confirmar/abrir`) e, no clique do botão, troca o pedido por um token. Quem chama continua mandando `confirmacao: <resumo>`;
// aqui o resumo vira o token liberado pelo clique. Onda 18f (P1-1): um diálogo libera UM pedido (o dele, ver confirmacaoEscolha.ts), e a
// liberação passa pelo processo principal do app (window.koemaApp.confirmar), que tem a chave que a ponte exige. No navegador, só no ensaio.
const pendentes = new Map<string, Pendente>(), liberados = new Map<string, string>();
let doDialogo: { resumo: string; pedido: string; peloId: boolean; agenda: boolean } | null = null;
// onda 18h (P3): o ID do pedido que o fluxo de dois tempos acabou de receber; o próximo diálogo usa este ID (nunca o texto)
let pedidoDoFluxo: string | null = null;
async function guardaPedido(r: Response) {
    if (r.status !== 428 && r.status !== 409 && !(r.ok && /\/api\/k\/git\/acao$/.test(new URL(r.url, location.href).pathname))) return; // git/acao pede com 200 + precisaConfirmar
    const d = await r.clone().json().catch(() => null);
    if (d && typeof d.pedido === 'string' && typeof d.resumo === 'string') pendentes.set(d.resumo, { pedido: d.pedido, em: Date.now() });
}
const confirmar = (passo: 'abrir' | 'liberar', pedido: string) => comToken('/api/k/o2/confirmar/' + passo, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pedido }) });
type PassoAgenda = 'agendar' | 'abrir' | 'liberar';
type AppDesktop = {
    confirmar?: (pedido: string, token: string) => Promise<{ token?: string; erro?: string }>;
    agenda?: (passo: PassoAgenda, corpo: unknown, token: string) => Promise<{ status: number; corpo: unknown }>;
};
const appDesktop = () => (window as unknown as { koemaApp?: AppDesktop }).koemaApp;
async function agendaNativa(passo: PassoAgenda, corpo: unknown): Promise<Response> {
    const envia = appDesktop()?.agenda;
    const r = await envia?.(passo, corpo, token).catch(() => null);
    const status = r && Number.isInteger(r.status) && r.status >= 200 && r.status <= 599 ? r.status : 503;
    const resposta = new Response(JSON.stringify(r?.corpo ?? { erro: 'Agenda indisponível neste documento.' }), { status, headers: { 'content-type': 'application/json' } });
    await guardaPedido(resposta);
    return resposta;
}
export const PRECISA_APP = 'Esta ação precisa ser confirmada no app Koema do computador. No navegador ela não pode ser aprovada.';
let modoHttp: Promise<boolean> | null = null;
/** Dá para aprovar daqui? No app sempre; no navegador só quando a ponte diz que libera por HTTP (ensaio). */
export const podeConfirmarAqui = () => appDesktop()?.confirmar ? Promise.resolve(true)
    : (modoHttp ||= comToken('/api/k/o2/confirmar/modo').then((r) => r.json()).then((d) => d?.http_libera === true, () => false));
/** Troca UM pedido por token: pelo app (chave que só o processo principal tem) ou, no ensaio, pela rota HTTP. */
export async function liberaPedidoComErro(pedido: string, agenda = false): Promise<{ token?: string; erro?: string }> {
    const app = appDesktop();
    if (agenda && app?.agenda) {
        const r = await agendaNativa('liberar', { pedido });
        const d = await r.json().catch(() => null);
        return r.ok && typeof d?.token === 'string' ? { token: d.token } : { erro: d?.erro || 'Confirmação da Agenda recusada.' };
    }
    if (app?.confirmar) { const r: { token?: string; erro?: string } = await app.confirmar(pedido, token).catch((e: Error) => ({ erro: e.message })); return r?.token ? { token: r.token } : { erro: r?.erro || 'confirmação recusada' }; }
    const r = await confirmar('liberar', pedido).catch(() => null), d = r ? await r.json().catch(() => null) : null;
    if (r?.ok && typeof d?.token === 'string') return { token: d.token };
    return { erro: d?.precisa_app ? PRECISA_APP : d?.erro || 'confirmação recusada' };
}
/** O diálogo de confirmação apareceu: escolhe o pedido DESTE diálogo (pelo ID que o fluxo passou) e marca só esse como aberto no servidor. */
export async function confirmacaoAberta(pedido?: string | null, agenda = false) {
    const id = pedido || pedidoDoFluxo; pedidoDoFluxo = null;
    const selecionado = escolhePedido(pendentes, id, Date.now());
    doDialogo = selecionado ? { ...selecionado, agenda } : null;
    if (doDialogo) {
        const r = agenda && appDesktop()?.agenda ? agendaNativa('abrir', { pedido: doDialogo.pedido }) : confirmar('abrir', doDialogo.pedido);
        if (!(await r.catch(() => null))?.ok) doDialogo = null;
    }
    return doDialogo;
}
/** O botão principal do diálogo foi clicado: só o pedido deste diálogo vira token (guardado pelo resumo). Devolve o erro, se houver. */
export async function confirmacaoClicada(): Promise<string | null> {
    const d = doDialogo; doDialogo = null; if (!d) return null;
    pendentes.delete(d.resumo);
    const r = await liberaPedidoComErro(d.pedido, d.agenda);
    if (r.token) { liberados.set(d.resumo, r.token); return null; }
    return r.erro || 'confirmação recusada';
}
/** Cancelar ou a segunda opção ("outra"): nada é liberado e o pedido deste diálogo é esquecido. */
export const confirmacaoCancelada = () => { if (doDialogo) pendentes.delete(doDialogo.resumo); doDialogo = null; };
/** Cartão que é a própria tela de confirmação (aprovação na conversa): marca aberto quando aparece; o clique troca por token. */
export const abrePedido = (pedido: string) => confirmar('abrir', pedido).then((r) => r.ok, () => false);
export async function liberaPedido(pedido: string): Promise<string | null> { return (await liberaPedidoComErro(pedido)).token ?? null; }
// no corpo que sai: `confirmacao*` igual a um resumo liberado pelo clique vira o token (uma vez só)
function trocaResumoPorToken(init: RequestInit): RequestInit {
    if (init.method !== 'POST' || typeof init.body !== 'string' || !liberados.size || !init.body.includes('"confirmacao')) return init;
    let corpo: Record<string, unknown>; try { corpo = JSON.parse(init.body); } catch { return init; }
    if (!corpo || typeof corpo !== 'object') return init;
    let mudou = false;
    for (const [k, v] of Object.entries(corpo)) if (k.startsWith('confirmacao') && typeof v === 'string' && liberados.has(v)) { corpo[k] = liberados.get(v); liberados.delete(v); mudou = true; }
    return mudou ? { ...init, body: JSON.stringify(corpo) } : init;
}
export async function comToken(url: string, init: RequestInit = {}): Promise<Response> {
    init = trocaResumoPorToken(init);
    const vai = () => fetch(url, { ...init, headers: { ...init.headers, 'x-koema-token': token, 'x-koema-origem': ORIGEM } }).then(async (r) => { await guardaPedido(r); return r; });
    const usado = token, r = await vai();
    if (r.status !== 403 || !usado || !/token/.test((await r.clone().json().catch(() => null))?.erro || '')) return r; // sem token desde o começo = página servida fora da ponte: fica a recusa dela
    if (usado === token && !(await renova())) return new Response(JSON.stringify({ erro: PONTE_REINICIOU }), { status: 403, headers: { 'content-type': 'application/json' } });
    return vai(); // outra chamada já tinha renovado, ou acabou de renovar: repete uma vez
}

export async function pega<T>(rota: string): Promise<T> {
    // rota com barra = leitura repassada ao gateway (sem token). As da ponte levam o token também na leitura:
    // arquivos, logs, sessões, anexos e caixa de entrada só respondem com ele.
    const r = rota.startsWith('/') ? await fetch(rota) : await comToken(`/api/k/${rota}`);
    if (!r.ok) { const d = await r.json().catch(() => null); throw Object.assign(new Error(d?.erro || `${rota}: ${r.status}`, { cause: r.status }), { detalhe: typeof d?.detalhe === 'string' ? d.detalhe : undefined }); } // `detalhe`: texto técnico que o servidor manda à parte (ex.: WhatsApp fora do ar)
    return r.json();
}
export const posta = (rota: string, corpo: unknown, sinal?: AbortSignal) =>
    comToken(`/api/k/${rota}`, { method: 'POST', signal: sinal, headers: { 'content-type': 'application/json' }, body: JSON.stringify(corpo) });

export function postaAgenda(corpo: unknown) {
    if (!appDesktop()?.agenda) return posta('h/tarefa/agendar', corpo);
    const init = trocaResumoPorToken({ method: 'POST', body: JSON.stringify(corpo) });
    return agendaNativa('agendar', JSON.parse(String(init.body)));
}

/** Caixa do harness (GET h/precisa-de-mim): o que espera a pessoa DENTRO das conversas com a Koema. */
export interface ItemCaixa { sessao: string; id: string; tipo: 'aprovacao' | 'pergunta' | 'plano' | 'ajuda' | 'fila' | 'regra_criada' | 'memoria' | 'revisao'; titulo: string; desde: number | null; prazo?: number; ref?: string; vale_de?: number; motivo?: string; tipo_arquivo?: ItemArquivado['tipo'] }
export interface ItemArquivado { sessao: string; id: string; tipo: 'pergunta' | 'ajuda' | 'tarefa'; titulo: string; motivo: string; arquivado_em: number }
export interface Caixa { total: number; adiados: number; itens: ItemCaixa[]; arquivados?: ItemArquivado[]; arquivados_total?: number; sessoes: { sessao: string; titulo: string; estado: string; lida: boolean; ultimo_seq: number }[] }
export interface Vivo { hoje: Hoje | null; agentes: Agentes | null; motor: Motor | null; caixa: Caixa | null; semConexao: number | null; carregou: boolean; recarrega: () => void }
export const VivoCtx = createContext<Vivo>({ hoje: null, agentes: null, motor: null, caixa: null, semConexao: null, carregou: false, recarrega: () => {} });
export const useVivo = () => useContext(VivoCtx);

/** Estado vivo da casca (lateral, barra, telas): 4 rotas a cada 6 s, só com a janela visível.
 *  Falhou tudo = o dado na tela é velho e a barra diz desde quando. */
export function useVivoFonte(): Vivo {
    const [d, setD] = useState<Omit<Vivo, 'recarrega'>>({ hoje: null, agentes: null, motor: null, caixa: null, semConexao: null, carregou: false });
    const roda = useRef<() => void>(() => {});
    useEffect(() => {
        let fim = false;
        const busca = async () => {
            const r = await Promise.allSettled([pega<Hoje>('hoje'), pega<Agentes>('agentes'), pega<Motor>('motor'), pega<Caixa>('h/precisa-de-mim')]);
            if (fim) return;
            const ok = r.some((x) => x.status === 'fulfilled');
            setD((a) => ({
                hoje: r[0].status === 'fulfilled' ? r[0].value : a.hoje,
                agentes: r[1].status === 'fulfilled' ? r[1].value : a.agentes,
                motor: r[2].status === 'fulfilled' ? r[2].value : a.motor,
                caixa: r[3].status === 'fulfilled' ? r[3].value : a.caixa,
                semConexao: ok ? null : (a.semConexao ?? Date.now()), carregou: true,
            }));
        };
        roda.current = busca;
        busca();
        // D543: a caixa precisa atualizar mesmo com a aba em segundo plano (sinal entre conversas).
        // O polling da caixa é leve (~1 KB); o resto (hoje, agentes, motor) continua pausado quando oculto.
        const soCaixa = async () => {
            const c = await pega<Caixa>('h/precisa-de-mim').catch(() => null);
            if (!fim && c) setD((a) => ({ ...a, caixa: c }));
        };
        const t = window.setInterval(() => (document.hidden ? soCaixa() : busca()), 6000);
        window.addEventListener('koema-vivo', busca); // quem muda o que espera a pessoa (revogar regra, fim de turno) pede a releitura na hora
        return () => { fim = true; window.clearInterval(t); window.removeEventListener('koema-vivo', busca); };
    }, []);
    return { ...d, recarrega: () => roda.current() };
}

/** Busca de uma rota sob demanda, com repetição opcional. erro=true quando a rota não respondeu e não há dado anterior. */
export function useRota<T>(rota: string | null, cadaMs?: number) {
    const [vez, setVez] = useState(0);
    const [e, setE] = useState<{ dado: T | null; erro: boolean; carregando: boolean }>({ dado: null, erro: false, carregando: true });
    useEffect(() => {
        if (!rota) return;
        let fim = false;
        const busca = () => pega<T>(rota).then((dado) => { if (!fim) setE({ dado, erro: false, carregando: false }); })
            .catch(() => { if (!fim) setE((a) => ({ dado: a.dado, erro: !a.dado, carregando: false })); });
        busca();
        const t = cadaMs ? window.setInterval(() => { if (!document.hidden) busca(); }, cadaMs) : 0;
        return () => { fim = true; window.clearInterval(t); };
    }, [rota, cadaMs, vez]);
    return { ...e, denovo: () => setVez((v) => v + 1),
        atualiza: (dado: T) => setE({ dado, erro: false, carregando: false }) };
}

/** A contagem única do que espera a pessoa: decisões pendentes + sessões paradas num aviso + pendências do quadro + o que as
 *  conversas com a Koema esperam (aprovação aberta, plano a revisar, resposta que parou, fila parada, regra criada, candidatos a memória;
 *  item adiado não conta até a hora marcada). Lateral, título da tela Hoje, selos e resumo falado leem daqui; nenhuma tela soma por conta própria. */
export const espera = (v: Pick<Vivo, 'hoje' | 'agentes' | 'caixa'>) => {
    const decisoes = v.hoje?.decisoes?.length || 0, sessoes = v.agentes?.tmux?.filter((s) => s.precisa).length || 0, pendencias = v.hoje?.pendencias?.length || 0, conversa = v.caixa?.total || 0;
    // avaliação da prévia (B): zero não é indisponível. `faltam` = as fontes da conta que não responderam; quem mostra o total diz quais faltam.
    const faltam = [v.hoje?.decisoes == null && 'decisões', v.hoje?.pendencias == null && 'pendências do quadro', v.agentes == null && 'agentes', v.caixa == null && 'conversas'].filter(Boolean) as string[];
    return { decisoes, sessoes, pendencias, conversa, total: decisoes + sessoes + pendencias + conversa, faltam };
};
/** Texto de erro do sistema sem caminho de arquivo (absoluto ou da casa): o caminho vira [caminho]. Avaliação da prévia (E). */
export const semCaminho = (t: string) => String(t).replace(/(~|\/)[^\s'"`,;:()]*\/[^\s'"`,;:()]*/g, '[caminho]').replace(/(~|\/)(home|tmp|root|Users)\b[^\s'"`]*/g, '[caminho]');
/** Nome de ferramenta do harness como pessoa lê. */
export const semNomeTecnico = (t: string) => t.replace(/gravar_arquivo/g, 'gravar arquivo').replace(/criar_pendencia/g, 'criar pendência').replace(/propor_memoria/g, 'propor memória');
/** Rótulo de cada ferramenta na linha do tempo da conversa. O nome técnico fica na dobra do nó. Nome que o servidor não conhece
 *  (o modelo inventou) aparece como veio, sem o sublinhado. */
const ROTULO_FERRAMENTA: Record<string, string> = { koema_recall: 'Buscar na memória', quadro: 'Ver o quadro', decisoes: 'Ver as decisões', agentes: 'Ver os agentes', motor: 'Ver o motor local',
    sessao_ler: 'Reler esta conversa', ler_arquivo: 'Ler arquivo', gravar_arquivo: 'Gravar arquivo', criar_pendencia: 'Criar pendência', propor_memoria: 'Propor memória', propor_plano: 'Propor plano', tarefas: 'Atualizar tarefas', contexto: 'Organizar o contexto',
    editar_arquivo: 'Editar arquivo', mover_arquivo: 'Mover arquivo', terminal_listar: 'Ver os terminais do app', terminal_ler: 'Ler a tela do terminal', terminal_enviar: 'Enviar ao terminal', terminal_abrir: 'Abrir terminal', rodar_comando: 'Rodar comando' };
export const rotuloFerramenta = (nome?: string | null) => (nome ? ROTULO_FERRAMENTA[nome] || nome.replace(/_/g, ' ') : 'chamada');
/** Nome de quem propôs ou registrou, como pessoa lê. */
export const quem = (o?: string | null) => ({ 'claude-code': 'Claude Code', codex: 'Codex', cli: 'linha de comando', mcp: 'um agente', test: 'teste' } as Record<string, string>)[o || ''] || o || 'não informada';
/** Erro de rede vira frase com o que fazer; nunca a mensagem crua do navegador. */
export const erroLegivel = (e: unknown) => (/fetch|network/i.test((e as Error)?.message || '') ? 'sem conexão com o serviço local; confira se o app está no ar e tente de novo' : (e as Error)?.message || 'erro desconhecido');
export const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

// busca inicial vinda do comando rápido (Ctrl K); a tela Memória lê ao montar e ouve o evento
export const pedidoMemoria = { q: '' };
export const buscaNaMemoria = (q: string) => { pedidoMemoria.q = q; window.dispatchEvent(new Event('koema-busca-memoria')); };
// texto que a Conversa deixa para a caixa do alvo do Predador (cartão "Abrir como caso do Predador?"); a tela lê uma vez ao montar
export const pedidoPredador = { texto: '' };

// ── formatação pt-BR
export const agoraMs = () => Date.now();
export const ha = (t?: number | null) => {
    if (!t) return '—';
    const s = Math.max(0, (Date.now() - t) / 1000);
    return s < 60 ? 'agora' : s < 3600 ? `há ${Math.floor(s / 60)} min` : s < 86400 ? `há ${Math.floor(s / 3600)} h` : `há ${Math.floor(s / 86400)} d`;
};
export const hora = (t: number) => new Date(t).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
export const diaMes = (t?: number | null) => (t ? new Date(t).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) : '—');
export const num = (v: number | null | undefined, casas = 0) =>
    (v == null ? null : v.toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas }));
/** Contexto do modelo em milhares de tokens (131072 -> "131"): milhar decimal, não 1024. */
export const milTokens = (n: number) => num(Math.round(n / 1000));
/** Texto de uma linha vindo de nota/agente: tira marcação de Markdown e ligações [[...]] sem mexer em sublinhado de nome. */
export const semMarca = (s: string) => s.replace(/\[\[([^\]|#]+)[^\]]*\]\]/g, '$1').replace(/\*\*|__|`+|^#+\s*|^>\s*/gm, '').replace(/^\s*[-*]\s+/, '');
/** O quadro guarda no máximo 300 caracteres por texto: quando termina em reticências, o resto não existe na fonte. */
export const cortadoNaOrigem = (s?: string | null) => !!s && s.length >= 299 && s.trimEnd().endsWith('…');
/** Tira todo cabeçalho de arquivo (frontmatter) do começo da nota, inclusive repetido ou sem a primeira linha de traços. */
export const semCabecalho = (t: string) => {
    let s = t.replace(/^\uFEFF/, '');
    for (let i = 0; i < 3; i++) { const m = /^\s*---\r?\n[\s\S]*?\r?\n---[ \t]*(\r?\n|$)/.exec(s); if (!m) break; s = s.slice(m[0].length); }
    return s.replace(/^\s*(?:(?:date|tags|name|description|type|seq|verified|aliases):.*\r?\n)+(?:---[ \t]*\r?\n)?/i, '').trimStart();
};
export const casa = (p?: string | null) => (p || '').replace(/^\/home\/[^/]+/, '~');

// Tipos de nota do hub, em português (a etiqueta crua do frontmatter é inglês).
export const TIPO_NOTA: Record<string, { nome: string; cor: string }> = {
    project: { nome: 'projeto', cor: '#0a84ff' }, feedback: { nome: 'aprendizado', cor: '#ff9f0a' }, reference: { nome: 'referência', cor: '#30d158' },
    instinct: { nome: 'instinto', cor: '#bf5af2' }, user: { nome: 'pessoa', cor: '#64d2ff' }, hardware: { nome: 'máquina', cor: '#ff375f' },
    episode: { nome: 'episódio', cor: '#e0b400' }, timeline: { nome: 'linha do tempo', cor: '#5e5ce6' }, index: { nome: 'índice', cor: '#ac8e68' },
    skill: { nome: 'habilidade', cor: '#00c7be' }, codex_thread: { nome: 'conversa Codex', cor: '#ff6482' }, ramo: { nome: 'ramo', cor: '#a2845e' },
    familia: { nome: 'família', cor: '#da8fff' }, nota: { nome: 'sem tipo', cor: '#8e8e93' },
};
export const tipoNota = (t?: string) => TIPO_NOTA[t || 'nota'] || { nome: t || 'nota', cor: '#8e8e93' };

/** POST com resposta JSON: devolve o dado ou lança o erro como o servidor escreveu (já em português). */
export async function manda<T>(rota: string, corpo: unknown): Promise<T> {
    const r = await posta(rota, corpo), d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.erro || `erro ${r.status}`, { cause: r.status });
    return d;
}
/** Onda 18f (P2-12): nome do modelo à vista. O motor simulado do ensaio (ids "simulado-…") aparece como "Motor de demonstração". */
export const nomeModelo = (id?: string | null) => (!id ? '' : /^simulado-/.test(id) ? (id === 'simulado-rapido' ? 'Motor de demonstração rápido' : 'Motor de demonstração') : id);
export const bytes = (n?: number | null) => (n == null ? '—' : n < 1024 ? `${n} B` : n < 1048576 ? `${num(n / 1024, 0)} KB` : n < 1073741824 ? `${num(n / 1048576, 1)} MB` : `${num(n / 1073741824, 1)} GB`);
export const semAcento = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Ação que o servidor confirma em dois tempos: o primeiro POST volta 428 com o resumo exato do que será feito; `pergunta` mostra esse
 *  texto e, com o sim, o mesmo pedido volta com `confirmacao`. 409 com resumo novo = o estado mudou: mostra de novo. Devolve o dado, ou
 *  null se a pessoa desistiu; lança o erro como o servidor escreveu (com `erros`, se vier). */
export async function doisTempos<T>(rota: string, corpo: Record<string, unknown>, pergunta: (resumo: string) => Promise<unknown>): Promise<T | null> {
    let r = await posta(rota, corpo), d = await r.json().catch(() => ({}));
    for (let volta = 0; (r.status === 428 || r.status === 409) && d.resumo && volta < 2; volta++) {
        pedidoDoFluxo = typeof d.pedido === 'string' ? d.pedido : null; // o diálogo que `pergunta` abre libera ESTE pedido
        if (!(await pergunta(String(d.resumo)))) return null;
        r = await posta(rota, { ...corpo, confirmacao: d.resumo }); d = await r.json().catch(() => ({}));
    }
    if (!r.ok) throw Object.assign(new Error(d.erro || `erro ${r.status}`, { cause: r.status }), { erros: d.erros as string[] | undefined });
    return d;
}

/** Guarda de saída (rodada 9): uma tela com mudança não salva registra aqui o endereço dela e `pede`; o roteador (App) devolve o
 *  endereço e chama `pede(destino)` em vez de trocar de tela. Quem registrou decide (ficar, descartar, salvar) e navega depois. */
export const saida: { de: string; pede: ((destino: string) => void) | null } = { de: '', pede: null };
