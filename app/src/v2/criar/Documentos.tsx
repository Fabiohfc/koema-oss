import { marcasDeLeitura } from './marcasDeLeitura';
import { useEffect, useRef, useState, type DragEvent } from 'react';
import { ArrowDown, ArrowLeft, ArrowUp, Download, FileText, GripVertical, Plus, Trash2, Type } from 'lucide-react';
import { comToken, saida } from '../api';
import TabelaDocumento, { estadoDeTabela, type TabelaDados } from './TabelaDocumento';
import { tabelaDeCsv, TETO_CSV } from '../../../servidor/documentos/csv.mjs';
import { numeracao } from '../../../servidor/documentos/listas.mjs';
import ImportarMarkdown, { type PaginaMarkdown } from './ImportarMarkdown';
import ModelosDocumento from './ModelosDocumento';
import HistoricoDocumento from './HistoricoDocumento';
import BlocoIaDocumento, { iaExibivel, novoBlocoIa, type BlocoIa } from './BlocoIaDocumento';
import BlocoDobraDocumento, { type BlocoDobra } from './BlocoDobraDocumento';
import CorpusTxt from './CorpusTxt';
import BlocoReferencia, { EscolherTabela, type BlocoRef } from './BlocoReferencia';
import './documentos.css';

const LISTA = '#/criar/documentos';
const API = '/api/k/docs/';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const TIPOS = { paragrafo: 'Parágrafo', subtitulo: 'Subtítulo', citacao: 'Citação', tarefa: 'Tarefa', marcador: 'Lista com marcador', numerado: 'Lista numerada', codigo: 'Código' } as const; // N3: tarefa marcável; N7: listas e código
type Tipo = keyof typeof TIPOS;
const OPCOES = Object.keys(TIPOS) as Tipo[];
const tipoValido = (valor: unknown) => typeof valor === 'string' && Object.hasOwn(TIPOS, valor);
type BlocoTexto = { blockId: string; tipo: Tipo; texto: string; feita?: boolean; nivel?: number; linguagem?: string }; // feita só na tarefa; nivel só em lista; linguagem só em código
const umaLinha = (t: string) => t === 'tarefa' || t === 'marcador' || t === 'numerado';
const textoExibivel = (b: Record<string, unknown>) => tipoValido(b.tipo) && (b.tipo === 'tarefa' ? typeof b.feita === 'boolean' : b.feita === undefined)
  && (b.tipo === 'marcador' || b.tipo === 'numerado' ? Number.isInteger(b.nivel) : b.nivel === undefined) && (b.tipo === 'codigo' ? typeof b.linguagem === 'string' : b.linguagem === undefined);
const paraTipo = (b: BlocoTexto, tipo: Tipo, texto: string): BlocoTexto => tipo === 'tarefa'
  ? { blockId: b.blockId, tipo, texto: texto.replace(/\n/g, ' '), feita: b.tipo === 'tarefa' && b.feita === true }
  : tipo === 'marcador' || tipo === 'numerado' ? { blockId: b.blockId, tipo, texto: texto.replace(/\n/g, ' '), nivel: b.nivel ?? 0 }
  : tipo === 'codigo' ? { blockId: b.blockId, tipo, texto, linguagem: b.linguagem ?? '' }
  : { blockId: b.blockId, tipo, texto };
type BlocoTabela = { blockId: string; tipo: 'tabela'; texto: ''; tabela: TabelaDados };
type Bloco = BlocoTexto | BlocoTabela | BlocoIa | BlocoDobra | BlocoRef; // N2: bloco de IA; N4: dobra; N8: referência
const novaDobra = (blockId: string): BlocoDobra => ({ blockId, tipo: 'dobra', texto: '', corpo: '' });
const refExibivel = (b: Record<string, unknown>) => b.tipo === 'referencia' && b.texto === '' && objeto(b.ref) && typeof b.ref.docId === 'string' && typeof b.ref.blockId === 'string';
const dobraExibivel = (b: Record<string, unknown>) => b.tipo === 'dobra' && typeof b.texto === 'string' && typeof b.corpo === 'string';
const objeto = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
function tabelaExibivel(x: unknown) {
  return objeto(x) && ((x.versao === 1 && x.quadro === undefined) ||
    (x.versao === 2 && objeto(x.quadro) && typeof x.quadro.campoId === 'string')) && (x.data === null || (objeto(x.data) &&
    typeof x.data.campoId === 'string' && typeof x.data.rotulo === 'string')) &&
    Array.isArray(x.linhas) && x.linhas.every(l => objeto(l) && typeof l.linhaId === 'string' &&
      typeof l.titulo === 'string' && (l.data === null || typeof l.data === 'string') &&
      (x.versao === 1 ? l.estado === undefined : estadoDeTabela(l.estado)));
}
type SeletorTipo = { docId: string; blockId: string; porBarra: boolean };
type Meta = { docId: string; titulo: string; rev: number; frenteId: null; atualizadoEm: string };
export type Documento = Meta & { schemaVersion: 1; blocos: Bloco[] };
type Arraste = { docId: string; rev: number; ordem: string[]; origem: string; foco: HTMLElement | null };
type Alvo = { id: string; lado: 'antes' | 'depois' };
type Recibo = { docId: string; rev: number };

const uuid = () => crypto.randomUUID().toLowerCase();
const normaliza = (texto: string) => texto.replace(/\r\n?/g, '\n');
const renderRev = (rev: number) => `Revisão ${rev}`;

function revisaoExibivel(d: unknown, id: string, rev: number): d is Documento {
  return objeto(d) && d.schemaVersion === 1 && d.docId === id && d.rev === rev && typeof d.titulo === 'string' &&
    Array.isArray(d.blocos) && d.blocos.every((b: unknown) => objeto(b) && typeof b.blockId === 'string' &&
      typeof b.texto === 'string' && (textoExibivel(b) || iaExibivel(b) || dobraExibivel(b) || refExibivel(b) || (b.tipo === 'tabela' && b.texto === '' && tabelaExibivel(b.tabela))));
}

async function envia(operacao: 'criar' | 'salvar' | 'restaurar', corpo: object) {
  const res = await comToken(API + operacao, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(corpo),
  });
  const dado = await res.json();
  return { status: res.status, dado };
}

function ehRecibo(d: Recibo | null, rev: number, id?: string): d is Recibo {
  return !!d && typeof d.docId === 'string' && UUID.test(d.docId) && (!id || d.docId === id) && d.rev === rev;
}

function mensagemErro(codigo: string, operacao: 'criar' | 'salvar' | 'abrir') {
  switch (codigo) {
    case 'documentos_migracao_necessaria': return 'Este perfil tem documentos no armazenamento anterior. Para abri-los, é necessária uma migração.';
    case 'documentos_caminho_invalido': return 'Não foi possível verificar o armazenamento privado deste perfil.';
    case 'revisao_divergente': return 'Outra revisão foi salva. Suas alterações continuam aqui.';
    case 'op_id_reutilizado': return 'Este pedido já foi usado com outros dados. Confirme o documento antes de fazer outra tentativa.';
    case 'modo_somente_leitura': return 'Esta janela está em modo somente leitura.';
    case 'entrada_invalida': return 'Confira o título e os blocos. O título precisa caber em uma linha.';
    case 'limite_documento': return 'O documento excede o limite de tamanho. Reduza o título ou os blocos.';
    case 'espaco_documentos': return 'O espaço local de Documentos está cheio. Suas alterações continuam aqui.';
    default:
      if (operacao === 'abrir') return 'Não foi possível abrir Documentos. Tente novamente.';
      return operacao === 'salvar'
        ? 'Ainda não confirmei o salvamento. Suas alterações continuam aqui. Tente salvar novamente.'
        : 'Ainda não confirmei a criação. Tente novamente nesta tela.';
  }
}

type PreviaCsv = { docId: string; rev: number; tabela: TabelaDados };
function erroCsvDe(e: unknown) {
  const codigo = objeto(e) ? e.codigo ?? e.erro : '';
  const linha = objeto(e) && typeof e.linha === 'number' && Number.isInteger(e.linha) && e.linha >= 1 && e.linha <= 66 ? e.linha : null;
  const coluna = objeto(e) && typeof e.coluna === 'number' && Number.isInteger(e.coluna) && e.coluna >= 1 && e.coluna <= 3 ? e.coluna : null;
  const local = linha ? ' Linha ' + linha + (coluna ? ', coluna ' + coluna : '') + '.' : '';
  if (codigo === 'csv_formula') return 'CSV recusado. Um campo pode ser interpretado como fórmula em planilha.' + local;
  if (codigo === 'csv_limite') return 'CSV acima do limite de 64 linhas de dados ou 16 KiB.';
  if (codigo === 'csv_formato') return 'CSV inválido. Use UTF-8, a primeira coluna Título e uma coluna de data opcional.' + local;
  if (codigo === 'revisao_divergente') return 'A revisão mudou. Abra o documento atual para exportar o CSV.';
  return 'Não foi possível preparar o CSV.';
}

export default function Documentos({ rota }: { rota: string }) {
  const lista = rota === LISTA;
  const trecho = rota.startsWith(LISTA + '/') ? rota.slice(LISTA.length + 1) : '';
  const id = UUID.test(trecho) ? trecho : null;
  const [itens, setItens] = useState<Meta[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [doc, setDoc] = useState<Documento | null>(null);
  const [titulo, setTitulo] = useState('');
  const [blocos, setBlocos] = useState<Bloco[]>([]);
  const [sujo, setSujo] = useState(false);
  const [semEscrita, setSemEscrita] = useState(true);
  const [lendo, setLendo] = useState(false);
  const [mutando, setMutando] = useState(false);
  const [revSalva, setRevSalva] = useState<number | null>(null);
  const [divergente, setDivergente] = useState(false);
  const [erro, setErro] = useState('');
  const [historicoAberto, setHistoricoAberto] = useState(false);
  const botaoHistorico = useRef<HTMLButtonElement | null>(null);
  const ultimoRestauro = useRef<{ chave: string; opId: string } | null>(null);
  const [exportando, setExportando] = useState(false);
  const [erroExportar, setErroExportar] = useState(false);
  const [previaCsv, setPreviaCsv] = useState<PreviaCsv | null>(null);
  const [erroCsv, setErroCsv] = useState('');
  const arquivoCsv = useRef<HTMLInputElement | null>(null);
  const botaoCsv = useRef<HTMLButtonElement | null>(null);
  const confirmarCsv = useRef<HTMLButtonElement | null>(null);
  const leituraCsv = useRef(0);
  const pendenciaCsv = useRef<PreviaCsv | null>(null);
  const [seletorTipo, setSeletorTipo] = useState<SeletorTipo | null>(null);
  const [escolhendoTabela, setEscolhendoTabela] = useState(false); // N8
  const [focoTabela, setFocoTabela] = useState<string | null>(null);
  const primeiraOpcao = useRef<HTMLButtonElement | null>(null);
  const camposBloco = useRef(new Map<string, HTMLTextAreaElement>());
  const vigente = useRef(false);
  const leitura = useRef<AbortController | null>(null);
  const exportacao = useRef<AbortController | null>(null);
  const trava = useRef(false);
  // Guardar a intenção, não a promise rejeitada. A próxima ação explícita
  // envia de novo o mesmo ID se o primeiro retorno não foi confirmado.
  const ultima = useRef<{ chave: string; opId: string } | null>(null);

  function cancelarExportacao() {
    const ctrl = exportacao.current;
    exportacao.current = null;
    if (ctrl) {
      ctrl.abort();
      setExportando(false);
    }
  }

  const arraste = useRef<Arraste | null>(null);
  const partida = useRef<{ alca: HTMLButtonElement; foco: HTMLElement | null } | null>(null);
  const [alvo, setAlvo] = useState<Alvo | null>(null);

  function cancelarArraste() {
    arraste.current = null;
    setAlvo(null);
  }

  useEffect(() => {
    cancelarArraste();
  }, [rota, doc, blocos, semEscrita, lendo, mutando, divergente]);

  useEffect(() => {
    const tecla = (e: KeyboardEvent) => { if (e.key === 'Escape') cancelarArraste(); };
    const ocultar = () => { if (document.hidden) cancelarArraste(); };
    window.addEventListener('keydown', tecla, true);
    window.addEventListener('blur', cancelarArraste);
    window.addEventListener('drop', cancelarArraste);
    window.addEventListener('dragend', cancelarArraste);
    document.addEventListener('visibilitychange', ocultar);
    return () => {
      arraste.current = null;
      window.removeEventListener('keydown', tecla, true);
      window.removeEventListener('blur', cancelarArraste);
      window.removeEventListener('drop', cancelarArraste);
      window.removeEventListener('dragend', cancelarArraste);
      document.removeEventListener('visibilitychange', ocultar);
    };
  }, []);

  function arrasteValido() {
    const a = arraste.current;
    return a && vigente.current && !trava.current && !lendo && !mutando && !semEscrita && !divergente
      && doc?.docId === id && a.docId === id && a.rev === doc.rev
      && a.ordem.length === blocos.length
      && blocos.every((b, i) => UUID.test(b.blockId) && b.blockId === a.ordem[i])
      && new Set(a.ordem).size === a.ordem.length && a.ordem.includes(a.origem) ? a : null;
  }

  function iniciarArraste(e: DragEvent<HTMLButtonElement>, origem: string) {
    cancelarArraste();
    const anterior = partida.current;
    partida.current = null;
    const ordem = blocos.map(b => b.blockId);
    if (!e.isTrusted || !doc || doc.docId !== id || !vigente.current || trava.current
      || lendo || mutando || semEscrita || divergente || !ordem.includes(origem)
      || !ordem.every(x => UUID.test(x)) || new Set(ordem).size !== ordem.length) {
      e.preventDefault(); return;
    }
    const ativo = document.activeElement;
    const foco = anterior?.alca === e.currentTarget ? anterior.foco : ativo instanceof HTMLElement ? ativo : null;
    arraste.current = { docId: doc.docId, rev: doc.rev, ordem, origem, foco };
    // Não bloquear a ação padrão do mousedown, necessária para o drag nativo.
    // Se esse mousedown focou a alça, devolver o foco anterior quando começar.
    if (foco?.isConnected && ativo === e.currentTarget && foco !== document.body && foco !== ativo) {
      foco.focus({ preventScroll: true });
    }
    e.dataTransfer.clearData();
    e.dataTransfer.setData('application/x-koema-bloco', 'koema-bloco');
    e.dataTransfer.effectAllowed = 'move';
  }

  function destino(e: DragEvent<HTMLDivElement>, destinoId: string): Alvo | null {
    const a = arrasteValido();
    if (!a || a.origem === destinoId || !a.ordem.includes(destinoId)) return null;
    const area = e.currentTarget.getBoundingClientRect();
    return { id: destinoId, lado: e.clientY < area.top + area.height / 2 ? 'antes' : 'depois' };
  }

  function sobreBloco(e: DragEvent<HTMLDivElement>, destinoId: string) {
    const proximo = destino(e, destinoId);
    if (!proximo) { setAlvo(null); return; }
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    setAlvo(anterior => anterior?.id === proximo.id && anterior.lado === proximo.lado ? anterior : proximo);
  }

  function soltarBloco(e: DragEvent<HTMLDivElement>, destinoId: string) {
    const a = arrasteValido(), fim = destino(e, destinoId);
    cancelarArraste();
    if (!e.isTrusted || !a || !fim) return;
    e.preventDefault();
    const nova = blocos.filter(b => b.blockId !== a.origem);
    const indice = nova.findIndex(b => b.blockId === fim.id) + (fim.lado === 'depois' ? 1 : 0);
    nova.splice(indice, 0, blocos.find(b => b.blockId === a.origem)!);
    if (nova.every((b, i) => b.blockId === a.ordem[i])) return;
    setBlocos(nova); muda();
    // React pode reinserir o nó focado ao mudar sua posição no DOM.
    if (a.foco) requestAnimationFrame(() => {
      if (a.foco?.isConnected && document.activeElement === document.body) a.foco.focus({ preventScroll: true });
    });
  }

  async function ler(proximo?: string) {
    limpaCsv();
    setSeletorTipo(null);
    setFocoTabela(null);
    cancelarExportacao();
    cancelarArraste();
    leitura.current?.abort();
    const ctrl = new AbortController();
    leitura.current = ctrl;
    setLendo(true);
    setErro('');
    setErroExportar(false);
    try {
      const rotaApi = lista ? 'listar' + (proximo ? '?cursor=' + encodeURIComponent(proximo) : '') : 'ler?id=' + id;
      const res = await comToken(API + rotaApi, { signal: ctrl.signal });
      const d = await res.json();
      if (ctrl.signal.aborted) return;
      if (!res.ok) {
        setErro(!lista && res.status === 404 ? 'Documento não encontrado.' : mensagemErro(d?.erro, 'abrir'));
        return;
      }
      setSemEscrita(res.headers.get('x-koema-docs-somente-leitura') !== '0');
      if (lista) {
        const novos = d.itens as Meta[];
        setItens(anterior => proximo ? [...(anterior || []), ...novos.filter(n => !anterior?.some(a => a.docId === n.docId))] : novos);
        setCursor(d.proximoCursor);
      } else {
        if (d.schemaVersion !== 1 || d.docId !== id || !Number.isSafeInteger(d.rev) || !Array.isArray(d.blocos)
          || !d.blocos.every((b: unknown) => objeto(b) && (textoExibivel(b) || iaExibivel(b) || dobraExibivel(b) || refExibivel(b) ||
            (b.tipo === 'tabela' && b.texto === '' && tabelaExibivel(b.tabela))))) throw Error();
        setDoc(d); setTitulo(d.titulo); setBlocos(d.blocos);
        setSujo(false); setDivergente(false); setRevSalva(null); ultima.current = null;
      }
      return true;
    } catch {
      if (!ctrl.signal.aborted) setErro('Não foi possível abrir Documentos. Tente novamente.');
    } finally {
      if (!ctrl.signal.aborted) setLendo(false);
    }
  }

  useEffect(() => {
    vigente.current = true;
    if (lista || id) void ler();
    return () => {
      vigente.current = false;
      leituraCsv.current++;
      pendenciaCsv.current = null;
      leitura.current?.abort();
      exportacao.current?.abort();
      exportacao.current = null;
    };
    // O wrapper dá ao componente uma chave por rota.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rota]);

  useEffect(() => {
    if (!sujo) return;
    const pede = (destino: string) => {
      if (!trava.current && window.confirm('Descartar as alterações não salvas neste documento?')) {
        if (saida.pede === pede) saida.pede = null;
        window.location.hash = destino;
      }
    };
    const antes = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    saida.de = rota; saida.pede = pede;
    window.addEventListener('beforeunload', antes);
    return () => {
      if (saida.pede === pede) saida.pede = null;
      window.removeEventListener('beforeunload', antes);
    };
  }, [sujo, rota]);

  function limpaCsv() {
    leituraCsv.current++;
    pendenciaCsv.current = null;
    setPreviaCsv(null); setErroCsv('');
  }

  function muda() { limpaCsv(); cancelarExportacao(); setErroExportar(false); setSujo(true); setRevSalva(null); }

  async function exportar(bloco?: string, formato?: 'pdf' | 'html' | 'png' | 'snapshot') {
    if (!doc || doc.docId !== id || lendo || mutando || sujo || divergente || exportacao.current) return;
    const ctrl = new AbortController();
    const continuaAqui = () => vigente.current && exportacao.current === ctrl &&
      !ctrl.signal.aborted && window.location.hash === rota;
    exportacao.current = ctrl;
    setExportando(true);
    setErroExportar(false); setErroCsv('');
    try {
      const args = new URLSearchParams({ id: doc.docId, rev: String(doc.rev) });
      if (bloco) { args.set('formato', 'csv'); args.set('bloco', bloco); }
      else if (formato) args.set('formato', formato);
      const arquivo = bloco ? ['text/csv', 'tabela.csv'] :
        formato === 'pdf' ? ['application/pdf', 'documento.pdf'] :
        formato === 'html' ? ['text/html', 'documento.html'] :
        formato === 'png' ? ['image/png', 'documento.png'] :
        formato === 'snapshot' ? ['application/json', 'documento.snapshot.json'] : ['text/markdown', 'documento.md'];
      const res = await comToken(API + 'exportar?' + args, { signal: ctrl.signal, redirect: 'error' });
      if (!res.ok && bloco) {
        const resposta = await res.json();
        if (continuaAqui()) setErroCsv(erroCsvDe(resposta));
        return;
      }
      if (!res.ok || res.headers.get('content-type')?.split(';')[0] !== arquivo[0]) throw Error();
      const blob = await res.blob();
      if (!continuaAqui()) return;
      const url = URL.createObjectURL(blob);
      try {
        Object.assign(document.createElement('a'), { href: url, download: arquivo[1] }).click();
      } finally {
        window.setTimeout(() => URL.revokeObjectURL(url), 2000);
      }
    } catch {
      if (continuaAqui()) {
        if (bloco) setErroCsv(erroCsvDe(null));
        else setErroExportar(true);
      }
    } finally {
      if (exportacao.current === ctrl) {
        exportacao.current = null;
        if (vigente.current) setExportando(false);
      }
    }
  }

  function mover(i: number, delta: number) {
    setBlocos(atuais => {
      const nova = atuais.slice(), j = i + delta;
      if (j < 0 || j >= nova.length) return atuais;
      [nova[i], nova[j]] = [nova[j], nova[i]];
      return nova;
    });
    muda();
  }

  async function gravar(operacao: 'criar' | 'salvar', markdown?: PaginaMarkdown) {
    cancelarArraste();
    if (trava.current || lendo || semEscrita || (operacao === 'salvar' && (!doc || !sujo || divergente))) return;
    limpaCsv();
    setSeletorTipo(null);
    const corpo = operacao === 'criar' ? (markdown ?? {}) : {
      docId: doc!.docId, baseRev: doc!.rev, titulo: normaliza(titulo).trim(),
      blocos: blocos.map(b => b.tipo === 'tabela' ? b : { ...b, texto: normaliza(b.texto) }),
    };
    const chave = JSON.stringify([operacao, corpo]);
    const opId = ultima.current?.chave === chave ? ultima.current.opId : uuid();
    ultima.current = { chave, opId };
    trava.current = true;
    setMutando(true); setErro('');
    try {
      const { status, dado } = await envia(operacao, { ...corpo, opId });
      if (!vigente.current) return;
      if (operacao === 'criar' && status === 201 && ehRecibo(dado, 1)) {
        ultima.current = null;
        window.location.hash = LISTA + '/' + dado.docId;
      } else if (operacao === 'salvar' && doc && status === 200 && ehRecibo(dado, doc.rev + 1, doc.docId)) {
        if (!('titulo' in corpo) || !corpo.titulo || !corpo.blocos) throw Error();
        const confirmado = { ...doc, rev: dado.rev, titulo: corpo.titulo, blocos: corpo.blocos };
        ultima.current = null;
        setDoc(confirmado); setSujo(false); setTitulo(confirmado.titulo); setBlocos(confirmado.blocos); setRevSalva(dado.rev);
      } else {
        if (dado?.erro === 'revisao_divergente') setDivergente(true);
        if (dado?.erro === 'modo_somente_leitura') setSemEscrita(true);
        setErro(mensagemErro(dado?.erro, operacao));
      }
    } catch {
      if (vigente.current) setErro(mensagemErro('', operacao));
    } finally {
      trava.current = false;
      if (vigente.current) setMutando(false);
    }
  }

  function fecharHistorico() {
    setHistoricoAberto(false);
    requestAnimationFrame(() => {
      if (vigente.current && window.location.hash === rota) botaoHistorico.current?.focus({ preventScroll: true });
    });
  }

  async function restaurar(alvoRev: number) {
    if (!doc || doc.docId !== id || !vigente.current || window.location.hash !== rota || trava.current ||
        lendo || mutando || semEscrita || sujo || divergente || exportando || alvoRev >= doc.rev) return;
    cancelarArraste();
    limpaCsv(); setSeletorTipo(null);
    const corpo = { docId: doc.docId, baseRev: doc.rev, alvoRev };
    const chave = JSON.stringify(corpo);
    const opId = ultimoRestauro.current?.chave === chave ? ultimoRestauro.current.opId : uuid();
    ultimoRestauro.current = { chave, opId };
    trava.current = true;
    setMutando(true); setErro('');
    try {
      const { status, dado } = await envia('restaurar', { ...corpo, opId });
      if (!vigente.current) return;
      if (status === 200 && ehRecibo(dado, doc.rev + 1, doc.docId)) {
        if (await ler()) {
          ultimoRestauro.current = null;
          fecharHistorico();
        }
      } else if (dado?.erro === 'revisao_divergente' || dado?.erro === 'op_id_reutilizado') {
        setDivergente(true);
        setErro('A revisão mudou. Recarregue o documento antes de restaurar.');
      } else if (dado?.erro === 'modo_somente_leitura' || dado?.erro === 'espaco_documentos') {
        if (dado.erro === 'modo_somente_leitura') setSemEscrita(true);
        setErro(mensagemErro(dado.erro, 'salvar'));
      } else {
        throw Error();
      }
    } catch {
      if (vigente.current) setErro('Ainda não confirmei a restauração. Confira a prévia e tente novamente.');
    } finally {
      trava.current = false;
      if (vigente.current) setMutando(false);
    }
  }

  const ocupado = lendo || mutando;
  const podeEscolher = !semEscrita && !ocupado && !divergente && !!doc && doc.docId === id;
  useEffect(() => {
    if (previaCsv && podeEscolher) confirmarCsv.current?.focus();
  }, [previaCsv, podeEscolher]);

  async function prepararCsv(arquivo: File) {
    limpaCsv();
    if (!podeEscolher || !doc || !vigente.current || trava.current || blocos.length >= 256) return;
    const esperado = leituraCsv.current;
    const continuaAqui = () => vigente.current && leituraCsv.current === esperado && !trava.current && window.location.hash === rota;
    try {
      if (arquivo.size > TETO_CSV) throw { codigo: 'csv_limite' };
      const dado = tabelaDeCsv(new Uint8Array(await arquivo.arrayBuffer()));
      if (!continuaAqui()) return;
      const tabela: TabelaDados = { versao: 1, data: dado.data === null ? null : { campoId: uuid(), rotulo: dado.data },
        linhas: dado.linhas.map(r => ({ linhaId: uuid(), ...r })) };
      if (new TextEncoder().encode(JSON.stringify(tabela)).byteLength > TETO_CSV) throw { codigo: 'csv_limite' };
      const previa = { docId: doc.docId, rev: doc.rev, tabela };
      pendenciaCsv.current = previa;
      setPreviaCsv(previa);
    } catch (e) {
      if (continuaAqui()) setErroCsv(erroCsvDe(e));
    }
  }

  function adicionarCsv() {
    const p = pendenciaCsv.current;
    if (!p || !podeEscolher || !vigente.current || trava.current || !doc || doc.docId !== p.docId ||
        doc.rev !== p.rev || window.location.hash !== rota || blocos.length >= 256) return;
    const blockId = uuid();
    setBlocos(b => [...b, { blockId, tipo: 'tabela', texto: '', tabela: p.tabela }]);
    setFocoTabela(blockId);
    muda();
  }

  const seletorVisivel = podeEscolher && seletorTipo && seletorTipo.docId === id ? seletorTipo.blockId : null;
  const numeros = numeracao(blocos as { tipo: string; nivel?: number }[]); // N7: número de cada item de lista numerada

  useEffect(() => {
    if (seletorVisivel) primeiraOpcao.current?.focus({ preventScroll: true });
  }, [seletorVisivel]);

  function fechaTipos(blockId: string) {
    setSeletorTipo(null);
    camposBloco.current.get(blockId)?.focus({ preventScroll: true });
  }

  function escolheTipo(b: BlocoTexto, tipo: Tipo) {
    if (!podeEscolher || !vigente.current || trava.current || seletorVisivel !== b.blockId) return;
    const texto = seletorTipo?.porBarra && b.texto === '/' ? '' : b.texto;
    if (tipo !== b.tipo || texto !== b.texto) {
      setBlocos(atuais => atuais.map(atual => atual.blockId === b.blockId && atual.tipo !== 'tabela' && atual.tipo !== 'ia' && atual.tipo !== 'dobra' && atual.tipo !== 'referencia' ? paraTipo(atual, tipo, texto) : atual));
      muda();
    }
    fechaTipos(b.blockId);
  }

  function adicionarTabela() {
    if (!podeEscolher || trava.current || !vigente.current) return;
    const blockId = uuid();
    setBlocos(atuais => atuais.length >= 256 ? atuais : [...atuais,
      { blockId, tipo: 'tabela', texto: '', tabela: { versao: 1, data: null, linhas: [] } }]);
    setFocoTabela(blockId);
    muda();
  }

  function alterarTabela(blockId: string, fn: (atual: TabelaDados) => TabelaDados) {
    if (!podeEscolher || trava.current || !vigente.current) return;
    setBlocos(atuais => atuais.map(b => b.blockId === blockId && b.tipo === 'tabela' ?
      { ...b, tabela: fn(b.tabela) } : b));
    muda();
  }

  if (!lista && !id) return <section className="docs-surface" data-docs aria-label="Documentos">
    <h2>Endereço inválido</h2><a href={LISTA} className="k-btn">Voltar à lista</a>
  </section>;

  if (lista) return <section className="docs-surface" data-docs aria-labelledby="docs-lista-titulo">
    <a href="#/criar" className="docs-voltar"><ArrowLeft size={16} aria-hidden="true" /> Criar</a>
    <header className="docs-header">
      <div><h2 id="docs-lista-titulo">Documentos</h2><p>Texto em blocos, salvo neste perfil.</p></div>
      {!semEscrita && <button type="button" className="k-btn k-btn-primary" data-docs-novo disabled={ocupado}
        onClick={() => void gravar('criar')}><Plus size={16} aria-hidden="true" />{mutando ? 'Criando…' : 'Novo documento'}</button>}
    </header>
    {!semEscrita && <ImportarMarkdown ocupado={ocupado} criar={pagina => void gravar('criar', pagina)} />}
    <CorpusTxt />
    {!semEscrita && <ModelosDocumento ocupado={ocupado} criar={pagina => void gravar('criar', pagina)} />}
    {erro && <p className="docs-erro" role="alert">{erro}</p>}
    {lendo && <p className="docs-meta" role="status">Abrindo lista…</p>}
    {itens?.length === 0 && !lendo && <div className="docs-vazio"><FileText size={24} aria-hidden="true" />
      <div><strong>Nenhum documento ainda</strong><p>{semEscrita ? 'Esta janela está em modo somente leitura.' : 'Crie um documento para começar a escrever.'}</p></div>
    </div>}
    {itens && itens.length > 0 && <ul className="docs-lista">{itens.map(it => <li key={it.docId}>
      <a href={LISTA + '/' + it.docId}><FileText size={16} aria-hidden="true" /><span>{it.titulo}</span><small>{renderRev(it.rev)}</small></a>
    </li>)}</ul>}
    {cursor && <button className="k-btn" type="button" disabled={ocupado} onClick={() => void ler(cursor)}>Mais documentos</button>}
    {!itens && erro && <button className="k-btn" type="button" disabled={ocupado} onClick={() => void ler()}>Tentar abrir de novo</button>}
  </section>;

  return <section className="docs-surface" data-docs aria-label="Editor de documentos" onKeyDown={e => {
    if (e.key === 'Escape' && seletorVisivel) {
      e.preventDefault(); e.stopPropagation(); fechaTipos(seletorVisivel);
    }
  }}>
    <header className="docs-header docs-editor-barra">
      <a href={LISTA} className="docs-voltar"><ArrowLeft size={16} aria-hidden="true" /> Documentos</a>
      {doc && <p className="docs-meta" aria-live="polite">
        {revSalva ? <strong>Salvo · </strong> : sujo ? 'Alterações não salvas · ' : semEscrita ? 'Somente leitura · ' : ''}
        {renderRev(doc.rev)}
      </p>}
    </header>
    {doc && <button type="button" className="k-btn" aria-label={'Exportar PDF · revisão ' + doc.rev}
      disabled={ocupado || exportando || sujo || divergente} onClick={() => void exportar(undefined, 'pdf')}>
      <Download size={16} aria-hidden="true" /> Exportar PDF
    </button>}
    {doc && <button type="button" className="k-btn" data-docs-exportar
      aria-label={'Exportar Markdown · revisão ' + doc.rev} disabled={ocupado || exportando || sujo || divergente}
      onClick={() => void exportar()}><Download size={16} aria-hidden="true" />
      {exportando ? 'Exportando…' : 'Exportar Markdown'}
    </button>}
    {doc && ([['html', 'HTML'], ['png', 'PNG'], ['snapshot', 'Snapshot JSON']] as const).map(([formato, nome]) =>
      <button key={formato} type="button" className="k-btn" aria-label={'Exportar ' + nome + ' · revisão ' + doc.rev}
        disabled={ocupado || exportando || sujo || divergente} onClick={() => void exportar(undefined, formato)}>
        <Download size={16} aria-hidden="true" /> Exportar {nome}
      </button>)}
    {doc && <button type="button" className="k-btn" ref={botaoHistorico} aria-expanded={historicoAberto}
      disabled={ocupado} onClick={() => historicoAberto ? fecharHistorico() : setHistoricoAberto(true)}>Histórico de revisões</button>}
    {doc && historicoAberto && <HistoricoDocumento key={doc.docId + ':' + doc.rev} atual={doc} ocupado={ocupado || exportando}
      semEscrita={semEscrita} podeRestaurar={!semEscrita && !sujo && !divergente && doc.docId === id}
      validar={revisaoExibivel} restaurar={rev => void restaurar(rev)} fechar={fecharHistorico} />}
    {erroCsv && <div className="docs-erro" role="alert">{erroCsv}</div>}
    {erroExportar && <div className="docs-erro" role="alert">Não foi possível exportar esta revisão.</div>}
    {erro && <div className="docs-erro" role="alert">{erro}</div>}
    {lendo && <p className="docs-meta" role="status">Abrindo documento…</p>}
    {!doc && erro && <button type="button" className="k-btn" disabled={ocupado} onClick={() => void ler()}>Tentar abrir de novo</button>}
    {doc && <>
      <div className="docs-pagina">
        <label className="docs-meta" htmlFor="docs-titulo">Título</label>
        <input id="docs-titulo" className="docs-titulo" data-docs-titulo type="text" value={titulo}
          autoComplete="off" readOnly={semEscrita || ocupado} onChange={e => { setTitulo(e.target.value); muda(); }} />
        <div className="docs-blocos" onDragLeave={e => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setAlvo(null);
        }}>
          {blocos.map((b, i) => <div className="docs-bloco" data-docs-bloco={b.blockId} data-docs-tipo={b.tipo} key={b.blockId}
            data-docs-queda={alvo?.id === b.blockId ? alvo.lado : undefined}
            onDragOver={e => sobreBloco(e, b.blockId)} onDrop={e => soltarBloco(e, b.blockId)}>
            <span className="docs-ordinal" aria-hidden="true">{i + 1}</span>
            {b.tipo === 'tabela' ? <TabelaDocumento indice={i + 1} valor={b.tabela} editavel={podeEscolher} comentarios={{ docId: doc.docId, podeEscrever: !semEscrita }}
              autoFoco={focoTabela === b.blockId} mudar={fn => alterarTabela(b.blockId, fn)}
              acoesCsv={b.tabela.versao === 1 && !sujo && !divergente && <button type="button" className="k-btn"
                aria-label={'Exportar CSV · tabela ' + (i + 1) + ' · revisão ' + doc.rev} disabled={ocupado || exportando}
                onClick={() => void exportar(b.blockId)}><Download size={15} aria-hidden="true" /> Exportar CSV</button>} />
            : b.tipo === 'ia' ? <BlocoIaDocumento b={b} indice={i + 1} docId={doc.docId} rev={doc.rev} sujo={sujo || divergente} editavel={!semEscrita && !ocupado}
              mudar={novo => { setBlocos(atuais => atuais.map(x => x.blockId === b.blockId ? novo : x)); muda(); }} />
            : b.tipo === 'referencia' ? <BlocoReferencia b={b} indice={i + 1} />
            : b.tipo === 'dobra' ? <BlocoDobraDocumento b={b} indice={i + 1} editavel={!semEscrita && !ocupado}
              mudar={novo => { setBlocos(atuais => atuais.map(x => x.blockId === b.blockId ? novo : x)); muda(); }} />
            : (() => {
              if (semEscrita && b.tipo !== 'tarefa' && b.tipo !== 'codigo' && b.tipo !== 'marcador' && b.tipo !== 'numerado') { // código e itens de lista seguem o ramo próprio (número, recuo, texto literal); marcas só nos demais
                const marcas = marcasDeLeitura(b.texto);
                if (marcas) return <div className="docs-texto docs-marcas-leitura">{marcas}</div>;
              }
              const campo = <textarea className={'docs-texto' + (b.tipo === 'tarefa' && b.feita ? ' docs-feita' : '') + (b.tipo === 'codigo' ? ' docs-codigo' : '')} data-docs-texto value={b.texto} rows={umaLinha(b.tipo) ? 1 : b.tipo === 'subtitulo' ? 2 : b.tipo === 'codigo' ? 5 : 3}
              ref={el => { if (el) camposBloco.current.set(b.blockId, el); else camposBloco.current.delete(b.blockId); }}
              placeholder={b.tipo === 'tarefa' ? 'Escreva uma tarefa…' : umaLinha(b.tipo) ? 'Escreva um item…' : b.tipo === 'codigo' ? 'Cole ou escreva o código…' : b.tipo === 'paragrafo' ? 'Escreva um parágrafo…' : b.tipo === 'subtitulo' ? 'Escreva um subtítulo…' : 'Escreva uma citação…'}
              aria-label={TIPOS[b.tipo] + ' ' + (i + 1)} readOnly={semEscrita || ocupado} onChange={e => {
                const texto = umaLinha(b.tipo) ? e.target.value.replace(/\n/g, ' ') : e.target.value;
                setBlocos(atuais => atuais.map(atual => atual.blockId === b.blockId && atual.tipo !== 'tabela' ? { ...atual, texto } : atual)); muda();
                if (podeEscolher && id && !trava.current && b.texto === '' && texto === '/') {
                  setSeletorTipo({ docId: id, blockId: b.blockId, porBarra: true });
                }
              }} />;
              const muda1 = (novo: Partial<BlocoTexto>) => { setBlocos(atuais => atuais.map(atual => atual.blockId === b.blockId && atual.tipo === b.tipo ? { ...atual, ...novo } as Bloco : atual)); muda(); };
              if (b.tipo === 'marcador' || b.tipo === 'numerado') {
                const nivel = b.nivel ?? 0;
                return <div className="docs-lista" style={{ paddingLeft: nivel * 24 }} data-docs-lista={nivel}>
                  <span className="docs-lista-marca" aria-hidden="true">{b.tipo === 'marcador' ? '•' : numeros[i] + '.'}</span>{campo}
                  {!semEscrita && <><button type="button" className="k-btn" aria-label={'Recuar item ' + (i + 1)} disabled={ocupado || nivel === 0} onClick={() => muda1({ nivel: nivel - 1 })}>←</button>
                    <button type="button" className="k-btn" aria-label={'Avançar item ' + (i + 1)} disabled={ocupado || nivel === 3} onClick={() => muda1({ nivel: nivel + 1 })}>→</button></>}
                </div>;
              }
              if (b.tipo === 'codigo') return <div className="docs-codigo-bloco">{campo}
                <input className="docs-texto" aria-label={'Linguagem do código ' + (i + 1)} value={b.linguagem ?? ''} maxLength={20} readOnly={semEscrita || ocupado} placeholder="linguagem (ex.: js)"
                  onChange={e => muda1({ linguagem: e.target.value.toLowerCase().replace(/[^a-z0-9+#-]/g, '') })} /></div>;
              return b.tipo !== 'tarefa' ? campo : <div className="docs-tarefa">
                <input type="checkbox" className="docs-tarefa-caixa" data-docs-tarefa checked={b.feita === true} disabled={semEscrita || ocupado}
                  aria-label={'Concluir tarefa ' + (i + 1)} onChange={e => {
                    const feita = e.target.checked;
                    setBlocos(atuais => atuais.map(atual => atual.blockId === b.blockId && atual.tipo === 'tarefa' ? { ...atual, feita } : atual)); muda();
                  }} />{campo}</div>; })()}
            {(!semEscrita && (b.tipo !== 'tabela' || podeEscolher)) && <div className="docs-bloco-acoes">
              {podeEscolher && b.tipo !== 'tabela' && b.tipo !== 'ia' && b.tipo !== 'dobra' && b.tipo !== 'referencia' && <button type="button" className="k-btn" title="Mudar tipo do bloco"
                aria-label={'Mudar tipo do bloco ' + (i + 1)} aria-expanded={seletorVisivel === b.blockId}
                onClick={() => {
                  if (trava.current || !vigente.current || !id) return;
                  if (seletorVisivel === b.blockId) setSeletorTipo(null);
                  else setSeletorTipo({ docId: id, blockId: b.blockId, porBarra: false });
                }}><Type size={15} aria-hidden="true" /></button>}
              <button type="button" className="k-btn docs-alca" data-docs-alca
                draggable={!ocupado && !divergente} disabled={ocupado || divergente}
                aria-label={'Arrastar ' + (b.tipo === 'tabela' ? 'tabela ' : b.tipo === 'ia' ? 'bloco de IA ' : b.tipo === 'dobra' ? 'dobra ' : b.tipo === 'referencia' ? 'referência ' : 'parágrafo ') + (i + 1)}
                onMouseDown={e => {
                  const ativo = document.activeElement;
                  partida.current = { alca: e.currentTarget, foco: ativo instanceof HTMLElement ? ativo : null };
                }}
                onDragStart={e => iniciarArraste(e, b.blockId)} onDragEnd={cancelarArraste}>
                <GripVertical size={15} aria-hidden="true" />
              </button>
              <button type="button" className="k-btn" data-docs-subir disabled={ocupado || i === 0}
                aria-label={'Mover ' + (b.tipo === 'tabela' ? 'tabela ' : b.tipo === 'ia' ? 'bloco de IA ' : b.tipo === 'dobra' ? 'dobra ' : b.tipo === 'referencia' ? 'referência ' : 'parágrafo ') + (i + 1) + ' para cima'} onClick={() => mover(i,-1)}><ArrowUp size={15} /></button>
              <button type="button" className="k-btn" disabled={ocupado || i === blocos.length - 1}
                aria-label={'Mover ' + (b.tipo === 'tabela' ? 'tabela ' : b.tipo === 'ia' ? 'bloco de IA ' : b.tipo === 'dobra' ? 'dobra ' : b.tipo === 'referencia' ? 'referência ' : 'parágrafo ') + (i + 1) + ' para baixo'} onClick={() => mover(i,1)}><ArrowDown size={15} /></button>
              <button type="button" className="k-btn" disabled={ocupado || blocos.length === 1}
                aria-label={'Remover ' + (b.tipo === 'tabela' ? 'tabela ' : b.tipo === 'ia' ? 'bloco de IA ' : b.tipo === 'dobra' ? 'dobra ' : b.tipo === 'referencia' ? 'referência ' : 'parágrafo ') + (i + 1)} onClick={() => {
                if (seletorVisivel === b.blockId) setSeletorTipo(null);
                setBlocos(atuais => atuais.filter(x => x.blockId !== b.blockId)); muda();
              }}><Trash2 size={15} /></button>
            </div>}
            {b.tipo !== 'tabela' && b.tipo !== 'ia' && seletorVisivel === b.blockId && b.tipo !== 'dobra' && b.tipo !== 'referencia' && <div className="docs-tipos" role="group" aria-label={'Tipo do bloco ' + (i + 1)}>
              {OPCOES.map((tipo, pos) => <button key={tipo} type="button" className="k-btn"
                ref={pos === 0 ? primeiraOpcao : undefined} aria-pressed={b.tipo === tipo}
                onClick={() => escolheTipo(b, tipo)}>{TIPOS[tipo]}</button>)}
            </div>}
          </div>)}
        </div>
        {!semEscrita && <div className="docs-novos">
          <button type="button" className="k-btn" data-docs-adicionar disabled={ocupado || blocos.length >= 256}
            onClick={() => { setBlocos(atuais => [...atuais, { blockId: uuid(), tipo: 'paragrafo', texto: '' }]); muda(); }}><Plus size={16} aria-hidden="true" /> Adicionar bloco</button>
          {podeEscolher && <button type="button" className="k-btn" disabled={blocos.length >= 256}
            onClick={adicionarTabela}><Plus size={16} aria-hidden="true" /> Adicionar tabela</button>}
          {podeEscolher && <button type="button" className="k-btn" data-docs-adicionar-ia disabled={ocupado || blocos.length >= 256}
            onClick={() => { setBlocos(atuais => [...atuais, novoBlocoIa(uuid())]); muda(); }}><Plus size={16} aria-hidden="true" /> Adicionar bloco de IA</button>}
          {podeEscolher && <button type="button" className="k-btn" data-docs-adicionar-referencia disabled={ocupado || blocos.length >= 256}
            onClick={() => setEscolhendoTabela(true)}><Plus size={16} aria-hidden="true" /> Adicionar referência a tabela</button>}
          <button type="button" className="k-btn" data-docs-adicionar-dobra disabled={ocupado || blocos.length >= 256}
            onClick={() => { setBlocos(atuais => [...atuais, novaDobra(uuid())]); muda(); }}><Plus size={16} aria-hidden="true" /> Adicionar dobra</button>
          {podeEscolher && <>
            <input type="file" hidden aria-label="Arquivo CSV" accept=".csv,text/csv" ref={arquivoCsv}
              onChange={e => {
                const arquivo = e.currentTarget.files?.[0];
                e.currentTarget.value = '';
                if (arquivo) void prepararCsv(arquivo);
              }} />
            <button type="button" ref={botaoCsv} className="k-btn" disabled={blocos.length >= 256}
              onClick={() => arquivoCsv.current?.click()}>Importar CSV</button>
          </>}
        </div>}
        {escolhendoTabela && podeEscolher && doc && <EscolherTabela atual={doc.docId} fechar={() => setEscolhendoTabela(false)}
          escolher={ref => { setEscolhendoTabela(false); setBlocos(atuais => atuais.length >= 256 ? atuais : [...atuais, { blockId: uuid(), tipo: 'referencia', texto: '', ref }]); muda(); }} />}
        {previaCsv && podeEscolher && <section className="docs-csv-previa" aria-label="Prévia da importação CSV">
          <p className="docs-meta">{previaCsv.tabela.linhas.length} {previaCsv.tabela.linhas.length === 1 ? 'linha' : 'linhas'} · revisão {previaCsv.rev} · coluna Título
            {previaCsv.tabela.data ? ' e ' + previaCsv.tabela.data.rotulo : ''}</p>
          <p className="docs-meta">A tabela entra no rascunho. Use Salvar para gravar.</p>
          <div className="docs-novos">
            <button type="button" className="k-btn k-btn-primary" ref={confirmarCsv} onClick={adicionarCsv}>Adicionar tabela ao rascunho</button>
            <button type="button" className="k-btn" onClick={() => { limpaCsv(); botaoCsv.current?.focus(); }}>Cancelar importação</button>
          </div>
        </section>}
      </div>
      {!semEscrita && <div className="docs-acoes">
        <button type="button" className="k-btn k-btn-primary" data-docs-salvar disabled={ocupado || !sujo || divergente}
          onClick={() => void gravar('salvar')}>{mutando ? 'Salvando…' : 'Salvar'}</button>
        {divergente && <button type="button" className="k-btn" data-docs-recarregar disabled={ocupado}
          onClick={() => { if (window.confirm('Descartar alterações e abrir a revisão atual?')) void ler(); }}>Recarregar documento</button>}
      </div>}
    </>}
  </section>;
}
