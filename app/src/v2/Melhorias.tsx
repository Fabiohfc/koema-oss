// Onda ação e extensões (item 2) · Auto-melhoria por proposta: "O que melhorei em mim" (registro) e "Propostas" (cópia isolada → pacote → decisão).
// Direção: para o dono; a única ação é decidir um pacote sabendo o quê, por quê, a diferença, os testes e como desfazer; o destaque é o pacote.
// Variação baixa, sem movimento, densidade média. O app NÃO publica: aprovar só mostra o TEXTO do comando que o dono roda no terminal dele.
// Caminho de guarda tocado = bloqueio explicado (com o arquivo), nunca um botão. Texto de pacote e de diferença é dado: só como texto.
import { useEffect, useState } from 'react';
import { useRota, doisTempos, erroLegivel, plural, casa, ha, manda } from './api';
import { Chip, Detalhe, Campo, Vazio, avisa, confirma } from './kit';
import type { Tom } from './kit';

interface Melhoria { id: string; em: number; o_que: string; por_que: string; antes: string; depois: string; medida: { medido: boolean; como?: string; motivo?: string }; desfazer: string; origem: { tipo: string; ref: string | null }; degrau: number; estado: string; estado_motivo?: string }
interface Tocado { caminho: string; motivo: string }
interface TesteP { comando: string; passou: number; total: number; ok: boolean }
interface Resumo { id: string; titulo: string; por_que: string; criado_em: number; estado: 'aberta' | 'barrado' | 'proposto' | 'aprovado' | 'recusado'; motivo: string | null; tocados: Tocado[]; copia: string;
    pacote: { arquivos: number; mais: number; menos: number; testes: TesteP[]; sem_teste: string | null } | null }
interface Pacote { titulo: string; por_que: string; o_que_muda: string[]; arquivos: { caminho: string; tipo: string; linhas: [number, number] }[]; testes: TesteP[]; sem_teste: string | null; desfazer: string; sha: string }
interface Inteira extends Omit<Resumo, 'pacote'> { pacote: Pacote | null; diferenca: string | null; comando: { aplicar?: string; voltar?: string; invalido?: string } | null }

const campo = 'w-full min-h-[32px] px-2 py-1 rounded-k-sm bg-koema-line/[0.07] text-k-sm text-koema-text outline-none focus:outline focus:outline-2 focus:outline-koema-accent';
const ESTADO: Record<string, [string, Tom]> = { aberta: ['cópia aberta', 'azul'], barrado: ['barrada: tocou em guarda', 'vermelho'], proposto: ['para decidir', 'ambar'], aprovado: ['aprovada (não publicada)', 'verde'], recusado: ['recusada', 'neutro'],
    feita: ['feita', 'verde'], desfeita: ['desfeita', 'neutro'], recusada: ['recusada', 'neutro'], barrada: ['barrada', 'vermelho'] };
const falha = (e: unknown) => avisa(`Não deu: ${erroLegivel(e)}.`, true);
const linhas = (t: string) => t.split('\n').map((x) => x.trim()).filter(Boolean);
const pergunta = (titulo: string, rotulo: string, perigo?: boolean) => (resumo: string) => confirma({ titulo, linhas: resumo.split('\n'), rotulo, perigo });

function Registro() {
    const r = useRota<{ melhorias: Melhoria[]; total: number }>('melhorias/lista');
    if (!r.dado) return r.erro ? <Vazio erro titulo="Não deu para ler o registro de melhorias" /> : <p className="k-meta">Lendo o registro…</p>;
    if (!r.dado.melhorias.length) return <Vazio titulo="Nenhuma melhoria registrada ainda" sub="Entra aqui o que mudou em mim: o quê, por quê, o antes e o depois, como foi medido e como desfazer." />;
    return <ul data-registro>{r.dado.melhorias.map((m) => { const [rot, tom] = ESTADO[m.estado] ?? [m.estado, 'neutro']; return <li key={m.id} data-melhoria={m.id} className="k-rowline py-3">
        <p className="flex flex-wrap items-center gap-x-2"><span className="font-medium text-koema-text break-words">{m.o_que}</span><Chip tom={tom}>{rot}</Chip><span className="k-meta">{ha(m.em)} · degrau {m.degrau} · origem: {m.origem.tipo}</span></p>
        <p className="text-k-sm text-koema-muted break-words">Por quê: {m.por_que}</p>
        <p className="text-k-sm text-koema-muted break-words">Antes: {m.antes} · Depois: {m.depois}</p>
        <p data-medida className={`text-k-sm break-words ${m.medida.medido ? 'text-koema-muted' : 'text-koema-warn'}`}>{m.medida.medido ? `Medido: ${m.medida.como}` : `Não medido: ${m.medida.motivo}`}</p>
        <p className="k-meta break-words">Como desfazer: {m.desfazer}{m.estado_motivo ? ` · ${m.estado_motivo}` : ''}</p>
    </li>; })}</ul>;
}

interface Construcao { fase: string; erro?: string; nota?: string; prints: { nome: string; largura: number; tema: string }[]; verificacoes: { comando: string; ok: boolean; saida: string }[] }
function PrintProposta({ id, nome }: { id: string; nome: string }) {
    const r = useRota<{ png: string }>(`melhorias/proposta/print?id=${encodeURIComponent(id)}&nome=${encodeURIComponent(nome)}`);
    return r.dado ? <img src={r.dado.png} alt={`Prévia da proposta: ${nome}`} className="w-full h-auto border border-koema-line/15 rounded-k-sm" /> : <p className="k-meta">{r.erro ? 'Não consegui abrir este print.' : 'Abrindo print…'}</p>;
}
function ConstrucaoApp({ id, pode, mudou, pendente }: { id: string; pode: boolean; mudou: () => void; pendente: (valor: boolean) => void }) {
    const r = useRota<Construcao>(`melhorias/proposta/construcao?id=${encodeURIComponent(id)}`, 5000);
    const [ocupado, setOcupado] = useState(false);
    const fase = r.dado?.fase || 'nao_iniciada';
    useEffect(() => { pendente(!r.dado || !['nao_iniciada', 'revisada'].includes(fase)); }, [fase, !!r.dado, pendente]);
    const ativa = ['planejando', 'construindo', 'verificando'].includes(fase);
    useEffect(() => { if (!ativa) return; const t = setInterval(() => { r.denovo(); mudou(); }, 2500); return () => clearInterval(t); }, [ativa, r.denovo, mudou]);
    const construir = async () => { setOcupado(true); try { await manda('melhorias/proposta/construir', { id }); r.denovo(); } catch (e) { falha(e); } finally { setOcupado(false); } };
    const fases: Record<string, string> = { nao_iniciada: 'Ainda não construída pelo agente', planejando: 'Planejando a mudança', construindo: 'Construindo na cópia', verificando: 'Executando testes e build', aguardando_previa: 'Aguarda prints e revisão visual', falhou: 'Construção interrompida', revisada: 'Prévia revisada pelo dono' };
    const revisar = async () => { try { const d = await doisTempos('melhorias/proposta/revisar-previa', { id }, pergunta('Registrar sua revisão visual?', 'Revisei os quatro prints')); if (d) { r.denovo(); mudou(); } } catch (e) { falha(e); } };
    return <section className="k-card p-3 space-y-2" data-construcao-app><h3 className="font-medium text-koema-text">Construção pelo agente</h3><p role="status" className="text-k-sm text-koema-muted">{fases[fase] || fase}</p>
        {r.dado?.erro && <p role="alert" className="text-k-sm text-koema-danger">{r.dado.erro}</p>}
        {r.dado?.nota && <p className="k-meta">{r.dado.nota}</p>}
        {r.dado?.verificacoes?.map(v => <Detalhe key={v.comando} rotulo={`${v.ok ? 'Passou' : 'Falhou'} · ${v.comando}`}><pre className="k-term p-2 max-h-48 overflow-auto whitespace-pre-wrap break-words">{v.saida}</pre></Detalhe>)}
        {!r.dado?.prints?.length && <p className="k-meta">Sem prints desta proposta. A prévia visual ainda não foi registrada.</p>}
        {!!r.dado?.prints?.length && <Detalhe rotulo="Ver os prints desta proposta"><div className="grid gap-3">{r.dado.prints.map(p => <figure key={p.nome}><figcaption className="k-meta">{p.largura} · {p.tema}</figcaption><PrintProposta id={id} nome={p.nome} /></figure>)}</div></Detalhe>}
        {fase === 'aguardando_previa' && r.dado?.prints?.length === 4 && <button className="k-btn k-btn-sm" onClick={() => void revisar()}>Registrar revisão visual…</button>}
        {pode && <button className="k-btn k-btn-sm" disabled={ocupado || ativa} onClick={() => void construir()}>{ocupado || ativa ? 'Construindo…' : 'Construir e testar na cópia'}</button>}
    </section>;
}

/** O pacote de uma proposta: o quê, por quê, arquivos, testes e resultado, diferença, como desfazer; decidir; e o TEXTO do comando. */
function Proposta({ id, mudou }: { id: string; mudou: () => void }) {
    const r = useRota<Inteira>(`melhorias/proposta?id=${encodeURIComponent(id)}`);
    const [visualPendente, setVisualPendente] = useState(true);
    const [oQue, setOQue] = useState(''), [testes, setTestes] = useState(''), [sem, setSem] = useState(''), [ocupado, setOcupado] = useState(false);
    const p = r.dado; if (!p) return <p className="k-meta py-2">{r.erro ? 'Não deu para ler esta proposta.' : 'Lendo…'}</p>;
    const feito = () => { r.denovo(); mudou(); };
    const registra = async () => {
        setOcupado(true);
        try { const t = linhas(testes), d = await doisTempos<{ feito: string }>('melhorias/proposta/registrar', { id, o_que_muda: linhas(oQue), ...(t.length ? { testes: t } : { sem_teste: sem.trim() }) }, pergunta('Registrar o pacote desta proposta?', 'Registrar o pacote')); if (d) avisa(`${d.feito}.`); }
        catch (e) { falha(e); }
        setOcupado(false); feito();
    };
    const decide = async (decisao: 'aprovar' | 'recusar') => {
        let motivo: string | undefined;
        if (decisao === 'recusar') { const m = await confirma({ titulo: 'Recusar este pacote?', linhas: ['Diga o motivo em uma linha. A proposta não reabre sozinha; a cópia fica onde está.'], rotulo: 'Continuar', comTexto: 'Motivo da recusa' }); if (typeof m !== 'string' || m.trim().length < 3) return; motivo = m.trim(); }
        try { const d = await doisTempos<{ feito: string }>('melhorias/proposta/decidir', { id, decisao, ...(motivo ? { motivo } : {}) }, pergunta(decisao === 'aprovar' ? 'Aprovar este pacote?' : 'Recusar este pacote?', decisao === 'aprovar' ? 'Aprovar (não publica)' : 'Recusar', decisao === 'recusar')); if (d) avisa(`${d.feito}.`); }
        catch (e) { falha(e); }
        feito();
    };
    const copia = (t: string) => navigator.clipboard.writeText(t).then(() => avisa('Comando copiado. Ele roda no SEU terminal: o app não roda.'), () => avisa('Não deu para copiar: selecione o texto e copie.', true));
    const pk = p.pacote;
    return <div data-proposta-aberta={id} className="mt-2 pl-3 border-l-2 border-koema-line/15 space-y-2.5">
        <ConstrucaoApp id={id} pendente={setVisualPendente} pode={p.estado === 'aberta' || p.estado === 'barrado'} mudou={mudou} />
        {/* onda 18f (P1-4): à vista só a frase; o caminho da cópia fica no detalhe técnico */}
        <p className="k-meta">A mudança é feita numa cópia separada do app: a conversa, em “Escreve com aprovação”, grava lá com cartão, e o app que você usa não é tocado.</p>
        {p.estado === 'barrado' && <div role="alert" data-bloqueio className="px-3 py-2 rounded-k-md border border-koema-danger/40 bg-koema-danger/10 text-k-sm text-koema-text">
            <p className="font-semibold">Bloqueada: a cópia tocou em caminho de guarda.</p>
            <p>Estes caminhos só o dono muda, fora do app; nenhum cartão libera. Desfaça a mudança neles na cópia e registre de novo.</p>
            <ul className="mt-1">{p.tocados.map((t) => <li key={t.caminho} className="break-all"><span className="font-mono">{t.caminho}</span> · {t.motivo}</li>)}</ul></div>}
        {(p.estado === 'aberta' || p.estado === 'barrado') && <form data-registrar className="grid gap-2.5" onSubmit={(e) => { e.preventDefault(); void registra(); }}>
            <Campo rotulo="O que muda (uma frase por linha, até 10)"><textarea aria-label="O que muda" rows={2} required className={`${campo} mt-1`} value={oQue} onChange={(e) => setOQue(e.target.value)} /></Campo>
            <Campo rotulo="Testes da cópia a executar (um por linha, teste/<nome>_teste.mjs)" dica="O app executa estes arquivos da CÓPIA, depois de mostrar o texto exato. O resultado é o que o servidor mediu, não o que alguém declarou."><textarea aria-label="Testes a executar" rows={2} spellCheck={false} className={`${campo} mt-1 font-mono`} value={testes} onChange={(e) => setTestes(e.target.value)} /></Campo>
            {!linhas(testes).length && <Campo rotulo="Sem teste: por quê"><input aria-label="Por que não há teste" maxLength={400} className={`${campo} mt-1`} value={sem} onChange={(e) => setSem(e.target.value)} /></Campo>}
            <div className="flex justify-end"><button type="submit" className="k-btn k-btn-sm k-btn-primary" disabled={ocupado || !linhas(oQue).length || (!linhas(testes).length && sem.trim().length < 10)}>{ocupado ? 'Registrando (os testes podem levar minutos)…' : 'Registrar o pacote'}</button></div>
        </form>}
        {pk && <div data-pacote className="space-y-1.5 text-k-sm">
            <p className="text-koema-text"><span className="k-meta">O quê · </span>{pk.o_que_muda.join(' · ')}</p>
            <p className="text-koema-text break-words"><span className="k-meta">Por quê · </span>{pk.por_que}</p>
            {/* onda 18f (P1-4): à vista, frases simples; nome de arquivo, comando de teste, pasta e cópia de segurança só no detalhe técnico */}
            <p className="text-koema-text"><span className="k-meta">Arquivos · </span>{plural(pk.arquivos.length, 'arquivo muda', 'arquivos mudam')} ({plural(pk.arquivos.reduce((t, a) => t + a.linhas[0], 0), 'linha nova', 'linhas novas')}, {plural(pk.arquivos.reduce((t, a) => t + a.linhas[1], 0), 'tirada', 'tiradas')})</p>
            <div data-testes>{pk.testes.length ? (() => { const ok = pk.testes.filter((t) => t.ok).length; return <p className={ok === pk.testes.length ? 'text-koema-text' : 'text-koema-danger font-medium'}><span className="k-meta">Testes · </span>{ok === pk.testes.length ? `todos passaram (${plural(pk.testes.length, 'conjunto conferido', 'conjuntos conferidos')} pelo próprio app)` : `${pk.testes.length - ok} de ${pk.testes.length} NÃO PASSARAM`}</p>; })() : <p className="text-koema-warn">Sem teste: {pk.sem_teste}</p>}</div>
            <p className="text-koema-text break-words"><span className="k-meta">Como desfazer · </span>antes de aplicar, o app guarda uma cópia dos arquivos de hoje; o passo “Voltar atrás” devolve tudo como era.</p>
            <Detalhe rotulo="Detalhe técnico"><div data-tecnico-proposta className="space-y-1.5 k-meta">
                <p className="break-all">Cópia: {casa(p.copia)}</p>
                <ul>{pk.arquivos.map((a) => <li key={a.caminho} className="break-all"><span className="font-mono">{a.caminho}</span> {a.tipo} · +{a.linhas[0]} −{a.linhas[1]}</li>)}</ul>
                <ul>{pk.testes.map((t) => <li key={t.comando}><span className="font-mono break-all">{t.comando}</span>: {t.passou} de {t.total}{t.ok ? '' : ' · NÃO PASSOU'}</li>)}</ul>
                <p className="break-words">{pk.desfazer}</p>
            </div></Detalhe>
            {p.diferenca && <Detalhe rotulo="Ver a diferença"><pre data-diferenca className="k-term px-3 py-2 max-h-[320px] overflow-auto whitespace-pre-wrap break-words">{p.diferenca}</pre></Detalhe>}
        </div>}
        {p.estado === 'proposto' && <div className="flex flex-wrap justify-end gap-2"><button className="k-btn k-btn-sm k-btn-danger" onClick={() => void decide('recusar')}>Recusar…</button><button className="k-btn k-btn-sm k-btn-primary" disabled={visualPendente} title={visualPendente ? 'Conclua a prévia visual desta construção antes de aprovar' : undefined} onClick={() => void decide('aprovar')}>Aprovar…</button></div>}
        {p.estado === 'recusado' && <p className="text-k-sm text-koema-muted">Recusada{p.motivo ? `: ${p.motivo}` : ''}. Não reabre; para tentar de novo, abra outra proposta.</p>}
        {p.estado === 'aprovado' && <div data-comando className="space-y-2">
            <p className="text-k-sm text-koema-text"><b className="font-semibold">Aprovada. Nada foi publicado.</b> O app não aplica nem publica: o comando abaixo é texto para você rodar no seu terminal. Testes, build e publicação depois dele são passos seus.</p>
            {p.comando?.invalido ? <p role="alert" className="text-k-sm text-koema-warn">{p.comando.invalido}</p> : <>
                {([['aplicar', 'Aplicar na fonte'], ['voltar', 'Voltar atrás']] as const).map(([k, nome]) => p.comando?.[k] && <div key={k}>
                    <p className="flex items-center gap-2 k-meta">{nome}<button className="k-btn k-btn-sm k-btn-ghost" onClick={() => void copia(p.comando![k]!)}>Copiar</button></p>
                    <pre data-comando-texto={k} className="k-term px-3 py-2 overflow-auto whitespace-pre-wrap break-all">{p.comando[k]}</pre></div>)}</>}
        </div>}
    </div>;
}

function Propostas() {
    const r = useRota<{ propostas: Resumo[]; abertas: number; fonte: string; publicar: string }>('melhorias/propostas'), prot = useRota<{ protegidos: string[]; nota: string }>('melhorias/protegidos');
    const [aberta, setAberta] = useState<string | null>(null), [novo, setNovo] = useState(false), [titulo, setTitulo] = useState(''), [porque, setPorque] = useState('');
    const abre = async () => {
        try { const d = await doisTempos<{ feito: string; id: string }>('melhorias/proposta/abrir', { titulo: titulo.trim(), por_que: porque.trim() }, pergunta('Abrir uma cópia isolada do app?', 'Abrir a cópia')); if (d) { avisa(`${d.feito}.`); setNovo(false); setTitulo(''); setPorque(''); r.denovo(); setAberta(d.id); } }
        catch (e) { falha(e); }
    };
    if (!r.dado) return r.erro ? <Vazio erro titulo="Não deu para ler as propostas" sub="Em instância só de verificação esta área fica desligada." /> : <p className="k-meta">Lendo as propostas…</p>;
    const lista = [...r.dado.propostas].sort((a, b) => Number(b.estado === 'proposto') - Number(a.estado === 'proposto') || a.criado_em - b.criado_em);
    return <div data-propostas>
        <p className="text-k-sm text-koema-text mb-3">Na conversa, peça “melhore a busca no app”. A Koema abre uma proposta e constrói em uma cópia. Acompanhe aqui a construção, os testes e a diferença. A publicação continua com o dono.</p>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 mb-2">
            <p className="min-w-0 flex-1 basis-[260px] text-k-sm text-koema-muted">Uma proposta é uma cópia isolada do app onde a mudança é feita e testada. Você vê o pacote e decide. <b className="font-semibold text-koema-text">Aprovar não publica</b>: só mostra o comando que você roda.</p>
            <button className={`k-btn k-btn-sm ${novo ? '' : 'k-btn-primary'}`} aria-expanded={novo} onClick={() => setNovo(!novo)}>Abrir proposta</button>
        </div>
        {novo && <form data-nova-proposta className="k-card px-4 py-3 mb-3 grid gap-2.5" onSubmit={(e) => { e.preventDefault(); void abre(); }}>
            <Campo rotulo="Título"><input aria-label="Título da proposta" required minLength={3} maxLength={120} className={`${campo} mt-1`} value={titulo} onChange={(e) => setTitulo(e.target.value)} /></Campo>
            <Campo rotulo="Por quê"><textarea aria-label="Por que mudar" required minLength={3} maxLength={600} rows={2} className={`${campo} mt-1`} value={porque} onChange={(e) => setPorque(e.target.value)} /></Campo>
            <div className="flex justify-end gap-2"><button type="button" className="k-btn k-btn-sm" onClick={() => setNovo(false)}>Cancelar</button><button type="submit" className="k-btn k-btn-sm k-btn-primary">Conferir e abrir a cópia</button></div>
        </form>}
        {!lista.length ? <Vazio titulo="Nenhuma proposta" sub="Abra uma para mudar o app numa cópia, com teste e com volta." /> : <ul>{lista.map((p) => { const [rot, tom] = ESTADO[p.estado] ?? [p.estado, 'neutro']; return <li key={p.id} data-proposta={p.id} className="k-rowline py-3">
            <button className="w-full text-left" aria-expanded={aberta === p.id} onClick={() => setAberta(aberta === p.id ? null : p.id)}>
                <span className="flex flex-wrap items-center gap-x-2"><span className="font-medium text-koema-text break-words">{p.titulo}</span><Chip tom={tom}>{rot}</Chip><span className="k-meta">{ha(p.criado_em)}</span></span>
                <span className="block text-k-sm text-koema-muted break-words">{p.por_que}</span>
                {p.pacote && <span className="k-meta block">{plural(p.pacote.arquivos, 'arquivo', 'arquivos')} · +{p.pacote.mais} −{p.pacote.menos} · {p.pacote.testes.length ? `testes ${p.pacote.testes.reduce((s, t) => s + t.passou, 0)} de ${p.pacote.testes.reduce((s, t) => s + t.total, 0)}${p.pacote.testes.every((t) => t.ok) ? '' : ' (há teste que não passou)'}` : 'sem teste'}</span>}
            </button>
            {aberta === p.id && <Proposta id={p.id} mudou={r.denovo} />}
        </li>; })}</ul>}
        <Detalhe rotulo="O que nunca entra em proposta (caminhos de guarda)" className="mt-3"><p className="k-meta">{prot.dado?.nota}</p><ul data-protegidos className="font-mono text-k-xs text-koema-muted columns-1 sm:columns-2">{(prot.dado?.protegidos ?? []).map((c) => <li key={c} className="break-all">{c}</li>)}</ul></Detalhe>
        <p className="k-meta mt-2">Publicar {r.dado.publicar}.</p>
    </div>;
}

export default function Melhorias() {
    const [aba, setAba] = useState<'registro' | 'propostas'>(() => (window.location.hash.endsWith('/propostas') ? 'propostas' : 'registro'));
    return <div data-melhorias>
        <div role="tablist" aria-label="Auto-melhoria" className="inline-flex p-0.5 mb-3 rounded-k-md bg-koema-line/[0.07] select-none">
            {([['registro', 'O que melhorei em mim'], ['propostas', 'Propostas']] as const).map(([id, nome]) => <button key={id} role="tab" aria-selected={aba === id} onClick={() => setAba(id)} className={`min-h-[30px] px-3 text-k-sm rounded-k-sm ${aba === id ? 'bg-koema-surface text-koema-text font-medium shadow-k1' : 'text-koema-muted hover:text-koema-text'}`}>{nome}</button>)}
        </div>
        {aba === 'registro' ? <Registro /> : <Propostas />}
    </div>;
}
