import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Download, FileText, FolderOpen, Play, RefreshCw, Square } from 'lucide-react';
import { comToken, doisTempos } from '../api';
import { confirma } from '../kit';
import { mensagemErro } from './modelo';
import HistoricoHtmlProjeto from './HistoricoHtmlProjeto';
import './projeto-criacao.css';

interface Execucao { runId: string; pedido: string; agente: string; modelo: string; em: string }
interface Projeto {
    id: string; nome: string; perfil: string; confidencial: boolean; estado: string;
    fontes: { nome: string; bytes: number }[]; execucoes: Execucao[];
    pendente?: { pedido: string } | null; erro?: string;
}
interface Estado {
    projeto: Projeto;
    execucao: { status: string; error?: string; strategyTask?: { terminal?: boolean; display?: { state?: string } } } | null;
    arquivos: { nome: string; bytes?: number; artefato?: string | null }[];
    ultima_previa?: { preview_url: string; nome: string; versao: number } | null;
}
interface Motor { id: string; nome: string; disponivel: boolean; modelos: { id: string; nome: string }[] }
interface Mensagem { id: string; papel: 'koema' | 'voce'; texto: string; estado?: string | null }
const BASE = '/api/k/d/projetos/';
const rotulos: Record<string, string> = {
    preparing: 'Preparando', queued: 'Na fila', running: 'Em execução', succeeded: 'Concluído',
    failed: 'Falhou', canceled: 'Cancelado', cancelled: 'Cancelado', completed: 'Concluído',
    blocked: 'Precisa de atenção', interrupted: 'Interrompido',
};
const perfis = [
    ['prototype', 'Interface ou ferramenta interativa'], ['ppt', 'Apresentação'],
    ['marketing', 'Página e material de comunicação'], ['hyperframes', 'Composição animada'],
    ['motion-design', 'Motion design'],
];
async function api<T>(rota: string, corpo?: unknown): Promise<T> {
    const resposta = await comToken(BASE + rota, corpo === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(corpo) });
    const dado = await resposta.json();
    if (!resposta.ok) throw new Error(dado.erro || `Pedido recusado: ${resposta.status}`);
    return dado;
}

export default function ProjetoCriacao({ id }: { id: string | null }) {
    const [lista, setLista] = useState<Projeto[]>([]);
    const [dado, setDado] = useState<Estado | null>(null);
    const [novoHtml, setNovoHtml] = useState<{ nome: string; titulo: string } | null>(null);
    const [avisoHtml, setAvisoHtml] = useState('');
    const [mensagens, setMensagens] = useState<Mensagem[]>([]);
    const [nome, setNome] = useState(''), [perfil, setPerfil] = useState('prototype');
    const [confidencial, setConfidencial] = useState(false);
    const [pedido, setPedido] = useState(''), [agente, setAgente] = useState('');
    const [modelo, setModelo] = useState('');
    const [motores, setMotores] = useState<Motor[]>([]);
    const [carregandoMotores, setCarregandoMotores] = useState(true);
    const [erro, setErro] = useState(''), [ocupado, setOcupado] = useState(false);
    const [previa, setPrevia] = useState<{ preview_url: string; nome: string; versao: number } | null>(null);
    const criacao = useRef(crypto.randomUUID());
    const envio = useRef<{ chave: string; pedido: string; agente: string; modelo: string } | null>(null);
    const carregar = useCallback(async () => {
        try {
            if (id) {
                const atual = await api<Estado>(`estado?id=${encodeURIComponent(id)}`);
                setDado(atual); setPrevia(atual.ultima_previa || null);
                const ultima = atual.projeto.execucoes.at(-1);
                if (ultima) { setAgente(anterior => anterior || ultima.agente); setModelo(anterior => anterior || ultima.modelo || ''); }
                setMensagens((await api<{ mensagens: Mensagem[] }>(`mensagens?id=${encodeURIComponent(id)}`)).mensagens);
            }
            else setLista((await api<{ projetos: Projeto[] }>('listar')).projetos);
        } catch (falha) { setErro(mensagemErro(falha)); }
    }, [id]);
    useEffect(() => { void carregar(); }, [carregar]);
    useEffect(() => {
        let saiu = false;
        api<{ motores: Motor[] }>('motores').then(resposta => { if (!saiu) setMotores(resposta.motores); }).catch(falha => { if (!saiu) setErro(mensagemErro(falha)); }).finally(() => { if (!saiu) setCarregandoMotores(false); });
        return () => { saiu = true; };
    }, []);
    const execucao = dado?.execucao;
    const ativa = execucao ? typeof execucao.strategyTask?.terminal === 'boolean'
        ? !execucao.strategyTask.terminal : !['succeeded', 'failed', 'cancelled', 'canceled', 'interrupted'].includes(execucao.status) : false;
    useEffect(() => {
        if (!ativa) return;
        const intervalo = setInterval(() => { void carregar(); }, 2000);
        return () => clearInterval(intervalo);
    }, [ativa, carregar]);
    const operacao = async (acao: () => Promise<void>) => {
        setOcupado(true); setErro('');
        try { await acao(); } catch (falha) { setErro(mensagemErro(falha)); } finally { setOcupado(false); }
    };
    const criar = () => operacao(async () => {
        const projeto = await api<Projeto>('criar', { chave: criacao.current, nome, perfil, confidencial });
        if (projeto.estado !== 'pronto') throw new Error(projeto.erro || 'O projeto ainda não foi confirmado pelo motor.');
        window.location.hash = '#/criar/projeto/' + projeto.id;
    });
    const executar = () => operacao(async () => {
        if (!id) return;
        if (!envio.current || envio.current.pedido !== pedido || envio.current.agente !== agente || envio.current.modelo !== modelo) envio.current = { chave: crypto.randomUUID(), pedido, agente, modelo };
        const resposta = await doisTempos<Execucao>('d/projetos/executar', { id, ...envio.current }, resumo => confirma({
            titulo: 'Executar neste projeto?', linhas: resumo.split('\n'), rotulo: 'Executar',
        }));
        if (resposta) { envio.current = null; setPedido(''); await carregar(); }
    });
    const criarHtml = () => operacao(async () => {
        if (!id || !novoHtml || ocupado || ativa || dado?.projeto.estado !== 'pronto' || dado.projeto.pendente) return;
        setAvisoHtml('');
        const recebido = await api<{ nome: string; bytes: number; sha256: string }>('criar-html', { id, ...novoHtml }).catch(falha => {
            if (falha instanceof TypeError || falha instanceof SyntaxError) throw new Error('Não confirmei a criação. Atualize a lista antes de tentar novamente.');
            throw falha;
        });
        if (window.location.hash !== '#/criar/projeto/' + id) return;
        if (recebido.nome !== novoHtml.nome || !Number.isSafeInteger(recebido.bytes) || recebido.bytes < 1 ||
            !/^[a-f0-9]{64}$/.test(recebido.sha256)) throw new Error('Não confirmei a criação. Atualize a lista antes de tentar novamente.');
        setNovoHtml(null);
        await carregar();
        setAvisoHtml('HTML criado no projeto.');
    });
    const anexar = (arquivos: FileList | null) => operacao(async () => {
        if (!id || !arquivos) return;
        for (const arquivo of Array.from(arquivos)) {
            if (arquivo.size > 1024 * 1024) throw new Error(`${arquivo.name}: esta entrada aceita fontes textuais de até 1 MB.`);
            await api('fonte', { id, nome: arquivo.name, texto: await arquivo.text() });
        }
        await carregar();
    });
    const abrir = (nomeArquivo: string) => operacao(async () => {
        setPrevia(await api('previa', { id, nome: nomeArquivo }));
    });
    const exportarHtml = () => operacao(async () => {
        if (!id || !previa) return;
        const r = await api<{ html: string; nome: string; mime: string }>('exportar', { id, versao: previa.versao });
        if (window.location.hash !== '#/criar/projeto/' + id) return;
        if (typeof r.html !== 'string' || r.mime !== 'text/html; charset=utf-8' || !/^projeto-v[1-9][0-9]{0,3}\.html$/.test(r.nome)) {
            throw new Error('O download não foi confirmado como HTML do projeto.');
        }
        const url = URL.createObjectURL(new Blob([r.html], { type: r.mime }));
        try { Object.assign(document.createElement('a'), { href: url, download: r.nome }).click(); }
        finally { window.setTimeout(() => URL.revokeObjectURL(url), 2000); }
    });
    const status = execucao?.strategyTask?.display?.state || execucao?.status || 'Sem execução';
    const motorSelecionado = motores.find(motor => motor.id === agente);
    const selecaoDisponivel = motorSelecionado?.disponivel && motorSelecionado.modelos.some(item => item.id === modelo);
    return <section className="criar criar-modulo projeto-criacao" aria-label="Projeto de criação">
        <header className="cm-topo">
            <a className="k-icone" href={id ? '#/criar/projeto' : '#/criar'} aria-label="Voltar"><ArrowLeft size={18} /></a>
            <div><span className="criar-sobretitulo">Projeto de arquivos · motor OpenDesign</span><h2>{dado?.projeto.nome || 'Projetos de criação'}</h2></div>
            {carregandoMotores && <span role="status" className="criar-suave">Consultando runtimes…</span>}
            {!carregandoMotores && !motores.some(motor => motor.disponivel) && <button className="k-btn k-btn-sm" disabled={ocupado} onClick={() => void operacao(async () => {
                await api('ligar', {});
                setMotores((await api<{ motores: Motor[] }>('motores')).motores);
                await carregar();
            })}>Ligar motor local</button>}
            <button className="k-btn k-btn-sm ml-auto" disabled={ocupado} onClick={() => void carregar()}><RefreshCw size={15} />Atualizar</button>
        </header>
        {erro && <p role="alert" className="criar-erro cm-faixa">{erro}</p>}
        {!id ? <div className="pc-entrada">
            <div className="pc-novo">
                <h3>Uma criação, seus arquivos, todas as revisões.</h3>
                <p>O agente trabalha no projeto, em vez de preencher um molde de slides.</p>
                <label className="cm-campo">Nome do projeto<input value={nome} maxLength={120} onChange={evento => setNome(evento.target.value)} /></label>
                <label className="cm-campo">O que vamos criar<select value={perfil} onChange={evento => setPerfil(evento.target.value)}>{perfis.map(([valor, titulo]) => <option key={valor} value={valor}>{titulo}</option>)}</select></label>
                <label className="pc-confidencial"><input type="checkbox" checked={confidencial} onChange={evento => setConfidencial(evento.target.checked)} />Contém informações confidenciais</label>
                {confidencial && <p>A execução confidencial ficará bloqueada até haver um runtime local verificado. As fontes não serão enviadas a outro provedor.</p>}
                <button className="k-btn k-btn-primary" disabled={ocupado || !nome.trim()} onClick={() => void criar()}><FolderOpen size={16} />{ocupado ? 'Criando…' : 'Criar projeto'}</button>
            </div>
            <div className="pc-lista"><h3>Seus projetos</h3>{lista.length ? lista.map(projeto => <a key={projeto.id} href={'#/criar/projeto/' + projeto.id}><strong>{projeto.nome}</strong><span>{projeto.execucoes.length} execução(ões) · {projeto.fontes.length} fonte(s)</span></a>) : <p>Nenhum projeto deste motor ainda. Seus decks e artefatos anteriores continuam no Criar.</p>}</div>
        </div> : !dado ? <p role="status">Abrindo o projeto…</p> : <div className="pc-workspace">
            <aside className="pc-controles">
                <div className="pc-estado" role="status"><span className={ativa ? 'pc-pulso' : ''} />{rotulos[status] || status}</div>
                <h3>Fontes</h3>
                <label className="cm-campo">Adicionar fonte textual<input type="file" multiple accept=".txt,.md,.csv,.json" disabled={ocupado || ativa} onChange={evento => { void anexar(evento.target.files); evento.target.value = ''; }} /></label>
                <ul>{dado.projeto.fontes.map(fonte => <li key={fonte.nome}>{fonte.nome}</li>)}</ul>
                <h3>Pedido e revisões</h3>
                <div className="pc-dialogo" role="log" aria-label="Conversa do projeto" aria-live="polite">{mensagens.filter(item => item.texto || item.estado === 'failed').map(item => <article key={item.id} className={item.papel}>
                    <strong>{item.papel === 'koema' ? 'Koema · motor de criação' : 'Você'}</strong>
                    <p>{item.texto || 'A execução falhou antes de produzir uma resposta.'}</p>
                </article>)}</div>
                <label className="cm-campo">Runtime<select value={agente} onChange={evento => { setAgente(evento.target.value); setModelo(''); }} disabled={ativa || ocupado || carregandoMotores}><option value="">Escolha quem executa</option>{agente && !motorSelecionado && <option value={agente} disabled>{agente} · último usado</option>}{motores.map(motor => <option key={motor.id} value={motor.id} disabled={!motor.disponivel}>{motor.nome}{!motor.disponivel ? ' · indisponível' : ''}</option>)}</select></label>
                <label className="cm-campo">Modelo<select value={modelo} onChange={evento => setModelo(evento.target.value)} disabled={ativa || ocupado || !agente || carregandoMotores}><option value="">Escolha o modelo</option>{modelo && !motorSelecionado?.modelos.some(item => item.id === modelo) && <option value={modelo} disabled>{modelo} · último usado</option>}{motorSelecionado?.modelos.map(item => <option key={item.id} value={item.id}>{item.nome}</option>)}</select></label>
                <p className="criar-suave">A conta e o provedor são os configurados no runtime escolhido. Não há troca automática entre contas.</p>
                <label className="cm-campo">O que você quer criar ou mudar?<textarea rows={6} value={pedido} maxLength={12000} onChange={evento => setPedido(evento.target.value)} placeholder="Descreva o objetivo, as fontes e o resultado esperado." /></label>
                <div className="pc-acoes"><button className="k-btn k-btn-primary" disabled={ocupado || ativa || carregandoMotores || !selecaoDisponivel || pedido.trim().length < 3 || !!dado.projeto.pendente} onClick={() => void executar()}><Play size={15} />Executar</button>
                    {ativa && <button className="k-btn" disabled={ocupado} onClick={() => void operacao(async () => { await api('cancelar', { id }); await carregar(); })}><Square size={14} />Cancelar</button>}</div>
                {dado.projeto.pendente && <p role="alert">O motor não confirmou o último envio. Não será repetido automaticamente.</p>}
                {(dado.projeto.pendente || dado.projeto.estado !== 'pronto') && <button className="k-btn" disabled={ocupado} onClick={() => void operacao(async () => {
                    const resultado = await api<{ reconciliado: boolean; motivo?: string }>('reconciliar', { id });
                    await carregar();
                    if (!resultado.reconciliado) setErro(resultado.motivo || 'O estado ainda não foi confirmado.');
                })}>Conferir execução no motor</button>}
                {execucao?.error && <p role="alert">{execucao.error}</p>}
                {dado.projeto.erro && <p role="alert">{dado.projeto.erro}</p>}
                <details><summary>Histórico de execuções ({dado.projeto.execucoes.length})</summary><ol className="pc-historico">{dado.projeto.execucoes.map(item => <li key={item.runId}><span>{item.agente} · {item.modelo} · {new Date(item.em).toLocaleString('pt-BR')}</span><p>{item.pedido}</p></li>)}</ol></details>
            </aside>
            <div className="pc-entrega">
                <div className="pc-acoes">
                    <h3>Arquivos do projeto</h3>
                    <button type="button" className="k-btn" disabled={ocupado || ativa || dado.projeto.estado !== 'pronto' || !!dado.projeto.pendente}
                        aria-expanded={!!novoHtml} onClick={() => { setAvisoHtml(''); setNovoHtml({ nome: '', titulo: '' }); }}>Novo HTML</button>
                </div>
                {novoHtml && <form aria-label="Novo arquivo HTML" onSubmit={e => { e.preventDefault(); void criarHtml(); }}>
                    <p className="criar-suave">Cria um arquivo neste projeto sem sobrescrever os existentes.</p>
                    <label className="cm-campo">Nome do arquivo<input type="text" required maxLength={53} placeholder="pagina.html"
                        value={novoHtml.nome} disabled={ocupado} onChange={e => setNovoHtml({ ...novoHtml, nome: e.target.value })} /></label>
                    <label className="cm-campo">Título<input type="text" required maxLength={120}
                        value={novoHtml.titulo} disabled={ocupado} onChange={e => setNovoHtml({ ...novoHtml, titulo: e.target.value })} /></label>
                    <div className="pc-acoes">
                        <button type="submit" className="k-btn k-btn-primary" disabled={ocupado || ativa || !novoHtml.nome || !novoHtml.titulo.trim()}>Criar HTML</button>
                        <button type="button" className="k-btn" disabled={ocupado} onClick={() => setNovoHtml(null)}>Cancelar</button>
                    </div>
                </form>}
                {avisoHtml && <p role="status" className="criar-suave">{avisoHtml}</p>}
                <div className="pc-arquivos">{dado.arquivos.map(arquivo => <button className="k-btn" key={arquivo.nome} disabled={ocupado || !/\.html?$/i.test(arquivo.nome)} onClick={() => void abrir(arquivo.nome)}><FileText size={15} />{arquivo.nome}</button>)}</div>
                {previa ? <>
                    <div className="pc-acoes">
                        <p>{previa.nome} · prévia preservada v{previa.versao}</p>
                        <button type="button" className="k-btn" disabled={ocupado || ativa || dado.projeto.estado !== 'pronto' || !!dado.projeto.pendente}
                            onClick={() => void exportarHtml()}><Download size={14} aria-hidden="true" /> Exportar HTML atual</button>
                    </div>
                    <p className="criar-suave">O download incorpora as dependências locais e abre sem scripts.</p>
                    {dado.projeto.id === id && <HistoricoHtmlProjeto key={id + ':' + previa.nome} id={id} nome={previa.nome} />}
                    <iframe title="Prévia do projeto" src={previa.preview_url} sandbox="allow-scripts" referrerPolicy="no-referrer" />
                    <p className="criar-suave">Prévia isolada offline. Recursos externos e dependências em outros arquivos ainda não são carregados aqui.</p>
                </> : <div className="pc-vazio"><FolderOpen size={32} /><h3>A entrega aparece aqui</h3><p>Os arquivos são produzidos pelo agente. Selecione uma entrada HTML para conferir a prévia.</p></div>}
            </div>
        </div>}
    </section>;
}
