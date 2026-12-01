import { useCallback, useEffect, useId, useRef, useState } from 'react';
import ExportarSrt from './ReunioesSrt';
import type { ReactNode } from 'react';
import { ArrowLeft, ChevronDown, FileText, RefreshCw, Search, Mic, Play, Pencil, X } from 'lucide-react';
import Presenca from './koema/Presenca';
import { estadoReuniao } from './koema/estado';
import { pega, manda, naUrl, useRota } from './api';
import { agrupaReunioes, aplicaNome, armazenamentoChecklist, assunto, chaveChecklist, dataHora, diaDaSemana, duracao, ehLocal, falasDe, horaCurta, organizaResumo, semResponsavelPrazo } from './ReunioesLogica';
import type { ReuniaoDetalhe, ReuniaoItem } from './ReunioesLogica';
import ReunioesResumo from './ReunioesResumo';
import NotasVoz, { CriarNotaDaReuniao } from './NotasVoz';
import RecorteReuniao from './RecorteReuniao';
import { ReunioesAdicionar, ReunioesGravar, ReunioesImportarTexto, useMotorVoz } from './ReunioesEntrada';
import { ReunioesAutoAviso, ReunioesAutoConfig, useEnviarJanelas } from './ReunioesAuto';
import type { AutoEstado } from './ReunioesAuto';
import ReunioesAgenda from './ReunioesAgenda';
import './Reunioes.css';

function DobraReuniao({ titulo, children }: { titulo: string; children: ReactNode }) {
    const [aberta, setAberta] = useState(false);
    const id = useId();
    return <section className="reuniao-dobra"><h2><button type="button" aria-expanded={aberta} aria-controls={id} onClick={() => setAberta(!aberta)}>
        <ChevronDown size={16} aria-hidden="true" className={aberta ? 'reuniao-seta aberta' : 'reuniao-seta'} />{titulo}
    </button></h2><div id={id} hidden={!aberta} className="reuniao-dobra-conteudo">{aberta && children}</div></section>;
}

function Checklist({ pasta, tipo, itens }: { pasta: string; tipo: string; itens: { texto: string; dono: string | null; prazo: string | null }[] }) {
    // onda 18c (P2-13): a marcação é guardada no app (servidor). O que estava só neste navegador sobe uma vez e sai daqui.
    const storage = armazenamentoChecklist(pasta, tipo);
    const [marcados, setMarcados] = useState<Record<string, boolean>>({});
    const [erro, setErro] = useState('');
    useEffect(() => {
        let fim = false;
        pega<{ marcas: Record<string, boolean> }>(`reunioes/marcas?lista=${encodeURIComponent(storage)}`).then(async (d) => {
            let local: Record<string, boolean> = {};
            try { const x = JSON.parse(localStorage.getItem(storage) || '{}'); if (x && typeof x === 'object' && !Array.isArray(x)) local = Object.fromEntries(Object.entries(x).filter(([, v]) => v === true)) as Record<string, boolean>; } catch { /* sem armazenamento local: nada a trazer */ }
            const faltam = Object.keys(local).filter((k) => !d.marcas[k]);
            let marcas = d.marcas;
            if (faltam.length) { const r = await manda<{ marcas: Record<string, boolean> }>('reunioes/marcar', { lista: storage, itens: Object.fromEntries(faltam.map((k) => [k, true])) }); marcas = r.marcas; }
            try { localStorage.removeItem(storage); } catch { /* idem */ }
            if (!fim) { setMarcados(marcas); setErro(''); }
        }).catch(() => { if (!fim) setErro('Não consegui ler as marcações guardadas no app. Tente de novo em instantes.'); });
        return () => { fim = true; };
    }, [storage]);
    function alterna(chave: string) {
        const marcado = !marcados[chave];
        setMarcados({ ...marcados, [chave]: marcado });
        manda<{ marcas: Record<string, boolean> }>('reunioes/marcar', { lista: storage, chave, marcado }).then((r) => { setMarcados(r.marcas); setErro(''); },
            () => { setMarcados(marcados); setErro('Não foi possível guardar a marcação no app. Tente novamente.'); });
    }
    return <section className="reuniao-secao" aria-label={tipo}><h2>{tipo}</h2>{itens.length ? <ul className="reuniao-checklist">{itens.map((item, i) => {
        const chave = chaveChecklist(pasta, tipo, item.texto, itens.slice(0, i).filter(a => a.texto === item.texto).length);
        return <li key={chave}><label className="reuniao-check"><input type="checkbox" checked={marcados[chave] === true} onChange={() => alterna(chave)} />
            <span><span className={marcados[chave] === true ? 'reuniao-concluida' : ''}>{semResponsavelPrazo(item.texto)}</span>
                <span className="reuniao-responsabilidade"><span>Responsável: {item.dono || 'não informado'}</span><span>Prazo: {item.prazo || 'não informado'}</span></span>
            </span></label></li>;
    })}</ul> : <p className="reuniao-meta">{tipo === 'Decisões' ? 'Nenhuma decisão identificada no resumo.' : 'Nenhuma ação identificada no resumo.'}</p>}
        {erro && <p role="alert">{erro}</p>}</section>;
}

export default function Reunioes() {
    const [lista, setLista] = useState<ReuniaoItem[]>([]);
    const [carregando, setCarregando] = useState(true);
    const [erro, setErro] = useState('');
    const [selecionada, setSelecionada] = useState<string | null>(null);
    const [detalhe, setDetalhe] = useState<ReuniaoDetalhe | null>(null);
    const [erroDetalhe, setErroDetalhe] = useState('');
    const [tentativa, setTentativa] = useState(0);
    const [busca, setBusca] = useState('');
    const [resumoAberto, setResumoAberto] = useState(true);
    const resumoId = useId();
    const [modo, setModo] = useState<'assunto' | 'semana'>('assunto');
    const [textos, setTextos] = useState<Record<string, string>>({});
    const [nomes, setNomes] = useState<Record<string, string>>({});
    const [salvando, setSalvando] = useState('');
    const [aviso, setAviso] = useState('');
    const [erroNome, setErroNome] = useState('');
    const pagina = useRef<HTMLElement>(null);
    const avisoRef = useRef<HTMLParagraphElement>(null);
    const detalheCarregado = !!detalhe;
    const participantesLista = useRef<string[]>([]);
    participantesLista.current = lista.find(r => r.pasta === selecionada)?.participantes || [];
    const botoes = useRef(new Map<string, HTMLButtonElement>());
    const ultima = useRef<string | null>(null);
    const confirmados = useRef<Record<string, Record<string, string>>>({});
    const ativa = useRef(selecionada); ativa.current = selecionada;
    // Onda 30r (D619): Adicionar/Gravar; busca no texto da transcrição (servidor); título editável e cancelar importação
    // valem só para reuniões adicionadas pelo app (`ehLocal`) — as de sempre continuam só leitura, como já eram.
    const voz = useMotorVoz();
    // Onda 33r (itens 2/3): modo automático — estado lido do servidor (a gravação de verdade é toda lá); a tela só
    // manda os nomes das janelas abertas (sinal (b)) e mostra a faixa/configuração.
    const auto = useRota<AutoEstado>('reunioes/auto/estado', 3000);
    useEnviarJanelas((auto.dado?.config.modo ?? 'desligado') !== 'desligado');
    const [buscaPastas, setBuscaPastas] = useState<Set<string> | null>(null);
    const [editandoTitulo, setEditandoTitulo] = useState(false);
    const [tituloEdicao, setTituloEdicao] = useState('');
    const [salvandoTitulo, setSalvandoTitulo] = useState(false);
    const [cancelando, setCancelando] = useState(false);
    const [resumindo, setResumindo] = useState(false);
    const [erroResumo, setErroResumo] = useState('');
    useEffect(() => {
        const termo = busca.trim(); if (!termo) { setBuscaPastas(null); return; }
        let fim = false;
        const t = setTimeout(() => { pega<{ pastas: string[] }>(`reunioes/buscar?q=${encodeURIComponent(termo)}`).then((d) => { if (!fim) setBuscaPastas(new Set(d.pastas)); }).catch(() => { if (!fim) setBuscaPastas(null); }); }, 300);
        return () => { fim = true; clearTimeout(t); };
    }, [busca]);
    // A importação/gravação continua "Transcrevendo…" em segundo plano: a página aberta se atualiza sozinha até terminar
    // (sem o "Abrindo reunião…" do efeito de cima — aqui só troca o conteúdo quando o resultado realmente chega).
    useEffect(() => {
        if (!selecionada || !detalhe?.transcrevendo) return;
        let fim = false;
        const t = setInterval(() => {
            pega<ReuniaoDetalhe>(`reunioes/detalhe?p=${encodeURIComponent(selecionada)}`).then((d) => { if (!fim && ativa.current === selecionada) setDetalhe(d); }).catch(() => {});
        }, 4000);
        return () => { fim = true; clearInterval(t); };
    }, [selecionada, detalhe?.transcrevendo]);
    const refresh = useCallback(async (silencioso = false) => {
        if (!silencioso) setCarregando(true);
        try { setLista(await pega<ReuniaoItem[]>('reunioes/lista')); setErro(''); }
        catch { setErro('Não consegui consultar as reuniões. Tente atualizar.'); }
        finally { setCarregando(false); }
    }, []);
    useEffect(() => { void refresh(); const t = setInterval(() => { void refresh(true); }, 30000); return () => clearInterval(t); }, [refresh]);
    useEffect(() => {
        if (!selecionada) return;
        let cancelado = false;
        setDetalhe(null); setErroDetalhe(''); setAviso(''); setErroNome(''); setNomes({}); setResumoAberto(true); setEditandoTitulo(false); setErroResumo('');
        pega<ReuniaoDetalhe>(`reunioes/detalhe?p=${encodeURIComponent(selecionada)}`).then(d => {
            if (cancelado) return;
            for (const [chave, nome] of Object.entries(confirmados.current[d.pasta] || {})) d = aplicaNome(d, chave, nome, participantesLista.current);
            setDetalhe(d); setTextos(t => ({ ...t, [d.pasta]: [d.resumo, ...d.falas.map(f => f.txt)].join(' ') }));
        }).catch(() => { if (!cancelado) setErroDetalhe('Não consegui abrir esta reunião. Tente consultar novamente.'); });
        return () => { cancelado = true; };
    }, [selecionada, tentativa]);
    useEffect(() => {
        if (selecionada) { pagina.current?.focus({ preventScroll: true }); pagina.current?.scrollIntoView({ block: 'start' }); }
        else if (ultima.current) botoes.current.get(ultima.current)?.focus();
    }, [selecionada, detalheCarregado]);
    useEffect(() => { if (aviso) avisoRef.current?.focus(); }, [aviso]);
    function abrir(pasta: string) { ultima.current = pasta; setSelecionada(pasta); }
    function fechar() { setSelecionada(null); setDetalhe(null); }
    // Entrou pelo arquivo ou pela gravação: a lista já tem a reunião nova e a tela abre direto nela (transcrevendo).
    function criada(pasta: string) { void refresh(true); abrir(pasta); }
    async function renomearTitulo() {
        if (!detalhe || salvandoTitulo || !tituloEdicao.trim()) return;
        const pasta = detalhe.pasta, titulo = tituloEdicao.trim();
        setSalvandoTitulo(true);
        try { await manda('reunioes/renomear', { p: pasta, titulo }); if (ativa.current === pasta) { setDetalhe((d) => d?.pasta === pasta ? { ...d, meta: { ...d.meta, titulo } } : d); setEditandoTitulo(false); } void refresh(true); }
        catch { if (ativa.current === pasta) setErroNome('Não consegui salvar o título. Tente de novo.'); }
        finally { setSalvandoTitulo(false); }
    }
    async function cancelarImportacao() {
        if (!detalhe || cancelando) return;
        setCancelando(true);
        try { await manda('reunioes/cancelar', { p: detalhe.pasta }); fechar(); void refresh(true); }
        catch { setErroDetalhe('Não consegui cancelar; a transcrição continua.'); }
        finally { setCancelando(false); }
    }
    async function resumirReuniao() {
        if (!detalhe || resumindo) return;
        const pasta = detalhe.pasta;
        setResumindo(true); setErroResumo('');
        try {
            const r = await manda<{ resumo: string }>('reunioes/resumir', { p: pasta });
            if (ativa.current === pasta) setDetalhe((d) => d?.pasta === pasta ? { ...d, resumo: r.resumo } : d);
        } catch (e) { if (ativa.current === pasta) setErroResumo(e instanceof Error ? e.message : 'não consegui resumir'); }
        finally { setResumindo(false); }
    }
    async function nomear(chave: string) {
        if (!detalhe || salvando || !nomes[chave]?.trim()) return;
        const pasta = detalhe.pasta, nome = nomes[chave].trim();
        setSalvando(chave); setErroNome(''); setAviso('');
        try {
            await manda('reunioes/nomear', { p: pasta, chave, nome });
            confirmados.current[pasta] = { ...confirmados.current[pasta], [chave]: nome };
            if (ativa.current === pasta) {
                setDetalhe(d => d?.pasta === pasta ? aplicaNome(d, chave, nome, participantesLista.current) : d);
                setAviso(`Nome salvo: ${nome}. Com amostra de voz disponível, o serviço aprende a reconhecer nas próximas reuniões.`);
            }
            void refresh(true);
        } catch { if (ativa.current === pasta) setErroNome('Não consegui salvar o nome. Tente novamente.'); }
        finally { setSalvando(''); }
    }
    const grupos = agrupaReunioes(lista, modo, busca, textos, buscaPastas);
    const resumo = organizaResumo(detalhe?.resumo || '');
    const atual = lista.find(r => r.pasta === selecionada);
    const gravando = lista.find(r => r.gravando);
    const meta = { ...atual, ...detalhe?.meta };
    const tema = meta.assunto || assunto([meta.titulo, detalhe?.resumo].join(' '));

    return <div className="reunioes">
        {/* D676: gravação automática precisa transcrever para ter alguma utilidade — sem motor de voz, fica FORA
            (ausente, não só desabilitada) até existir um motor instalável para o time. */}
        {voz.disponivel && auto.dado && <ReunioesAutoAviso e={auto.dado} onAbrirReuniao={(p) => { void refresh(true); abrir(p); }} />}
        {!selecionada ? <>
            <header className="reunioes-cabecalho"><div><h1>Reuniões</h1><p className="reuniao-meta">{carregando && !lista.length ? 'Consultando gravações…' : `${lista.length} gravações · assuntos organizados automaticamente`}</p></div>
                <div className="reunioes-utilidades"><Presenca estado={estadoReuniao(lista.find(r => r.transcrevendo), !!erro)} legenda /><button type="button" className="reuniao-icone" disabled={carregando} aria-label="Atualizar" onClick={() => void refresh()}><RefreshCw size={18} aria-hidden="true" /></button></div>
            </header>
            <div className="reuniao-entrada-linha"><ReunioesAdicionar voz={voz} onCriada={criada} /><ReunioesGravar voz={voz} onCriada={criada} /><ReunioesImportarTexto onCriada={criada} /></div>
            {voz.disponivel && auto.dado && <ReunioesAutoConfig config={auto.dado.config} microfoneLigado={voz.microfoneLigado} onMudou={auto.denovo} />}
            {/* R1 (D781): agenda com "Gravar sozinho" por reunião ou série, desligado por padrão; precisa do motor de voz e do microfone ligado */}
            <ReunioesAgenda podeGravar={voz.disponivel && voz.microfoneLigado} motivo={!voz.disponivel ? (voz.motivo || 'sem motor de voz local: gravar sozinho fica desligado') : null} />
            {gravando && <p className="reuniao-gravando" role="status"><Mic size={16} aria-hidden="true" /><span><b>Gravando agora:</b> {gravando.titulo || gravando.pasta}</span></p>}
            <div className="reunioes-filtros"><label className="reunioes-busca"><span>Buscar nas reuniões</span><span className="reunioes-campo"><Search size={17} aria-hidden="true" /><input type="search" name="busca-reunioes" autoComplete="off" placeholder="Título, assunto ou participante…" value={busca} onChange={e => setBusca(e.target.value)} /></span></label>
                <label className="reunioes-agrupar">Agrupar por<select value={modo} onChange={e => setModo(e.target.value as 'assunto' | 'semana')}><option value="assunto">Assunto</option><option value="semana">Semana</option></select></label></div>
            <NotasVoz />
            {erro && <div className="reuniao-vazio" role="alert"><h2>Não consegui consultar as reuniões</h2><p>A ponte não conseguiu consultar o serviço local de reuniões.{lista.length > 0 && ' A lista abaixo é da última consulta.'}</p><button className="k-btn" onClick={() => void refresh()}>Tentar novamente</button></div>}
            {carregando && !lista.length ? <p role="status" className="reuniao-vazio">Carregando reuniões…</p> : !grupos.length && !erro ? <div className="reuniao-vazio"><FileText size={24} aria-hidden="true" /><h2>{lista.length ? 'Nenhuma reunião encontrada' : 'Nenhuma reunião ainda'}</h2><p>{busca.trim() ? 'Tente outro título, assunto ou participante.' : lista.length ? 'As gravações aparecem aqui assim que chegam a este computador.' : 'Adicione a primeira reunião: escolha um arquivo de áudio/vídeo ou grave agora, acima.'}</p></div> : grupos.map(g => <section className="reunioes-grupo" key={g.titulo}><h2>{g.titulo}<span>{g.itens.length}</span></h2><ul>{g.itens.map(r => <li key={r.pasta}>
                <button className="reunioes-linha" ref={el => { if (el) botoes.current.set(r.pasta, el); else botoes.current.delete(r.pasta); }} onClick={() => abrir(r.pasta)}>
                    {r.gravando ? <Mic size={18} aria-hidden="true" /> : r.audio ? <Play size={18} aria-hidden="true" /> : <FileText size={18} aria-hidden="true" />}
                    <span className="reunioes-linha-conteudo"><span className="reunioes-linha-titulo">{r.titulo || r.pasta}</span><span className="reuniao-meta">{modo === 'semana' ? diaDaSemana(r.inicio) : dataHora(r.inicio)} · {duracao(r.inicio, r.fim)}{r.participantes?.length ? ` · ${r.participantes.length} pessoa${r.participantes.length === 1 ? '' : 's'}` : ''}</span>{/* onda 18e (P2-14): a linha já traz a data inteira; "Semana de…" repetia a mesma data */}
                    {(r.pendentes > 0 || r.transcrevendo) && <span className="reuniao-meta">{r.transcrevendo ? 'Transcrevendo…' : `${r.pendentes} voz${r.pendentes === 1 ? '' : 'es'} para identificar`}</span>}</span>
                </button></li>)}</ul></section>)}
        </> : <article ref={pagina} tabIndex={-1} aria-label="Página da reunião" className="reuniao-pagina" onKeyDown={e => { if (e.key === 'Escape') fechar(); }}>
            <nav className="reuniao-navegacao" aria-label="Navegação da reunião"><button onClick={fechar} aria-label="Fechar reunião"><ArrowLeft size={16} aria-hidden="true" />Todas as reuniões</button><Presenca estado={estadoReuniao(detalhe, !!erroDetalhe)} /></nav>
            {!detalhe ? erroDetalhe ? <div className="reuniao-vazio" role="alert"><h1>Não consegui abrir esta reunião</h1><p>A lista continua disponível.</p><button className="k-btn" onClick={() => setTentativa(t => t + 1)}>Tentar novamente</button></div> : <p className="reuniao-vazio" role="status">Abrindo reunião…</p> : <>
                <header className="reuniao-titulo">{editandoTitulo ? <form className="reuniao-titulo-editar" onSubmit={e => { e.preventDefault(); void renomearTitulo(); }}>
                    <label><span className="sr-only">Título da reunião</span><input autoFocus maxLength={150} value={tituloEdicao} onChange={e => setTituloEdicao(e.target.value)} /></label>
                    <button className="k-btn" disabled={salvandoTitulo || !tituloEdicao.trim()}>{salvandoTitulo ? 'Salvando…' : 'Salvar'}</button>
                    <button type="button" className="reuniao-icone" aria-label="Cancelar edição do título" onClick={() => setEditandoTitulo(false)}><X size={16} aria-hidden="true" /></button>
                </form> : <h1>{meta.titulo || detalhe.pasta}{ehLocal(detalhe.pasta) && <button type="button" className="reuniao-icone reuniao-titulo-editar-botao" aria-label="Editar título" onClick={() => { setTituloEdicao(meta.titulo || ''); setEditandoTitulo(true); }}><Pencil size={15} aria-hidden="true" /></button>}</h1>}
                </header>
                <dl className="reuniao-propriedades"><div><dt>Data</dt><dd>{dataHora(meta.inicio)}</dd></div><div><dt>Duração</dt><dd>{duracao(meta.inicio, meta.fim)}</dd></div><div><dt>Participantes</dt><dd className="reuniao-chips">{meta.participantes?.length ? meta.participantes.map((p, i) => <span className="reuniao-chip" key={`${p}-${i}`}>{p}</span>) : 'Participantes não informados'}</dd></div><div><dt>Assunto</dt><dd>{tema}</dd></div></dl>
                {detalhe.gravando && <p className="reuniao-gravando" role="status"><Mic size={16} aria-hidden="true" />Gravando agora</p>}
                {detalhe.transcrevendo && <p className="reuniao-meta reuniao-transcrevendo" role="status">Transcrevendo o áudio… <button type="button" className="reuniao-entrada-descartar" disabled={cancelando} onClick={() => void cancelarImportacao()}>{cancelando ? 'Cancelando…' : 'Cancelar'}</button></p>}
                {detalhe.erro && <p className="reuniao-erro" role="alert">Não consegui transcrever esta reunião: {detalhe.erro}</p>}
                {/* P2-17: resumo começa por Decisões/Riscos (ações logo após). Nomeação de falante visível como cartão destacado. */}
                <Checklist key={`${detalhe.pasta}-decisoes`} pasta={detalhe.pasta} tipo="Decisões" itens={resumo.decisoes} />
                <Checklist key={`${detalhe.pasta}-acoes`} pasta={detalhe.pasta} tipo="Ações" itens={resumo.acoes} />
                {/* onda 18d (P2-10): as marcações moram no servidor do app desde a 18c; uma frase só, logo abaixo das listas */}
                {(resumo.decisoes.length > 0 || resumo.acoes.length > 0) && <p className="reuniao-meta reuniao-local">Marcações guardadas pelo app neste computador: valem em qualquer janela.</p>}
                <section className="reuniao-secao reuniao-resumo" aria-label="Resumo por tópicos"><h2><button className="reuniao-resumo-alterna" aria-expanded={resumoAberto} aria-controls={resumoId} onClick={() => setResumoAberto(!resumoAberto)}>Resumo<ChevronDown size={16} aria-hidden="true" className={resumoAberto ? 'reuniao-seta aberta' : 'reuniao-seta'} /></button></h2><div id={resumoId} hidden={!resumoAberto}><p className="reuniao-meta">Tópicos organizados a partir das notas.</p>{resumo.topicos.length ? resumo.topicos.map(t => <section className="reuniao-topico" key={t.titulo}><h3>{t.titulo}</h3><ul>{t.itens.map((texto, i) => <li key={i}>{texto}</li>)}</ul></section>) : <>
                    <p className="reuniao-meta">{detalhe.resumo ? 'As notas disponíveis estão em decisões e ações.' : 'Sem resumo ainda.'}</p>
                    {/* onda 32r (item 2): Resumir pela mesma regra de "quem responde" do resto do app (local pronto, senão
                        assinatura conectada); reunião confidencial nunca sobe pra assinatura — a trava já existe do lado do
                        servidor e o motivo que ela manda volta aqui do jeito que veio, sem reescrever. */}
                    {!detalhe.resumo && !detalhe.transcrevendo && detalhe.falas.length > 0 && <>
                        <button type="button" className="k-btn" disabled={resumindo} onClick={() => void resumirReuniao()}>{resumindo ? 'Resumindo…' : 'Resumir'}</button>
                        {erroResumo && <p className="reuniao-meta" role="alert">{erroResumo}</p>}
                    </>}
                </>}</div></section>
                <div className="reuniao-fontes"><DobraReuniao titulo={`Transcrição (${detalhe.falas.length} ${detalhe.falas.length === 1 ? 'fala' : 'falas'})`}>{!detalhe.falas.length ? <p className="reuniao-meta">Sem transcrição.</p> : <ol className="reuniao-transcricao">{detalhe.falas.map((f, i) => <li key={i}><div className="reuniao-falante"><strong>{f.quem}</strong><time>{horaCurta(f.hora)}</time></div><p>{f.txt}</p></li>)}</ol>}
                    {ehLocal(detalhe.pasta) && !detalhe.gravando && !detalhe.transcrevendo &&
                        <ExportarSrt key={detalhe.pasta} pasta={detalhe.pasta} />}
                    </DobraReuniao>
                    {detalhe.audio && !detalhe.gravando && <DobraReuniao titulo="Áudio"><RecorteReuniao key={detalhe.pasta} renderAudio={controles => <audio controls preload="metadata" aria-label="Áudio da reunião" src={naUrl(`/api/k/reunioes/audio?p=${encodeURIComponent(detalhe.pasta)}`)} {...controles}>Seu navegador não suporta áudio.</audio>} /></DobraReuniao>}
                    {/* P2-17: nomeação visível como cartão destacado, sem fixture. */}
                    {detalhe.pendentes.length > 0 && <section className="reuniao-secao reuniao-nomeacao" aria-label="Identificar falantes"><h2>Quem está falando?</h2><p className="reuniao-meta">Confirme os nomes para melhorar a transcrição futura.</p><ul className="reuniao-vozes">{detalhe.pendentes.map(v => <li key={v.chave} className="k-card p-4 mb-3 border border-koema-line/15">
                        <div className="flex items-baseline justify-between gap-2 mb-2"><strong className="text-koema-text font-semibold">{v.chave}</strong><span className="reuniao-meta">{falasDe(detalhe, v)}</span></div>
                        <form onSubmit={e => { e.preventDefault(); void nomear(v.chave); }} className="flex flex-col sm:flex-row gap-2 items-start sm:items-end">
                            <label className="flex-1 min-w-0"><span className="sr-only">Nome de {v.chave}</span><input required maxLength={80} name={`nome-${v.chave}`} autoComplete="off" list="reunioes-nomes-conhecidos" placeholder="Digite o nome…" className="w-full px-3 py-2 rounded-k-sm border border-koema-line/20 bg-transparent text-koema-text placeholder:text-koema-faint focus:border-koema-accent outline-none" value={nomes[v.chave] || ''} onChange={e => setNomes(n => ({ ...n, [v.chave]: e.target.value }))} /></label>
                            <button className="k-btn shrink-0" disabled={!!salvando || !nomes[v.chave]?.trim()}>{salvando === v.chave ? 'Salvando…' : 'Confirmar'}</button>
                        </form>
                        {detalhe.sugestoes.length > 0 && <div className="mt-2 flex flex-wrap gap-1.5">{detalhe.sugestoes.slice(0, 5).map(s => <button type="button" key={s} onClick={() => setNomes(n => ({ ...n, [v.chave]: s }))} className="text-k-xs px-2 py-0.5 rounded-full border border-koema-line/15 text-koema-muted hover:bg-koema-accent/10 hover:text-koema-accent transition-colors">{s}</button>)}</div>}
                    </li>)}</ul><datalist id="reunioes-nomes-conhecidos">{detalhe.sugestoes.map(n => <option key={n} value={n} />)}</datalist></section>}
                    {detalhe.falas.length > 0 && <CriarNotaDaReuniao pasta={detalhe.pasta} titulo={meta.titulo || detalhe.pasta} />}
                    {detalhe.resumo && <DobraReuniao titulo="Resumo original"><ReunioesResumo html={detalhe.resumo} /></DobraReuniao>}
                </div><p ref={avisoRef} tabIndex={-1} className="reuniao-meta" role="status">{aviso}</p>{erroNome && <p role="alert">{erroNome}</p>}
            </>}
        </article>}
    </div>;
}
