// Estado da conversa, fora dos componentes: trocar de tela não some com ela. Desde a rodada 6 a conversa roda no HARNESS da ponte
// (/api/k/h): o turno acontece no servidor, com registro em disco; aqui fica só a PROJEÇÃO que o servidor devolve e o texto parcial
// do fluxo. Fechar a janela no meio de um turno não perde nada: ao reabrir, a mesma sessão é lida de novo.
import { useEffect, useState } from 'react';
import { criarBarreiraModelo } from './trocaModelo.mjs';
import type { FalhaModelo } from './FalhaResposta';
import { posta, pega, manda, erroLegivel, confirmacaoAberta, confirmacaoClicada, liberaPedido, naUrl } from './api';
import { comentariosParaEnviar, marcaComentariosEnviados } from './Entrega';
import { listaEntrega } from './entregaSessao';
import { criaGatilhoEntrega } from './entregaLeitura';
import type { EventoEntrega } from './entregaLeitura';
import { avisa, confirma } from './kit';
import { avisaRespostaConcluida, bipe } from './avisoResposta';
import type { AvisoAmbiente } from './avisoResposta';

export type Msg = { role: 'user' | 'assistant'; content: string };
export interface Chamada { call_id: string; turno: number; nome: string | null; args: unknown; ok: boolean | null; resumo?: string; saida?: string; ms?: number; situacao?: 'ok' | 'falha' | 'negada' | 'recusada' | 'pulada' | 'interrompida'; recusada?: string; por?: string; desfecho_confirmado?: boolean }
/** Pergunta do agente à pessoa (onda modelos, item 1): não é aprovação. O texto vem do modelo e é mostrado como texto. */
export interface Pergunta { id: string; call_id: string; turno: number; pergunta: string; opcoes: string[]; por_que: string | null; expira: number; estado: 'pendente' | 'respondida' | 'sem_resposta' | 'encerrada'; resposta: string | null; cliente?: { id: string; tipo: string } | null }
export interface Aprovacao { id: string; call_id: string; turno: number; ferramenta: string; escolhas: string[]; expira: number; externas: string[]; estado: string; por: string | null; texto?: string | null; pedido?: string; fora_do_plano?: boolean; motivo_cartao?: string; mod?: { id: string; texto: string; confirmar: boolean }; classe?: string }
export interface Arquivo { caminho: string; existia: boolean; bytes_antes: number; bytes_depois: number }
export interface EsforcoDoTurno {
    adaptador: string; modelo: string; preferencia: string;
    solicitado: { nivel: string; valor: string } | null;
    observado: { nivel: string; valor: string } | null;
}
export interface Turno { tempo?: { passos: number; primeira_ms: number | null; tokens: number; gera_ms: number; ms?: number; fonte: string | null }; rotaPrivada?: {motivo: string; modelo: string}; turno: number; estado: 'rodando' | 'completed' | 'interrupted' | 'error' | 'steered'; erro: string | null; inicio: number; fim: number | null; guiado: boolean; arquivos: Arquivo[]; nao_desfaz: { tipo: string; texto: string }[]; mods?: { mod: string; quando: string; acao: string; texto: string | null }[]; desfeito: boolean;
    chamadas: number; usos?: number; esforco?: EsforcoDoTurno;
    carga?: { modelo: string; estado: 'starting' | 'ready'; desde: number };
    recibo_local?: { versao: 1; espera_ms: number | null; pedido_ms: number | null; total_ms: number; desfecho: string;
        cabecalhos_ms?: number | null; primeira_atividade?: { ms: number; passo: number; tentativa: number; tipo: 'texto' | 'raciocinio' | 'chamada' } | null;
        primeiro_texto?: { ms: number; passo: number; tentativa: number } | null;
        fim_fluxo?: { estado: 'completo' | 'incompleto' | 'erro' | 'interrompido'; ms: number | null } | null };
    falha?: FalhaModelo; leiturasRetidas?: number; tentativasModelo?: number;
    contextoPreventivo?: { antesBytes: number; depoisBytes: number; maxBytes: number }; recuperacoesContexto?: number;
    /** rodada 10B: desfazer parcial (o que ficou como estava, com o motivo) e passo vazio (motivo medido pelo servidor) */
    nao_voltou?: { caminho: string; motivo: string }[]; vazio?: { tentativa: number; tokens: number | null; fim: string | null; raciocinio: number; causa: string } | null }
export interface Passo { n: number; texto: string; le: string[]; escreve: string[] }
export interface Plano { id: string; autor: 'koema' | 'fabio'; titulo: string; passos: Passo[]; pendencias: string[]; riscos: string[]; texto: string; pedido?: string; contaminado: boolean; fontes: string[]; trechos_externos: string[]; estado: 'proposto' | 'aprovado' | 'recusado' | 'encerrado' }
export interface Tarefa { n: number; texto: string; estado: 'pendente' | 'em_andamento' | 'feita' | 'pulada'; por: string | null }
export interface Proj {
    ultimo_seq: number; status: 'idle' | 'running' | 'waiting_approval'; modo: 'leitura' | 'escrita_aprovada' | 'controle_total'; controle?: { prazo: string; ate: number | null; desde: number; anterior: string; pastas: string[]; bypass?: boolean } | null; controle_fim?: { motivo: string; em: number; modo: string } | null; contaminada: boolean; fontes_externas: string[]; concessoes?: string[]; concessoes_desde?: Record<string, number>; // "Nesta sessão" em vigor: ferramentas e desde quando
    mensagens: { seq: number; turno: number; papel: 'user' | 'assistant'; texto: string }[]; chamadas: Chamada[]; aprovacoes: Aprovacao[]; perguntas?: Pergunta[]; turnos: Turno[]; tokens: number;
    medidas?: { passos: number; tps: number | null; cache: number | null; contexto: number | null; janela: number | null };
    custo?: number; // soma do que a fonte informou por passo, na unidade dela (sem conversão)
    planejar: boolean; plano: { fase: 'livre' | 'planejando' | 'executando'; obrigatorio: boolean; atual: Plano | null; comentarios: { seq: number; passo: number | null; texto: string }[] };
    tarefas: Tarefa[]; objetivo: { texto: string; estado: 'andando' | 'esperando' | 'parou' | 'pausado' | 'concluido'; nota?: string } | null; fila: { itens: { id: string; texto: string }[]; pausada: boolean; motivo: string | null };
}
/** Nó da árvore de subchamadas (GET arvore): o resultado é o que o SERVIDOR gravou; o texto do modelo não decide cor nenhuma. */
export interface No { id: string; turno: number | null; tipo: string; nome: string | null; ms: number | null; resultado: 'rodando' | 'ok' | 'falha' | 'recusada' | 'negada' | 'pulada' | 'interrompida'; filhos: No[]; falhas_abaixo: number; motivo?: string | null; tokens?: number; custo?: number }
export interface NoTurno extends No { turno: number; com_falha: boolean; no_falha: string | null; chamadas: number; por_resultado: Record<string, number>; desfecho?: string }
export interface Candidato { id: string; tipo: string; texto: string; evidencia: number[]; proveniencia?: string; estado: 'oferecido' | 'enviado' | 'falhou'; confirmacao: string }
/** Uso por fonte (h/uso): `tokens` e `custo` vêm como a fonte informou; `null` = a fonte não informa. */
export interface LinhaUso { tipo: 'local' | 'fonte' | 'assinatura'; nome: string; modelo: string | null; local: boolean; respostas: number; tokens: number | null; entrada: number | null; custo: number | null; sem_tokens: number; sem_custo: number; conversas?: number }
export interface Contexto {
    divisao?: { base: 'medido' | 'nao_medido'; total: number | null; criterio: string; partes: { id: string; nome: string; fracao: number; tokens: number | null }[] };
    orcamento: { janela: number | null; uso: number | null; fracao: number | null; estado: 'ok' | 'aviso' | 'compactar' | 'nao_medido'; texto: string; motivo: string | null; limiares: { avisar: number; compactar: number }; ultima?: { uso: number; fracao: number; em: number; atual: boolean } | null };
    avisos: { seq: number; tipo: string; turno: number | null; texto: string; em?: number; pela_tela?: boolean }[]; cartoes: { seq: number; motivo: string; descartados: Record<string, number>; candidatos: Candidato[] }[];
}
/** O que a ponte guarda ao lado do registro do harness: modelo e raciocínio por resposta, versões refeitas, de onde a conversa veio. */
/** Escolha de modelo de um turno (Automático, D494): a linha pronta do servidor, o selo e a sugestão de troca (com a rota que o botão chama). */
export interface EscolhaModelo { turno: number; ok: boolean; linha: string; regra: string; modo: string; selo: string | null; divergente: boolean; sugestao: { modelo: string; texto: string } | null }
export interface Extras { modelos?: EscolhaModelo[]; respostas: { turno: number; de_seq: number; modelo: string | null; pensou: string; auto?: string }[]; refeitos: { de: number; para: number }[]; importada: { origem: string; turnos: number } | null;
    /** M4 (rodada 10): trocas com assinatura guardadas no registro da conversa, e de onde veio a marca confidencial (hora + tipo, sem texto) */
    assinaturas?: Omit<TurnoA, 'n'>[]; marcas?: { em: number; tipos: string[]; origem: string }[] }
const TIPO_MARCA: Record<string, string> = { marca_bp: 'plano de negócios', canal_reservado: 'nome de canal reservado', caminho_empresa: 'pasta de documentos da empresa', cpf: 'CPF', cnpj: 'CNPJ', marcado_na_tela: 'marcação feita na tela',
    origem_whatsapp: 'conteúdo do WhatsApp', origem_memoria: 'conteúdo da memória', origem_quadro: 'conteúdo do quadro', origem_terminal: 'conteúdo do terminal' };
/** "marcada em HH:MM: mensagem citou CPF" — a causa da marca confidencial desta conversa, ou null se não há marca registrada. */
export function causaDaMarca(): string | null {
    const m = loja.extras?.marcas;
    if (!m?.length) return null;
    return m.map((x) => `marcada em ${new Date(x.em).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}: ${x.origem === 'tela' ? 'você marcou na tela' : `mensagem citou ${x.tipos.map((t) => TIPO_MARCA[t] || 'termo reservado').join(', ')}`}`).join('; ');
}
export interface EstadoH { escrita: boolean; modo_padrao?: 'leitura' | 'escrita_aprovada'; motivos: string[]; raiz: string | null; limites: { fila: number; prazoAprovacaoMs: number }; controle?: { disponivel: boolean; pastas: string[]; prazos: { id: string; nome: string }[]; caixa?: boolean; fora?: { caminho: string; motivos: string[] }[] } }

/** Conversa da lista. `velha` = guardada antes do harness (rodada 5 ou app antigo): abre com o histórico e, na primeira mensagem nova, passa para o harness. */
export interface Guardada { id: string; titulo: string; em: number; chat?: Msg[]; n?: number; velha?: boolean }
export interface Antiga { id: string; titulo: string; mensagens: number }
/** Assinatura escolhida para a conversa e um turno respondido por ela (rota /api/k/a). `apos` = turno do harness que estava por último na tela. */
export interface EscolhaA { id: string; nome: string; nuvem: boolean }
/** D1027: esforço pedido à assinatura e o que ela disse ter usado (só o Codex diz). */
export interface EsforcoA { preferencia: string; solicitado: { nivel: string; valor: string } | null; observado: { nivel: string; valor: string } | null }
/** D1028 · uso/custo/cota como a assinatura informou (null = não informou). */
export interface UsoA { entrada?: number | null; saida?: number | null; tokens?: number | null; custo_usd?: number | null }
export interface CotaA { janela: string; usado_pct: number; renova_em: string | null }
export interface TurnoA extends EscolhaA { n: number; apos: number; pergunta: string; texto: string; estado: 'andando' | 'fim' | 'erro' | 'cancelada' | 'tempo' | 'cortada' | 'recusada'; aviso?: string | null; erro?: string | null; precisa_entrar?: boolean; confidencial?: boolean; esforco?: EsforcoA | null; modelo?: string | null; uso?: UsoA | null; cota?: CotaA[] | null; pedido?: string }
export interface Anexo { id: number; nome: string; servidor?: string; // `servidor`: o identificador do anexo guardado (vinculado à conversa no envio)
    texto?: string; aviso?: string; erro?: string; enviando?: boolean; cortado?: boolean;
    imagem?: { id: string; url: string } } // imagem: o id do anexo no servidor (vai em `imagens` no envio) e o endereço local da miniatura
const CHAVE = 'koema_conversas';
const le = (): Guardada[] => { try { const l = JSON.parse(window.localStorage.getItem(CHAVE) || '[]'); return Array.isArray(l) ? l.filter((c) => c && typeof c.id === 'string' && Array.isArray(c.chat)) : []; } catch { return []; } };
const persiste = (l: Guardada[]) => { for (let x = l; ; x = x.slice(0, -1)) { try { window.localStorage.setItem(CHAVE, JSON.stringify(x)); return x; } catch { if (!x.length) return x; } } };
const DO_HARNESS = /^s_[a-f0-9]{16}$/;
export const loja = {
    id: '', // sessão aberta: 's_…' no harness; outro formato = conversa de antes dele (continua ao receber mensagem); vazio = conversa nova, ainda sem sessão
    origemVelha: 'disco' as 'navegador' | 'disco' | 'brain-antigo', extras: null as Extras | null,
    irTurno: null as { sessao: string; turno: number } | null, // onda uso diário: a busca (Ctrl K) abre a conversa no turno do achado
    versao: {} as Record<number, number>, // por resposta refeita: qual versão está na tela (turno); sem entrada = a mais nova
    lista: [] as Guardada[], chat: [] as Msg[], ouvintes: new Set<() => void>(),
    h: null as Proj | null, arvore: [] as NoTurno[], ctx: null as Contexto | null, estado: null as EstadoH | null,
    semCartao: {} as Record<number, string[]>, // por turno: por que uma escrita passou sem cartão ('regra' ou 'sessao') ou 'regra_criada'
    regrasDaqui: [] as { turno: number; vale_de: number; estado: string }[], // inclui as revogadas: a nota do turno não some, diz que foi revogada // regras "Sempre" que nasceram nesta conversa
    parcial: '', pensando: '', // texto do fluxo, ainda não gravado: some quando a mensagem fecha
    velha: false, enviando: false,
    antigas: [] as Antiga[], antigasDe: null as number | null, // conversas do app antigo (só leitura)
    disco: null as boolean | null, // false = o serviço local não respondeu ou é instância só de verificação
    anexos: [] as Anexo[],
    rascunho: '', // texto que a próxima abertura da Conversa põe no campo (ex.: "Conversar sobre esta frente")
    // A escolha da assinatura é persistida no registro da conversa e compartilhada entre clientes.
    assinatura: {} as Record<string, EscolhaA>, assinaturaErro: {} as Record<string, boolean>, fioA: {} as Record<string, TurnoA[]>,
    // r25: fila da assinatura, por conversa, nesta janela (a assinatura responde uma de cada vez; a tela solta a próxima quando a anterior acaba)
    filaA: {} as Record<string, { itens: { id: string; texto: string }[]; pausada: boolean }>,
    // Onda de tela 1, por turno: quem respondeu quando foi uma fonte (evento ui.fonte) e as imagens anexadas (evento ui.imagem; os bytes não ficam no registro).
    ramoDe: null as { de: string; turno: number } | null, // onda uso diário (item 4): esta conversa nasceu ramificada de outra
    porFonte: {} as Record<number, FonteDoTurno>, imagensDe: {} as Record<number, { nome: string }[]>, avisoCapacidade: {} as Record<number, AvisoCapacidade>,
    miniaturas: {} as Record<number, { nome: string; url: string }[]>, // por turno: as imagens que ESTA janela anexou (o registro guarda só o nome)
    recusaImagem: '', // por que a mensagem com imagem não saiu (frase do servidor): fica no compositor até a pessoa mexer nos anexos
};
export type AcaoAviso = { tipo: 'tentar_de_novo' | 'responder_com' | 'rota' | 'configurar_motor'; fonte?: string; modelo?: string; nome?: string; rota?: string; rotulo?: string };
export type AvisoCapacidade = { tipo: string; motivo: string; acoes?: AcaoAviso[] };
/** TIME-PORTATIL 1.1.4 (7.1, F4): "Responder com" fica preso à conversa e ao pedido do clique. Se a pessoa trocou de conversa enquanto a
 *  escolha do motor ia à ponte, nada é reenviado (a escolha vale só para a conversa de origem). Devolve se reenviou. */
export async function responderCom(sessao: string, pedido: string, fonte: string, modelo: string): Promise<boolean> {
    await manda('fontes/conversa/escolher', { sessao, fonte, modelo });
    if (loja.id !== sessao) return false;
    return enviar(pedido);
}
export interface FonteDoTurno { nome: string; modelo: string; local: boolean; ferramentas_retidas: boolean; so_daqui_em_diante?: boolean; esforco?: string }
type EventoUi = EventoEntrega & { type: string; turn?: number | null };
function anotaUi(e: EventoUi) {
    if (e.type === 'ui.ramo' && e.payload) loja.ramoDe = { de: String(e.payload.de), turno: Number(e.payload.turno) };
    if (!e.turn || !e.payload) return;
    if (e.type === 'ui.fonte') loja.porFonte[e.turn] = e.payload as unknown as FonteDoTurno;
    else if (e.type === 'ui.imagem') loja.imagensDe[e.turn] = (e.payload.imagens as { nome: string }[]) || [];
    else if (e.type === 'ui.aviso_capacidade') loja.avisoCapacidade[e.turn] = e.payload as unknown as AvisoCapacidade; // TIME-PORTATIL 1.1.4 (7.1)
}
const pinta = () => loja.ouvintes.forEach((f) => f());
export const trocaModelo = criarBarreiraModelo(pinta);
export const modeloPendente = (id: string) => trocaModelo.pendente(id) || (!!id && trocaModelo.pendente(''));
export const avisoModeloPendente = () => avisa('A mensagem não saiu. Espere aplicar a escolha do modelo ou do esforço e envie de novo.', true);
export function useLoja() {
    const [, f] = useState(0);
    useEffect(() => { const g = () => f((x) => x + 1); loja.ouvintes.add(g); return () => { loja.ouvintes.delete(g); }; }, []);
    return loja;
}

// ── Chamadas ao harness. Toda ação é POST com o token da página; erro volta como a frase que o servidor escreveu.
interface Resp { ok: boolean; status: number; d: { erro?: string; resumo?: string } & Record<string, unknown> }
async function pede(rota: string, corpo: unknown): Promise<Resp> {
    try { const r = await posta(`h/${rota}`, corpo); return { ok: r.ok, status: r.status, d: await r.json().catch(() => ({})) }; }
    catch { return { ok: false, status: 0, d: { erro: 'sem conexão com o serviço local' } }; }
}
const frase = (r: Resp) => (r.status === 403 && /só leitura/.test(r.d.erro || '') ? 'Esta instância é só de verificação: isto fica desligado aqui (a conversa responde, mas só lê).' : `Não deu: ${r.d.erro || `erro ${r.status}`}.`);
/** Ação simples sobre a sessão aberta: avisa se o servidor recusar e relê o estado. */
async function age(rota: string, corpo: Record<string, unknown> = {}) {
    const r = await pede(rota, { sessao: loja.id, ...corpo });
    if (!r.ok) avisa(frase(r), true);
    void atualiza();
    return r;
}
// Objetivo: cria/atualiza a tarefa-objetivo da sessão e inicia o turno.
export async function mandaObjetivo(texto: string, criterio?: string) {
    const r = await pede('objetivo', { sessao: loja.id, texto, criterio });
    if (!r.ok) { avisa(frase(r), true); return null; }
    void atualiza();
    return r.d;
}
export const encerraObjetivo = () => age('tarefa/encerrar');

// ── Ligação com a sessão: lê a projeção, a árvore e o contexto; o fluxo (SSE) avisa quando reler e traz o texto parcial.
let fluxo: EventSource | null = null, relendo = 0, lidaEm = 0;
let navegacao = 0;
/** Rodada 10C (D512): sair da conversa (ou fechar a janela) encerra o Controle total que vale "até fechar a conversa" (e o "até fechar o app", se a janela fechou).
 *  É aviso de cortesia: o servidor também encerra sozinho pelo prazo e quando o serviço reinicia. */
function encerraControle(motivo: 'conversa' | 'app') {
    const c = loja.h?.controle;
    if (c && DO_HARNESS.test(loja.id) && (c.prazo === 'conversa' || (motivo === 'app' && c.prazo === 'app'))) void posta('h/controle/encerrar', { sessao: loja.id, motivo }).catch(() => {});
}
window.addEventListener('pagehide', () => encerraControle('app'));
function desliga() { encerraControle('conversa'); fluxo?.close(); fluxo = null; listaEntrega.fecha(); loja.h = null; loja.arvore = []; loja.ctx = null; loja.extras = null; loja.versao = {}; loja.semCartao = {}; loja.regrasDaqui = []; loja.parcial = ''; loja.pensando = ''; loja.porFonte = {}; loja.imagensDe = {}; loja.avisoCapacidade = {}; loja.ramoDe = null; loja.miniaturas = {}; loja.recusaImagem = ''; }
async function atualiza() {
    const id = loja.id, abertura = navegacao;
    if (!DO_HARNESS.test(id)) return;
    type Traj = { turnos: { turno: number; automaticas: { por: string }[] }[] }; type Reg = { origem: { sessao: string; turno: number }; vale_de: number; estado: string }; type Regs = { vigentes: Reg[]; historico?: Reg[] };
    const q = `?id=${id}`, [s, a, c, t, r, x] = await Promise.allSettled([pega<{ projecoes: Proj }>(`h/sessao${q}&desde=999999999`), pega<{ turnos: NoTurno[] }>(`h/arvore${q}`), pega<Contexto>(`h/contexto${q}`), pega<Traj>(`h/trajetoria${q}`), pega<Regs>('h/regras'), pega<Extras>(`h/extras${q}`)]);
    if (id !== loja.id || abertura !== navegacao) return;
    if (s.status === 'fulfilled') { loja.h = s.value.projecoes; loja.chat = loja.h.mensagens.filter((m) => m.texto).map((m) => ({ role: m.papel, content: m.texto })); }
    if (a.status === 'fulfilled') loja.arvore = a.value.turnos;
    if (c.status === 'fulfilled') loja.ctx = c.value;
    if (x.status === 'fulfilled') { loja.extras = x.value; if (!(loja.fioA[id] || []).length && x.value.assinaturas?.length) loja.fioA[id] = x.value.assinaturas.map((t) => ({ ...t, n: ++nA })); /* M4: reaparecem ao recarregar */ }
    // o que passou sem cartão vem da trajetória (registro do servidor); a tela só etiqueta
    if (t.status === 'fulfilled') loja.semCartao = Object.fromEntries(t.value.turnos.filter((x) => x.automaticas.length).map((x) => [x.turno, x.automaticas.map((y) => y.por)]));
    if (r.status === 'fulfilled') loja.regrasDaqui = [...r.value.vigentes, ...(r.value.historico || [])].filter((x) => x.origem?.sessao === id).map((x) => ({ turno: x.origem.turno, vale_de: x.vale_de, estado: x.estado }));
    pinta();
}
const agenda = () => { window.clearTimeout(relendo); relendo = window.setTimeout(() => void atualiza(), 60); };
/** Quem está com a conversa na tela já leu: marca no servidor (some o ponto de "não lida" e a sessão sai de "não lidas" da caixa). */
function marcaLida() {
    const h = loja.h;
    if (!h || h.status !== 'idle' || !h.turnos.length || h.ultimo_seq === lidaEm || document.hidden || !window.location.hash.startsWith('#/conversa')) return;
    lidaEm = h.ultimo_seq + 1; // o próprio registro de leitura soma um evento
    void pede('atencao/lida', { sessao: loja.id });
}
// onda 18d (P0-1): resposta concluída com o app fora de vista → notificação e/ou som, conforme Configurações › Notificações
function avisoDeFim(id: string) {
    const N = (window as unknown as { Notification?: AvisoAmbiente['Notificacao'] }).Notification;
    const titulo = loja.lista.find((x) => x.id === id)?.titulo || 'Conversa com a Koema', escondido = document.hidden, comFoco = document.hasFocus();
    // prefs.ts mexe no documento ao carregar: importado só aqui, na hora do aviso (o módulo da conversa também roda fora do navegador nos testes)
    void import('./prefs').then(({ prefs }) => avisaRespostaConcluida(titulo, prefs(), { escondido, comFoco, Notificacao: N, som: bipe }));
}
let leituraEscolha = 0;
let lendoAssinatura: string | null = null;
let trocandoModelo = false;
export const conferindoAssinatura = () => trocandoModelo || lendoAssinatura === loja.id;
async function recuperaAssinatura(id: string) {
    const leitura = ++leituraEscolha;
    lendoAssinatura = id; pinta();
    try {
        const r = await pega<{ escolha: EscolhaA | null }>(`a/escolha?conversa=${encodeURIComponent(id)}`);
        if (id === loja.id && leitura === leituraEscolha) { if (r.escolha) loja.assinatura[id] = r.escolha; else delete loja.assinatura[id]; delete loja.assinaturaErro[id]; pinta(); }
    } catch (e) { if (id === loja.id && leitura === leituraEscolha) { loja.assinaturaErro[id] = true; avisa(e instanceof Error ? e.message : 'Não deu para ler a assinatura desta conversa.', true); pinta(); } }
    finally { if (leitura === leituraEscolha) { lendoAssinatura = null; pinta(); } }
}
async function liga(id: string, abertura: number) {
    lendoAssinatura = id; desliga(); loja.id = id; loja.velha = false; loja.chat = []; lidaEm = 0; pinta();
    void listaEntrega.abre(id);
    await Promise.all([atualiza(), recuperaAssinatura(id)]);
    if (abertura !== navegacao || id !== loja.id || !loja.h) return false;
    marcaLida();
    // shortcut: ui.fonte e ui.imagem não saem em h/extras; a abertura lê o registro inteiro UMA vez para achá-los (depois chegam pelo fluxo). Se conversa longa pesar, expor os dois em h/extras.
    const desde = loja.h.ultimo_seq;
    const conexao = fluxo = new EventSource(naUrl(`/api/k/h/fluxo?id=${id}&desde=${desde}`));
    const vigente = () => conexao === fluxo && id === loja.id && abertura === navegacao;
    const gatilhoEntrega = criaGatilhoEntrega(id, desde, ({ sessao }) => { if (vigente()) void listaEntrega.rele(sessao); });
    void pega<{ eventos: EventoUi[] }>(`h/sessao?id=${id}&desde=0`).then((r) => {
        if (vigente()) { r.eventos.forEach(anotaUi); gatilhoEntrega.historico(r.eventos); pinta(); }
    }, () => {});
    conexao.addEventListener('evento', (m) => {
        if (!vigente()) return;
        const ev = JSON.parse((m as MessageEvent).data) as EventoUi, tipo = ev.type;
        gatilhoEntrega.evento(ev);
        anotaUi(ev);
        if (tipo === 'ui.escolha_assinatura') void recuperaAssinatura(id);
        if (tipo === 'message.end' || tipo === 'turn.start' || tipo === 'turn.end') { loja.parcial = ''; loja.pensando = ''; }
        if (tipo === 'turn.end') { avisoDeFim(id); void carregaSessoes(); window.setTimeout(marcaLida, 400); window.dispatchEvent(new Event('koema-vivo')); } // pendência criada ou regra nova aparecem em "Precisa de você" sem esperar a próxima leitura
        if (tipo === 'approval.ask' || tipo === 'approval.reply') window.dispatchEvent(new Event('koema-vivo')); // pedido com prazo aparece em "Precisa de você" na hora
        agenda();
    });
    let ultima = 0;
    conexao.addEventListener('parcial', (m) => {
        if (!vigente()) return;
        const p = JSON.parse((m as MessageEvent).data) as { texto?: string; raciocinio?: string };
        loja.parcial += p.texto || ''; loja.pensando += p.raciocinio || '';
        if (performance.now() - ultima > 90) { ultima = performance.now(); pinta(); } // repinta no máximo 11x por segundo
    });
    conexao.onopen = () => { if (vigente()) agenda(); }; // o fluxo caiu e voltou: relê tudo
    return true;
}
/** Estado da instância: se a escrita pode ligar e, se não, por quê (pasta-raiz ausente, instância só de verificação). */
export const carregaEstado = () => pega<EstadoH>('h/estado').then((e) => { loja.estado = e; pinta(); }, () => {});
void carregaEstado();

// ── Lista de conversas: as do harness (em disco, pela ponte) e, só para leitura, as guardadas antes dele (rodada 5 e navegador).
interface Sessoes { sessoes: { id: string; titulo: string; mensagens: number; atualizado: number | null }[]; antigas: Antiga[]; antigas_de: number | null }
export async function carregaSessoes() {
    // Conversas que ficaram no navegador passam para o disco (registro do harness) assim que o serviço local aceita; só saem do navegador depois de gravadas.
    for (const c of le()) if (await importa('navegador', c.id, c.em, c.chat || [])) persiste(le().filter((y) => y.id !== c.id));
    // onda 29c (defeito 6): `trocas` soma turno do harness e turno de assinatura (sem harness); conversa só de assinatura também aparece
    const [h, v] = await Promise.allSettled([pega<{ sessoes: { sessao: string; titulo: string; turnos: number; trocas: number; atualizado: number | null }[]; migradas?: string[] }>('h/sessoes'), pega<Sessoes>('sessoes')]);
    loja.disco = h.status === 'fulfilled';
    const migrada = new Set(h.status === 'fulfilled' ? h.value.migradas || [] : []);
    const novas = h.status === 'fulfilled' ? h.value.sessoes.filter((x) => x.trocas > 0).map((x) => ({ id: x.sessao, titulo: semAnexos(x.titulo), em: x.atualizado || 0, n: x.trocas })) : [];
    const velhas = v.status === 'fulfilled' ? v.value.sessoes.filter((x) => !migrada.has(`disco:${x.id}`)).map((x) => ({ id: x.id, titulo: x.titulo, em: x.atualizado || 0, n: x.mensagens, velha: true })) : [];
    const noDisco = new Set(velhas.map((x) => x.id));
    loja.lista = [...novas, ...velhas, ...le().filter((c) => !noDisco.has(c.id)).map((c) => ({ ...c, velha: true }))].sort((a, b) => b.em - a.em);
    if (v.status === 'fulfilled') { loja.antigas = (v.value.antigas || []).filter((x) => !migrada.has(`brain-antigo:${x.id}`)); loja.antigasDe = v.value.antigas_de; }
    pinta();
}
void carregaSessoes();

/** Deixa um texto para o campo da próxima Conversa que abrir (contexto vindo de outra tela). */
export const rascunha = (t: string) => { loja.rascunho = t; };
/** Conversa nova: a sessão só nasce no servidor quando a primeira mensagem sai (ou quando a pessoa muda o modo). Turno em curso em outra conversa segue rodando lá. */
export function novaConversa() { ++navegacao; desliga(); loja.id = ''; loja.chat = []; loja.velha = false; loja.anexos = []; pinta(); return true; }
/** Traz para o harness uma conversa de antes dele, com o histórico inteiro. Devolve a sessão nova (ou a que já existia para ela). */
type MsgVelha = { role: Msg['role']; content?: string; passos?: { tipo: string; texto?: string }[] };
function textoVelho(m: MsgVelha) { return String(m.content ?? (m.passos || []).filter((p) => p.tipo === 'texto').map((p) => p.texto).join('')); } // no navegador a resposta ficava em `passos`; declaração (içada): a lista carrega na partida do módulo
async function importa(origem: string, id: string, em: number | undefined, chat: MsgVelha[]): Promise<string | null> {
    const mensagens = chat.map((m) => ({ role: m.role, content: textoVelho(m) })).filter((m) => m.content).slice(-400);
    if (!mensagens.length) return null;
    try { const r = await posta('h/sessao/importar', { origem, id, em, mensagens }), d = await r.json().catch(() => ({})); return r.ok && typeof d.sessao === 'string' ? d.sessao : null; } catch { return null; }
}
/** Abre uma conversa: do harness (viva, retoma de onde está) ou guardada antes dele (`antiga` = do app antigo). As de antes continuam: a primeira mensagem nova leva o histórico para o harness. */
export async function abreConversa(id: string, antiga = false): Promise<boolean | null> {
    if (!antiga && id === loja.id) return true;
    // null = outra navegação assumiu a tela. Só uma falha da abertura vigente pode limpar a rota.
    const abertura = ++navegacao;
    if (DO_HARNESS.test(id)) {
        const ok = await liga(id, abertura);
        if (abertura !== navegacao) return null;
        if (ok) return true;
    }
    else {
        const doNavegador = antiga ? undefined : le().find((x) => x.id === id)?.chat;
        let chat = doNavegador?.map((m) => ({ role: m.role, content: textoVelho(m) }));
        if (!chat) try { chat = (await pega<{ mensagens: Msg[] }>(`sessao?origem=${antiga ? 'brain-antigo' : 'disco'}&id=${encodeURIComponent(id)}`)).mensagens; } catch { /* cai no aviso abaixo */ }
        if (abertura !== navegacao) return null;
        if (chat) { desliga(); loja.id = id; loja.chat = chat; loja.velha = true; loja.origemVelha = antiga ? 'brain-antigo' : doNavegador ? 'navegador' : 'disco'; loja.anexos = []; pinta(); return true; }
    }
    avisa('Não deu para abrir esta conversa: ela não está mais guardada ou o serviço local não respondeu.', true); novaConversa(); void carregaSessoes(); return false;
}
export const doHarness = (id: string) => DO_HARNESS.test(id);
/** Tira da lista (`deVerdade` = false): o registro continua em disco. Apagar de verdade: o servidor diz antes o que some e o que não some,
 *  e só apaga com esse texto confirmado. Conversa de antes do harness só tem apagar (o arquivo dela é removido, como já era). */
export async function apagaConversa(id: string, deVerdade: boolean) {
    if (DO_HARNESS.test(id) && deVerdade) {
        const previa = await pede('sessao/apagar', { sessao: id });
        if (previa.status !== 428 || !previa.d.resumo) return avisa(frase(previa), true);
        const [titulo, ...linhas] = previa.d.resumo.split('\n');
        if (!(await confirma({ titulo: 'Apagar esta conversa de verdade?', linhas: [titulo, ...linhas], rotulo: 'Apagar de verdade', perigo: true }))) return;
        const r = await pede('sessao/apagar', { sessao: id, confirmacao: previa.d.resumo });
        if (!r.ok) return avisa(frase(r), true);
        avisa('Conversa apagada deste computador.');
    }
    else if (DO_HARNESS.test(id)) { const r = await pede('sessao/ocultar', { sessao: id }); if (!r.ok) return avisa(frase(r), true); avisa('Tirada da lista. Para trazer de volta: Configurações › Sessões.'); }
    else if (!le().some((c) => c.id === id)) { const ok = await posta('sessao/apagar', { id }).then((r) => r.ok, () => false); if (!ok) return avisa('Não deu para apagar: o serviço local recusou ou não respondeu.', true); }
    persiste(le().filter((c) => c.id !== id));
    loja.lista = loja.lista.filter((c) => c.id !== id);
    if (id === loja.id) { novaConversa(); if (window.location.hash.startsWith('#/conversa')) window.history.replaceState(null, '', '#/conversa'); }
    pinta();
}

// ── Anexos: o arquivo vai para a ponte, que guarda e devolve o texto lido; o texto entra na próxima mensagem como trecho citado.
const TETO_ANEXO = 8 * 1024 * 1024, TETO_MSG = 7800;
export function anexa(arq: File) {
    const a: Anexo = { id: Date.now() + Math.random(), nome: arq.name, enviando: true };
    loja.anexos = [...loja.anexos, a]; loja.recusaImagem = ''; pinta();
    const fim = (m: Partial<Anexo>) => { Object.assign(a, m, { enviando: false }); loja.anexos = [...loja.anexos]; pinta(); };
    if (arq.size > TETO_ANEXO) return fim({ erro: 'passa de 8 MB' });
    const leitor = new FileReader();
    leitor.onerror = () => fim({ erro: 'não deu para ler o arquivo' });
    leitor.onload = async () => {
        try {
            const r = await posta('anexo', { nome: arq.name, base64: String(leitor.result).split(',')[1] || '' }), d = await r.json().catch(() => ({}));
            if (!r.ok) return fim({ erro: r.status === 403 ? 'anexar está desligado nesta instância (só leitura)' : d.erro || `erro ${r.status}` });
            // imagem (PNG, JPEG, WebP): vai ao modelo como imagem, pelo id do anexo; quem decide se o modelo lê imagem é o servidor, no envio
            if (/^image\/(png|jpeg|webp)$/.test(arq.type) && typeof d.id === 'string') return fim({ imagem: { id: d.id, url: URL.createObjectURL(arq) } });
            fim({ servidor: typeof d.id === 'string' ? d.id : undefined, texto: d.texto || '', aviso: d.aviso || (d.texto ? undefined : 'guardado, mas não consigo ler o conteúdo deste tipo'), cortado: !!d.cortado });
        } catch { fim({ erro: 'sem conexão com o serviço local' }); }
    };
    leitor.readAsDataURL(arq);
}
export const tiraAnexo = (id: number) => { loja.anexos = loja.anexos.filter((a) => a.id !== id); loja.recusaImagem = ''; pinta(); };
/** A mensagem com imagem não saiu: o motivo fica no compositor (texto e imagem continuam lá). */
export const recusaDaImagem = (motivo: string) => { loja.recusaImagem = motivo; pinta(); };
/** A mensagem não saiu: os anexos voltam ao compositor (e a tela repinta). */
export const repoeAnexos = (l: Anexo[]) => { loja.anexos = l; pinta(); };
/** O que a pessoa escreveu, sem o texto dos anexos (que vai junto para o modelo, depois de "[Anexo…]"). */
export const semAnexos = (t: string) => t.split(/\n\n\[Anexo[ :]/)[0];
export const nomesAnexos = (t: string) => [...t.matchAll(/\n\n\[Anexo(?: guardado sem leitura)?:? ([^\],:]+)/g)].map((m) => m[1].trim());
/** Junta à mensagem o texto dos anexos lidos (até caber no limite de uma mensagem) e esvazia a lista. */
export function comAnexos(texto: string) {
    const lidos = loja.anexos.filter((a) => a.texto), soNome = loja.anexos.filter((a) => !a.texto && !a.erro && !a.enviando && !a.imagem);
    loja.anexos = [];
    let t = texto;
    for (const a of lidos) { const cabe = TETO_MSG - t.length - a.nome.length - 60; if (cabe < 200) { t += `\n\n[Anexo ${a.nome}: não coube nesta mensagem]`; continue; } t += `\n\n[Anexo: ${a.nome}${a.texto!.length > cabe ? ', só o começo' : ''}]\n${a.texto!.slice(0, cabe)}`; }
    for (const a of soNome) t += `\n\n[Anexo guardado sem leitura: ${a.nome}]`;
    return t.slice(0, 8000);
}


// ── Ações da conversa. Tudo o que muda estado passa pelo servidor; a tela só relê.
/** Garante que existe sessão no servidor (a conversa nova nasce aqui) e dá a ela um endereço próprio. */
async function garante() {
    if (DO_HARNESS.test(loja.id)) return loja.id;
    const origem = loja.id, abertura = navegacao;
    let sessao: string | null;
    if (loja.velha) { // continuar conversa de antes do harness: o histórico vai junto, e ela passa a ser uma conversa do harness
        sessao = await importa(loja.origemVelha, loja.id, loja.lista.find((c) => c.id === loja.id)?.em, loja.chat);
        if (!sessao) { avisa('Não deu para continuar esta conversa: o serviço local não aceitou o histórico. Nada foi perdido; tente de novo.', true); return null; }
        if (abertura !== navegacao || origem !== loja.id) return null;
        if (loja.origemVelha === 'navegador') persiste(le().filter((c) => c.id !== loja.id));
        void carregaSessoes();
    } else {
        const r = await pede('sessao/nova', {});
        if (!r.ok) { avisa(frase(r), true); return null; }
        sessao = String(r.d.sessao);
    }
    if (abertura !== navegacao || origem !== loja.id) return null;
    const aberta = ++navegacao;
    const ok = await liga(sessao, aberta);
    if (aberta !== navegacao) return null;
    if (ok && /^#\/conversa(\/|$)/.test(window.location.hash)) window.history.replaceState(null, '', `#/conversa/${loja.id}`);
    return ok ? sessao : null;
}
/** Envia. Com turno em curso (ou fila esperando), o servidor põe na fila; `ja` = "enviar já": o turno em curso é guiado e esta entra em seguida. */
export async function enviar(texto: string, ja = false, imagens: Anexo[] = [], anexosIds: string[] = [], areaPrivada = false): Promise<boolean> {
    if (loja.enviando || conferindoAssinatura() || (!areaPrivada && assinaturaDe()) || loja.assinaturaErro[loja.id]) return false;
    if (modeloPendente(loja.id)) { avisoModeloPendente(); return false; }
    loja.enviando = true; pinta();
    try {
        const id = await garante();
        if (!id || loja.id !== id || conferindoAssinatura() || (!areaPrivada && assinaturaDe()) || loja.assinaturaErro[loja.id]) return false;
        const geracao = trocaModelo.geracao(id);
        if (modeloPendente(id)) { avisoModeloPendente(); return false; }
        // conselho 4 (B3): os anexos desta mensagem ficam vinculados a ESTA conversa antes de o turno nascer (a leitura de planilha só aceita anexo da conversa)
        if (anexosIds.length) await posta('h/anexo/vincular', { sessao: id, anexos: anexosIds }).catch(() => null);
        // onda ação (item 8): comentários ancorados na entrega seguem NA FRENTE desta mensagem, uma vez só (o servidor monta o texto de cada um)
        const coments = await comentariosParaEnviar(id);
        if (coments.length) texto = `${coments.map((k) => k.mensagem).join('\n\n')}\n\n${texto}`.slice(0, 8000);
        if (loja.id !== id || conferindoAssinatura() || (!areaPrivada && assinaturaDe()) || loja.assinaturaErro[id]) return false;
        if (modeloPendente(id) || trocaModelo.geracao(id) !== geracao) { avisoModeloPendente(); return false; }
        // imagem só entra no envio direto (a fila recusa): quem chama garante que a conversa está parada
        const r = imagens.length ? await pede('enviar', { sessao: id, texto, imagens: imagens.map((a) => a.imagem!.id) }) : await pede(ja ? 'fila/guiar' : 'fila/adicionar', { sessao: id, texto });
        if (r.ok) marcaComentariosEnviados(id, coments.map((k) => k.id));
        loja.enviando = false; // a mensagem já está no servidor: Parar (e Esc) passam a valer para o turno que nasceu
        if (loja.id === id && r.ok && imagens.length && typeof r.d.turno === 'number') loja.miniaturas = { ...loja.miniaturas, [r.d.turno]: imagens.map((a) => ({ nome: a.nome, url: a.imagem!.url })) };
        if (loja.id === id && !r.ok && imagens.length) loja.recusaImagem = String(r.d.erro || `erro ${r.status}`); // 422 sem visão, 413, 415, 403, 400: a frase do servidor, por extenso
        else if (!r.ok) avisa(r.status === 429 ? `A fila já tem ${loja.estado?.limites.fila ?? 5} mensagens. Tire uma ou espere a resposta terminar; esta não entrou.` : frase(r), true);
        await atualiza();
        return r.ok;
    } finally { loja.enviando = false; pinta(); }
}
/** Parar. Se a mensagem ainda está saindo, espera ela chegar ao servidor: o turno que acabou de nascer é o que para. Resposta de assinatura em curso: cancela o programa. */
export async function para() {
    while (loja.enviando) await new Promise((r) => window.setTimeout(r, 30));
    const x = loja.fioA[loja.id]?.find((t) => t.estado === 'andando' && t.pedido);
    if (!x) return age('parar');
    const f = loja.filaA[loja.id]; if (f?.itens.length) { f.pausada = true; pinta(); } // Parar segura a fila, como no harness
    const r = await posta('a/cancelar', { pedido: x.pedido }).catch(() => null);
    if (!r?.ok && r?.status !== 409) avisa('Não deu para parar: o serviço local não respondeu.', true); // 409 = já terminou
}

// ── Assinaturas (D503): a conversa vai ao programa da assinatura pela ponte e a resposta é lida em pedaços. O servidor decide a
// recusa de conversa confidencial; aqui a tela só mostra. A resposta é TEXTO PURO (nunca passa pelo Markdown).
export const assinaturaDe = () => loja.assinatura[loja.id] ?? null;
/** Escolhe (ou tira, com null) a assinatura desta conversa. Conversa nova nasce antes, para a escolha ter onde ficar. */
export async function escolheAssinatura(a: EscolhaA | null, sessao?: string) {
    if (trocandoModelo) return false;
    trocandoModelo = true; pinta();
    const origem = loja.id;
    const abertura = navegacao;
    let alvo: string | null = null;
    try {
        const id = alvo = sessao ?? (a && !DO_HARNESS.test(origem) ? await garante() : origem);
        if (id === null || (sessao ? !DO_HARNESS.test(id) : id !== loja.id)) return false;
        if (id === loja.id) { ++leituraEscolha; lendoAssinatura = null; }
        let confirmada = a;
        if (DO_HARNESS.test(id)) {
            const r = await posta('a/escolher', { sessao: id, assinatura: a?.id ?? null });
            if (!r.ok) throw new Error();
            const ficha = (await r.json()).escolha;
            if (a ? ficha?.id !== a.id || typeof ficha.nome !== 'string' || typeof ficha.nuvem !== 'boolean' : ficha !== null) throw new Error();
            confirmada = ficha;
        }
        if (confirmada) loja.assinatura[id] = confirmada; else delete loja.assinatura[id];
        delete loja.assinaturaErro[id];
        if (confirmada && id === loja.id) avisa(`${confirmada.nome}: as próximas mensagens desta conversa vão para a assinatura${confirmada.nuvem ? ', fora deste computador' : ''}.`);
        return sessao ? true : id === loja.id && (abertura === navegacao || id !== origem);
    } catch {
        avisa('Não deu para confirmar quem responde. Confira a escolha no seletor.', true);
        if (alvo === loja.id && DO_HARNESS.test(alvo)) await recuperaAssinatura(alvo);
        return false;
    } finally { trocandoModelo = false; pinta(); }
}
/** Histórico em ordem de tela: os turnos do harness e, depois de cada um, o que a assinatura respondeu ali. Só respostas completas entram. */
function historicoA(): Msg[] {
    const meus = (loja.fioA[loja.id] || []).filter((t) => t.estado === 'fim' && t.texto), de = (apos: number) => meus.filter((t) => t.apos === apos).flatMap((t): Msg[] => [{ role: 'user', content: t.pergunta }, { role: 'assistant', content: t.texto }]);
    const turnos = loja.h?.turnos.filter((t) => t.estado === 'completed') || [], msg = (n: number, papel: Msg['role']) => loja.h?.mensagens.filter((m) => m.turno === n && m.papel === papel && m.texto).at(-1)?.texto;
    return [...de(0), ...turnos.flatMap((t): Msg[] => { const u = msg(t.turno, 'user'), r = msg(t.turno, 'assistant'); return [...(u && r ? [{ role: 'user', content: u }, { role: 'assistant', content: r }] as Msg[] : []), ...de(t.turno)]; })];
}
let nA = 0;
export async function enviarAssinatura(texto: string, imagens: { imagem?: { id: string } }[] = []): Promise<boolean> {
    const a = assinaturaDe();
    if (!a || loja.enviando || conferindoAssinatura() || loja.assinaturaErro[loja.id]) return false;
    if (modeloPendente(loja.id)) { avisoModeloPendente(); return false; }
    const sessao = loja.id, geracao = trocaModelo.geracao(sessao);
    loja.enviando = true; pinta();
    const t: TurnoA = { ...a, n: ++nA, apos: 0, pergunta: texto, texto: '', estado: 'andando' };
    try {
        const id = await garante();
        if (!id || loja.id !== id || assinaturaDe()?.id !== a.id || conferindoAssinatura() || loja.assinaturaErro[id]) return false;
        if (modeloPendente(id) || (id === sessao && trocaModelo.geracao(sessao) !== geracao)) { avisoModeloPendente(); return false; }
        const mensagens = [...historicoA(), { role: 'user', content: texto }];
        t.apos = loja.h?.turnos.at(-1)?.turno ?? 0;
        loja.fioA[id] = [...(loja.fioA[id] || []), t]; pinta();
        let guardado = false;
        const fecha = (m: Partial<TurnoA>) => { Object.assign(t, m); loja.fioA[id] = [...loja.fioA[id]]; pinta();
            // M4: troca fechada vai para o registro da conversa (recusa não é troca: nada foi enviado)
            if (!guardado && t.estado !== 'andando' && t.estado !== 'recusada') { guardado = true; void posta('h/assinatura/turno', { sessao: id, turno: { ...t, n: undefined, pedido: undefined } }).catch(() => {}); } };
        const r = await posta('a/conversar', { assinatura: a.id, mensagens, conversa: id, agente: /^claude(?:-|$)/.test(a.id), imagens: imagens.flatMap((i) => i.imagem ? [i.imagem.id] : []) }).catch(() => null), d = r ? await r.json().catch(() => ({})) : {};
        if (!r?.ok) {
            const conf = r?.status === 403 && Array.isArray(d.marcas);
            // M3: recusa confidencial tira a assinatura de nuvem da conversa (o compositor volta ao modelo local) e relê a causa da marca
            if (conf) { delete loja.assinatura[id]; void atualiza(); }
            fecha({ estado: 'recusada', erro: d.erro || (r ? `erro ${r.status}` : 'sem conexão com o serviço local'), confidencial: conf }); return true; }
        if (d.harness === true) {
            // O executor é dono do turno: a árvore, os cartões, Parar e a resposta
            // vêm do registro normal, sem uma segunda resposta de texto da assinatura.
            loja.fioA[id] = loja.fioA[id].filter(x => x !== t);
            await atualiza(); pinta(); return true;
        }
        fecha({ pedido: String(d.pedido) });
        loja.enviando = false; pinta(); // o pedido já existe no servidor: Parar passa a valer
        void (async () => { for (let desde = 0, falhas = 0; ;) { // leitura repetida (400 ms) até o servidor dizer que acabou; não segura o campo de mensagem
            await new Promise((ok) => window.setTimeout(ok, 400));
            const s = await pega<{ estado: TurnoA['estado']; acabou: boolean; texto: string; proximo: number; aviso: string | null; erro: string | null; precisa_entrar: boolean; esforco?: EsforcoA | null; modelo?: string | null; uso?: UsoA | null; cota?: CotaA[] | null }>(`a/saida?pedido=${t.pedido}&desde=${desde}`).catch(() => null);
            if (!s) { if (++falhas > 8) { fecha({ estado: 'erro', aviso: 'Perdi a conexão com o serviço local antes do fim da resposta.' }); break; } continue; }
            falhas = 0; desde = s.proximo;
            fecha({ texto: t.texto + s.texto, ...(s.acabou ? { estado: s.estado, aviso: s.aviso, erro: s.erro, precisa_entrar: s.precisa_entrar, esforco: s.esforco ?? null, modelo: s.modelo ?? null, uso: s.uso ?? null, cota: s.cota ?? null } : {}) });
            if (s.acabou) break;
        } })();
        return true;
    } finally { loja.enviando = false; pinta(); }
}
/** Recusa por conversa confidencial: tira a assinatura da conversa e manda a mesma pergunta ao modelo local (o harness). */
export async function respondeLocal(t: TurnoA) {
    if (!(await escolheAssinatura(null))) return;
    loja.fioA[loja.id] = (loja.fioA[loja.id] || []).filter((x) => x !== t); pinta();
    // D1022: a troca dispara a releitura da escolha; enviar no meio dela voltava false calado e a pergunta sumia
    for (let i = 0; i < 100 && (conferindoAssinatura() || loja.enviando); i++) await new Promise((r) => window.setTimeout(r, 100));
    if (!(await enviar(t.pergunta)) && !assinaturaDe()) avisa('A pergunta não seguiu para o modelo local. Mande de novo pelo campo de mensagem.', true);
}
export const guiaItem = (item: string) => age('fila/guiar', { item });
export const tiraDaFila = (item: string) => age('fila/remover', { item });
// Fila da assinatura (r25). `frente` = enviar já: entra na cabeça da fila e a resposta em curso é parada; a fila não fica presa.
let nFila = 0;
export function enfileiraA(texto: string, frente = false) {
    const f = (loja.filaA[loja.id] ||= { itens: [], pausada: false }), item = { id: `fa${++nFila}`, texto };
    if (frente) { f.itens.unshift(item); f.pausada = false; } else f.itens.push(item);
    pinta();
}
export const tiraDaFilaA = (id: string) => { const f = loja.filaA[loja.id]; if (f) { f.itens = f.itens.filter((x) => x.id !== id); pinta(); } };
export const retomaA = () => { const f = loja.filaA[loja.id]; if (f) { f.pausada = false; pinta(); } };
/** Tira a próxima da fila da assinatura (ou null se vazia/parada). */
export const proximaA = () => { const f = loja.filaA[loja.id]; if (!f || f.pausada || !f.itens.length) return null; const x = f.itens.shift()!; pinta(); return x; };
export const retoma = () => age('fila/retomar');
/** Refazer: a mesma pergunta entra de novo e a resposta nova aparece no lugar da anterior, que continua guardada (dá para voltar a ela pela seta de versões). */
/** Onda uso diário (item 4): conversa nova a partir desta resposta (o texto dos turnos que estão na tela até ela). A original não muda. */
export async function ramifica(turno: number, turnos: number[]) {
    try {
        const r = await manda<{ sessao: string }>('h/ramificar', { sessao: loja.id, turno, turnos });
        void carregaSessoes(); window.location.assign(`#/conversa/${r.sessao}`); avisa('Conversa nova a partir desta resposta. A original continua igual.');
    } catch (e) { avisa(`Não deu para ramificar: ${erroLegivel(e)}.`, true); }
}
export const refaz = () => { loja.versao = {}; return age('refazer'); };
/** Qual versão de uma resposta refeita fica na tela (só a tela muda; o registro tem todas). */
export function mostraVersao(raiz: number, turno: number) { loja.versao = { ...loja.versao, [raiz]: turno }; pinta(); }
/** Para quem precisa da sessão antes da primeira mensagem (ex.: escolher o modelo desta conversa). */
export const sessaoGarantida = garante;
export async function mudaModo(modo: Proj['modo']) { if (await garante()) await age('modo', { modo }); }
/** Controle total (D512), em dois tempos: o servidor devolve o texto exato do que liga (pastas, prazo, o que sempre pede cartão); a pessoa confirma esse texto. */
export async function ligaControle(prazo: string, bypass = false) {
    if (!(await garante())) return;
    const previa = await pede('modo', { sessao: loja.id, modo: 'controle_total', prazo, bypass });
    if (previa.status !== 428 || !previa.d.resumo) return void avisa(frase(previa), true);
    const [titulo, ...linhas] = previa.d.resumo.split('\n');
    if (await confirma({ titulo: bypass ? 'Ligar o modo sem cartão (bypass)?' : 'Ligar o Controle total?', linhas: [titulo, ...linhas], rotulo: bypass ? 'Ligar sem cartão' : 'Ligar Controle total', perigo: true })) await age('modo', { modo: 'controle_total', prazo, bypass, confirmacao: previa.d.resumo });
}
export const relerConversa = () => void atualiza();
export async function desligaControle() { const r = await age('controle/encerrar', { motivo: 'dono' }); if (r.ok) avisa('Controle total desligado: a conversa voltou ao modo anterior.'); }
export async function mudaPlanejar(ligado: boolean) { if (await garante()) await age('planejar', { ligado }); }

/** Resposta à pergunta do agente: uma opção (número) ou texto livre. A resposta volta ao turno como resultado da ferramenta.
 *  `sessao` explícita para quem não é a tela de Conversa (o Estúdio reusa o MESMO cartão com a própria sessão). */
export async function respondePergunta(q: Pergunta, r: { opcao: number } | { texto: string }, sessao?: string) {
    if (sessao) { const rr = await pede('pergunta/responder', { pergunta: q.id, sessao, ...r }); if (!rr.ok) avisa(frase(rr), true); void atualiza(); return rr; }
    await age('pergunta/responder', { pergunta: q.id, ...r });
}

/** Resposta ao cartão de aprovação: vai com o texto exato do cartão. "Sempre" tem dois tempos: sem `confirmacao_regra` o servidor
 *  devolve o texto exato da regra (`resumo`); com ele, cria a regra e aprova. Devolve o resumo quando é só a prévia. */
// Token do clique vale 2 min no servidor (TTL.token): guardado só enquanto novo, para não reenviar token vencido (missão 03/12, turno 66).
const tokenDoCartao = new Map<string, { token: string; em: number }>();
export const TOKEN_CARTAO_MS = 100e3;
export async function respondeAprovacao(a: Aprovacao, escolha: string, regra?: Record<string, unknown>, confirmacao_regra?: string): Promise<{ resumo?: string; ok: boolean }> {
    // onda 18e (P2-7): o cartão é a tela de confirmação; o clique troca o pedido dele por token (o texto do cartão sozinho não responde mais)
    // o "Sempre" pede a prévia da regra antes (só confere o token do cartão, não gasta): o mesmo token serve até a resposta final
    const guardado = tokenDoCartao.get(a.id);
    const token = guardado && Date.now() - guardado.em < TOKEN_CARTAO_MS ? guardado.token : (a.pedido ? await liberaPedido(a.pedido) : null);
    if (token && token !== guardado?.token) tokenDoCartao.set(a.id, { token, em: Date.now() });
    const corpo = { id: a.id, escolha, texto: token ?? a.texto, ...(regra ? { regra } : {}), ...(confirmacao_regra ? { confirmacao_regra } : {}) };
    if (confirmacao_regra) await confirmacaoClicada(); // onda 18e: o botão do cartão (com o texto da regra à vista) libera o token
    let r = await pede('aprovacao/responder', corpo);
    // Rodada 10B (A8): o pedido nasceu em outra janela. O servidor só aceita com a confirmação explícita de quem está respondendo daqui.
    if (r.status === 428 && r.d.fora_da_conversa) {
        const sim = await confirma({ titulo: 'Este pedido foi aberto em outra janela', rotulo: 'Responder daqui mesmo', cancelar: 'Não responder',
            linhas: [`Conversa: ${r.d.conversa || 'sem título'}.`, `Quem abriu: ${r.d.aberto_por || 'outra janela'}. Você está respondendo de uma janela diferente.`, 'Se não foi você quem pediu isto, não responda: o pedido fecha negado sozinho no fim do prazo.'] });
        if (!sim) { tokenDoCartao.delete(a.id); return { ok: false }; }
        r = await pede('aprovacao/responder', { ...corpo, fora_da_conversa: true });
    }
    // onda 18e: o texto da regra aparece no cartão (é a tela de confirmação dela): marca o pedido como aberto
    if (escolha === 'sempre' && !confirmacao_regra && r.status === 428) { await confirmacaoAberta(typeof r.d.pedido === 'string' ? r.d.pedido : null); return { ok: false, resumo: r.d.resumo }; }
    tokenDoCartao.delete(a.id);
    if (!r.ok) avisa(frase(r), true);
    void atualiza();
    return { ok: r.ok, resumo: r.status === 409 ? r.d.resumo : undefined };
}
/** Desfazer turno, em dois tempos: o servidor diz o que volta e o que NÃO volta; a pessoa confirma esse texto exato. */
export async function desfazTurno(turno: number) {
    const previa = await pede('desfazer', { sessao: loja.id, turno });
    // Rodada 10B (A10): nada pode voltar = a lista com o motivo fica na tela (não é aviso que some), sem botão de desfazer.
    if (previa.status === 409 && previa.d.nada_volta && previa.d.resumo) return void confirma({ titulo: 'Nada deste turno pode voltar', linhas: previa.d.resumo.split('\n').slice(1), rotulo: 'Entendi', cancelar: 'Fechar' });
    if (previa.status !== 428 || !previa.d.resumo) return void avisa(frase(previa), true);
    const [titulo, ...linhas] = previa.d.resumo.split('\n'), parcial = linhas.includes('NÃO VOLTA:');
    if (await confirma({ titulo: parcial ? 'Desfazer só o que pode voltar?' : 'Desfazer este turno?', linhas: [titulo, ...linhas], rotulo: parcial ? 'Desfazer o que volta' : 'Desfazer turno', perigo: true })) {
        const r = await age('desfazer', { turno, confirmacao: previa.d.resumo });
        if (r.ok) avisa(parcial ? 'Desfeito em parte: o que mudou por fora ficou como está.' : 'Turno desfeito: os arquivos voltaram ao que eram.');
    }
}
// onda 18e (P2-7): aprovar = o clique no cartão do plano (que é a tela de confirmação) troca o pedido dele por token
export const decidePlano = async (plano: Plano, decisao: 'aprovar' | 'recusar' | 'encerrar' | 'editar', extra: Record<string, unknown> = {}) =>
    age('plano/decidir', { plano: plano.id, decisao, ...(decisao === 'aprovar' ? { texto: (plano.pedido && await liberaPedido(plano.pedido)) || plano.texto } : {}), ...extra });
/** Encerrar o plano em vigor devolve a conversa ao modo normal: a chave "Planejar antes" desliga junto. */
export async function encerraPlano(plano: Plano) { const r = await decidePlano(plano, 'encerrar'); if (r.ok) avisa('Plano encerrado: as próximas escritas não têm mais plano para conferir.'); if (r.ok && loja.h?.planejar) await age('planejar', { ligado: false }); }
export const comentaPlano = (plano: Plano, passo: number | null, texto: string) => age('plano/comentar', { plano: plano.id, texto, ...(passo ? { passo } : {}) });
export const marcaTarefa = (n: number, estado: 'pendente' | 'feita' | 'pulada') => age('tarefa/marcar', { n, estado });
/** Reinício limpo: a conversa continua a mesma; o modelo passa a receber um resumo com ponteiros e os últimos eventos. Nada é apagado. */
export async function reinicia() {
    if (await confirma({ titulo: 'Reinício limpo do contexto?', linhas: ['A conversa continua a mesma e nada é apagado.', 'O modelo passa a receber um resumo com ponteiros para o original e os últimos eventos, em vez da conversa inteira.'], rotulo: 'Reiniciar o contexto' })) {
        const r = await age('contexto/reiniciar'); if (r.ok) avisa('Contexto reiniciado. Nada foi apagado.');
    }
}
/** Compactar agora: diz o que aconteceu (ou por que não deu). O medidor guarda a última medida até a próxima resposta medir de novo. */
export async function compacta() {
    const r = await age('contexto/compactar');
    if (r.ok) avisa('Compactado: o começo da conversa virou resumo. Nada foi apagado. O medidor mede de novo na próxima resposta.');
}
/** Cancela o "Nesta sessão" desta conversa: a próxima escrita volta a pedir o cartão. */
export async function cancelaNestaSessao() { const r = await age('concessao/cancelar'); if (r.ok) avisa('Cancelado: a próxima escrita desta conversa volta a pedir o cartão.'); }
/** Um candidato a memória por clique: vai para a quarentena (não entra no hub sem verificação). */
// Onda 18e (P2-7): o texto vem do servidor (428 com pedido) e passa pelo diálogo: o clique no diálogo é que libera o token
export async function enviaCandidato(c: Candidato) {
    const previa = await pede('memoria/candidato/enviar', { sessao: loja.id, id: c.id });
    if (previa.status !== 428 || !previa.d.resumo) { if (!previa.ok) avisa(frase(previa), true); void atualiza(); return; }
    if (!(await confirma({ titulo: 'Enviar à quarentena da memória?', linhas: previa.d.resumo.split('\n'), rotulo: 'Enviar à quarentena' }))) return;
    const r = await age('memoria/candidato/enviar', { id: c.id, confirmacao: previa.d.resumo }); if (r.ok) avisa('Enviado à quarentena da memória.');
}
