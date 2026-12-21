import { garantePortatil } from './koema/portatil';
import { RuntimeArea } from './RuntimeArea';
import BuscaComOrigem from './BuscaComOrigem';
import Presenca from './koema/Presenca';
import VozArquivo, { type EstadoVozArquivo } from './VozArquivo';
import { anexaTranscricao } from './vozArquivoRevisao.mjs';
import FalhaResposta from './FalhaResposta';
import { OuvirResposta } from './Voz';
import { estadoConversa } from './koema/estado';
// Conversa com a Koema, rodando no harness da ponte (rodada 6): o turno acontece no servidor, com registro em disco.
// Direção: para o Fábio conversando; a única ação da tela é escrever a próxima mensagem (ou responder o cartão que espera ele).
// Em destaque fica a resposta; tudo o que é técnico (ferramentas, arquivos, medidas) vem dobrado em uma linha.
// Variação 2 · movimento 1 · densidade 5. Nada aqui decide resultado: falha, recusa e negativa vêm do registro do servidor.
import { useAmbiente } from './Ambiente';
import { useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { api } from './janela';
import { ArrowUp, Square, Wrench, ChevronRight, ChevronLeft, Laptop, ShieldCheck, Copy, Plus, RotateCcw, X, ChevronDown, Paperclip, PenLine, ListChecks, Check, Cloud, Lock, Unlock, Image as Figura, GitBranch, Mic } from 'lucide-react';
import { useVivo, num, espera, pega, casa, bytes, hora, ha, rotuloFerramenta, semNomeTecnico, pedidoPredador, manda as mandaApi, erroLegivel, useRota, semCaminho, origemDaJanela, abrePedido, nomeModelo } from './api';
import { useModelos, useModo, ListaModelos, usar } from './Modelo';
import type { Motor } from './api';
import AberturaFaixa from './AberturaFaixa';
import Entrega from './Entrega';
import RevisaoEvidencia from './RevisaoEvidencia';
import MemoriaVista from './MemoriaVista';
import { TarefaDaConversa } from './Tarefas';
import { PaineisDeMods } from './Mods';
import { barraDeMod, useModsAtivos } from './modsApoio';
import { Chip, Md, Ponto, Falado, avisa, confirma, useEsc, HtmlSeguro } from './kit';
import { PublicarArtefato } from './criar/PublicarArtefato';
import { htmlDe } from './criar/publicarHtml';
import { loja, useLoja, enviar, para, guiaItem, tiraDaFila, retoma, enfileiraA, tiraDaFilaA, retomaA, proximaA, anexa, tiraAnexo, comAnexos, refaz, semAnexos, nomesAnexos, mudaModo, ligaControle, desligaControle, relerConversa, mudaPlanejar, respondeAprovacao, respondePergunta, desfazTurno,
    decidePlano, encerraPlano, comentaPlano, marcaTarefa, reinicia, compacta, cancelaNestaSessao, enviaCandidato, mostraVersao, sessaoGarantida, enviarAssinatura, responderCom, escolheAssinatura, conferindoAssinatura, respondeLocal, causaDaMarca, recusaDaImagem, repoeAnexos, ramifica, novaConversa, trocaModelo, modeloPendente, avisoModeloPendente } from './conversas';
import type { No, NoTurno, Chamada, Aprovacao, Pergunta, LinhaUso, Turno, Plano, Proj, Contexto, EstadoH, TurnoA, AcaoAviso } from './conversas';
import { mandaObjetivo, encerraObjetivo } from './conversas';
import { usePrefs } from './prefs';
// onda 19b (seção 11): terminal acoplado, diferença em duas vistas, aceitar/rejeitar por arquivo e diff da sessão
import { ComTerminal, BotaoTerminal, abreTerminal } from './sec11/acoplado';
import { VistaDiferenca, ChaveVista, DecideArquivo, DiferencaDaSessao } from './sec11/Diferenca';
import { GrupoFontes, useFonte, escolheFonte, fonteDe, estadoFonte, erroDaFonte, invalidaFonte, nomeEsforco, ESFORCOS } from './Fontes';
import type { FonteL } from './Fontes';

// Onda 29c (defeito 2) · GET modelos/automatico?conversa=: a MESMA regra do servidor que decide quem responde sem modelo local
// (servidor/modelos/automatico.mjs), usada também pelo montador de automações por conversa. A tela só CONSULTA; quem decide é o servidor.
interface AutoResp { tipo: 'fonte' | 'assinatura' | 'erro'; motivo?: string; fonte?: FonteL; assinatura?: { id: string; nome: string; nuvem: boolean } }

// na linha da árvore o código de conferência do conteúdo não aparece (fica no dado bruto, um clique abaixo)
const argsCurto = (a: unknown) => (a && typeof a === 'object' ? Object.entries(a).map(([k, v]) => `${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`).join(' · ') : String(a ?? '')).replace(/ · sha256 [a-f0-9]{64}/g, '');
// na linha (sem abrir nada) vai só o que a pessoa reconhece: o arquivo, a busca, o texto. Nome de campo e conteúdo ficam na dobra.
const alvoCurto = (a: unknown) => (a && typeof a === 'object' ? Object.entries(a).filter(([k, v]) => typeof v === 'string' && k !== 'conteudo').map(([, v]) => casa(v as string)).join(' · ') : '');
const dur = (ms?: number | null) => (ms == null ? '' : ms < 1000 ? `${ms} ms` : `${num(ms / 1000, 1)} s`);
/** Nome do modelo em janela estreita: sem pasta/organização, sem .gguf e sem o sufixo de quantização (o nome inteiro fica no título). */
const modeloCurto = (id: string) => id.split("/").pop()!.replace(/\.gguf$/i, "").replace(/[-_.](i?q\d[\w]*|bf16|fp?16|int\d)$/i, "");
const tempo = (ms: number) => (ms >= 3600e3 ? `${num(ms / 3600e3)} h` : ms >= 60e3 ? `${num(ms / 60e3)} ${ms >= 120e3 ? 'minutos' : 'minuto'}` : `${num(ms / 1e3)} segundos`);
const acao = 'h-7 px-1.5 inline-flex items-center gap-1.5 rounded-k-sm hover:bg-koema-line/[0.07] hover:text-koema-text';
function useAgora(cadaMs: number) { const [t, setT] = useState(() => Date.now()); useEffect(() => { const i = window.setInterval(() => setT(Date.now()), cadaMs); return () => window.clearInterval(i); }, [cadaMs]); return t; }

// ── Linha do tempo em árvore: um nó por chamada, aninhado como o servidor registrou. Vermelho só em falha e recusa.
const ESTADO_NO: Record<string, string> = { negada: 'negada por você', pulada: 'pulada: não rodou', interrompida: 'interrompida · resultado desconhecido' };
function NoLinha({ n, h, falho }: { n: No; h: Proj; falho: string | null }) {
    const c: Chamada | undefined = h.chamadas.find((x) => x.turno === n.turno && x.call_id === n.id), ruim = n.resultado === 'falha' || n.resultado === 'recusada';
    const fora = h.aprovacoes.find((a) => a.turno === n.turno && a.call_id === n.id)?.fora_do_plano, linhas = (c?.resumo || n.motivo || '').split('\n').filter(Boolean);
    return (
        <details className={`group/p ${falho === n.id ? 'border-l-2 border-koema-danger pl-2 -ml-2.5' : ''}`}>
            <summary className={`flex items-center gap-2 cursor-pointer list-none text-k-sm py-0.5 ${ruim ? 'text-koema-danger' : n.resultado === 'pulada' ? 'text-koema-faint' : 'text-koema-muted'}`}>
                <Wrench size={14} className={`shrink-0 ${ruim ? '' : 'text-koema-faint'}`} />
                <span className="font-medium shrink-0">{rotuloFerramenta(n.nome)}</span>
                {alvoCurto(c?.args) && <><span className="text-koema-faint">·</span><span className="truncate min-w-0 flex-1">{alvoCurto(c?.args)}</span></>}
                <span className="ml-auto flex items-center gap-2 shrink-0">
                    {fora && <Chip tom="ambar">fora do plano</Chip>}
                    {/* núcleo 2: comando que rodou em processo isolado diz isso na própria linha; árvore do app movida vira aviso vermelho */}
                    {n.nome === 'rodar_comando' && n.resultado !== 'recusada' && n.resultado !== 'rodando' && c?.resumo?.startsWith('rodou em caixa') && <span data-caixa title="Processo isolado: sem rede e sem a sua casa; grava só nas pastas permitidas; guardas do app e pasta .git somente leitura"><Chip tom={c.resumo.includes('ATENÇÃO') ? 'vermelho' : 'neutro'}>{c.resumo.includes('ATENÇÃO') ? 'caixa de areia · árvore do app mudou de lugar' : 'rodou em caixa de areia'}</Chip></span>}
                    {n.nome === 'rodar_comando' && c?.resumo?.includes('criou repositório') && <Chip tom="ambar">criou repositório novo</Chip>}
                    {n.falhas_abaixo > 0 && <Chip tom="vermelho" ponto>{n.falhas_abaixo} falha{n.falhas_abaixo > 1 ? 's' : ''} abaixo</Chip>}
                    {n.resultado === 'rodando' ? <><Ponto tom="azul" vivo /><span className="k-meta">{h.status === 'waiting_approval' ? 'esperando você' : 'rodando'}</span></>
                        : n.resultado === 'falha' ? <Chip tom="vermelho" ponto>falhou · não devolveu dado</Chip> : n.resultado === 'recusada' ? <Chip tom="vermelho" ponto>recusada pelo servidor</Chip>
                            : n.resultado !== 'ok' ? <span className="k-meta">{c?.desfecho_confirmado ? 'interrompida' : c?.por === 'prazo' ? 'negada por prazo' : ESTADO_NO[n.resultado]}</span> : <span className="k-meta hidden sm:inline truncate max-w-[220px]">{linhas[0]}</span>}
                    {n.resultado !== 'rodando' && <span className="k-meta">{dur(n.ms)}{n.tokens != null ? ` · ${num(n.tokens)} tok` : ''}{n.custo != null ? ` · $${num(n.custo, 2)}` : ''}</span>}
                </span>
            </summary>
            <div className="ml-6 mt-1 mb-2 space-y-2">
                <p className="text-k-sm text-koema-muted break-words"><span className="k-label mr-2">Pediu</span>{argsCurto(c?.args) || 'sem argumentos'}</p>
                {n.nome && <p className="text-k-xs text-koema-muted break-all">nome técnico da ferramenta: <span className="font-mono">{n.nome}</span></p>}
                {c && <p className="k-meta break-all">ID da chamada · {c.call_id}</p>}
                {n.resultado !== 'rodando' && <div>
                    <p className="k-label mb-1">{n.resultado === 'ok' ? 'Devolveu' : n.resultado === 'interrompida' ? 'Interrupção' : ruim ? 'Não devolveu dado' : 'Não rodou'}</p>
                    {linhas.length ? <ul className={`space-y-0.5 text-k-sm ${ruim ? 'text-koema-danger' : 'text-koema-text'}`}>{linhas.map((l, i) => <li key={i} className="break-words pl-3 border-l-2 border-koema-line/15">{l}</li>)}</ul> : <p className="text-k-sm text-koema-muted">nada</p>}
                </div>}
                {c?.saida != null && <details className="group/j">
                    <summary className="cursor-pointer list-none inline-flex items-center gap-1 min-h-[28px] text-k-xs font-medium text-koema-accent"><ChevronRight size={12} className="transition-transform group-open/j:rotate-90" />Ver dado bruto (JSON)</summary>
                    <pre className="k-term mt-1 px-3 py-2 whitespace-pre-wrap break-words max-h-56 overflow-y-auto">{`argumentos: ${JSON.stringify(c.args ?? {})}\nresultado: ${c.saida}`}</pre>
                </details>}
                {n.filhos.length > 0 && <div className="pl-3 border-l border-koema-line/15 space-y-1">{n.filhos.map((f) => <NoLinha key={f.id} n={f} h={h} falho={falho} />)}</div>}
            </div>
        </details>);
}

/** Rodada 10B (A9): um arquivo que o turno gravou. O nome é um botão que abre, ali mesmo, a diferença contra a versão de antes do turno. */
interface Diferenca { estado: string; linhas: { t: ' ' | '-' | '+' | '…'; s: string }[]; mais: number; menos: number; cortado: boolean }
function ArquivoDoTurno({ turno, a, nome, naoVoltou, pode }: { turno: number; a: Turno['arquivos'][number] & { decisao?: string }; nome: string; naoVoltou?: string; pode: boolean }) {
    const [d, setD] = useState<Diferenca | string | null>(null), [aberto, setAberto] = useState(false);
    const abre = () => {
        setAberto(!aberto);
        if (!aberto) pega<Diferenca>(`h/diferenca?id=${loja.id}&turno=${turno}&caminho=${encodeURIComponent(a.caminho)}`).then(setD, (e) => setD(`Não deu para abrir a diferença: ${e instanceof Error ? e.message : 'falha'}.`));
    };
    return <li>
        <div className="flex flex-wrap items-baseline gap-x-2">
            <button type="button" className="font-mono text-k-xs text-koema-text break-all text-left underline decoration-dotted underline-offset-2 hover:text-koema-accent" aria-expanded={aberto} title="Ver o que mudou neste arquivo" onClick={abre}>{nome}</button>
            <span className="k-meta">{a.existia ? `substituído · ${bytes(a.bytes_antes)} → ${bytes(a.bytes_depois)}` : `criado · ${bytes(a.bytes_depois)}`}{naoVoltou ? ` · ${naoVoltou}` : ''}</span>
            {/* onda 19b: aceitar ou rejeitar só este arquivo (o "Desfazer turno" continua valendo para todos) */}
            <span className="ml-auto"><DecideArquivo sessao={loja.id} turno={turno} caminho={a.caminho} nome={nome} decisao={a.decisao} pode={pode} /></span>
        </div>
        {aberto && <div className="mt-1.5 mb-1 rounded border border-koema-line/15" role="region" aria-label={`Diferença de ${nome}`}>
            {d === null ? <p className="k-meta px-2.5 py-1.5">Abrindo…</p> : typeof d === 'string' ? <p role="alert" className="px-2.5 py-1.5 text-k-xs text-koema-danger">{d}</p> : <>
                <p className="k-meta px-2.5 py-1.5 border-b border-koema-line/15 flex flex-wrap items-center gap-x-2 gap-y-1"><span className="min-w-0 flex-1 basis-[180px]">{d.mais} linha{d.mais === 1 ? '' : 's'} a mais, {d.menos} a menos · {d.estado}{d.cortado ? ' · arquivo grande: saiu tudo o que saiu e depois tudo o que entrou, sem alinhar' : ''}</span>{d.linhas.length > 0 && <ChaveVista />}</p>
                <VistaDiferenca d={d} />
            </>}
        </div>}
    </li>;
}

function EsperaModelo({ carga }: { carga: NonNullable<Turno['carga']> }) {
    const agora = useAgora(1000);
    return <p className="k-meta"><span role="status">Carregando {carga.modelo}</span> · {Math.max(0, Math.floor((agora - carga.desde) / 1000))} s</p>;
}

/** Um turno: a linha do tempo dobrada ("Concluído em N s · usou X ferramentas"), a resposta, os arquivos alterados e as ações. */
function Resposta({ t, no, h, ctx, ultima, versoes, cadeia }: { t: Turno; no?: NoTurno; h: Proj; ctx: Contexto | null; ultima: boolean; versoes: number[]; cadeia: number[] }) {
    // o que a ponte guardou desta resposta: o modelo que o motor devolveu e o raciocínio; conversa trazida de antes do harness não tem medida nem árvore
    const meus = loja.extras?.respostas.filter((x) => x.turno === t.turno) || [], modelo = meus.filter((x) => x.modelo).at(-1)?.modelo, pensou = meus.map((x) => x.pensou).filter(Boolean).join('\n\n').trim();
    const importado = t.turno <= (loja.extras?.importada?.turnos ?? 0), iv = versoes.indexOf(t.turno), por = loja.porFonte[t.turno];
    const etapas = usePrefs().mostrarEtapasAgente;
    // Automático: a linha "modelo · regra: motivo" vem pronta do servidor; na tela o código da regra (R0 a R4) fica na dica, o resto como veio
    const escolha = loja.extras?.modelos?.find((x) => x.turno === t.turno), carregado = useVivo().motor?.ativos?.[0]?.id;
    const vivo = t.estado === 'rodando', textos = h.mensagens.filter((m) => m.turno === t.turno && m.papel === 'assistant' && m.texto);
    const fim = vivo && ultima && loja.parcial ? loja.parcial : !vivo || !ultima ? textos.at(-1)?.texto : undefined, antes = textos.slice(0, fim && !loja.parcial ? -1 : undefined);
    const r = no?.por_resultado || {}, falhas = no?.falhas_abaixo || 0, usos = t.usos ?? 0, raiz = loja.estado?.raiz || '';
    const temChamadasOuNos = t.chamadas > 0 || !!no?.filhos.length;
    const passivo = (m: NonNullable<Turno['mods']>[number]) => m.acao === 'avisar' || m.acao === 'registrar';
    const passivos = t.mods?.filter(passivo) ?? [], intervencoes = t.mods?.filter(m => !passivo(m)) ?? [];
    const propos = h.chamadas.some((c) => c.turno === t.turno && c.nome === 'propor_plano' && c.ok);
    const naCaixa = h.chamadas.filter((c) => c.turno === t.turno && c.nome === 'rodar_comando' && c.resumo?.startsWith('rodou em caixa')).length; // núcleo 2: à vista sem abrir a dobra
    const venceu = h.chamadas.filter((c) => c.turno === t.turno && c.por === 'prazo').length, negadas = (r.negada || 0) - venceu, auto = loja.semCartao[t.turno] || [], regra = loja.regrasDaqui.find((x) => x.turno === t.turno);
    // aviso de contexto sem turno (compactar pedido na tela) fica sob a resposta que estava na tela quando foi pedido
    const turnoDe = (a: { turno: number | null; em?: number }) => a.turno ?? h.turnos.filter((x) => x.inicio <= (a.em ?? 0)).at(-1)?.turno, avisos = ctx?.avisos.filter((a) => turnoDe(a) === t.turno) || [];
    const outros = [venceu && `${venceu} venceu sem resposta`, negadas > 0 && `${negadas} negada${negadas > 1 ? 's' : ''}`, r.pulada && `${r.pulada} pulada${r.pulada > 1 ? 's' : ''}`, r.interrompida && `${r.interrompida} interrompida${r.interrompida > 1 ? 's' : ''}`].filter(Boolean);
    return (
        <article>
            <div className="mb-2"><Presenca estado={vivo && ultima ? estadoConversa(h, loja.pensando, h.chamadas.some(c => c.turno === t.turno && c.ok == null && !c.situacao)) : 'silencio'} legenda /></div>
            {/* onda 18d (P0-1): "Mostrar etapas do agente" desligado = a lista de passos não abre sozinha enquanto trabalha (falha ainda abre) */}
            {(temChamadasOuNos || antes.length > 0 || (vivo && loja.pensando) || pensou) && <details open={(vivo && etapas) || falhas > 0} data-etapas={etapas ? 'abertas' : 'fechadas'} className="group/t mb-2">
                <summary className="flex flex-wrap items-center gap-x-2 gap-y-1 cursor-pointer list-none text-k-sm text-koema-muted pb-2 border-b border-koema-line/10">
                    {vivo ? <><Ponto tom="azul" vivo /><span>{h.status === 'waiting_approval' ? 'Esperando a sua resposta…' : 'Trabalhando…'}</span></> : <span>{t.estado === 'completed' ? 'Concluído' : 'Interrompido'} em {num(((t.fim ?? t.inicio) - t.inicio) / 1000, 1)} s</span>}
                    {usos > 0 && <span className="text-koema-faint">· usou {usos} ferramenta{usos > 1 ? 's' : ''}</span>}
                    {naCaixa > 0 && <span data-caixa-turno className="text-koema-text" title="Processo isolado: sem rede e sem a sua casa; grava só nas pastas permitidas; guardas do app e pasta .git somente leitura">· {naCaixa === 1 ? 'rodou em caixa de areia' : `${naCaixa} comandos rodaram em caixa de areia`}</span>}
                    {!vivo && pensou && <span className="text-koema-faint">· pensou</span>}
                    {falhas > 0 && <Chip tom="vermelho" ponto>{falhas} falha{falhas > 1 ? 's' : ''}</Chip>}
                    {outros.length > 0 && <span className="text-koema-faint">· {outros.join(' · ')}</span>}
                    <ChevronRight size={14} className="text-koema-faint transition-transform group-open/t:rotate-90" />
                </summary>
                <div className="pt-2 space-y-1">
                    {vivo && loja.pensando && <p className="text-k-sm text-koema-faint whitespace-pre-wrap">{loja.pensando.trim().slice(-400)}</p>}
                    {!vivo && pensou && <div><p className="k-label mb-1">Pensou</p><p className="text-k-sm text-koema-muted whitespace-pre-wrap break-words max-h-56 overflow-y-auto">{pensou}</p></div>}
                    {antes.map((m) => <p key={m.seq} className="text-k-sm text-koema-muted">{m.texto}</p>)}
                    {t.chamadas > 0 && <p className="k-meta">{t.chamadas} tentativa{t.chamadas > 1 ? 's' : ''} de chamada</p>}
                    {no?.filhos.map((f) => <NoLinha key={f.id} n={f} h={h} falho={no.no_falha} />)}
                </div>
            </details>}
            {t.rotaPrivada && <p role="status" className="k-meta">{t.rotaPrivada.motivo}</p>}
            {fim ? <Md className="text-k-md">{fim}</Md> : vivo && t.carga?.estado === 'starting' ? <EsperaModelo carga={t.carga} /> : vivo && !temChamadasOuNos ? <span className="k-meta">Pensando…</span> : null}
            {/* TIME-PORTATIL 1.1.4 (7.1): falta de capacidade vira caminho, nunca recusa */}
            {!vivo && loja.avisoCapacidade[t.turno] && <div className="flex gap-2 mt-2 flex-wrap">
                {(loja.avisoCapacidade[t.turno].acoes || (loja.avisoCapacidade[t.turno].tipo === 'R2' ? [{ tipo: 'tentar_de_novo' }] : [{ tipo: 'configurar_motor' }]) as AcaoAviso[]).map((ac, k) => {
                    const pedido = h.mensagens.find((m) => m.turno === t.turno && m.papel === 'user')?.texto;
                    if (ac.tipo === 'tentar_de_novo') return <button key={k} type="button" className="k-btn k-btn-sm" onClick={() => { if (pedido) void enviar(pedido); }}>Tentar de novo</button>;
                    if (ac.tipo === 'responder_com') return <button key={k} type="button" className="k-btn k-btn-sm" onClick={() => { if (pedido && loja.id && ac.fonte && ac.modelo) void responderCom(loja.id, pedido, ac.fonte, ac.modelo).catch(() => {}); }}>Responder com {ac.modelo || ac.nome}</button>;
                    if (ac.tipo === 'rota' && ac.rota) return <a key={k} className="k-btn k-btn-sm" href={ac.rota}>{ac.rotulo || 'Abrir o que falta'}</a>;
                    return <a key={k} className="k-btn k-btn-sm" href="#/config/motor">Configurar motor</a>;
                })}
            </div>}
            {/* D1034: tempo medido do turno, igual para modelo local e assinatura */}
            {!vivo && t.tempo && t.fim && <p className="k-meta mt-1" aria-label="Tempo do turno">
                {`1ª resposta em ${num((t.tempo.primeira_ms ?? 0) / 1000, 1)} s · ${t.tempo.passos} ${t.tempo.passos === 1 ? 'passo' : 'passos'}${!t.tempo.tokens ? ' · a fonte não informou tokens' : t.tempo.gera_ms ? ` · ${t.tempo.tokens} tokens a ${num(t.tempo.tokens / (t.tempo.gera_ms / 1000), 1)} tok/s` : t.tempo.ms ? ` · ${t.tempo.tokens} tokens a ${num(t.tempo.tokens / (t.tempo.ms / 1000), 1)} tok/s (resposta inteira de uma vez; conta a espera)` : ` · ${t.tempo.tokens} tokens`} · total ${num((t.fim - t.inicio) / 1000, 1)} s`}</p>}
            {t.recibo_local?.versao === 1 && <details className="k-meta mt-2">
                <summary>Tempos do turno local</summary>
                <dl><dt>Espera de carga</dt><dd>{dur(t.recibo_local.espera_ms) || 'Sem medição'}</dd>
                    <dt>Primeiro pedido ao motor</dt><dd>{dur(t.recibo_local.pedido_ms) || 'Não enviado'}</dd>
                    <dt>Tempo total do turno</dt><dd>{dur(t.recibo_local.total_ms)}</dd>
                    {t.recibo_local.cabecalhos_ms !== undefined && <><dt>Cabeçalhos do primeiro pedido</dt><dd>{dur(t.recibo_local.cabecalhos_ms) || 'Sem medição'}</dd></>}
                    {t.recibo_local.primeira_atividade && <><dt>Primeira atividade observada</dt><dd>{dur(t.recibo_local.primeira_atividade.ms)} · passo {t.recibo_local.primeira_atividade.passo}, tentativa {t.recibo_local.primeira_atividade.tentativa}</dd></>}
                    {t.recibo_local.primeiro_texto !== undefined && <><dt>Primeiro texto recebido</dt><dd>{t.recibo_local.primeiro_texto ? <>{dur(t.recibo_local.primeiro_texto.ms)} · passo {t.recibo_local.primeiro_texto.passo}, tentativa {t.recibo_local.primeiro_texto.tentativa}</> : 'Não observado'}</dd></>}
                    {t.recibo_local.fim_fluxo && <><dt>Fluxo do primeiro pedido</dt><dd>{dur(t.recibo_local.fim_fluxo.ms) || { completo: 'Completo', incompleto: 'Fim não confirmado', erro: 'Erro no fluxo', interrompido: 'Interrompido' }[t.recibo_local.fim_fluxo.estado]}</dd></>}
                </dl>
            </details>}
            {t.estado === 'error' && <FalhaResposta erro={t.erro} falha={t.falha}
                compactar={h.status === 'idle' ? () => { void compacta(); } : undefined}
                nova={() => { if (novaConversa()) window.location.hash = '#/conversa'; }} />}
            {!!t.leiturasRetidas && <p data-leituras-retidas className="mt-2 text-k-xs text-koema-muted">Uma leitura reservada ficou somente neste computador. O modelo externo não recebeu esse conteúdo; o histórico local permanece inteiro.</p>}
            {t.contextoPreventivo && <p data-contexto-preventivo className="mt-2 text-k-xs text-koema-muted">Contexto reorganizado pelo orçamento preventivo do harness, sem depender da medição do modelo. Objetivo e referências de retomada foram mantidos; o histórico original não foi apagado.</p>}
            {!!t.recuperacoesContexto && <p data-recuperacao-contexto className="mt-1 text-k-xs text-koema-muted">O modelo recusou o tamanho do contexto. O harness reduziu o pedido antes de tentar novamente, sem repetir ferramentas já executadas.</p>}
            {!!t.tentativasModelo && <p className="mt-1 text-k-xs text-koema-muted">O harness tentou recuperar a conexão com o modelo sem reenviar ações.</p>}
            {t.estado === 'interrupted' && <p className="mt-2 text-k-sm text-koema-muted">Interrompida por você.</p>}
            {t.estado === 'steered' && <p className="mt-2 text-k-sm text-koema-muted">Interrompida para seguir a sua mensagem seguinte.</p>}
            {propos && !fim && <p className="text-k-sm text-koema-muted">Propôs um plano para você revisar.</p>}
            {t.estado === 'completed' && !fim && !propos && !importado && <div role="alert" className="mt-2">
                <p className="text-k-sm text-koema-danger">O modelo terminou sem devolver resposta{t.vazio && t.vazio.tentativa > 1 ? ', mesmo depois de uma nova tentativa automática' : ''}. Tente reformular.</p>
                {t.vazio && <details data-tecnico className="k-detalhe mt-1"><summary>Detalhe técnico</summary><p className="k-meta break-words">Motivo medido: {t.vazio.causa}. Tentativas: {t.vazio.tentativa}{t.vazio.tokens != null ? ` · tokens gerados: ${num(t.vazio.tokens)}` : ''}{t.vazio.fim ? ` · parada informada pelo motor: ${t.vazio.fim}` : ''}.</p></details>}
            </div>}
            {/* Arquivos alterados: o que este turno gravou, e o caminho de volta. Pendência e proposta de memória não voltam pelo Desfazer. */}
            {(t.arquivos.length > 0 || t.nao_desfaz.length > 0) && <section aria-label="Arquivos alterados neste turno" className="k-card mt-3 px-3.5 py-2.5">
                <p className="flex flex-wrap items-center gap-2"><span className="k-label">{t.arquivos.length ? `${t.arquivos.length} arquivo${t.arquivos.length > 1 ? 's' : ''} alterado${t.arquivos.length > 1 ? 's' : ''}` : t.nao_desfaz.some((x) => x.tipo === 'caixa') ? 'Comando rodado: o que ele gravou não fica listado aqui' : 'Sem arquivo alterado'}</span>
                    {t.desfeito ? <span className="k-meta ml-auto">{t.nao_voltou?.length ? `desfeito em parte: ${t.nao_voltou.length} de ${t.arquivos.length} não voltou` : 'turno desfeito: os arquivos voltaram'}</span> : t.arquivos.length > 0 && !vivo && h.status === 'idle' && <button className="k-btn k-btn-sm ml-auto" title="Mostra antes o que volta e o que não volta" onClick={() => void desfazTurno(t.turno)}>Desfazer turno</button>}
                    {t.arquivos.length > 0 && <span className={t.desfeito || (!vivo && h.status === 'idle') ? '' : 'ml-auto'}><DiferencaDaSessao sessao={loja.id} raiz={raiz} /></span>}</p>
                <ul className="mt-1.5 space-y-1 text-k-sm">
                    {t.arquivos.map((a) => <ArquivoDoTurno key={a.caminho} turno={t.turno} a={a} pode={!t.desfeito && !vivo && h.status === 'idle'} nome={raiz && a.caminho.startsWith(raiz) ? a.caminho.slice(raiz.length + 1) : casa(a.caminho)} naoVoltou={t.nao_voltou?.find((x) => x.caminho === a.caminho)?.motivo} />)}
                    {t.nao_desfaz.map((x, i) => {
                    // Item 10B C: ação de terminal vira link direto à sessão tmux aberta/enviada
                    const sessaoTerminal = x.tipo === 'terminal' ? x.texto.match(/\bkapp-[a-z0-9-]+\b/)?.[0] : null;
                    return <li key={i} className="text-koema-muted break-words">{x.tipo === 'pendencia' ? 'Pendência criada no quadro' : x.tipo === 'terminal' ? 'Enviado a terminal' : x.tipo === 'caixa' ? 'Comando na caixa de areia' : 'Proposta de memória enviada'}: {sessaoTerminal ? <a className="underline text-koema-accent" href={`#/terminal/${encodeURIComponent(sessaoTerminal)}`} title="Abre este terminal ao lado da conversa (Ctrl+clique abre em tela cheia)"
                        onClick={(ev) => { if (ev.ctrlKey || ev.metaKey || ev.shiftKey) return; ev.preventDefault(); abreTerminal(sessaoTerminal); }}>{x.texto}</a> : x.texto} <span className="k-meta">· não volta pelo Desfazer</span></li>;
                })}
                </ul>
            </section>}
            {regra && (regra.estado === 'aguardando' || regra.estado === 'vigente' ? <p className="mt-2 text-k-sm text-koema-text">Regra “Sempre” criada neste turno: {regra.estado === 'aguardando' ? `começa a valer às ${hora(regra.vale_de)}` : `vale desde as ${hora(regra.vale_de)}`}. Para revogar: <a className="underline" href="#/config/regras">Configurações › Regras</a>.</p>
                : <p className="mt-2 text-k-sm text-koema-muted">Regra “Sempre” criada neste turno: {regra.estado === 'revogada' ? 'revogada por você' : regra.estado === 'vencida' ? 'já venceu' : 'não vale mais'}. <a className="underline" href="#/config/regras">Ver em Configurações › Regras</a>.</p>)}
            {intervencoes.length > 0 && <div data-mods-turno className="mt-2 text-k-sm break-words">
                {intervencoes.map((m, i) => <p key={i} className={m.acao === 'bloquear' ? 'text-koema-danger' : 'text-koema-text'}>{m.mod} {{ bloquear: 'bloqueou uma chamada', confirmar: 'pediu a sua confirmação', exigir_cartao: 'exigiu cartão' }[m.acao] ?? m.acao}{m.texto && ` · ${m.texto}`}</p>)}
                <a className="underline" href="#/config/mods">Configurações › Mods</a>
            </div>}
            {passivos.length > 0 && <details className="k-detalhe mt-2">
                <summary>Detalhes do turno</summary>
                <ul className="text-k-sm text-koema-muted break-words">{passivos.map((m, i) => <li key={i}>{m.mod} · fase {m.quando} · ação {m.acao}{m.texto && ` · ${m.texto}`}</li>)}</ul>
                <a className="text-k-sm underline" href="#/config/mods">Configurações › Mods</a>
            </details>}
            {auto.includes('regra') && <p className="mt-2 text-k-sm text-koema-text">Gravou sem pedir o cartão: passou por uma regra “Sempre”. <a className="underline" href="#/config/regras">Ver as regras</a>.</p>}
            {auto.includes('controle_total') && <p data-sem-cartao="controle" className="mt-2 text-k-sm text-koema-text">Passou sem cartão: o Controle total estava ligado nesta conversa ({auto.filter((x) => x === 'controle_total').length} {auto.filter((x) => x === 'controle_total').length === 1 ? 'ação' : 'ações'} neste turno).</p>}
            {auto.some((x) => x !== 'regra' && x !== 'regra_criada' && x !== 'controle_total') && <p className="mt-2 text-k-sm text-koema-muted">Passou sem cartão: você respondeu “Nesta sessão” a um pedido igual nesta conversa.</p>}
            {avisos.length > 0 && <details className="k-detalhe mt-2"><summary>{avisos.every((a) => a.pela_tela) ? `Você pediu para compactar${avisos[0].em ? ` às ${hora(avisos[0].em)}` : ''}: o começo da conversa virou resumo.` : 'Resumi o começo da conversa para caber no contexto.'} Nada foi apagado.</summary>{avisos.map((a) => <p key={a.seq} className="k-meta">{a.texto}</p>)}</details>}
            {/* Sugestão de troca: o servidor não carrega modelo sozinho; o botão pede a carga, com a confirmação de sempre. Some quando o modelo sugerido já está carregado. */}
            {ultima && escolha?.sugestao && escolha.sugestao.modelo !== carregado && <section aria-label="Sugestão de troca de modelo" className="k-card mt-3 px-3.5 py-2.5 flex flex-wrap items-center gap-x-3 gap-y-2">
                <p className="min-w-0 flex-1 basis-[240px] text-k-sm text-koema-text break-words">{escolha.sugestao.texto}</p>
                <button className="k-btn k-btn-sm" onClick={() => void usar(escolha.sugestao!.modelo, escolha.sugestao!.modelo)}>Trocar</button>
            </section>}
            {!vivo && <p className="k-meta mt-2 flex flex-wrap items-center gap-x-3">
                {fim && <button className={`-ml-1.5 ${acao}`} title="Copiar a resposta" onClick={() => navigator.clipboard.writeText(fim).then(() => avisa('Resposta copiada.'), () => avisa('Não deu para copiar; selecione o texto à mão.', true))}><Copy size={13} />Copiar</button>}
                {fim && <OuvirResposta texto={fim} />}
                {ultima && h.status === 'idle' && !h.fila.itens.length && !propos && <button className={acao} title="Pergunta de novo; a resposta nova fica no lugar desta, que continua guardada" onClick={() => void refaz()}><RotateCcw size={13} />Refazer</button>}
                {t.estado === 'completed' && fim && <button className={acao} title="Abre uma conversa nova com tudo até esta resposta; esta conversa continua igual" onClick={() => void ramifica(t.turno, cadeia)}><GitBranch size={13} />Ramificar</button>}
                {versoes.length > 1 && <span className="inline-flex items-center gap-0.5" role="group" aria-label="Versões desta resposta">
                    <button className="w-6 h-6 inline-flex items-center justify-center rounded-k-sm hover:bg-koema-line/[0.07] disabled:opacity-40" disabled={iv <= 0} aria-label="Ver a versão anterior da resposta" onClick={() => mostraVersao(versoes[0], versoes[iv - 1])}><ChevronLeft size={13} /></button>
                    <span>{iv + 1} de {versoes.length}</span>
                    <button className="w-6 h-6 inline-flex items-center justify-center rounded-k-sm hover:bg-koema-line/[0.07] disabled:opacity-40" disabled={iv >= versoes.length - 1} aria-label="Ver a versão seguinte da resposta" onClick={() => mostraVersao(versoes[0], versoes[iv + 1])}><ChevronRight size={13} /></button></span>}
                {por ? <span data-respondido-por className="min-w-0 basis-full sm:basis-auto break-words">respondido por {por.nome} · {por.modelo}{por.esforco && !t.esforco ? ` · preferência ${nomeEsforco(por.esforco)} · não informado pelo motor` : ''}{por.ferramentas_retidas ? ' · sem ferramentas: esta fonte fica fora desta máquina' : ''}{por.so_daqui_em_diante ? ' · só viu a conversa a partir de quando passou a responder' : ''}</span>
                    : escolha ? <span className={`min-w-0 basis-full sm:basis-auto break-words ${escolha.divergente ? 'text-koema-warn' : ''}`} title={`Escolha do modelo neste pedido · ${escolha.linha}`}>{escolha.linha.replace(/(Automático|Manual) R\d:/, '$1:')}</span>
                    : modelo && <span title="Modelo que o motor devolveu nesta resposta">{modelo}</span>}
                {t.esforco && <span data-esforco-turno title={`${t.esforco.adaptador} · ${t.esforco.modelo}`}>
                    {t.esforco.solicitado ? `Esforço solicitado: ${ESFORCOS.find(([k]) => k === t.esforco?.solicitado?.nivel)?.[1]}` : `Esforço ${ESFORCOS.find(([k]) => k === t.esforco?.preferencia)?.[1]} não se aplica a este modelo`}
                    {t.esforco.observado ? ` · observado: ${ESFORCOS.find(([k]) => k === t.esforco?.observado?.nivel)?.[1]}` : ' · observado: não informado'}
                </span>}
                {!por && escolha?.selo && <Chip tom="ambar">{escolha.selo}</Chip>}
                {t.guiado && <span>entrou por “enviar já”</span>}
            </p>}
        </article>
    );
}

// ── Cartão de aprovação: o texto exato do que será feito, quatro respostas e o prazo. "Sempre" mostra o texto da regra antes de criar.
// Onda 1b: exportado para reuso — o Estúdio (criar/Estudio.tsx) mostra o MESMO cartão da gravação, com a mesma confirmação forte.
const O_QUE: Record<string, string> = { gravar_arquivo: 'gravar um arquivo', executar_rotina: 'executar rotina local', criar_frente_tarefa: 'criar frente e próxima tarefa', criar_pendencia: 'criar uma pendência no quadro', propor_memoria: 'propor uma memória',
    editar_arquivo: 'editar um arquivo', mover_arquivo: 'mover um arquivo', terminal_enviar: 'escrever num terminal do app', terminal_abrir: 'abrir um terminal', rodar_comando: 'rodar um comando na caixa de areia' };
const ROTULO: Record<string, string> = { negar: 'Negar', uma_vez: 'Uma vez', sessao: 'Nesta sessão', sempre: 'Sempre' };
const EXPLICA: Record<string, string> = { uma_vez: 'Uma vez: só esta.', sessao: 'Nesta sessão: as próximas desta ferramenta, só nesta conversa, passam sem cartão.', sempre: 'Sempre: cria uma regra que dispensa o cartão também em outras conversas. Você lê o texto da regra antes de confirmar.' };
// OB4 parte P: rótulos legíveis das classes de ação para o chip do cartão.
const CLASSE_ROTULO: Record<string, string> = { ler: 'Leitura', gravar_aqui: 'Gravar aqui', apagar: 'Apagar', enviar_fora: 'Enviar para fora', publicar: 'Publicar', dinheiro: 'Dinheiro', credencial: 'Credencial' };
/** O pedido como pessoa lê: as mesmas linhas do servidor, sem o código de conferência (sha256) nem o nome técnico da origem. O texto exato,
 *  que é o que a resposta ao cartão confirma, fica inteiro logo abaixo, dobrado. */
const semCodigos = (t: string) => t.replace(/ · sha256 [a-f0-9]{64}/g, '').replace(/ \(origem: [\w-]+\)/g, '').replace(/\(origem: [\w-]+; /g, '(');
type CfgRegra = { alcance: 'arquivo' | 'pasta'; pasta: string; validadeMs: number; tetoDia: number };
export function CartaoAprovacao({ a, h }: { a: Aprovacao; h: Proj }) {
    const agora = useAgora(1000), resta = Math.max(0, a.expira - agora), cartao = useRef<HTMLElement>(null);
    const caminho = String((h.chamadas.find((c) => c.turno === a.turno && c.call_id === a.call_id)?.args as { caminho?: string } | undefined)?.caminho || ''), partes = caminho.split('/').slice(0, -1);
    const pastas = partes.map((_, i) => partes.slice(0, i + 1).join('/')), arquivo = a.ferramenta === 'gravar_arquivo';
    const [cfg, setCfg] = useState<CfgRegra | null>(null), [resumo, setResumo] = useState<string | null>(null), [janela, setJanela] = useState<number | null>(null), [ocupado, setOcupado] = useState(false);
    useEffect(() => { cartao.current?.querySelector<HTMLElement>('[data-negar]')?.focus(); }, [a.id]);
    useEffect(() => { if (a.pedido) void abrePedido(a.pedido); }, [a.pedido]); // onda 18e: o cartão apareceu = o pedido dele está "aberto" na tela
    useEffect(() => { if (cfg) cartao.current?.scrollIntoView({ block: 'end' }); }, [cfg, resumo, janela]);
    const corpo = (c: CfgRegra) => ({ ...(arquivo ? { alcance: c.alcance, ...(c.alcance === 'pasta' ? { pasta: c.pasta } : {}) } : {}), validadeMs: c.validadeMs, tetoDia: c.tetoDia });
    // toda mudança de opção pede de novo o texto da regra ao servidor: o que a pessoa confirma é sempre o texto que ele devolveu
    const previa = async (c: CfgRegra) => { setCfg(c); setResumo(null); setResumo((await respondeAprovacao(a, 'sempre', corpo(c))).resumo ?? null); };
    const abreRegra = () => { window.setTimeout(() => cartao.current?.querySelector<HTMLElement>('select')?.focus(), 50); void previa({ alcance: 'arquivo', pasta: pastas.at(-1) || '', validadeMs: 8 * 3600e3, tetoDia: arquivo ? 10 : 5 }); pega<{ limites?: { arrependimentoMs?: number } }>('h/regras').then((r) => setJanela(r.limites?.arrependimentoMs ?? null), () => {}); };
    const responde = async (escolha: string) => { setOcupado(true); await respondeAprovacao(a, escolha, cfg ? corpo(cfg) : undefined, cfg && resumo ? resumo : undefined); setOcupado(false); };
    const sel = 'h-8 px-2 rounded-k-sm bg-koema-line/[0.07] text-k-sm text-koema-text';
    return (
        <section ref={cartao} role="group" aria-label="Pedido de aprovação" className="k-hero p-4 sm:p-5" onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); if (cfg) setCfg(null); else void responde('negar'); } }}>
            <p className="flex flex-wrap items-center gap-2"><span className="k-label !text-koema-accent">A Koema pede para {O_QUE[a.ferramenta] || a.ferramenta}</span>
                {a.classe && <Chip tom="azul">{CLASSE_ROTULO[a.classe] || a.classe}</Chip>}
                {a.fora_do_plano && <Chip tom="ambar">fora do plano</Chip>}
                {a.motivo_cartao && <Chip tom="ambar">pede cartão mesmo em Controle total</Chip>}
                <span role="timer" className={`k-meta ml-auto ${resta < 60e3 ? '!text-koema-warn' : ''}`}>fecha negado em {Math.floor(resta / 60e3)}:{String(Math.floor((resta % 60e3) / 1e3)).padStart(2, '0')}</span></p>
            {a.motivo_cartao && <p data-motivo-cartao className="mt-2 text-k-sm text-koema-text">Motivo: {a.motivo_cartao}.</p>}
            {a.mod && <p data-cartao-mod className="mt-2 text-k-sm text-koema-text">O mod “{a.mod.id}”, que você ligou, {a.mod.confirmar ? 'pede a sua confirmação' : 'exige cartão aqui'}: {a.mod.texto}</p>}
            <p className="mt-2 text-k-sm text-koema-muted">É exatamente isto que será feito:</p>
            <pre className={`k-term mt-1.5 px-3 py-2 whitespace-pre-wrap break-words overflow-y-auto ${cfg ? 'max-h-28' : 'max-h-64'}`}>{a.texto ? semCodigos(a.texto) : '(o texto do pedido não está mais disponível; negue e peça de novo)'}</pre>
            {a.texto && semCodigos(a.texto) !== a.texto && <details className="k-detalhe mt-1.5"><summary>Texto exato do pedido, com os códigos de conferência</summary><pre className="k-term mt-1 px-3 py-2 whitespace-pre-wrap break-all">{a.texto}</pre></details>}
            {a.externas.length > 0 && <p className="mt-2 text-k-sm text-koema-warn">Esta conversa leu conteúdo de fora ({a.externas.join(', ')}): confira o texto com atenção. Por isso só dá para aprovar uma vez.</p>}
            {!cfg ? <>
                <div className="mt-4 flex flex-wrap gap-2">
                    {a.escolhas.map((e) => <button key={e} disabled={ocupado || !a.texto && e !== 'negar'} {...(e === 'negar' ? { 'data-negar': true } : {})} className={`k-btn ${e === 'uma_vez' ? 'k-btn-primary' : ''}`} onClick={() => (e === 'sempre' ? abreRegra() : void responde(e))}>{ROTULO[e] || e}{e === 'sempre' ? '…' : ''}</button>)}
                </div>
                <p className="k-meta mt-2.5">{a.escolhas.map((e) => EXPLICA[e]).filter(Boolean).join(' ')} Sem resposta até o prazo, fica negado.</p>
            </> : <div className="mt-4 pt-3 border-t border-koema-line/10">
                <p className="text-k-sm font-semibold text-koema-text">Regra “Sempre”</p>
                <div className="mt-2 flex flex-wrap items-center gap-2 text-k-sm text-koema-muted">
                    {arquivo && <label className="flex items-center gap-1.5">Alvo<select aria-label="Alcance da regra" className={sel} value={cfg.alcance === 'pasta' ? `p:${cfg.pasta}` : 'arquivo'} onChange={(e) => void previa(e.target.value === 'arquivo' ? { ...cfg, alcance: 'arquivo' } : { ...cfg, alcance: 'pasta', pasta: e.target.value.slice(2) })}>
                        <option value="arquivo">só este arquivo</option>{pastas.map((p) => <option key={p} value={`p:${p}`}>a pasta {p}/</option>)}</select></label>}
                    <label className="flex items-center gap-1.5">Validade<select aria-label="Validade da regra" className={sel} value={cfg.validadeMs} onChange={(e) => void previa({ ...cfg, validadeMs: Number(e.target.value) })}>
                        {[[3600e3, '1 hora'], [8 * 3600e3, '8 horas'], [24 * 3600e3, '1 dia'], [7 * 24 * 3600e3, '7 dias']].map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select></label>
                    <label className="flex items-center gap-1.5">Teto<select aria-label="Usos a cada 24 horas" className={sel} value={cfg.tetoDia} onChange={(e) => void previa({ ...cfg, tetoDia: Number(e.target.value) })}>
                        {[5, 10, 20, 50].map((v) => <option key={v} value={v}>{v} usos a cada 24 h</option>)}</select></label>
                </div>
                <p className="mt-3 text-k-sm text-koema-muted">Texto da regra, como o servidor vai gravar:</p>
                <pre aria-live="polite" className="k-term mt-1.5 px-3 py-2 whitespace-pre-wrap break-words">{resumo ?? 'pedindo o texto da regra…'}</pre>
                <p className="mt-2 text-k-sm text-koema-text">{janela ? `A regra só começa a valer ${tempo(janela)} depois de criada. ` : ''}Nesse intervalo ela aparece em “Precisa de você” para conferir, e dá para revogar a qualquer hora em Configurações › Regras.</p>
                <div className="mt-3 flex flex-wrap gap-2">
                    <button className="k-btn" data-negar onClick={() => setCfg(null)}>Desistir da regra</button>
                    <button className="k-btn k-btn-primary" disabled={!resumo || ocupado} onClick={() => void responde('sempre')}>Criar a regra e aprovar</button>
                </div>
            </div>}
        </section>
    );
}

// ── Pergunta do agente à pessoa (onda modelos, item 1). Não é aprovação: responder só devolve o dado ao turno, que continua.
// O texto da pergunta e das opções vem do MODELO: entra como texto do React (nunca HTML, nunca markdown).
// Onda 1 real: exportado para o Estúdio mostrar a MESMA pergunta do harness (a corrida C1 perdeu 5 min de prazo porque
// a tela do Estúdio só sabia o cartão de aprovação, não o de pergunta).
export function CartaoPergunta({ q, sessaoId }: { q: Pergunta; sessaoId?: string }) {
    const agora = useAgora(1000), resta = Math.max(0, q.expira - agora), cartao = useRef<HTMLElement>(null);
    const [texto, setTexto] = useState(''), [ocupado, setOcupado] = useState(false);
    useEffect(() => { cartao.current?.querySelector<HTMLElement>('button, input')?.focus(); cartao.current?.scrollIntoView({ block: 'end' }); }, [q.id]);
    const responde = async (r: { opcao: number } | { texto: string }) => { setOcupado(true); await respondePergunta(q, r, sessaoId); setOcupado(false); };
    return (
        <section ref={cartao} role="group" aria-label="Pergunta da Koema" data-pergunta className="k-hero p-4 sm:p-5">
            <p className="flex flex-wrap items-center gap-2"><span className="k-label !text-koema-accent">A Koema pergunta</span>
                <span role="timer" className={`k-meta ml-auto ${resta < 60e3 ? '!text-koema-warn' : ''}`}>segue sem resposta em {Math.floor(resta / 60e3)}:{String(Math.floor((resta % 60e3) / 1e3)).padStart(2, '0')}</span></p>
            <p data-pergunta-texto className="mt-2 text-k-md font-medium text-koema-text break-words">{q.pergunta}</p>
            {q.por_que && <p data-pergunta-porque className="mt-1 text-k-sm text-koema-muted break-words">Por que pergunto: {q.por_que}</p>}
            {q.opcoes.length > 0 && <div className="mt-3 flex flex-wrap gap-2">{q.opcoes.map((o, i) => <button key={i} disabled={ocupado} className="k-btn max-w-full !h-auto min-h-[32px] py-1 text-left break-words whitespace-normal" onClick={() => void responde({ opcao: i + 1 })}>{o}</button>)}</div>}
            <form className="mt-3 flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); if (texto.trim()) void responde({ texto }); }}>
                <input value={texto} maxLength={2000} disabled={ocupado} onChange={(e) => setTexto(e.target.value)} aria-label={q.opcoes.length ? 'Outra resposta' : 'Sua resposta'} placeholder={q.opcoes.length ? 'Ou escreva outra resposta' : 'Sua resposta'}
                    className="min-w-0 flex-1 h-8 px-2.5 rounded-k-sm border border-koema-line/15 bg-transparent text-k-sm text-koema-text placeholder:text-koema-faint outline-none focus:border-koema-line/40" />
                <button type="submit" className="k-btn k-btn-primary" disabled={ocupado || !texto.trim()}>Responder</button>
            </form>
            <p className="k-meta mt-2.5">Responder não aprova nada: se for preciso gravar algo, o pedido de aprovação aparece do mesmo jeito. Para não responder, pare a resposta.</p>
        </section>
    );
}

// ── Cartão do plano ("Planejar antes"): aprovar, editar ou recusar; comentário por passo. Aprovar o plano não aprova escrita.
function CartaoPlano({ pl, h, sessao }: { pl: Plano; h: Proj; sessao: string }) {
    useEffect(() => { if (pl.pedido) void abrePedido(pl.pedido); }, [pl.pedido]); // onda 18e: o cartão do plano apareceu = pedido aberto
    const [ed, setEd] = useState<{ titulo: string; passos: { texto: string; escreve: string }[] } | null>(null), [coment, setComent] = useState<number | null>(null), [texto, setTexto] = useState('');
    const cartao = useRef<HTMLElement>(null);
    useEffect(() => { cartao.current?.querySelector<HTMLElement>('[data-recusar]')?.focus(); }, [pl.id]);
    const campo = 'w-full h-8 px-2 rounded-k-sm bg-koema-line/[0.07] text-k-sm text-koema-text outline-none focus:outline focus:outline-2 focus:outline-koema-accent';
    const salva = () => { if (ed) void decidePlano(pl, 'editar', { edicao: { titulo: ed.titulo, passos: ed.passos.map((p, i) => ({ texto: p.texto, le: pl.passos[i]?.le || [], escreve: p.escreve.split(',').map((x) => x.trim()).filter(Boolean) })), pendencias: pl.pendencias, riscos: pl.riscos } }).then((r) => { if (r.ok) setEd(null); }); };
    return (
        <section ref={cartao} role="group" aria-label="Plano para revisar" className="k-hero p-4 sm:p-5" onKeyDown={(e) => { if (e.key === 'Escape' && ed) { e.stopPropagation(); setEd(null); } }}>
            <p className="flex flex-wrap items-center gap-2"><span className="k-label !text-koema-accent">Plano {pl.autor === 'fabio' ? 'editado por você' : 'proposto pela Koema'}</span><span className="k-meta ml-auto">nada foi gravado ainda</span></p>
            {ed ? <input aria-label="Título do plano" className={`${campo} mt-2`} value={ed.titulo} onChange={(e) => setEd({ ...ed, titulo: e.target.value })} /> : <h3 className="mt-2 !text-k-lg text-koema-text">{pl.titulo}</h3>}
            {pl.contaminado && <p className="mt-2 text-k-sm text-koema-warn">Escrito depois de a conversa ler conteúdo de fora ({pl.fontes.join(', ')}){pl.trechos_externos.length ? `; tem texto copiado de ${pl.trechos_externos.join(', ')}` : ''}. Leia com atenção.</p>}
            <ol className="mt-3 space-y-2.5">{pl.passos.map((p, i) => <li key={p.n} className="flex gap-2.5 text-k-sm">
                <span className="k-meta w-4 shrink-0 text-right pt-0.5">{p.n}.</span>
                <div className="min-w-0 flex-1">
                    {ed ? <><input aria-label={`Passo ${p.n}`} className={campo} value={ed.passos[i].texto} onChange={(e) => setEd({ ...ed, passos: ed.passos.map((x, j) => (j === i ? { ...x, texto: e.target.value } : x)) })} />
                        <input aria-label={`O que o passo ${p.n} grava`} placeholder="o que grava: caminho, pendência ou memória (separe por vírgula)" className={`${campo} mt-1`} value={ed.passos[i].escreve} onChange={(e) => setEd({ ...ed, passos: ed.passos.map((x, j) => (j === i ? { ...x, escreve: e.target.value } : x)) })} /></>
                        : <><p className="text-koema-text break-words">{p.texto}</p>
                            <p className="k-meta break-words">{p.le.length ? `lê: ${p.le.join('; ')} · ` : ''}{p.escreve.length ? `grava: ${p.escreve.join('; ')}` : 'não grava nada'}</p></>}
                    {h.plano.comentarios.filter((c) => c.passo === p.n).map((c) => <p key={c.seq} className="mt-1 pl-2.5 border-l-2 border-koema-accent/40 text-koema-muted break-words">Você: {c.texto}</p>)}
                    {!ed && (coment === p.n ? <input autoFocus aria-label={`Comentário no passo ${p.n}`} placeholder="Comentário para a Koema (Enter guarda)" className={`${campo} mt-1`} value={texto} onChange={(e) => setTexto(e.target.value)}
                        onKeyDown={(e) => { if (e.key === 'Enter' && texto.trim()) { void comentaPlano(pl, p.n, texto.trim()); setTexto(''); setComent(null); } else if (e.key === 'Escape') { e.stopPropagation(); setComent(null); } }} />
                        : <button className="text-k-xs text-koema-accent min-h-[24px]" onClick={() => { setTexto(''); setComent(p.n); }}>Comentar este passo</button>)}
                </div></li>)}</ol>
            {(pl.pendencias.length > 0 || pl.riscos.length > 0) && <p className="mt-3 text-k-sm text-koema-muted break-words">{pl.pendencias.length ? `Pendências afetadas: ${pl.pendencias.join('; ')}. ` : ''}{pl.riscos.length ? `Riscos: ${pl.riscos.join('; ')}.` : ''}</p>}
            <div className="mt-4 flex flex-wrap gap-2">
                {ed ? <><button className="k-btn" onClick={() => setEd(null)}>Cancelar a edição</button><button className="k-btn k-btn-primary" onClick={salva}>Guardar como plano novo</button></>
                    : <><button data-recusar className="k-btn" onClick={() => void decidePlano(pl, 'recusar')}>Recusar</button>
                        <button className="k-btn" disabled={h.status !== 'idle'} onClick={() => setEd({ titulo: pl.titulo, passos: pl.passos.map((p) => ({ texto: p.texto, escreve: p.escreve.join(', ') })) })}>Editar</button>
                        <button className="k-btn k-btn-primary" onClick={() => void decidePlano(pl, 'aprovar')}>Aprovar o plano</button></>}
            </div>
            {!ed && <RevisaoEvidencia sessao={sessao} plano={pl} />}
            <p className="k-meta mt-2.5">Aprovar o plano não aprova as escritas: cada uma ainda pede o seu cartão. Comentários seguem para a Koema na próxima mensagem; plano editado volta aqui para aprovar.</p>
        </section>
    );
}

/** Medidor de contexto: anel com as duas marcas (aviso e compactação), os números que o motor informou e o reinício limpo.
 *  Sem número do motor, diz "não medido"; nunca estima. Aqui não há cota nem cobrança: o modelo roda nesta máquina. */
// ── Ditado (onda modelos, item 4): grava um trecho curto, transcreve NESTE computador (voz/transcrever) e põe o texto no campo para a pessoa
// revisar. Nunca envia sozinho. Sem motor de voz instalado, ou com o sentido Microfone desligado, o botão diz isso em vez de gravar.
interface VozE extends EstadoVozArquivo { microfone: { ligado: boolean }; transcrever: { disponivel: boolean; motivo: string | null }; limites: EstadoVozArquivo['limites'] & { audio_segundos: number } }
const rotuloEsforco = (n: string) => ESFORCOS.find(([k]) => k === n)?.[1] ?? n; // D1027: "Baixo", como na linha do modelo local
function Ditado({ poe, avisaLinha, voz }: { poe: (t: string) => void; avisaLinha: (t: string) => void; voz: ReturnType<typeof useRota<VozE>> }) {
    const [fase, setFase] = useState<'parado' | 'gravando' | 'transcrevendo'>('parado'), [seg, setSeg] = useState(0);
    const grav = useRef<MediaRecorder | null>(null), relogio = useRef(0), geracao = useRef(0), ocupado = useRef(false);
    useEffect(() => () => {
        geracao.current += 1;
        window.clearInterval(relogio.current);
        const g = grav.current; grav.current = null;
        if (g) {
            g.onstop = null;
            if (g.state !== 'inactive') g.stop();
            g.stream.getTracks().forEach((t) => t.stop());
        }
    }, []);
    const e = voz.dado, teto = Math.max(5, (e?.limites.audio_segundos ?? 60) - 5);
    const motivo = voz.carregando ? 'conferindo o motor de voz…' : !e ? 'Ditado indisponível: o serviço de voz não respondeu.'
        : !e.transcrever.disponivel ? `Ditado indisponível neste computador: o motor de voz não está instalado ou não respondeu (${semCaminho(e.transcrever.motivo || 'sem detalhe')}).`
            : !e.microfone.ligado ? 'Microfone desligado: ligue o sentido “Microfone” em Configurações › Sentidos para ditar. Ele nasce desligado.' : '';
    const para = () => { window.clearInterval(relogio.current); if (grav.current?.state === 'recording') grav.current.stop(); };
    const comeca = async () => {
        if (motivo) return avisaLinha(motivo);
        if (ocupado.current) return;
        ocupado.current = true;
        const id = ++geracao.current;
        avisaLinha('');
        let fluxo: MediaStream | undefined;
        try {
            fluxo = await navigator.mediaDevices.getUserMedia({ audio: true });
            if (id !== geracao.current) { fluxo.getTracks().forEach((t) => t.stop()); return; }
            const pedacos: Blob[] = [], g = new MediaRecorder(fluxo, { audioBitsPerSecond: 24000 });
            grav.current = g;
            g.ondataavailable = (ev) => { if (ev.data.size) pedacos.push(ev.data); };
            g.onstop = async () => {
                g.stream.getTracks().forEach((t) => t.stop()); grav.current = null;
                if (id !== geracao.current) return;
                setFase('transcrevendo');
                try {
                    const blob = new Blob(pedacos, { type: g.mimeType || 'audio/webm' }), b64 = await new Promise<string>((ok, falha) => { const l = new FileReader(); l.onload = () => ok(String(l.result).split(',')[1] || ''); l.onerror = () => falha(l.error); l.readAsDataURL(blob); });
                    if (id !== geracao.current) return;
                    const r = await mandaApi<{ texto: string }>('voz/transcrever', { audio_base64: b64, mime: blob.type, onde: 'local', origem: 'microfone' });
                    if (id !== geracao.current) return;
                    if (r.texto.trim()) { poe(r.texto.trim()); avisaLinha('Texto ditado no campo: revise antes de enviar. Nada foi enviado.'); } else avisaLinha('Não entendi nada no áudio: tente de novo, mais perto do microfone.');
                } catch (x) { if (id === geracao.current) avisaLinha(`O ditado não entrou: ${semCaminho(erroLegivel(x))}.`); }
                if (id === geracao.current) { ocupado.current = false; setFase('parado'); }
            };
            g.start(); setFase('gravando'); setSeg(0);
            const t0 = Date.now(); relogio.current = window.setInterval(() => { const s = Math.round((Date.now() - t0) / 1000); setSeg(s); if (s >= teto) para(); }, 500);
        } catch (x) { fluxo?.getTracks().forEach((t) => t.stop()); if (id !== geracao.current) return; ocupado.current = false; avisaLinha(`Não consegui abrir o microfone: ${semCaminho(erroLegivel(x))}.`); setFase('parado'); }
    };
    const rotulo = fase === 'gravando' ? `Parar e transcrever (gravando há ${seg} s)` : fase === 'transcrevendo' ? 'Transcrevendo neste computador…' : motivo ? 'Ditar (indisponível agora: toque para ver por quê)' : 'Ditar: o texto vai para o campo, para você revisar';
    return <button type="button" data-ditado data-fase={fase} disabled={fase === 'transcrevendo'} aria-pressed={fase === 'gravando'} aria-label={rotulo} title={rotulo} onClick={() => (fase === 'gravando' ? para() : void comeca())}
        className={`h-8 shrink-0 rounded-full flex items-center justify-center gap-1.5 ${fase === 'gravando' ? 'px-2.5 bg-koema-danger/15 text-koema-danger text-k-xs font-medium' : `w-8 hover:bg-koema-line/[0.07] ${motivo ? 'text-koema-faint' : 'text-koema-muted hover:text-koema-text'}`} disabled:opacity-50`}>
        <Mic size={16} />{fase === 'gravando' && <span>{seg} s · parar</span>}</button>;
}

// Onda modelos (item 6): uso e custo POR FONTE, como a fonte informou. O que ela não informa aparece escrito assim (nunca zero, nunca estimativa).
const fraseUso = (l: LinhaUso) => `${l.respostas} resposta${l.respostas === 1 ? '' : 's'}${l.conversas ? ` em ${l.conversas} conversa${l.conversas === 1 ? '' : 's'}` : ''} · ${l.tokens != null ? `${num(l.tokens)} tokens gerados${l.sem_tokens ? ' (parte sem contagem informada)' : ''}` : 'tokens: a fonte não informa'} · ${l.custo != null ? `custo ${num(l.custo, 4)}, na unidade da fonte${l.sem_custo ? ' (parte sem custo informado)' : ''}` : 'custo: a fonte não informa'}`;
function UsoFontes({ id }: { id: string }) {
    const desta = useRota<{ fontes: LinhaUso[] }>(id ? `h/uso?id=${id}` : null), todas = useRota<{ conversas: number; fontes: LinhaUso[] }>('h/uso');
    const lista = (ls: LinhaUso[]) => <ul className="mt-1">{ls.map((l) => <li key={`${l.tipo}:${l.nome}:${l.modelo}`} data-uso-fonte className="k-rowline py-1.5 text-k-sm"><span className="block text-koema-text break-words">{l.nome}{l.modelo ? ` · ${l.modelo}` : ''}{l.local ? '' : ' · fora desta máquina'}</span><span className="k-meta block break-words">{fraseUso(l)}</span></li>)}</ul>;
    return <div data-uso-por-fonte className="mt-3">
        <p className="text-k-sm font-semibold text-koema-text">Uso e custo por fonte</p>
        <p className="k-meta mt-1">Nesta conversa</p>
        {id && desta.dado ? (desta.dado.fontes.length ? lista(desta.dado.fontes) : <p className="k-meta">nenhuma resposta ainda</p>) : <p className="k-meta">{id && desta.carregando ? 'lendo…' : 'sem dados'}</p>}
        <details className="k-detalhe mt-1.5"><summary>Em todas as conversas{todas.dado ? ` (${todas.dado.conversas})` : ''}</summary>{todas.dado ? (todas.dado.fontes.length ? lista(todas.dado.fontes) : <p className="k-meta">nenhuma resposta ainda</p>) : <p className="k-meta">sem dados</p>}</details>
    </div>;
}

function Uso({ ctx, h, maq }: { ctx: Contexto | null; h: Proj | null; maq?: Motor['maquina'] }) {
    const [aberto, setAberto] = useState(false), simulado = useAmbiente().motor === 'motor simulado';
    useEsc(aberto, () => setAberto(false));
    useAgora(30000); // "medido há X" anda sozinho
    // Depois de compactar, o motor ainda não mediu o contexto novo: fica a última medida, com a hora dela, até a próxima resposta medir de novo.
    const o = ctx?.orcamento, medido = !!o && o.estado !== 'nao_medido' && o.fracao != null, velha = !medido && o?.ultima ? o.ultima : null;
    const pct = medido ? Math.min(100, 100 * o.fracao!) : velha ? Math.min(100, 100 * velha.fracao) : 0, volta = 2 * Math.PI * 6;
    const rotulo = medido ? `${num(pct, 0)}%` : velha ? `${num(pct, 0)}% · ${ha(velha.em)}` : 'não medido';
    const marca = (f: number) => <line x1="8" y1="0.5" x2="8" y2="3.5" strokeWidth="1.5" className="stroke-koema-text" transform={`rotate(${360 * f} 8 8)`} />;
    const gb = (g?: number | null) => (g == null ? null : num(g * 1.073741824, 0)); // a ponte manda GiB
    const linhas: [string, string][] = [
        ['Contexto desta conversa', medido ? `${num(o.uso ?? 0)} de ${num(o.janela ?? 0)} tokens (${num(pct, 0)}%)${o.ultima ? ` · medido ${ha(o.ultima.em)}` : ''}`
            : velha ? `última medida: ${num(velha.uso)} de ${num(o?.janela ?? 0)} tokens (${num(pct, 0)}%), ${ha(velha.em)}, antes de compactar. A próxima resposta mede de novo`
                : `não medido${o?.motivo ? `: ${o.motivo}` : ''}`],
        ['Quando avisa e quando compacta', o ? `avisa em ${num(100 * o.limiares.avisar)}% · compacta sozinha em ${num(100 * o.limiares.compactar)}%` : 'sem dados'],
        ['Nesta conversa', h ? `${h.turnos.length} turno${h.turnos.length === 1 ? '' : 's'} · ${num(h.tokens)} tokens gerados` : 'nada ainda'],
        ...(h?.custo ? [['Custo informado pela fonte', `${num(h.custo, 4)}, na unidade que a fonte informa (sem conversão)`] as [string, string]] : []),
        ['Velocidade da última resposta', h?.medidas?.tps ? `${num(h.medidas.tps, 1)} tokens por segundo` : 'sem dados'],
        ['Placa de vídeo em uso', simulado ? 'não se aplica: o motor desta instância é simulado' : maq?.gpu_pct != null ? `${num(maq.gpu_pct)}%` : 'sem dados'],
        ['Memória livre', gb(maq?.ram_livre_gib) ? `${gb(maq?.ram_livre_gib)} de ${gb(maq?.ram_total_gib)} GB` : 'sem dados'],
    ];
    const parada = h?.status === 'idle' && h.turnos.length > 0, div = ctx?.divisao;
    return <span className="relative shrink-0 ml-auto">
        <button onClick={() => setAberto((x) => !x)} aria-expanded={aberto} aria-haspopup="dialog" aria-label={medido ? `Contexto da conversa em ${num(pct, 0)}%. Abrir detalhes` : velha ? `Contexto da conversa: última medida ${num(pct, 0)}%, ${ha(velha.em)}, antes de compactar. Abrir detalhes` : 'Contexto da conversa: não medido. Abrir detalhes'} title="Contexto da conversa e uso do computador"
            className={`h-7 px-1.5 flex items-center gap-1.5 rounded-k-sm text-k-xs hover:text-koema-text hover:bg-koema-line/[0.06] ${medido && o.estado !== 'ok' ? 'text-koema-warn' : 'text-koema-muted'}`}>
            <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden><circle cx="8" cy="8" r="6" fill="none" strokeWidth="2" className="stroke-koema-line/20" />
                <circle cx="8" cy="8" r="6" fill="none" strokeWidth="2" strokeLinecap="round" strokeDasharray={`${(volta * pct) / 100} ${volta}`} transform="rotate(-90 8 8)" className={velha ? 'stroke-koema-line/50' : medido && o.estado !== 'ok' ? 'stroke-koema-warn' : 'stroke-koema-accent'} />
                {o && marca(o.limiares.avisar)}{o && marca(o.limiares.compactar)}</svg>{rotulo}
        </button>
        {aberto && <>
            <button aria-hidden tabIndex={-1} className="fixed inset-0 z-40 cursor-default" onClick={() => setAberto(false)} />
            <div role="dialog" aria-label="Contexto e uso" className="k-shell z-50 fixed left-4 right-4 bottom-24 sm:left-auto sm:right-4 sm:w-[340px] max-h-[72vh] overflow-y-auto p-3 text-left" onKeyDown={(e) => { if (e.key === 'Escape') setAberto(false); }}>
                <p className="text-k-sm font-semibold text-koema-text">Contexto e uso neste computador</p>
                <dl className="mt-1">{linhas.map(([r, val]) => <div key={r} className="k-rowline flex items-baseline justify-between gap-3 py-1.5 text-k-sm"><dt className="text-koema-muted">{r}</dt><dd className="text-koema-text text-right">{val}</dd></div>)}</dl>
                {/* Onda modelos (item 5): do que o contexto é feito. As partes somam o total medido; sem medida, só a proporção. */}
                {div && <div data-divisao className="mt-3">
                    <p className="text-k-sm font-semibold text-koema-text">Do que o contexto é feito</p>
                    <p className="k-meta mt-0.5">{div.base === 'medido' ? `As partes somam os ${num(div.total ?? 0)} tokens medidos pelo motor; a divisão é proporcional ao tamanho de cada parte.` : 'O motor ainda não informou o total: só a proporção de cada parte.'}</p>
                    <div aria-hidden className="mt-1.5 h-1.5 flex rounded-full overflow-hidden bg-koema-line/10">{div.partes.map((p, i) => <span key={p.id} className="h-full bg-koema-accent" style={{ width: `${100 * p.fracao}%`, opacity: 1 - 0.17 * i }} />)}</div>
                    <dl className="mt-1">{div.partes.map((p, i) => <div key={p.id} data-parte={p.id} data-tokens={p.tokens ?? ''} className="k-rowline flex items-baseline justify-between gap-3 py-1 text-k-sm"><dt className="text-koema-muted flex items-center gap-1.5"><span aria-hidden className="w-2 h-2 rounded-sm bg-koema-accent shrink-0" style={{ opacity: 1 - 0.17 * i }} />{p.nome}</dt>
                        <dd className="text-koema-text text-right whitespace-nowrap">{num(100 * p.fracao, 0)}%{p.tokens != null ? ` · ${num(p.tokens)}` : ''}</dd></div>)}</dl>
                </div>}
                <UsoFontes id={/^s_[a-f0-9]{16}$/.test(loja.id) ? loja.id : ''} />
                <div className="mt-2.5 flex flex-wrap gap-2">
                    <button className="k-btn k-btn-sm" disabled={!parada} title="O modelo passa a receber um resumo com ponteiros e os últimos eventos. Nada é apagado" onClick={() => { setAberto(false); void reinicia(); }}>Reinício limpo</button>
                    <button className="k-btn k-btn-sm k-btn-ghost" disabled={!parada} title="Troca saídas antigas de ferramenta por uma linha cada. Nada é apagado" onClick={() => { setAberto(false); void compacta(); }}>Compactar agora</button>
                </div>
                <p className="k-meta mt-2">Compactar e reiniciar não apagam nada: o registro inteiro da conversa continua em disco. Sem cota e sem cobrança: o modelo roda nesta máquina.</p>
            </div>
        </>}
    </span>;
}

/** Resposta de uma assinatura (D503): TEXTO PURO, sem Markdown e sem link ativo. Erro e recusa ficam no lugar da resposta; aviso (parada,
 *  cortada, tempo) fica sob ela; a última linha diz quem respondeu e se foi na nuvem ou neste computador. */
function RespostaA({ t }: { t: TurnoA }) {
    const vivo = t.estado === 'andando';
    return (
        <article aria-label={`Resposta de ${t.nome}`}>
            <div className="mb-2"><Presenca estado={vivo ? 'pensando' : 'silencio'} legenda /></div>
            {t.erro ? <><FalhaResposta erro={t.erro} nova={() => { if (novaConversa()) window.location.hash = '#/conversa'; }} />{t.precisa_entrar && <a className="underline" href="#/terminal">Abrir no Terminal</a>}</>
                : t.texto ? (t.texto.trimStart().startsWith('<') ? <HtmlSeguro html={t.texto} titulo="Conteúdo renderizado" /> : <Md className="text-k-md">{t.texto}</Md>)
                    : vivo ? <span className="k-meta">Pensando…</span> : null}
            {t.confidencial && <p className="mt-2"><button className="k-btn k-btn-sm" onClick={() => void respondeLocal(t)}>Responder com o modelo local</button></p>}
            {t.aviso && <p className="mt-2 text-k-sm text-koema-muted">{t.aviso}</p>}
            {!vivo && <p className="k-meta mt-2 flex flex-wrap items-center gap-x-3">
                {t.texto && !t.erro && <button className={`-ml-1.5 ${acao}`} title="Copiar a resposta" onClick={() => navigator.clipboard.writeText(t.texto).then(() => avisa('Resposta copiada.'), () => avisa('Não deu para copiar; selecione o texto à mão.', true))}><Copy size={13} />Copiar</button>}
                {t.texto && !t.erro && <OuvirResposta texto={t.texto} />}
                {t.texto && !t.erro && htmlDe(t.texto) && <PublicarArtefato html={htmlDe(t.texto) as string} />}
                <span>{t.nome}{t.modelo ? ` · ${t.modelo}` : ''} · assinatura · {t.nuvem ? 'nuvem' : 'local'}</span>
                {t.esforco && <span data-esforco-turno>{t.esforco.solicitado ? `Esforço solicitado: ${rotuloEsforco(t.esforco.solicitado.nivel)}` : `Esforço ${rotuloEsforco(t.esforco.preferencia)} não se aplica a esta assinatura`}{t.esforco.observado ? ` · observado: ${rotuloEsforco(t.esforco.observado.nivel)}` : ' · observado: não informado'}</span>}
            </p>}
        </article>
    );
}

/** Modelo da conversa: o nome do modelo em uso abre a lista dos instalados, com "Usar este" (a mesma lista da tela Motor local), e as assinaturas. */
function Modelos({ atual }: { atual?: string }) {
    const [aberto, setAberto] = useState(false), botao = useRef<HTMLButtonElement>(null);
    useEffect(() => {
        const abrir = () => setAberto(true);
        window.addEventListener('koema:escolher-modelo', abrir);
        return () => window.removeEventListener('koema:escolher-modelo', abrir);
    }, []);
    const fechaEsc = () => { setAberto(false); botao.current?.focus(); }; // Esc devolve o foco ao botão que abriu a lista
    useEsc(aberto, fechaEsc);
    const m = useModelos(aberto), conversa = /^s_[a-f0-9]{16}$/.test(loja.id) ? loja.id : '', modo = useModo(conversa, true), assin = loja.assinatura[loja.id], fonte = useFonte(conversa);
    const ef = estadoFonte(conversa), pendente = modeloPendente(loja.id);
    const troca = (acao: () => Promise<boolean>) => {
        const id = loja.id;
        return trocaModelo.trocar(id, async () => id === loja.id && await acao());
    };
    const largaFonte = (id: string) => !fonteDe(id) || escolheFonte(id, null);
    const [teto, setTeto] = useState(0); // a lista abre para cima: a altura dela é o espaço entre o topo da tela e o botão (o resto rola dentro)
    const [puxa, setPuxa] = useState(0); // M2: em janela média a lista (380 px) não cabe à direita do botão; recua o que faltar para ficar dentro da janela
    const causa = causaDaMarca();
    return <span className="relative min-w-0 flex">
        <button ref={botao} onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setTeto(Math.min(r.top, window.innerHeight - 112) - 60); setPuxa(Math.min(0, window.innerWidth - 16 - 380 - r.left)); setAberto((x) => !x); }} aria-expanded={aberto} aria-haspopup="dialog" title="Modelo desta conversa. Abrir para escolher: Automático, um modelo fixo, uma assinatura ou uma fonte" className="min-w-0 h-7 -mx-1.5 px-1.5 flex items-center gap-1.5 rounded-k-sm hover:text-koema-text hover:bg-koema-line/[0.06]">
            <Ponto tom={assin || fonte ? 'neutro' : m.carregando ? 'azul' : atual ? 'verde' : 'neutro'} vivo={!assin && !fonte && !!m.carregando} /><span className="truncate" title={modo.modo === 'auto' && atual ? `Automático · ${nomeModelo(atual)}` : undefined}>{pendente ? 'aplicando escolha…' : conferindoAssinatura() || ef === 'carregando' ? 'conferindo quem responde…' : ef === 'trocando' ? 'trocando quem responde…' : ef === 'erro' ? 'não deu para ler quem responde' : fonte ? `${fonte.nome} · ${fonte.modelo}` : assin ? `${assin.nome} · assinatura` : m.carregando ? `carregando ${m.carregando}… ${m.seg} s` : modo.modo === 'auto' ? <>Automático{atual ? <><span className="hidden sm:inline"> · {nomeModelo(atual)}</span><span className="sm:hidden"> · {/^simulado-/.test(atual) ? nomeModelo(atual) : modeloCurto(atual)}</span></> : ''}</> : modo.modo === atual ? nomeModelo(atual) : `${nomeModelo(modo.modo)} (não carregado)`}</span><ChevronDown size={12} className="shrink-0" /></button>
        {aberto && <>
            <button aria-hidden tabIndex={-1} className="fixed inset-0 z-40 cursor-default" onClick={() => setAberto(false)} />
            <div role="dialog" aria-label="Escolher o modelo" className="k-shell z-50 fixed left-4 right-4 bottom-28 sm:absolute sm:left-[var(--k-puxa)] sm:right-auto sm:bottom-full sm:mb-2 sm:w-[380px] sm:max-w-[calc(100vw-32px)] overflow-y-auto overflow-x-hidden p-2 text-left" style={{ maxHeight: teto, '--k-puxa': `${puxa}px` } as CSSProperties} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); fechaEsc(); } }}>
                <p className="px-2 pt-1 pb-1 text-k-sm font-semibold text-koema-text">Modelo da conversa</p>
                {/* com assinatura escolhida nenhum modelo local fica marcado; escolher um deles (ou Automático) tira a assinatura da conversa */}
                <ListaModelos m={m} compacta fecha={() => setAberto(false)} modo={{ valor: assin || fonte ? '' : modo.modo, esforco: modo.esforco, elegiveis: modo.elegiveis, escolhe: (x, g, e, carga) => void troca(async () => {
                    const id = conversa || await (g ?? sessaoGarantida)();
                    if (!id || id !== loja.id || (carga && !await carga())) return false;
                    if (id !== loja.id) return false;
                    const anterior = fonteDe(id);
                    if (!await modo.escolhe(x, async () => id, e ?? anterior?.esforco ?? undefined)) return false;
                    if (!await largaFonte(id)) { await modo.escolhe(modo.modo, async () => id, modo.esforco); return false; }
                    if (loja.assinatura[id] && !await escolheAssinatura(null, id)) { await modo.escolhe(modo.modo, async () => id, modo.esforco); return false; }
                    return true;
                }) }}
                    assinaturas={{ conversa, valor: fonte ? null : assin?.id ?? null, escolhe: (x) => void troca(async () => {
                        const id = conversa || await sessaoGarantida();
                        if (!id || id !== loja.id) return false;
                        const anterior = loja.assinatura[id] ?? null;
                        if (!await escolheAssinatura(x, id)) return false;
                        if (await largaFonte(id)) return true;
                        await escolheAssinatura(anterior, id);
                        return false;
                    }), causa, esforco: modo.esforco,
                    // D1027: o esforço da conversa vale também para a assinatura (Claude Code e Codex aceitam; o Codex diz o que usou)
                    mudaEsforco: (e) => void troca(async () => { const id = conversa || await sessaoGarantida(); return !!id && id === loja.id && !!await modo.escolhe(modo.modo, async () => id, e); }) }} />
                <GrupoFontes conversa={conversa} garante={sessaoGarantida} fecha={() => setAberto(false)} troca={troca}
                    preferencia={modo.esforco} antes={async (id) => !loja.assinatura[id] || escolheAssinatura(null, id)} causa={causa} />
            </div>
        </>}
    </span>;
}

const falta = (ms: number) => { const m = Math.max(0, Math.ceil(ms / 60e3)); return m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}` : `${m} min`; };
/** Chave de modo da conversa: "Escreve com aprovação" (padrão de fábrica; cai para "Só leitura" só se a pasta de trabalho não estiver pronta) ou "Controle total" (D512: desligado por padrão, por conversa, com prazo;
 *  quem decide o que passa sem cartão é o servidor). Ligado, o próprio botão é o selo, com o tempo que resta. Se a escrita não pode ligar, diz o que falta. */
function Modo({ h, estado: estadoRecebido, temRascunho }: { h: Proj | null; estado: EstadoH | null; temRascunho: boolean }) {
    const [estadoConferido, setEstadoConferido] = useState<EstadoH | null>(null);
    const [ponteDisponivel, setPonteDisponivel] = useState(true);
    const estado = estadoConferido || estadoRecebido;
    const fonteModo = useFonte(/^s_[a-f0-9]{16}$/.test(loja.id) ? loja.id : ''), soTextoFora = !!fonteModo && !fonteModo.local && !fonteModo.ferramentas; // D994 (1)
    const [aberto, setAberto] = useState(false), [prazo, setPrazo] = useState('conversa');
    const [areaTrabalho, setAreaTrabalho] = useState<{ preparar: boolean; raiz: string; motivos: string[] } | null>(null);
    const [preparando, setPreparando] = useState(false), [resultado, setResultado] = useState<{ texto: string; pronta: boolean } | null>(null);
    const contextoPreparo = useRef({ aberto, temRascunho });
    contextoPreparo.current = { aberto, temRascunho };
    useEffect(() => () => { contextoPreparo.current.aberto = false; }, []);
    useEffect(() => { if (aberto) void pega<{ preparar: boolean; raiz: string; motivos: string[] }>('h/area').then(setAreaTrabalho, () => setAreaTrabalho(null)); }, [aberto]);
    useEffect(() => { if (aberto) void pega<EstadoH>('h/estado').then(e => { setEstadoConferido(e); setPonteDisponivel(true); }, () => setPonteDisponivel(false)); }, [aberto]);
    const preparar = async () => {
        setPreparando(true);
        const sessao = loja.id;
        try {
            const r = await mandaApi<{ feito: string; lancador: boolean }>('h/area/preparar', {});
            setResultado({ texto: r.feito, pronta: true });
            setAreaTrabalho(null);
            void pega<EstadoH>('h/estado').then(setEstadoConferido, () => {}); // r24: a pasta recém-criada destrava o Controle total sem reabrir o app
            const atual = contextoPreparo.current;
            if (r.lancador && atual.aberto && !atual.temRascunho && !loja.enviando && sessao === loja.id) {
                // Reusa a recarga do serviço próprio da janela. Se começou outro turno, a ponte deixa a janela intacta.
                try {
                    await mandaApi('o2/saude/consertar', { id: 'reiniciar' });
                    setResultado({ texto: 'Pasta preparada. O serviço vai reabrir. Se a janela não voltar, feche e abra o app.', pronta: true });
                } catch { /* mantém a instrução de reabertura explícita */ }
            }
        } catch (e) { setResultado({ texto: erroLegivel(e), pronta: false }); }
        finally { setPreparando(false); }
    };
    useEsc(aberto, () => setAberto(false));
    const total = h?.modo === 'controle_total' && h.controle ? h.controle : null, agora = useAgora(20_000), resta = !total ? 0 : total.ate == null ? Infinity : total.ate - agora;
    useEffect(() => { if (total && resta <= 0) relerConversa(); }, [total, resta]); // o prazo acabou: o servidor já voltou ao modo anterior, a tela só relê
    const ct = estado?.controle, pastas = (ct?.pastas || []).map(casa).join(' e ') || 'as pastas permitidas';
    // D1020: conversa ainda sem sessão mostra o modo com que ela vai nascer (o servidor diz qual), não "Só leitura" por falta de dado.
    const modoAtual = h?.modo ?? estado?.modo_padrao ?? 'leitura';
    const escreve = modoAtual === 'escrita_aprovada', pode = ponteDisponivel && !!estado?.escrita, parada = !h || h.status === 'idle';
    const semEscrita = !ponteDisponivel ? 'O serviço local não respondeu. A escrita permanece indisponível.' : `A escrita não liga: ${areaTrabalho?.motivos.length ? areaTrabalho.motivos.join('; ') : estado?.motivos.join('; ') || 'o serviço local não respondeu'}.`;
    const opcao = (modo: Proj['modo'], nome: string, sub: string, travada: boolean) => <button role="radio" aria-checked={modoAtual === modo && !(modo === 'controle_total' && total?.bypass)} disabled={travada || !parada}
        onClick={() => { setAberto(false); if (modoAtual !== modo) void (modo === 'controle_total' ? ligaControle(prazo) : mudaModo(modo)); }} className="w-full text-left flex gap-2.5 px-2 py-2 rounded-k-sm hover:bg-koema-line/[0.06] disabled:opacity-50 disabled:hover:bg-transparent">
        <span className="w-4 shrink-0 pt-0.5 text-koema-accent">{modoAtual === modo && !(modo === 'controle_total' && total?.bypass) && <Check size={14} />}</span>
        <span className="min-w-0"><span className="block text-k-sm font-medium text-koema-text">{nome}</span><span className="block k-meta [overflow-wrap:anywhere]">{sub}</span></span></button>;
    return <span className="relative min-w-0 flex">
        <button onClick={() => setAberto((x) => !x)} aria-expanded={aberto} aria-haspopup="dialog" {...(total ? { 'data-selo-controle': true } : {})} title={total ? 'Controle total ligado nesta conversa: abrir para ver o que libera ou desligar' : 'O que a Koema pode fazer nesta conversa'}
            className={`min-w-0 h-7 -mx-1.5 px-1.5 flex items-center gap-1.5 rounded-k-sm hover:text-koema-text hover:bg-koema-line/[0.06] ${total ? 'text-koema-warn font-medium' : escreve ? 'text-koema-text' : ''}`}>
            {total ? <Unlock size={13} className="shrink-0" /> : escreve ? <PenLine size={13} className="shrink-0" /> : <ShieldCheck size={13} className="shrink-0" />}
            <span className="truncate">{total ? <>{total.bypass ? 'Sem cartão' : 'Controle total'} · <span role="timer">{resta === Infinity ? 'sem prazo' : `resta ${falta(resta)}`}</span></> : escreve ? 'Escreve com aprovação' : 'Só leitura'}</span><ChevronDown size={12} className="shrink-0" /></button>
        {aberto && <>
            <button aria-hidden tabIndex={-1} className="fixed inset-0 z-40 cursor-default" onClick={() => setAberto(false)} />
            <div role="dialog" aria-label="Permissão desta conversa" className="k-shell z-50 fixed left-4 right-4 bottom-24 sm:left-auto sm:right-4 sm:w-[360px] overflow-y-auto overflow-x-hidden p-2 text-left" style={{ maxHeight: '70vh' }} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setAberto(false); } }}>
                <div role="radiogroup" aria-label="Permissão desta conversa">
                    {opcao('leitura', 'Só leitura', 'Consulta a memória, o quadro, as decisões, os agentes e o motor. Não altera nada.', false)}
                    {opcao('escrita_aprovada', 'Escreve com aprovação', `Pode gravar arquivos na pasta ${estado?.raiz || areaTrabalho?.raiz || 'conferida pelo servidor'}. Cada gravação pede o seu OK antes.`, !pode)}
                    {opcao('controle_total', 'Controle total', `Sem pedir: ler, gravar, editar e mover arquivo de texto em ${pastas}${ct?.caixa ? ' e rodar comando na caixa de areia' : ''}. Tudo o que vai aos terminais do app pede cartão. Nunca libera: sudo, enviar mensagem, publicar, instalar ou baixar, credencial e a produção do app.`, !pode || !ct?.disponivel)}
                    {/* 1.1.31 · bypass: Controle total sem cartão para nada (terminal, retomada automática, fora do plano); a jaula de arquivo continua. */}
                    <button role="radio" aria-checked={!!total?.bypass} disabled={!pode || !ct?.disponivel || !parada || !!total?.bypass} data-modo-bypass
                        onClick={() => { setAberto(false); void ligaControle(prazo, true); }} className="w-full text-left flex gap-2.5 px-2 py-2 rounded-k-sm hover:bg-koema-line/[0.06] disabled:opacity-50 disabled:hover:bg-transparent">
                        <span className="w-4 shrink-0 pt-0.5 text-koema-accent">{total?.bypass && <Check size={14} />}</span>
                        <span className="min-w-0"><span className="block text-k-sm font-medium text-koema-warn">Sem cartão (bypass)</span><span className="block k-meta [overflow-wrap:anywhere]">Faz tudo sem perguntar, inclusive digitar nos terminais do app e seguir sozinha na retomada. Continua barrado: caminho de controle, segredo e mod que exige cartão. Com prazo; tecla enviada não se desfaz.</span></span></button>
                </div>
                {/* D994 (1): fonte de fora só texto não recebe ferramenta nenhuma; o bypass ligado aqui não muda o que ela pode fazer */}
                {soTextoFora && <p data-bypass-nao-vale role="note" className="mx-2 my-1.5 pl-[26px] text-k-sm text-koema-warn [overflow-wrap:anywhere]">Não vale nesta fonte: ligue as ferramentas no seletor de modelo.</p>}
                {/* núcleo 2 · o que a caixa de areia deixa e o que não deixa, em uma frase; com a chave desligada, diz que nenhum comando roda sem cartão */}
                {pode && ct?.disponivel && <p data-caixa-explica className="mx-2 my-1.5 pl-[26px] k-meta [overflow-wrap:anywhere]">{ct.caixa
                    ? `Caixa de areia: o comando roda num processo isolado que lê e grava só em ${pastas}; não tem rede, não vê a sua casa e não altera as guardas do app nem a pasta .git.`
                    : 'Caixa de areia desligada nesta instalação: nenhum comando roda sem cartão.'}</p>}
                {pode && ct?.disponivel && (total
                    ? <p className="mx-2 my-1.5 pl-[26px] flex flex-wrap items-center gap-x-2 text-k-sm text-koema-text"><span>Ligado às {hora(total.desde)} ({ct.prazos.find((z) => z.id === total.prazo)?.nome || total.prazo}); {resta === Infinity ? 'sem prazo' : `resta ${falta(resta)}`}.</span>
                        <button className="text-koema-accent underline" onClick={() => { setAberto(false); void desligaControle(); }}>Desligar agora</button></p>
                    : <label className="mx-2 my-1.5 pl-[26px] flex flex-wrap items-center gap-2 k-meta">O Controle total vale
                        <select value={prazo} onChange={(e) => setPrazo(e.target.value)} disabled={!parada} className="h-8 px-2 rounded-k-sm bg-koema-line/[0.07] text-k-sm text-koema-text">{ct.prazos.map((z) => <option key={z.id} value={z.id}>{z.nome}</option>)}</select></label>)}
                {!total && h?.controle_fim && <p role="status" className="mx-2 my-1.5 pl-[26px] k-meta">O Controle total terminou às {hora(h.controle_fim.em)}: {h.controle_fim.motivo}.</p>}
                <RuntimeArea />
                {ponteDisponivel && areaTrabalho?.preparar && !resultado?.pronta && <button disabled={preparando || !parada} onClick={() => void preparar()} className="mx-2 my-2 text-koema-accent underline">Preparar pasta de trabalho</button>}
                {resultado && <p role="status" data-preparo-resultado className="mx-2 my-2 text-k-sm">{resultado.texto}</p>}
                {pode && ct && !ct.disponivel && <p role="note" data-controle-travado className="mx-2 my-1.5 pl-[26px] text-k-sm text-koema-text [overflow-wrap:anywhere]">{areaTrabalho?.preparar
                    ? 'O Controle total ainda está desligado porque a pasta de trabalho não está pronta. Para destravar, use "Preparar pasta de trabalho" logo abaixo.'
                    : 'O Controle total não pôde ligar: nenhuma pasta de trabalho passou na conferência de segurança. Para destravar, ajuste a pasta de trabalho em Configurações e abra esta conversa de novo.'}</p>}
                {!pode && <p role="note" className="mx-2 my-1.5 text-k-sm text-koema-text">{semEscrita}</p>}
                {pode && !parada && <p className="mx-2 my-1.5 k-meta">Dá para trocar quando a resposta em curso terminar.</p>}
            </div>
        </>}
    </span>;
}

/** O que `POST p/comando` devolve para `/predador <alvo>`: o reconhecimento (por fora, sem abrir conteúdo) e o pedido de abertura pronto. */
interface ComandoP { texto_exato?: string; itens: { n: number; tipo: string; nome: string | null }[]; ja_visto: { caso: string; pasta: string }[]; abrir: { rota: string; corpo: unknown } }
const saudacao = () => { const h = new Date().getHours(); return h < 5 ? 'Boa noite' : h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite'; };
const MOTIVO_FILA: Record<string, string> = { parar: 'você parou a resposta', erro: 'a resposta falhou', reinicio: 'o app reiniciou no meio' };

export default function Conversa() {
    const v = useVivo(), { motor, carregou } = v;
    const { chat, h, arvore, ctx, estado, anexos, velha, enviando } = useLoja();
    const a = motor?.ativos?.[0], enterEnvia = usePrefs().enter === 'envia';
    const [opcoes, setOpcoes] = useState(false);
    const botaoOpcoes = useRef<HTMLButtonElement>(null), painelOpcoes = useRef<HTMLDivElement>(null);
    useEffect(() => { if (opcoes) painelOpcoes.current?.focus(); }, [opcoes]);
    useEffect(() => { setOpcoes(false); setDitado(''); }, [loja.id]);
    const voz = useRota<VozE>('voz/estado', 30000);
    const [ditado, setDitado] = useState(''); // onda modelos (item 4): a linha do ditado (estado, motivo de não gravar, "revise antes de enviar")
    const [texto, setTexto] = useState(() => { const r = loja.rascunho; loja.rascunho = ''; return r; }); // começa com o contexto deixado por outra tela, se houver
    useEffect(() => { if (!texto) setDitado((d) => (d.startsWith('Texto ditado') ? '' : d)); }, [texto]); // enviado ou apagado: a linha "revise antes de enviar" sai
    const fio = useRef<HTMLDivElement>(null), area = useRef<HTMLTextAreaElement>(null), arquivo = useRef<HTMLInputElement>(null);
    // Assinatura (D503): escolhida no seletor, responde fora do harness (sem ferramentas, sem fila). `pode` = há quem responda.
    const assin = loja.assinatura[loja.id], fioA = loja.fioA[loja.id] || [], respondendoA = fioA.some((x) => x.estado === 'andando');
    const cf = /^s_[a-f0-9]{16}$/.test(loja.id) ? loja.id : '', fonte = useFonte(cf), ef = estadoFonte(cf); // conselho 2 (3): sem saber quem responde, não envia
    // Onda 29c (defeito 2): "Automático" sem modelo local carregado e sem assinatura/fonte escolhidas à mão caía sempre no erro
    // "sem modelo para responder", mesmo com uma assinatura conectada no ar — o seletor só olhava `a`. Agora, nesse caso, a tela
    // pergunta ao servidor a mesma regra que `gerarFluxo` usa (fonte ligada → assinatura conectada → erro) ANTES de desistir.
    const semEscolhaExplicita = !a && !assin && !fonte;
    const auto = useRota<AutoResp>(semEscolhaExplicita && cf ? `modelos/automatico?conversa=${cf}` : null).dado;
    const resolvida = semEscolhaExplicita && auto && auto.tipo !== 'erro' ? auto : null;
    const [portatil,setPortatil] = useState<boolean|null>(null);
    useEffect(()=>garantePortatil(pega,setPortatil),[]);
    const pode = !conferindoAssinatura() && !loja.assinaturaErro[loja.id] && (!!a || !!assin || !!fonte || !!resolvida);
    useEffect(() => { invalidaFonte(cf); }, [cf]); // ao abrir a conversa, o servidor diz de novo quem responde (a escolha pode ter mudado fora desta janela)
    const predador = /^\s*\/predador(\s|$)/.test(texto); // conselho 2 (6): este comando não chama modelo; vale sem motor
    const ocupadaH = !!h && h.status !== 'idle', ocupada = ocupadaH || respondendoA, fila = h?.fila.itens || [], tetoFila = estado?.limites.fila ?? 5;
    const pedido = h?.aprovacoes.find((x) => x.estado === 'pendente'), pergunta = h?.perguntas?.find((x) => x.estado === 'pendente'), plano = h?.plano.atual, tarefas = plano?.estado === 'encerrado' ? [] : h?.tarefas || []; // plano encerrado leva a lista dele junto
    const objetivoTexto = h?.objetivo?.texto || null;
    const objetivoEstado = h?.objetivo?.estado || null;
    // Cartão pendente fora de foco: o app pisca na barra e avisa pelo sistema (minimizada, a janela não desenha o cartão).
    useEffect(() => { api?.send('janela', pedido ? 'cartao:pendente' : 'cartao:livre'); }, [pedido?.call_id, pedido?.turno]);
    // Esc para a resposta em curso (cartão, diálogo, menu e campo de busca abertos tratam o próprio Esc antes)
    useEffect(() => {
        const f = (e: KeyboardEvent) => { if (e.key === 'Escape' && (loja.enviando || loja.h?.status === 'running' || loja.fioA[loja.id]?.some((x) => x.estado === 'andando')) && !document.querySelector('[role=alertdialog], [role=dialog], [role=menu]')) void para(); };
        window.addEventListener('keydown', f); return () => window.removeEventListener('keydown', f);
    }, []);
    // Onda uso diário (item 6): aberta pela busca, a conversa fica parada no turno achado até chegar turno novo (a rolagem para o fim espera).
    const segura = useRef<number | null>(null);
    useEffect(() => { const n = loja.h?.turnos.length ?? 0; if (segura.current !== null && segura.current === n) return; segura.current = null; fio.current?.scrollTo({ top: fio.current.scrollHeight }); });
    useEffect(() => { if (!ocupada && !pedido && plano?.estado !== 'proposto') area.current?.focus(); }, [ocupada, pedido, plano?.estado, loja.id]); // eslint-disable-line react-hooks/exhaustive-deps
    const modsAtivos = useModsAtivos();
    const [comandoEscolhido, setComandoEscolhido] = useState(0), [fechouComandos, setFechouComandos] = useState(false);
    const comandosSugeridos = !fechouComandos && /^\/[a-z0-9-]*$/.test(texto) ? (modsAtivos.dado?.comandos ?? []).filter((c) => c.barra.startsWith(texto.slice(1))).slice(0, 12) : [];
    const escolherComando = (i: number) => { const c = comandosSugeridos[i]; if (!c) return; setTexto(c.campos.length ? `/${c.barra} ` : c.modelo); setFechouComandos(true); area.current?.focus(); };
    const limpaCampo = () => { setTexto(''); if (area.current) area.current.style.height = 'auto'; };
    // Ocupada, ou com fila esperando: o servidor põe na fila (a ordem se mantém). `ja` = enviar já (o turno em curso é guiado).
    const manda = async (t: string, ja = false) => {
        let base = t.trim(); const prontos = loja.anexos.filter((z) => !z.erro);
        // núcleo 2 (item 2) · comando de barra de um mod LIGADO: vira o texto-modelo. Sem `enviar` no manifesto (ou faltando campo), o texto vai ao
        // campo para você revisar; com `enviar`, segue como pedido seu, visível na conversa como qualquer mensagem.
        const doMod = barraDeMod(base, modsAtivos.dado?.comandos);
        if (doMod && !doMod.enviar) { setTexto(doMod.texto); window.setTimeout(() => { if (area.current) { area.current.style.height = 'auto'; area.current.style.height = `${Math.min(160, area.current.scrollHeight)}px`; area.current.focus(); } }, 0); return avisa(`Comando /${doMod.barra} (mod ${doMod.mod}): o texto está no campo. Revise e envie.`); }
        if (doMod) base = doMod.texto;
        // `/predador <alvo>`: nada vai a modelo nenhum. O servidor só reconhece o alvo; o caso nasce no clique de "Abrir caso" do cartão.
        if (/^\s*\/predador(\s|$)/.test(base)) { try { setCmd(await mandaApi<ComandoP>('p/comando', { texto: base })); limpaCampo(); } catch (x) { avisa(`Não deu: ${erroLegivel(x)}.`, true); } return; }
        // `/objetivo <texto>`: cria/atualiza a tarefa-objetivo e inicia o turno.
        if (/^\/objetivo\s+/.test(base)) { const objetivo = base.slice(10).trim(); if (!objetivo) return avisa('Use /objetivo seguido do texto do objetivo.', true); await mandaObjetivo(objetivo); limpaCampo(); return; }
        if (!base && !prontos.length) return;
        if (modeloPendente(loja.id)) return avisoModeloPendente();
        if (ef !== 'ok') return avisa(ef === 'erro' ? `A mensagem não saiu: não deu para saber quem responde esta conversa (${erroDaFonte(cf)}).` : 'Espere: conferindo quem responde esta conversa.', true);
        if(portatil===null) return avisa('Conferindo o modo do aplicativo.',true);
        if(portatil) {
            const sessao=await sessaoGarantida();
            if(!sessao)return;
            try {
                const destino=await mandaApi<{area:boolean;apta:boolean;motivo:string;via?:'local'|'assinatura'|'cartao'|'recusa';pastas?:{pasta:string}[]}>('h/area/destino',{sessao,texto:base});
                // D917 (r22, sem motor local): com o cartão da pasta o pedido segue pela assinatura (o servidor monta o contexto); sem cartão ou confidencial, só o motivo
                if(destino.area&&destino.via==='assinatura') {
                    if(!assin&&resolvida?.tipo!=='assinatura') return avisa('Escolha uma assinatura para este pedido: a pasta liberada só vai pela assinatura.',true);
                    avisa('O conteúdo da pasta que você pediu vai ao provedor da assinatura em uso.');
                } else if(destino.area) {
                    if(destino.via==='cartao'||destino.via==='recusa') return avisa(destino.motivo,true);
                    if(!destino.apta)return avisa(destino.motivo,true);
                    if(prontos.length)return avisa('Envie o pedido de área sem anexos neste incremento.',true);
                    if(await enviar(base,ja&&ocupadaH,[],[],true))limpaCampo();
                    return;
                }
            } catch(e) {return avisa(erroLegivel(e),true);}
        }
        if (!pode) return avisa('Sem modelo para responder: carregue um modelo, ou escolha uma assinatura ou uma fonte. Só o comando /predador funciona sem modelo.', true);
        if (loja.anexos.some((z) => z.enviando)) return avisa('Espere o anexo terminar de subir.', true);
        // Onda 29c (defeito 2): aplica a escolha automática (fonte ou assinatura) ANTES de decidir como enviar — `assin`/`fonte` acima
        // são do início deste render e não veem a escolha feita agora; por isso o envio abaixo usa `usaAssinaturaAgora`, não `assin`.
        if (resolvida?.tipo === 'assinatura') { if (!(await escolheAssinatura(resolvida.assinatura!))) return; }
        else if (resolvida?.tipo === 'fonte') { const f = resolvida.fonte!, modelo = f.modelos.find((m) => m.favorito)?.id ?? f.modelos[0]?.id ?? ''; if (modelo) await escolheFonte(loja.id, f, modelo); }
        const usaAssinaturaAgora = !!assin || resolvida?.tipo === 'assinatura';
        // r25: assinatura ocupada = fila desta janela (sai quando a resposta acabar); `ja` para a resposta e manda esta na frente
        if (assin && ocupada) { if (prontos.length) return avisa('Anexo só entra com a resposta parada: espere terminar, ou pare, e envie de novo.', true); if (ja) await para(); enfileiraA(base, ja); limpaCampo(); return; }
        // imagem: até 4, só com a conversa parada e só para o modelo local ou uma fonte; se não sair, texto e imagem continuam no compositor com o motivo
        const imgs = prontos.filter((z) => z.imagem);
        if (imgs.length > 4) return recusaDaImagem('até 4 imagens por mensagem: tire uma e envie de novo');
        if (imgs.length && (ocupadaH || fila.length)) return recusaDaImagem('imagem só entra com a conversa parada e a fila vazia: espere a resposta terminar (ou pare) e envie de novo');
        const guardaAnexos = loja.anexos, x = comAnexos(base || (imgs.length ? 'Veja a imagem.' : 'Veja o anexo.'));
        if (await (usaAssinaturaAgora ? enviarAssinatura(x, imgs) : enviar(x, ja && ocupadaH, imgs, guardaAnexos.flatMap((z) => (z.servidor && !z.erro ? [z.servidor] : []))))) limpaCampo(); else repoeAnexos(guardaAnexos);
    };
    // r25: solta a próxima da fila da assinatura quando a conversa fica livre (falha devolve a mensagem à frente da fila, parada)
    const filaAss = loja.filaA[loja.id], itensA = assin ? filaAss?.itens ?? [] : [];
    useEffect(() => {
        if (!assin || ocupada || pedido || loja.enviando) return;
        const x = proximaA(); if (!x) return;
        void enviarAssinatura(x.texto).then((ok) => { if (!ok) { enfileiraA(x.texto, true); loja.filaA[loja.id].pausada = true; avisa('A mensagem da fila não saiu; ela voltou para a fila, parada.', true); } });
    }, [assin, ocupada, pedido, itensA.length, filaAss?.pausada]);
    const semMotor = carregou && !a, vazio = chat.length === 0 && !h?.turnos.length && !fioA.length;
    const ultimo = h?.turnos.at(-1);
    // Sugestões do estado vazio: saem do que espera a pessoa agora (a mesma contagem da lateral), cada uma coberta por uma ferramenta de leitura.
    const e = espera(v);
    const sugestoes = [
        'O que precisa de mim agora?',
        e.decisoes ? `Resuma ${e.decisoes === 1 ? 'a decisão pendente' : `as ${e.decisoes} decisões pendentes`}` : 'Há alguma decisão pendente?',
        e.sessoes ? `O que ${e.sessoes === 1 ? 'a sessão parada espera' : `as ${e.sessoes} sessões paradas esperam`} de mim?` : 'Algum agente está travado?',
        'O que está comigo no quadro?',
    ];
    const feitas = tarefas.filter((x) => x.estado === 'feita').length, planejando = h?.plano.fase === 'planejando';
    const [verPlano, setVerPlano] = useState(false);
    const [cmd, setCmd] = useState<ComandoP | null>(null), tiposP = useRota<{ tipos: { id: string; nome: string }[] }>(cmd ? 'p/sobre' : null).dado?.tipos;
    const abreCaso = async () => { if (!cmd) return; try { const d = await mandaApi<{ caso: { id: string } }>(cmd.abrir.rota.replace(/^\/api\/k\//, ''), cmd.abrir.corpo); setCmd(null); window.location.assign(`#/predador/${d.caso.id}`); } catch (x) { avisa(`Não deu para abrir o caso: ${erroLegivel(x)}.`, true); } };
    const compositor = <>
        <Falado>{pedido ? 'A Koema pede a sua aprovação.' : plano?.estado === 'proposto' ? 'Há um plano para você revisar.' : respondendoA ? 'A assinatura está respondendo.' : ocupada ? 'A Koema está respondendo.' : ultimo ? (ultimo.estado === 'error' ? 'A resposta falhou.' : 'Resposta pronta.') : ''}</Falado>
        {tarefas.length > 0 && <details className="k-card mb-2 group/tf">
            <summary className="px-3.5 py-2 flex items-center gap-2 cursor-pointer list-none"><ListChecks size={14} className="text-koema-muted" /><span className="k-label">Tarefas · {feitas} de {tarefas.length}</span>
                <span className="min-w-0 flex-1 truncate text-k-xs text-koema-muted">{tarefas.find((x) => x.estado === 'em_andamento')?.texto || tarefas.find((x) => x.estado === 'pendente')?.texto || 'todas resolvidas'}</span><ChevronRight size={14} className="text-koema-faint transition-transform group-open/tf:rotate-90" /></summary>
            {tarefas.map((x) => <div key={x.n} className="k-rowline flex flex-wrap items-center gap-x-2 gap-y-1 px-3.5 py-1.5 text-k-sm">
                <span className={`min-w-0 flex-1 basis-[160px] break-words ${x.estado === 'feita' || x.estado === 'pulada' ? 'text-koema-faint line-through' : 'text-koema-text'}`}>{x.texto}</span>
                <span className="k-meta">{{ pendente: 'pendente', em_andamento: 'em andamento', feita: x.por === 'fabio' ? 'feita (marcada por você)' : 'feita', pulada: 'pulada' }[x.estado]}</span>
                {x.estado === 'feita' || x.estado === 'pulada' ? <button className="k-btn k-btn-sm k-btn-ghost" onClick={() => void marcaTarefa(x.n, 'pendente')}>Reabrir</button>
                    : <><button className="k-btn k-btn-sm k-btn-ghost" onClick={() => void marcaTarefa(x.n, 'feita')}>Marcar feita</button><button className="k-btn k-btn-sm k-btn-ghost" onClick={() => void marcaTarefa(x.n, 'pulada')}>Pular</button></>}
            </div>)}
        </details>}
        {/* O plano em vigor decide o que aparece como "fora do plano": fica a um clique, inteiro. */}
        {verPlano && plano?.estado === 'aprovado' && <section aria-label="Plano em vigor" className="k-card mb-2 px-3.5 py-2.5 max-h-64 overflow-y-auto">
            <p className="k-label">Plano em vigor</p><p className="mt-1 text-k-sm font-medium text-koema-text break-words">{plano.titulo}</p>
            <ol className="mt-1.5 space-y-1.5 text-k-sm">{plano.passos.map((p) => <li key={p.n} className="flex gap-2"><span className="k-meta w-4 shrink-0 text-right pt-0.5">{p.n}.</span><span className="min-w-0"><span className="block text-koema-text break-words">{p.texto}</span><span className="block k-meta break-words">{p.le.length ? `lê: ${p.le.join('; ')} · ` : ''}{p.escreve.length ? `grava: ${p.escreve.join('; ')}` : 'não grava nada'}</span></span></li>)}</ol>
            {(plano.pendencias.length > 0 || plano.riscos.length > 0) && <p className="mt-1.5 text-k-sm text-koema-muted break-words">{plano.pendencias.length ? `Pendências afetadas: ${plano.pendencias.join('; ')}. ` : ''}{plano.riscos.length ? `Riscos: ${plano.riscos.join('; ')}.` : ''}</p>}
            <p className="k-meta mt-1.5">Escrita que não está aqui aparece no cartão como “fora do plano”. Cada escrita continua pedindo o seu cartão.</p>
        </section>}
        {fila.length > 0 && <section aria-label="Fila de mensagens" className="k-card mb-2">
            <p className="px-3.5 pt-2.5 pb-1.5 flex flex-wrap items-center gap-x-2 gap-y-1" role="status">
                <span className="k-label">Na fila · {fila.length} (cabem {tetoFila})</span>
                <span className="text-k-xs text-koema-muted">{h?.fila.pausada ? `parada: ${MOTIVO_FILA[h.fila.motivo || ''] || h.fila.motivo || 'sem motivo informado'}` : 'saem em ordem quando a resposta terminar'}</span>
                {(h?.fila.pausada || !ocupada) && <button className="k-btn k-btn-sm ml-auto" onClick={() => void retoma()}>Retomar fila</button>}
            </p>
            {fila.map((f) => <div key={f.id} className="k-rowline flex flex-wrap items-center gap-x-2 gap-y-1 px-3.5 py-2">
                <span className="min-w-0 flex-1 basis-[140px] truncate text-k-sm text-koema-text" title={f.texto}>{semAnexos(f.texto)}</span>
                <span className="ml-auto flex items-center gap-1 shrink-0">
                    <button className="k-btn k-btn-sm" onClick={() => void guiaItem(f.id)}
                        title="Interrompe a resposta em curso no próximo ponto seguro e envia esta mensagem agora. As chamadas que não rodaram ficam marcadas como puladas.">{ocupada ? 'Enviar já (interrompe)' : 'Enviar agora'}</button>
                    <button className="k-btn k-btn-sm k-btn-ghost" onClick={() => { void tiraDaFila(f.id); setTexto(f.texto); area.current?.focus(); }}>Editar</button>
                    <button className="k-btn k-btn-sm k-btn-ghost" aria-label={`Tirar da fila: ${f.texto.slice(0, 60)}`} onClick={() => void tiraDaFila(f.id)}>Tirar</button>
                </span>
            </div>)}
        </section>}
        {itensA.length > 0 && <section aria-label="Fila de mensagens" data-fila-assinatura className="k-card mb-2">
            <p className="px-3.5 pt-2.5 pb-1.5 flex flex-wrap items-center gap-x-2 gap-y-1" role="status">
                <span className="k-label">Na fila · {itensA.length}</span>
                <span className="text-k-xs text-koema-muted">{filaAss?.pausada ? 'parada: você parou a resposta' : 'saem em ordem quando a resposta terminar'}</span>
                {filaAss?.pausada && <button className="k-btn k-btn-sm ml-auto" onClick={retomaA}>Retomar fila</button>}
            </p>
            {itensA.map((f) => <div key={f.id} className="k-rowline flex flex-wrap items-center gap-x-2 gap-y-1 px-3.5 py-2">
                <span className="min-w-0 flex-1 basis-[140px] truncate text-k-sm text-koema-text" title={f.texto}>{f.texto}</span>
                <span className="ml-auto flex items-center gap-1 shrink-0">
                    <button className="k-btn k-btn-sm" title="Para a resposta em curso e envia esta mensagem agora" onClick={() => { tiraDaFilaA(f.id); void (ocupada ? para() : Promise.resolve()).then(() => enfileiraA(f.texto, true)); }}>{ocupada ? 'Enviar já (interrompe)' : 'Enviar agora'}</button>
                    <button className="k-btn k-btn-sm k-btn-ghost" onClick={() => { tiraDaFilaA(f.id); setTexto(f.texto); area.current?.focus(); }}>Editar</button>
                    <button className="k-btn k-btn-sm k-btn-ghost" aria-label={`Tirar da fila: ${f.texto.slice(0, 60)}`} onClick={() => tiraDaFilaA(f.id)}>Tirar</button>
                </span>
            </div>)}
        </section>}
        {/* `/predador <alvo>` (onda de tela 1): o cartão de reconhecimento, no lugar do erro de envio; "Abrir caso" cria o caso e leva ao caderno dele. */}
        {cmd && <section aria-label="Comando /predador" data-comando-predador className="k-card mb-2 px-3.5 py-2.5 text-left space-y-1.5">
            <p className="text-k-sm text-koema-text">Comando /predador reconhecido. <span className="text-koema-muted">Nada foi enviado ao modelo e nenhum caso foi aberto ainda.</span></p>
            {cmd.itens.map((i) => <p key={i.n} className="text-k-sm text-koema-muted break-all"><span className="text-koema-text">{tiposP?.find((x) => x.id === i.tipo)?.nome || 'Alvo'}</span>{i.nome ? `: ${i.nome}` : ''}</p>)}
            {cmd.texto_exato ? <div data-texto-exato><p className="k-label">O caso abre com este texto</p><p className="text-k-sm text-koema-text whitespace-pre-wrap break-words">{cmd.texto_exato}</p></div> : null}
            {cmd.ja_visto.length > 0 && <p className="text-k-sm text-koema-muted break-words">Já visto em {cmd.ja_visto.map((j, k) => <span key={j.caso}>{k ? ', ' : ''}<a className="underline text-koema-text" href={`#/predador/${j.caso}`}>{j.pasta}</a></span>)}.</p>}
            <div className="flex flex-wrap gap-2 pt-0.5"><button className="k-btn k-btn-sm" onClick={() => setCmd(null)}>Cancelar</button><button className="k-btn k-btn-sm k-btn-primary" onClick={() => void abreCaso()}>Abrir caso</button></div>
        </section>}
        {/* Predador (INTEGRACAO.md 5.1): a Conversa só oferece o caminho; o caso nasce na tela do Predador, depois do reconhecimento e do clique dele. */}
        {/engole isto|\babsorve|faz o rea\b/i.test(texto) && <section aria-label="Abrir como caso do Predador?" className="k-card mb-2 px-3.5 py-2.5 flex flex-wrap items-center gap-x-3 gap-y-2 text-left">
            <p className="min-w-0 flex-1 basis-[220px] text-k-sm text-koema-text">Abrir como caso do Predador? <span className="text-koema-muted">O texto vai para a caixa do alvo; nenhum caso é aberto sozinho.</span></p>
            <button className="k-btn k-btn-sm" onClick={() => { pedidoPredador.texto = texto; window.location.assign('#/predador'); }}>Levar ao Predador</button>
        </section>}
        {/* Objetivo ativo: barra fixa acima do compositor */}
        {objetivoTexto && <div data-objetivo-ativo className="mb-2 rounded-k-md border border-koema-line/20 bg-koema-surface px-3 py-2 flex items-center gap-3">
            <div className="flex-1 min-w-0">
                <p className="text-k-xs font-medium text-koema-text truncate">{objetivoTexto}</p>
                <p className="text-k-xs text-koema-muted">{objetivoEstado === 'andando' ? 'Andando' : objetivoEstado === 'parou' ? 'Parou' : objetivoEstado === 'pausado' ? (h?.objetivo?.nota || 'Pausado: espera você') : objetivoEstado === 'esperando' ? 'Esperando você' : objetivoEstado}</p>
            </div>
            {objetivoEstado !== 'concluido' && <button className="k-btn k-btn-sm" onClick={async () => { if (await confirma({ titulo: 'Encerrar objetivo?', linhas: ['A tarefa vai para "Concluídas". A conversa continua normal.'], rotulo: 'Encerrar' })) { await encerraObjetivo(); } }}>Encerrar objetivo</button>}
        </div>}
        {/* onda 19b: soltar aqui um arquivo do computador anexa; um arquivo arrastado da tela Arquivos entra citado pelo caminho */}
        <div data-compositor className="rounded-[16px] border border-koema-line/[0.14] bg-koema-surface px-3.5 pt-3 pb-2 focus-within:border-koema-line/30 text-left"
            onDragOver={(ev) => { if (ev.dataTransfer.types.includes('Files') || ev.dataTransfer.types.includes('application/x-koema-arquivo')) ev.preventDefault(); }}
            onDrop={(ev) => {
                const caminho = ev.dataTransfer.getData('application/x-koema-arquivo');
                if (!caminho && !ev.dataTransfer.files.length) return;
                ev.preventDefault();
                if (caminho) { setTexto((a) => `${a.trim() ? `${a.trimEnd()} ` : ''}Sobre o arquivo ${caminho}: `); area.current?.focus(); } else [...ev.dataTransfer.files].slice(0, 5).forEach(anexa);
            }}>
            {anexos.length > 0 && <ul aria-label="Anexos desta mensagem" className="mb-2 flex flex-wrap items-end gap-1.5">{anexos.map((x) => x.imagem ? <li key={x.id} data-miniatura className="relative" title={`${x.nome}: vai como imagem nesta mensagem`}>
                <img src={x.imagem.url} alt={x.nome} className="h-14 w-14 rounded-k-md object-cover border border-koema-line/15 bg-koema-line/[0.05]" />
                <button className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full border border-koema-line/20 bg-koema-surface text-koema-text flex items-center justify-center hover:bg-koema-line/10" aria-label={`Tirar a imagem ${x.nome}`} onClick={() => tiraAnexo(x.id)}><X size={12} /></button></li>
                : <li key={x.id} className={`max-w-full inline-flex items-center gap-1.5 pl-2.5 pr-1 h-7 rounded-k-md border text-k-xs ${x.erro ? 'border-koema-danger/40 text-koema-danger' : 'border-koema-line/15 text-koema-text'}`} title={x.erro || x.aviso || (x.cortado ? 'Só o começo do texto foi lido' : 'Lido: o texto entra na mensagem')}>
                <span className="truncate max-w-[180px]">{x.nome}</span><span className="text-koema-muted truncate max-w-[220px]">{x.enviando ? 'subindo…' : x.erro ? `não entrou: ${x.erro}` : x.aviso ? x.aviso : x.cortado ? 'só o começo' : 'lido'}</span>
                <button className="w-5 h-5 rounded flex items-center justify-center hover:bg-koema-line/10" aria-label={`Tirar o anexo ${x.nome}`} onClick={() => tiraAnexo(x.id)}><X size={12} /></button></li>)}</ul>}
            {ef === 'erro' && <p role="alert" data-fonte-erro className="mb-2 text-k-sm text-koema-danger break-words">Não deu para saber quem responde esta conversa ({erroDaFonte(cf)}): nada é enviado até isso se resolver. <button className="underline" onClick={() => invalidaFonte(cf)}>Tentar de novo</button></p>}
            {ditado && <p role="status" data-ditado-aviso className="mb-2 text-k-sm text-koema-muted break-words">{ditado}</p>}
            {loja.recusaImagem && <p role="alert" data-recusa-imagem className="mb-2 text-k-sm text-koema-danger break-words">A mensagem não saiu: {loja.recusaImagem}. O texto e a imagem continuam aqui.</p>}
            {!loja.recusaImagem && anexos.some((x) => x.imagem) && <p className="mb-2 k-meta">A imagem vale só nesta mensagem: a seguinte não a reenvia, e “Refazer” reenvia só o texto.</p>}
            {!!comandosSugeridos.length && <ul role="listbox" aria-label="Comandos disponíveis" id="comandos-pessoais" className="mb-2 space-y-1" data-menu-comandos>{comandosSugeridos.map((c, i) => <li key={`${c.mod}:${c.barra}`}><button id={`comando-pessoal-${i}`} type="button" role="option" aria-selected={i === comandoEscolhido % comandosSugeridos.length} className={`w-full text-left k-btn ${i === comandoEscolhido % comandosSugeridos.length ? 'bg-koema-line/[0.07]' : 'k-btn-ghost'}`} onClick={() => escolherComando(i)}>/{c.barra} · {c.descricao}</button></li>)}</ul>}
            <BuscaComOrigem key={loja.id} aoUsar={trecho => { setTexto(a => a.trim() ? `${a.trimEnd()}

${trecho}` : trecho); area.current?.focus(); }} />
            <textarea ref={area} rows={vazio ? 2 : 1} value={texto} aria-controls={comandosSugeridos.length ? 'comandos-pessoais' : undefined} aria-activedescendant={comandosSugeridos.length ? `comando-pessoal-${comandoEscolhido % comandosSugeridos.length}` : undefined} onKeyDownCapture={(e) => { if (!comandosSugeridos.length) return; if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setFechouComandos(true); } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); setComandoEscolhido((n) => (n + (e.key === 'ArrowDown' ? 1 : comandosSugeridos.length - 1)) % comandosSugeridos.length); } else if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey) { e.preventDefault(); e.stopPropagation(); escolherComando(comandoEscolhido % comandosSugeridos.length); } }} onInput={() => { setFechouComandos(false); setComandoEscolhido(0); }} disabled={ef === 'carregando' || ef === 'trocando'} aria-label="Mensagem" placeholder={ef === 'erro' ? 'Envio parado · o comando /predador funciona assim mesmo' : ef !== 'ok' ? 'Conferindo quem responde…' : !pode ? (portatil ? 'Peça uma leitura da área ou configure um modelo' : 'Sem modelo carregado · o comando /predador funciona assim mesmo') : assin ? (respondendoA ? `${assin.nome} está respondendo` : `Pergunte a ${assin.nome}`)
                // onda 29c (defeito 2): "Automático" sem modelo local, mas com para onde cair — diz a verdade (quem vai responder), em vez de "sem modelo"
                : resolvida ? `Sem modelo local carregado · respondo por ${resolvida.tipo === 'assinatura' ? `${resolvida.assinatura!.nome}, da sua assinatura` : resolvida.fonte!.nome}`
                : ocupada ? (enterEnvia ? 'Enter põe na fila · Ctrl+Enter envia já' : 'Ctrl+Enter põe na fila') : h?.plano.fase === 'planejando' ? 'Diga o que planejar' : 'Pergunte à Koema'}
                className="w-full resize-none bg-transparent outline-none text-koema-text placeholder:text-koema-faint max-h-40 touch-manipulation"
                onChange={(ev) => { setTexto(ev.target.value); ev.target.style.height = 'auto'; ev.target.style.height = `${Math.min(160, ev.target.scrollHeight)}px`; }}
                onPaste={(ev) => { if (ev.clipboardData.files.length) { ev.preventDefault(); [...ev.clipboardData.files].slice(0, 5).forEach(anexa); } }}
                // Preferência "Tecla Enter": envia (Shift+Enter quebra; Ctrl+Enter envia já) ou quebra linha (Ctrl+Enter envia)
                onKeyDown={(ev) => { const ctrl = ev.ctrlKey || ev.metaKey; if (ev.key === 'Enter' && !ev.shiftKey && (enterEnvia || ctrl)) { ev.preventDefault(); void manda(texto, enterEnvia && ctrl); } }} />
            <div className="mt-1 flex items-center gap-2">
                <input ref={arquivo} type="file" multiple hidden accept=".txt,.md,.csv,.tsv,.json,.log,.pdf,.png,.jpg,.jpeg,.webp,.docx,.xlsx,.pptx" onChange={(ev) => { [...(ev.target.files || [])].slice(0, 5).forEach(anexa); ev.target.value = ''; }} />
                <button disabled={!pode} onClick={() => arquivo.current?.click()} className="-ml-1.5 w-8 h-8 rounded-full flex items-center justify-center text-koema-muted hover:text-koema-text hover:bg-koema-line/[0.07] disabled:opacity-40 touch-manipulation" aria-label="Anexar arquivo" title="Anexar arquivo (texto e PDF são lidos; imagem vai ao modelo, se ele lê imagem; planilha .xlsx é lida por aba e intervalo quando você pedir)"><Plus size={18} /></button>
                <VozArquivo key={loja.id} voz={voz.dado} inserir={(t) => { setTexto(a => anexaTranscricao(a, t)); area.current?.focus(); }} />
                <Ditado key={loja.id} voz={voz} poe={(t) => { setTexto((a) => (a.trim() ? `${a.trimEnd()} ${t}` : t)); area.current?.focus(); }} avisaLinha={setDitado} />
                <Modelos atual={a?.id} />
                <Modo h={h} estado={estado} temRascunho={!!texto || !!loja.anexos.length} />
                {ocupada && texto.trim() && <span className="ml-auto flex items-center gap-1">
                    <button data-por-na-fila className="k-btn k-btn-sm" title="Guarda na fila; sai quando a resposta em curso terminar" onClick={() => void manda(texto)}>Pôr na fila</button>
                    <button data-enviar-ja className="k-btn k-btn-sm k-btn-primary" title="Interrompe a resposta em curso e envia esta agora" onClick={() => void manda(texto, true)}>Enviar já</button>
                </span>}
                {ocupada ? <button title="Parar (a fila fica guardada, parada)" aria-label="Parar a resposta" onClick={() => void para()} className="ml-auto w-8 h-8 shrink-0 rounded-full bg-koema-text text-koema-bg flex items-center justify-center touch-manipulation"><Square size={12} fill="currentColor" /></button>
                    : <button title="Enviar" aria-label="Enviar" disabled={(!pode && !portatil && !predador) || (ef !== 'ok' && !predador) || enviando || (!texto.trim() && !anexos.some((x) => !x.erro && !x.enviando))} onClick={() => void manda(texto)} className="ml-auto w-8 h-8 shrink-0 rounded-full k-btn-primary flex items-center justify-center disabled:opacity-40 touch-manipulation"><ArrowUp size={16} /></button>}
            </div>
        </div>
        <div className="mt-1.5 flex justify-end gap-1.5 text-k-xs text-koema-muted">
            <BotaoTerminal />
            <button ref={botaoOpcoes} aria-expanded={opcoes} aria-controls="opcoes-conversa" aria-haspopup="dialog" onClick={() => setOpcoes((x) => !x)} className="k-btn k-btn-sm" aria-label="Opções da conversa">Opções <ChevronDown size={12} /></button>
        </div>
        {opcoes && <button aria-hidden="true" tabIndex={-1} className="fixed inset-0 z-20 cursor-default" onClick={() => setOpcoes(false)} />}
        <div ref={painelOpcoes} hidden={!opcoes} role={opcoes ? 'dialog' : undefined} tabIndex={-1} id="opcoes-conversa" aria-label="Opções da conversa" className="k-shell fixed z-30 bottom-24 right-4 md:right-8 w-[min(420px,calc(100vw-32px))] max-h-[70vh] overflow-y-auto p-4 text-k-sm text-koema-muted"
            onKeyDown={(e) => { if (e.key === 'Escape' && (e.target as HTMLElement).closest('[role=dialog]') === e.currentTarget) { e.stopPropagation(); setOpcoes(false); botaoOpcoes.current?.focus(); } }}>
            <p className="k-label mb-2">Opções da conversa</p>
            <section aria-label="Tarefa" className="mb-3 space-y-1">
                <p className="k-label">Tarefa</p>
                {h && loja.id && <TarefaDaConversa sessao={loja.id} turnos={h.turnos.length} parada={h.status === 'idle'} />}
                {!h?.turnos.length && <p className="k-meta">Acompanhar como tarefa fica disponível após a primeira mensagem.</p>}
                <a className="text-koema-accent underline" href="#/agentes/tarefas">Ver todas as tarefas</a>
            </section>
            <section aria-label="Planejamento" className="mb-3"><p className="k-label mb-1">Planejamento</p>
                <button role="switch" aria-checked={planejando} disabled={ocupada || h?.plano.fase === 'executando'} onClick={() => void mudaPlanejar(!planejando)}
                    title={h?.plano.obrigatorio ? 'Ligado pelo servidor: este pedido passou do limite de escritas sem plano. Desligar dispensa o plano.' : 'Planejar antes: a Koema só lê e propõe um plano; nada é gravado até você aprovar'}
                    className={`h-7 px-2 inline-flex items-center gap-1.5 rounded-k-sm text-k-xs disabled:opacity-50 ${planejando ? 'bg-koema-accent/15 text-koema-accent font-medium' : 'text-koema-muted hover:text-koema-text hover:bg-koema-line/[0.07]'}`}><ListChecks size={13} />Planejar antes</button>
            </section>
            <p className="k-label">Destino e privacidade</p>
        <div className="mt-1.5 flex items-center gap-x-3.5 gap-y-2 flex-wrap text-k-xs text-koema-muted text-left">
            {modeloPendente(loja.id) && <span data-troca-modelo-pendente role="status">Aplicando a escolha do modelo ou do esforço. Seu rascunho fica aqui.</span>}
            {assin?.nuvem || (fonte && !fonte.local) ? <span data-fora className="flex items-center gap-1.5 text-koema-text" title={`Com ${fonte ? fonte.nome : assin!.nome} a conversa sai deste computador: as mensagens vão para ${fonte ? 'o endereço da fonte' : 'o serviço da assinatura'}`}><Cloud size={13} />{fonte ? 'Fora desta máquina' : 'Nuvem'}</span>
                : ef !== 'ok' ? <span data-destino-pendente className="flex items-center gap-1.5" title="Ainda não se sabe quem responde esta conversa: nada é enviado até o servidor dizer">{ef === 'erro' ? 'destino não confirmado' : 'conferindo o destino…'}</span>
                : <span data-local className="flex items-center gap-1.5" title="A conversa roda neste computador; nada sai dele"><Laptop size={13} />Este computador</span>}
            {fonte?.esforco && <span data-esforco-atual title="Esforço de raciocínio pedido à fonte nesta conversa; muda no seletor de modelo">{`preferência de ${nomeEsforco(fonte.esforco)}`}</span>}
            {fonte && !fonte.local && <span data-so-texto className={fonte.ferramentas ? 'text-koema-warn' : ''} title={fonte.ferramentas ? 'Você ligou as ferramentas para esta fonte: o que a Koema ler para responder é enviado ao endereço dela' : 'Esta fonte fica fora desta máquina e recebe só o texto da conversa, a partir de quando passou a responder (nada de antes é enviado a ela): a Koema responde sem ferramentas. Para ligar, abra o seletor de modelo'}>{fonte.ferramentas ? 'com ferramentas' : 'só texto · só vê a conversa daqui em diante'}</span>}
            {/* M3 e M4: conversa marcada confidencial diz de onde veio a marca e quem responde agora (nunca o texto da mensagem) */}
            {!assin && causaDaMarca() && <span role="status" data-confidencial className="flex items-center gap-1.5 text-koema-warn" title="Conversa confidencial não vai para assinatura de nuvem: só modelo local responde"><Lock size={12} aria-hidden />Confidencial ({causaDaMarca()}): {a ? 'responde o modelo local' : 'nenhum modelo local carregado, escolha um'}</span>}
            <p className="k-label basis-full">Permissões</p>
            {plano?.estado === 'aprovado' && <span className="flex items-center gap-1.5 text-koema-text">Plano em vigor<button className="text-koema-accent" aria-expanded={verPlano} onClick={() => { setVerPlano((x) => !x); setOpcoes(false); }}>{verPlano ? 'Fechar' : 'Ver'}</button><button className="text-koema-accent" title="O plano aprovado deixa de valer; as escritas seguintes voltam a não ter plano" onClick={() => void confirma({ titulo: 'Encerrar o plano em vigor?', linhas: ['O plano aprovado deixa de valer e a lista de tarefas dele sai da conversa, inclusive as pendentes.', 'O que já foi feito continua feito. Não dá para desfazer: para ter plano de novo, peça outro.'], rotulo: 'Encerrar o plano', perigo: true }).then((ok) => { if (ok) void encerraPlano(plano); })}>Encerrar</button></span>}
            {!!h?.concessoes?.length && <span role="status" className="basis-full sm:basis-auto flex flex-wrap items-center gap-x-1.5 text-koema-text" title="Você respondeu “Nesta sessão” a um cartão desta conversa. Vale só aqui, e some se a conversa ler conteúdo de fora">
                Sem cartão nesta conversa: {h.concessoes.map((f) => semNomeTecnico(f)).join(', ')}{Object.values(h.concessoes_desde || {}).length ? ` · desde ${hora(Math.min(...Object.values(h.concessoes_desde!)))}` : ''}
                <button className="text-koema-accent underline" onClick={() => void cancelaNestaSessao()}>cancelar</button></span>}
            <p className="k-label basis-full">Entrega, memória e extensões</p>
            {h && <Entrega key={loja.id} sessao={loja.id} />}
            {/* onda 29c (defeito 1): soma as trocas com assinatura — elas não mexem em h.turnos, mas também entregam lembrança, e o painel tem de recarregar quando uma termina */}
            {h && <MemoriaVista sessao={loja.id} turnos={h.turnos.length + fioA.length} />}
            <PaineisDeMods />
            <p className="k-label basis-full">Contexto e uso</p>
            <Uso ctx={ctx} h={h} maq={motor?.maquina} />
        </div>
                <span className="k-meta block">{h?.plano.fase === 'planejando' ? (h.plano.obrigatorio ? 'plano exigido: passou do limite de escritas sem plano' : 'planejando: só leitura até você aprovar') : !enterEnvia ? 'Ctrl+Enter envia' : ocupada ? 'Shift+Enter quebra linha' : 'Enter envia · Shift+Enter quebra linha'}</span>
        </div>
    </>;
    // Vazia: pergunta curta e o compositor no meio da tela, sugestões logo abaixo. Com a primeira mensagem, o compositor desce para o pé.
    // Onda uso diário (item 6): veio da busca? Rola até a pergunta daquele turno e marca por 2 s.
    const nTurnos = h?.turnos.length ?? 0;
    useEffect(() => {
        const ir = loja.irTurno; if (!ir || ir.sessao !== loja.id || !nTurnos) return;
        const alvo = fio.current?.querySelector<HTMLElement>(`[data-turno="${ir.turno}"]`); loja.irTurno = null;
        if (!alvo) return;
        segura.current = nTurnos; alvo.scrollIntoView({ block: 'start' }); alvo.setAttribute('data-achado', ''); window.setTimeout(() => alvo.removeAttribute('data-achado'), 2000);
    }, [nTurnos]);
    if (vazio) return (
        <ComTerminal chamadas={h?.chamadas || []}><div className="h-full overflow-y-auto">
            <div className="k-coluna-central w-full max-w-[740px] min-h-full flex flex-col justify-center py-6">
                <h2 className="!text-[24px] !font-semibold text-koema-text text-center mb-5">{saudacao()}. Por onde começamos?</h2>
                {/* onda 29c (defeito 2): com `resolvida` (fonte/assinatura automática), não mostra "espere o modelo" — não é verdade, já tem quem responde */}
                {(semMotor || !a) && !fonte && !assin && !resolvida && <p role={semMotor ? 'alert' : 'status'} className="mb-3 text-center text-k-sm text-koema-muted">{semMotor ? (!motor ? 'Sem resposta do serviço local da interface. A conversa volta quando a conexão voltar.' : motor.ativos == null ? 'O motor local não respondeu. A conversa volta quando ele subir.' : 'O motor local está no ar, mas sem modelo carregado. A conversa volta quando um modelo for carregado.') : 'Verificando o motor local…'}</p>}
                {compositor}
                {a && !assin && <div className="mt-5 grid gap-2 sm:grid-cols-2">{sugestoes.map((x) => <button key={x} onClick={() => void manda(x)}
                    className="min-h-[44px] px-3.5 py-2.5 text-left text-k-sm text-koema-text rounded-k-lg border border-koema-line/[0.12] hover:bg-koema-line/[0.05]">{x}</button>)}</div>}
            </div>
        </div></ComTerminal>
    );
    // imagens do turno: a miniatura do que ESTA janela anexou; depois de recarregar, só o nome (o registro não guarda os bytes)
    const bolha = (t: string, k: string | number, turno = 0) => <div key={k} data-turno={turno || undefined} className="flex justify-end scroll-mt-6"><p className="max-w-[80%] rounded-[18px] px-4 py-2.5 bg-koema-line/[0.08] text-koema-text whitespace-pre-wrap break-words">{semAnexos(t)}
        {nomesAnexos(t).map((n) => <span key={n} className="mt-1.5 flex items-center gap-1.5 text-k-xs text-koema-muted" title="O texto lido deste arquivo foi junto com a mensagem"><Paperclip size={12} className="shrink-0" /><span className="truncate">{n}</span></span>)}
        {loja.miniaturas[turno] ? <span data-imagens-do-turno className="mt-2 flex flex-wrap justify-end gap-1.5">{loja.miniaturas[turno].map((m) => <img key={m.url} src={m.url} alt={m.nome} title={m.nome} className="h-20 w-20 rounded-k-md object-cover border border-koema-line/15" />)}</span>
            : (loja.imagensDe[turno] || []).map((m, i) => <span key={i} data-imagens-do-turno className="mt-1.5 flex items-center gap-1.5 text-k-xs text-koema-muted" title="Imagem enviada com esta mensagem; a miniatura não fica guardada"><Figura size={12} className="shrink-0" /><span className="truncate">{m.nome}</span></span>)}</p></div>;
    // Resposta refeita: as versões de uma mesma pergunta ocupam um lugar só na tela (a mais nova, ou a que a pessoa escolheu ver).
    const refeito = new Map((loja.extras?.refeitos || []).map((r) => [r.para, r.de]));
    const raiz = (n: number): number => (refeito.has(n) ? raiz(refeito.get(n)!) : n);
    const versoes = (n: number) => (h?.turnos || []).map((t) => t.turno).filter((x) => raiz(x) === raiz(n));
    const naTela = h?.turnos.filter((t) => t.turno === (loja.versao[raiz(t.turno)] ?? versoes(t.turno).at(-1))) || []; // a versão de cada resposta que está na tela
    const cartoes = ctx?.cartoes.filter((c) => c.candidatos.some((x) => x.estado !== 'enviado')) || [];
    // o que a assinatura respondeu fica logo depois do turno do harness que estava por último quando a pergunta saiu (0 = antes de todos)
    const daAssinatura = (cabe: (x: TurnoA) => boolean) => fioA.filter(cabe).map((x) => [bolha(x.pergunta, `ua${x.n}`), <RespostaA key={`ra${x.n}`} t={x} />]);
    return (
        <ComTerminal chamadas={h?.chamadas || []}><div className="h-full flex flex-col min-h-0">
            <div ref={fio} className="flex-1 min-h-0 overflow-y-auto overscroll-contain">
                <div className="k-coluna-central w-full max-w-[740px] py-5 space-y-6">
                    <AberturaFaixa />
                    {/* conversa de antes do harness: o histórico aparece como estava; a primeira mensagem nova a traz para o harness e ela continua */}
                    {velha && chat.map((m, i) => (m.role === 'user' ? bolha(m.content, i) : <article key={i}><div className="mb-2"><Presenca legenda /></div><Md className="text-k-md">{m.content}</Md></article>))}
                    {daAssinatura((x) => !x.apos)}
                    {loja.ramoDe && <p data-ramo className="k-meta break-words">Ramo de “{loja.lista.find((x) => x.id === loja.ramoDe!.de)?.titulo || 'outra conversa'}”, a partir da resposta {loja.ramoDe.turno}. A original continua igual. <a className="underline" href={`#/conversa/${loja.ramoDe.de}`}>Abrir a original</a></p>}
                    {naTela.map((t) => [
                        bolha(h!.mensagens.find((m) => m.turno === t.turno && m.papel === 'user')?.texto || '', `u${t.turno}`, t.turno),
                        <Resposta key={`${loja.id}-r${t.turno}`} t={t} no={arvore.find((n) => n.turno === t.turno)} h={h!} ctx={ctx} ultima={t === ultimo} versoes={versoes(t.turno)} cadeia={naTela.filter((x) => x.turno <= t.turno && x.estado === 'completed').map((x) => x.turno)} />,
                        daAssinatura((x) => !!x.apos && raiz(x.apos) === raiz(t.turno))])}
                    {h && pedido && <CartaoAprovacao key={pedido.id} a={pedido} h={h} />}
                    {pergunta && <CartaoPergunta key={pergunta.id} q={pergunta} />}
                    {/* conselho 4 (R6a): resposta dada em OUTRA janela deste app fica dita aqui (é legítima; faltava o rastro) */}
                    {(() => { const r = h?.perguntas?.filter((x) => x.estado === 'respondida' && x.cliente?.id && x.cliente.id !== origemDaJanela()).at(-1);
                        return r && r.turno === ultimo?.turno ? <p data-pergunta-outra-janela role="status" className="mx-auto w-full max-w-[760px] px-4 k-meta">A pergunta “{r.pergunta}” foi respondida em outra janela deste app{r.cliente?.tipo ? ` (${r.cliente.tipo})` : ''}: “{r.resposta}”.</p> : null; })()}
                    {h && cf && plano?.estado === 'proposto' && h.status === 'idle' && <CartaoPlano key={cf + ':' + plano.id} pl={plano} h={h} sessao={cf} />}
                    {/* Candidatos a memória, depois de compactar ou reiniciar: até 3, cada um com a evidência; um clique manda UM para a quarentena. */}
                    {cartoes.map((c) => <section key={c.seq} aria-label="Candidatos a memória" className="k-card px-3.5 py-2.5">
                        <p className="k-label">Vale guardar na memória?</p>
                        {c.candidatos.map((x) => <div key={x.id} className="k-rowline flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-k-sm">
                            <span className="min-w-0 flex-1 basis-[200px]"><span className="block text-koema-text break-words">{x.texto}</span>
                                <span className="k-meta">{({ correcao: 'correção sua', fato: 'fato', falha: 'o que não funcionou' } as Record<string, string>)[x.tipo] || x.tipo} · evidência: {x.evidencia.map((s) => `evento ${s}`).join(', ')} desta conversa</span></span>
                            {x.estado === 'enviado' ? <span className="k-meta">enviado à quarentena</span> : <button className="k-btn k-btn-sm" onClick={() => void enviaCandidato(x)}>{x.estado === 'falhou' ? 'Tentar de novo' : 'Enviar à quarentena'}</button>}
                        </div>)}
                        <p className="k-meta mt-1">Nada entra na memória sem verificação: o envio vai para a quarentena.{Object.keys(c.descartados || {}).length ? ` Descartados: ${Object.entries(c.descartados || {}).map(([m, n]) => `${n} por ${m}`).join(', ')}.` : ''}</p>
                    </section>)}
                </div>
            </div>
            <div className="k-coluna-central w-full max-w-[740px] pb-3">{compositor}</div>
        </div></ComTerminal>
    );
}
