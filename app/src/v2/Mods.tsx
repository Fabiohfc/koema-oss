// Onda núcleo 2 (item 2) · MODS na tela: Configurações › Mods (instalar, ligar, desligar, remover, desfazer, propostas da Koema), o comando
// de barra no compositor e os painéis ao lado da conversa. Primeira versão, declarativa: um mod não traz código, HTML nem script.
// Direção: para o dono moldar o comportamento da Koema sabendo exatamente o que cada mod faz; a única ação de cada linha é ligar ou desligar,
// sempre com o texto do servidor; o destaque é a lista "o que ele faz". Variação baixa, sem movimento, densidade média.
// Nome, descrição, texto de gancho, comando e dado de painel são DADO: saem como texto (React escapa); nada de HTML cru nem markdown interpretado.
import { useState } from 'react';
import { PanelRight, X } from 'lucide-react';
import { useRota, doisTempos, manda, erroLegivel, plural, ha } from './api';
import { Chip, Vazio, Esqueleto, avisa, confirma, useEsc } from './kit';
import { useModsAtivos } from './modsApoio';
import type { PainelMod } from './modsApoio';
import { CartaoVerificacao } from './ConexoesFluxo';
import type { CartaoConexao } from './ConexoesFluxo';
import ModPacotes from './ModPacotes';
import ConteudosPessoais from './ConteudosPessoais';
import ModulosCodigo from './ModulosCodigo';
import RepositoriosExternos from './RepositoriosExternos';

interface ModVisto { id: string; nome: string; versao: string; descricao: string; da_casa: boolean; ligado: boolean; mudou: boolean; procedencia: string; em: number | null; sha: string; faz: string[]; ganchos: number; comandos: { barra: string; descricao: string }[]; paineis: string[] }
interface Proposta { arquivo: string; valida: boolean; id?: string; nome?: string; descricao?: string; faz?: string[]; ja_instalado?: boolean; erros?: string[]; sha: string | null }
interface Estado { ligada: boolean; mods: ModVisto[]; propostas: Proposta[]; ultima: { acao: string; id: string; ts: number } | null }
// a MESMA lista fechada do servidor: a tela só busca rota de leitura que está aqui, diga o manifesto o que disser
const ROTAS = new Set(['h/precisa-de-mim', 'h/tarefas', 'hoje', 'h/uso']);
const ACAO: Record<string, string> = { instalar: 'instalou', ligar: 'ligou', desligar: 'desligou', remover: 'removeu', desfazer: 'desfez a ação anterior de' };
const pergunta = (titulo: string, rotulo: string, perigo = false) => (resumo: string) => confirma({ titulo, linhas: resumo.split('\n'), rotulo, perigo });

const noCaminho = (dado: unknown, caminho: string | null): unknown => (caminho ? caminho.split('.').reduce<unknown>((o, k) => (o && typeof o === 'object' && Object.hasOwn(o, k) ? (o as Record<string, unknown>)[k] : undefined), dado) : dado);
const celula = (v: unknown) => (v == null ? '—' : typeof v === 'object' ? JSON.stringify(v).slice(0, 120) : String(v).slice(0, 300));
function Painel({ p }: { p: PainelMod }) {
    const ok = ROTAS.has(p.rota), r = useRota<unknown>(ok ? p.rota : null, 15_000), v = noCaminho(r.dado, p.caminho), linhas = Array.isArray(v) ? v.slice(0, 50) : [];
    return <section data-painel-mod={p.titulo} aria-label={p.titulo} className="rounded-k-sm border border-koema-line/[0.09] p-2.5 space-y-1.5">
        <p className="flex flex-wrap items-center gap-x-2"><span className="font-medium text-koema-text">{p.titulo}</span><span className="k-meta">mod {p.mod_nome}</span></p>
        {!ok ? <p role="alert" className="text-koema-danger">Este painel pede um dado que não está na lista de leituras permitidas.</p>
            : r.erro ? <p role="alert" className="text-koema-warn">Não deu para ler: {r.erro}</p> : r.dado === null ? <p className="k-meta">Lendo…</p>
                : p.componente === 'contador' ? <p data-painel-contador className="text-k-xl font-semibold text-koema-text tabular-nums">{typeof v === 'number' ? v : Array.isArray(v) ? v.length : '—'}</p>
                    : p.componente === 'texto' ? <p className="whitespace-pre-wrap break-words text-koema-text">{celula(v)}</p>
                        : v == null ? <p className="k-meta">Sem dado desta leitura agora.</p> : !Array.isArray(v) ? <p className="k-meta">O dado deste painel não é uma lista.</p> : !linhas.length ? <p className="k-meta">Nada aqui agora.</p>
                            : p.componente === 'tabela' ? <div className="overflow-x-auto"><table className="w-full text-left text-k-xs"><thead><tr>{p.campos.map((c) => <th key={c} className="pr-3 py-1 font-medium text-koema-muted">{c}</th>)}</tr></thead>
                                <tbody>{linhas.map((l, i) => <tr key={i} className="border-t border-koema-line/[0.09]">{p.campos.map((c) => <td key={c} className="pr-3 py-1 align-top text-koema-text break-words">{celula(noCaminho(l, c))}</td>)}</tr>)}</tbody></table></div>
                                : <ul className="space-y-1">{linhas.map((l, i) => <li key={i} data-painel-item className="break-words"><span className="text-koema-text">{celula(noCaminho(l, p.campos[0]))}</span>{p.campos.slice(1).map((c) => <span key={c} className="k-meta"> · {celula(noCaminho(l, c))}</span>)}</li>)}</ul>}
    </section>;
}

/** Na linha sob o campo da conversa: abre, ao lado, os painéis dos mods ligados. Sem mod com painel, o botão não existe. */
export function PaineisDeMods() {
    const a = useModsAtivos(), [aberto, setAberto] = useState(false), paineis = a.dado?.paineis ?? [];
    useEsc(aberto, () => setAberto(false));
    if (!paineis.length) return null;
    return <>
        <button data-abre-paineis className="flex items-center gap-1.5 hover:text-koema-text" aria-haspopup="dialog" aria-expanded={aberto} onClick={() => setAberto(true)} title="Painéis dos mods que você ligou (só leitura)"><PanelRight size={13} aria-hidden />{plural(paineis.length, 'painel', 'painéis')}</button>
        {aberto && <aside role="dialog" aria-label="Painéis dos mods" data-paineis-mods className="fixed inset-y-0 right-0 z-40 w-full sm:w-[420px] max-w-full flex flex-col bg-koema-surface border-l border-koema-line/15 shadow-k2">
            <header className="shrink-0 flex items-center gap-2 px-4 h-12 border-b border-koema-line/[0.09]"><p className="flex-1 min-w-0 truncate font-semibold text-koema-text">Painéis dos mods</p><button className="k-icone" aria-label="Fechar os painéis" onClick={() => setAberto(false)}><X size={15} aria-hidden /></button></header>
            <div className="flex-1 min-h-0 overflow-y-auto px-4 py-3 space-y-3 text-k-sm">
                <p className="text-koema-muted">Cada painel mostra um dado de leitura do próprio app, em componente pronto. Um mod não traz tela própria nem código. <a className="underline text-koema-accent" href="#/config/mods">Ver os mods</a></p>
                {paineis.map((p, i) => <Painel key={`${p.mod}:${i}`} p={p} />)}
            </div>
        </aside>}
    </>;
}

const ABAS_PAGINA = [['instalados', 'Instalados'], ['adicionar', 'Adicionar'], ['habilidades', 'Minhas habilidades'], ['ajustes', 'Ajustes propostos'], ['exportar', 'Exportar']] as const;
type Pagina = typeof ABAS_PAGINA[number][0];
const ABAS_ADICIONAR = [['plugin', 'Importar plugin'], ['arquivo', 'Arquivo do computador'], ['repositorio', 'Repositório']] as const;
type AbaAdicionar = typeof ABAS_ADICIONAR[number][0];

export default function Mods() {
    const e = useRota<Estado>('mods/estado'), [manifesto, setManifesto] = useState(''), [erros, setErros] = useState<string[]>([]), [ocupado, setOcupado] = useState(false);
    const [revisao, setRevisao] = useState<{ rota: string; corpo: Record<string, unknown>; titulo: string; rotulo: string; veredito: string; cartao: CartaoConexao } | null>(null);
    const [pagina, setPagina] = useState<Pagina>('instalados'), [abaAdicionar, setAbaAdicionar] = useState<AbaAdicionar>('plugin');
    const conferir = async (rota: string, corpo: Record<string, unknown>, titulo: string, rotulo: string) => {
        setOcupado(true); setErros([]); setRevisao(null);
        try {
            const v = await manda<{ veredito: string; cartao: CartaoConexao }>('mods/verificar', corpo);
            setRevisao({ rota, corpo, titulo, rotulo, ...v });
        } catch (x) { setErros([erroLegivel(x)]); }
        finally { setOcupado(false); }
    };
    const faz = async (rota: string, corpo: Record<string, unknown>, titulo: string, rotulo: string, perigo = false) => {
        setOcupado(true); setErros([]);
        try { const r = await doisTempos<{ feito: string }>(`mods/${rota}`, corpo, pergunta(titulo, rotulo, perigo)); if (r) { avisa(r.feito.replace(/^mods: /, '')); e.denovo(); return true; } }
        catch (x) { const lista = (x as { erros?: string[] }).erros; if (lista?.length) setErros(lista); avisa(`Não deu: ${erroLegivel(x)}.`, true); }
        finally { setOcupado(false); }
        return false;
    };
    if (!e.dado) return e.erro ? <Vazio erro titulo="Não deu para ler os mods" sub={e.erro} /> : <Esqueleto oQue="os mods" />;
    const d = e.dado;
    if (!d.ligada) return <div data-mods="desligados" className="space-y-3"><Vazio titulo="Mods desligados" sub="Mods podem acrescentar lembretes, comandos e painéis. Vêm desligados. Ao habilitar, você escolhe e confere cada um antes de ligar." /><button className="k-btn k-btn-primary" disabled={ocupado} onClick={() => void faz('configurar', { ligada: true }, 'Habilitar os mods?', 'Habilitar mods')}>Habilitar mods…</button></div>;
    return <div data-mods="ligados" className="space-y-5 text-k-sm">
        <p className="text-koema-muted">Personalize os lembretes, os comandos e os painéis da conversa. Cada mudança mostra o que faz e pede sua confirmação.</p>
        <div role="group" aria-label="Seção de Mods" className="flex flex-wrap gap-2">
            {ABAS_PAGINA.map(([id, label]) => <button key={id} aria-pressed={pagina === id} className={`k-btn ${pagina === id ? 'k-btn-primary' : 'k-btn-ghost'}`} onClick={() => setPagina(id)}>{label}</button>)}
        </div>
        {/* a conferência de ligar/instalar pode nascer em qualquer aba (Instalados, ou Adicionar via proposta/manifesto): fica visível ali onde foi pedida, não presa a uma aba só */}
        {revisao && <section aria-label="Conferência do mod" data-mod-revisao className="space-y-2">
            <CartaoVerificacao cartao={revisao.cartao} />
            <div className="flex flex-wrap gap-2">
                {revisao.veredito !== 'nao_ligo' && <button className="k-btn k-btn-primary" disabled={ocupado} onClick={() => void faz(revisao.rota, revisao.corpo, revisao.titulo, revisao.rotulo).then((ok) => { if (ok) { setRevisao(null); if (revisao.rota === 'instalar') setManifesto(''); } })}>{revisao.rotulo}…</button>}
                <button className="k-btn" onClick={() => setRevisao(null)}>Fechar conferência</button>
            </div>
        </section>}

        {pagina === 'instalados' && <div className="space-y-4">
            <button className="k-btn k-btn-sm" disabled={ocupado} onClick={() => void faz('configurar', { ligada: false }, 'Desligar todos os mods?', 'Desligar todos', true)}>Desligar todos…</button>
            <section aria-label="Mods" className="space-y-2">
                {d.mods.map((m) => <article key={m.id} data-mod={m.id} data-ligado={m.ligado ? 'sim' : 'nao'} className="k-card px-3.5 py-3 space-y-1.5">
                    <p className="flex flex-wrap items-center gap-x-2 gap-y-1"><span className="font-medium text-koema-text">{m.nome}</span><Chip tom={m.ligado ? 'verde' : 'neutro'} ponto>{m.ligado ? 'ligado' : 'desligado'}</Chip>{m.da_casa && <Chip>da casa</Chip>}
                        {m.mudou && <Chip tom="ambar">mudou no disco: desligou sozinho</Chip>}<span className="k-meta">versão {m.versao}</span></p>
                    <p className="text-koema-text break-words">{m.descricao}</p>
                    <ul data-mod-faz className="space-y-0.5 text-koema-muted list-disc pl-5">{m.faz.map((l, i) => <li key={i} className="break-words">{l}</li>)}</ul>
                    <details className="k-detalhe"><summary>Detalhe técnico</summary><p className="k-meta break-words">Procedência: {m.procedencia}{m.em ? ` · instalado ${ha(m.em)}` : ''} · conferência {m.sha}</p></details>
                    <p className="flex flex-wrap gap-2 pt-1">
                        {m.ligado ? <button className="k-btn k-btn-sm" disabled={ocupado} onClick={() => void faz('desligar', { id: m.id }, 'Desligar este mod?', 'Desligar')}>Desligar…</button>
                            : <button className="k-btn k-btn-sm" disabled={ocupado} onClick={() => void conferir('ligar', { id: m.id }, 'Ligar este mod?', 'Ligar o mod')}>Ligar…</button>}
                        {!m.da_casa && <button className="k-btn k-btn-sm k-btn-ghost" disabled={ocupado} onClick={() => void faz('remover', { id: m.id }, 'Remover este mod?', 'Remover', true)}>Remover…</button>}
                    </p>
                </article>)}
                {d.ultima && ['instalar', 'ligar', 'desligar', 'remover'].includes(d.ultima.acao) && <p data-mods-ultima className="text-koema-muted">Última ação: você {ACAO[d.ultima.acao] ?? d.ultima.acao} “{d.ultima.id}” {ha(d.ultima.ts)}. <button className="text-koema-accent underline" disabled={ocupado} onClick={() => void faz('desfazer', {}, 'Desfazer a última ação?', 'Desfazer')}>Desfazer…</button></p>}
            </section>
            <ModulosCodigo />
        </div>}

        {pagina === 'adicionar' && <div className="space-y-4">
            <div role="group" aria-label="Adicionar" className="flex flex-wrap gap-2">
                {ABAS_ADICIONAR.map(([id, label]) => <button key={id} aria-pressed={abaAdicionar === id} className={`k-btn ${abaAdicionar === id ? 'k-btn-primary' : 'k-btn-ghost'}`} onClick={() => setAbaAdicionar(id)}>{label}</button>)}
            </div>
            {abaAdicionar === 'plugin' && <ConteudosPessoais aba="plugin" />}
            {abaAdicionar === 'arquivo' && <ModPacotes mudou={e.denovo} />}
            {abaAdicionar === 'repositorio' && <RepositoriosExternos />}
            <details className="k-detalhe"><summary>Mais formas de adicionar</summary>
                <section aria-label="Propostas da Koema" data-mods-propostas className="space-y-2 pt-2">
                    <p className="k-label">Propostas escritas pela Koema</p>
                    <p className="text-koema-muted">A Koema pode escrever um manifesto como arquivo de texto na pasta mods-propostos da área dela. Aqui ele só é lido e conferido; nada é carregado. Instalar e ligar são decisões suas.</p>
                    {!d.propostas.length && <p className="text-koema-muted">Nenhuma proposta na pasta.</p>}
                    {d.propostas.map((p) => <article key={p.arquivo} data-proposta={p.arquivo} className="k-card px-3.5 py-2.5 space-y-1">
                        <p className="flex flex-wrap items-center gap-x-2"><span className="font-mono text-k-xs text-koema-text break-all">{p.arquivo}</span>{p.valida ? <Chip>passa no esquema</Chip> : <Chip tom="vermelho">recusada pelo esquema</Chip>}{p.ja_instalado && <Chip>já instalada</Chip>}</p>
                        {p.valida ? <><p className="text-koema-text break-words">{p.nome}: {p.descricao}</p><ul className="space-y-0.5 text-koema-muted list-disc pl-5">{p.faz!.map((l, i) => <li key={i} className="break-words">{l}</li>)}</ul>
                            {!p.ja_instalado && <p><button className="k-btn k-btn-sm" disabled={ocupado} onClick={() => void conferir('instalar', { proposta: p.arquivo }, 'Instalar esta proposta da Koema?', 'Instalar (fica desligado)')}>Instalar…</button></p>}</>
                            : <ul className="space-y-0.5 text-koema-danger list-disc pl-5">{p.erros!.map((l, i) => <li key={i} className="break-words">{l}</li>)}</ul>}
                    </article>)}
                </section>
                <section aria-label="Instalar um mod" className="space-y-2 pt-3">
                    <p className="k-label">Instalar colando o manifesto</p>
                    <textarea data-mods-manifesto aria-label="Manifesto do mod, em JSON" value={manifesto} onChange={(x) => { setManifesto(x.target.value); setRevisao(null); }} rows={6} spellCheck={false} placeholder='{ "id": "meu-mod", "nome": "…", "versao": "1", "descricao": "…", "ganchos": [ … ] }' className="w-full px-2.5 py-2 rounded-k-sm bg-koema-line/[0.07] font-mono text-k-xs text-koema-text" />
                    {erros.length > 0 && <ul role="alert" data-mods-erros className="space-y-0.5 text-koema-danger list-disc pl-5">{erros.map((l, i) => <li key={i} className="break-words">{l}</li>)}</ul>}
                    <p><button className="k-btn k-btn-sm" disabled={ocupado || !manifesto.trim()} onClick={() => void conferir('instalar', { manifesto }, 'Instalar este mod?', 'Instalar (fica desligado)')}>Conferir e instalar…</button></p>
                </section>
            </details>
        </div>}

        {pagina === 'habilidades' && <ConteudosPessoais aba="skills" />}
        {pagina === 'ajustes' && <ConteudosPessoais aba="propostas" />}
        {pagina === 'exportar' && <ConteudosPessoais aba="exportar" />}
    </div>;
}
