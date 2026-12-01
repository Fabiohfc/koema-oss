/* eslint-disable react-refresh/only-export-components */
// Escolha do modelo local (pedido do Fábio, rodada 5): a mesma lista no compositor da Conversa e na tela Motor local.
// Trocar passa pela ponte (onda 2): o servidor devolve o resumo exato do que vai fazer, a pessoa confirma, e só então carrega.
// Enquanto há teste de modelos em fila (bake-off), a troca fica travada e a tela diz o motivo em vez de oferecer botão que falha.
import { useEffect, useState } from 'react';
import { Check, RefreshCw } from 'lucide-react';
import { pega, posta, useVivo, useRota, doisTempos, erroLegivel, plural, nomeModelo, num } from './api';
import { avisa, confirma, Detalhe } from './kit';
import type { EscolhaA } from './conversas';
import { Fontes, ESFORCOS } from './Fontes';

interface ModeloL { id: string; nome?: string; carregado: boolean; esforco?: { baixo?: string; medio?: string; alto?: string } | null }
interface Trava { filas: string[]; escrita: boolean; simulado?: boolean }
// Troca em curso: fora dos componentes, para o compositor e a tela Motor mostrarem o mesmo estado.
const troca = { id: null as string | null, desde: 0, ouvintes: new Set<() => void>() };
const pinta = () => troca.ouvintes.forEach((f) => f());

/** Pede a troca. 428 = o servidor devolve o resumo; a pessoa confirma; o pedido volta com o resumo como confirmação. */
export async function usar(id: string, nome: string): Promise<boolean> {
    const pede = (confirmacao?: string) => posta('o2/modelo/carregar', confirmacao ? { modelo: id, confirmacao } : { modelo: id });
    try {
        let r = await pede(), d = await r.json().catch(() => ({}));
        for (let volta = 0; (r.status === 428 || r.status === 409) && d.resumo && volta < 2; volta++) { // 409 com resumo novo: o estado mudou, mostra de novo
            if (!(await confirma({ titulo: `Usar ${nome}?`, linhas: [...String(d.resumo).split('\n'), 'A carga leva de segundos a alguns minutos. A conversa segue no modelo novo.'], rotulo: 'Usar este modelo' }))) return false;
            r = await pede(String(d.resumo)); d = await r.json().catch(() => ({}));
        }
        if (!r.ok) { avisa(r.status === 423 ? 'Troca travada: há teste de modelos em fila. O modelo não muda enquanto ele roda.' : `Não deu para trocar: ${d.erro || `erro ${r.status}`}`, true); return false; }
        troca.id = id; troca.desde = Date.now(); pinta(); return true;
    } catch { avisa('Não deu para trocar: sem conexão com o serviço local.', true); return false; }
}

/** A trava da troca em uma linha (rodada 10: com a fila rodando, todo "Usar este" desligado parecia tela morta): o que trava, o que
 *  destrava, quando se sabe, e o que NÃO depende dela. `filas` = nomes das filas vivas, como o servidor devolve. */
export const fraseTrava = (filas: string[]) => `Trocar de modelo local está travado: há ${plural(filas.length, 'teste de modelos em fila', 'testes de modelos em fila')} (${filas.map((f) => f.replace(/^bakeoff_/, '')).join(', ')}) usando a placa de vídeo. Destrava sozinho quando a fila terminar; o registro dela não traz previsão de fim (o andamento está em “Filas de teste de modelos”). As assinaturas (nuvem) não dependem desta trava: seguem no seletor da conversa e em Configurações › Modelos.`;

/** "Conectar" uma conta: o app não faz login nem pede senha. Abre o Terminal já com o programa daquela conta (a rota de terminal de
 *  sempre, com a confirmação dela pelo texto do servidor); o login é feito lá, pela pessoa. */
export async function conectar(id: string, nome: string) {
    try {
        const cat = await pega<{ raizes: string[] }>('o2/terminal/catalogo');
        const d = await doisTempos<{ sessao: string }>('o2/terminal/abrir', { lancador: id, pasta: cat.raizes[0] }, (resumo) => confirma({ titulo: `Abrir o Terminal para entrar no ${nome}?`,
            linhas: [...resumo.split('\n'), 'O login é feito por você, lá no terminal. O app não vê, não pede e não guarda senha nem chave.'], rotulo: 'Abrir o terminal' }));
        if (d) window.location.hash = `#/terminal/${encodeURIComponent(d.sessao)}`;
    } catch (e) { avisa(`Não deu para abrir o terminal: ${erroLegivel(e)}.`, true); }
}

/** Estado da escolha de modelo: lista, trava e troca em curso (com o tempo). */
export function useModelos(ativo: boolean) {
    const v = useVivo(), carregados = v.motor?.ativos?.filter((a) => a.estado === 'ready').map((a) => a.id).join('|') ?? '';
    const [l, setL] = useState<ModeloL[] | null | 'erro'>(null), [trava, setTrava] = useState<Trava | null>(null);
    const [emTroca, setEmTroca] = useState(troca.id), [seg, setSeg] = useState(0);
    useEffect(() => { const f = () => setEmTroca(troca.id); troca.ouvintes.add(f); return () => { troca.ouvintes.delete(f); }; }, []);
    useEffect(() => {
        if (!ativo) return;
        pega<{ modelos: ModeloL[] | null }>('modelos').then((d) => setL(d.modelos ?? 'erro'), () => setL('erro'));
        pega<Trava>('o2/modelo/trava').then(setTrava, () => setTrava(null));
    }, [ativo, carregados, emTroca]);
    // a troca termina quando o motor passa a dizer que o modelo pedido está pronto
    useEffect(() => { if (emTroca && carregados.split('|').includes(emTroca)) { if (troca.id === emTroca) { avisa(`Modelo ${emTroca} em uso.`); troca.id = null; } pinta(); } }, [carregados, emTroca]);
    useEffect(() => { if (!emTroca) return; const t = window.setInterval(() => setSeg(Math.round((Date.now() - troca.desde) / 1000)), 1000); return () => window.clearInterval(t); }, [emTroca]);
    const motivo = !trava ? null : trava.filas.length ? fraseTrava(trava.filas) : !trava.escrita ? 'Esta instância é só de leitura: não troca de modelo.' : null;
    return { lista: l, motivo, carregando: emTroca, seg: emTroca ? seg : 0, simulado: !!trava?.simulado };
}

/** Quem responde agora (achado onda29d: "Motor sem modelo" e "Falta isto" diziam que ninguém responde mesmo com assinatura conectada do
 *  lado). Mesma régua da Saúde no servidor: modelo local carregado › assinatura conectada › fonte ligada. Usado pelo cartão "Falta isto",
 *  pela tela Modelos e contas, pela barra de estado e pelo rodapé da lateral — para todos dizerem a mesma coisa. */
export interface QuemResponde { modeloLocal: boolean; assinatura: string | null; fonte: string | null }
export function useQuemResponde(): QuemResponde {
    const v = useVivo(), cat = useRota<CatalogoA>('a/catalogo'), fontes = useRota<{ fontes: { nome: string; ligada: boolean }[] }>('fontes/lista');
    return { modeloLocal: !!(v.motor?.ativos || []).some((a) => a.estado === 'ready'),
        assinatura: cat.dado?.assinaturas.find((a) => a.estado === 'conectado')?.nome ?? null,
        fonte: fontes.dado?.fontes.find((f) => f.ligada)?.nome ?? null };
}

/** Modelo desta conversa (D494): "auto" (a Koema escolhe a cada pedido, pelas regras do servidor) ou um modelo fixado. A troca vale a partir
 *  do próximo pedido. `conversa` vazio = ainda não há conversa: `garante` cria antes de gravar a escolha. Esforço: mesmo ciclo do modo. */
/** "Carregar quando o app abrir" (onda30e, item 2 da auditoria onda29d: 14 modelos instalados, 0 em uso depois de reiniciar o computador —
 *  nada subia sozinho). Preferência do dono, desligada por padrão; escolher um modelo aqui não carrega nada agora, só grava o que sobe na
 *  próxima abertura do app (a carga em si é a mesma de "Usar este", pedida pelo servidor na partida). */
export function usePartida() {
    const r = useRota<{ modelo: string | null }>('o2/modelo/partida');
    const definir = async (modelo: string | null) => {
        try {
            const resp = await posta('o2/modelo/partida', { modelo }), d = await resp.json().catch(() => ({}));
            if (!resp.ok) return avisa(`Não deu: ${d.erro || `erro ${resp.status}`}.`, true);
            avisa(d.feito); r.denovo();
        } catch { avisa('Não deu: sem conexão com o serviço local.', true); }
    };
    return { modelo: r.dado?.modelo ?? null, definir };
}

// D688 · Medições reais de tok/s: lê /api/k/modelos/medicoes-reais e indexa por modelo.
// Usado pela lista de modelos (Motor.tsx) para mostrar velocidade medida em uso real ao lado de cada motor.
interface MedicaoReal { modelo: string; valor: number; fonte: string; data: string; tipo: string; tarefa?: string }
export function useMedicoesReais(ativo: boolean) {
    const r = useRota<{ medicoes: MedicaoReal[] }>('modelos/medicoes-reais', ativo ? 30_000 : undefined);
    const mapa = new Map<string, MedicaoReal>();
    if (r.dado?.medicoes) for (const m of r.dado.medicoes) if (!mapa.has(m.modelo)) mapa.set(m.modelo, m); // primeira = mais recente (servidor ordena desc)
    return { mapa, carregando: r.carregando };
}

export function useModo(conversa: string, ativo: boolean) {
    const [modo, setModo] = useState<string>('auto'), [esforco, setEsforco] = useState<string>(''), [vez, setVez] = useState(0), [elegiveis, setElegiveis] = useState<string[] | null>(null);
    useEffect(() => {
        if (!ativo) return;
        let atual = true;
        pega<{ modo: string; esforco_explicito?: string | null; elegiveis?: string[] }>(`modelos/modo${conversa ? `?conversa=${conversa}` : ''}`).then((d) => {
            if (atual) { setModo(d.modo); setEsforco(d.esforco_explicito ?? ''); setElegiveis(d.elegiveis ?? null); }
        }, () => {});
        return () => { atual = false; };
    }, [conversa, ativo, vez]);
    const escolhe = async (novo: string, garante?: () => Promise<string | null>, novoEsforco?: string): Promise<boolean> => {
        const id = conversa || (garante ? await garante() : null);
        if (garante && !id) return false;
        const corpo: Record<string, unknown> = { modo: novo, ...(id ? { conversa: id } : {}) };
        if (novoEsforco !== undefined) corpo.esforco = novoEsforco;
        try {
            const r = await posta('modelos/modo', corpo), d = await r.json().catch(() => ({}));
            if (!r.ok) { avisa(`Não deu: ${d.erro || `erro ${r.status}`}.`, true); return false; }
            setModo(novo); if (novoEsforco !== undefined) setEsforco(novoEsforco);
            setVez((x) => x + 1); avisa(`${d.feito}.`); return true;
        } catch { avisa('Não deu: sem conexão com o serviço local.', true); return false; }
    };
    return { modo, esforco, escolhe, elegiveis };
}

/** Catálogo de assinaturas (GET a/catalogo): o estado de login vem do próprio programa; `bloqueada` = conversa confidencial (D503). */
interface ItemA extends EscolhaA { estado: 'conectado' | 'precisa_entrar' | 'desconhecido'; motivo?: string; bloqueada: boolean; bloqueio?: string }
interface CatalogoA { assinaturas: ItemA[]; nao_suportadas: { id: string; nome: string; motivo: string }[] }
const SELO_A = { conectado: 'conectado', precisa_entrar: 'precisa entrar', desconhecido: 'não sei ainda' };
/** Grupo "Assinaturas" do seletor: um item por assinatura (estado · local ou nuvem). Quem precisa de login ou está bloqueada fica desligada,
 *  com o motivo em uma linha; as não suportadas ficam dobradas no fim, cada uma com o motivo. O app não faz login nem pede senha.
 *  Esforço: aparece só quando a assinatura escolhida suporta (hoje todas as nuvens); muda o parâmetro enviado à fonte. */
function GrupoAssinaturas({ conversa, valor, escolhe, fecha, causa, esforcoAtual, mudaEsforco }: { conversa: string; valor: string | null; escolhe: (a: EscolhaA) => void; fecha?: () => void; causa?: string | null; esforcoAtual?: string; mudaEsforco?: (e: string) => void }) {
    const [c, setC] = useState<CatalogoA | null | 'erro'>(null);
    useEffect(() => { pega<CatalogoA>(`a/catalogo${conversa ? `?conversa=${conversa}` : ''}`).then(setC, () => setC('erro')); }, [conversa]);
    if (c === 'erro') return null; // instância só de leitura (ou ponte antiga): não há conversa por assinatura a oferecer
    const bloqueio = c?.assinaturas.find((x) => x.bloqueada)?.bloqueio;
    return <div className="mt-1 pt-1 border-t border-koema-line/10">
        <p className="px-2 pt-1.5 pb-1 k-label">Assinaturas</p>
        {!c ? <p role="status" className="px-2 py-1.5 text-k-sm text-koema-muted">Lendo as assinaturas…</p> : <>
            {bloqueio && <p role="note" data-bloqueio className="px-2 pb-1.5 text-k-sm text-koema-warn">{bloqueio}{causa ? ` (${causa})` : ''}</p>}
            <div role="radiogroup" aria-label="Assinaturas">
                {c.assinaturas.map((x) => { const desligada = x.bloqueada || x.estado === 'precisa_entrar', linha = x.estado === 'conectado' ? undefined : x.motivo; return (
                    <button key={x.id} role="radio" aria-checked={valor === x.id && !desligada} disabled={desligada} title={x.bloqueada ? x.bloqueio : linha}
                        onClick={() => { fecha?.(); if (valor !== x.id) escolhe({ id: x.id, nome: x.nome, nuvem: x.nuvem }); }} className="w-full text-left flex gap-2.5 px-2 py-1.5 rounded-k-sm text-k-sm hover:bg-koema-line/[0.06] disabled:opacity-50 disabled:hover:bg-transparent">
                        <span className="w-4 shrink-0 pt-0.5 text-koema-accent">{valor === x.id && !desligada && <Check size={14} />}</span>{/* M3: item desligado nunca fica marcado */}
                        <span className="min-w-0 flex-1"><span className="flex items-baseline gap-2.5"><span className="min-w-0 flex-1 break-words text-koema-text font-medium">{x.nome}</span><span className="k-meta whitespace-nowrap">{SELO_A[x.estado]} · {x.nuvem ? 'nuvem' : 'local'}</span></span>
                            {linha && !x.bloqueada && <span className="block k-meta break-words">{linha}</span>}</span>
                    </button>); })}
            </div>
            {c.nao_suportadas.length > 0 && <details className="k-detalhe px-2">
                <summary>{plural(c.nao_suportadas.length, 'programa instalado ainda não conversa por aqui', 'programas instalados ainda não conversam por aqui')}</summary>
                <ul className="pb-1">{c.nao_suportadas.map((x) => <li key={x.id} data-nao-suportada aria-disabled className="py-0.5 text-k-sm">{/* o motivo cabe em UMA linha; o texto inteiro abre no clique */}
                    <details className="k-detalhe"><summary><span className="inline-block align-bottom max-w-[calc(100%-1.5rem)] truncate"><span className="text-koema-text font-medium">{x.nome}</span>: {x.motivo}</span></summary><p className="k-meta break-words pb-1">{x.motivo}</p></details></li>)}</ul>
            </details>}
            {/* Esforço para assinatura escolhida: muda o parâmetro enviado à fonte (reasoning_effort / output_config.effort). "Padrão" não manda nada. */}
            {valor && !bloqueio && !mudaEsforco && <p className="px-2 k-meta">Esta assinatura não declara esforço compatível.</p>}
            {valor && !bloqueio && mudaEsforco && <div role="group" aria-label="Esforço de raciocínio na assinatura" data-esforco-assinatura className="px-2 pt-1 pb-1.5 flex flex-wrap items-center gap-1 text-k-xs text-koema-muted" title="Quanto o modelo raciocina antes de responder. Vale para esta conversa; se a fonte não aceitar, ela recusa o pedido."><span className="mr-1">Esforço</span>
                {ESFORCOS.map(([id, nome]) => <button key={id} aria-pressed={(esforcoAtual ?? '') === id} onClick={() => { if ((esforcoAtual ?? '') !== id) mudaEsforco(id); }} className={`h-6 px-2 rounded-k-sm ${(esforcoAtual ?? '') === id ? 'bg-koema-line/10 text-koema-text font-medium' : 'hover:bg-koema-line/[0.06]'}`}>{nome}</button>)}</div>}
            {/* onde conectar uma conta: o seletor só escolhe; entrar é em Configurações › Modelos (abre o Terminal para o login) */}
            <a href="#/config/contas" onClick={() => fecha?.()} className="block px-2 py-1.5 text-k-sm text-koema-accent hover:underline">Gerenciar contas…</a>
        </>}
    </div>;
}

/** Configurações › Modelos · "Contas e assinaturas": cada conta com o estado que o próprio programa informou (conectado, precisa entrar,
 *  não suportada + motivo) e o caminho para conectar. Nenhuma chave, senha ou token passa por esta tela. */
export function Contas() {
    const r = useRota<CatalogoA>('a/catalogo');
    return <section aria-label="Assinaturas" data-contas>
        <div className="flex items-center gap-3"><h3 className="!text-k-md !font-semibold !tracking-normal text-koema-text flex-1">Assinaturas</h3><button className="k-btn k-btn-sm" onClick={r.denovo}>Atualizar contas</button></div>
        <p className="k-meta mt-0.5">O app não faz login nem pede senha: “Entrar” abre o Terminal com o programa daquela conta, e você entra por lá. Conta nova entra do mesmo jeito.</p>
        {!r.dado ? <p role="status" className="py-3 text-k-sm text-koema-muted">{r.erro ? 'Sem a lista de contas: esta instância é só de verificação ou o serviço local não respondeu.' : 'Lendo as contas…'}</p> : <ul className="mt-1.5">
            {r.dado.assinaturas.map((x) => <li key={x.id} data-conta={x.id} className="k-rowline py-2.5 flex flex-wrap items-center gap-x-4 gap-y-1.5">
                <span className="min-w-0 flex-1 basis-[220px]"><span className="text-koema-text">{x.nome}</span><span className="k-meta ml-2">{x.nuvem ? 'nuvem' : 'local'}</span>
                    {x.estado !== 'conectado' && x.motivo && <span className="block k-meta break-words">{x.motivo}</span>}</span>
                <span className={`text-k-sm ${x.estado === 'conectado' ? 'text-koema-ok' : 'text-koema-warn'}`}>{SELO_A[x.estado]}</span>
                {/* conta local sem estado conhecido depende do motor local, não de login: sem "Conectar" */}
                {(x.estado === 'precisa_entrar' || (x.estado === 'desconhecido' && x.nuvem)) && <button className="k-btn k-btn-sm" onClick={() => void conectar(x.id, x.nome)}>Entrar</button>}
            </li>)}
            {r.dado.nao_suportadas.map((x) => <li key={x.id} data-conta={x.id} className="k-rowline py-2.5 flex flex-wrap items-center gap-x-4 gap-y-1.5">
                <span className="min-w-0 flex-1 basis-[220px]"><span className="text-koema-text">{x.nome}</span><span className="block k-meta break-words">{x.motivo}</span></span>
                <span className="text-k-sm text-koema-muted">não suportada</span>
            </li>)}
            {r.dado.assinaturas.length + r.dado.nao_suportadas.length === 0 && <li className="py-3 text-k-sm text-koema-muted">Nenhum programa de assinatura instalado neste computador. Instalar não é feito pelo app.</li>}
        </ul>}
    </section>;
}

/** Configurações › Contas e chaves (esp. 2 do estudo do OpenBot): três blocos. Assinaturas (entrar = login do próprio programa, no Terminal), Fontes por chave e servidores locais (`Fontes.tsx`) e Motor local.
 *  O cadastro de fontes é existente; a integração com o novo cofre ainda está pendente. */
export function ContasEChaves() {
    const v = useVivo(), ativos = v.motor?.ativos?.filter((a) => a.estado === 'ready') ?? null, q = useQuemResponde();
    // onda30e (item 2 da auditoria onda29d): sem modelo local, a frase diz quem responde de verdade (assinatura ou fonte) em vez de
    // deixar a tela em silêncio sobre isso — "falta" só quando ninguém responde (ver `Falta`, acima).
    const semLocal = !ativos?.length ? (q.assinatura ? `Sem modelo local carregado: responde pela assinatura conectada (${q.assinatura}). Para usar um modelo deste computador, escolha um abaixo.`
        : q.fonte ? `Sem modelo local carregado: responde pela fonte "${q.fonte}". Para usar um modelo deste computador, escolha um abaixo.`
            : 'No ar, sem modelo carregado: ninguém responde ainda. Escolha um modelo abaixo.') : null;
    return <div className="space-y-6">
        <Contas />
        {/* onda de tela 1: o cadastro de fontes permanece disponível, separado da integração pendente com o novo cofre */}
        <Fontes />
        <p className="k-meta !mt-2">Em Conexões (MCP) nada muda: uma conexão continua citando a variável só pelo nome.</p>
        <section aria-label="Motor local" data-motor-local>
            <h3 className="!text-k-md !font-semibold !tracking-normal text-koema-text">Motor local</h3>
            <div className="k-rowline flex flex-wrap items-center gap-x-4 gap-y-1.5 py-2.5">
                <span className="min-w-0 flex-1 basis-[220px] text-k-sm text-koema-text">{!v.motor ? 'Sem resposta do motor local.' : ativos?.length ? `Modelo carregado: ${ativos.map((a) => a.id).join(', ')}.` : semLocal}<span className="block k-meta">Roda neste computador e não usa conta nem chave.</span></span>
                <a className="k-btn k-btn-sm" href="#/config/contas">Abrir Modelos e contas</a>
            </div>
        </section>
    </div>;
}

/** "Falta isto" (esp. 5): o que impede alguma função hoje, uma frase por item e um botão que leva ao ponto exato. Só aponta; quem muda
 *  estado é a tela de destino, com a confirmação dela. "Verificar de novo" só relê: não acorda serviço nem pergunta nada a assinatura. */
export function Falta({ inteira = true }: { inteira?: boolean }) {
    const cat = useRota<CatalogoA>('a/catalogo'), h = useRota<{ escrita: boolean; motivos: string[] }>('h/estado'), v = useVivo(), q = useQuemResponde();
    const itens: [string, string, string, string, string?][] = [];
    if (cat.dado && cat.dado.assinaturas.length > 0 && !cat.dado.assinaturas.some((a) => a.estado === 'conectado')) itens.push(['conta', 'Nenhuma assinatura conectada: a conversa só responde pelo modelo local.', 'Entrar', '#/config/contas']);
    if (h.dado && !h.dado.escrita) itens.push(['escrita', 'A Koema ainda não grava arquivos para você: a pasta de trabalho dela não está pronta.', 'Ver como liberar', '#/config/conversa?ver=escrita', h.dado.motivos.map((m) => m.replace(/\/home\/[^/\s)]+/g, '~')).join(' · ')]);
    // onda29e: só é "falta" quando ninguém responde (nem modelo local, nem assinatura, nem fonte). Com alguém respondendo, a frase correta
    // mora em Modelos e contas ("Motor local", abaixo) e não neste cartão de pendências.
    if (v.motor && !q.modeloLocal && !q.assinatura && !q.fonte) itens.push(['motor', 'Ninguém responde agora: sem modelo local carregado, sem assinatura conectada e sem fonte ligada.', 'Escolher um modelo', '#/config/contas']);
    const [aberto, setAberto] = useState(inteira);
    if (!itens.length) return null;
    // Onda 18c (P2-11): UM componente em todas as telas. Em Modelos e contas vem aberto; nas outras seções, o mesmo cartão fechado (um clique abre).
    return <section aria-label="Falta isto" data-falta className="k-card mb-5 px-4 py-3">
        {/* onda 18e (P2-15): uma linha só no estreito; "Verificar de novo" vira o ícone (com o nome para leitor de tela) e não cai sozinho na linha de baixo */}
        <div className="flex items-center gap-x-2"><h2 className="!text-k-md !font-semibold !tracking-normal text-koema-text flex-1 min-w-0 truncate">Falta isto <span className="text-k-sm font-normal text-koema-muted whitespace-nowrap">· {itens.length} {itens.length === 1 ? 'item' : 'itens'}</span></h2>
            {aberto && <button className="k-btn k-btn-sm k-btn-ghost shrink-0 flex items-center gap-1.5" aria-label="Verificar de novo" title="Verificar de novo" onClick={() => { cat.denovo(); h.denovo(); window.dispatchEvent(new Event('koema-vivo')); }}><RefreshCw size={14} aria-hidden /><span className="hidden sm:inline">Verificar de novo</span></button>}
            <button className="k-btn k-btn-sm k-btn-ghost shrink-0" aria-expanded={aberto} onClick={() => setAberto(!aberto)}>{aberto ? 'Esconder' : 'Ver'}</button></div>
        {aberto && <ul>{itens.map(([id, frase, rotulo, destino, detalhe]) => <li key={id} data-falta-item={id} className="k-rowline flex flex-wrap items-center gap-x-4 gap-y-1.5 py-2 text-k-sm">
            <span className="min-w-0 flex-1 basis-[240px] text-koema-text break-words">{frase}</span><a className="k-btn k-btn-sm" href={destino}>{rotulo}</a>
            {detalhe && <Detalhe className="basis-full"><p className="k-meta break-words">{detalhe}</p></Detalhe>}</li>)}</ul>}
    </section>;
}

/** A lista de modelos. Na tela Motor local: "Usar este" carrega o modelo. No compositor (`compacta`, com `modo`): escolha desta conversa,
 *  com "Automático" em primeiro; escolher um modelo que não está carregado fixa-o e pede a carga (com a confirmação de sempre).
 *  Com `assinaturas`, o grupo "Assinaturas" vem logo depois (e aparece mesmo com o motor local fora do ar). */
export function ListaModelos({ m, compacta, fecha, modo, assinaturas }: { m: ReturnType<typeof useModelos>; compacta?: boolean; fecha?: () => void; modo?: { valor: string; esforco?: string; elegiveis?: string[] | null; escolhe: (m: string, g?: () => Promise<string | null>, e?: string, carga?: () => Promise<boolean>) => void }; assinaturas?: { conversa: string; valor: string | null; esforco?: string; escolhe: (a: EscolhaA) => void; mudaEsforco?: (e: string) => void; causa?: string | null } }) {
    const pad = compacta ? 'px-2 py-1.5' : 'px-4 py-2.5', grupo = assinaturas && <GrupoAssinaturas {...assinaturas} fecha={fecha} esforcoAtual={assinaturas.esforco} mudaEsforco={assinaturas.mudaEsforco} />;
    const partida = usePartida(); // só vale na tela Motor local (sem `modo`); no compositor da conversa não aparece
    // D688 · tok/s medido em uso real: só na tela Motor local (não compacta), ao lado de cada modelo.
    const reais = useMedicoesReais(!compacta);
    if (m.lista == null) return <p role="status" className={`${pad} text-k-sm text-koema-muted`}>Lendo os modelos…</p>;
    if (m.lista === 'erro') return <div><p role="alert" className={`${pad} text-k-sm text-koema-danger`}>Motor local indisponível: ele não respondeu com a lista de modelos.</p>{grupo}</div>;
    // FIX-ELEGIVEL: no compositor só aparece modelo que o servidor aceita fixar (catálogo sem descartados ∩ motor vivo), a mesma fonte da escolha.
    const lista = modo ? m.lista.filter((x) => !modo?.elegiveis || modo.elegiveis.includes(x.id)) : m.lista;
    const modeloEsforco = lista.find(x => modo?.valor === 'auto' ? x.carregado : x.id === modo?.valor);
    const preferencia = ESFORCOS.find(([id]) => id === modo?.esforco)?.[1];
    const suporta = (nivel: string) => !!modeloEsforco?.esforco && Object.hasOwn(modeloEsforco.esforco, nivel);
    return <div>
        {m.motivo && <p role="status" className={`${pad} text-k-sm text-koema-warn`}>{m.motivo}</p>}
        {m.carregando && <p role="status" className={`${pad} text-k-sm text-koema-text`}>Carregando {m.carregando}… {m.seg} s{m.simulado ? ' (ensaio: carga simulada)' : ''}</p>}
        {modo && assinaturas && <p className="px-2 pt-1.5 pb-1 k-label">Neste computador</p>}
        {modo ? <div role="radiogroup" aria-label="Modelo desta conversa" className="max-h-64 overflow-y-auto">
            {[{ id: 'auto', nome: 'Automático', carregado: false }, ...[...lista].sort((a, b) => Number(b.carregado) - Number(a.carregado))].map((x) => <button key={x.id} role="radio" aria-checked={modo.valor === x.id} disabled={x.id !== 'auto' && !x.carregado && (!!m.motivo || !!m.carregando)} title={x.id === 'auto' ? undefined : x.id}
                onClick={() => { fecha?.(); if (modo.valor !== x.id) modo.escolhe(x.id, undefined, undefined, x.id !== 'auto' && !x.carregado ? () => usar(x.id, x.nome || x.id) : undefined); }} className={`w-full text-left flex items-center gap-2.5 ${pad} rounded-k-sm text-k-sm hover:bg-koema-line/[0.06] disabled:opacity-50 disabled:hover:bg-transparent`}>
                <span className="w-4 shrink-0 text-koema-accent">{modo.valor === x.id && <Check size={14} />}</span>
                <span className="min-w-0 flex-1"><span className="block truncate text-koema-text font-medium">{/^simulado-/.test(x.id) ? nomeModelo(x.id) : x.nome || x.id}</span>{x.id === 'auto' && <span className="block k-meta">A Koema escolhe o modelo a cada pedido e diz o motivo sob a resposta.</span>}</span>
                {x.id !== 'auto' && <span className="k-meta whitespace-nowrap">{x.carregado ? 'carregado' : m.carregando === x.id ? 'carregando…' : 'não carregado'}</span>}
            </button>)}
            {/* Esforço para modelo local: muda o parâmetro enviado ao motor (reasoning_effort). "Padrão" não manda nada. */}
            <div role="group" aria-label="Esforço de raciocínio no modelo local" data-esforco-local className="px-2 pt-1 pb-1.5 flex flex-wrap items-center gap-1 text-k-xs text-koema-muted border-t border-koema-line/10 mt-1" title="Preferência desta conversa. Só vai ao modelo se ele declarar suporte."><span className="mr-1">Esforço</span>
                 {ESFORCOS.map(([id, nome]) => <button key={id} aria-pressed={(modo.esforco ?? '') === id} onClick={() => { if ((modo.esforco ?? '') !== id) modo.escolhe(modo.valor || 'auto', undefined, id); }} className={`h-6 px-2 rounded-k-sm ${(modo.esforco ?? '') === id ? 'bg-koema-line/10 text-koema-text font-medium' : 'hover:bg-koema-line/[0.06]'}`}>{nome}</button>)}
                {modo.esforco && !suporta(modo.esforco) && <span role="status" className="basis-full">{preferencia} não se aplica a este modelo.</span>}</div>
        </div> : <ul>
            {[...m.lista].sort((a, b) => Number(b.carregado) - Number(a.carregado)).map((x) => <li key={x.id} aria-current={x.carregado ? 'true' : undefined} className={`k-rowline flex items-center gap-2.5 ${pad} text-k-sm`} title={x.id}>
                <span className="w-4 shrink-0 text-koema-text">{x.carregado && <Check size={14} />}</span>
                <span className={`min-w-0 flex-1 truncate ${x.carregado ? 'text-koema-text font-medium' : 'text-koema-text'}`}>{x.nome || x.id}</span>
                {/* D688 · tok/s medido em uso real: aparece quando há registro para este modelo */}
                {(() => { const r = reais.mapa.get(x.id); return r ? <span className="k-meta whitespace-nowrap" title={`Medido em ${r.data} via ${r.fonte}${r.tarefa ? ` (${r.tarefa})` : ''}`}>{num(r.valor, 1)} tok/s</span> : null; })()}
                {x.carregado ? <span className="k-meta whitespace-nowrap">em uso</span> : m.carregando === x.id ? <span className="k-meta whitespace-nowrap">carregando…</span>
                    : <button className="k-btn k-btn-sm" disabled={!!m.motivo || !!m.carregando} onClick={() => { fecha?.(); void usar(x.id, x.nome || x.id); }}>Usar este</button>}
                {/* onda30e: desligado por padrão; ligar não carrega nada agora, só grava o que sobe sozinho na próxima vez que o app abrir */}
                <label className="flex items-center gap-1.5 k-meta whitespace-nowrap" title="Desligado por padrão. Ligado, este é o modelo que o app tenta carregar sozinho assim que abre — sem pedir nada a você.">
                    <input type="checkbox" checked={partida.modelo === x.id} onChange={() => void partida.definir(partida.modelo === x.id ? null : x.id)} />
                    Carregar quando o app abrir
                </label>
            </li>)}
        </ul>}
        {grupo}
    </div>;
}
