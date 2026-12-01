// Onda 19c · seção 12 "Navegador e uso do computador". Duas telas, as duas em Configurações:
//  · UsoComputador (Configurações › Uso do computador): estado pausado/ativo, parada de emergência, última captura, linha do tempo das
//    ações com o veredito do juiz de tela, e a lista de apps e janelas permitidos. O uso do computador mora no koema-tela (fora do app);
//    aqui só se lê o que ele deixa em disco e se cria ou tira o arquivo de pausa.
//  · NavegadorVivo (Configurações › Navegador do agente, abaixo da chave): a página atual do navegador do agente, quem está no controle,
//    pedidos que esperam você (site, download, formulário), regra de sites, console e rede, e os passos gravados de cada sessão.
// Toda permissão que ALARGA o que o agente pode fazer passa pela confirmação do servidor (428 → diálogo → token do clique).
import { useEffect, useState } from 'react';
import { useRota, pega, manda, doisTempos, erroLegivel, ha, plural } from './api';
import { Chip, Esqueleto, Detalhe, Falha, avisa, confirma, type Tom } from './kit';

const falha = (e: unknown) => avisa(`Não deu: ${erroLegivel(e)}.`, true);
const pergunta = (titulo: string, rotulo: string) => (resumo: string) => confirma({ titulo, linhas: resumo.split('\n'), rotulo });
const dito = (x: { feito?: string } | null) => { if (x?.feito) avisa(`${x.feito[0].toUpperCase()}${x.feito.slice(1)}.`); };
const horaCheia = (t: number | null) => (t ? new Date(t).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '—');
const campo = 'glass-input !py-1.5 text-k-sm w-full min-w-0';
const Bloco = ({ titulo, sub, children, marca }: { titulo: string; sub?: string; children?: React.ReactNode; marca?: string }) =>
    <section className="k-card px-4 py-3 space-y-2" {...(marca ? { [`data-${marca}`]: true } : {})}><div><h3 className="!text-k-md !font-semibold !tracking-normal text-koema-text">{titulo}</h3>{sub && <p className="k-meta">{sub}</p>}</div>{children}</section>;
/** Estado vazio no estilo da tela Criar: caixa tracejada, uma frase e o que fazer. */
const Tracejado = ({ titulo, sub, marca }: { titulo: string; sub?: string; marca?: string }) =>
    <div role="status" {...(marca ? { [`data-${marca}`]: true } : {})} className="rounded-k-lg border border-dashed border-koema-line/25 px-5 py-9 text-center">
        <p className="text-k-md font-medium text-koema-text">{titulo}</p>{sub && <p className="text-k-sm text-koema-muted mt-1 max-w-md mx-auto">{sub}</p>}</div>;
/** Imagem que o servidor entrega como endereço de dados (print). undefined = buscando; null = não há. */
function useImagem(rota: string | null) {
    const [e, setE] = useState<{ rota: string; img: string | null } | null>(null);
    useEffect(() => {
        if (!rota) return;
        let fim = false;
        pega<{ imagem: string | null }>(rota).then((d) => { if (!fim) setE({ rota, img: d.imagem }); }, () => { if (!fim) setE({ rota, img: null }); });
        return () => { fim = true; };
    }, [rota]);
    return rota && e?.rota === rota ? e.img : rota ? undefined : null;
}
const Print = ({ rota, alt, className = '' }: { rota: string | null; alt: string; className?: string }) => {
    const img = useImagem(rota);
    return img ? <img src={img} alt={alt} className={`block w-full h-auto rounded-k-md border border-koema-line/10 ${className}`} />
        : <div className={`rounded-k-md border border-dashed border-koema-line/25 px-3 py-6 text-center k-meta ${className}`}>{img === undefined ? 'Carregando a imagem…' : 'Sem imagem guardada'}</div>;
};
/** Lista editável de nomes (sites, janelas): chips com "Tirar" e um campo para acrescentar. */
function Lista({ itens, vazio, rotulo, dica, botao, poe, tira, ocupado }: { itens: string[]; vazio: string; rotulo: string; dica: string; botao: string; poe: (v: string) => void; tira: (v: string) => void; ocupado: boolean }) {
    const [novo, setNovo] = useState('');
    return <div className="space-y-2">
        {itens.length ? <ul className="flex flex-wrap gap-1.5">{itens.map((x) => <li key={x} className="k-badge text-koema-text border-koema-line/15 bg-koema-line/[0.05] max-w-full">
            <span className="min-w-0 truncate">{x}</span><button className="text-koema-muted hover:text-koema-text underline-offset-2 hover:underline" disabled={ocupado} aria-label={`Tirar ${x}`} onClick={() => tira(x)}>Tirar</button></li>)}</ul>
            : <p className="k-meta">{vazio}</p>}
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (novo.trim()) { poe(novo.trim()); setNovo(''); } }}>
            <input aria-label={rotulo} className={campo} placeholder={dica} value={novo} maxLength={80} onChange={(e) => setNovo(e.target.value)} />
            <button className="k-btn k-btn-sm shrink-0" disabled={ocupado || !novo.trim()}>{botao}</button>
        </form>
    </div>;
}

// ════════ Uso do computador ════════
interface Veredito { veredito: 'ok' | 'nao_mudou' | 'fora' | 'pendente'; rotulo: string; motivo?: string; pct?: number }
interface AcaoTela { n: number; em: number | null; acao: string; alvo: string; janela: string | null; ok: boolean; motivo: string | null; recusada: boolean; fora_da_lista: boolean; antes: string | null; depois: string | null; juiz: Veredito | null }
interface EstadoTela { instalado: boolean; pausado: boolean; pausado_desde: number | null; ultimo_print: { id: string; em: number } | null; acoes: AcaoTela[]; permitidos: string[]; guarda_prints: boolean; fora_da_lista: number }
const TOM_JUIZ: Record<Veredito['veredito'], Tom> = { ok: 'verde', nao_mudou: 'ambar', fora: 'vermelho', pendente: 'neutro' };
const printTela = (id: string | null) => (id ? `o2/tela/print?id=${encodeURIComponent(id)}` : null);

function LinhaAcao({ a }: { a: AcaoTela }) {
    const [aberta, setAberta] = useState(false), temDetalhe = Boolean(a.antes || a.depois || a.motivo || a.juiz?.motivo);
    return <li className="k-rowline" data-tela-acao>
        <button className="w-full text-left py-2 flex flex-wrap items-center gap-x-3 gap-y-1 disabled:cursor-default" aria-expanded={temDetalhe ? aberta : undefined} disabled={!temDetalhe} onClick={() => setAberta(!aberta)}>
            <span className="k-meta font-mono whitespace-nowrap">{horaCheia(a.em)}</span>
            <span className="min-w-0 flex-1 basis-40 text-k-sm"><span className="font-medium text-koema-text">{a.acao}</span>{a.alvo && <span className="text-koema-muted break-words"> {a.alvo}</span>}
                {a.janela && <span className="block k-meta truncate">{a.janela}</span>}</span>
            {a.fora_da_lista && <Chip tom="ambar" title="Esta janela não está na lista de apps e janelas permitidos">fora da lista</Chip>}
            {!a.ok ? <Chip tom="neutro" title={a.motivo || undefined}>{a.recusada ? 'recusada' : 'falhou'}</Chip>
                : a.juiz ? <Chip tom={TOM_JUIZ[a.juiz.veredito]} ponto title={a.juiz.motivo}>{a.juiz.rotulo}</Chip> : <span className="k-meta">sem imagem para comparar</span>}
        </button>
        {aberta && <div className="pb-3 space-y-2">
            {(a.motivo || a.juiz?.motivo) && <p className="text-k-sm text-koema-muted">{a.motivo || a.juiz?.motivo}{a.juiz?.pct != null && a.juiz.veredito !== 'pendente' ? ` (${String(a.juiz.pct).replace('.', ',')}% da tela mudou)` : ''}.</p>}
            {(a.antes || a.depois) && <div className="grid gap-2 sm:grid-cols-2">
                <figure><figcaption className="k-meta mb-1">Antes</figcaption><Print rota={printTela(a.antes)} alt="Tela antes da ação" /></figure>
                <figure><figcaption className="k-meta mb-1">Depois</figcaption><Print rota={printTela(a.depois)} alt="Tela depois da ação" /></figure></div>}
        </div>}
    </li>;
}

export function UsoComputador() {
    const r = useRota<EstadoTela>('o2/tela', 3000), [ocupado, setOcupado] = useState(false);
    if (!r.dado) return r.erro ? <Falha titulo="Sem resposta do serviço local" sub="Não dá para ver nem pausar o uso do computador agora. Para parar na hora mesmo assim, crie o arquivo PAUSAR na pasta do koema-tela." /> : <Esqueleto linhas={3} oQue="o uso do computador" />;
    const d = r.dado;
    const faz = async (fn: () => Promise<{ feito?: string } | null>) => { setOcupado(true); try { dito(await fn()); r.denovo(); } catch (e) { falha(e); } setOcupado(false); };
    const grava = (permitidos: string[]) => faz(() => manda('o2/tela/permitidos', { permitidos }));
    return <div className="space-y-4 max-w-3xl mx-auto" data-uso-computador>
        <section className="k-card px-5 py-6 text-center space-y-3" data-tela-estado={d.pausado ? 'pausado' : 'ativo'} aria-live="polite">
            <Chip tom={d.pausado ? 'ambar' : 'verde'} ponto>{d.pausado ? `Pausado ${ha(d.pausado_desde)}` : 'Ativo'}</Chip>
            <p className="text-k-lg font-semibold text-koema-text">{d.pausado ? 'O agente não mexe no mouse nem no teclado' : 'O agente pode usar o mouse e o teclado'}</p>
            <p className="text-k-sm text-koema-muted max-w-md mx-auto">{d.pausado ? 'Toda ação de mouse e teclado é recusada até você retomar. Ver a tela continua possível.' : 'Cada ação fica na linha do tempo abaixo. Parar vale na hora, para qualquer agente que use esta máquina.'}</p>
            {d.pausado ? <button className="k-btn k-btn-primary" disabled={ocupado} onClick={() => void faz(() => doisTempos('o2/tela/retomar', {}, pergunta('Retomar o uso do computador?', 'Retomar')))}>Retomar…</button>
                : <button className="k-btn k-btn-danger" disabled={ocupado} onClick={() => void faz(() => manda('o2/tela/pausar', {}))}>Parar agora</button>}
        </section>

        {!d.instalado && <Tracejado marca="tela-vazio" titulo="O uso do computador ainda não deixou registro nesta máquina" sub="Quando um agente usar o koema-tela, as ações aparecem aqui. O botão de parar já funciona: a pausa vale assim que ele for usado." />}

        {d.instalado && <Bloco titulo="Última captura" sub={d.ultimo_print ? `Guardada ${ha(d.ultimo_print.em)}.` : undefined} marca="tela-print">
            {d.ultimo_print ? <Print rota={printTela(d.ultimo_print.id)} alt="Última captura da tela feita pelo agente" />
                : <Tracejado titulo="Nenhuma captura guardada" sub={d.guarda_prints ? 'A pasta de capturas está vazia.' : 'O koema-tela desta máquina não guarda as capturas em disco. Sem elas, o app mostra as ações, mas não a imagem nem o veredito do juiz.'} />}
        </Bloco>}

        {d.instalado && <Bloco titulo="Linha do tempo" sub={d.acoes.length ? `${plural(d.acoes.length, 'ação mais recente', 'ações mais recentes')}, da mais nova para a mais antiga. O juiz compara a tela antes e depois de cada uma.` : undefined} marca="tela-linha">
            {d.acoes.length ? <ul>{d.acoes.map((a) => <LinhaAcao key={`${a.n}-${a.em}`} a={a} />)}</ul> : <Tracejado titulo="Nenhuma ação registrada" sub="O agente ainda não usou o mouse nem o teclado." />}
        </Bloco>}

        <Bloco titulo="Apps e janelas permitidos" marca="tela-permitidos"
            sub={d.permitidos.length ? `Ação em janela fora desta lista aparece marcada na linha do tempo${d.fora_da_lista ? ` (${plural(d.fora_da_lista, 'ação marcada', 'ações marcadas')} agora)` : ''}. A lista não bloqueia sozinha: quem recusa a ação é o koema-tela.` : 'Com a lista vazia, nenhuma janela é marcada. A lista não bloqueia sozinha: quem recusa a ação é o koema-tela.'}>
            <Lista itens={d.permitidos} vazio="Nenhum app ou janela na lista." rotulo="Nome do app ou parte do título da janela" dica="Ex.: Editor de texto" botao="Acrescentar" ocupado={ocupado}
                poe={(v) => void grava([...d.permitidos, v])} tira={(v) => void grava(d.permitidos.filter((x) => x !== v))} />
        </Bloco>
    </div>;
}

// ════════ Navegador do agente, ao vivo ════════
interface Aba { id: string; titulo: string; url: string; ativa: boolean }
interface PedidoNav { id: string; tipo: 'site' | 'download' | 'formulario'; host: string; url: string; nome?: string; em: number; vence_em: number }
interface Vivo { controle: 'agente' | 'pausado' | 'dono'; aberto: boolean; aba: Aba | null; abas: Aba[]; pedidos: PedidoNav[]; sites: { sempre: string[]; nunca: string[]; uma_vez: string[] }; gravando: { id: string; passos: number } | null }
type ContextoNav = 'fechado' | 'em_branco' | 'sem_pagina' | 'web' | 'arquivo_local' | 'indisponivel';
interface AmostraNav { contexto: ContextoNav; abas: number | null }
interface ReciboNav {
    versao: 1; antes: AmostraNav; depois: AmostraNav; retorno: 'ok' | 'falha';
    observado: { sessao: 'abriu' | 'fechou' | 'mesma' | 'trocou' | 'nao_observado'; aba: 'mudou' | 'igual' | 'nao_observado'; endereco: 'mudou' | 'igual' | 'nao_observado' };
}
interface Passo { n: number; em: string; quem: string; acao: string; alvo: string; detalhe?: string; url: string; ok: boolean; erro?: string; print: string | null; recibo?: ReciboNav }
interface SessaoNav { id: string; em: number; passos: number; ultimo: string | null; em_curso: boolean }
const CONTROLE: Record<Vivo['controle'], [Tom, string, string]> = {
    agente: ['verde', 'O agente está no controle', 'Cada ação dele pede o seu cartão na conversa.'],
    pausado: ['ambar', 'Pausado', 'Nenhuma ação nova roda e a página não navega sozinha.'],
    dono: ['azul', 'Você está no controle', 'O agente espera. Clique na imagem para clicar na página; use os campos abaixo para ir a um endereço ou digitar.'],
};
const TITULO_PEDIDO: Record<PedidoNav['tipo'], (p: PedidoNav) => string> = {
    site: (p) => `A página quer abrir um site novo: ${p.host}`, download: (p) => `A página quer baixar "${p.nome}" de ${p.host}`, formulario: (p) => `A página quer enviar um formulário para ${p.host}`,
};

function Pedido({ p, denovo }: { p: PedidoNav; denovo: () => void }) {
    const [ocupado, setOcupado] = useState(false);
    const responde = async (escolha: string, rotulo?: string) => {
        setOcupado(true);
        try { dito(rotulo ? await doisTempos('o2/navegador/vivo/responder', { id: p.id, escolha }, pergunta(TITULO_PEDIDO[p.tipo](p), rotulo)) : await manda('o2/navegador/vivo/responder', { id: p.id, escolha })); denovo(); } catch (e) { falha(e); denovo(); }
        setOcupado(false);
    };
    return <section role="alert" className="k-card px-4 py-3 space-y-2 border-koema-warn/40" data-nav-pedido={p.tipo}>
        <p className="font-semibold text-koema-text break-words">{TITULO_PEDIDO[p.tipo](p)}</p>
        <p className="k-meta break-all">{p.url}</p>
        <p className="k-meta">Sem resposta, o pedido é negado às {horaCheia(p.vence_em)}. O navegador fica parado neste ponto até lá.</p>
        <div className="flex flex-wrap justify-end gap-2">
            {p.tipo === 'site' && <button className="k-btn k-btn-sm k-btn-ghost" disabled={ocupado} onClick={() => void responde('nunca')}>Bloquear este site</button>}
            <button className="k-btn k-btn-sm" disabled={ocupado} onClick={() => void responde('negar')}>Negar</button>
            {p.tipo === 'site' && <button className="k-btn k-btn-sm" disabled={ocupado} onClick={() => void responde('sempre', 'Permitir sempre')}>Permitir sempre…</button>}
            <button className="k-btn k-btn-sm k-btn-primary" disabled={ocupado} onClick={() => void responde(p.tipo === 'site' ? 'uma_vez' : 'permitir', p.tipo === 'site' ? 'Permitir uma vez' : p.tipo === 'download' ? 'Baixar' : 'Enviar')}>{p.tipo === 'site' ? 'Permitir uma vez…' : p.tipo === 'download' ? 'Baixar…' : 'Enviar…'}</button>
        </div>
    </section>;
}

const CLASSE_CONTEXTO_NAV: Record<ContextoNav, string> = {
    fechado: 'Navegador fechado', em_branco: 'Aba em branco', sem_pagina: 'Sem página observável',
    web: 'Página web', arquivo_local: 'Arquivo local', indisponivel: 'Contexto indisponível',
};
const ESTADO_SESSAO_NAV: Record<ReciboNav['observado']['sessao'], string> = {
    abriu: 'Sessão aberta', fechou: 'Sessão fechada', mesma: 'Mesma sessão', trocou: 'Sessão mudou', nao_observado: 'Sessão não comparada',
};
const ESTADO_ABA_NAV: Record<ReciboNav['observado']['aba'], string> = {
    mudou: 'Aba em foco mudou', igual: 'Mesma aba em foco', nao_observado: 'Aba não comparada',
};
const ESTADO_ENDERECO_NAV: Record<ReciboNav['observado']['endereco'], string> = {
    mudou: 'Endereço sem parâmetros mudou', igual: 'Mesmo endereço sem parâmetros', nao_observado: 'Endereço não comparado',
};
const amostraNav = (a: AmostraNav) => CLASSE_CONTEXTO_NAV[a.contexto] + (a.abas === null ? '' : ' · ' + plural(a.abas, 'aba', 'abas'));

function ReciboContextoNav({ r }: { r: ReciboNav }) {
    return <aside aria-label="Recibo de contexto do navegador" data-nav-recibo className="mb-2 rounded-k-md border border-koema-line/15 px-2.5 py-2 text-k-xs text-koema-muted space-y-1">
        <p className="font-medium text-koema-text">Contexto observado</p>
        <dl className="grid gap-x-3 gap-y-1 sm:grid-cols-2">{([{ titulo: 'Antes', amostra: r.antes }, { titulo: 'Depois', amostra: r.depois }]).map(({ titulo, amostra }) =>
            <div key={titulo}><dt className="font-medium text-koema-text">{titulo}</dt><dd>{amostraNav(amostra)}</dd></div>)}</dl>
        <p>{ESTADO_SESSAO_NAV[r.observado.sessao]} · {ESTADO_ABA_NAV[r.observado.aba]} · {ESTADO_ENDERECO_NAV[r.observado.endereco]}</p>
        <p>Retorno da ação: {r.retorno === 'ok' ? 'sucesso' : 'falha'}. O recibo não confirma alteração do conteúdo.</p>
    </aside>;
}

function PassosSessao({ s }: { s: SessaoNav }) {
    const r = useRota<{ passos: Passo[] }>(`o2/navegador/sessao?id=${s.id}`, s.em_curso ? 4000 : undefined), [aberto, setAberto] = useState<number | null>(null);
    if (!r.dado) return <p className="k-meta py-2">{r.erro ? 'Não deu para ler os passos desta sessão.' : 'Carregando os passos…'}</p>;
    return <ol data-nav-passos>{r.dado.passos.map((p) => <li key={p.n} className="k-rowline">
        <button className="w-full text-left py-2 flex flex-wrap items-center gap-x-3 gap-y-1 disabled:cursor-default" disabled={!p.print} aria-expanded={p.print ? aberto === p.n : undefined} onClick={() => setAberto(aberto === p.n ? null : p.n)}>
            <span className="k-meta font-mono w-7 text-right">{p.n}</span><span className="k-meta font-mono whitespace-nowrap">{horaCheia(Date.parse(p.em))}</span>
            <span className="min-w-0 flex-1 basis-40 text-k-sm"><span className="font-medium text-koema-text">{p.acao}</span>{p.alvo && <span className="text-koema-muted break-all"> {p.alvo}</span>}{p.detalhe && <span className="text-koema-muted"> · {p.detalhe}</span>}
                {p.erro && <span className="block k-meta break-words">{p.erro}</span>}</span>
            <Chip tom={p.quem === 'agente' ? 'neutro' : p.quem === 'dono' ? 'azul' : 'ambar'}>{p.quem === 'dono' ? 'você' : p.quem}</Chip>{!p.ok && <Chip tom="vermelho">não feito</Chip>}
        </button>
        {p.recibo?.versao === 1 && <ReciboContextoNav r={p.recibo} />}
        {aberto === p.n && <div className="pb-3 space-y-1"><p className="k-meta break-all">{p.url}</p><Print rota={`o2/navegador/passo?id=${s.id}&n=${p.n}`} alt={`Página no passo ${p.n}`} /></div>}
    </li>)}</ol>;
}

export function NavegadorVivo() {
    const r = useRota<Vivo>('o2/navegador/vivo', 2000), d = r.dado;
    const foto = useRota<{ imagem: string | null }>(d?.aberto ? 'o2/navegador/vivo/print' : null, 2000);
    const sessoes = useRota<{ sessoes: SessaoNav[] }>('o2/navegador/sessoes', 6000);
    const [ocupado, setOcupado] = useState(false), [url, setUrl] = useState(''), [texto, setTexto] = useState(''), [sessao, setSessao] = useState<string | null>(null), [verLeituras, setVerLeituras] = useState(false);
    type ReciboGesto = { sessao: string; n: number; em: string; acao: string; ok: boolean };
    const [recibos, setRecibos] = useState<ReciboGesto[]>([]), [leitura, setLeitura] = useState<string | null>(null);
    useEffect(() => { setLeitura(null); }, [d?.controle, d?.aberto, d?.aba?.id, d?.aba?.url]);
    const leituras = useRota<{ console: { em: number; nivel: string; texto: string }[]; rede: { em: number; metodo: string; url: string; tipo: string; status: number | null; erro?: string }[] }>(verLeituras && d?.aberto ? 'o2/navegador/vivo/leituras' : null, 3000);
    if (!d) return r.erro ? <Falha titulo="Sem resposta do navegador" sub="Não dá para ver nem controlar o navegador do agente agora." /> : <Esqueleto linhas={2} oQue="o navegador ao vivo" />;
    const faz = async (fn: () => Promise<{ feito?: string } | null>, calado?: boolean) => { setOcupado(true); try { const x = await fn(); if (!calado) dito(x); r.denovo(); foto.denovo(); } catch (e) { falha(e); } setOcupado(false); };
    const controle = (modo: Vivo['controle']) => faz(() => (modo === 'agente' ? doisTempos('o2/navegador/vivo/controle', { modo }, pergunta('Devolver o controle ao agente?', 'Devolver')) : manda('o2/navegador/vivo/controle', { modo })));
    const acaoDoDono = (rota: 'gesto' | 'ler-painel', c: Record<string, unknown>, calado = true) => faz(async () => {
        setLeitura(null);
        const x = await (rota === 'ler-painel' ? manda('o2/navegador/vivo/ler-painel', c) : manda('o2/navegador/vivo/gesto', c)) as { feito?: string; recibo?: ReciboGesto; visualizacao?: { tipo: 'texto-externo'; texto: string } } | null;
        if (x?.recibo) { const rec = x.recibo; setRecibos(ant => [...ant, rec].slice(-6)); }
        if (x?.visualizacao?.tipo === 'texto-externo' && typeof x.visualizacao.texto === 'string') setLeitura(x.visualizacao.texto);
        return x;
    }, calado);
    const gesto = (c: Record<string, unknown>, calado = true) => acaoDoDono('gesto', c, calado);
    const site = (acao: 'bloquear' | 'tirar', s: string) => faz(() => doisTempos('o2/navegador/vivo/sites', { acao, site: s }, pergunta('Desbloquear este site?', 'Desbloquear')));
    const [tom, estado, sub] = CONTROLE[d.controle], noControle = d.controle === 'dono';
    return <div className="space-y-4 mt-4" data-navegador-vivo>
        {d.pedidos.map((p) => <Pedido key={p.id} p={p} denovo={r.denovo} />)}

        <Bloco titulo="Ao vivo" sub={sub} marca="nav-vivo">
            <div className="flex flex-wrap items-center gap-2" data-nav-controle={d.controle}>
                <Chip tom={tom} ponto>{estado}</Chip><span className="flex-1" />
                {d.controle !== 'pausado' && <button className="k-btn k-btn-sm" disabled={ocupado} onClick={() => void controle('pausado')}>Pausar</button>}
                {d.controle !== 'dono' && <button className="k-btn k-btn-sm" disabled={ocupado} onClick={() => void controle('dono')}>Assumir</button>}
                {d.controle !== 'agente' && <button className="k-btn k-btn-sm k-btn-primary" disabled={ocupado} onClick={() => void controle('agente')}>Devolver ao agente…</button>}
            </div>
            {d.aberto ? <>
                <p className="text-k-sm text-koema-text break-all" data-nav-url><span className="text-koema-muted">Endereço: </span>{d.aba?.url || 'página em branco'}</p>
                {foto.dado?.imagem ? <img src={foto.dado.imagem} alt={`Página atual do navegador do agente${d.aba?.titulo ? `: ${d.aba.titulo}` : ''}`} data-nav-print
                    className={`block w-full h-auto rounded-k-md border border-koema-line/10 ${noControle ? 'cursor-crosshair' : ''}`}
                    onClick={noControle ? (e) => { const q = e.currentTarget.getBoundingClientRect(); void gesto({ tipo: 'clique', x: ((e.clientX - q.left) * 1280) / q.width, y: ((e.clientY - q.top) * 800) / q.height }); } : undefined} />
                    : <div className="rounded-k-md border border-dashed border-koema-line/25 px-3 py-10 text-center k-meta">Esperando a imagem da página…</div>}
                <p className="k-meta">A imagem se atualiza a cada 2 segundos.{d.gravando ? ` Sessão gravada: ${plural(d.gravando.passos, 'passo', 'passos')} até agora.` : ''}</p>
                {d.abas.length > 0 && <div data-nav-abas><p className="k-meta mb-1">{plural(d.abas.length, 'aba aberta', 'abas abertas')}</p>
                    <ul className="space-y-1">{d.abas.map((a) => <li key={a.id} className="flex items-center gap-2 text-k-sm"><Chip tom={a.ativa ? 'azul' : 'neutro'}>{a.ativa ? 'em uso' : 'aberta'}</Chip>
                        <span className="min-w-0 flex-1 truncate text-koema-text" title={a.url}>{a.titulo || a.url || 'página em branco'}</span>
                        {noControle && !a.ativa && <button className="k-btn k-btn-sm k-btn-ghost" disabled={ocupado} onClick={() => void gesto({ tipo: 'aba', id: a.id })}>Usar esta</button>}</li>)}</ul></div>}
            </> : <Tracejado marca="nav-fechado" titulo="O navegador do agente não está aberto" sub={noControle ? 'Digite um endereço abaixo para abrir.' : 'Ele abre sozinho quando a conversa pedir a primeira página, e a página aparece aqui.'} />}
            {noControle && <div className="space-y-2 pt-1" data-nav-gestos>
                <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (url.trim()) void gesto({ tipo: 'ir', url: /^[a-z]+:\/\//i.test(url.trim()) ? url.trim() : `https://${url.trim()}` }, false); }}>
                    <input aria-label="Endereço para abrir no navegador do agente" className={campo} placeholder="Endereço (ex.: exemplo.com)" value={url} onChange={(e) => setUrl(e.target.value)} />
                    <button className="k-btn k-btn-sm shrink-0" disabled={ocupado || !url.trim()}>Ir</button></form>
                {d.aberto && <button type="button" className="k-btn k-btn-sm" disabled={ocupado} onClick={() => void acaoDoDono('ler-painel', {})}>Ler texto da aba</button>}
                {leitura !== null && <section data-nav-leitura aria-label="Texto da aba" className="k-card p-2">
                    <p className="k-meta">Texto de fora, exibido só neste painel. Não fica no recibo.</p>
                    <pre className="whitespace-pre-wrap break-words text-k-sm max-h-56 overflow-auto">{leitura || 'Página sem texto visível.'}</pre>
                </section>}
                {d.aberto && <form className="flex flex-wrap sm:flex-nowrap gap-2" onSubmit={(e) => { e.preventDefault(); if (texto) void gesto({ tipo: 'texto', texto }).then(() => setTexto('')); }}>
                    <input aria-label="Texto para digitar no campo em foco da página" className={campo} placeholder="Texto para o campo em foco" value={texto} onChange={(e) => setTexto(e.target.value)} />
                    <button className="k-btn k-btn-sm shrink-0" disabled={ocupado || !texto}>Digitar</button>
                    <button type="button" className="k-btn k-btn-sm shrink-0" disabled={ocupado} onClick={() => void gesto({ tipo: 'enter' })}>Enter</button></form>}
            </div>}
            {recibos.length > 0 && <ol data-nav-recibos aria-label="Últimos recibos de ação" className="k-meta space-y-1">
                {recibos.map(p => <li key={p.sessao + ':' + p.n}>Passo {p.n} · {p.acao}</li>)}
            </ol>}
        </Bloco>

        <Bloco titulo="Sites" sub="Abrir um endereço pela conversa já pede o seu cartão. Aqui fica o que a página pode abrir sozinha (link, redirecionamento, janela nova)." marca="nav-sites">
            <p className="k-label">Bloqueados</p>
            <Lista itens={d.sites.nunca} vazio="Nenhum site bloqueado." rotulo="Site para bloquear" dica="Site para bloquear (ex.: exemplo.com)" botao="Bloquear" ocupado={ocupado} poe={(v) => void site('bloquear', v)} tira={(v) => void site('tirar', v)} />
            {d.sites.sempre.length > 0 && <><p className="k-label pt-1">Permitidos sempre</p><ul className="flex flex-wrap gap-1.5">{d.sites.sempre.map((x) => <li key={x} className="k-badge text-koema-text border-koema-line/15 bg-koema-line/[0.05]">{x}
                <button className="text-koema-muted hover:text-koema-text hover:underline" disabled={ocupado} aria-label={`Voltar a perguntar para ${x}`} onClick={() => void site('tirar', x)}>Tirar</button></li>)}</ul></>}
            {d.sites.uma_vez.length > 0 && <p className="k-meta">Permitidos até o navegador fechar: {d.sites.uma_vez.join(', ')}.</p>}
            <p className="k-meta">O próprio app nunca abre no navegador do agente. Download e envio de formulário pedem aprovação a cada vez, mesmo em site permitido.</p>
        </Bloco>

        {d.aberto && <Bloco titulo="Console e rede" sub="O que o agente lê com as ferramentas de console e de rede. Senhas, chaves e tokens saem mascarados; cabeçalhos e corpos nunca entram." marca="nav-leituras">
            {!verLeituras ? <button className="k-btn k-btn-sm" onClick={() => setVerLeituras(true)}>Mostrar</button> : !leituras.dado ? <p className="k-meta">Carregando…</p> : <>
                <Detalhe rotulo={`Console (${leituras.dado.console.length})`}>{leituras.dado.console.length ? <ul className="k-term px-2.5 py-2 text-k-xs max-h-64 overflow-y-auto">{leituras.dado.console.map((l, i) => <li key={i} className="break-all">[{l.nivel}] {l.texto}</li>)}</ul> : <p className="k-meta">Console vazio.</p>}</Detalhe>
                <Detalhe rotulo={`Rede (${leituras.dado.rede.length})`}>{leituras.dado.rede.length ? <ul className="k-term px-2.5 py-2 text-k-xs max-h-64 overflow-y-auto">{leituras.dado.rede.map((l, i) => <li key={i} className="break-all">{l.erro ? `falhou (${l.erro})` : l.status ?? '…'} {l.metodo} {l.url}</li>)}</ul> : <p className="k-meta">Nenhum pedido de rede.</p>}</Detalhe>
            </>}
        </Bloco>}

        <Bloco titulo="Sessões gravadas" sub="Cada vez que o navegador abre vira uma sessão: os passos em ordem, com a imagem da página em cada um. Ficam as 10 mais recentes; o texto das páginas e o que foi digitado não são guardados." marca="nav-sessoes">
            {sessoes.dado?.sessoes.length ? <ul>{sessoes.dado.sessoes.map((s) => <li key={s.id} className="k-rowline">
                <button className="w-full text-left py-2 flex flex-wrap items-center gap-2 text-k-sm" aria-expanded={sessao === s.id} onClick={() => setSessao(sessao === s.id ? null : s.id)}>
                    <span className="text-koema-text font-medium">{new Date(s.em).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</span>
                    <span className="k-meta flex-1">{plural(s.passos, 'passo', 'passos')}</span>{s.em_curso && <Chip tom="verde" ponto>em curso</Chip>}</button>
                {sessao === s.id && <PassosSessao s={s} />}</li>)}</ul>
                : <Tracejado titulo="Nenhuma sessão gravada" sub="A primeira aparece quando o agente abrir uma página." />}
        </Bloco>
    </div>;
}
