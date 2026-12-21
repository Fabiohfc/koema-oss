// Configurações › Personalizar (Onda 17M, item 2): tela no formato do 32.png (Customize do Claude).
// Abas: Habilidades | Conexões | Plugins. Sub-abas: Seus | Descobrir. Busca, filtro, ordenação, cards em grade.
// "Descobrir" puxa de catálogos reais (MCP registry, plugins do Claude Code, arsenal local de skills) com cache offline.
// Instalar = 1 clique: mostra texto exato, guarda cópia, grava; desfazer disponível. Segredos nunca passam pelo app (${NOME}).
// Auditoria integrada: risco visível no card antes de instalar. Tudo entra desligado; ligar é outro passo com confirmação.
import { useState, useMemo, useEffect } from 'react';
import { Search, Plus, Sparkles, Plug, Blocks, Undo2, ShieldAlert } from 'lucide-react';
import { pega, manda, useRota, doisTempos, erroLegivel, plural, casa, semAcento } from './api';
import { Chip, Detalhe, Campo, Vazio, avisa, confirma } from './kit';
import { Mcp, Skills, Plugins } from './Sistema';

// ── Tipos
interface Risco { marca: string; nivel: 'alto' | 'medio'; texto: string; onde: string[]; trecho: string | null }
interface Aud { pede: string[]; riscos: Risco[]; limpo: boolean; nota: string | null }
interface ItemPrevia { nome: string; estado: string; motivo: string | null; linha?: string | null; descricao?: string | null; auditoria: Aud | null }
interface Previa { feito: string; origem?: { tipo: string; valor: string }; itens?: ItemPrevia[]; pede_decisao?: boolean; pedido?: { id: string } }
interface Carga { carga: string; tipo: 'mcp' | 'habilidades' | 'plugin'; em: string; origem: { tipo: string; valor: string } | null; nomes: string[]; desfeita: string | null }
interface Ficha { registrada: boolean; origem_texto: string; origem?: { tipo: string; valor: string } | null; entrada: string | null; sha256: string | null }
interface CatalogoItem { id: string; nome: string; descricao?: string; autor?: string; instalacoes?: number; icone?: string; categoria?: string; tags?: string[]; fonte: 'registry' | 'local' | 'marketplace'; instalavel?: boolean; motivo?: string | null; versao?: string; ligado?: boolean; marketplace?: string }
interface Catalogo { itens?: CatalogoItem[]; total?: number; achados?: number; mostrando?: number; offline?: boolean; fonte?: string; atualizado_em?: string | null; aviso?: string | null }
interface PluginInfo { name: string; kind: string; port: number | null; up: boolean; version: string | null }

type Aba = 'habilidades' | 'conexoes' | 'plugins';
type SubAba = 'seus' | 'descobrir';
// Aba e sub-aba endereçáveis: #/config/personalizar?aba=conexoes&sub=descobrir. Valor desconhecido cai no padrão.
const doHash = () => { const q = new URLSearchParams(window.location.hash.split('?')[1] || ''); const a = q.get('aba'), b = q.get('sub');
    return { aba: (a === 'conexoes' || a === 'plugins' ? a : 'habilidades') as Aba, sub: (b === 'descobrir' ? b : 'seus') as SubAba }; };
const gravaHash = (aba: Aba, sub: SubAba) => { const base = window.location.hash.split('?')[0] || '#/config/personalizar'; window.history.replaceState(null, '', `${base}?aba=${aba}&sub=${sub}`); };
type Ordenacao = 'nome' | 'recentes' | 'populares';
const ROTULO_ABA: Record<Aba, string> = { habilidades: 'habilidades', conexoes: 'conexões', plugins: 'plugins' };

const dia = (em?: string | null) => (em ? new Date(em).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'data não registrada');
const ehLink = (v: string) => /^https?:\/\//.test(v);
const falha = (e: unknown) => avisa(`Não deu: ${erroLegivel(e)}.`, true);
const linhasDaAuditoria = (a: Aud | null) => (!a ? ['Auditoria: não consegui ler.'] : ['AUDITORIA · o que pede:', ...a.pede.map((p) => `· ${p}`), a.riscos.length ? 'AUDITORIA · marcas de risco:' : 'AUDITORIA · nenhuma marca de risco encontrada.', ...a.riscos.map((r) => `· [${r.nivel}] ${r.texto}${r.onde.length ? ` (${r.onde.join(', ')})` : ''}`), ...(a.nota ? [`(${a.nota})`] : [])]);

// ── Auditoria
export function Auditoria({ a }: { a: Aud | null }) {
    if (!a) return <p data-auditoria="sem" className="k-meta">Sem auditoria: o item não pôde ser lido.</p>;
    return <div data-auditoria={a.limpo ? 'limpa' : 'risco'} className="text-k-sm">
        <p className="k-meta">O que pede</p>
        <ul className="mb-1.5">{a.pede.map((p) => <li key={p} className="text-koema-text break-words">{p}</li>)}</ul>
        <p className="k-meta">Marcas de risco</p>
        {a.limpo ? <p className="text-koema-muted">Nenhuma marca encontrada.</p> : <ul>{a.riscos.map((r) => <li key={r.marca} data-risco={r.marca} className="py-0.5 break-words">
            <Chip tom={r.nivel === 'alto' ? 'vermelho' : 'ambar'}>{r.nivel === 'alto' ? 'risco alto' : 'atenção'}</Chip> <span className="text-koema-text">{r.texto}</span>
            {(r.onde.length > 0 || r.trecho) && <span className="k-meta block">{r.onde.length ? `em ${r.onde.join(', ')}` : ''}{r.trecho ? `${r.onde.length ? ' · ' : ''}trecho: "${r.trecho}"` : ''}</span>}
        </li>)}</ul>}
        {a.nota && <p className="k-meta mt-1">{a.nota}</p>}
    </div>;
}

// ── Card de catálogo (Descobrir)
// onda 18d (P2-11): cada tipo com o seu ícone e a sua cor, os mesmos dos cartões de "Seus"
const ICONE_TIPO: Record<Aba, [typeof Sparkles, string, string]> = { habilidades: [Sparkles, 'bg-koema-accent/10 text-koema-accent', 'Habilidade'], conexoes: [Plug, 'bg-koema-ok/10 text-koema-ok', 'Conexão'], plugins: [Blocks, 'bg-koema-warn/10 text-koema-warn', 'Plugin'] };
function CardCatalogo({ item, tipo, onInstalar, instalando }: { item: CatalogoItem; tipo: Aba; onInstalar: (item: CatalogoItem) => void; instalando: boolean }) {
    const [Icone, cor, rotulo] = ICONE_TIPO[tipo];
    return <div data-card={item.id} data-tipo={tipo} className="k-card p-4 flex flex-col gap-2 min-h-[160px]">
        <div className="flex items-start gap-3">
            <div className={`w-10 h-10 rounded-k-md flex items-center justify-center shrink-0 ${cor}`} title={rotulo}>
                {item.icone ? <img src={item.icone} alt="" className="w-6 h-6 rounded" /> : <Icone size={20} aria-label={rotulo} />}
            </div>
            <div className="min-w-0 flex-1">
                <p className="font-medium text-koema-text truncate">{item.nome}</p>
                {item.autor && <p className="text-k-xs text-koema-muted truncate" title={item.autor}>{autorLegivel(item.autor)}</p>}
            </div>
        </div>
        {item.descricao && <p className="text-k-sm text-koema-muted line-clamp-2 flex-1">{item.descricao}</p>}
        <div className="flex items-center gap-2 mt-auto pt-2 border-t border-koema-line/[0.07]">
            {item.instalacoes != null && <span className="text-k-xs text-koema-faint">{plural(item.instalacoes, 'instalação', 'instalações')}</span>}
            <span className="flex-1" />
            {item.ligado ? <Chip tom="verde">ligado</Chip> : item.instalavel === false ? <span className="text-k-xs text-koema-muted text-right" title={item.motivo || ''}>{item.motivo || 'sem instalação automática'}</span>
                : <button className="k-btn k-btn-sm flex items-center gap-1.5" disabled={instalando} onClick={() => onInstalar(item)}>
                {instalando ? <span className="animate-pulse">…</span> : <Plus size={14} />}
                {instalando ? 'Instalando' : 'Instalar'}
            </button>}
        </div>
    </div>;
}

// onda 18e (P2-9): nome em formato de domínio invertido (io.github.fulano) vira "fulano (GitHub)"; o original fica no title
const autorLegivel = (a: string) => a.replace(/^io\.github\.([^/]+).*$/, '$1 (GitHub)');

// ── Card de item instalado (Seus)
function CardInstalado({ tipo, nome, ligada, onChanged, onDesfazerCarga }: { tipo: 'habilidade' | 'mcp' | 'plugin'; nome: string; ligada: boolean | null; onChanged: () => void; onDesfazerCarga?: () => void }) {
    const q = tipo === 'plugin' ? '' : `tipo=${tipo}&nome=${encodeURIComponent(nome)}`;
    const ficha = tipo !== 'plugin' ? useRota<Ficha>(`pz/procedencia?${q}`) : null;
    const aud = tipo !== 'plugin' ? useRota<Aud>(`pz/auditoria?${q}`) : null;
    const [verif, setVerif] = useState<string | null>(null);

    const verifica = () => tipo !== 'plugin' && manda<{ feito: string; motivo?: string }>('pz/verificar', { tipo, nome }).then(
        (d) => setVerif(`${d.feito.replace(/^Personalizar: /, '')}${d.motivo ? ` · ${d.motivo}` : ''}`),
        (e) => setVerif(`não deu: ${erroLegivel(e)}`));
    const liga = async () => {
        if (tipo === 'plugin') return;
        const a = await pega<Aud>(`pz/auditoria?${q}`).catch(() => null);
        try {
            const d = await doisTempos<{ feito?: string }>(tipo === 'mcp' ? 'o2/mcp/ligar' : 'pz/habilidades/ligar', { nome },
                (resumo) => confirma({ titulo: `Ligar ${nome}?`, linhas: [...linhasDaAuditoria(a), '', ...resumo.split('\n')], rotulo: 'Ligar', perigo: !!a && a.riscos.some((r) => r.nivel === 'alto') }));
            if (d) { avisa(d.feito ? `${d.feito}.` : `${nome} ligada.`); onChanged(); }
        } catch (e) { falha(e); }
    };
    const desliga = () => tipo !== 'plugin' && doisTempos<{ feito: string }>('pz/habilidades/desligar', { nome },
        (resumo) => confirma({ titulo: `Desligar ${nome}?`, linhas: resumo.split('\n'), rotulo: 'Desligar' })).then((d) => { if (d) { avisa(`${d.feito}.`); onChanged(); } }, falha);

    const f = ficha?.dado;
    return <div data-instalado={`${tipo}:${nome}`} className="k-card p-4 flex flex-col gap-2">
        <div className="flex items-start gap-3">
            <div className={`w-10 h-10 rounded-k-md flex items-center justify-center shrink-0 ${tipo === 'habilidade' ? 'bg-koema-accent/10 text-koema-accent' : tipo === 'mcp' ? 'bg-koema-ok/10 text-koema-ok' : 'bg-koema-warn/10 text-koema-warn'}`}>
                {tipo === 'habilidade' ? <Sparkles size={20} /> : tipo === 'mcp' ? <Plug size={20} /> : <Blocks size={20} />}
            </div>
            <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                    <p className="font-medium text-koema-text break-all">{tipo === 'plugin' ? nome.split('@')[0] : nome}</p>
                    {/* onda 18d (P3-21): plugin é masculino; habilidade e conexão, femininas */}
                    {ligada != null && <Chip tom={ligada ? 'verde' : 'neutro'}>{tipo === 'plugin' ? (ligada ? 'ligado' : 'desligado') : ligada ? 'ligada' : 'desligada'}</Chip>}
                    {aud?.dado && !aud.dado.limpo && <Chip tom={aud.dado.riscos.some((r) => r.nivel === 'alto') ? 'vermelho' : 'ambar'}><ShieldAlert size={12} className="inline mr-0.5" />{plural(aud.dado.riscos.length, 'risco', 'riscos')}</Chip>}
                </div>
                {f && <p className="text-k-xs text-koema-muted break-words mt-0.5">
                    {ehLink(f.origem_texto) ? <a className="underline" href={f.origem_texto} target="_blank" rel="noreferrer noopener">{casa(f.origem_texto)}</a> : casa(f.origem_texto)}
                    {f.entrada ? ` · ${dia(f.entrada)}` : ''}
                </p>}
                {tipo === 'plugin' && nome.includes('@') && <p className="text-k-xs text-koema-muted break-words mt-0.5">da loja {nome.split('@').slice(1).join('@')} · vale para o Claude Code inteiro deste computador</p>}
                {verif && <p className="text-k-xs text-koema-text mt-0.5">{verif}</p>}
            </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 mt-auto pt-2 border-t border-koema-line/[0.07]">
            {tipo !== 'plugin' && <button className="k-btn k-btn-sm k-btn-ghost" onClick={() => void verifica()}>Verificar</button>}
            {tipo !== 'plugin' && (ligada === true ? <button className="k-btn k-btn-sm" onClick={() => void desliga()}>Desligar</button>
                : ligada === false && <button className="k-btn k-btn-sm" onClick={() => void liga()}>Ligar</button>)}
            {onDesfazerCarga && <button className="k-btn k-btn-sm flex items-center gap-1 ml-auto" onClick={onDesfazerCarga}><Undo2 size={14} />Desfazer</button>}
        </div>
        {aud?.dado && <Detalhe rotulo="Auditoria" className="mt-1"><Auditoria a={aud.dado} /></Detalhe>}
    </div>;
}

// ── Painel de carga (adicionar novo)
// `prefil` (onda30e, item 5): quando a Koema já sabe o arquivo (origem = outro agente, achada por "Trazer para a Koema" em Mcp()), abre
// direto em modo Arquivo com a prévia já pedida — "Colar JSON" vira o caminho avançado, não o padrão.
function PainelCarga({ especie, aberto, onToggle, feito, prefil }: { especie: 'habilidades' | 'mcp'; aberto: boolean; onToggle: () => void; feito: () => void; prefil?: { caminho: string; vez: number; origem: string } | null }) {
    const [modo, setModo] = useState<'colar' | 'arquivo'>('arquivo'), [texto, setTexto] = useState(''), [caminho, setCaminho] = useState('');
    const [previa, setPrevia] = useState<Previa | null>(null), [marcados, setMarcados] = useState<string[]>([]), [ocupado, setOcupado] = useState(false);
    // onda30e: a conexão lida do PRÓPRIO arquivo do Claude Code sempre bate com "já está na configuração do Claude Code" — verdade, mas não
    // é o conflito que o servidor quer pegar aqui (ver mcp_massa.mjs): o destino de "Trazer" é a lista PRÓPRIA do app, não o arquivo do
    // Claude Code de novo. `trazerDoAgente` avisa o servidor disso só nesta sessão de carga (nunca no "Colar JSON" avançado).
    const [trazerDoAgente, setTrazerDoAgente] = useState(false);
    const hab = especie === 'habilidades';
    useEffect(() => {
        if (!prefil) return;
        const doAgente = prefil.origem === 'claude';
        setModo('arquivo'); setCaminho(prefil.caminho); setPrevia(null); setOcupado(true); setTrazerDoAgente(doAgente);
        manda<Previa>(`pz/${especie}/previa`, { arquivo: prefil.caminho, ...(doAgente ? { trazer_do_agente: true } : {}) }).then((p) => { setPrevia(p); setMarcados([]); }, (e) => { setPrevia(null); falha(e); }).finally(() => setOcupado(false));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [prefil?.vez]);
    const campo = 'w-full min-h-[32px] px-2 py-1 rounded-k-sm bg-koema-line/[0.07] text-k-sm text-koema-text outline-none focus:outline focus:outline-2 focus:outline-koema-accent';
    const ESTADO: Record<string, [string, 'verde' | 'neutro' | 'ambar' | 'vermelho']> = { nova: ['nova', 'verde'], ja_existe: ['já existe', 'neutro'], conflito: ['conflito', 'ambar'], invalida: ['inválida', 'vermelho'], mais_nova: ['atualização', 'verde'], mais_antiga: ['mais antiga', 'ambar'] };
    const ENTRA: Record<string, string[]> = { mcp: ['nova'], habilidades: ['nova', 'mais_nova', 'mais_antiga'] };

    const corpo = (): Record<string, unknown> => (hab ? (/\.zip$/i.test(caminho.trim()) ? { zip: caminho.trim() } : ehLink(caminho.trim()) ? { origem: caminho.trim() } : { pasta: caminho.trim() })
        : { ...(modo === 'colar' ? { bloco: texto } : { arquivo: caminho.trim() }), ...(trazerDoAgente && modo === 'arquivo' ? { trazer_do_agente: true } : {}) });
    const pronto = hab || modo === 'arquivo' ? caminho.trim().length > 1 : texto.trim().length > 1;

    const ve = async () => { setOcupado(true); try { const p = await manda<Previa>(`pz/${especie}/previa`, corpo()); setPrevia(p); setMarcados([]); } catch (e) { setPrevia(null); falha(e); } setOcupado(false); };
    const carrega = async () => {
        setOcupado(true);
        try {
            const d = await doisTempos<{ feito: string }>(`pz/${especie}/carregar`, { ...corpo(), escolhidos: marcados }, (resumo) => confirma({ titulo: hab ? 'Carregar estas habilidades?' : 'Guardar estas conexões?', linhas: resumo.split('\n'), rotulo: 'Carregar desligadas' }));
            if (d) { avisa(`${d.feito}. Nada foi ligado.`); setPrevia(null); setMarcados([]); onToggle(); feito(); }
        } catch (e) { falha(e); }
        setOcupado(false);
    };

    if (!aberto) return <button className="k-btn k-btn-primary w-full flex items-center justify-center gap-2 py-3" onClick={onToggle}><Plus size={16} />Adicionar {hab ? 'habilidade' : 'conexão'}</button>;

    const itens = previa?.itens ?? [], entra = (i: ItemPrevia) => ENTRA[especie].includes(i.estado);
    return <div className="k-card px-4 py-3 space-y-3">
        <div className="flex items-center justify-between">
            <p className="font-semibold text-koema-text">Adicionar {hab ? 'habilidade' : 'conexão'}</p>
            <button className="k-btn k-btn-sm k-btn-ghost" onClick={onToggle}>Cancelar</button>
        </div>
        <p className="k-meta">{hab ? 'Pasta ou .zip deste computador. Link vira pedido para você decidir.' : 'Aponte um arquivo de configuração (ex.: trazido de "Trazer para a Koema", em Conexões). Segredos nunca passam pelo app.'}</p>
        <form className="grid gap-2.5" onSubmit={(e) => { e.preventDefault(); if (pronto) void ve(); }}>
            {!hab && modo === 'arquivo' && <Campo rotulo="Arquivo de configuração"><input maxLength={500} spellCheck={false} className={`${campo} mt-1`} value={caminho} onChange={(e) => { setCaminho(e.target.value); setPrevia(null); setTrazerDoAgente(false); }} /></Campo>}
            {hab && <Campo rotulo="Pasta ou .zip"><input maxLength={500} spellCheck={false} className={`${campo} mt-1`} value={caminho} onChange={(e) => { setCaminho(e.target.value); setPrevia(null); }} /></Campo>}
            {/* onda30e (item 5): "Colar JSON" dobrado em Avançado — o caminho padrão agora é apontar um arquivo (o mesmo que "Trazer para a Koema" já preenche sozinho) */}
            {!hab && <details className="k-detalhe" open={modo === 'colar'}>
                <summary>Avançado: colar a configuração em texto em vez de apontar um arquivo</summary>
                <div role="radiogroup" className="mt-2 inline-flex w-fit p-0.5 rounded-k-md bg-koema-line/[0.07]">
                    {(['arquivo', 'colar'] as const).map((m) => <button type="button" key={m} role="radio" aria-checked={modo === m} onClick={() => { setModo(m); setPrevia(null); }} className={`min-h-[30px] px-3 text-k-sm rounded-k-sm ${modo === m ? 'bg-koema-surface text-koema-text font-medium shadow-k1' : 'text-koema-muted hover:text-koema-text'}`}>{m === 'colar' ? 'Colar texto' : 'Arquivo'}</button>)}
                </div>
                {modo === 'colar' && <div className="mt-2"><Campo rotulo="Bloco mcpServers"><textarea rows={4} maxLength={400000} spellCheck={false} className={`${campo} mt-1 font-mono`} value={texto} onChange={(e) => { setTexto(e.target.value); setPrevia(null); }} placeholder='{"mcpServers":{"nome":{"command":"…","args":[]}}}' /></Campo></div>}
            </details>}
            <div className="flex justify-end"><button type="submit" className={`k-btn k-btn-sm ${previa ? '' : 'k-btn-primary'}`} disabled={!pronto || ocupado}>{ocupado ? 'Verificando…' : 'Ver prévia'}</button></div>
        </form>
        {previa && !previa.pede_decisao && <div className="space-y-2 pt-2 border-t border-koema-line/[0.07]">
            <p className="text-k-sm text-koema-text">{plural(itens.length, 'item', 'itens')} de <span className="break-all">{casa(previa.origem?.valor)}</span>. <b>Nada gravado ainda.</b></p>
            <ul className="space-y-1 max-h-60 overflow-y-auto">{itens.map((i) => { const [rot, tom] = ESTADO[i.estado] ?? [i.estado, 'neutro']; return <li key={i.nome} className="flex items-start gap-2 py-1.5 text-k-sm">
                <input type="checkbox" className="mt-0.5" disabled={!entra(i)} checked={marcados.includes(i.nome)} onChange={(e) => setMarcados(e.target.checked ? [...marcados, i.nome] : marcados.filter((n) => n !== i.nome))} />
                <span className="min-w-0 flex-1"><span className="flex items-center gap-2 flex-wrap"><span className="font-medium text-koema-text">{i.nome}</span><Chip tom={tom}>{rot}</Chip></span>
                    {(i.descricao || i.linha) && <span className="block text-koema-muted">{i.descricao || i.linha}</span>}
                    {/* onda30e (item 5): o cartão de veredito da verificação (servidor/conexoes/verificacao.mjs) à vista ANTES de carregar, não só depois */}
                    {i.auditoria && <Detalhe rotulo={i.auditoria.limpo ? 'Auditoria: sem marca de risco' : `Auditoria: ${plural(i.auditoria.riscos.length, 'risco', 'riscos')}`} className="mt-1"><Auditoria a={i.auditoria} /></Detalhe>}</span>
            </li>; })}</ul>
            <div className="flex justify-end gap-2 pt-1">
                <button className="k-btn k-btn-sm" disabled={!itens.some(entra)} onClick={() => setMarcados(itens.filter(entra).map((i) => i.nome))}>Marcar todas</button>
                <button className="k-btn k-btn-sm k-btn-primary" disabled={!marcados.length || ocupado} onClick={() => void carrega()}>Carregar {marcados.length} desligada{marcados.length === 1 ? '' : 's'}</button>
            </div>
        </div>}
    </div>;
}

// ── Componente principal
export default function Personalizar() {
    const [aba, setAbaEstado] = useState<Aba>(() => doHash().aba);
    const [sub, setSubEstado] = useState<SubAba>(() => doHash().sub);
    useEffect(() => { const f = () => { const h = doHash(); setAbaEstado(h.aba); setSubEstado(h.sub); }; window.addEventListener('hashchange', f); return () => window.removeEventListener('hashchange', f); }, []);
    const setAba = (a: Aba) => { setAbaEstado(a); setSubEstado('seus'); gravaHash(a, 'seus'); };
    const setSub = (b: SubAba) => { setSubEstado(b); gravaHash(aba, b); };
    const [busca, setBusca] = useState('');
    const [ordem, setOrdem] = useState<Ordenacao>('nome');
    const [filtroCat, setFiltroCat] = useState('');
    const [cargaAberta, setCargaAberta] = useState<'habilidades' | 'mcp' | null>(null);
    // onda30e (item 5): "Trazer para a Koema" (em Mcp(), abaixo) abre o painel de carga já apontado para o arquivo daquele agente.
    const [trazerPrefil, setTrazerPrefil] = useState<{ caminho: string; vez: number; origem: string } | null>(null);
    const trazer = (origem: string, caminho: string) => { setCargaAberta('mcp'); setTrazerPrefil((p) => ({ caminho, origem, vez: (p?.vez ?? 0) + 1 })); };

    const hab = useRota<{ habilidades: { nome: string; ligada: boolean }[] }>('pz/habilidades/carregadas');
    const mcp = useRota<{ escrita: boolean; desligadas?: { nome: string }[] }>('o2/mcp/estado');
    const cargas = useRota<{ cargas: Carga[] }>('pz/cargas');
    const plugins = useRota<{ plugins?: PluginInfo[] }>('/api/plugins', 20000);
    // habilidades: o índice tem milhares de linhas, então a busca roda no servidor (só nesta máquina); conexões e plugins filtram aqui
    const [buscaSkills, setBuscaSkills] = useState('');
    useEffect(() => { const t = window.setTimeout(() => setBuscaSkills(busca.trim()), 300); return () => window.clearTimeout(t); }, [busca]);
    const catalogoSkills = useRota<Catalogo>(sub === 'descobrir' && aba === 'habilidades' ? `pz/catalogo/skills?q=${encodeURIComponent(buscaSkills)}` : null);
    const [mcpVez, setMcpVez] = useState('');
    const catalogoMcp = useRota<Catalogo>(sub === 'descobrir' && aba === 'conexoes' ? `pz/catalogo/mcp${mcpVez}` : null);
    const catalogoPlugins = useRota<Catalogo>('pz/catalogo/plugins');

    const tudo = () => { hab.denovo(); mcp.denovo(); cargas.denovo(); plugins.denovo(); catalogoPlugins.denovo(); };
    const desfaz = (c: Carga) => doisTempos<{ feito: string }>(`pz/${c.tipo === 'mcp' ? 'mcp' : c.tipo === 'plugin' ? 'plugins' : 'habilidades'}/desfazer`, { carga: c.carga },
        (resumo) => confirma({ titulo: 'Desfazer esta carga?', linhas: resumo.split('\n'), rotulo: 'Desfazer', perigo: true })).then((d) => { if (d) { avisa(`${d.feito}.`); tudo(); } }, falha);

    const [instalando, setInstalando] = useState<string | null>(null);
    const instalarDoCatalogo = async (item: CatalogoItem) => {
        try {
            const rota = aba === 'habilidades' ? 'pz/habilidades/instalar' : aba === 'conexoes' ? 'o2/mcp/instalar' : 'pz/plugins/instalar';
            // onda 18e (P2-10): "Instalando" só depois do sim no diálogo (antes o cartão atrás já dizia "Instalando" com o diálogo aberto)
            const d = await doisTempos<{ feito: string }>(rota, { id: item.id, nome: item.nome, fonte: item.fonte },
                (resumo) => confirma({ titulo: `Instalar ${item.nome}?`, linhas: resumo.split('\n'), rotulo: 'Instalar' }).then((ok) => { if (ok) setInstalando(item.id); return ok; }));
            if (d) { avisa(aba === 'plugins' ? `${d.feito}. Para voltar atrás: "Desfazer" no cartão, em Seus.` : `${d.feito}. Entrou desligada; ligar ou desfazer fica no cartão, em Seus.`); tudo(); setSub('seus'); }
        } catch (e) { falha(e); }
        setInstalando(null);
    };

    const termo = semAcento(busca.trim());
    const acha = (t: string) => !termo || semAcento(t).includes(termo); // D1032: a busca também vale na aba Seus
    const filtra = <T extends { nome?: string; name?: string; descricao?: string; autor?: string; tags?: string[]; categoria?: string }>(lista: T[]) => {
        let r = lista;
        if (termo && aba !== 'habilidades') r = r.filter((x) => semAcento(`${x.nome || x.name || ''} ${x.descricao || ''} ${x.autor || ''} ${(x.tags || []).join(' ')} ${x.categoria || ''}`).includes(termo));
        if (filtroCat && aba !== 'plugins') r = r.filter((x) => (x.categoria || '').toLowerCase() === filtroCat.toLowerCase());
        if (ordem === 'nome') r = [...r].sort((a, b) => (a.nome || a.name || '').localeCompare(b.nome || b.name || ''));
        else if (ordem === 'populares') r = [...r].sort((a, b) => ((b as unknown as CatalogoItem).instalacoes || 0) - ((a as unknown as CatalogoItem).instalacoes || 0));
        return r;
    };

    const desligadas = new Set((mcp.dado?.desligadas ?? []).map((d) => d.nome));
    const vivas = (cargas.dado?.cargas ?? []).filter((c) => !c.desfeita);
    const conexoes = [...new Set(vivas.filter((c) => c.tipo === 'mcp').flatMap((c) => c.nomes))];
    const cargaPorNome = (nome: string, tipo: 'habilidade' | 'mcp') => vivas.find((c) => c.tipo === (tipo === 'habilidade' ? 'habilidades' : 'mcp') && c.nomes.includes(nome));

    const categorias = useMemo(() => {
        const cat = aba === 'habilidades' ? catalogoSkills.dado?.itens : aba === 'conexoes' ? catalogoMcp.dado?.itens : catalogoPlugins.dado?.itens;
        return [...new Set((cat || []).map((i) => i.categoria).filter(Boolean))] as string[];
    }, [aba, catalogoSkills.dado, catalogoMcp.dado, catalogoPlugins.dado]);

    if (mcp.dado && !mcp.dado.escrita) return <Vazio titulo="Instância só de verificação" sub="Instalar e gerenciar fica desligado aqui." />;

    const ABAS: [Aba, string, typeof Sparkles][] = [['habilidades', 'Habilidades', Sparkles], ['conexoes', 'Conexões', Plug], ['plugins', 'Plugins', Blocks]];

    return <div data-personalizar className="space-y-4 pb-32">
        <div role="tablist" className="flex gap-1 p-1 rounded-k-md bg-koema-line/[0.06]">
            {ABAS.map(([id, label, Icon]) => <button key={id} role="tab" aria-selected={aba === id} onClick={() => { setAba(id); setBusca(''); setFiltroCat(''); }}
                className={`flex-1 min-h-[36px] flex items-center justify-center gap-1.5 text-k-sm rounded-k-sm transition-colors ${aba === id ? 'bg-koema-surface text-koema-text font-medium shadow-k1' : 'text-koema-muted hover:text-koema-text'}`}>
                <Icon size={14} />{label}
            </button>)}
        </div>

        <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-2 flex-1 min-w-[200px] h-9 px-2.5 rounded-k-md bg-koema-line/[0.06] focus-within:outline focus-within:outline-2 focus-within:outline-koema-accent">
                <Search size={14} className="shrink-0 text-koema-faint" />
                <input type="search" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder={`Buscar ${ROTULO_ABA[aba]}…`} aria-label={`Buscar ${ROTULO_ABA[aba]}`} className="min-w-0 flex-1 bg-transparent outline-none text-k-sm text-koema-text placeholder:text-koema-faint" />
            </div>
            {categorias.length > 0 && <select aria-label="Filtrar por categoria" value={filtroCat} onChange={(e) => setFiltroCat(e.target.value)} className="h-9 px-2 rounded-k-md bg-koema-line/[0.06] text-k-sm text-koema-text">
                <option value="">Todas categorias</option>{categorias.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>}
            <select aria-label="Ordenar" value={ordem} onChange={(e) => setOrdem(e.target.value as Ordenacao)} className="h-9 px-2 rounded-k-md bg-koema-line/[0.06] text-k-sm text-koema-text">
                <option value="nome">A-Z</option><option value="recentes">Recentes</option><option value="populares">Populares</option>
            </select>
        </div>

        <div className="flex gap-4 border-b border-koema-line/[0.09]">
            {(['seus', 'descobrir'] as SubAba[]).map((s) => <button key={s} aria-pressed={sub === s} onClick={() => setSub(s)} className={`pb-2 text-k-sm font-medium border-b-2 transition-colors ${sub === s ? 'border-koema-accent text-koema-text' : 'border-transparent text-koema-muted hover:text-koema-text'}`}>
                {s === 'seus' ? 'Seus' : 'Descobrir'}
            </button>)}
        </div>

        {sub === 'seus' && <div className="space-y-4">
            {aba !== 'plugins' && <PainelCarga especie={aba === 'habilidades' ? 'habilidades' : 'mcp'} aberto={cargaAberta === (aba === 'habilidades' ? 'habilidades' : 'mcp')} onToggle={() => setCargaAberta(cargaAberta ? null : (aba === 'habilidades' ? 'habilidades' : 'mcp'))} feito={tudo} prefil={aba === 'conexoes' ? trazerPrefil : null} />}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {aba === 'habilidades' && (hab.dado?.habilidades ?? []).filter((h) => acha(h.nome)).map((h) => {
                    const c = cargaPorNome(h.nome, 'habilidade');
                    return <CardInstalado key={h.nome} tipo="habilidade" nome={h.nome} ligada={h.ligada} onChanged={tudo} onDesfazerCarga={c ? () => void desfaz(c) : undefined} />;
                })}
                {aba === 'conexoes' && conexoes.filter((n) => acha(n)).map((n) => {
                    const c = cargaPorNome(n, 'mcp');
                    return <CardInstalado key={n} tipo="mcp" nome={n} ligada={desligadas.has(n) ? false : null} onChanged={tudo} onDesfazerCarga={c ? () => void desfaz(c) : undefined} />;
                })}
                {aba === 'plugins' && (plugins.dado?.plugins ?? []).filter((p) => acha(p.name)).map((p) => <CardInstalado key={p.name} tipo="plugin" nome={p.name} ligada={p.up} onChanged={tudo} />)}
                {aba === 'plugins' && (catalogoPlugins.dado?.itens ?? []).filter((p) => p.ligado).map((p) => {
                    const c = vivas.find((x) => x.tipo === 'plugin' && x.nomes.includes(p.id));
                    return <CardInstalado key={p.id} tipo="plugin" nome={p.id} ligada={true} onChanged={tudo} onDesfazerCarga={c ? () => void desfaz(c) : undefined} />;
                })}
            </div>
            {aba === 'habilidades' && !(hab.dado?.habilidades.length) && <Vazio titulo="Nenhuma habilidade instalada" sub='Use "Descobrir" ou "Adicionar" para trazer habilidades.' />}
            {/* onda30e (item 5): não contradiz "Todas as conexões dos agentes" abaixo, que pode listar N — esta lista é só o que a KOEMA já trouxe para si */}
            {aba === 'conexoes' && !conexoes.length && <Vazio titulo="Nenhuma conexão própria da Koema ainda" sub='Use "Descobrir", "Adicionar" ou, se você já usa conexões no Claude Code, Codex ou opencode, "Trazer para a Koema" em "Todas as conexões dos agentes" (abaixo).' />}
            {aba === 'plugins' && !(plugins.dado?.plugins?.length) && !(catalogoPlugins.dado?.itens ?? []).some((p) => p.ligado) && <Vazio titulo="Nenhum plugin ligado" sub='Os plugins aparecem aqui quando estão ligados. Use "Descobrir" para ligar um.' />}
            {/* onda 18c: o que só existia nas antigas seções Habilidades, Conexões (MCP) e Plugins mora aqui, inteiro */}
            {aba === 'habilidades' && <section aria-label="Oficina e lista completa de habilidades" data-pz-completo="habilidades" className="pt-2"><h3 className="k-label mb-2">Oficina, pedido por link e lista completa desta máquina</h3><Skills /></section>}
            {aba === 'conexoes' && <section aria-label="Conexões configuradas nos agentes" data-pz-completo="conexoes" className="pt-2"><h3 className="k-label mb-2">Todas as conexões dos agentes</h3><Mcp onTrazer={trazer} /></section>}
            {aba === 'plugins' && <section aria-label="Serviços conectados" data-pz-completo="plugins" className="pt-2"><h3 className="k-label mb-2">Serviços conectados ao app</h3><p className="k-meta mb-2">Quais integrações do app estão no ar agora.</p><Detalhe rotulo="Ver detalhe"><Plugins /></Detalhe></section>}
        </div>}

        {sub === 'descobrir' && <div className="space-y-4">
            {(() => { const c = aba === 'habilidades' ? catalogoSkills : aba === 'conexoes' ? catalogoMcp : catalogoPlugins, d = c.dado;
                return <div data-catalogo-origem className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <p className="k-meta flex-1 min-w-[220px]">{!d ? (c.erro ? 'Não consegui ler o catálogo agora.' : 'Lendo o catálogo…')
                        : aba === 'habilidades' ? `${d.achados ?? 0} de ${plural(d.total ?? 0, 'habilidade', 'habilidades')} desta máquina${(d.achados ?? 0) > (d.mostrando ?? 0) ? ` (mostrando ${d.mostrando}; busque para achar outra)` : ''}. Vem do disco: funciona sem internet.`
                        : aba === 'conexoes' ? `${plural(d.total ?? 0, 'conexão', 'conexões')} do registro oficial${d.atualizado_em ? `, lidas em ${dia(d.atualizado_em)}` : ''}. ${d.aviso ? `${d.aviso[0].toUpperCase()}${d.aviso.slice(1)}.` : 'Sem internet, o app mostra a última cópia guardada.'}`
                        : `${plural(d.total ?? 0, 'plugin', 'plugins')} das lojas do Claude Code configuradas neste computador. Vem do disco: funciona sem internet.`} Instalar mostra o texto exato antes de gravar.</p>
                    {aba === 'conexoes' && <button className="k-btn k-btn-sm k-btn-ghost" title="Busca no registro público na internet (registry.modelcontextprotocol.io): só a lista de conexões, nada seu sai" onClick={() => setMcpVez(`?atualizar=1&t=${Date.now()}`)}>Buscar no catálogo público</button>}
                    {d?.fonte && <Detalhe rotulo="Ver detalhe" className="w-full"><p className="k-meta break-words">Fonte: {d.fonte}</p></Detalhe>}
                </div>; })()}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {aba === 'habilidades' && filtra(catalogoSkills.dado?.itens ?? []).map((i) => <CardCatalogo key={i.id} item={i} tipo="habilidades" onInstalar={instalarDoCatalogo} instalando={instalando === i.id} />)}
                {aba === 'conexoes' && filtra(catalogoMcp.dado?.itens ?? []).map((i) => <CardCatalogo key={i.id} item={i} tipo="conexoes" onInstalar={instalarDoCatalogo} instalando={instalando === i.id} />)}
                {aba === 'plugins' && filtra(catalogoPlugins.dado?.itens ?? []).map((i) => <CardCatalogo key={i.id} item={i} tipo="plugins" onInstalar={instalarDoCatalogo} instalando={instalando === i.id} />)}
            </div>
            {aba === 'habilidades' && catalogoSkills.dado && !catalogoSkills.dado.itens?.length && <Vazio titulo={busca.trim() ? 'Nada com essa busca' : 'Nenhuma habilidade nova nesta máquina'} sub={busca.trim() ? 'Tente outra palavra.' : 'A lista de habilidades deste computador está vazia ou já é toda sua.'} />}
            {aba === 'conexoes' && catalogoMcp.dado && !catalogoMcp.dado.itens?.length && <Vazio titulo="Catálogo de conexões vazio" sub={catalogoMcp.dado.aviso ? `${catalogoMcp.dado.aviso[0].toUpperCase()}${catalogoMcp.dado.aviso.slice(1)}.` : 'O registro não devolveu nada.'} />}
            {aba === 'plugins' && catalogoPlugins.dado && !catalogoPlugins.dado.itens?.length && <Vazio titulo="Nenhum plugin para descobrir" sub="Nenhuma loja de plugins do Claude Code configurada neste computador." />}
        </div>}
    </div>;
}