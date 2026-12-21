// Onda 1b · Criar › Estúdio: a tela do runtime nativo do Estúdio (servidor/estudio/estudio.mjs), aberta pelo Criar como os
// outros módulos. Tudo pelas rotas existentes: criar projeto (nome + tipo + sistema opcional), conversar (POST estudio/enviar),
// ler a sessão do harness (GET h/sessao — a MESMA leitura da Conversa) e reusar o cartão de aprovação do harness
// (CartaoAprovacao de ../Conversa, com a confirmação forte que ele já tem). Quando o GET estudio/projeto traz `perguntas`,
// o formulário do OD vira campos aqui e as respostas voltam no próximo enviar; as direções viram cartões escolhíveis.
// A prévia é um iframe sandbox SEM allow-same-origin servido por GET /api/k/estudio/arquivo (CSP de prévia dos artefatos).
import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, FileText, FolderOpen, RefreshCw, Send, SwatchBook } from 'lucide-react';
import { erroLegivel, pega, posta } from '../api';
import { CartaoAprovacao, CartaoPergunta } from '../Conversa';
import { Md } from '../kit';
import type { Aprovacao, Pergunta, Proj } from '../conversas';
import EstudioArtefato from './EstudioArtefato';
import EstudioArtefatosVivos from './EstudioArtefatosVivos';
import EstudioDocumento from './EstudioDocumento';
import { commentToAttachment, messageContentWithCommentAttachments, type AnexoComentario, } from './comentarios';
import { KitDeMarcaOD, SistemasDesignOD, type SistemaCatalogo } from './EstudioSistemas';
import './estudio.css';
type SistemaDesign = SistemaCatalogo;
interface ResumoProjeto {
    id: string;
    nome: string;
    kind: string;
    fase: string;
    criado?: string;
}
interface TipoEstudio {
    id: string;
    nome: string;
}
interface CartaoDirecao {
    id: string;
    label: string;
    mood?: string;
    palette?: string[];
}
interface PerguntaOD {
    id: string;
    label?: string;
    type?: string;
    required?: boolean;
    placeholder?: string;
    options?: (string | {
        label?: string;
        value?: string;
    })[];
    cards?: CartaoDirecao[];
}
interface FormularioOD {
    id: string;
    title: string;
    lang: string;
    questions: PerguntaOD[];
}
interface EstadoEstudio {
    projeto: {
        id: string;
        nome: string;
        kind: string;
        sistema: string | null;
        skillAtiva?: string | null;
        pluginsAtivos?: string[];
        criticaHabilitada?: boolean;
        importedFrom?: string | null;
        entryFile?: string | null;
        pendingPrompt?: string | null;
    };
    criticas?: {
        id: string;
        estado: string;
        rodadas: {
            n: number;
            composite: number;
            mustFix: number;
            scores?: Record<string, number>;
            avaliacoes?: {
                role: string;
                score: number;
                dimensoes?: {
                    nome: string;
                    score: number;
                }[];
            }[];
        }[];
        rodadaEscolhida?: number | null;
        placar?: {
            composite: number;
            aprovada: boolean;
        } | null;
        artefato?: string | null;
    }[];
    arquivos: string[];
    revisoesArquivos?: Record<string, string | null>;
    fase: string;
    perguntas: FormularioOD[] | null;
    sessao: string;
    erro: string | null;
    chavePrevia?: string;
}
interface RecursoOD {
    id: string;
    nome: string;
    descricao: string;
}
interface MemoriaOD {
    id: string;
    texto: string;
    tags?: string[];
    criada?: string;
    origem?: string;
}
interface ConfiguracaoMemoriaOD {
    enabled: boolean;
    profileEnabled: boolean;
    chatExtractionEnabled: boolean;
}
interface SugestaoConectorOD {
    suggestions: {
        id: string;
        name: string;
        description: string;
        body: string;
    }[];
    attemptedLLM: boolean;
    contextBytes: number;
    connectors: {
        connectorId: string;
        status: string;
    }[];
}
interface ResultadoAnotacaoOD {
    proposals: {
        name: string;
        assertion: string;
        check: string;
    }[];
}
const FASES: Record<string, string> = { plano: 'Plano', producao: 'Produção', edicao: 'Edição direta' };
const valorOpcao = (o: string | {
    label?: string;
    value?: string;
}) => typeof o === 'string' ? o : (o.value ?? o.label ?? '');
const rotuloOpcao = (o: string | {
    label?: string;
    value?: string;
}) => typeof o === 'string' ? o : (o.label ?? o.value ?? '');
// porta de apps/web/src/App.tsx:3929-3965
function bytesToBase64(bytes: Uint8Array) {
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
        binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
}
async function envia<T>(rota: string, corpo: unknown): Promise<T> {
    const r = await posta(rota, corpo);
    const d = await r.json().catch(() => ({}));
    if (!r.ok)
        throw new Error((d as {
            erro?: string;
        }).erro || `recusado (${r.status})`);
    return d as T;
}
async function prepararDocumentoDePrevia(conteudo: string): Promise<string> {
    const resposta = await envia<{ url: string }>('estudio/preview-doc', { conteudo });
    return resposta.url;
}
/** Campo de uma pergunta do OD: radio/select viram escolha única, checkbox/switch marca lista, o resto é texto simples. */
function Campo({ q, chave, valor, mudar }: {
    q: PerguntaOD;
    chave: string;
    valor: string | string[];
    mudar: (v: string | string[]) => void;
}) {
    const opcoes = (q.options || []).map(valorOpcao);
    const tem = (v: string) => Array.isArray(valor) ? valor.includes(v) : valor === v;
    const marca = (v: string) => Array.isArray(valor) ? (tem(v) ? valor.filter((x) => x !== v) : [...valor, v]) : v;
    const rotulo = q.label || q.id;
    const inputId = `est-${chave}`;
    if (q.type === 'radio' || q.type === 'select') {
        return <fieldset className="est-campo"><legend>{rotulo}{q.required && <span aria-hidden="true"> *</span>}</legend>
      {q.type === 'radio'
                ? <div role="radiogroup" aria-label={rotulo}>{opcoes.map((v) => <label key={v} className="est-opcao"><input type="radio" name={inputId} value={v} checked={tem(v)} onChange={() => mudar(v)}/>{rotuloOpcao(q.options!.find((o) => valorOpcao(o) === v)!)}</label>)}</div>
                : <select value={typeof valor === 'string' ? valor : ''} onChange={(e) => mudar(e.target.value)} aria-label={rotulo}><option value="">Escolha…</option>{opcoes.map((v) => <option key={v} value={v}>{rotuloOpcao(q.options!.find((o) => valorOpcao(o) === v)!)}</option>)}</select>}
    </fieldset>;
    }
    if (q.type === 'checkbox' || q.type === 'switch') {
        return <fieldset className="est-campo"><legend>{rotulo}{q.required && <span aria-hidden="true"> *</span>}</legend>
      <div>{opcoes.length ? opcoes.map((v) => <label key={v} className="est-opcao"><input type="checkbox" checked={tem(v)} onChange={() => mudar(marca(v))}/>{rotuloOpcao(q.options!.find((o) => valorOpcao(o) === v)!)}</label>)
                : <label className="est-opcao"><input type="checkbox" checked={tem('sim')} onChange={() => mudar(tem('sim') ? [] : ['sim'])}/>Sim</label>}</div>
    </fieldset>;
    }
    if (q.type === 'textarea')
        return <label className="est-campo">{rotulo}{q.required && <span aria-hidden="true"> *</span>}<textarea rows={3} value={typeof valor === 'string' ? valor : ''} placeholder={q.placeholder} onChange={(e) => mudar(e.target.value)}/></label>;
    return <label className="est-campo">{rotulo}{q.required && <span aria-hidden="true"> *</span>}
    <input type={q.type === 'number' ? 'number' : q.type === 'date' ? 'date' : q.type === 'color' ? 'color' : q.type === 'url' || q.type === 'email' || q.type === 'tel' ? q.type : 'text'} value={typeof valor === 'string' ? valor : ''} placeholder={q.placeholder} onChange={(e) => mudar(e.target.value)}/></label>;
}
/** direction-cards: as direções do OD como cartões escolhíveis (paleta à vista); a escolha vira `direcao` no próximo enviar. */
function CartoesDirecao({ q, escolhido, mudar }: {
    q: PerguntaOD;
    escolhido: string;
    mudar: (id: string) => void;
}) {
    const rotulo = q.label || q.id;
    return <fieldset className="est-campo est-direcoes"><legend>{rotulo}{q.required && <span aria-hidden="true"> *</span>}</legend>
    <div className="est-grade-direcoes" role="radiogroup" aria-label={rotulo}>
      {(q.cards || []).map((c) => <button key={c.id} type="button" role="radio" aria-checked={escolhido === c.id} aria-pressed={escolhido === c.id} data-direcao={c.id} className={`est-direcao${escolhido === c.id ? ' escolhida' : ''}`} onClick={() => mudar(c.id)}>
        <span className="est-direcao-paleta" aria-hidden="true">{(c.palette || []).slice(0, 4).map((cor, i) => <i key={i} style={{ background: cor }}/>)}</span>
        <strong>{c.label || c.id}</strong><span className="est-direcao-mood">{c.mood}</span>
      </button>)}
    </div>
  </fieldset>;
}
export default function Estudio({ id }: {
    id: string | null;
}) {
    const [estado, setEstado] = useState<EstadoEstudio | null>(null); // GET estudio/projeto?id=
    const [lista, setLista] = useState<{
        projetos: ResumoProjeto[];
        tipos: TipoEstudio[];
    }>({ projetos: [], tipos: [] }); // GET estudio/projetos
    const [sessao, setSessao] = useState<Proj | null>(null); // GET h/sessao?id= — a mesma leitura que a Conversa usa
    const [nome, setNome] = useState(''), [kind, setKind] = useState('prototype'), [sistema, setSistema] = useState('');
    const [legado, setLegado] = useState(''); // Onda 1 real · OD003 em corrida: o projeto pode nascer no modo legado (slim/classic) do OpenDesign.
    const [pedido, setPedido] = useState('');
    const [comentariosPendentes, setComentariosPendentes] = useState<AnexoComentario[]>([]);
    const [catalogos, setCatalogos] = useState<{
        skills: RecursoOD[];
        plugins: RecursoOD[];
    }>({ skills: [], plugins: [] });
    const [memoriaItem, setMemoriaItem] = useState('');
    const [memoriaNome, setMemoriaNome] = useState('');
    const [memoriaTipo, setMemoriaTipo] = useState('profile');
    const [anotacaoMemoria, setAnotacaoMemoria] = useState('');
    const [regrasAnotacao, setRegrasAnotacao] = useState<ResultadoAnotacaoOD | null>(null);
    const [memorias, setMemorias] = useState<MemoriaOD[]>([]);
    const [configMemoria, setConfigMemoria] = useState<ConfiguracaoMemoriaOD | null>(null);
    const [sugestaoConector, setSugestaoConector] = useState<SugestaoConectorOD | null>(null);
    const [buscandoConectores, setBuscandoConectores] = useState(false);
    const [respostas, setRespostas] = useState<Record<string, string | string[]>>({}); // `formulario/pergunta` → valor
    const [ocupado, setOcupado] = useState(false), [erro, setErro] = useState('');
    const [arquivoAtivo, setArquivoAtivo] = useState('');
    const [arquivoAtivoProjeto, setArquivoAtivoProjeto] = useState('');
    const pastaImportacaoRef = useRef<HTMLInputElement>(null);
    const seletorPastaNativo = Boolean((window as Window & {
        koemaEstudio?: { selecionarPasta: () => Promise<string | null> };
    }).koemaEstudio);
    const draftSeededFor = useRef('');
    useEffect(() => {
        const input = pastaImportacaoRef.current;
        input?.setAttribute('webkitdirectory', '');
        input?.setAttribute('directory', '');
    }, [id]);
    const [manifestoExportacao, setManifestoExportacao] = useState('');
    const [previaEm, setPreviaEm] = useState(0); // muda quando a lista de arquivos muda: força o iframe a reler
    const [versoesArquivo, setVersoesArquivo] = useState<{
        id: string;
        version: number;
        createdAt: string;
        promptSource: string;
        current: boolean;
    }[]>([]);
    const [urlPreviaProtegida, setUrlPreviaProtegida] = useState('');
    const ultimoEstadoTurno = useRef('');
    const [sistemas, recarregarSistemas] = useCatalogoSistemas();
    const carregandoLista = useCallback(async () => {
        try {
            setLista(await pega<{
                projetos: ResumoProjeto[];
                tipos: TipoEstudio[];
            }>('estudio/projetos'));
        }
        catch (e) {
            setErro(erroLegivel(e));
        }
    }, []);
    const carregarEstado = useCallback(async () => {
        if (!id) {
            setEstado(null);
            return;
        }
        try {
            setEstado(await pega<EstadoEstudio>(`estudio/projeto?id=${encodeURIComponent(id)}`));
        }
        catch (e) {
            setErro(erroLegivel(e));
        }
    }, [id]);
    const abrirProjeto = useCallback(async () => {
        if (!id) { setEstado(null); return; }
        try { setEstado(await envia<EstadoEstudio>('estudio/projeto', { acao: 'abrir', projeto: id })); }
        catch (e) { setErro(erroLegivel(e)); }
    }, [id]);
    const carregarCatalogos = useCallback(async () => {
        try {
            const [s, p] = await Promise.all([pega<{
                    skills: RecursoOD[];
                }>('estudio/projetos?catalogo=skills'), pega<{
                    plugins: RecursoOD[];
                }>('estudio/projetos?catalogo=plugins')]);
            setCatalogos({ skills: s.skills, plugins: p.plugins });
        }
        catch (e) {
            setErro(erroLegivel(e));
        }
    }, []);
    const carregarMemoria = useCallback(async () => {
        if (!id) {
            setMemorias([]);
            return;
        }
        try {
            const [d, config] = await Promise.all([
                pega<{
                    memoria: {
                        items: MemoriaOD[];
                    };
                    entradas?: MemoriaOD[];
                }>(`estudio/projeto?id=${encodeURIComponent(id)}&visao=memoria`),
                pega<ConfiguracaoMemoriaOD>(`estudio/memoria/config?projeto=${encodeURIComponent(id)}`),
            ]);
            setMemorias([...d.memoria.items, ...(d.entradas || [])]);
            setConfigMemoria(config);
        }
        catch (e) {
            setErro(erroLegivel(e));
        }
    }, [id]);
    const carregarSessao = useCallback(async () => {
        const sess = estado?.sessao;
        if (!sess) {
            setSessao(null);
            return;
        }
        try {
            setSessao((await pega<{
                projecoes: Proj;
            }>(`h/sessao?id=${encodeURIComponent(sess)}&desde=999999999`)).projecoes);
        }
        catch (e) {
            setErro(erroLegivel(e));
        }
    }, [estado?.sessao]);
    useEffect(() => { void carregandoLista(); void abrirProjeto(); void carregarCatalogos(); }, [carregandoLista, abrirProjeto, carregarCatalogos]);
    useEffect(() => {
        const prompt = estado?.projeto.pendingPrompt;
        if (!id || !prompt || draftSeededFor.current === id) return;
        draftSeededFor.current = id;
        setPedido(prompt);
        void envia('estudio/prompt-pendente/consumir', { projeto: id }).then(() => {
            setEstado((atual) => atual?.projeto.id === id
                ? { ...atual, projeto: { ...atual.projeto, pendingPrompt: null } }
                : atual);
        }).catch((e) => setErro(erroLegivel(e)));
    }, [estado?.projeto.id, estado?.projeto.pendingPrompt, id]);
    useEffect(() => { void carregarMemoria(); }, [carregarMemoria]);
    useEffect(() => { void carregarSessao(); }, [carregarSessao]);
    // turno em curso: leitura viva; ocioso: leitura lenta. Quando o turno TERMINA, o projeto é recarregado (arquivos e perguntas novos).
    const rodando = sessao?.status === 'running' || sessao?.status === 'waiting_approval';
    useEffect(() => {
        if (!id)
            return;
        const tempo = window.setInterval(() => { void carregarSessao(); void carregarEstado(); void carregarMemoria(); }, rodando ? 1200 : 5000);
        return () => window.clearInterval(tempo);
    }, [rodando, carregarSessao, carregarEstado, carregarMemoria, id]);
    useEffect(() => {
        const estadoAgora = sessao?.status ?? '';
        if (ultimoEstadoTurno.current && ultimoEstadoTurno.current !== 'idle' && estadoAgora === 'idle')
            void carregarEstado();
        ultimoEstadoTurno.current = estadoAgora;
    }, [sessao?.status, carregarEstado]);
    // A versão do conteúdo também muda quando o nome do arquivo continua igual.
    const arquivosChave = JSON.stringify([
        estado?.arquivos || [], estado?.revisoesArquivos || {},
    ]);
    useEffect(() => { setPreviaEm((n) => n + 1); }, [arquivosChave]);
    const criar = async () => {
        setOcupado(true);
        setErro('');
        try {
            const d = await envia<{
                id: string;
            }>('estudio/projeto', { nome: nome.trim(), kind, ...(sistema ? { sistema } : {}), ...(legado ? { legado } : {}) });
            window.location.hash = `#/criar/estudio/${encodeURIComponent(d.id)}`;
        }
        catch (e) {
            setErro(erroLegivel(e));
        }
        finally {
            setOcupado(false);
        }
    };
    // porta de apps/web/src/App.tsx:3929-3965
    const importarZipNovo = async (file?: File) => {
        if (!file) return;
        setOcupado(true);
        setErro('');
        try {
            const arquivo = bytesToBase64(new Uint8Array(await file.arrayBuffer()));
            const result = await envia<{ id: string }>('estudio/importar-zip-novo', {
                arquivo, sourceFileName: file.name,
            });
            window.location.hash = `#/criar/estudio/${encodeURIComponent(result.id)}`;
        } catch (e) {
            setErro(erroLegivel(e));
        } finally {
            setOcupado(false);
        }
    };
    // porta de apps/web/src/App.tsx:3957-3965
    const importarPastaNova = async (files?: FileList | null) => {
        const selecionados = Array.from(files || []);
        if (!selecionados.length) return;
        setOcupado(true);
        setErro('');
        try {
            const caminhoRaiz = selecionados[0].webkitRelativePath.split('/');
            const directoryName = caminhoRaiz.length > 1 ? caminhoRaiz[0] : 'Projeto importado';
            const arquivos = await Promise.all(selecionados.map(async (file) => {
                const partes = file.webkitRelativePath.split('/');
                const name = partes.length > 1 ? partes.slice(1).join('/') : file.name;
                const content = bytesToBase64(new Uint8Array(await file.arrayBuffer()));
                return { name, content };
            }));
            const result = await envia<{ id: string }>('estudio/importar-pasta-nova', {
                origem: { directoryName, files: arquivos },
            });
            window.location.hash = `#/criar/estudio/${encodeURIComponent(result.id)}`;
        } catch (e) {
            setErro(erroLegivel(e));
        } finally {
            setOcupado(false);
        }
    };
    // porta de apps/web/src/App.tsx:3966-3971
    const importarPastaPorCaminho = async (origem: string) => {
        setOcupado(true);
        setErro('');
        try {
            const result = await envia<{ id: string }>('estudio/importar-pasta-nova', { origem });
            window.location.hash = `#/criar/estudio/${encodeURIComponent(result.id)}`;
        } catch (e) {
            setErro(erroLegivel(e));
        } finally {
            setOcupado(false);
        }
    };
    const selecionarPastaNova = async () => {
        const koemaEstudio = (window as Window & {
            koemaEstudio?: { selecionarPasta: () => Promise<string | null> };
        }).koemaEstudio;
        if (!koemaEstudio) {
            pastaImportacaoRef.current?.click();
            return;
        }
        try {
            const origem = await koemaEstudio.selecionarPasta();
            if (origem) await importarPastaPorCaminho(origem);
        } catch (e) {
            setErro(erroLegivel(e));
        }
    };
    const enviar = async (extra?: {
        respostas?: Record<string, Record<string, string | string[]>>;
        direcao?: string;
        texto?: string;
    }) => {
        // respostas do formulário levam o próprio texto: a caixa de pedido já está vazia depois do 1º envio (corrida real C2)
        const baseTexto = (extra?.texto ?? pedido).trim();
        if (!baseTexto || !id)
            return;
        const texto = messageContentWithCommentAttachments(baseTexto, comentariosPendentes);
        setOcupado(true);
        setErro('');
        try {
            await envia('estudio/enviar', {
                projeto: id,
                texto,
                ...(extra?.respostas ? { respostas: extra.respostas } : {}),
                ...(extra?.direcao ? { direcao: extra.direcao } : {}),
            });
            setPedido('');
            setRespostas({});
            setComentariosPendentes([]);
            await carregarSessao();
        }
        catch (e) {
            setErro(erroLegivel(e));
        }
        finally {
            setOcupado(false);
        }
    };
    // respostas do question-form do OD: validação de obrigatórias + o mesmo formato de mensagem do host do Open Design
    const formularios = estado?.perguntas || [];
    const faltam = formularios.flatMap((f) => f.questions.filter((q) => q.required && !(typeof respostas[`${f.id}/${q.id}`] === 'string' ? (respostas[`${f.id}/${q.id}`] as string).trim() : (respostas[`${f.id}/${q.id}`] || []).length > 0)));
    const enviarRespostas = async () => {
        const pacote: Record<string, Record<string, string | string[]>> = {};
        const linhas: string[] = [];
        for (const f of formularios) {
            pacote[f.id] = {};
            linhas.push(`[form answers — ${f.id}]`);
            for (const q of f.questions) {
                const v = respostas[`${f.id}/${q.id}`];
                pacote[f.id][q.id] = v ?? '';
                const display = Array.isArray(v) ? v.join(', ') : (typeof v === 'string' && v.trim() ? v : '(sem resposta)');
                linhas.push(`- ${q.label || q.id}: ${display}`);
            }
        }
        const direcao = typeof respostas['__direcao__'] === 'string' ? respostas['__direcao__'] : undefined;
        await enviar({ texto: linhas.join('\n'), respostas: pacote, ...(direcao ? { direcao } : {}) });
    };
    const pendente = (sessao?.aprovacoes || []).filter((a) => a.estado === 'pendente').at(-1) as Aprovacao | undefined;
    // Onda 1 real: o harness também PERGUNTA (ferramenta perguntar); sem cartão aqui a pergunta morava 5 min no prazo.
    const perguntaPendente = (sessao?.perguntas || []).filter((q) => q.estado === 'pendente').at(-1) as Pergunta | undefined;
    const frasesDeTurno = !sessao ? '' : sessao.status === 'running' ? 'Trabalhando no projeto…'
        : sessao.status === 'waiting_approval' ? 'Esperando a sua aprovação no cartão abaixo.'
            : sessao.turnos.length ? 'Ocioso: o último turno terminou.' : 'Ainda sem turnos: descreva o que quer criar.';
    const opcoes = estado?.arquivos || [];
    // porta de apps/web/src/components/ProjectView.tsx:1228 (brandExtractionPreviewFileName): o projeto da marca abre no kit
    const kitMarca = opcoes.find((a) => a === 'brand.html') || opcoes.find((a) => a.endsWith('/brand.html'));
    const pastaImportada = estado?.projeto.importedFrom === 'folder';
    const arquivoPadrao = opcoes.includes('index.html') ? 'index.html'
        : opcoes.find((a) => /\.html?$/i.test(a)) || opcoes[0] || '';
    const selecaoManual = arquivoAtivoProjeto === id && arquivoAtivo && opcoes.includes(arquivoAtivo);
    const selecionado = selecaoManual ? arquivoAtivo : pastaImportada ? ''
        : kitMarca || (estado?.projeto.entryFile && opcoes.includes(estado.projeto.entryFile)
            ? estado.projeto.entryFile : arquivoPadrao);
    useEffect(() => {
        void posta('estudio/ativo', id && estado?.projeto?.nome
            ? { projeto: id, projetoNome: estado.projeto.nome, arquivo: selecionado || null }
            : { ativo: false }).catch(() => undefined);
    }, [id, estado?.projeto?.nome, selecionado]);
    useEffect(() => () => {
        void posta('estudio/ativo', { ativo: false }).catch(() => undefined);
    }, []);
    useEffect(() => {
        if (!id || !selecionado) {
            setVersoesArquivo([]);
            return;
        }
        let ativo = true;
        pega<{
            versions: typeof versoesArquivo;
        }>(`estudio/files/versions?projeto=${encodeURIComponent(id)}&nome=${encodeURIComponent(selecionado)}`).then((r) => {
            if (ativo)
                setVersoesArquivo(r.versions || []);
        }).catch(() => {
            if (ativo)
                setVersoesArquivo([]);
        });
        return () => { ativo = false; };
    }, [id, selecionado, previaEm]);
    useEffect(() => {
        if (!id || !selecionado || !estado?.chavePrevia) {
            setUrlPreviaProtegida('');
            return;
        }
        let ativo = true;
        const query = `estudio/preview-url?projeto=${encodeURIComponent(id)}`
            + `&nome=${encodeURIComponent(selecionado)}`
            + `&k=${encodeURIComponent(estado.chavePrevia)}`;
        pega<{ url: string }>(query).then((r) => {
            if (ativo) setUrlPreviaProtegida(r.url);
        }).catch(() => {
            if (ativo) setUrlPreviaProtegida('');
        });
        return () => { ativo = false; };
    }, [id, selecionado, estado?.chavePrevia, previaEm]);
    // porta de apps/daemon/src/routes/project/index.ts:6846.
    // porta de apps/daemon/src/project-file-versions.ts:451.
    const lerVersaoArquivo = async (versao: string) => {
        const query = `estudio/files/version?projeto=${encodeURIComponent(id || '')}`
            + `&nome=${encodeURIComponent(selecionado)}`
            + `&id=${encodeURIComponent(versao)}`;
        const r = await pega<{ content: { type?: string; data?: number[] } }>(query);
        return new TextDecoder().decode(new Uint8Array(r.content.data || []));
    };
    const exportarArtefato = async (formato: 'html' | 'pdf' | 'pptx' | 'png', conteudo: string) => {
        setErro('');
        try {
            if (formato === 'html') {
                // porta de apps/daemon/src/import-export-routes.ts:810,915.
                const result = await envia<{
                    status: number;
                    headers: Record<string, string>;
                    body: string;
                }>('estudio/export/html', {
                    projeto: estado?.projeto.id,
                    fileName: selecionado,
                });
                if (result.status !== 200 || typeof result.body !== 'string') {
                    throw new Error('O exportador não devolveu HTML autônomo.');
                }
                const nome = result.headers['Content-Disposition']?.match(/filename="([^"]+)"/u)?.[1]
                    || `${selecionado.split('/').pop()?.replace(/\.html?$/iu, '') || 'artifact'}.html`;
                const blob = new Blob([result.body], { type: 'text/html; charset=utf-8' });
                const href = URL.createObjectURL(blob), link = document.createElement('a');
                link.href = href;
                link.download = nome;
                link.click();
                URL.revokeObjectURL(href);
                return;
            }
            const result = await envia<{
                html?: string;
                bytes?: {
                    type?: string;
                    data?: number[];
                };
                format: string;
            }>('estudio/export', { projeto: estado?.projeto.id, nome: selecionado, html: conteudo, formato });
            const body = result.html ?? (result.bytes?.data ? new Uint8Array(result.bytes.data) : null);
            if (!body)
                throw new Error('O exportador não devolveu conteúdo.');
            const mime = formato === 'pdf' ? 'application/pdf' : formato === 'png' ? 'image/png' : 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
            const blob = new Blob([body], { type: mime }), href = URL.createObjectURL(blob), link = document.createElement('a');
            link.href = href;
            link.download = `${selecionado.replace(/[^\w.-]+/g, '-')}.${formato}`;
            link.click();
            URL.revokeObjectURL(href);
        }
        catch (e) {
            setErro(erroLegivel(e));
        }
    };
    const gerarManifestoExportacao = async () => {
        if (!estado) return;
        try {
            const manifesto = await envia<Record<string, unknown>>('estudio/export/manifest', {
                projeto: estado.projeto.id,
                projetoInfo: { nome: estado.projeto.nome },
            });
            setManifestoExportacao(JSON.stringify(manifesto, null, 2));
            setErro('');
        } catch (e) {
            setErro(erroLegivel(e));
        }
    };
    const restaurarArquivo = async (versao: string) => {
        if (!id)
            return;
        try {
            await envia('estudio/files/restore', { projeto: id, nome: selecionado, id: versao });
            setPreviaEm((n) => n + 1);
            await carregarEstado();
        }
        catch (e) {
            setErro(erroLegivel(e));
        }
    };
    const rotuloKind = (k: string) => lista.tipos.find((t) => t.id === k)?.nome || k;
    const atualizarTudo = async () => { setErro(''); await Promise.all([carregandoLista(), carregarEstado(), carregarSessao()]); };
    const ativarSkill = async (skillAtiva: string) => {
        if (!id)
            return;
        try {
            await envia('estudio/projeto', { acao: 'recursos', projeto: id, skillAtiva: skillAtiva || null });
            await carregarEstado();
        }
        catch (e) {
            setErro(erroLegivel(e));
        }
    };
    const alternarPlugin = async (plugin: string) => {
        if (!id || !estado)
            return;
        const active = estado.projeto.pluginsAtivos || [];
        const pluginsAtivos = active.includes(plugin) ? active.filter(x => x !== plugin) : [...active, plugin];
        try {
            await envia('estudio/projeto', { acao: 'recursos', projeto: id, pluginsAtivos });
            await carregarEstado();
        }
        catch (e) {
            setErro(erroLegivel(e));
        }
    };
    const ativarCritica = async (criticaHabilitada: boolean) => {
        if (!id)
            return;
        try {
            await envia('estudio/projeto', { acao: 'recursos', projeto: id, criticaHabilitada });
            await carregarEstado();
        }
        catch (e) {
            setErro(erroLegivel(e));
        }
    };
    const guardarMemoria = async () => {
        if (!id || !memoriaNome.trim() || !memoriaItem.trim())
            return;
        try {
            await envia('estudio/projeto', {
                acao: 'memoria/entrada/salvar', projeto: id,
                item: {
                    nome: memoriaNome.trim(), tipo: memoriaTipo,
                    texto: memoriaItem.trim(),
                },
            });
            setMemoriaItem('');
            setMemoriaNome('');
            await carregarMemoria();
        }
        catch (e) {
            setErro(erroLegivel(e));
        }
    };
    const alternarExtracaoMemoria = async (chatExtractionEnabled: boolean) => {
        if (!id)
            return;
        try {
            const config = await envia<ConfiguracaoMemoriaOD>('estudio/memoria/config', {
                projeto: id, chatExtractionEnabled,
            });
            setConfigMemoria(config);
        }
        catch (e) {
            setErro(erroLegivel(e));
        }
    };
    const alternarMemoriaPerfil = async (patch: { enabled?: boolean; profileEnabled?: boolean }) => {
        if (!id)
            return;
        try {
            const config = await envia<ConfiguracaoMemoriaOD>('estudio/memoria/config', {
                projeto: id, ...patch,
            });
            setConfigMemoria(config);
        }
        catch (e) {
            setErro(erroLegivel(e));
        }
    };
    // porta de apps/web/src/components/MemorySection.tsx:280,298 — sugestões de memória de apps conectados.
    const buscarMemoriaConectores = async () => {
        if (!id)
            return;
        setBuscandoConectores(true);
        try {
            const resultado = await envia<SugestaoConectorOD>('estudio/projeto', {
                acao: 'memoria/conectores/sugerir', projeto: id, opcoes: {},
            });
            setSugestaoConector(resultado);
        }
        catch (e) {
            setErro(erroLegivel(e));
        }
        finally {
            setBuscandoConectores(false);
        }
    };
    // porta de MemorySection.tsx: anotações de revisão geram regras duráveis do projeto.
    const registrarAnotacaoMemoria = async () => {
        const note = anotacaoMemoria.trim();
        if (!id || !note)
            return;
        try {
            const resultado = await envia<ResultadoAnotacaoOD>('estudio/projeto', {
                acao: 'memoria/anotacoes/distilar', projeto: id,
                annotations: [{ note, targetLabel: selecionado || 'Peça do projeto' }],
            });
            setRegrasAnotacao(resultado);
            setAnotacaoMemoria('');
        }
        catch (e) {
            setErro(erroLegivel(e));
        }
    };
    return <section className="criar criar-modulo estudio" aria-label="Estúdio" data-estudio>
    <header className="cm-topo est-topo">
      <a className="k-icone" href="#/criar" aria-label="Voltar ao Criar" title="Voltar ao Criar"><ArrowLeft size={18}/></a>
      <div><span className="criar-sobretitulo">Estúdio nativo · composição Open Design</span><h2>{estado?.projeto.nome || 'Estúdio'}</h2></div>
      {estado && <span className="k-meta est-fase" data-fase={estado.fase}>{FASES[estado.fase] || estado.fase}</span>}
      <button className="k-btn k-btn-sm ml-auto" disabled={ocupado} onClick={() => void atualizarTudo()}><RefreshCw size={15}/>Atualizar</button>
      {estado && <button className="k-btn k-btn-sm" onClick={() => void gerarManifestoExportacao()}>Manifesto de exportação</button>}
    </header>
    {erro && <p role="alert" className="criar-erro est-erro">{erro}</p>}
    {!id ? <div className="est-entrada" data-entrada>
      <div className="est-novo k-card">
        <h3>Um pedido, uma peça inteira.</h3>
        <p>O Estúdio conversa com você, planeja a direção visual e grava os arquivos do projeto (HTML, CSS, JS) neste computador. Cada gravação pede o seu cartão.</p>
        <label className="est-campo">Nome do projeto<input value={nome} maxLength={120} autoComplete="off" onChange={(e) => setNome(e.target.value)}/></label>
        <label className="est-campo">O que vamos criar
          <select value={kind} onChange={(e) => setKind(e.target.value)}>
            {(lista.tipos.some((t) => t.id === kind) ? lista.tipos : [{ id: 'prototype', nome: 'Protótipo de interface' }]).map((t) => <option key={t.id} value={t.id}>{t.nome}</option>)}
          </select></label>
        <label className="est-campo">Sistema de design (opcional)
          <select value={sistema} onChange={(e) => setSistema(e.target.value)}>
            <option value="">Nenhum</option>
            {(sistemas || []).map((s) => <option key={`${s.origem || 'koema'}:${s.id}`} value={s.id}>{s.nome}</option>)}
          </select></label>
        <label className="est-campo">Composição do prompt
          <select value={legado} onChange={(e) => setLegado(e.target.value)}>
            <option value="">OD Next (padrão)</option>
            <option value="slim">Legado slim</option>
            <option value="classic">Legado classic</option>
          </select></label>
        <button className="k-btn k-btn-primary" disabled={ocupado || nome.trim().length < 2} onClick={() => void criar()}><FolderOpen size={16}/>{ocupado ? 'Criando…' : 'Criar projeto'}</button>
        <details className="est-recursos est-importar-novo">
          <summary>Importar projeto existente</summary>
          {seletorPastaNativo ? <button className="k-btn k-btn-sm" disabled={ocupado}
            onClick={() => void selecionarPastaNova()}>Abrir pasta como projeto</button>
            : <label className="est-campo">Abrir pasta como projeto
              <input ref={pastaImportacaoRef} type="file" multiple
                aria-label="Pasta de origem para novo projeto" disabled={ocupado}
                onChange={(e) => {
                    void importarPastaNova(e.currentTarget.files);
                    e.currentTarget.value = '';
                }} />
            </label>}
          <label className="est-campo">Importar ZIP Claude Design
            <input type="file" accept=".zip,application/zip" aria-label="ZIP Claude Design para novo projeto"
              disabled={ocupado} onChange={(e) => {
                  void importarZipNovo(e.currentTarget.files?.[0]);
                  e.currentTarget.value = '';
              }} />
          </label>
        </details>
      </div>
      <div className="est-lista k-card"><h3>Seus projetos</h3>
        {lista.projetos.length ? <ul>{lista.projetos.map((p) => <li key={p.id}><a href={`#/criar/estudio/${encodeURIComponent(p.id)}`}><strong>{p.nome}</strong><span>{rotuloKind(p.kind)} · {FASES[p.fase] || p.fase}</span></a></li>)}</ul>
                : <p>Nenhum projeto ainda. O primeiro nasce do formulário ao lado.</p>}
      </div>
      <SistemasDesignOD sistemas={sistemas} recarregar={recarregarSistemas}/>
      <KitDeMarcaOD aoMudar={async () => { await Promise.all([recarregarSistemas(), carregandoLista()]); }}/>
    </div> : !estado ? <p role="status" className="est-vazio">Abrindo o projeto…</p> : <div className="est-trabalho">
      <aside className="est-conversa k-card" aria-label="Conversa do projeto">
        <div className="est-dialogo" role="log" aria-label="Conversa do projeto" aria-live="polite" data-dialogo>
          <p className="est-assinatura"><SwatchBook size={15} aria-hidden="true"/>Koema · Estúdio</p>
          {(sessao?.mensagens || []).filter((m) => m.texto.trim()).map((m) => <div key={m.seq} className={`est-fala ${m.papel === 'user' ? 'voce' : 'koema'}`} data-papel={m.papel}><span>{m.papel === 'user' ? 'Você' : 'Koema'}</span>{m.papel === 'user' ? <p>{m.texto}</p> : <Md>{m.texto}</Md>}</div>)}
          {rodando && <p role="status" className="est-andamento"><span className="criar-pontos" aria-hidden="true"><i /><i /><i /></span>{frasesDeTurno}</p>}
          {!rodando && sessao && <p role="status" className="k-meta est-ocioso" data-estado-turno={sessao.status}>{frasesDeTurno}</p>}
        </div>
        {pendente && sessao && <div className="est-cartao" data-cartao-estudio><CartaoAprovacao key={pendente.id} a={pendente} h={sessao}/></div>}
        {perguntaPendente && sessao && <div className="est-cartao" data-pergunta-estudio><CartaoPergunta key={perguntaPendente.id} q={perguntaPendente} sessaoId={estado?.sessao}/></div>}
        {formularios.length > 0 && <div className="est-formulario" data-question-form>
          <h3>{formularios.map((f) => f.title || 'Perguntas').join(' · ')}</h3>
          {formularios.map((f) => <div key={f.id} className="est-form-corpo">
            {f.questions.map((q) => q.type === 'direction-cards'
                        ? <CartoesDirecao key={`${f.id}/${q.id}`} q={q} escolhido={typeof respostas['__direcao__'] === 'string' ? respostas['__direcao__'] : ''} mudar={(id) => setRespostas((r) => ({ ...r, __direcao__: id }))}/>
                        : <Campo key={`${f.id}/${q.id}`} q={q} chave={`${f.id}/${q.id}`} valor={respostas[`${f.id}/${q.id}`] ?? ''} mudar={(v) => setRespostas((r) => ({ ...r, [`${f.id}/${q.id}`]: v }))}/>)}
          </div>)}
          <div className="est-acoes"><button className="k-btn k-btn-primary" disabled={ocupado || rodando || faltam.length > 0} onClick={() => void enviarRespostas()}>Enviar respostas</button>
            {faltam.length > 0 && <span className="k-meta">Falta responder {faltam.map((q) => q.label || q.id).join(', ')}.</span>}</div>
        </div>}
        <form className="est-compositor" onSubmit={(e) => { e.preventDefault(); void enviar(); }}>
          <label htmlFor="est-pedido" className="sr-only">Pedido para o Estúdio</label>
          <textarea id="est-pedido" aria-label="Pedido para o Estúdio" rows={3} maxLength={120000} value={pedido} placeholder="Descreva o que quer criar ou mudar…" onChange={(e) => setPedido(e.target.value)} onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                    e.preventDefault();
                    void enviar();
                }
            }}/>
          <div className="est-acoes"><span className="k-meta">Ctrl+Enter envia</span>
            <button type="submit" className="k-btn k-btn-primary" disabled={ocupado || pedido.trim().length < 3} aria-label="Enviar pedido"><Send size={15}/>Enviar</button></div>
        </form>
      </aside>
      <div className="est-previa k-card" aria-label="Prévia do projeto" data-previa>
        <header className="est-previa-topo"><h3>Arquivos do projeto</h3><span className="k-meta">{estado.projeto.kind ? rotuloKind(estado.projeto.kind) : ''}{estado.projeto.sistema ? ` · ${estado.projeto.sistema}` : ''}</span></header>
        <EstudioArtefatosVivos projeto={estado.projeto.id}/>
        {estado.erro && <p role="alert" className="criar-erro">{estado.erro}</p>}
        <details className="est-recursos" open>
          <summary>Skills e plugins do projeto</summary>
          <label className="est-campo">Skill ativa
            <select value={estado.projeto.skillAtiva || ''} onChange={(e) => void ativarSkill(e.target.value)}>
              <option value="">Seleção automática</option>{catalogos.skills.map(s => <option key={s.id} value={s.id}>{s.nome}</option>)}
            </select>
          </label>
          <label className="est-opcao"><input type="checkbox" checked={Boolean(estado.projeto.criticaHabilitada)} onChange={e => void ativarCritica(e.target.checked)}/>Executar Critique Theater após produções completas</label>
          <details><summary>Plugins oficiais ({(estado.projeto.pluginsAtivos || []).length} ativos)</summary>
            <div className="est-plugins">{catalogos.plugins.map(p => <label key={p.id} title={p.descricao}><input type="checkbox" checked={(estado.projeto.pluginsAtivos || []).includes(p.id)} onChange={() => void alternarPlugin(p.id)}/>{p.nome}</label>)}</div>
          </details>
        </details>
        <section className="est-teatro" aria-label="Teatro da crítica" data-critique-theater>
          <h3>Teatro da crítica</h3>
          {!estado.criticas?.length ? <p className="k-meta">Nenhuma corrida registrada.</p> : estado.criticas.map(run => <article key={run.id} className="est-corrida" data-estado={run.estado}>
            <header><strong>{run.estado === 'shipped' ? 'Peça aprovada' : run.estado === 'below_threshold' ? 'Abaixo do limiar' : run.estado}</strong><span>Rodada {run.rodadaEscolhida || run.rodadas.length || '—'} · {run.placar?.composite?.toFixed(1) ?? '—'}/10</span></header>
            <div className="est-ticker" role="img" aria-label={`Placar ${run.placar?.composite ?? 0} de 10; limiar 8`}><i style={{ width: `${Math.max(0, Math.min(100, (run.placar?.composite || 0) * 10))}%` }}/><b /></div>
            {run.rodadas.map(r => <details key={r.n} className="est-rodada" open={r.n === run.rodadaEscolhida}><summary>Rodada {r.n} · composite {Number(r.composite || 0).toFixed(1)} · {r.mustFix} must-fix</summary>
              <div className="est-notas">{(r.avaliacoes || []).map(a => <span key={a.role} data-role={a.role}><strong>{a.role}</strong> {a.score.toFixed(1)}/10</span>)}</div>
              {run.artefato && r.n === run.rodadaEscolhida && <p className="k-meta">Peça escolhida: {run.artefato}</p>}
            </details>)}
          </article>)}
        </section>
        <details className="est-recursos"><summary>Memória deste perfil ({memorias.length})</summary>
          {configMemoria && <>
            <label className="est-opcao">
              <input type="checkbox" checked={configMemoria.enabled} onChange={e => void alternarMemoriaPerfil({ enabled: e.target.checked })}/>
              Incluir memória nos próximos envios
            </label>
            <label className="est-opcao">
              <input type="checkbox" checked={configMemoria.profileEnabled}
                disabled={!configMemoria.enabled}
                onChange={e => void alternarMemoriaPerfil({ profileEnabled: e.target.checked })}/>
              Incluir fatos estruturados do perfil
            </label>
          </>}
          {configMemoria && <label className="est-opcao">
            <input type="checkbox" checked={configMemoria.chatExtractionEnabled} disabled={!configMemoria.enabled} onChange={e => void alternarExtracaoMemoria(e.target.checked)}/>
            Aprender com os turnos deste projeto
          </label>}
          <form className="est-memoria" onSubmit={e => { e.preventDefault(); void guardarMemoria(); }}>
            <input name="nome" value={memoriaNome} maxLength={120}
              onChange={e => setMemoriaNome(e.target.value)} placeholder="Nome da memória"/>
            <select name="tipo" value={memoriaTipo} onChange={e => setMemoriaTipo(e.target.value)}>
              <option value="profile">Profile</option>
              <option value="user">User</option>
              <option value="feedback">Feedback</option>
              <option value="project">Project</option>
              <option value="reference">Reference</option>
              <option value="rule">Verified rule</option>
            </select>
            <input name="texto" value={memoriaItem} maxLength={4000}
              onChange={e => setMemoriaItem(e.target.value)} placeholder="Conteúdo da memória"/>
            <button className="k-btn k-btn-sm"
              disabled={!memoriaNome.trim() || !memoriaItem.trim()}>Guardar</button>
          </form>
          <form className="est-memoria-anotacao" data-memory-annotation onSubmit={(e) => { e.preventDefault(); void registrarAnotacaoMemoria(); }}>
            <label className="est-campo">Anotação sobre a peça
              <textarea aria-label="Anotação sobre a peça" rows={2} maxLength={240} value={anotacaoMemoria} onChange={e => setAnotacaoMemoria(e.target.value)}/>
            </label>
            <button className="k-btn k-btn-sm" disabled={!anotacaoMemoria.trim()}>
              Sugerir regra a partir da anotação
            </button>
          </form>
          {regrasAnotacao && <p className="k-meta" role="status" data-memory-rules>
            {regrasAnotacao.proposals.length
                    ? `Proposta para revisar: ${regrasAnotacao.proposals[0].name}`
                    : 'A anotação não produziu uma regra durável.'}
          </p>}
          <button className="k-btn k-btn-sm" disabled={buscandoConectores || !configMemoria?.enabled} onClick={() => void buscarMemoriaConectores()}>
            {buscandoConectores ? 'Consultando conectores…' : 'Buscar sugestões em apps conectados'}
          </button>
          {sugestaoConector && <div className="est-conectores-resultado" role="status" data-memory-connectors>
            {sugestaoConector.suggestions.length
                    ? <p>{sugestaoConector.suggestions.length} sugestões de memória encontradas.</p>
                    : <p>Nenhum app conectado forneceu conteúdo para sugerir.</p>}
            <span className="k-meta">{sugestaoConector.connectors.map(x => `${x.connectorId}: ${x.status}`).join(' · ')
                    || '0 bytes lidos · LLM não chamado'}</span>
          </div>}
          {memorias.length > 0 && <ul className="est-memoria-itens">{memorias.map(m => <li key={m.id}>{m.texto}</li>)}</ul>}
          <button className="k-btn k-btn-sm" onClick={() => void envia('estudio/projeto', {
            acao: 'memoria/limpar', projeto: id, opcoes: {},
          }).then(carregarMemoria).catch(e => setErro(erroLegivel(e)))}>
            Limpar memória do perfil
          </button>
        </details>
        {opcoes.length === 0 ? <div className="est-previa-vazia"><FileText size={28} strokeWidth={1} aria-hidden="true"/><p>Nenhum arquivo ainda.</p><p className="k-meta">As gravações aprovadas aparecem aqui e podem ser vistas na prévia.</p></div> : <>
          <ul className="est-arquivos" data-arquivos>{opcoes.map((a) => <li key={a}>
            <button aria-pressed={a === selecionado} className={a === selecionado ? 'ativo' : ''}
              onClick={() => {
                  setArquivoAtivo(a);
                  setArquivoAtivoProjeto(estado.projeto.id);
              }}>{a}</button>
          </li>)}</ul>
{manifestoExportacao && <details open data-export-manifest>
            <summary>Manifesto gerado</summary><pre>{manifestoExportacao}</pre>
          </details>}
          {selecionado && /\.(pdf|docx|pptx|xlsx)$/i.test(selecionado)
            ? <EstudioDocumento key={`${selecionado}:${previaEm}`} projeto={estado.projeto.id} arquivo={selecionado}/>
            : selecionado && (
              <EstudioArtefato
                key={`${selecionado}:${previaEm}`}
                arquivo={selecionado}
                versions={versoesArquivo}
                previewHref={urlPreviaProtegida}
                onReadVersion={lerVersaoArquivo}
                onPreparePreview={prepararDocumentoDePrevia}
                url={
                  `/api/k/estudio/arquivo?projeto=${encodeURIComponent(estado.projeto.id)}`
                  + `&caminho=${encodeURIComponent(selecionado)}`
                  + `&k=${encodeURIComponent(estado.chavePrevia || '')}`
                }
              onComment={(texto, alvo) => setComentariosPendentes((lista) => [
                ...lista,
                commentToAttachment({
                  id: crypto.randomUUID(),
                  filePath: alvo?.filePath || selecionado,
                  elementId: alvo?.id,
                  selector: alvo?.selector,
                  label: alvo?.label,
                  note: texto,
                  text: alvo?.text,
                  position: alvo?.position,
                  htmlHint: alvo?.htmlHint,
                  style: alvo?.style,
                }, lista.length + 1),
              ])}
              onExport={exportarArtefato}
              onRestore={restaurarArquivo}
              onSave={async (conteudo) => {
                await envia('estudio/files/versions', {
                  projeto: estado.projeto.id,
                  nome: selecionado,
                  conteudo,
                  promptSource: 'manual',
                });
                setPreviaEm((n) => n + 1);
                await carregarEstado();
              }}
/>
            )}
        </>}
      </div>
    </div>}
  </section>;
}
/** O seletor lê o catálogo OD completo; erro de leitura não derruba a tela. */
function useCatalogoSistemas(): [
    SistemaDesign[] | null,
    () => Promise<void>
] {
    const [sistemas, setSistemas] = useState<SistemaDesign[] | null>(null);
    const recarregar = useCallback(() => pega<SistemaDesign[]>('estudio/sistemas').then(setSistemas, () => setSistemas((s) => s ?? [])), []);
    useEffect(() => { void recarregar(); }, [recarregar]);
    return [sistemas, recarregar];
}
