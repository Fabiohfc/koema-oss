// Onda 16 H · Sala redesenhada no padrão OpenBot/Groq: lista de agentes à esquerda com AvatarVivo e estado;
// conversa em fluxo contínuo à direita com transição suave (transform/opacity), streaming visível,
// blocos de ferramenta/subagente recolhíveis, indicador "pensando", compositor fixo embaixo.
// Paridade total: sessões, sala, tarefas, gestão, gatilhos, silêncio geral, trio, formulário — tudo alcançável.
// Responsivo: 1280 px lado a lado; 390 px lista vira gaveta no topo.
// Direção: para o dono; ação única = conversar com um colega ou calar todos; destaque = silêncio sempre à vista.
// Variação 2, movimento 3, densidade 5. Proatividade nasce DESLIGADA.
import { useEffect, useRef, useState } from 'react';
import { manda, doisTempos, erroLegivel, ha, hora, plural, useVivo, useRota as useRotaOpcional } from './api';
import { Chip, Campo, Vazio, avisa, confirma } from './kit';
import type { Tom } from './kit';
import Avatar from './agentes/Avatar';
import { EntradaFicha, LinhaFicha } from './agentes/FichaAgente';
import { useLeituraViva as useRota } from './agentes/useLeituraViva';
import { Bolha } from './agentes/ConversaAgente';
import Progresso, { Subagentes } from './agentes/Progresso';
import { estadoVivo } from './agentes/modelo';
import { consumirColegaDePacote, prepararColegaDePacote } from './passagensDePacote';
import { emConstrucao, usePortatil } from './sala/construcao';
import OpenBotColega from './agentes/OpenBotColega';

interface Presenca { frente?: boolean; sessao?: string; id: string; nome: string; origem: string; motor: string | null; estado: string; em_que: string | null; atualizado: number | null; de_quem: string | null }
interface Visao { trabalhando: Presenca[]; parados: Presenca[]; esperando: { id: string; quem: string; porque: string; detalhe: string | null }[] }
interface Colega { id: string; nome: string; papel: string; origem: string; motor: string; local?: boolean; pode?: { ler?: boolean; gravar?: boolean; terminal?: boolean }; pode_pedir_a?: string[]; revisado_por?: string | null }
interface Gatilho { tipo: 'horario' | 'intervalo' | 'aviso' | 'chamado'; hora?: string; dia_util?: boolean; minutos?: number; fluxo?: string; frase?: string }
interface Bot { colega: string; nome: string | null; ligado: boolean; local: boolean; assunto: string | null; gatilhos: Gatilho[]; proxima: number | null; turnos_na_hora: number }
interface Bots { silencio: { ligado: boolean; em?: number } | null; tetos: { por_hora: number; por_hora_total: number; intervalo_min: number }; turnos_na_hora: number; bots: Bot[] }
interface Fala { id?: string; em: number; tipo: string; de: string; para?: string | null; texto?: string; motivo?: string; por?: string | null; gatilho?: { frase?: string }; ferramenta?: { nome: string; duracao_ms?: number; resumo?: string } }
/** A1/A4 (D619): a mesma regra do servidor (fonte com chave → assinatura conectada → erro), consultada em GET modelos/automatico. */
interface AutoResp { tipo: 'fonte' | 'assinatura' | 'erro'; motivo?: string; fonte?: { id?: string; nome?: string }; assinatura?: { id: string; nome: string } }

const campo = 'w-full min-h-[32px] px-2 py-1 rounded-k-sm bg-koema-line/[0.07] text-k-sm text-koema-text outline-none focus:outline focus:outline-2 focus:outline-koema-accent';
const ESTADO: Record<string, [string, Tom]> = { trabalhando: ['trabalhando', 'azul'], esperando_voce: ['espera você', 'ambar'], parado: ['parado', 'neutro'] };
const ORIGEM: Record<string, string> = { subagente: 'colega local', assinatura: 'conta de assinatura', sessao: 'sessão de terminal', terminal_app: 'terminal do app', conversa: 'conversa do app', agente_externo: 'agente de fora', fora_do_manifesto: 'terminal de fora' };
const REGISTRO: Record<string, string> = { calada: 'ficou calado', adiada: 'fala adiada', falhou: 'não conseguiu falar', nada: 'acordou e não tinha o que dizer', nao_acordou: 'chamado que não acordou' };
const PERSONAGENS = [['predador', 'Predador', 'Estuda e absorve'], ['memoria', 'Memória', 'Guarda e acha'], ['reunioes', 'Reuniões', 'Escuta e anota'], ['criar', 'Criar', 'Design'], ['automacoes', 'Automações', 'Faz sozinho'], ['agentes', 'Agentes', 'Coordena a equipe'], ['revisor', 'Revisor', 'Confere tudo'], ['pesquisa', 'Pesquisa', 'Investiga fontes'], ['financas', 'Finanças', 'Números e caixa'], ['canais', 'Canais', 'WhatsApp e Telegram'], ['terminal', 'Terminal', 'Constrói e corrige']] as const;
/** `#/agentes/sala/novo?personagem=revisor` abre o formulário já com id e nome do personagem. */
const personagemDoHash = () => PERSONAGENS.find(([pid]) => pid === /[?&]personagem=([a-z]+)/.exec(window.location.hash)?.[1]);
const FORM_VAZIO = { id: '', nome: '', papel: '', origem: 'subagente' as string, motor: 'local:', pode_pedir_a: '' as string, revisado_por: '' as string, confidencial: 'recusa' as string };
const formDoHash = () => { const pacote = consumirColegaDePacote(); if (pacote) return { ...FORM_VAZIO, id: pacote.nome, nome: pacote.nome, papel: pacote.papel }; const pg = personagemDoHash(); return pg ? { ...FORM_VAZIO, id: pg[0], nome: pg[1] } : FORM_VAZIO; };
const ehNovo = () => window.location.hash.startsWith('#/agentes/sala/novo');
const fechaMenu = (e: { currentTarget: Element }) => e.currentTarget.closest('details')?.removeAttribute('open');
const falha = (e: unknown) => avisa(`Não deu: ${erroLegivel(e)}.`, true);

/** Bloco de ferramenta/subagente recolhível em linha: título curto + duração, abre ao clicar. */
function BlocoFerramenta({ f }: { f: Fala }) {
    const [aberto, setAberto] = useState(false);
    if (!f.ferramenta) return null;
    const dur = f.ferramenta.duracao_ms ? `${(f.ferramenta.duracao_ms / 1000).toFixed(1)}s` : '';
    return <button type="button" className="av-bloco-ferramenta" aria-expanded={aberto} onClick={() => setAberto(!aberto)}>
        <span className="av-bloco-titulo">🔧 {f.ferramenta.nome}{dur && <span className="av-bloco-dur">{dur}</span>}</span>
        {aberto && f.ferramenta.resumo && <span className="av-bloco-resumo">{f.ferramenta.resumo}</span>}
    </button>;
}

/** Mensagem com transição suave de entrada (só transform/opacity). */
function MensagemAnimada({ children, index }: { children: React.ReactNode; index: number }) {
    return <div className="av-msg-entrada" style={{ animationDelay: `${Math.min(index * 30, 300)}ms` }}>{children}</div>;
}

/** Gatilhos de um colega local: horário, intervalo, aviso de automação, chamado por @. Ligar pede o texto exato do servidor. */
function Gatilhos({ c, bot, tetos, feito }: { c: Colega; bot?: Bot; tetos: Bots['tetos']; feito: () => void }) {
    const [aberto, setAberto] = useState(false);
    const [f, setF] = useState({ horario: false, hora: '09:00', util: true, intervalo: false, minutos: String(Math.max(60, tetos.intervalo_min)), aviso: false, fluxo: '', chamado: false, assunto: '' });
    const gatilhos = (): Gatilho[] => [...(f.horario ? [{ tipo: 'horario' as const, hora: f.hora, ...(f.util ? { dia_util: true } : { dias: [0, 1, 2, 3, 4, 5, 6] }) }] : []), ...(f.intervalo ? [{ tipo: 'intervalo' as const, minutos: Number(f.minutos) }] : []),
        ...(f.aviso ? [{ tipo: 'aviso' as const, fluxo: f.fluxo.trim() }] : []), ...(f.chamado ? [{ tipo: 'chamado' as const }] : [])];
    const liga = () => doisTempos<{ feito: string }>('sala/bots/configurar', { colega: c.id, gatilhos: gatilhos(), ...(f.assunto.trim() ? { assunto: f.assunto.trim() } : {}) }, (resumo) => confirma({ titulo: `Deixar ${c.nome} falar sozinho?`, linhas: resumo.split('\n'), rotulo: 'Ligar os gatilhos' }))
        .then((d) => { if (d) { avisa(`${d.feito}.`); setAberto(false); feito(); } }, falha);
    const desliga = () => manda<{ feito: string }>('sala/bots/configurar', { colega: c.id, ligado: false }).then((d) => { avisa(`${d.feito}.`); feito(); }, falha);
    const acorda = () => manda<{ feito: string }>('sala/bots/acordar', { colega: c.id }).then((d) => { avisa(`${d.feito}.`); feito(); }, falha);
    const marca = (k: 'horario' | 'intervalo' | 'aviso' | 'chamado' | 'util', rotulo: string) => <label className="inline-flex items-center gap-1.5 text-k-sm text-koema-text"><input type="checkbox" checked={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.checked })} />{rotulo}</label>;
    const local = c.origem === 'subagente' && c.local !== false;
    return <div className="mt-1.5">
        {bot?.ligado ? <div data-bot-ligado className="text-k-sm">
            <p className="text-koema-text">Fala sozinho: {bot.gatilhos.map((g) => g.frase).join('; ')}{bot.assunto ? ` · cuida de: ${bot.assunto}` : ''}</p>
            <p data-teto className="k-meta">{bot.turnos_na_hora} de {tetos.por_hora} turnos dele na última hora{bot.proxima ? ` · próxima fala por relógio às ${hora(bot.proxima)}` : ''}</p>
            <div className="mt-1.5 flex flex-wrap gap-2"><button className="k-btn k-btn-sm" onClick={() => void acorda()}>Falar agora</button><button className="k-btn k-btn-sm" onClick={() => void desliga()}>Desligar os gatilhos</button></div>
        </div> : <p data-bot-desligado className="k-meta">Não fala sozinho.{!local ? ` Só colega local acorda por gatilho: ${c.nome} é ${ORIGEM[c.origem] || c.origem}.` : ''}
            {local && <> <button className="underline text-koema-accent" aria-expanded={aberto} onClick={() => setAberto(!aberto)}>Configurar gatilho…</button></>}</p>}
        {aberto && !bot?.ligado && <form data-gatilhos className="mt-2 grid gap-2.5" onSubmit={(e) => { e.preventDefault(); void liga(); }}>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">{marca('horario', 'Em um horário')}{f.horario && <><input type="time" aria-label="Horário" className={`${campo} !w-auto`} value={f.hora} onChange={(e) => setF({ ...f, hora: e.target.value })} />{marca('util', 'só em dia útil')}</>}</div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">{marca('intervalo', 'A cada intervalo')}{f.intervalo && <><input type="number" aria-label="Intervalo em minutos" min={tetos.intervalo_min} max={1440} className={`${campo} !w-24`} value={f.minutos} onChange={(e) => setF({ ...f, minutos: e.target.value })} /><span className="k-meta">minutos (de {tetos.intervalo_min} a 1440)</span></>}</div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">{marca('aviso', 'Quando uma automação der aviso')}{f.aviso && <input aria-label="Identificador da automação" placeholder="id da automação" maxLength={60} className={`${campo} !w-56`} value={f.fluxo} onChange={(e) => setF({ ...f, fluxo: e.target.value })} />}</div>
            <div>{marca('chamado', 'Quando outro colega chamar por @')}</div>
            <Campo rotulo="Do que cuidar (opcional)"><input aria-label="Do que cuidar" maxLength={300} className={`${campo} mt-1`} value={f.assunto} onChange={(e) => setF({ ...f, assunto: e.target.value })} /></Campo>
            <div className="flex flex-wrap items-center justify-end gap-2"><span className="k-meta mr-auto">Teto: {tetos.por_hora} turnos por hora dele, {tetos.por_hora_total} na Sala. Ele só lê.</span>
                <button type="button" className="k-btn k-btn-sm" onClick={() => setAberto(false)}>Cancelar</button><button type="submit" className="k-btn k-btn-sm k-btn-primary" disabled={!gatilhos().length}>Conferir e ligar</button></div>
        </form>}
    </div>;
}

// Só une cadastros e presenças com referência exata ou nome único nas duas fontes.
const presencaDe = (c: Colega, presentes: Presenca[], colegas: Colega[]) => presentes.find((p) =>
    p.id === c.id || (c.motor.startsWith('sessao:') && p.sessao === c.motor.slice(7)) ||
    (p.nome === c.nome && colegas.filter((x) => x.nome === c.nome).length === 1 && presentes.filter((x) => x.nome === c.nome).length === 1));

/** Cadastro permanece visível mesmo quando ninguém está executando uma tarefa. */
export function ColegasInicio() {
    // B1 (D619): Sala em construção na versão do time: nem o cadastro de colegas (parte da mesma frente) aparece aqui. As rotas
    // da leitura viva (hooks sempre chamados, na mesma ordem) só saem com rota nula enquanto escondida: nenhum pedido à toa.
    const portatilInicio = usePortatil(), escondidaInicio = portatilInicio === true && emConstrucao('sala');
    const col = useRota<{ colegas: Colega[] }>('sala/colegas', 5000);
    const papeis = useRota<{ colegas: { nome: string; descricao: string; exato: string }[] }>('mods/colegas', 5000);
    const visao = useRota<Visao>('sala/visao', 5000);
    const falas = useRota<{ falas: Fala[] }>('sala/falas?limite=60', 5000);
    if (escondidaInicio) return <Vazio titulo="Sala ainda em construção nesta versão" sub="Ela entra no menu quando passar no percurso de testes desta versão." />;
    const presentes = [...(visao.dado?.trabalhando ?? []), ...(visao.dado?.parados ?? [])];
    const colegas = col.dado?.colegas ?? [];
    const cartoes = colegas.map((c) => ({ c, p: presencaDe(c, presentes, colegas), cadastro: true }));
    cartoes.push(...presentes.filter((p) => !cartoes.some((x) => x.p?.id === p.id)).map((p) => ({ c: { id: p.id, nome: p.nome, papel: ORIGEM[p.origem] || p.origem, origem: p.origem, motor: p.motor || '' }, p, cadastro: false })));
    return <section aria-label="Pessoas e trabalho atual" className="mb-4 space-y-3">
        <header className="flex flex-wrap items-center gap-3"><h2 className="text-k-lg font-semibold">Seus colegas</h2><a className="k-btn k-btn-primary ml-auto" href="#/agentes/sala/novo">Adicionar colega</a></header>
        {!!papeis.dado?.colegas.length && <section aria-label="Colegas importados" data-colegas-plugin className="space-y-2"><h3 className="k-label">Colegas dos seus plugins</h3><p className="k-meta">Papéis de texto disponíveis à conversa. Para iniciar um colega na Sala, escolha um motor no cadastro.</p>{papeis.dado.colegas.map((p) => <article className="k-card p-3 space-y-2" key={p.nome}><p className="font-medium">{p.nome}</p><p className="text-k-sm text-koema-muted">{p.descricao}</p><button className="k-btn" onClick={() => { prepararColegaDePacote(p.nome, p.exato); window.location.hash = '/agentes/sala/novo'; }}>Preparar colega {p.nome}</button></article>)}</section>}
        {col.erro ? <Vazio erro titulo="Não consegui consultar os colegas" acao={<button className="k-btn" onClick={col.denovo}>Tentar novamente</button>} /> : !col.dado ? <p role="status" className="k-meta">Lendo colegas…</p> : !col.dado.colegas.length ? <div className="space-y-3">
            <p className="text-k-sm text-koema-muted">Nenhum colega cadastrado ainda. Escolha um personagem para começar ou crie o seu.</p>
            {/* onda 18c (P2-9): a última linha da grade fica centralizada (flex que quebra linha, mesma largura de coluna) */}
            <ul data-personagens className="flex flex-wrap justify-center gap-3">
                {PERSONAGENS.map(([pid, nome, papel]) => <li key={pid} className="k-card p-3 flex flex-col items-center gap-2 text-center w-[calc(50%-0.375rem)] sm:w-[calc((100%-1.5rem)/3)]">
                    <EntradaFicha id={pid}><Avatar id={pid} nome={nome} estado="parado" /><span className="text-k-sm font-medium text-koema-text">{nome}</span></EntradaFicha>
                    <span className="k-meta">{papel}</span>
                    <a className="k-btn k-btn-sm w-full" href={`#/agentes/sala/novo?personagem=${pid}`} aria-label={`Adicionar ${nome}`}>Adicionar</a>
                </li>)}
            </ul>
        </div> : null}
        {(visao.erro || falas.erro) && <p role="status" className="k-meta">Não consegui atualizar atividade ou falas. <button className="underline" onClick={() => { visao.denovo(); falas.denovo(); }}>Tentar novamente</button></p>}
        <ul className="av-colegas">{cartoes.map(({ c, p, cadastro }) => {
            const ultima = falas.dado?.falas.filter((f) => f.de === c.id).sort((a, b) => b.em - a.em)[0];
            const bloqueio = visao.dado?.esperando.find((e) => e.quem === c.nome || e.quem === c.id);
            const estado = visao.erro || !visao.dado ? 'sem_registro' : p ? estadoVivo(p.estado) : 'parado';
            return <li key={c.id} data-colega-inicio={c.id}>
                <div className="flex items-center gap-3"><EntradaFicha id={c.id}><Avatar id={c.id} nome={c.nome} estado={estado} /><span className="font-semibold">{c.nome}</span></EntradaFicha><span className="av-papel">{visao.erro || !visao.dado ? 'atividade não confirmada' : p ? p.estado === 'esperando_voce' ? 'esperando você' : p.estado : 'em repouso'}</span></div>
                <p className="text-k-sm text-koema-muted break-words">{c.papel}</p>
                <p className="text-k-sm mt-2">{visao.erro ? 'Trabalho atual indisponível.' : p?.em_que || 'Sem trabalho atual informado.'}</p>
                <p className="k-meta">Bloqueio: {visao.erro || !visao.dado ? 'não foi possível confirmar' : bloqueio?.porque || (p?.estado === 'esperando_voce' ? 'esperando você' : 'nenhum informado')}</p>
                <p className="k-meta">Última atualização: {p?.atualizado ? ha(p.atualizado) : ultima ? ha(ultima.em) : 'sem registro'}</p>
                {p?.sessao ? <a className="k-btn k-btn-sm mt-2" href={`#/terminal/${encodeURIComponent(p.sessao)}`}>Abrir terminal desta sessão</a> : <a className="k-btn k-btn-sm mt-2" href={cadastro ? `#/agentes/sala/colega/${encodeURIComponent(c.id)}` : '#/agentes/sala'}>{cadastro ? 'Ver colega e iniciar' : 'Ver atividade na Sala'}</a>}
                {cadastro && <p className="k-meta mt-1">Chame @{c.id} na conversa ou configure seus gatilhos na Sala.</p>}
            </li>;
        })}</ul>
    </section>;
}

export default function Sala() {
    // B1 (D619): Sala em construção na versão do time. Todo hook deste componente é chamado sempre, na mesma ordem; a leitura
    // viva só sai com rota nula enquanto escondida (nenhum pedido à toa), e a tela honesta só aparece DEPOIS do último hook.
    const portatilSala = usePortatil(), escondidaSala = portatilSala === true && emConstrucao('sala');
    const visao = useRota<Visao>('sala/visao', 5000), col = useRota<{ colegas: Colega[]; tetos?: { repasses_por_turno: number } }>('sala/colegas'), bots = useRota<Bots>('sala/bots', 5000), falas = useRota<{ falas: Fala[] }>('sala/falas?limite=60', 5000);
    const [selecionado, seleciona] = useState(() => window.location.hash.includes('/colega/') ? decodeURIComponent(window.location.hash.split('/colega/')[1]) : '');
    const [gavetaAberta, setGavetaAberta] = useState(false);
    const [msgRascunho, setMsgRascunho] = useState('');
    const [enviando, setEnviando] = useState(false); // A1: enviando para o colega selecionado agora
    const [msgTodos, setMsgTodos] = useState(''), [enviandoTodos, setEnviandoTodos] = useState(false); // A2: Toda a Sala
    const [msgFrente, setMsgFrente] = useState(''), [escrevendoFrente, setEscrevendoFrente] = useState(false); // D680: 3º degrau do D626
    const [despachoAberto, setDespachoAberto] = useState(false), [despacho, setDespacho] = useState({ nome: '', ordem: '' }), [despachando, setDespachando] = useState(false); // D680: 2º degrau
    const pararToda = useRef(false);
    // A4: sem modelo local carregado, o motor padrão de um colega novo nasce no que a regra única (servidor) escolheria, não em 'local:'.
    const vivoSala = useVivo(), localPronto = !!vivoSala.motor?.ativos?.some((a) => a.estado === 'ready');
    const auto = useRotaOpcional<AutoResp>(escondidaSala || localPronto ? null : 'modelos/automatico').dado;
    const fimRef = useRef<HTMLDivElement>(null);
    const sil = bots.dado?.silencio?.ligado === true, tudo = () => { bots.denovo(); falas.denovo(); visao.denovo(); col.denovo(); };
    const silencia = () => (sil ? doisTempos<{ feito: string }>('sala/silencio', { ligado: false }, (resumo) => confirma({ titulo: 'Desligar o silêncio geral?', linhas: resumo.split('\n'), rotulo: 'Desligar o silêncio' })) : manda<{ feito: string }>('sala/silencio', { ligado: true }))
        .then((d) => { if (d) { avisa(`${d.feito}.`); tudo(); } }, falha);
    const b = bots.dado, ligados = b?.bots.filter((x) => x.ligado).length ?? 0, presentes = [...(visao.dado?.trabalhando ?? []), ...(visao.dado?.parados ?? [])];
    const presenca = presentes.find((p) => `presenca:${p.id}` === selecionado);
    // D645: empurrar frente parada = frase FIXA do servidor + Enter na sessão dela, com cartão (o texto não sai daqui)
    const empurra = (p: Presenca) => doisTempos<{ feito: string }>('o2/terminal/empurrar', { sessao: p.sessao }, (resumo) => confirma({ titulo: `Empurrar a frente ${p.nome}?`, linhas: resumo.split('\n'), rotulo: 'Empurrar' }))
        .then((r) => { if (r) avisa(`Frente ${p.nome} empurrada.`); }).catch((e) => avisa(erroLegivel(e)));
    // D680 (3º degrau do D626): "escrever numa frente" — texto livre (uma linha) em vez da frase fixa do Empurrar; mesmo cartão.
    const escreverNaFrente = () => {
        const texto = msgFrente.trim();
        if (!texto || !presenca?.sessao || escrevendoFrente) return;
        setEscrevendoFrente(true);
        doisTempos<{ feito: string }>('o2/terminal/escrever', { sessao: presenca.sessao, texto }, (resumo) => confirma({ titulo: `Escrever na frente ${presenca.nome}?`, linhas: resumo.split('\n'), rotulo: 'Escrever' }))
            .then((r) => { if (r) { avisa(`Escrito na frente ${presenca.nome}.`); setMsgFrente(''); } }, (e) => avisa(erroLegivel(e), true))
            .finally(() => setEscrevendoFrente(false));
    };
    // D680 (2º degrau do D626): "despachar frente pela conversa" — abre uma frente NOVA com ordem escrita (o mesmo
    // que a sessão principal faz à mão no terminal). Pasta e modelo ficam fixos do lado do servidor.
    const despachar = () => {
        const nome = despacho.nome.trim(), ordem = despacho.ordem.trim();
        if (!nome || !ordem || despachando) return;
        setDespachando(true);
        doisTempos<{ feito: string; sessao: string }>('o2/terminal/despachar', { nome, ordem }, (resumo) => confirma({ titulo: `Despachar a frente ${nome}?`, linhas: resumo.split('\n'), rotulo: 'Despachar' }))
            .then((r) => { if (r) { avisa(`Frente ${r.sessao} despachada.`); setDespachoAberto(false); setDespacho({ nome: '', ordem: '' }); visao.denovo(); } }, (e) => avisa(erroLegivel(e), true))
            .finally(() => setDespachando(false));
    };
    const nomeDe = (id: string) => (id === 'openbot' ? 'OpenBot' : col.dado?.colegas.find((c) => c.id === id)?.nome || id); // R2: colega fixo
    // Rolagem automática para o fim quando chegam mensagens novas (sem pular se usuário rolou pra cima)
    const usuarioRolouPraCima = useRef(false);
    useEffect(() => {
        const el = fimRef.current?.parentElement;
        if (!el) return;
        const onScroll = () => { usuarioRolouPraCima.current = el.scrollTop + el.clientHeight < el.scrollHeight - 40; };
        el.addEventListener('scroll', onScroll, { passive: true });
        return () => el.removeEventListener('scroll', onScroll);
    }, []);
    useEffect(() => {
        if (!usuarioRolouPraCima.current) fimRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }, [falas.dado?.falas.length]);
    // ── Formulário de criação de colega ──
    const [formAberto, setFormAberto] = useState(ehNovo);
    const [gestaoAberta, setGestaoAberta] = useState(() => window.location.hash.includes('/sala/'));
    useEffect(() => {
        const muda = () => {
            if (ehNovo()) { setFormAberto(true); setGestaoAberta(true); setF(formDoHash()); }
            if (window.location.hash.includes('/colega/')) { seleciona(decodeURIComponent(window.location.hash.split('/colega/')[1])); setGestaoAberta(true); }
        };
        window.addEventListener('hashchange', muda);
        return () => window.removeEventListener('hashchange', muda);
    }, []);
    useEffect(() => { if (formAberto) { document.getElementById('sala-gestao')?.scrollIntoView({ block: 'start' }); document.querySelector<HTMLInputElement>('[data-form-colega] input')?.focus(); } }, [formAberto]);
    const [f, setF] = useState(formDoHash);
    // A4: ao abrir o formulário sem modelo local, troca o motor padrão ('local:') pelo que a regra única resolveu, e diz qual (nota no campo).
    useEffect(() => {
        if (!formAberto || localPronto || f.motor !== 'local:' || !auto || auto.tipo === 'erro') return;
        const motor = auto.tipo === 'assinatura' ? auto.assinatura?.id : auto.fonte?.id;
        if (motor) setF((prev) => (prev.motor === 'local:' ? { ...prev, motor } : prev));
    }, [formAberto, localPronto, auto, f.motor]);
    const colegasExistentes = col.dado?.colegas ?? [];
    // A5 (achado): o servidor pede confirmação (cartão) para salvar um colega (`colegas.salvar` chama `exigeConfirmacao`); esta função
    // usava `manda()` puro e nunca completava (428 "falta confirmar na tela" sempre, botão de mentira). Corrigido para dois tempos,
    // igual a `liga`/`silencia` nesta mesma tela.
    const salvarColega = () => {
        const pode_pedir_a = f.pode_pedir_a.trim() ? f.pode_pedir_a.split(',').map((s) => s.trim()).filter(Boolean) : [];
        const corpo: Record<string, unknown> = { id: f.id, nome: f.nome, papel: f.papel, origem: f.origem, motor: f.motor, confidencial: f.confidencial, pode: { ler: true, gravar: f.origem !== 'assinatura', terminal: false }, pode_pedir_a };
        if (f.revisado_por.trim()) corpo.revisado_por = f.revisado_por.trim();
        doisTempos<{ colega: { id: string } }>('sala/colegas/salvar', corpo, (resumo) => confirma({ titulo: `Salvar o colega ${f.nome || f.id}?`, linhas: resumo.split('\n'), rotulo: 'Salvar' }))
            .then((d) => { if (d) { avisa(`Colega ${d.colega.id} salvo.`); setFormAberto(false); setF(FORM_VAZIO); tudo(); } }, falha);
    };
    const removerColega = (id: string) => confirma({ titulo: `Remover colega ${id}?`, linhas: ['O colega será apagado. Se outro colega depende dele (pede a ou é revisado por), a remoção será recusada.'], rotulo: 'Remover' })
        .then((ok) => { if (ok) manda<{ removido: string }>('sala/colegas/remover', { id }).then((d) => { avisa(`Colega ${d.removido} removido.`); tudo(); }, falha); });
    // ── Trio pronto ──
    const [trioAberto, setTrioAberto] = useState(false);
    const [trio, setTrio] = useState({ prefixo: '', motor_pergunta: 'local:', motor_executa: 'local:', motor_revisa: 'local:' });
    // A4: mesma troca de padrão do formulário de colega, para os três motores do trio (o dono ainda tem de trocar o do revisor: a regra
    // única devolve UM motor só, e revisor ≠ executor continua sendo decisão do dono, como já era).
    useEffect(() => {
        if (!trioAberto || localPronto || !auto || auto.tipo === 'erro') return;
        const motor = auto.tipo === 'assinatura' ? auto.assinatura?.id : auto.fonte?.id;
        if (!motor) return;
        setTrio((prev) => (prev.motor_pergunta === 'local:' && prev.motor_executa === 'local:' && prev.motor_revisa === 'local:' ? { ...prev, motor_pergunta: motor, motor_executa: motor, motor_revisa: motor } : prev));
    }, [trioAberto, localPronto, auto]);
    const criarTrio = () => manda<{ trio: Record<string, string>; criados: string[] }>('sala/colegas/trio-pronto', trio)
        .then((d) => { avisa(`Trio criado: ${d.criados.join(', ')}.`); setTrioAberto(false); setTrio({ prefixo: '', motor_pergunta: 'local:', motor_executa: 'local:', motor_revisa: 'local:' }); tudo(); }, falha);
    // A ficha de identidade da Koema (diálogo "Ver ficha de Koema") não é parte da Sala: é um recurso do app inteiro, presente
    // em toda tela com o avatar dela. A tela honesta de "em construção" não pode levar embora uma função que já existia.
    if (escondidaSala) return <div data-sala-em-construcao className="av-sala-nova k-coluna-central w-full max-w-[1040px]">
        <header className="av-sala-cab"><EntradaFicha id="koema"><Avatar id="koema" nome="Koema" tamanho={52} /><span className="text-k-sm">Koema</span></EntradaFicha></header>
        <Vazio titulo="Sala ainda em construção nesta versão" sub="Ela entra no menu quando passar no percurso de testes desta versão." />
    </div>;
    // Nota para o campo Motor: por onde um colega novo começaria a responder, sem modelo local carregado.
    const notaMotorAutomatico = () => (localPronto ? null : !auto ? 'consultando quem responde…' : auto.tipo === 'assinatura' ? `sem modelo local: começa pela assinatura ${auto.assinatura?.nome ?? auto.assinatura?.id}` : auto.tipo === 'fonte' ? `sem modelo local: começa pela fonte "${auto.fonte?.nome ?? auto.fonte?.id}"` : `sem modelo local: ${auto.motivo ?? 'nenhum motor pronto para responder'}`);
    // A1: colega "de carne e osso" do app (cadastro) × observado só (presença sem cadastro, "agente de fora"). Só subagente e
    // assinatura conversam por aqui; sessão e terminal do app escrevem num terminal real (A3), nunca por um composto de mentira.
    const colegaSelecionado = selecionado && !selecionado.startsWith('presenca:') ? col.dado?.colegas.find((c) => c.id === selecionado) : undefined;
    const podeConversar = !!colegaSelecionado && (colegaSelecionado.origem === 'subagente' || colegaSelecionado.origem === 'assinatura');
    const sessaoParaAbrir = colegaSelecionado?.motor.startsWith('sessao:') ? colegaSelecionado.motor.slice(7) : presenca?.sessao;
    // ── Enviar mensagem a um colega (A1): vai de verdade para a rota do servidor, que decide o motor e grava a conversa. ──
    const enviarMsg = () => {
        const texto = msgRascunho.trim();
        if (!texto || !selecionado || !podeConversar || enviando) return;
        setEnviando(true);
        manda<{ feito: string }>('sala/falar', { colega: selecionado, texto })
            .then(() => { setMsgRascunho(''); falas.denovo(); }, (e) => avisa(`Não consegui enviar: ${erroLegivel(e)}.`, true))
            .finally(() => setEnviando(false));
    };
    // ── Toda a Sala (A2): um colega de cada vez, com teto e botão de parar; "ninguém fala sozinho" continua só para o gatilho, não para o dono. ──
    const TETO_TODA_SALA = 8;
    const alvosTodaSala = () => (col.dado?.colegas ?? []).filter((c) => c.origem === 'subagente' || c.origem === 'assinatura').slice(0, TETO_TODA_SALA);
    // D773: "Enviar a todos" também nos terminais do koema-aba (frentes vistas na Sala). Quem recebe decide o servidor e mostra no cartão.
    const terminaisAba = presentes.filter((p) => p.frente && p.sessao);
    const enviarTodaSala = async () => {
        const texto = msgTodos.trim(), alvos = alvosTodaSala();
        if (!texto || (!alvos.length && !terminaisAba.length) || enviandoTodos) return;
        pararToda.current = false; setEnviandoTodos(true);
        for (const c of alvos) {
            if (pararToda.current) break;
            await manda('sala/falar', { colega: c.id, texto }).catch((e) => avisa(`${c.nome}: não consegui enviar (${erroLegivel(e)}).`, true));
            falas.denovo();
        }
        if (!pararToda.current && terminaisAba.length) {
            await doisTempos<{ enviados: string[]; falhas: { sessao: string; erro: string }[] }>('sala/falar-terminais', { texto }, (resumo) => confirma({ titulo: 'Enviar aos terminais do koema-aba?', linhas: resumo.split('\n'), rotulo: 'Enviar' }))
                .then((r) => { if (r) avisa(`Enviado a ${plural(r.enviados.length, 'terminal', 'terminais')}${r.falhas.length ? `; não chegou em ${r.falhas.map((x) => x.sessao).join(', ')}` : ''}.`, r.falhas.length > 0); }, (e) => avisa(`Terminais: não consegui enviar (${erroLegivel(e)}).`, true));
            falas.denovo();
        }
        setEnviandoTodos(false); setMsgTodos('');
    };
    // Estado do agente selecionado para o indicador "pensando"
    const estadoSelecionado = presenca ? estadoVivo(presenca.estado) : selecionado && col.dado?.colegas.find((c) => c.id === selecionado) ? 'parado' : 'sem_registro';
    const pensando = estadoSelecionado === 'trabalhando' || estadoSelecionado === 'esperando' || enviando;
    // Lista combinada para a lateral: em atividade + colegas cadastrados
    const itensLista: { id: string; nome: string; papel: string; estado: ReturnType<typeof estadoVivo>; previa: string; hora?: string; tipo: 'atividade' | 'colega' }[] = [];
    // 18/11 (auditoria da foto): as frentes da Koema entram SEMPRE, paradas incluídas, e vêm primeiro; o resto, só quem está trabalhando
    const frentesVis = [...(visao.dado?.trabalhando ?? []), ...(visao.dado?.parados ?? [])].filter((p) => p.frente);
    for (const p of [...frentesVis, ...(visao.dado?.trabalhando ?? []).filter((p) => !p.frente)]) itensLista.push({ id: `presenca:${p.id}`, nome: p.nome, papel: p.frente ? '' : (ORIGEM[p.origem] || p.origem), /* frente: sem selo (o estado na linha já diz), o nome cabe inteiro */ estado: visao.erro ? 'sem_registro' : estadoVivo(p.estado), previa: p.frente ? `${ESTADO[p.estado]?.[0] ?? p.estado} · ${p.em_que || 'sem frase do que faz'}` : p.em_que || 'Sem tarefa informada.', /* frente: o estado escrito na linha (o avatar sozinho não diz) */ hora: p.atualizado ? ha(p.atualizado) : undefined, tipo: 'atividade' });
    for (const c of col.dado?.colegas ?? []) {
        if (itensLista.some((x) => x.id === c.id)) continue;
        const p = presencaDe(c, presentes, col.dado?.colegas ?? []);
        const ultima = falas.dado?.falas.filter((fl) => fl.de === c.id && fl.tipo === 'fala').sort((a, b) => b.em - a.em)[0];
        itensLista.push({ id: c.id, nome: c.nome, papel: c.papel, estado: visao.erro || !visao.dado ? 'sem_registro' : p ? estadoVivo(p.estado) : 'parado', previa: p?.em_que || ultima?.texto || 'Em repouso', hora: p?.atualizado ? ha(p.atualizado) : ultima ? ha(ultima.em) : undefined, tipo: 'colega' });
    }
    // R2: o OpenBot é colega fixo; selecionado, a Sala não vira a tela de "ninguém ainda"
    const vazia = !!col.dado && !col.dado.colegas.length && !presentes.length && !col.erro && selecionado !== 'openbot';
    const silencioAVista = !!b && (sil || ligados > 0);
    const abreGestao = (form: boolean) => { setGestaoAberta(true); if (form) setFormAberto(true); window.setTimeout(() => document.getElementById('sala-gestao')?.scrollIntoView({ block: 'start' }), 0); };
    const botaoSilencio = <button className={`k-btn k-btn-sm ${sil ? '' : 'k-btn-danger'}`} aria-pressed={sil} onClick={() => void silencia()}>{sil ? 'Desligar silêncio' : 'Silêncio geral'}</button>;
    return <div data-sala className="av-sala-nova k-coluna-central w-full max-w-[1040px]">
        {/* Cabeçalho limpo: estado da Sala numa linha, uma ação primária, o resto atrás do ⋯. O silêncio sobe para a vista quando alguém pode falar. */}
        <header data-silencio={sil ? 'ligado' : 'desligado'} className={`av-sala-cab ${sil ? 'av-silencio-ativo' : ''}`}>
            <div className="min-w-0 flex-1">
                <h2 className="text-k-md font-semibold text-koema-text">Sala{portatilSala === false && emConstrucao('sala') && <span data-em-construcao className="k-meta ml-2" title="Em construção: ainda não passou no percurso do dono nesta versão">em construção</span>}</h2>
                <p className="av-silencio-texto text-koema-muted">{!b ? (bots.erro ? 'Bots indisponíveis' : 'Lendo a Sala…')
                    : sil ? 'Silêncio geral ligado. Nenhum colega fala por gatilho.'
                    : ligados ? `${plural(ligados, 'colega pode', 'colegas podem')} falar sem você perguntar.`
                    : 'Ninguém fala sozinho: a proatividade nasce desligada.'}</p>
            </div>
            <EntradaFicha id="koema"><Avatar id="koema" nome="Koema" tamanho={52} /><span className="text-k-sm">Koema</span></EntradaFicha>
            {silencioAVista && botaoSilencio}
            <button className="k-btn k-btn-sm k-btn-primary" onClick={() => abreGestao(true)}>Adicionar colega</button>
            <details className="av-menu-mais">
                <summary className="k-icone" aria-label="Mais ações da Sala" title="Mais ações">⋯</summary>
                <div className="av-menu-mais-itens">
                    {!silencioAVista && b && <button className="av-menu-item" onClick={(e) => { fechaMenu(e); void silencia(); }}>Silêncio geral</button>}
                    <button className="av-menu-item" onClick={(e) => { fechaMenu(e); setTrioAberto(true); abreGestao(false); }}>Trio pronto</button>
                    <button className="av-menu-item" onClick={(e) => { fechaMenu(e); abreGestao(false); }}>Gerenciar colegas e gatilhos</button>
                    {!vazia && <button className="av-menu-item" onClick={(e) => { fechaMenu(e); seleciona(''); }}>Ver toda a Sala</button>}
                    <p className="av-menu-nota">Colega local roda no modelo deste computador e só lê: não grava, não envia e não responde aprovação. A sua conversa passa na frente (a fala é adiada). A lista se atualiza a cada 5 segundos.</p>
                </div>
            </details>
        </header>
        {(visao.erro || falas.erro || col.erro || bots.erro) && <p role="status" className="k-meta text-center">Não deu para atualizar parte da Sala. <button className="underline" onClick={tudo}>Tentar de novo</button></p>}
        {vazia ? <section data-sala-vazia aria-label="Escolha um colega" className="av-sala-vazia">
            <h3 className="text-k-lg font-semibold text-koema-text">Ninguém na Sala ainda</h3>
            <p className="text-k-sm text-koema-muted mt-1">Escolha um personagem para começar. Depois você conversa com ele aqui ou chama por @ na conversa.</p>
            <p className="text-k-sm mt-2" data-sala-vazia-openbot>Os bots do OpenBot já estão aqui: <button className="k-btn k-btn-sm" onClick={() => seleciona('openbot')}>Abrir o OpenBot</button></p>
            <ul className="av-sala-grade">{PERSONAGENS.map(([pid, nome, papel]) => <li key={pid}>
                <div className="av-sala-personagem">
                    <EntradaFicha id={pid}><Avatar id={pid} nome={nome} estado="parado" /><span className="text-k-sm font-medium text-koema-text">{nome}</span></EntradaFicha>
                    <span className="k-meta">{papel}</span>
                    <a className="k-btn k-btn-sm" href={`#/agentes/sala/novo?personagem=${pid}`} aria-label={`Adicionar ${nome}: ${papel}`}>Adicionar</a>
                </div>
            </li>)}</ul>
        </section> : <>
        {/* Botão gaveta no mobile */}
        <button className="av-gaveta-botao lg:hidden" aria-expanded={gavetaAberta} onClick={() => setGavetaAberta(!gavetaAberta)}>
            {gavetaAberta ? 'Fechar lista' : 'Lista de agentes'}
        </button>
        <div className={`av-layout ${gavetaAberta ? 'av-gaveta-aberta' : ''}`}>
            {/* Lista esquerda */}
            <aside className={`av-lista ${gavetaAberta ? 'av-lista-visivel' : ''}`} aria-label="Colegas da Sala">
                <button className={`av-lista-todos ${selecionado ? '' : 'av-lista-todos-ativo'}`} aria-pressed={!selecionado} onClick={() => { seleciona(''); setGavetaAberta(false); }}>Toda a Sala</button>
                {itensLista.length === 0 && <p className="k-meta px-3 py-4">{col.erro ? 'Não deu para ler os colegas.' : !col.dado ? 'Lendo colegas…' : 'Nenhum colega cadastrado.'}</p>}
                {/* R2 (26/11): OpenBot é colega fixo da Sala (sem aba própria); seus bots ficam na vista dele, aberta ao selecionar */}
                {[...itensLista, { id: 'openbot', nome: 'OpenBot', papel: 'bots', previa: 'Bots do OpenBot; a Koema entra como agente', hora: undefined, estado: 'parado' as const, tipo: 'colega' as const }].map((item) => <LinhaFicha key={item.id} id={item.id.replace('presenca:', '')} nome={item.nome} papel={item.papel} previa={item.previa} hora={item.hora} estado={item.estado} selecionada={selecionado === item.id} aoAbrir={() => { seleciona(item.id); setGavetaAberta(false); }} />)}
            </aside>
            {/* Conversa direita */}
            <div className="av-conversa-nova">
                <div className="av-conversa-cabecalho">
                    {selecionado ? <>
                        <EntradaFicha id={selecionado.replace('presenca:', '')}><Avatar id={selecionado.replace('presenca:', '')} nome={nomeDe(selecionado.replace('presenca:', ''))} estado={estadoSelecionado} /></EntradaFicha>
                        <div className="av-conversa-titulo">
                            <h2><EntradaFicha id={selecionado.replace('presenca:', '')}>{presenca?.nome || nomeDe(selecionado)}</EntradaFicha></h2>
                            <p>{presenca?.em_que || (pensando ? 'Pensando…' : estadoSelecionado === 'parado' ? 'Em repouso' : 'Sem atividade')}</p>
                        </div>
                        {presenca?.frente && presenca.sessao && estadoSelecionado === 'parado' && <button data-empurrar className="k-btn k-btn-sm ml-auto" onClick={() => empurra(presenca)}>Empurrar</button> /* D645 */}
                    </> : <div className="av-conversa-titulo">
                        <h2>Conversa da Sala</h2>
                        <p>O que os colegas estão dizendo</p>
                    </div>}
                </div>
                {selecionado === 'openbot' && <OpenBotColega />}
                <div data-falas className="av-conversa-mensagens" style={selecionado === 'openbot' ? { display: 'none' } : undefined}>
                    {!falas.dado ? <p className="k-meta">{falas.erro ? 'Não deu para ler as falas.' : 'Lendo falas…'}</p>
                        : falas.erro && !falas.dado.falas.length ? <Vazio erro titulo="Não consegui consultar as falas" acao={<button className="k-btn" onClick={falas.denovo}>Tentar novamente</button>} />
                        : !falas.dado.falas.some((fl) => !selecionado || fl.de === selecionado || fl.para === selecionado) ? <Vazio titulo="Nenhuma fala ainda" sub="Quando um colega falar por gatilho, a fala aparece aqui." />
                        : <ul>{[...falas.dado.falas].reverse().filter((fl) => !selecionado || fl.de === selecionado || fl.para === selecionado).map((fl, i) => <MensagemAnimada key={fl.id ?? i} index={i}>
                            {fl.tipo === 'fala' ? <li data-fala>
                                <Bolha nome={`${nomeDe(fl.de)}${fl.para ? ` para ${nomeDe(fl.para)}` : ''} · ${ha(fl.em)}`} dono={fl.de === 'dono'}>{fl.texto}</Bolha>
                                {fl.gatilho?.frase && <p className="av-legenda">{fl.gatilho.frase}</p>}
                                {fl.por && <p className="av-legenda" data-por>respondeu por: {fl.por}</p>}
                                <BlocoFerramenta f={fl} />
                            </li> : <li data-registro={fl.tipo} className="k-meta py-2 break-words">{nomeDe(fl.de)} · {REGISTRO[fl.tipo] || fl.tipo}{fl.motivo ? `: ${fl.motivo}` : ''} · {ha(fl.em)}</li>}
                        </MensagemAnimada>)}</ul>}
                    {/* Indicador "pensando" com avatar do bot */}
                    {pensando && selecionado && <div className="av-pensando">
                        <Avatar id={selecionado.replace('presenca:', '')} nome={nomeDe(selecionado.replace('presenca:', ''))} estado="pensando" />
                        <span className="av-pensando-texto">{nomeDe(selecionado)} está pensando…</span>
                    </div>}
                    {/* Atividade dos colegas trabalhando */}
                    {presentes.filter((p) => !visao.erro && estadoVivo(p.estado) === 'trabalhando' && (!selecionado || p.id === presenca?.id)).map((p) => <div className="av-atividade" key={p.id}><Avatar id={p.id} nome={p.nome} estado="trabalhando" /><span>{`${p.nome} · trabalhando agora${p.em_que ? `: ${p.em_que}` : ''}` /* 18/11: só o assunto, sem nome nem estado, lia como linha solta */}</span></div>)}
                    <div ref={fimRef} />
                </div>
                {/* Compositor fixo embaixo: A1 (colega de verdade), A3 (observado/terminal real, sem campo de mentira) e A2 (Toda a Sala). */}
                {selecionado && podeConversar && selecionado !== 'openbot' && <div className="av-compositor">
                    <button className="av-compositor-anexo" aria-label="Anexar arquivo" title="Anexar">📎</button>
                    <textarea className="av-compositor-campo" aria-label="Mensagem" placeholder={`Escreva para ${nomeDe(selecionado)}…`} rows={1} value={msgRascunho} disabled={enviando} onChange={(e) => setMsgRascunho(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); enviarMsg(); } }} />
                    <button className="k-btn k-btn-sm k-btn-primary" disabled={!msgRascunho.trim() || enviando} onClick={enviarMsg}>{enviando ? 'Enviando…' : 'Enviar'}</button>
                </div>}
                {selecionado && selecionado !== 'openbot' && !podeConversar && (presenca?.frente && presenca.sessao
                    ? <div className="av-compositor" data-escrever-frente>
                        {/* D680 (3º degrau do D626): texto livre, uma linha, com cartão de confirmação (escreverNaFrente) */}
                        <input className="av-compositor-campo" aria-label={`Escrever na frente ${presenca.nome}`} placeholder="Escreva uma linha para esta frente…" maxLength={2000} value={msgFrente} disabled={escrevendoFrente} onChange={(e) => setMsgFrente(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); escreverNaFrente(); } }} />
                        <button className="k-btn k-btn-sm k-btn-primary" disabled={!msgFrente.trim() || escrevendoFrente} onClick={escreverNaFrente}>{escrevendoFrente ? 'Escrevendo…' : 'Escrever'}</button>
                    </div>
                    : <div className="av-compositor" data-somente-leitura>
                        {colegaSelecionado
                            ? <p className="k-meta">Este colega conversa por um terminal real, não por aqui.{sessaoParaAbrir && <> <a className="underline text-koema-accent" href={`#/terminal/${encodeURIComponent(sessaoParaAbrir)}`}>Abrir terminal desta sessão</a></>}</p>
                            : <p className="k-meta">{presenca?.frente ? 'Frente da Koema: o app lê o que ela faz.' : 'Sessão de fora, só observada: o app lê o que ela faz, não manda mensagem para ela.'}{sessaoParaAbrir && <> <a className="underline text-koema-accent" href={`#/terminal/${encodeURIComponent(sessaoParaAbrir)}`}>Abrir terminal desta sessão</a></>}</p>}
                    </div>)}
                {!selecionado && <div className="av-compositor" data-toda-sala>
                    <textarea className="av-compositor-campo" aria-label="Mensagem para toda a Sala" placeholder="Escreva para toda a Sala…" rows={1} value={msgTodos} disabled={enviandoTodos} onChange={(e) => setMsgTodos(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void enviarTodaSala(); } }} />
                    {enviandoTodos ? <button className="k-btn k-btn-sm" data-parar-toda-sala onClick={() => { pararToda.current = true; }}>Parar</button>
                        : <button className="k-btn k-btn-sm k-btn-primary" data-enviar-toda-sala disabled={!msgTodos.trim() || (!alvosTodaSala().length && !terminaisAba.length)} onClick={() => void enviarTodaSala()}>Enviar a todos</button>}
                    {!alvosTodaSala().length && <span data-aviso-sem-colega className="text-k-sm text-koema-muted">cadastre um colega primeiro</span>}
                </div>}
            </div>
        </div>
        {/* Atividade: subagentes, progresso e o que cada um está fazendo, num recolhível só. */}
        <details className="k-detalhe av-sala-secundario"><summary>Atividade e progresso</summary>
            <div className="mt-2 space-y-3">
                <Subagentes agentes={visao.erro ? presentes.map((p) => ({ ...p, estado: 'sem_registro' })) : presentes} /><Progresso />
                <section aria-label="O que cada um está fazendo" data-fazendo>
                    <p className="text-k-sm font-semibold text-koema-text">O que cada um está fazendo</p>
                    {!visao.dado ? <p className="k-meta mt-1">{visao.erro ? 'A leitura da Sala não respondeu.' : 'Lendo…'}</p> : !presentes.length ? <p className="k-meta mt-1">Ninguém trabalhando agora.</p> : <ul className="mt-1">{presentes.map((p) => { const [rot, tom] = ESTADO[p.estado] ?? [p.estado, 'neutro']; return <li key={p.id} className="k-rowline py-2 flex flex-wrap items-baseline gap-x-2.5 text-k-sm">
                        <Avatar id={p.id} nome={p.nome} estado={visao.erro ? 'sem_registro' : estadoVivo(p.estado)} /><Chip tom={tom}>{rot}</Chip><span className="text-koema-text break-words">{p.nome}</span><span className="k-meta">{ORIGEM[p.origem] || p.origem}{p.atualizado ? ` · ${ha(p.atualizado)}` : ''}</span>
                        {p.em_que && <span className="basis-full text-koema-muted break-words">{p.em_que}</span>}</li>; })}</ul>}
                    {!!visao.dado?.esperando.length && <p className="k-meta mt-1">{plural(visao.dado.esperando.length, 'item espera', 'itens esperam')} você: estão em Precisa de você.</p>}
                </section>
            </div>
        </details>
        </>}
        {/* Gestão (paridade total) */}
        {(!vazia || gestaoAberta) && <details id="sala-gestao" className="k-detalhe av-sala-secundario" open={gestaoAberta} onToggle={(e) => setGestaoAberta(e.currentTarget.open)}><summary>Gerenciar colegas e gatilhos</summary>
        <section aria-label="Colegas" data-colegas>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <p className="text-k-sm font-semibold text-koema-text">Colegas</p>
                <button className="k-btn k-btn-sm" onClick={() => setFormAberto((v) => !v)}>{formAberto ? 'Fechar formulário' : 'Criar colega'}</button>
                <button className="k-btn k-btn-sm" onClick={() => setTrioAberto((v) => !v)}>{trioAberto ? 'Fechar trio' : 'Trio pronto'}</button>
                {/* D680 (2º degrau do D626): "despachar frente pela conversa" — mesma régua visual do trio/colega */}
                <button className="k-btn k-btn-sm" data-despachar-frente onClick={() => setDespachoAberto((v) => !v)}>{despachoAberto ? 'Fechar despacho' : 'Despachar frente'}</button>
            </div>
            {despachoAberto && <form data-form-despacho className="mt-2 k-card p-3 space-y-2" onSubmit={(e) => { e.preventDefault(); despachar(); }}>
                <p className="text-k-sm text-koema-text">Abre uma frente nova com a ordem escrita abaixo — o mesmo que escrever a ordem à mão e abrir o terminal.</p>
                <Campo rotulo="Nome da frente"><input required pattern="[A-Za-z0-9][A-Za-z0-9_.-]{0,63}" maxLength={64} className={campo} value={despacho.nome} onChange={(e) => setDespacho({ ...despacho, nome: e.target.value })} /></Campo>
                <Campo rotulo="Ordem escrita (até 20.000 caracteres)"><textarea required minLength={1} maxLength={20000} rows={6} className={campo} value={despacho.ordem} onChange={(e) => setDespacho({ ...despacho, ordem: e.target.value })} /></Campo>
                <div className="flex justify-end gap-2"><button type="button" className="k-btn k-btn-sm" onClick={() => setDespachoAberto(false)}>Cancelar</button><button type="submit" className="k-btn k-btn-sm k-btn-primary" disabled={!despacho.nome.trim() || !despacho.ordem.trim() || despachando}>{despachando ? 'Despachando…' : 'Despachar'}</button></div>
            </form>}
            {formAberto && <form data-form-colega className="mt-2 k-card p-3 space-y-2" onSubmit={(e) => { e.preventDefault(); salvarColega(); }}>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <Campo rotulo="ID"><input required pattern="[a-z][a-z0-9_-]{0,31}" className={campo} value={f.id} onChange={(e) => setF({ ...f, id: e.target.value })} /></Campo>
                    <Campo rotulo="Nome"><input required maxLength={40} className={campo} value={f.nome} onChange={(e) => setF({ ...f, nome: e.target.value })} /></Campo>
                    <Campo rotulo="Origem"><select className={campo} value={f.origem} onChange={(e) => setF({ ...f, origem: e.target.value })}><option value="subagente">subagente</option><option value="sessao">sessão</option><option value="terminal_app">terminal do app</option><option value="assinatura">assinatura</option></select></Campo>
                    <Campo rotulo="Motor"><input required className={campo} value={f.motor} onChange={(e) => setF({ ...f, motor: e.target.value })} />{notaMotorAutomatico() && <p data-nota-motor className="k-meta mt-0.5">{notaMotorAutomatico()}</p>}</Campo>
                    <Campo rotulo="Pode pedir a (ids separados por vírgula)"><input className={campo} value={f.pode_pedir_a} onChange={(e) => setF({ ...f, pode_pedir_a: e.target.value })} /></Campo>
                    <Campo rotulo="Revisado por (id)"><select className={campo} value={f.revisado_por} onChange={(e) => setF({ ...f, revisado_por: e.target.value })}><option value="">— nenhum —</option>{colegasExistentes.filter((c) => c.id !== f.id).map((c) => <option key={c.id} value={c.id}>{c.nome} (@{c.id})</option>)}</select></Campo>
                </div>
                <Campo rotulo="Papel (20–4000 caracteres)"><textarea required minLength={20} maxLength={4000} rows={3} className={campo} value={f.papel} onChange={(e) => setF({ ...f, papel: e.target.value })} /></Campo>
                <div className="flex justify-end gap-2"><button type="button" className="k-btn k-btn-sm" onClick={() => setFormAberto(false)}>Cancelar</button><button type="submit" className="k-btn k-btn-sm k-btn-primary">Salvar</button></div>
            </form>}
            {trioAberto && <form data-form-trio className="mt-2 k-card p-3 space-y-2" onSubmit={(e) => { e.preventDefault(); criarTrio(); }}>
                <p className="text-k-sm text-koema-text">Cria 3 colegas: <b>pergunta → executa → revisa</b>. O servidor recusa se revisor e executor forem do mesmo motor ou família.</p>
                {notaMotorAutomatico() && <p data-nota-motor className="k-meta">{notaMotorAutomatico()} (troque ao menos o do revisor: a regra única devolve um só).</p>}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <Campo rotulo="Prefixo (ex. `analise`)"><input required pattern="[a-z][a-z0-9_-]{0,20}" className={campo} value={trio.prefixo} onChange={(e) => setTrio({ ...trio, prefixo: e.target.value })} /></Campo>
                    <Campo rotulo="Motor pergunta"><input required className={campo} value={trio.motor_pergunta} onChange={(e) => setTrio({ ...trio, motor_pergunta: e.target.value })} /></Campo>
                    <Campo rotulo="Motor executa"><input required className={campo} value={trio.motor_executa} onChange={(e) => setTrio({ ...trio, motor_executa: e.target.value })} /></Campo>
                    <Campo rotulo="Motor revisa (≠ executa)"><input required className={campo} value={trio.motor_revisa} onChange={(e) => setTrio({ ...trio, motor_revisa: e.target.value })} /></Campo>
                </div>
                <div className="flex justify-end gap-2"><button type="button" className="k-btn k-btn-sm" onClick={() => setTrioAberto(false)}>Cancelar</button><button type="submit" className="k-btn k-btn-sm k-btn-primary">Criar trio</button></div>
            </form>}
            {!col.dado?.colegas.length ? <p className="k-meta mt-1">{col.erro ? 'Não consegui consultar os colegas.' : !col.dado ? 'Lendo colegas…' : 'Nenhum colega cadastrado.'}</p> : <ul className="av-colegas mt-3">{col.dado.colegas.map((c) => { const bot = b?.bots.find((x) => x.colega === c.id); return <li key={c.id} data-colega={c.id} className="k-rowline py-3">
                <div className="flex flex-wrap items-start justify-between gap-x-2 gap-y-1">
                    <p className="flex flex-wrap items-center gap-x-2"><EntradaFicha id={c.id}><Avatar id={c.id} nome={c.nome} estado="sem_registro" /><span className="font-medium text-koema-text break-words">{c.nome}</span></EntradaFicha><span className="av-papel" title={c.papel}>{c.papel}</span><span className="k-meta">@{c.id}</span><Chip>{ORIGEM[c.origem] || c.origem}</Chip><span className="k-meta break-all">{c.motor}</span>{bot?.ligado && <Chip tom={sil ? 'ambar' : 'verde'}>{sil ? 'calado pelo silêncio' : 'fala sozinho'}</Chip>}</p>
                    <button className="k-btn k-btn-sm text-koema-danger" onClick={() => removerColega(c.id)}>Remover</button>
                </div>
                <p className="text-k-sm text-koema-muted k-clamp2 break-words">{c.papel}</p>
                <div className="mt-1.5 grid grid-cols-1 sm:grid-cols-3 gap-x-3 gap-y-1 text-k-xs">
                    <div className="k-card px-2 py-1"><span className="text-koema-faint block">Pode usar</span><span className="text-koema-text">{[c.pode?.ler && 'ler', c.pode?.gravar && 'gravar', c.pode?.terminal && 'terminal'].filter(Boolean).join(', ') || 'nada'}</span></div>
                    <div className="k-card px-2 py-1"><span className="text-koema-faint block">Pede a</span><span className="text-koema-text">{c.pode_pedir_a?.length ? c.pode_pedir_a.map((id) => nomeDe(id)).join(', ') : 'ninguém'}</span></div>
                    <div className="k-card px-2 py-1"><span className="text-koema-faint block">Revisado por</span><span className="text-koema-text">{c.revisado_por ? nomeDe(c.revisado_por) : 'ninguém'}</span></div>
                </div>
                {b && <Gatilhos c={c} bot={bot} tetos={b.tetos} feito={tudo} />}
            </li>; })}</ul>}
        </section>
        </details>}
    </div>;
}
