// Configurações › Sincronizar e importar (Onda 17M, item 5): exportar pacote (onda 18i: só dado de tela vai sozinho; texto só marcado e lido),
// importar pacote, e assistente de primeira vez para leigos (passo a passo: dependências, contas, importar, testar; onda 18g tirou o passo da pasta, que não tinha o que escolher).
// Linguagem simples, um passo por tela, progresso visível, pode pular e voltar.
// Formato do pacote (onda 18f): um arquivo .json montado pelo servidor (servidor/sincronizar.mjs), sem segredos.
import { useState, useRef, useEffect } from 'react';
import { Download, Upload, ArrowRight, ArrowLeft, Check, Circle, AlertCircle, FolderOpen, KeyRound, Sparkles, Undo2, History } from 'lucide-react';
import { ImportarHistorico } from './Telas18f';
import { manda, doisTempos, useRota, erroLegivel, bytes } from './api';
import { avisa, confirma } from './kit';

// ── Tipos
interface PassoAssistente { id: string; titulo: string; descricao: string; opcional?: boolean }
interface EstadoAssistente { passo: number; concluidos: string[]; pulados: string[] }

const PASSOS: PassoAssistente[] = [
    { id: 'boas-vindas', titulo: 'Bem-vindo à Koema', descricao: 'Este assistente vai te ajudar a configurar a Koema neste computador. Leva uns 5 minutos.' },
    { id: 'dependencias', titulo: 'Instalar dependências', descricao: 'A Koema precisa do Node.js e de alguns pacotes. Vamos verificar o que já está instalado.' },
    { id: 'contas', titulo: 'Entrar nas contas', descricao: 'Conecte suas contas (Claude Code, Codex, Gemini) para usar os modelos na nuvem.' },
    { id: 'importar', titulo: 'Importar configurações', descricao: 'Se você recebeu um pacote de configuração de alguém do time, importe agora.', opcional: true },
    { id: 'testar', titulo: 'Testar se tudo funciona', descricao: 'Vamos verificar se a Koema está pronta para usar.' },
];

type Modo = 'exportar' | 'importar' | 'historico' | 'assistente';
// ── Componente principal
export default function Sincronizar() {
    // #/config/sincronizar?modo=importar|assistente abre direto na aba; desconhecido cai em Exportar
    const modoDoHash = (): Modo => { const m = new URLSearchParams(window.location.hash.split('?')[1] || '').get('modo'); return m === 'importar' || m === 'assistente' || m === 'historico' ? m : 'exportar'; };
    const [modo, setModoEstado] = useState(modoDoHash);
    useEffect(() => { const f = () => setModoEstado(modoDoHash()); window.addEventListener('hashchange', f); return () => window.removeEventListener('hashchange', f); }, []);
    const setModo = (m: Modo) => { setModoEstado(m); window.history.replaceState(null, '', `${window.location.hash.split('?')[0] || '#/config/sincronizar'}?modo=${m}`); };

    return <div className="space-y-6">
        {/* Abas */}
        <div role="tablist" className="flex gap-1 p-1 rounded-k-md bg-koema-line/[0.06]">
            {/* onda 18g: o MESMO rótulo em 1280 e 390; em tela estreita ele quebra linha (não corta) e o ícone fica com folga do texto */}
            {([['exportar', 'Exportar pacote', Download], ['importar', 'Importar pacote', Upload], ['historico', 'Outros programas', History], ['assistente', 'Primeira vez', Sparkles]] as const).map(([id, label, Icon]) =>
                <button key={id} role="tab" aria-selected={modo === id} onClick={() => setModo(id)}
                    className={`flex-1 min-w-0 min-h-[36px] px-1.5 py-1 flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 text-k-sm leading-tight text-center rounded-k-sm transition-colors ${modo === id ? 'bg-koema-surface text-koema-text font-medium shadow-k1' : 'text-koema-muted hover:text-koema-text'}`}>
                    <Icon size={14} className="shrink-0" aria-hidden /><span className="min-w-0 break-words">{label}</span>
                </button>)}
        </div>

        {modo === 'exportar' && <PainelExportar />}
        {modo === 'importar' && <PainelImportar />}
        {modo === 'historico' && <ImportarHistorico />}
        {modo === 'assistente' && <AssistentePrimeiraVez />}
    </div>;
}

// ── Exportar pacote · onda 18f (P1-3): o servidor monta o pacote (um arquivo .json) e diz o que ficou de fora e por quê; a tela baixa.
const ITENS: [string, string, string][] = [
    ['configuracoes', 'Configurações', 'Preferências de memória, voz e reuniões'],
    ['mods', 'Mods', 'Mudanças de aparência e comportamento que você instalou'],
    ['automacoes', 'Automações', 'As automações e o desenho delas (vão desligadas)'],
    ['habilidades', 'Habilidades', 'Habilidades carregadas no app (chegam desligadas)'],
];
const NOME_CAT: Record<string, string> = Object.fromEntries(ITENS.map(([id, nome]) => [id, nome]));
interface Fora { categoria: string; caminho: string; nome?: string; motivo: string }
// Caminho do arquivo só atrás de "Detalhe técnico": na tela vai o nome legível (ex.: "Mod tema")
const Tecnico = ({ caminho }: { caminho: string }) => <details className="k-detalhe"><summary className="k-meta">Detalhe técnico</summary><code className="k-meta break-all">{caminho}</code></details>;
function baixa(nome: string, texto: string) {
    const url = URL.createObjectURL(new Blob([texto], { type: 'application/json' })), a = document.createElement('a');
    a.href = url; a.download = nome; document.body.appendChild(a); a.click(); a.remove(); window.setTimeout(() => URL.revokeObjectURL(url), 30e3);
}
// Onda 18i (P1-2): exportar é em dois passos. 1) prévia: o que vai sozinho (só dado estruturado da lista branca, campo a campo), cada texto
// (SKILL.md, prompt, descrição, comando, notas…) DESMARCADO com o texto inteiro à vista, e o que fica de fora; 2) baixar. Para marcar um
// texto, a pessoa confirma "li e não há senha aqui". O detector de senha só põe um aviso em cima do texto; não é garantia.
interface Vai { categoria: string; caminho: string; nome?: string; de?: string; como?: string; campos?: string[] }
interface Texto { categoria: string; caminho: string; nome?: string; chave: string; texto: string; aviso?: string; campos_que_vao?: string[] }
const chaveItem = (f: { categoria: string; caminho: string }) => `${f.categoria}:${f.caminho}`;
const qtd = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;
function PainelExportar() {
    const [conteudo, setConteudo] = useState<Set<string>>(new Set(ITENS.map(([id]) => id)));
    const [ocupado, setOcupado] = useState(false);
    const [previa, setPrevia] = useState<{ vao: Vai[]; textos: Texto[]; fora: Fora[] } | null>(null);
    const [marcados, setMarcados] = useState<Set<string>>(new Set());
    const [resultado, setResultado] = useState<{ nome: string; tamanho: number; itens: number; fora: Fora[] } | null>(null);
    const alterna = (item: string) => { setPrevia(null); setResultado(null); setConteudo((c) => { const n = new Set(c); if (n.has(item)) n.delete(item); else n.add(item); return n; }); };
    const marca = async (t: Texto) => {
        if (marcados.has(t.chave)) { setMarcados((c) => { const n = new Set(c); n.delete(t.chave); return n; }); return; }
        const ok = await confirma({ titulo: 'Levar este texto no pacote?', rotulo: 'Li e não há senha aqui',
            linhas: [`${NOME_CAT[t.categoria] || t.categoria} › ${t.nome || t.caminho}`, ...(t.aviso ? [`Atenção: o detector achou algo com cara de senha (${t.aviso}).`] : []), 'Confirme só se você leu o texto inteiro na prévia e não há senha, token ou chave nele. O detector não pega tudo.'] });
        if (ok) setMarcados((c) => new Set(c).add(t.chave));
    };
    const verPrevia = async () => {
        if (!conteudo.size) return avisa('Selecione pelo menos um tipo de conteúdo.', true);
        setOcupado(true); setResultado(null);
        try {
            const d = await manda<{ vao: Vai[]; textos: Texto[]; fora: Fora[] }>('sync/exportar', { conteudo: [...conteudo], previa: true });
            setPrevia({ vao: d.vao, textos: d.textos ?? [], fora: d.fora }); setMarcados(new Set());
        } catch (e) { avisa(`Não deu: ${erroLegivel(e)}.`, true); }
        setOcupado(false);
    };
    const baixar = async () => {
        setOcupado(true);
        try {
            const d = await manda<{ nome: string; tamanho: number; itens: number; fora: Fora[]; ficaram?: Fora[]; pacote: string }>('sync/exportar', { conteudo: [...conteudo], incluir: [...marcados], li_sem_senha: marcados.size > 0 });
            baixa(d.nome, d.pacote);
            setResultado({ nome: d.nome, tamanho: d.tamanho, itens: d.itens, fora: [...(d.ficaram ?? []), ...d.fora] }); setPrevia(null);
            avisa(`Pacote pronto: ${d.nome} (${bytes(d.tamanho)}).`);
        } catch (e) { avisa(`Não deu: ${erroLegivel(e)}.`, true); }
        setOcupado(false);
    };
    const textos = previa?.textos ?? [], levados = textos.filter((t) => marcados.has(t.chave)), ficam = textos.filter((t) => !marcados.has(t.chave));
    return <div className="space-y-4">
        <div className="k-card px-4 py-3">
            <p className="font-semibold text-koema-text mb-2">O que incluir no pacote</p>
            <p className="k-meta mb-3" data-sync-regra>Vai sozinho só o que é escolha fechada: ligado ou desligado e opções de uma lista fixa (tema claro ou escuro, lado, idioma, densidade). Número, cor, atalho, lista, nome, nome de pasta ou de arquivo e todo texto (habilidade, prompt, descrição, mensagem, instruções, comando, script, notas) ficam de fora, a menos que você marque: você vê o texto inteiro e escolhe item por item.</p>
            <ul className="space-y-2">{ITENS.map(([id, nome, desc]) =>
                <li key={id}><label className="flex items-start gap-3 py-1.5 cursor-pointer">
                    <input type="checkbox" checked={conteudo.has(id)} onChange={() => alterna(id)} className="mt-0.5" data-sync-item={id} />
                    <span className="min-w-0 flex-1"><span className="text-koema-text font-medium">{nome}</span><span className="block k-meta">{desc}</span></span>
                </label></li>)}
            </ul>
        </div>
        {!previa && <button className="k-btn k-btn-primary w-full flex items-center justify-center gap-2 py-3" disabled={!conteudo.size || ocupado} onClick={() => void verPrevia()}>
            {ocupado ? <span className="animate-pulse">Montando a prévia…</span> : <><Download size={16} />Exportar pacote</>}
        </button>}
        {previa && <div data-sync-previa-exportar className="k-card px-4 py-3 space-y-4">
            <p className="text-k-sm text-koema-text" data-sync-resumo>Vai: {qtd(previa.vao.length + levados.length, 'item', 'itens')}{levados.length ? ` (${qtd(levados.length, 'texto marcado', 'textos marcados')})` : ''}. Fica: {qtd(ficam.length + previa.fora.length, 'item', 'itens')}.</p>
            <div><p className="font-semibold text-koema-text">Vai sozinho: dado de tela ({qtd(previa.vao.length, 'arquivo', 'arquivos')})</p>
                {previa.vao.length === 0 ? <p className="k-meta">Nenhum.</p> : <ul className="mt-1 space-y-1">{previa.vao.map((v) => <li key={chaveItem(v)} className="k-meta break-words">
                    <span className="text-koema-text">{NOME_CAT[v.categoria] || v.categoria} › {v.nome || v.caminho}</span>{v.de ? ` (de ${v.de}; o nome real fica)` : ''}{v.campos?.length ? `: só ${v.campos.join(', ')}` : ` · ${v.como || 'arquivo inteiro'}`}</li>)}</ul>}</div>
            {textos.length > 0 && <div data-sync-textos className="space-y-2"><p className="font-semibold text-koema-text">Textos: ficam, a menos que você marque ({textos.length})</p>
                <p className="k-meta">Leia o texto inteiro antes de marcar. Marcado, vai o texto como está.</p>
                <ul className="space-y-3">{textos.map((t) => <li key={t.chave} className="rounded-k-sm border border-koema-line/10 p-2 space-y-1.5" data-sync-texto={t.chave}>
                    <label className="flex items-start gap-2 cursor-pointer text-k-sm text-koema-text break-words">
                        <input type="checkbox" className="mt-0.5" checked={marcados.has(t.chave)} onChange={() => void marca(t)} data-sync-incluir={t.chave} />
                        <span className="min-w-0">Levar {NOME_CAT[t.categoria] || t.categoria} › {t.nome || t.caminho}<span className="block k-meta">{marcados.has(t.chave) ? 'Vai: o texto inteiro.' : t.campos_que_vao?.length ? `Fica o texto; vão só ${t.campos_que_vao.join(', ')}.` : 'Fica.'}</span></span></label>
                    {t.aviso && <p className="k-meta text-koema-warn flex items-start gap-1"><AlertCircle size={14} className="shrink-0 mt-0.5" aria-hidden />Aviso do detector: {t.aviso}. Ele não pega tudo; leia o texto.</p>}
                    <pre className="text-k-xs font-mono whitespace-pre-wrap break-all text-koema-text max-h-48 overflow-auto rounded-k-sm bg-koema-line/[0.05] p-2" aria-label={`Texto inteiro de ${t.nome || t.caminho}`}>{t.texto || '(vazio)'}</pre>
                </li>)}</ul></div>}
            {previa.fora.length > 0 && <details className="k-detalhe"><summary>Fica de fora sempre ({previa.fora.length})</summary>
                <ul className="mt-1 space-y-1">{previa.fora.map((f) => <li key={chaveItem(f) + f.motivo} className="k-meta break-words">{NOME_CAT[f.categoria] || f.categoria} › {f.nome || f.caminho}: {f.motivo}</li>)}</ul></details>}
            <div className="flex gap-2 flex-wrap">
                <button className="k-btn k-btn-primary flex items-center gap-2" disabled={ocupado} onClick={() => void baixar()}><Download size={16} />{ocupado ? 'Baixando…' : 'Baixar pacote'}</button>
                <button className="k-btn" disabled={ocupado} onClick={() => setPrevia(null)}>Voltar</button>
            </div>
        </div>}
        {resultado && <div data-sync-exportado className="k-card px-4 py-3 border-koema-ok/30 bg-koema-ok/5">
            <div className="flex items-center gap-2 text-koema-ok"><Check size={16} /><span className="font-semibold">Pacote pronto</span></div>
            <p className="text-k-sm text-koema-text mt-1">{resultado.nome} · {resultado.itens === 1 ? '1 arquivo' : `${resultado.itens} arquivos`} · {bytes(resultado.tamanho)}</p>
            <p className="k-meta mt-1">O navegador baixou o arquivo. Envie para quem vai configurar a Koema.</p>
            {resultado.fora.length > 0 && <details className="k-detalhe mt-2"><summary>O que ficou de fora ({resultado.fora.length})</summary>
                <ul className="mt-1 space-y-1">{resultado.fora.map((f) => <li key={f.categoria + f.caminho + f.motivo} className="k-meta break-words">
                    {NOME_CAT[f.categoria] || f.categoria} › {f.nome || f.caminho}: {f.motivo}
                    <Tecnico caminho={f.caminho} /></li>)}</ul></details>}
        </div>}
    </div>;
}

// ── Importar pacote · validar (prévia do que entra), importar com confirmação, desfazer
interface ItemPrevia { categoria: string; rotulo: string; caminho: string; nome?: string; estado: 'novo' | 'muda' | 'igual'; diferenca?: { linhas: { t: '+' | '-'; x: string }[]; mais: number } }
interface Validacao { manifesto: { versao: string; gerado_em: string | null; conteudo: string[] }; previa: ItemPrevia[]; novos: number; mudam: number; iguais: number }
interface Importacao { id: string; em: string; itens: number; desfeita: boolean }
const ESTADO_ROT = { novo: 'novo', muda: 'muda', igual: 'igual (nada muda)' } as const;
function PainelImportar() {
    const inputRef = useRef<HTMLInputElement>(null);
    const [arquivo, setArquivo] = useState<{ nome: string; tamanho: number; texto: string } | null>(null);
    const [val, setVal] = useState<Validacao | null>(null);
    const [erro, setErro] = useState<string | null>(null);
    const [ocupado, setOcupado] = useState(false);
    const hist = useRota<{ importacoes: Importacao[] }>('sync/importacoes');
    const lerArquivo = async (f: File) => {
        setVal(null); setErro(null);
        const texto = await f.text(); setArquivo({ nome: f.name, tamanho: f.size, texto });
        try { setVal(await manda<Validacao>('sync/validar', { pacote: texto })); } catch (e) { setErro(erroLegivel(e)); }
    };
    const importar = async () => {
        if (!arquivo || !val) return;
        try { // "Importando…" só depois de confirmar no diálogo
            const d = await doisTempos<{ feito: string; itens: number }>('sync/importar', { pacote: arquivo.texto }, async (resumo) => { const ok = await confirma({ titulo: 'Importar este pacote?', linhas: resumo.split('\n'), rotulo: 'Importar' }); if (ok) setOcupado(true); return ok; });
            if (d) { avisa(`${d.feito}.`); setArquivo(null); setVal(null); hist.denovo(); }
        } catch (e) { avisa(`Não deu: ${erroLegivel(e)}.`, true); }
        setOcupado(false);
    };
    const desfazer = (i: Importacao) => doisTempos<{ feito: string }>('sync/desfazer', { id: i.id }, (resumo) => confirma({ titulo: 'Desfazer esta importação?', linhas: resumo.split('\n'), rotulo: 'Desfazer', perigo: true }))
        .then((d) => { if (d) { avisa(`${d.feito}.`); hist.denovo(); } }, (e) => avisa(`Não deu: ${erroLegivel(e)}.`, true));
    const muda = val ? val.novos + val.mudam : 0;
    return <div className="space-y-4">
        <div className="k-card px-4 py-3">
            <p className="font-semibold text-koema-text mb-2">Selecionar pacote</p>
            <p className="k-meta mb-3">Aceita o arquivo .json que a Koema exporta. Antes de gravar você vê o que entra e o que muda. Pacote com campo ou texto que pareça senha ou token é recusado.</p>
            <input ref={inputRef} type="file" accept=".json,application/json" className="hidden" data-sync-arquivo onChange={(e) => { const f = e.target.files?.[0]; if (f) void lerArquivo(f); e.target.value = ''; }} />
            <button className="k-btn w-full flex items-center justify-center gap-2 py-3 border-dashed border-2 border-koema-line/20 hover:border-koema-accent/40 min-w-0" onClick={() => inputRef.current?.click()}>
                <FolderOpen size={16} className="shrink-0" /><span className="truncate">{arquivo ? arquivo.nome : 'Clique para selecionar o arquivo'}</span>
            </button>
        </div>
        {(val || erro) && arquivo && <div data-sync-previa className={`k-card px-4 py-3 ${val ? 'border-koema-ok/30 bg-koema-ok/5' : 'border-koema-danger/30 bg-koema-danger/5'}`}>
            <div className="flex items-center gap-2">
                {val ? <Check size={16} className="text-koema-ok" /> : <AlertCircle size={16} className="text-koema-danger" />}
                <span className={`font-semibold ${val ? 'text-koema-ok' : 'text-koema-danger'}`}>{val ? 'Pacote válido' : 'Pacote recusado'}</span>
            </div>
            <p className="text-k-sm text-koema-text mt-1 break-words">{arquivo.nome} · {bytes(arquivo.tamanho)}</p>
            {val && <>
                <p className="k-meta mt-1">Gerado em {val.manifesto.gerado_em ? new Date(val.manifesto.gerado_em).toLocaleDateString('pt-BR') : 'data desconhecida'} · {val.manifesto.conteudo.map((c) => NOME_CAT[c] || c).join(', ') || 'vazio'}</p>
                <p className="text-k-sm text-koema-text mt-2">{val.novos} novo{val.novos === 1 ? '' : 's'} · {val.mudam} muda{val.mudam === 1 ? '' : 'm'} · {val.iguais} igua{val.iguais === 1 ? 'l' : 'is'}</p>
                <ul className="mt-1 max-h-80 overflow-y-auto space-y-1">{val.previa.map((x) => <li key={x.categoria + x.caminho} className="k-meta break-words">{x.rotulo} › {x.nome || x.caminho}: {ESTADO_ROT[x.estado]}
                    {x.diferenca && x.diferenca.linhas.length > 0 && <details className="k-detalhe" data-sync-diferenca><summary>ver diferença</summary>
                        <pre className="mt-1 text-k-xs whitespace-pre-wrap break-all rounded-k-sm bg-koema-line/[0.05] px-2 py-1">{x.diferenca.linhas.map((l, i) => <span key={i} className={`block ${l.t === '+' ? 'text-koema-ok' : 'text-koema-danger'}`}><span aria-label={l.t === '+' ? 'entra' : 'sai'}>{l.t} </span>{l.x}</span>)}</pre>
                        {x.diferenca.mais > 0 && <p className="k-meta">e mais {x.diferenca.mais} {x.diferenca.mais === 1 ? 'linha' : 'linhas'}</p>}</details>}
                    <Tecnico caminho={x.caminho} /></li>)}</ul>
            </>}
            {erro && <p className="text-k-sm text-koema-danger mt-1 break-words">{erro}</p>}
        </div>}
        {val && <button className="k-btn k-btn-primary w-full flex items-center justify-center gap-2 py-3" disabled={ocupado || !muda} onClick={() => void importar()}>
            {ocupado ? <span className="animate-pulse">Importando…</span> : <><Upload size={16} />{muda ? 'Importar pacote' : 'Nada a importar: tudo igual'}</>}
        </button>}
        {hist.dado && hist.dado.importacoes.length > 0 && <div className="k-card px-4 py-3" data-sync-historico>
            <p className="font-semibold text-koema-text mb-1">Importações recentes</p>
            <ul>{hist.dado.importacoes.map((i) => <li key={i.id} className="k-rowline py-1.5 flex items-center gap-2 text-k-sm">
                <span className="flex-1 min-w-0 text-koema-text">{new Date(i.em).toLocaleString('pt-BR')} · {i.itens === 1 ? '1 arquivo' : `${i.itens} arquivos`}</span>
                {i.desfeita ? <span className="k-meta">desfeita</span> : <button className="k-btn k-btn-sm" onClick={() => void desfazer(i)}><Undo2 size={13} className="mr-1" />Desfazer</button>}
            </li>)}</ul>
        </div>}
    </div>;
}

// ── Assistente de primeira vez
function AssistentePrimeiraVez() {
    const [estado, setEstado] = useState<EstadoAssistente>({ passo: 0, concluidos: [], pulados: [] });
    const atual = PASSOS[estado.passo];
    const amb = useRota<{ modo: string }>('o2/ambiente'), servico = amb.dado ? true : amb.erro ? false : null;
    const progresso = Math.round(((estado.passo + 1) / PASSOS.length) * 100); // bate com "Passo N de M": passo 4 de 5 = 80%

    const avanca = () => setEstado((e) => ({ ...e, passo: Math.min(PASSOS.length - 1, e.passo + 1), concluidos: [...e.concluidos, atual.id] }));
    const pula = () => setEstado((e) => ({ ...e, passo: Math.min(PASSOS.length - 1, e.passo + 1), pulados: [...e.pulados, atual.id] }));
    const volta = () => setEstado((e) => ({ ...e, passo: Math.max(0, e.passo - 1) }));
    const finalizado = estado.passo === PASSOS.length - 1 && (estado.concluidos.includes(atual.id) || estado.pulados.includes(atual.id));

    return <div className="space-y-4">
        {/* Barra de progresso */}
        <div className="space-y-1.5">
            <div className="flex justify-between text-k-sm"><span className="text-koema-text">Passo {estado.passo + 1} de {PASSOS.length}</span><span className="text-koema-faint">{progresso}%</span></div>
            <div className="h-2 rounded-full bg-koema-line/[0.07] overflow-hidden"><div className="h-full rounded-full bg-koema-accent transition-all duration-300" style={{ width: `${progresso}%` }} /></div>
        </div>

        {/* Conteúdo do passo */}
        <div className="k-card px-4 py-4 min-h-[200px]">
            <div className="flex items-center gap-3 mb-3">
                <div className="w-10 h-10 rounded-full bg-koema-accent/10 flex items-center justify-center shrink-0 text-koema-accent">
                    {finalizado ? <Check size={20} /> : <Circle size={20} />}
                </div>
                <div>
                    <h3 className="!text-k-md !font-semibold !tracking-normal text-koema-text">{atual.titulo}</h3>
                    <p className="text-k-sm text-koema-muted">{atual.descricao}</p>
                </div>
            </div>

            {/* Conteúdo específico por passo */}
            {atual.id === 'boas-vindas' && <p className="text-k-sm text-koema-text mt-2">A Koema é sua parceira de engenharia. Ela roda localmente e se conecta aos modelos na nuvem quando necessário. Este assistente prepara tudo para você começar.</p>}
            {atual.id === 'dependencias' && <div className="mt-2 space-y-2">
                <p className="text-k-sm text-koema-text">{servico === null ? 'Conferindo se o serviço da Koema está respondendo…' : servico ? 'O serviço da Koema está respondendo: o que ela precisa já está instalado neste computador.' : 'O serviço da Koema não respondeu. Veja Configurações › Sistema para saber o que falta.'}</p>
            </div>}
            {atual.id === 'contas' && <div className="mt-2 space-y-2">
                <p className="text-k-sm text-koema-text">Use a tela <b>Modelos e contas</b> para conectar suas assinaturas. O login é feito por você, no Terminal — a Koema não vê senha.</p>
                <a className="k-btn k-btn-sm inline-flex items-center gap-1.5" href="#/config/contas"><KeyRound size={14} />Ir para Modelos e contas</a>
            </div>}
            {atual.id === 'importar' && <div className="mt-2 space-y-2">
                <p className="text-k-sm text-koema-text">Se alguém do time te enviou um pacote de configuração, use a aba <b>Importar pacote</b> acima. Senão, pule este passo.</p>
            </div>}
            {atual.id === 'testar' && <div className="mt-2 space-y-2">
                <p className="text-k-sm text-koema-text">O que dá para conferir daqui:</p>
                <ul className="space-y-1 text-k-sm text-koema-text">
                    <li className="flex items-center gap-2">{servico ? <Check size={14} className="text-koema-ok" /> : <Circle size={14} className="text-koema-faint" />}Serviço local {servico ? 'respondendo' : servico === null ? 'sendo conferido' : 'sem resposta'}</li>
                    <li className="flex items-center gap-2"><Circle size={14} className="text-koema-faint" />Contas e motor local: confira em Modelos e contas</li>
                </ul>
            </div>}
        </div>

        {/* Navegação */}
        <div className="flex items-center gap-3">
            <button className="k-btn k-btn-ghost flex items-center gap-1.5" disabled={estado.passo === 0} onClick={volta}><ArrowLeft size={14} />Voltar</button>
            <span className="flex-1" />
            {atual.opcional && <button className="k-btn k-btn-ghost" onClick={pula}>Pular</button>}
            {!finalizado ? <button className="k-btn k-btn-primary flex items-center gap-1.5" onClick={avanca}>
                {estado.passo === PASSOS.length - 1 ? 'Concluir' : 'Próximo'}<ArrowRight size={14} />
            </button> : <a className="k-btn k-btn-primary flex items-center gap-1.5" href="#/hoje"><Check size={14} />Começar a usar</a>}
        </div>
    </div>;
}