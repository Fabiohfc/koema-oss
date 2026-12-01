/* eslint-disable react-refresh/only-export-components */
// Fontes de modelo (onda de tela 1): quem responde a conversa além do modelo local e das assinaturas.
// Direção: para o dono escolhendo quem responde; a única ação é marcar um item (no seletor) ou cadastrar uma fonte (em Contas e chaves).
// Em destaque: o item marcado. O que sai desta máquina vem dito na linha da fonte ("fora desta máquina · só texto"), nunca escondido.
// Variação 2 · movimento 1 · densidade 5. A tela só consome /api/k/fontes: trava de confidencial, cofre e confirmação são do servidor.
// A chave digitada não entra em estado nem em armazenamento do navegador: é lida do campo no envio e o campo é esvaziado.
import { useEffect, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import { pega, manda, doisTempos, erroLegivel, plural, ha, useRota } from './api';
import { avisa, confirma, Campo } from './kit';

export interface FonteL { id: string; nome: string; tipo: 'api' | 'local'; protocolo: string; protocolo_nome: string; base: string; local: boolean; ligada: boolean; ferramentas: boolean;
    modelos: { id: string; favorito: boolean; esforco?: { baixo?: string; medio?: string; alto?: string } | null }[]; modelos_em: string | null; ultimo_teste: { ok: boolean; em: string; status: number | null; ms: number | null; motivo: string | null; explicacao?: string } | null }
/** O desfecho de "Testar conexão" (onda 19d): `explicacao` é a frase para gente, por tipo de falha (endereço errado, chave recusada, modelo não existe, sem resposta). */
interface TesteF { feito: string; teste: { ok: boolean; classe: string; explicacao: string } }
// Onda 19d (seção 16) · serviços já conhecidos: escolher um preenche tipo, protocolo e endereço (tudo continua editável). Só dado: nenhum
// é chamado até a pessoa cadastrar e testar. Os de fora desta máquina falam o protocolo compatível com OpenAI.
export const SERVICOS: { id: string; nome: string; tipo: 'api' | 'local'; base: string; dica: string }[] = [
    { id: 'ollama', nome: 'Ollama', tipo: 'local', base: 'http://127.0.0.1:11434/v1', dica: 'Ollama aberto neste computador. Não usa chave.' },
    { id: 'lmstudio', nome: 'LM Studio', tipo: 'local', base: 'http://127.0.0.1:1234/v1', dica: 'No LM Studio, ligue o servidor local antes. Não usa chave.' },
    { id: 'roteador', nome: 'Roteador local', tipo: 'local', base: 'http://127.0.0.1:4000/v1', dica: 'Qualquer roteador de modelos nesta máquina. Ajuste a porta; se ele pedir chave, marque “Por chave de API”.' },
    { id: 'openrouter', nome: 'OpenRouter', tipo: 'api', base: 'https://openrouter.ai/api/v1', dica: 'Fora desta máquina. A chave é a que o OpenRouter emite na sua conta.' },
    { id: 'xai', nome: 'xAI', tipo: 'api', base: 'https://api.x.ai/v1', dica: 'Fora desta máquina. A chave é a da sua conta de API da xAI.' },
    { id: 'google', nome: 'Google', tipo: 'api', base: 'https://generativelanguage.googleapis.com/v1beta/openai', dica: 'Fora desta máquina, pelo endereço compatível com OpenAI do Gemini. A chave é a do Google AI Studio.' },
    { id: 'outro', nome: 'Outro compatível com OpenAI', tipo: 'api', base: '', dica: 'Qualquer serviço que fale o protocolo da OpenAI: informe o endereço-base (em geral termina em /v1).' },
];
interface ListaF { fontes: FonteL[]; cofre: { nome: string; simulado: boolean }; protocolos: { id: string; nome: string }[]; limites: { fontes: number } }
interface VisaoF { declaradas: Record<string, string[]> }
interface CatalogoF { grupos: { id: string; travado: boolean; motivo?: string }[]; confidencial: { ativa: boolean } }
/** A fonte que responde uma conversa (escolha guardada no servidor, por conversa). */
export interface EscolhaF { fonte: string; modelo: string; nome: string; local: boolean; ferramentas: boolean; esforco?: string | null }
/** Esforço de raciocínio (onda modelos, item 3): só para conversa que responde por uma fonte. '' = padrão do modelo (nada é enviado). */
export const ESFORCOS: [string, string][] = [['', 'Padrão'], ['baixo', 'Baixo'], ['medio', 'Médio'], ['alto', 'Alto']];
export const nomeEsforco = (e?: string | null) => (e ? `esforço ${ESFORCOS.find(([id]) => id === e)?.[1].toLowerCase() ?? e}` : '');

const ONDE = (f: { local: boolean; ferramentas: boolean }) => (f.local ? 'nesta máquina' : f.ferramentas ? 'fora desta máquina · com ferramentas' : 'fora desta máquina · só texto');
const falhou = (e: unknown) => avisa(`Não deu: ${erroLegivel(e)}.`, true);
const pergunta = (titulo: string, rotulo: string, perigo?: boolean) => (resumo: string) => confirma({ titulo, linhas: resumo.split('\n'), rotulo, perigo });

// ── A escolha por conversa: fora dos componentes, para o seletor e a linha do compositor mostrarem o mesmo estado.
// Conselho 2 (3 e 5): a escolha tem estado. `por[c]` só existe depois de o servidor responder; enquanto lê, troca ou falhou, a tela NÃO diz
// "Este computador" e o envio espera (quem decide para onde a mensagem vai é o servidor; a tela não pode dizer outra coisa).
const sel = { por: {} as Record<string, EscolhaF | null>, ouvintes: new Set<() => void>(), lendo: new Set<string>(), velho: new Set<string>(), trocando: new Set<string>(), erro: {} as Record<string, string>,
    ger: {} as Record<string, number> }; // conselho 3 (3): geração por conversa; leitura iniciada antes de uma troca não escreve no cache
const pinta = () => sel.ouvintes.forEach((f) => f());
const vista = (f: FonteL, modelo: string, esforco?: string | null): EscolhaF => ({ fonte: f.id, modelo, nome: f.nome, local: f.local, ferramentas: f.ferramentas, esforco: esforco || null });
export const fonteDe = (conversa: string) => sel.por[conversa] ?? null;
export type EstadoFonte = 'ok' | 'carregando' | 'erro' | 'trocando';
export const estadoFonte = (c: string): EstadoFonte => (!c ? 'ok' : sel.trocando.has(c) ? 'trocando' : sel.erro[c] ? 'erro' : sel.por[c] === undefined || sel.lendo.has(c) || sel.velho.has(c) ? 'carregando' : 'ok');
export const erroDaFonte = (c: string) => sel.erro[c] || '';
/** Pede ao servidor de novo quem responde esta conversa (ao abrir a conversa, depois de troca que falhou, ou em "tentar de novo"). */
export function invalidaFonte(c: string) { if (!c) return; sel.velho.add(c); delete sel.erro[c]; pinta(); }
/** A fonte desta conversa, lida do servidor na primeira vez (instância só de leitura não tem a rota: fica sem fonte). */
export function useFonte(conversa: string): EscolhaF | null {
    const [vez, f] = useState(0);
    useEffect(() => { const g = () => f((x) => x + 1); sel.ouvintes.add(g); return () => { sel.ouvintes.delete(g); }; }, []);
    useEffect(() => {
        const c = conversa;
        if (!c || sel.lendo.has(c) || sel.erro[c] || (sel.por[c] !== undefined && !sel.velho.has(c))) return;
        sel.lendo.add(c);
        const g = sel.ger[c] ?? 0, vale = () => (sel.ger[c] ?? 0) === g;
        Promise.all([pega<{ fonte: string | null; modelo: string | null; esforco?: string }>(`fontes/conversa?sessao=${c}`), pega<ListaF>('fontes/lista')]).then(([e, l]) => {
            if (!vale()) return;
            const fo = l.fontes.find((x) => x.id === e.fonte);
            // fonte guardada que a lista não tem mais: não finge "Este computador"; vira erro com o motivo
            if (e.fonte && !(fo && e.modelo)) sel.erro[c] = 'a fonte guardada nesta conversa não está mais cadastrada'; else { sel.por[c] = fo && e.modelo ? vista(fo, e.modelo, e.esforco) : null; delete sel.erro[c]; }
        }, (x) => { if (!vale()) return; if ((x as Error)?.cause === 404) sel.por[c] = null; else sel.erro[c] = erroLegivel(x); }).finally(() => { sel.lendo.delete(c); if (vale()) sel.velho.delete(c); pinta(); });
    }, [conversa, vez]);
    return fonteDe(conversa);
}
/** Passa a conversa para uma fonte (ou, com `null`, de volta ao modelo local). As recusas do servidor (confidencial, desligada, modelo fora
 *  da lista, teste de modelos em fila) aparecem como ele escreveu. */
// Conselho 4 (R2): as trocas de UMA conversa vão ao servidor em fila, na ordem dos cliques (nunca duas ao mesmo tempo): a última pedida é a
// última aplicada, no servidor e na tela. "Trocando" só sai quando não há mais nenhuma troca pendente.
const filaDeTrocas: Record<string, Promise<unknown>> = {}, trocasPendentes: Record<string, number> = {};
export function escolheFonte(sessao: string | null, f: FonteL | null, modelo = '', esforco = ''): Promise<boolean> {
    if (!sessao) return Promise.resolve(false);
    sel.ger[sessao] = (sel.ger[sessao] ?? 0) + 1; // toda leitura em curso desta conversa passa a ser velha
    trocasPendentes[sessao] = (trocasPendentes[sessao] ?? 0) + 1;
    sel.trocando.add(sessao); pinta(); // envio parado até o servidor confirmar; a escolha anterior continua à vista
    const vez = (filaDeTrocas[sessao] ?? Promise.resolve()).then(async () => {
        try {
            await manda('fontes/conversa/escolher', f ? { sessao, fonte: f.id, modelo, ...(esforco ? { esforco } : {}) } : { sessao, fonte: null });
            sel.ger[sessao] += 1; sel.por[sessao] = f ? vista(f, modelo, esforco) : null; delete sel.erro[sessao];
            if (f && trocasPendentes[sessao] === 1) avisa(`${f.nome} · ${modelo}: as próximas mensagens desta conversa vão para esta fonte${f.local ? '' : ', fora deste computador'}.${!f.local && !f.ferramentas ? ' Esta fonte só vê a conversa daqui em diante: nada do que veio antes é enviado a ela.' : ''}${esforco ? ` Preferência de ${nomeEsforco(esforco)}.` : ''}`);
            return true;
        } catch (e) { falhou(e); sel.ger[sessao] += 1; sel.velho.add(sessao); return false; } // falhou: relê do servidor o que vale (a anterior, se ele não trocou)
        finally { if (--trocasPendentes[sessao] <= 0) { trocasPendentes[sessao] = 0; sel.trocando.delete(sessao); } pinta(); }
    });
    filaDeTrocas[sessao] = vez;
    return vez;
}
/** Muda só o esforço de raciocínio da fonte atual desta conversa, sem trocar fonte nem modelo. Envia POST fontes/conversa/escolher
 * com os mesmos fonte+modelo já guardados e o novo esforço; o servidor preserva o corte de "só texto". */
export async function mudaEsforcoFonte(sessao: string | null, esforco: string): Promise<boolean> {
    if (!sessao) return false;
    const atual = sel.por[sessao];
    if (!atual) return false; // sem fonte escolhida: nada a mudar
    const fLista = await pega<ListaF>('fontes/lista').catch(() => null);
    const f = fLista?.fontes.find((x) => x.id === atual.fonte);
    if (!f) return false;
    return escolheFonte(sessao, f, atual.modelo, esforco);
}
/** Ferramentas da conversa para fonte de fora: ligar pede o texto exato do servidor (o que a Koema ler passa a ser enviado ao endereço). */
async function mudaFerramentas(f: FonteL, ligadas: boolean): Promise<boolean> {
    try {
        const d = await doisTempos<{ feito: string }>('fontes/ferramentas', { id: f.id, ligadas }, pergunta(`Ligar as ferramentas para ${f.nome}?`, 'Ligar as ferramentas', true));
        if (!d) return false;
        for (const [s, e] of Object.entries(sel.por)) if (e?.fonte === f.id) sel.por[s] = { ...e, ferramentas: ligadas };
        pinta(); avisa(`${d.feito}.`); return true;
    } catch (e) { falhou(e); return false; }
}

/** Seletor de modelo da Conversa: os grupos "Fontes por chave" e "Servidores locais" (só as fontes ligadas) e "Conectar outra fonte…".
 *  Conversa confidencial: as fontes de fora continuam à vista, desligadas, com o motivo em uma linha. */
export function GrupoFontes({ conversa, garante, fecha, antes, troca, preferencia, causa }: { conversa: string; garante: () => Promise<string | null>; fecha: () => void; antes: (id: string) => Promise<boolean>; troca: (acao: () => Promise<boolean>) => Promise<boolean>; preferencia?: string; causa?: string | null }) {
    const [l, setL] = useState<ListaF | null | 'erro'>(null), [cat, setCat] = useState<CatalogoF | null>(null), [vis, setVis] = useState<VisaoF['declaradas']>({}), [vez, setVez] = useState(0);
    const atual = useFonte(conversa);
    useEffect(() => {
        pega<ListaF>('fontes/lista').then(setL, () => setL('erro'));
        pega<CatalogoF>(`fontes/catalogo${conversa ? `?conversa=${conversa}` : ''}`).then(setCat, () => setCat(null));
        pega<VisaoF>('fontes/visao').then((v) => setVis(v.declaradas || {}), () => {});
    }, [conversa, vez]);
    if (l === 'erro') return null; // ponte antiga ou sem a rota: o seletor fica como era
    const ligadas = l?.fontes.filter((f) => f.ligada) || [], paradas = (l?.fontes.length || 0) - ligadas.length, conf = !!cat?.confidencial.ativa;
    const grupo = (tipo: FonteL['tipo'], titulo: string) => { const fs = ligadas.filter((f) => f.tipo === tipo); return fs.length > 0 && <div key={tipo} data-grupo-fontes={tipo}>
        <p className="px-2 pt-1.5 pb-1 k-label">{titulo}</p>
        {fs.map((f) => { const trava = cat?.grupos.find((g) => g.id === f.id && g.travado)?.motivo, fechada = conf && !f.local, desligada = fechada || !!trava; return <div key={f.id} data-fonte={f.id} role="radiogroup" aria-label={f.nome} className="pb-1">
            {/* o nome numa linha só dele; embaixo, onde a fonte fica e o gesto das ferramentas (nome longo e janela estreita não espremem) */}
            <p className="px-2 pt-1 text-k-sm text-koema-text font-medium break-words">{f.tipo === 'local' && f.local ? 'Local: ' : ''}{f.nome}</p>
            <p className="px-2 pb-1 flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                {fechada ? <span role="note" data-bloqueio-fontes className="text-k-xs text-koema-warn">desligada: conversa confidencial{causa ? ` (${causa})` : ''}, só fontes desta máquina respondem</span>
                    : <span data-onde className={`text-k-xs ${f.local ? 'text-koema-faint' : 'text-koema-warn'}`}>{ONDE(f)}</span>}
                {!f.local && !fechada && <button className="text-k-xs text-koema-accent underline" title={f.ferramentas ? 'A fonte volta a receber só o texto da conversa' : 'O que a Koema ler para responder passa a ser enviado a este endereço; o servidor mostra o texto exato antes'}
                    onClick={() => void mudaFerramentas(f, !f.ferramentas).then((ok) => { if (ok) setVez((x) => x + 1); })}>{f.ferramentas ? 'Desligar ferramentas' : 'Ligar ferramentas…'}</button>}</p>
            {trava && <p role="status" className="px-2 pb-1 text-k-xs text-koema-warn break-words">{trava}</p>}
            {f.modelos.length === 0 ? <p className="px-2 pb-1 k-meta">Sem lista de modelos: use “Buscar modelos” em Contas e chaves.</p>
                : f.modelos.map((m) => { const marcado = atual?.fonte === f.id && atual.modelo === m.id && !desligada; return <button key={m.id} role="radio" aria-checked={marcado} disabled={desligada} title={fechada ? 'Conversa confidencial: só fontes desta máquina' : m.id}
                    onClick={() => { fecha(); if (marcado) return; void troca(async () => {
                        const id = await garante();
                        if (!id) return false;
                        const anterior = fonteDe(id);
                        if (!await escolheFonte(id, f, m.id, anterior?.esforco ?? preferencia ?? '')) return false;
                        if (await antes(id)) return true;
                        const antiga = l?.fontes.find(x => x.id === anterior?.fonte);
                        await escolheFonte(id, antiga ?? null, anterior?.modelo, anterior?.esforco ?? '');
                        return false;
                    }); }} className="w-full text-left flex items-center gap-2.5 px-2 py-1.5 rounded-k-sm text-k-sm hover:bg-koema-line/[0.06] disabled:opacity-50 disabled:hover:bg-transparent">
                    <span className="w-4 shrink-0 text-koema-accent">{marcado && <Check size={14} />}</span><span className="min-w-0 flex-1 truncate text-koema-text">{m.id}</span>{vis[f.id]?.includes(m.id) && <span className="k-meta whitespace-nowrap">lê imagem</span>}</button>; })}
            {/* Onda modelos (item 3): esforço de raciocínio, só na fonte que responde esta conversa. Vai no pedido à fonte; "Padrão" não manda nada. */}
            {atual?.fonte === f.id && !desligada && <div role="group" aria-label={`Esforço de raciocínio em ${f.nome}`} data-esforco className="px-2 pt-1 pb-1.5 flex flex-wrap items-center gap-1 text-k-xs text-koema-muted" title="Preferência desta conversa. Só vai ao modelo se a fonte declarar suporte."><span className="mr-1">Esforço</span>
                {ESFORCOS.map(([id, nome]) => <button key={id} aria-pressed={(atual.esforco ?? '') === id} onClick={() => { if ((atual.esforco ?? '') !== id) void troca(() => escolheFonte(conversa, f, atual.modelo, id)); }} className={`h-6 px-2 rounded-k-sm ${(atual.esforco ?? '') === id ? 'bg-koema-line/10 text-koema-text font-medium' : 'hover:bg-koema-line/[0.06]'}`}> {nome}</button>)}
                {atual.esforco && !Object.hasOwn(f.modelos.find(m => m.id === atual.modelo)?.esforco ?? {}, atual.esforco) && <span role="status" className="basis-full">{ESFORCOS.find(([id]) => id === atual.esforco)?.[1]} não se aplica a este modelo.</span>}
            </div>}
        </div>; })}
    </div>; };
    return <div className="mt-1 pt-1 border-t border-koema-line/10" data-fontes>
        {!l ? <p role="status" className="px-2 py-1.5 text-k-sm text-koema-muted">Lendo as fontes…</p> : <>
            {grupo('api', 'Fontes por chave')}{grupo('local', 'Servidores locais')}
            {paradas > 0 && <p className="px-2 py-1 k-meta">{plural(paradas, 'fonte cadastrada está desligada', 'fontes cadastradas estão desligadas')}: ligue em Contas e chaves.</p>}
            <a href="#/config/contas" data-conectar-fonte onClick={fecha} className="block px-2 py-1.5 text-k-sm text-koema-accent hover:underline">Conectar outra fonte…</a>
        </>}
    </div>;
}

/** Configurações › Contas e chaves · "Fontes por chave e servidores locais": a lista (ligar, testar, buscar modelos, ferramentas, remover) e o
 *  formulário "Conectar outra fonte". Nenhuma resposta do servidor traz a chave; a tela não a guarda. */
export function Fontes({ formulario = true, somenteApi = false }: { formulario?: boolean; somenteApi?: boolean } = {}) {
    const r = useRota<ListaF>('fontes/lista'), v = useRota<VisaoF>('fontes/visao'), [tipo, setTipo] = useState<'api' | 'local'>('api'), [nome, setNome] = useState(''), [protocolo, setProtocolo] = useState('openai'), [base, setBase] = useState(''), [modelo, setModelo] = useState('');
    const chave = useRef<HTMLInputElement>(null), [erro, setErro] = useState(''), [ocupado, setOcupado] = useState(''), [servico, setServico] = useState('');
    const fontes = (r.dado?.fontes ?? []).filter((f) => !somenteApi || f.tipo === 'api');
    const age = async (id: string, f: () => Promise<unknown>) => { setOcupado(id); try { await f(); } catch (e) { falhou(e); } setOcupado(''); r.denovo(); };
    // 19d: o teste responde com a frase para gente (endereço errado, chave recusada, modelo não existe, sem resposta); com `modelo`, confere também o modelo
    const testa = (f: FonteL, modelo?: string) => age(f.id, async () => { const d = await manda<TesteF>('fontes/testar', { id: f.id, ...(modelo ? { modelo } : {}) }); avisa(d.teste.explicacao, !d.teste.ok); });
    const escolheServico = (s: typeof SERVICOS[number]) => { setServico(s.id); setTipo(s.tipo); setProtocolo('openai'); setBase(s.base); setErro(''); if (!nome.trim() || SERVICOS.some((x) => x.nome === nome)) setNome(s.id === 'outro' ? '' : s.nome); };
    const simples = (f: FonteL, rota: string, corpo: Record<string, unknown>) => age(f.id, async () => { const d = await manda<{ feito: string }>(`fontes/${rota}`, { id: f.id, ...corpo }); avisa(`${d.feito}.`); });
    const cadastra = async () => {
        setErro(''); setOcupado('novo');
        try {
            const corpo = { nome: nome.trim(), tipo, base: base.trim(), ...(tipo === 'api' ? { protocolo, modelo: modelo.trim(), chave: chave.current?.value || '' } : {}) };
            // r24: servidor "local" em OUTRO computador pede o cartão (o servidor devolve o texto exato); no próprio computador não pede nada
            const d = tipo === 'local' ? await doisTempos<{ feito: string }>('fontes/adicionar', corpo, pergunta('Adicionar este modelo de outro computador?', 'Adicionar', true)) : await doisTempos<{ feito: string }>('fontes/adicionar', corpo, pergunta('Enviar conversas a este provedor?', 'Adicionar chave', true));
            if (!d) { setOcupado(''); return; }
            setNome(''); setBase(''); setModelo(''); avisa(`${d.feito}. Ligue a fonte para ela aparecer no seletor da conversa.`); r.denovo();
        } catch (e) { setErro(erroLegivel(e)); }
        finally { if (chave.current) chave.current.value = ''; }
        setOcupado('');
    };
    const campo = 'w-full h-8 px-2 mt-1 rounded-k-sm bg-koema-line/[0.07] text-k-sm text-koema-text outline-none focus:outline focus:outline-2 focus:outline-koema-accent';
    return <section aria-label="Fontes por chave e servidores locais" data-chaves>
        {!somenteApi && <h3 className="!text-k-md !font-semibold !tracking-normal text-koema-text">Fontes por chave e servidores locais</h3>}
        <p className="k-meta mt-0.5">Fonte nova entra desligada. Ao escolher um provedor externo para conversar, o conteúdo sai deste computador. Conversas confidenciais não usam provedores por chave.</p>
        {!r.dado ? <p role="status" className="py-3 text-k-sm text-koema-muted">{r.erro ? 'Sem a lista de fontes: o serviço local não respondeu.' : 'Lendo as fontes…'}</p> : <>
            <ul className="mt-1.5">
                {fontes.map((f) => <li key={f.id} data-fonte={f.id} className="k-rowline py-2.5 space-y-1.5">
                    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                        <span className="min-w-0 flex-1 text-koema-text break-words">{f.nome}</span>
                        <span className={`text-k-sm ${f.ligada ? 'text-koema-ok' : 'text-koema-muted'}`}>{f.ligada ? 'ligada' : 'desligada'}</span>
                    </div>
                    <p className="k-meta break-words">{f.tipo === 'api' ? 'por chave' : 'servidor local'} · {f.protocolo_nome} · <span data-onde className={f.local ? '' : 'text-koema-warn'}>{ONDE(f)}</span></p>
                    <p className="k-meta break-all">{f.base}</p>
                    <p className="k-meta break-words">{f.modelos.length ? `${plural(f.modelos.length, 'modelo', 'modelos')}${f.modelos_em ? `, lidos ${ha(Date.parse(f.modelos_em))}` : ''}` : 'sem lista de modelos ainda'}
                        {f.ultimo_teste ? ` · último teste ${ha(Date.parse(f.ultimo_teste.em))}: ${f.ultimo_teste.ok ? `respondeu${f.ultimo_teste.ms != null ? ` em ${f.ultimo_teste.ms} ms` : ''}` : f.ultimo_teste.explicacao ? 'falhou' : f.ultimo_teste.motivo}` : ' · nunca testada'}</p>
                    {f.ultimo_teste && !f.ultimo_teste.ok && f.ultimo_teste.explicacao && <p role="status" data-teste-falhou className="text-k-sm text-koema-warn break-words">{f.ultimo_teste.explicacao}</p>}
                    <div className="flex flex-wrap gap-1.5">
                        <button className="k-btn k-btn-sm" disabled={!!ocupado} onClick={() => void simples(f, 'ligar', { ligada: !f.ligada })}>{f.ligada ? 'Desligar' : 'Ligar'}</button>
                        <button className="k-btn k-btn-sm" disabled={!!ocupado} onClick={() => void testa(f)}>{ocupado === f.id ? 'Aguarde…' : 'Testar conexão'}</button>
                        <button className="k-btn k-btn-sm" disabled={!!ocupado} onClick={() => void simples(f, 'modelos', {})}>Buscar modelos</button>
                        {!f.local && <button className="k-btn k-btn-sm" disabled={!!ocupado} onClick={() => void age(f.id, () => mudaFerramentas(f, !f.ferramentas))}>{f.ferramentas ? 'Desligar ferramentas' : 'Ligar ferramentas…'}</button>}
                        <button className="k-btn k-btn-sm k-btn-danger" disabled={!!ocupado} onClick={() => void age(f.id, async () => { const d = await doisTempos<{ feito: string }>('fontes/remover', { id: f.id }, pergunta(`Remover ${f.nome}?`, 'Remover', true)); if (d) avisa(`${d.feito}.`); })}>{f.tipo === 'api' ? 'Remover chave' : 'Remover'}</button>
                    </div>
                    {/* visão: o app não testa se um modelo de fonte lê imagem; vale a declaração do dono, confirmada pelo texto do servidor */}
                    {f.modelos.length > 0 && <details className="k-detalhe"><summary>Modelos que leem imagem ({(v.dado?.declaradas[f.id] || []).length} de {f.modelos.length})</summary>
                        <ul>{f.modelos.map((m) => { const le = !!v.dado?.declaradas[f.id]?.includes(m.id); return <li key={m.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1 text-k-sm">
                            <span className="min-w-0 flex-1 basis-[160px] break-all text-koema-text">{m.id}</span>{le && <span className="k-meta">lê imagem (declarado por você)</span>}
                            <button className="k-btn k-btn-sm" disabled={!!ocupado} title="Confere o endereço, a chave e se este modelo ainda existe lá" onClick={() => void (f.tipo === 'api' ? age(f.id, async () => {
                                const d = await manda<TesteF>('fontes/api/testar', { id: f.id, modelo: m.id }); avisa(d.teste.explicacao, !d.teste.ok);
                            }) : testa(f, m.id))}>Testar este modelo</button>
                            <button className="k-btn k-btn-sm" disabled={!!ocupado} onClick={() => void age(f.id, async () => { const d = await doisTempos<{ feito: string }>('fontes/visao/declarar', { fonte: f.id, modelo: m.id, le_imagem: !le }, pergunta(`Declarar que ${m.id} lê imagem?`, 'Declarar')); if (d) { avisa(`${d.feito}.`); v.denovo(); } })}>{le ? 'Tirar a declaração' : 'Declarar que lê imagem…'}</button></li>; })}</ul>
                        <p className="k-meta pb-1">O app não testa se o modelo lê imagem: vale o que você declarar. {f.local ? 'Fonte desta máquina: a imagem não sai dela.' : 'Fonte de fora: a imagem anexada passa a ser enviada ao endereço dela.'}</p>
                    </details>}
                </li>)}
                {fontes.length === 0 && <li className="py-3 text-k-sm text-koema-muted">Nenhuma fonte cadastrada.{formulario ? ' Use o formulário abaixo.' : ' Use “Adicionar” para cadastrar.'}</li>}
            </ul>
            {formulario && <form data-nova-fonte aria-label="Conectar outra fonte" className="k-card mt-3 px-4 py-3 space-y-2.5" onSubmit={(e) => { e.preventDefault(); void cadastra(); }}>
                <h4 className="!text-k-md !font-semibold !tracking-normal text-koema-text">Conectar outra fonte</h4>
                {/* 19d (seção 16): serviços conhecidos. Escolher um só preenche o formulário; nada é chamado até cadastrar e testar */}
                <div role="group" aria-label="Serviço" data-servicos className="flex flex-wrap gap-1.5">
                    {SERVICOS.filter((s) => !somenteApi || s.tipo === 'api').map((s) => <button key={s.id} type="button" data-servico={s.id} aria-pressed={servico === s.id} onClick={() => escolheServico(s)} className={`h-8 px-2.5 rounded-k-sm border text-k-sm ${servico === s.id ? 'border-koema-accent text-koema-text font-medium bg-koema-accent/10' : 'border-koema-line/15 text-koema-muted hover:bg-koema-line/[0.06]'}`}>{s.nome}</button>)}
                </div>
                {servico && <p data-servico-dica className="k-meta">{SERVICOS.find((s) => s.id === servico)?.dica}</p>}
                {!somenteApi && <div role="radiogroup" aria-label="Tipo de fonte" className="flex flex-wrap gap-x-5 gap-y-1 text-k-sm text-koema-text">
                    {([['api', 'Por chave de API'], ['local', 'Servidor local (sem chave)']] as const).map(([id, rotulo]) => <label key={id} className="flex items-center gap-2"><input type="radio" name="tipo-fonte" value={id} checked={tipo === id} onChange={() => { setTipo(id); setErro(''); }} />{rotulo}</label>)}
                </div>}
                <div className="grid gap-2.5 sm:grid-cols-2">
                    <Campo rotulo="Nome"><input aria-label="Nome da fonte" className={campo} maxLength={60} value={nome} onChange={(e) => setNome(e.target.value)} /></Campo>
                    {tipo === 'api' && <Campo rotulo="Protocolo"><select aria-label="Protocolo" className={campo} value={protocolo} onChange={(e) => setProtocolo(e.target.value)}>{r.dado.protocolos.map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}</select></Campo>}
                    <Campo rotulo="Endereço-base" dica={tipo === 'api' ? 'Começa por https://. Sem usuário, senha nem parâmetros.' : 'Ex.: http://127.0.0.1:8080/v1. Em outra máquina da rede conta como fora desta máquina.'}><input aria-label="Endereço-base" type="url" required className={campo} maxLength={300} value={base} onChange={(e) => setBase(e.target.value)} /></Campo>
                    {tipo === 'api' && <Campo rotulo="Nome do modelo"><input aria-label="Nome do modelo" required className={campo} maxLength={120} value={modelo} onChange={(e) => setModelo(e.target.value)} /></Campo>}
                    {tipo === 'api' && <Campo rotulo="Chave" dica={`Vai direto para o cofre (${r.dado.cofre.nome}) e não volta para a tela.`}><input ref={chave} type="password" required autoComplete="off" spellCheck={false} aria-label="Chave" className={campo} maxLength={400} /></Campo>}
                </div>
                {erro && <p role="alert" className="text-k-sm text-koema-danger break-words">Não cadastrei: {erro}.</p>}
                <div className="flex flex-wrap items-center gap-3"><button type="submit" className="k-btn k-btn-primary" disabled={!!ocupado || nome.trim().length < 2 || !base.trim()}>Cadastrar fonte</button>
                    <span className="min-w-0 flex-1 basis-[220px] k-meta">Por conta (assinatura): use “Entrar” em Assinaturas, acima; o login é feito por você, no Terminal.</span></div>
            </form>}
        </>}
    </section>;
}
