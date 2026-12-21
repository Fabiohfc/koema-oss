// Caixa de entrada multicanal (onda 18): WhatsApp, Telegram, Slack e Discord na mesma tela.
// WhatsApp: leitura pelo daemon existente (D485). Telegram: leitura pelo serviço que já existe na máquina,
// sem segunda conexão ao bot. Slack/Discord: conectores prontos mas desligados de fábrica (token via cofre).
// Filtro por canal no topo; "Depois" e "Responder" seguem o mesmo fluxo de três passos do WhatsApp.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { pega, manda, ha, plural, semCaminho, doisTempos } from './api';
import { Vazio, Chip, avisa, confirma } from './kit';
import { ChevronRight } from 'lucide-react';
import CelularHub from './CelularHub';

type Canal = 'whatsapp' | 'telegram' | 'slack' | 'discord' | 'celular';
interface Item { chat: string; nome: string; msg: string; quando: string; tipo?: string; texto: string; pede_resposta: boolean; estacionado: boolean; politica: string; canal?: Canal }
interface Lista { itens: Item[]; parcial: boolean; contagem: { sem_resposta: number; estacionadas: number; falhas: number }; envio: boolean; motivos_desligados?: string[] }
interface Pedido { id: string; chat: string; nome: string; pergunta: string; rascunho: string; canal?: Canal }
type Resposta = { pedido: Pedido; texto: string; final?: string; enviando?: boolean; erro?: string };
let guardada: Resposta | null = null;
// C11 · fila de pedidos de acesso: contato novo ou nível "acao" sem dono aprovado.
interface PedidoAcesso { id: string; chave: string; chat: string; canal: string; nome: string; motivo: string; situacao: 'pendente' | 'aprovado' | 'recusado'; criado_em: number }
interface ListaAcessos { acessos: PedidoAcesso[] }

// L3 (onda 17L item 4): assunto inferido por palavras-chave simples para agrupamento.
const PALAVRAS_ASSUNTO: [RegExp, string][] = [
    [/pagament|boleto|fatura|cobranç|pix|transfer/i, 'Pagamento'],
    [/contrat|propost|orçament|preç/i, 'Contrato/Proposta'],
    [/suport|problema|erro|bug|falha|ajuda/i, 'Suporte'],
    [/reuni|agend|horári|data|confirm/i, 'Reunião'],
    [/entreg|praz|envi|remess|frete/i, 'Entrega'],
    [/cancel|devol|estorn|reembols/i, 'Cancelamento'],
    [/dúvida|pergunt|questã|como|quando/i, 'Dúvida'],
];
const assuntoDe = (texto: string): string => {
    for (const [re, rotulo] of PALAVRAS_ASSUNTO) if (re.test(texto)) return rotulo;
    return 'Outros';
};
type ModoGrupo = 'pessoa' | 'assunto' | 'tudo';

const CANAIS: { id: Canal; rotulo: string }[] = [
    { id: 'whatsapp', rotulo: 'WhatsApp' },
    { id: 'telegram', rotulo: 'Telegram' },
    { id: 'slack', rotulo: 'Slack' },
    { id: 'discord', rotulo: 'Discord' },
    { id: 'celular', rotulo: 'Celular' },
];

export default function Inbox() {
    const [canal, setCanal] = useState<Canal>('whatsapp');
    const [e, setE] = useState<{ d?: Lista; erro?: string; detalhe?: string; lendo: boolean; desde: number }>(() => ({ lendo: true, desde: Date.now() }));
    const [aba, setAba] = useState<'abertas' | 'depois'>('abertas');
    const [modo, setModo] = useState<ModoGrupo>('pessoa');
    const [colapsados, setColapsados] = useState<Record<string, boolean>>({});
    const [resp, setResp] = useState<Resposta | null>(() => guardada && { ...guardada, enviando: false });
    useEffect(() => { guardada = resp; }, [resp]);
    const [enviados, setEnviados] = useState<{ nome: string; em: string; canal?: Canal }[]>([]);
    const [seg, setSeg] = useState(0);
    // C11 · pedidos de acesso pendentes: lista própria, independente do canal selecionado.
    const [acessos, setAcessos] = useState<{ lista: PedidoAcesso[]; lendo: boolean; erro?: string }>({ lista: [], lendo: true });
    const leAcessos = useCallback(() => {
        setAcessos((a) => ({ ...a, lendo: true, erro: undefined }));
        pega<ListaAcessos>('inbox/acessos?situacao=pendente').then(
            (d) => setAcessos({ lista: d.acessos || [], lendo: false }),
            (x: Error) => setAcessos((a) => ({ ...a, lendo: false, erro: x.message }))
        );
    }, []);
    useEffect(() => { leAcessos(); }, [leAcessos]);
    // D1017: a listagem do canal é que põe contato sem regra na fila; relê a fila quando ela chega.
    useEffect(() => { if (e.d) leAcessos(); }, [e.d, leAcessos]);
    const decideAcesso = async (id: string, decisao: 'aprovado' | 'recusado') => {
        try {
            await manda('inbox/acessos/decidir', { id, decisao });
            leAcessos();
        } catch (x) { avisa((x as Error).message, true); }
    };

    const rotaLista = canal === 'whatsapp' ? 'inbox' : `inbox/canais/${canal}`;
    const prefixoRota = canal === 'whatsapp' ? 'inbox' : `inbox/canais/${canal}`;

    const le = useCallback((fresca = false) => {
        if (canal === 'celular') return; // D1043: a aba Celular tem a própria tela (CelularHub)
        setE((a) => ({ ...a, erro: undefined, lendo: true, desde: Date.now() }));
        pega<Lista>(`${rotaLista}${fresca ? '?fresca=1' : ''}`).then(
            (d) => setE({ d, lendo: false, desde: 0 }),
            (x: Error & { detalhe?: string }) => setE((a) => ({ d: a.d, erro: x.message, detalhe: x.detalhe, lendo: false, desde: 0 }))
        );
    }, [rotaLista, canal]);

    useEffect(() => { le(); }, [le]);
    useEffect(() => { if (!e.lendo) return; const t = window.setInterval(() => setSeg(Math.round((Date.now() - e.desde) / 1000)), 1000); return () => window.clearInterval(t); }, [e.lendo, e.desde]);

    const d = e.d, itensBrutos = d?.itens.filter((i) => (aba === 'depois' ? i.estacionado : !i.estacionado)) ?? [];
    // L3 (onda 17L item 4): agrupamento memoizado por Pessoa/Assunto/Tudo, preservando filtro por canal (C2).
    const grupos = useMemo(() => {
        if (modo === 'tudo') return [{ chave: '__tudo__', rotulo: '', itens: itensBrutos }];
        const mapa = new Map<string, Item[]>();
        for (const i of itensBrutos) {
            const k = modo === 'pessoa' ? (i.nome || 'Contato sem nome') : assuntoDe(i.texto || i.msg || '');
            let lista = mapa.get(k);
            if (!lista) { lista = []; mapa.set(k, lista); }
            lista.push(i);
        }
        return Array.from(mapa.entries()).map(([chave, itens]) => ({ chave, rotulo: chave, itens })).sort((a, b) => b.itens.length - a.itens.length);
    }, [itensBrutos, modo]);
    const alternaColapso = (k: string) => setColapsados((c) => ({ ...c, [k]: !c[k] }));
    const acao = async (rota: string, corpo: unknown, ok?: string) => {
        try { const r = await manda<Record<string, unknown>>(`${prefixoRota}/${rota}`, corpo); if (ok) avisa(ok); return r; }
        catch (x) { avisa((x as Error).message, true); return null; }
    };
    const estaciona = async (i: Item, voltar = false) => {
        if (await acao('estacionar', voltar ? { chat: i.chat, voltar: true } : { chat: i.chat, msg: i.msg }, voltar ? 'Voltou para a lista.' : 'Guardada para depois.')) le();
    };
    const responde = async (i: Item) => {
        const r = await acao('pedir', { chat: i.chat });
        if (r?.pedido) setResp({ pedido: { ...(r.pedido as Pedido), canal }, texto: (r.pedido as Pedido).rascunho || '' });
    };
    const previa = async () => {
        if (!resp) return;
        const r = await acao('preparar', { pedido: resp.pedido.id, texto: resp.texto });
        if (r?.texto_final) setResp({ ...resp, final: String(r.texto_final), erro: undefined });
    };
    const envia = async () => {
        if (!resp?.final) return;
        const nome = resp.pedido.nome || 'este contato';
        const nomeCanal = CANAIS.find((c) => c.id === canal)?.rotulo || canal;
        if (!(await confirma({ titulo: `Enviar para ${nome}?`, linhas: [resp.final, `A mensagem sai agora pelo ${nomeCanal}, exatamente com este texto. Não dá para desfazer.`], rotulo: `Enviar para ${nome}` }))) return;
        setResp({ ...resp, enviando: true });
        try {
            const r = await manda<{ nome: string; em: string }>(`${prefixoRota}/enviar`, { pedido: resp.pedido.id, chat: resp.pedido.chat, texto: resp.final, confirmar: true });
            setEnviados((l) => [{ nome: r.nome || nome, em: r.em, canal }, ...l]); setResp(null); le(true);
        } catch (x) { setResp((a) => a && { ...a, enviando: false, erro: (x as Error).message }); }
    };

    const nomeCanal = CANAIS.find((c) => c.id === canal)?.rotulo || canal;
    if (canal === 'celular') return <section aria-label="Caixa de entrada — Celular" className="min-w-0">
        <span className="inline-flex gap-1 flex-wrap mb-2" role="group" aria-label="Filtrar por canal">
            {CANAIS.map((c) => <button key={c.id} aria-pressed={canal === c.id} onClick={() => { setCanal(c.id); setResp(null); }}
                className={`px-3 min-h-[32px] rounded-k-md text-k-sm ${canal === c.id ? 'bg-koema-line/10 text-koema-text font-medium' : 'text-koema-muted hover:bg-koema-line/[0.06]'}`}>{c.rotulo}</button>)}
        </span>
        <CelularHub />
    </section>;
    return (
        <section aria-label={`Caixa de entrada — ${nomeCanal}`} className="min-w-0">
            <header className="flex flex-wrap items-center gap-x-3 gap-y-2 mb-2">
                <span className="inline-flex gap-1 flex-wrap" role="group" aria-label="Filtrar por canal">
                    {CANAIS.map((c) => (
                        <button key={c.id} aria-pressed={canal === c.id} onClick={() => { setCanal(c.id); setResp(null); }}
                            className={`px-3 min-h-[32px] rounded-k-md text-k-sm ${canal === c.id ? 'bg-koema-line/10 text-koema-text font-medium' : 'text-koema-muted hover:bg-koema-line/[0.06]'}`}>
                            {c.rotulo}
                        </button>
                    ))}
                </span>
                <span className="inline-flex gap-1 ml-2" role="group" aria-label="Qual lista ver">
                    {([['abertas', 'Sem resposta', d ? d.contagem.sem_resposta - d.contagem.estacionadas : null], ['depois', 'Depois', d?.contagem.estacionadas ?? null]] as const).map(([k, r, n]) =>
                        <button key={k} aria-pressed={aba === k} onClick={() => setAba(k)}
                            className={`px-3 min-h-[32px] rounded-k-md text-k-sm ${aba === k ? 'bg-koema-line/10 text-koema-text font-medium' : 'text-koema-muted hover:bg-koema-line/[0.06]'}`}>
                            {r}{n != null && <span className="ml-1.5 text-koema-faint">{n}</span>}
                        </button>)}
                </span>
                {aba === 'abertas' && <span className="inline-flex gap-1 ml-2" role="group" aria-label="Agrupar por">
                    {([['pessoa', 'Pessoa'], ['assunto', 'Assunto'], ['tudo', 'Tudo']] as const).map(([k, r]) =>
                        <button key={k} aria-pressed={modo === k} onClick={() => setModo(k)}
                            className={`px-2.5 min-h-[28px] rounded-k-sm text-k-xs ${modo === k ? 'bg-koema-accent/15 text-koema-accent font-medium' : 'text-koema-muted hover:bg-koema-line/[0.06]'}`}>
                            {r}
                        </button>)}
                </span>}
                <span className="flex-1" />
                {d && <button className="k-btn k-btn-sm k-btn-ghost" disabled={e.lendo} onClick={() => le(true)}>{e.lendo ? `Atualizando… ${seg} s` : 'Atualizar'}</button>}
            </header>
            {canal === 'telegram' && <AutoTelegram />}
            {/* C11 · Pedidos de acesso: fila independente de canal. */}
            <section aria-label="Pedidos de acesso" className="mb-3 k-card px-4 py-3">
                <h2 className="font-semibold text-koema-text mb-2">Pedidos de acesso{acessos.lista.length > 0 && <span className="ml-1.5 text-koema-faint font-normal">{acessos.lista.length}</span>}</h2>
                {acessos.lendo
                    ? <p className="text-k-sm text-koema-muted">Carregando pedidos…</p>
                    : acessos.erro
                        ? <p className="text-k-sm text-koema-danger">Não deu para carregar os pedidos: {semCaminho(acessos.erro)}</p>
                        : acessos.lista.length === 0
                            ? <p className="text-k-sm text-koema-muted">Nenhum pedido pendente.</p>
                            : <ul className="space-y-2">{acessos.lista.map((p) => (
                                <li key={p.id} className="flex flex-wrap items-start gap-x-3 gap-y-1 border-b border-koema-line/[0.06] last:border-b-0 pb-2 last:pb-0">
                                    <div className="min-w-0 flex-1">
                                        <b className="font-medium text-koema-text break-words">{p.nome || 'Contato sem nome'}</b>
                                        <span className="k-meta ml-2">{p.canal}</span>
                                        {p.motivo && <p className="text-k-sm text-koema-muted break-words">{p.motivo}</p>}
                                        <p className="k-meta text-koema-faint">{ha(p.criado_em)}</p>
                                    </div>
                                    <div className="flex gap-2 shrink-0">
                                        <button className="k-btn k-btn-sm" onClick={() => decideAcesso(p.id, 'aprovado')}>Aprovar</button>
                                        <button className="k-btn k-btn-sm k-btn-ghost" onClick={() => decideAcesso(p.id, 'recusado')}>Recusar</button>
                                    </div>
                                </li>
                            ))}</ul>}
            </section>
            {enviados.filter((x) => x.canal === canal).map((x) => (
                <p key={x.em} role="status" className="mb-2 px-3.5 py-2 rounded-k-md bg-koema-ok/10 text-k-sm text-koema-text">
                    Enviada para {x.nome} às {new Date(x.em).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}.
                </p>
            ))}
            {d?.parcial && <p className="mb-2 text-k-sm text-koema-muted">A lista pode estar incompleta: há mais conversas recentes do que a leitura alcança de uma vez.</p>}
            {d && !d.envio && <p className="mb-2 text-k-sm text-koema-muted">Esta instância é só de leitura: dá para ver quem espera resposta, não responder nem guardar para depois.</p>}
            {d?.motivos_desligados && d.motivos_desligados.length > 0 && (
                <p className="mb-2 text-k-sm text-koema-muted">Canais desligados: {d.motivos_desligados.join('; ')}.</p>
            )}
            {e.erro && <div role={d ? 'alert' : undefined} data-erro-canal className="mb-2 text-k-sm text-koema-danger">
                {d && <p>Não deu para atualizar a lista do {nomeCanal} agora; o que está abaixo é a última leitura.</p>}
                <details data-tecnico className="k-detalhe mt-1 text-koema-muted"><summary>Detalhe técnico</summary>
                    <p className="k-meta break-words">{semCaminho(e.erro)}</p>
                    {e.detalhe && <p data-detalhe-servidor className="k-meta break-words">{semCaminho(e.detalhe)}</p>}
                </details></div>}
            <div className="k-card">
                {!d ? (e.lendo
                    ? <div role="status" className="px-5 py-8 text-center"><p className="font-semibold text-koema-text">Lendo as conversas no {nomeCanal}… {seg} s</p>
                        <p className="mt-1 text-k-sm text-koema-muted">A primeira leitura pode levar alguns segundos.</p></div>
                    : <Vazio erro titulo={`${nomeCanal} não respondeu`} sub={`Sem a leitura, não dá para saber quem espera resposta no ${nomeCanal}.`}
                        acao={<button className="k-btn" onClick={() => le(true)}>Tentar de novo</button>} />)
                    : itensBrutos.length === 0
                        ? <Vazio titulo={aba === 'depois' ? 'Nada guardado para depois' : 'Ninguém esperando resposta'}
                            sub={aba === 'depois' ? undefined : `Nos últimos 7 dias, toda conversa no ${nomeCanal} terminou com uma mensagem sua.`} />
                        : grupos.map((g) => {
                            const colapsado = !!colapsados[g.chave];
                            if (modo === 'tudo') {
                                return g.itens.map((i) => {
                                    const aberta = resp?.pedido.chat === i.chat && resp?.pedido.canal === canal;
                                    return <article key={`${i.canal || canal}_${i.chat}`} className="k-rowline px-4 py-3">
                                        <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                                            <b className="font-semibold text-koema-text break-words min-w-0">{i.nome || 'Contato sem nome'}</b>
                                            <span className="k-meta whitespace-nowrap">{ha(Date.parse(i.quando))}</span>
                                            {i.canal && i.canal !== 'whatsapp' && <Chip tom="neutro">{CANAIS.find((c) => c.id === i.canal)?.rotulo || i.canal}</Chip>}
                                            {i.pede_resposta && !i.estacionado && <Chip tom="ambar">parece pedir resposta</Chip>}
                                        </div>
                                        <p className="mt-1 text-k-sm text-koema-muted k-clamp2 break-words">{i.texto || (i.tipo && i.tipo !== 'chat' ? `(${i.tipo}, sem texto)` : '(sem texto)')}</p>
                                        {!aberta && <div className="mt-2 flex flex-wrap gap-2">
                                            {i.politica === 'perguntar' || canal !== 'whatsapp'
                                                ? <button className="k-btn k-btn-sm" disabled={!d.envio || !!resp} onClick={() => responde(i)}>Responder</button>
                                                : <span className="k-meta self-center">Este contato está marcado para a Koema nunca responder.</span>}
                                            <button className="k-btn k-btn-sm k-btn-ghost" disabled={!d.envio} onClick={() => estaciona(i, i.estacionado)}>{i.estacionado ? 'Voltar para a lista' : 'Depois'}</button>
                                        </div>}
                                        {aberta && resp && <div className="mt-3 pl-3 border-l-2 border-koema-line/15 space-y-2.5">
                                            <p className="text-koema-text">{resp.pedido.pergunta}</p>
                                            <textarea rows={3} maxLength={3900} value={resp.texto} disabled={resp.enviando} aria-label={`Resposta para ${i.nome}`}
                                                placeholder="Escreva a resposta. Enter só quebra linha; nada é enviado daqui."
                                                onChange={(ev) => setResp({ ...resp, texto: ev.target.value, final: undefined })} className="glass-input !py-2 text-k-sm" />
                                            {resp.final ? <div className="rounded-k-md border border-koema-line/15 px-3.5 py-2.5">
                                                <p className="k-meta">Vai sair exatamente assim, para {resp.pedido.nome || 'este contato'}:</p>
                                                <p className="mt-1 text-koema-text whitespace-pre-wrap break-words select-text">{resp.final}</p>
                                            </div> : <p className="k-meta">Antes de enviar, veja o texto final: ele sai com "Koema aqui:" na frente.</p>}
                                            {resp.erro && <p role="alert" className="text-k-sm text-koema-danger">{semCaminho(resp.erro)}</p>}
                                            <div className="flex flex-wrap gap-2">
                                                {!resp.final ? <button className="k-btn k-btn-sm" disabled={!resp.texto.trim()} onClick={previa}>Ver como vai sair</button>
                                                    : <button className="k-btn k-btn-sm k-btn-primary" disabled={resp.enviando} onClick={envia}>{resp.enviando ? 'Enviando…' : `Enviar para ${resp.pedido.nome || 'este contato'}`}</button>}
                                                <button className="k-btn k-btn-sm k-btn-ghost" disabled={resp.enviando} onClick={() => setResp(null)}>Cancelar</button>
                                            </div>
                                        </div>}
                                    </article>;
                                });
                            }
                            return <section key={g.chave} className="border-b border-koema-line/[0.09] last:border-b-0">
                                <button onClick={() => alternaColapso(g.chave)} className="w-full flex items-center gap-2 px-4 py-2.5 text-left hover:bg-koema-line/[0.04]" aria-expanded={!colapsado}>
                                    <ChevronRight size={14} className={`shrink-0 text-koema-faint transition-transform duration-[var(--k-fast)] ease-[var(--k-ease)] ${colapsado ? '' : 'rotate-90'}`} />
                                    <span className="min-w-0 flex-1 truncate font-medium text-koema-text">{g.rotulo}</span>
                                    <span className="shrink-0 text-k-xs text-koema-faint">{g.itens.length}</span>
                                </button>
                                {!colapsado && <div className="border-t border-koema-line/[0.06]">{g.itens.map((i) => {
                                    const aberta = resp?.pedido.chat === i.chat && resp?.pedido.canal === canal;
                                    return <article key={`${i.canal || canal}_${i.chat}`} className="k-rowline px-4 py-3 pl-9">
                                        <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                                            <b className="font-semibold text-koema-text break-words min-w-0">{i.nome || 'Contato sem nome'}</b>
                                            <span className="k-meta whitespace-nowrap">{ha(Date.parse(i.quando))}</span>
                                            {i.canal && i.canal !== 'whatsapp' && <Chip tom="neutro">{CANAIS.find((c) => c.id === i.canal)?.rotulo || i.canal}</Chip>}
                                            {i.pede_resposta && !i.estacionado && <Chip tom="ambar">parece pedir resposta</Chip>}
                                        </div>
                                        <p className="mt-1 text-k-sm text-koema-muted k-clamp2 break-words">{i.texto || (i.tipo && i.tipo !== 'chat' ? `(${i.tipo}, sem texto)` : '(sem texto)')}</p>
                                        {!aberta && <div className="mt-2 flex flex-wrap gap-2">
                                            {i.politica === 'perguntar' || canal !== 'whatsapp'
                                                ? <button className="k-btn k-btn-sm" disabled={!d.envio || !!resp} onClick={() => responde(i)}>Responder</button>
                                                : <span className="k-meta self-center">Este contato está marcado para a Koema nunca responder.</span>}
                                            <button className="k-btn k-btn-sm k-btn-ghost" disabled={!d.envio} onClick={() => estaciona(i, i.estacionado)}>{i.estacionado ? 'Voltar para a lista' : 'Depois'}</button>
                                        </div>}
                                        {aberta && resp && <div className="mt-3 pl-3 border-l-2 border-koema-line/15 space-y-2.5">
                                            <p className="text-koema-text">{resp.pedido.pergunta}</p>
                                            <textarea rows={3} maxLength={3900} value={resp.texto} disabled={resp.enviando} aria-label={`Resposta para ${i.nome}`}
                                                placeholder="Escreva a resposta. Enter só quebra linha; nada é enviado daqui."
                                                onChange={(ev) => setResp({ ...resp, texto: ev.target.value, final: undefined })} className="glass-input !py-2 text-k-sm" />
                                            {resp.final ? <div className="rounded-k-md border border-koema-line/15 px-3.5 py-2.5">
                                                <p className="k-meta">Vai sair exatamente assim, para {resp.pedido.nome || 'este contato'}:</p>
                                                <p className="mt-1 text-koema-text whitespace-pre-wrap break-words select-text">{resp.final}</p>
                                            </div> : <p className="k-meta">Antes de enviar, veja o texto final: ele sai com "Koema aqui:" na frente.</p>}
                                            {resp.erro && <p role="alert" className="text-k-sm text-koema-danger">{semCaminho(resp.erro)}</p>}
                                            <div className="flex flex-wrap gap-2">
                                                {!resp.final ? <button className="k-btn k-btn-sm" disabled={!resp.texto.trim()} onClick={previa}>Ver como vai sair</button>
                                                    : <button className="k-btn k-btn-sm k-btn-primary" disabled={resp.enviando} onClick={envia}>{resp.enviando ? 'Enviando…' : `Enviar para ${resp.pedido.nome || 'este contato'}`}</button>}
                                                <button className="k-btn k-btn-sm k-btn-ghost" disabled={resp.enviando} onClick={() => setResp(null)}>Cancelar</button>
                                            </div>
                                        </div>}
                                    </article>;
                                })}</div>}
                            </section>;
                        })}
            </div>
            {d && <p className="k-meta mt-2 px-1">{plural(d.contagem.sem_resposta, 'conversa sem resposta', 'conversas sem resposta')} nos últimos 7 dias{d.contagem.estacionadas ? ` (${d.contagem.estacionadas} em Depois)` : ''}.{d.contagem.falhas ? ` ${plural(d.contagem.falhas, 'conversa não pôde ser lida', 'conversas não puderam ser lidas')}.` : ''} O conteúdo fica só nesta tela.</p>}
        </section>
    );
}
// D1042 · resposta automática no Telegram: a Koema responde sozinha cada mensagem nova sua no bot. Liga e desliga pelo cartão.
function AutoTelegram() {
    const [a, setA] = useState<{ ligado: boolean; ultima: { em: string; ok: boolean; por: string | null; erro?: string } | null } | null>(null);
    const le = useCallback(() => { pega<NonNullable<typeof a>>('conectores/telegram-auto').then(setA, () => setA(null)); }, []);
    useEffect(() => { le(); const t = setInterval(le, 5000); return () => clearInterval(t); }, [le]);
    if (!a) return null;
    const troca = () => doisTempos<{ feito: string }>(`conectores/telegram-auto/${a.ligado ? 'desligar' : 'ligar'}`, {},
        (resumo) => confirma({ titulo: a.ligado ? 'Desligar a resposta automática?' : 'Ligar a resposta automática no Telegram?', linhas: resumo.split('\n'), rotulo: a.ligado ? 'Desligar' : 'Ligar' }))
        .then((r) => { if (r) { avisa(`${r.feito}.`); le(); } }, (e: Error) => avisa(e.message, true));
    return <section aria-label="Resposta automática no Telegram" data-auto-telegram className="mb-3 k-card px-4 py-3 flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <span className="min-w-0 flex-1 basis-[240px]">
            <span className="font-medium text-koema-text">Resposta automática</span>
            <span className="k-meta block">{a.ligado ? 'A Koema responde sozinha cada mensagem nova sua no bot, com "Koema aqui:".' : 'Desligada: as mensagens chegam aqui e você responde pelo cartão.'}</span>
            {a.ultima && <span className="k-meta block">Última: {new Date(a.ultima.em).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })} · {a.ultima.ok ? `respondida${a.ultima.por ? ` (${a.ultima.por})` : ''}` : `falhou (${a.ultima.erro || 'sem detalhe'})`}</span>}
        </span>
        <Chip tom={a.ligado ? 'verde' : 'neutro'}>{a.ligado ? 'ligada' : 'desligada'}</Chip>
        <button className="k-btn k-btn-sm" onClick={() => void troca()}>{a.ligado ? 'Desligar…' : 'Ligar…'}</button>
    </section>;
}
