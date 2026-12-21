// Para o Fábio: pedir e ver a peça nascer. Destaque: artefato grande à direita.
// Direção: ateliê nativo, conversa curta + canvas. Variação 2 / movimento 3 / densidade 5.
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import CapturaMonitor from './CapturaMonitor';
import { ArrowUp, ArrowLeft, Code, Copy, FileText, ImageIcon, Plus, RefreshCw, Sparkles, Layers, Palette, LayoutDashboard, Film, Search, SwatchBook } from 'lucide-react';
import { comToken, naUrl, saida, useRota } from '../api';
import { ModeloCriar } from './ModeloCriar';
import type { Destino } from './ModeloCriar';
import { cliente } from './cliente';
import CanvasLamina from './CanvasLamina';
// onda 19a: guia e módulos sob demanda (a tela de lâmina não carrega o quadro nem a animação; o pedaço vem na primeira abertura)
const GuiaCriar = lazy(() => import('./GuiaCriar')), Deck = lazy(() => import('./Deck')), SistemaDesign = lazy(() => import('./SistemaDesign'));
const Quadro = lazy(() => import('./Quadro')), Animacao = lazy(() => import('./Animacao')), Artefato = lazy(() => import('./Artefato'));
const ProjetoCriacao = lazy(() => import('./ProjetoCriacao'));
const Estudio = lazy(() => import('./Estudio')); // onda 1b: tela do runtime nativo do Estúdio (servidor/estudio/estudio.mjs)
const Documentos = lazy(() => import('./Documentos'));
const RoteiroImagem = lazy(() => import('./RoteiroImagem'));
import { arquivoImagem, editar, endereco, lerEndereco, mensagemErro, NOME_TIPO, ocupado, pegarPreenchimento, limparPreenchimento, progresso, recentes, filtrarProjetos } from './modelo';
import type { Diferenca, EstadoImagem, Ficha, FiltroProjetos, Peca, ProjetoCriar, Recente, Resumo, Selecao, Sobre, Tipo, Trabalho, Versao } from './modelo';
import './criar.css';

const api = cliente(comToken);
type Fala = { papel: 'voce' | 'koema'; texto: string };
// onda 19a: os 4 módulos novos têm tela própria; Lâmina e Imagem seguem no ateliê de conversa + canvas. Onda 1b: Estúdio também tem tela própria.
const MODULOS = new Set<Tipo>(['deck', 'sistema', 'quadro', 'animacao', 'artefato', 'roteiro', 'estudio']);
const ICONE: Record<Tipo, typeof FileText> = { lamina: FileText, deck: Layers, imagem: ImageIcon, sistema: Palette, quadro: LayoutDashboard, animacao: Film, artefato: Code, roteiro: Layers, estudio: SwatchBook };
const rotuloRecente = (item: Recente) => `${NOME_TIPO[item.tipo]}${(item.tipo === 'lamina' || item.tipo === 'deck') && item.versoes != null ? ` · v${item.versoes}` : ''}`;

function Miniatura({ item }: { item: ReturnType<typeof recentes>[number] }) {
 const [html, setHtml] = useState('');
 const caixa = useRef<HTMLDivElement>(null);
 const [largura, setLargura] = useState(0);
 useEffect(() => { const el = caixa.current; if (!el) return; const medir = () => setLargura(el.getBoundingClientRect().width); medir(); const o = new ResizeObserver(medir); o.observe(el); return () => o.disconnect(); }, []);
 const [falhou, setFalhou] = useState(false);
 useEffect(() => {
  if (item.tipo !== 'lamina' && item.tipo !== 'deck') return;
  let fim = false;
  api.ler<{ html: string }>(`d/html?id=${encodeURIComponent(item.id)}`).then((d) => { if (!fim) setHtml(d.html); }).catch(() => { if (!fim) setFalhou(true); });
  return () => { fim = true; };
 }, [item.id, item.tipo]);
 return <div ref={caixa} className="criar-miniatura" aria-hidden="true">
  {item.tipo === 'imagem' && !falhou ? <img src={naUrl(arquivoImagem(item.id))} alt="" loading="lazy" width={320} height={180} onError={() => setFalhou(true)} />
   : html ? <iframe srcDoc={item.tipo === 'deck' ? html.replace('</head>', '<style>.pg+.pg{display:none}</style></head>') : html} sandbox="" tabIndex={-1} title={`Miniatura de ${item.titulo}`} style={{ transform: `scale(${largura / 1920})` }} />
   : <div className={`criar-miniatura-pendente criar-cartao-tipo ${item.tipo}`}>{(() => { const I = ICONE[item.tipo]; return <I size={28} />; })()}<span>{falhou ? 'Prévia indisponível' : NOME_TIPO[item.tipo]}</span></div>}
 </div>;
}

export default function Criar({ rota }: { rota: string }) {
 if (/^#\/criar\/documentos(?:$|[/?#])/.test(rota)) {
  return <Suspense fallback={<p role="status">Abrindo Documentos…</p>}><Documentos key={rota} rota={rota} /></Suspense>;
 }
 return <CriarLegado rota={rota} />;
}

function CriarLegado({ rota }: { rota: string }) {
 const inicial = lerEndereco(rota);
 const inicio = /^#?\/criar\/?$/.test(rota);
 const [busca, setBusca] = useState(''), [filtro, setFiltro] = useState<FiltroProjetos>('Todos');
 const [tipo, setTipo] = useState<Tipo>(inicial.tipo);
 const [aberto, setAberto] = useState<{ tipo: Tipo; id: string } | null>(inicial.id ? { tipo: inicial.tipo, id: inicial.id } : null);
 const [pecas, setPecas] = useState<Resumo[]>([]), [imagens, setImagens] = useState<Ficha[]>([]), [projetosCriar, setProjetosCriar] = useState<ProjetoCriar[]>([]);
 const [paginaBib, setPaginaBib] = useState(1), [paginasBib, setPaginasBib] = useState(1);
 const [maisImagens, setMaisImagens] = useState(false);
 const [carregando, setCarregando] = useState(true), [erro, setErro] = useState('');
 const [pedido, setPedido] = useState(''), [falas, setFalas] = useState<Fala[]>([]);
 const [gerando, setGerando] = useState(false), [operando, setOperando] = useState(false);
 const [trabalhoId, setTrabalhoId] = useState<string | null>(null), [trabalho, setTrabalho] = useState<Trabalho | null>(null);
 const [peca, setPeca] = useState<Peca | null>(null), [html, setHtml] = useState('');
 const [carregandoArtefato, setCarregandoArtefato] = useState(!!inicial.id), [ficha, setFicha] = useState<Ficha | null>(null);
 const [versoes, setVersoes] = useState<Versao[]>([]), [versao, setVersao] = useState(0), [base, setBase] = useState(0);
 const [diff, setDiff] = useState<Diferenca | null>(null), [selecao, setSelecao] = useState<Selecao | null>(null);
 const [sujo, setSujo] = useState(false), [escala, setEscala] = useState('auto');
 const [sistema, setSistema] = useState('koema'), [para, setPara] = useState(''), [mensagem, setMensagem] = useState('');
 const [escolhaDestino, setModeloDestino] = useState<'local' | 'nuvem'>('nuvem');
 const [destinoExterno, setDestinoExterno] = useState('');
 const modeloDestinoTocado = useRef(false); // onda30e (item 6): só o toque da PESSOA trava a escolha; antes disso, nasce no que funciona
 const [proporcao, setProporcao] = useState('1:1'), [quantidade, setQuantidade] = useState(1);
 const [copiado, setCopiado] = useState(false);
 const [exportado, setExportado] = useState('');
 const [caminhoCopiado, setCaminhoCopiado] = useState(false);
 const [larguraImagem, setLarguraImagem] = useState(0);
 const conversaPendente = useRef<Fala[] | null>(null);
 const conversas = useRef(new Map<string, Fala[]>());
 const chaveConversa = useRef(rota);
 const falasAtuais = useRef(falas); falasAtuais.current = falas;
 const compositor = useRef<HTMLTextAreaElement>(null), fimConversa = useRef<HTMLDivElement>(null);
 const revisao = useRef(0), alvo = useRef(aberto); alvo.current = aberto;
 const sobre = useRota<Sobre>('d/sobre', 30000), motor = useRota<EstadoImagem>('imagens/estado', 30000);
 // nasce no que funciona já no primeiro desenho: sem toque da pessoa e só o local disponível, o destino é o local (antes nascia bloqueado em nuvem)
 const ms = sobre.dado?.modelos, modeloDestino: 'local' | 'nuvem' = !modeloDestinoTocado.current && ms?.nuvem !== true && ms?.local === true ? 'local' : escolhaDestino;
 const sistemas = sobre.dado?.sistemas.filter((s) => s.disponivel) || [];
 const emCurso = gerando || ocupado(trabalho);
 const lista = recentes(pecas, imagens, projetosCriar);
 const podeImagem = motor.dado?.gerar?.disponivel === true;
 const podeLamina = (modeloDestino === 'nuvem' ? sobre.dado?.modelos?.nuvem === true : sobre.dado?.modelos?.local === true) && sistemas.length > 0;
 const edicao = aberto?.tipo === 'lamina' || aberto?.tipo === 'deck';
 const motivo = tipo === 'imagem' ? (motor.erro ? 'Não consegui consultar o motor de imagens. Tente atualizar.' : motor.dado?.gerar?.motivo || (!podeImagem ? 'Motor de imagens indisponível.' : ''))
  : sobre.erro ? 'Não consegui consultar o motor de design. Tente atualizar.' : (!podeLamina ? `O modelo ${modeloDestino === 'local' ? 'local' : 'na nuvem'} de design está indisponível. Seus recentes continuam aqui.` : '');

 const bloqueioEnvio = emCurso ? 'Aguarde a geração terminar ou cancele para fazer outro pedido.' : operando ? 'Aguarde a operação terminar.' : (tipo === 'imagem' ? !podeImagem : !podeLamina) ? motivo : pedido.trim().length < 3 ? 'Escreva pelo menos 3 caracteres para enviar.' : '';

 const carregar = useCallback(async () => {
  setCarregando(true); setErro('');
  const resultados = await Promise.allSettled([api.ler<{ pecas: Resumo[] } | Resumo[]>('d/pecas'), api.biblioteca(), api.ler<{ projetos: ProjetoCriar[] }>('d/criar/projetos')]);
  const [p, i, c] = resultados;
  if (p.status === 'fulfilled') setPecas(Array.isArray(p.value) ? p.value : p.value.pecas || []);
  if (i.status === 'fulfilled') { setImagens(i.value.itens); setPaginaBib(i.value.pagina); setPaginasBib(i.value.paginas); }
  if (c.status === 'fulfilled') setProjetosCriar(c.value.projetos || []);
  const falhas = resultados.flatMap((r) => r.status === 'rejected' ? [mensagemErro(r.reason)] : []);
  if (falhas.length) setErro(`Não foi possível carregar todos os recentes: ${falhas.join(' · ')}`);
  setCarregando(false);
 }, []);
 useEffect(() => { void carregar(); }, [carregar]);
 useEffect(() => { if (sistemas.length && !sistemas.some((s) => s.id === sistema)) setSistema(sistemas[0].id); }, [sistemas, sistema]);
 // onda30e (item 6 da auditoria onda29d): sem modelo local, mas com assinatura/fonte disponível (nuvem), nasce no modo que funciona — nunca
 // trava em "Local" quando "Local" não responde. Só decide sozinha enquanto a pessoa não escolheu nada ela mesma.
 useEffect(() => { if (!modeloDestinoTocado.current && sobre.dado?.modelos && sobre.dado.modelos.local !== true && sobre.dado.modelos.nuvem === true) setModeloDestino('nuvem'); }, [sobre.dado]);
 useEffect(() => { fimConversa.current?.scrollIntoView({ block: 'nearest' }); }, [falas, emCurso]);

 // A guarda da casca também cobre voltar/avançar e os endereços antigos.
 useEffect(() => {
  if (!sujo) return;
  const de = window.location.hash;
  const pede = (destino: string) => {
   if (window.confirm('Há alterações sem salvar na lâmina. Descartar e continuar?')) {
    setSujo(false); revisao.current++; if (saida.pede === pede) saida.pede = null; window.location.hash = destino;
   }
  };
  saida.de = de; saida.pede = pede;
  const antes = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
  window.addEventListener('beforeunload', antes);
  return () => { if (saida.pede === pede) saida.pede = null; window.removeEventListener('beforeunload', antes); };
 }, [sujo]);
 useEffect(() => {
  if (rota === '#/criar/projeto' || rota.startsWith('#/criar/projeto/')) { setAberto(null); return; }
  const r = lerEndereco(rota);
  setTipo(r.tipo); setAberto(r.id ? { tipo: r.tipo, id: r.id } : null);
  setErro(''); setSelecao(null); setDiff(null); setExportado('');
  conversas.current.set(chaveConversa.current, falasAtuais.current);
  setFalas(conversaPendente.current || conversas.current.get(rota) || []); conversaPendente.current = null; chaveConversa.current = rota; setPedido('');
  const guia = !r.id && !MODULOS.has(r.tipo) ? pegarPreenchimento(r.tipo) : null; // os 4 módulos leem o deles ao montar // veio do guia do topo: o pedido chega escrito, a pessoa confere e envia
  if (guia) { setPedido(guia.assunto); setPara(guia.para); limparPreenchimento(r.tipo); }
 }, [rota]);

 const carregarLamina = useCallback(async (id: string, n?: number) => {
  const ticket = ++revisao.current, q = `id=${encodeURIComponent(id)}${n ? `&versao=${n}` : ''}`;
  setCarregandoArtefato(true); setSelecao(null); setDiff(null); setExportado(''); setCaminhoCopiado(false);
  try {
   const [p, h, v] = await Promise.all([api.ler<{ peca: Peca; versao_aberta: number; origem?: { modelo?: 'local' | 'nuvem'; destino?: Destino } }>(`d/peca?${q}`), api.ler<{ html: string }>(`d/html?${q}`), api.ler<{ versoes: Versao[] } | Versao[]>(`d/versoes?id=${encodeURIComponent(id)}`)]);
   if (ticket !== revisao.current) return;
   if (!modeloDestinoTocado.current) { setModeloDestino(p.origem?.modelo || 'nuvem'); setDestinoExterno(p.origem?.destino ? JSON.stringify(p.origem.destino) : ''); }
   setPeca(p.peca); setHtml(h.html); setVersao(p.versao_aberta); setSujo(false);
   const vv = Array.isArray(v) ? v : v.versoes || []; setVersoes(vv); setBase(Math.max(p.versao_aberta, ...vv.map((a) => a.n)));
  } catch (e) { if (ticket === revisao.current) setErro(mensagemErro(e)); }
  finally { if (ticket === revisao.current) setCarregandoArtefato(false); }
 }, []);
 useEffect(() => {
  setPeca(null); setHtml(''); setFicha(null); setVersoes([]); setSujo(false);
  if (!aberto || MODULOS.has(aberto.tipo)) { revisao.current++; setCarregandoArtefato(false); return; }
  if (aberto.tipo === 'lamina') { void carregarLamina(aberto.id); return () => { revisao.current++; }; }
  let fim = false; setCarregandoArtefato(true);
  api.ler<Ficha>(`imagens/imagem?id=${encodeURIComponent(aberto.id)}`).then((d) => { if (!fim) setFicha(d); }).catch((e) => { if (!fim) setErro(mensagemErro(e)); }).finally(() => { if (!fim) setCarregandoArtefato(false); });
  return () => { fim = true; };
 }, [aberto?.tipo, aberto?.id, carregarLamina]);

 useEffect(() => {
  if (!trabalhoId) return;
  let fim = false, timer: ReturnType<typeof setTimeout>;
  async function poll() {
   try {
    const t = await api.ler<Trabalho>(`imagens/trabalho?id=${encodeURIComponent(trabalhoId!)}`);
    if (fim) return; setTrabalho(t);
    if (t.estado === 'pronto') {
     setFalas((f) => [...f, { papel: 'koema', texto: `${t.imagens.length} imagem(ns) pronta(s). Abra abaixo para ver e consultar a origem.` }]);
     await carregar(); if (!fim && t.imagens[0]) { conversaPendente.current = [...falasAtuais.current, { papel: 'koema', texto: 'Imagem pronta. Veja a criação ao lado.' }]; window.location.hash = endereco('imagem', t.imagens[0]); } return;
    }
    if (t.estado === 'falhou' || t.estado === 'cancelado') {
     setFalas((f) => [...f, { papel: 'koema', texto: t.erro || (t.estado === 'cancelado' ? 'Geração cancelada.' : 'A geração falhou. Você pode pedir de novo.') }]); return;
    }
    setErro('');
   } catch (e) { if (fim) return; setErro(`Não consegui consultar a geração: ${mensagemErro(e)}. Vou tentar novamente.`); }
   if (!fim) timer = setTimeout(poll, 2000);
  }
  void poll();
  return () => { fim = true; clearTimeout(timer); };
 }, [trabalhoId, carregar]);

 const navegar = (t: Tipo, id = '') => { const destino = endereco(t, id); if (window.location.hash === destino && !id) { setPedido(''); setFalas([]); setErro(''); compositor.current?.focus(); } else window.location.hash = destino; };
 const adicionarFala = (papel: Fala['papel'], texto: string) => setFalas((f) => [...f, { papel, texto }]);
 const enviar = async () => {
  const texto = pedido.trim(); if (texto.length < 3 || emCurso || operando) return;
  if (sujo) { setErro('Salve ou descarte a edição antes de pedir outra alteração.'); return; }
  if (edicao && versao !== base) { setErro('Abra a versão mais recente ou salve esta como nova versão antes de pedir ao modelo.'); return; }
  const conversaDoPedido: Fala[] = [...falas, { papel: 'voce', texto }];
  setGerando(true); setErro(''); setFalas(conversaDoPedido);
  const contexto = aberto;
  try {
   if (edicao && aberto) {
    // D692: só força modelo quando a pessoa tocou o seletor; sem toque, deixa o default do servidor decidir (nuvem se não-confidencial).
    const d = await api.pedir(aberto.id, texto, selecao?.elemento.id, modeloDestinoTocado.current ? modeloDestino : undefined, modeloDestinoTocado.current && destinoExterno ? JSON.parse(destinoExterno) : undefined);
    await carregarLamina(aberto.id, d.versao);
    adicionarFala('koema', `v${d.versao} pronta${selecao ? ` · alteração em ${selecao.elemento.id}` : ''}.`);
    setPedido(''); await carregar();
   } else {
    const d = await api.gerar(tipo, texto, { sistema, para, mensagem, proporcao, quantidade, modelo: modeloDestinoTocado.current ? modeloDestino : undefined, destino: destinoExterno ? JSON.parse(destinoExterno) : undefined });
    if ('trabalho' in d) { setTrabalho({ id: d.trabalho, estado: 'na_fila', pedido: texto, imagens: [] }); setTrabalhoId(d.trabalho); adicionarFala('koema', 'Pedido recebido pelo motor local. Vou acompanhar a geração aqui.'); }
    else { conversaPendente.current = [...conversaDoPedido, { papel: 'koema', texto: `Lâmina pronta em v${d.versao}. Selecione um elemento para refinar.` }]; navegar('lamina', d.id); await carregar(); }
    setPedido('');
   }
  } catch (e) { if (alvo.current?.id === contexto?.id) { setErro(mensagemErro(e)); adicionarFala('koema', mensagemErro(e)); } }
  finally { setGerando(false); }
 };
 const salvar = async () => {
  if (!aberto || !peca || operando) return;
  setOperando(true); setErro('');
  try { const d = await api.salvar(aberto.id, base, peca); await carregarLamina(aberto.id, d.versao); adicionarFala('koema', `Edição salva em v${d.versao}.`); await carregar(); }
  catch (e) { setErro(mensagemErro(e)); } finally { setOperando(false); }
 };
 const abrirVersao = async (n: number) => {
  if (!aberto || n === versao || operando) return;
  if (sujo && !window.confirm('Descartar as alterações sem salvar para abrir esta versão?')) return;
  setOperando(true); const anterior = versao, id = aberto.id;
  await carregarLamina(id, n);
  try { const d = await api.ler<Diferenca>(`d/diferenca?id=${encodeURIComponent(id)}&a=${Math.min(n, anterior)}&b=${Math.max(n, anterior)}`); setDiff(d); }
  catch (e) { setErro(mensagemErro(e)); } finally { setOperando(false); }
 };
 const exportar = async (formato: 'png' | 'pdf') => {
  if (!aberto || sujo) return;
  setOperando(true); setErro('');
  try {
   const d = await api.exportar(aberto.id, versao, formato);
   if (d.arquivo) { setExportado(d.arquivo); setCaminhoCopiado(false); }
   else throw new Error('O exportador não devolveu o arquivo.');
  } catch (e) { setErro(mensagemErro(e)); } finally { setOperando(false); }
 };
 const copiar = async () => {
  try {
   if (aberto?.tipo === 'imagem') {
    const r = await comToken(arquivoImagem(aberto.id)); if (!r.ok) throw new Error('Não foi possível ler a imagem.');
    const blob = await r.blob();
    // ClipboardItem aceita PNG; a alternativa por link continua disponível na barra.
    await navigator.clipboard.write([new ClipboardItem({ [blob.type]: blob })]);
   } else await navigator.clipboard.writeText(JSON.stringify(peca, null, 2));
   setCopiado(true);
  } catch (e) { setErro(`Não foi possível copiar: ${mensagemErro(e)}`); }
 };
 useEffect(() => { setCopiado(false); }, [aberto?.id, versao, sujo]);
 const anteriorPedido = [...falas].reverse().find((f) => f.papel === 'voce')?.texto || ficha?.pedido || peca?.nome || '';
 const titulo = peca?.nome || ficha?.pedido || 'Seu artefato';

 const maisBiblioteca = <>{paginaBib < paginasBib && <button className="k-btn criar-mais" disabled={maisImagens} onClick={async () => { setMaisImagens(true); try { const d = await api.biblioteca(paginaBib + 1); setImagens((a) => [...a, ...d.itens.filter((n) => !a.some((i) => i.id === n.id))]); setPaginaBib(d.pagina); setPaginasBib(d.paginas); } catch (e) { setErro(mensagemErro(e)); } finally { setMaisImagens(false); } }}>{maisImagens ? 'Carregando…' : 'Mais imagens da biblioteca'}</button>}</>;
 const projetos = filtrarProjetos(lista, busca, filtro);
 const modulo = lerEndereco(rota);
 if (rota === '#/criar/projeto' || rota.startsWith('#/criar/projeto/')) {
  const idProjeto = rota.split('/')[3] || null;
  return <Suspense fallback={<p role="status">Abrindo o projeto de criação…</p>}><ProjetoCriacao key={idProjeto || 'novo'} id={idProjeto} /></Suspense>;
 }
  if (!inicio && MODULOS.has(modulo.tipo)) {
   const k = `${modulo.tipo}/${modulo.id || 'novo'}`;
   return <Suspense fallback={<div className="criar-espera" role="status">Abrindo {NOME_TIPO[modulo.tipo]}…</div>}>{modulo.tipo === 'roteiro' ? <RoteiroImagem key={k} id={modulo.id} /> : modulo.tipo === 'deck' ? <Deck key={k} id={modulo.id} /> : modulo.tipo === 'sistema' ? <SistemaDesign key={k} id={modulo.id} /> : modulo.tipo === 'quadro' ? <Quadro key={k} id={modulo.id} /> : modulo.tipo === 'artefato' ? <Artefato key={k} id={modulo.id} /> : modulo.tipo === 'estudio' ? <Estudio key={k} id={modulo.id} /> : <Animacao key={k} id={modulo.id} />}</Suspense>;
  }
 if (inicio) return <section className="criar criar-inicio" aria-label="Criar">
  {/* onda 19a: o personagem Criar no topo conversa (o quê, para quem, formato) e abre o módulo preenchido; chips abrem direto. */}
  <header className="criar-inicio-titulo"><span className="criar-sobretitulo">Seu espaço de criação</span><h2>O que vamos criar hoje?</h2></header>
  <nav className="criar-modos" aria-label="Espaços de criação">
    <a className="k-btn k-btn-primary self-start" href="#/criar/projeto"><Code size={18} />Criar por projeto — arquivos, execução e revisões</a>
   <a className="k-btn" href="#/criar/documentos"><FileText size={18} aria-hidden="true" />Documentos</a>
  </nav>
  <CapturaMonitor />
  <div className="criar-guia"><Suspense fallback={<div className="criar-vazio-projetos" role="status">Chamando o Criar…</div>}><GuiaCriar /></Suspense></div>
  <nav className="criar-chips" aria-label="Formatos disponíveis">
   {(Object.keys(NOME_TIPO) as Tipo[]).map((t) => { const I = ICONE[t]; return <a key={t} className="criar-chip" href={endereco(t)}><I size={15} aria-hidden="true" />{NOME_TIPO[t]}</a>; })}
  </nav>
  <section className="criar-projetos" aria-label="Projetos recentes"><div className="criar-projetos-topo"><h3>Projetos recentes</h3><button className="k-icone" aria-label="Atualizar recentes" disabled={carregando} onClick={() => void carregar()}><RefreshCw size={16} /></button></div>
   <div className="criar-filtros"><div role="group" aria-label="Filtrar projetos">{(['Todos', 'Seus', 'Compartilhados'] as const).map((f) => <button key={f} aria-pressed={filtro === f} onClick={() => setFiltro(f)}>{f}</button>)}</div><label className="criar-busca"><Search size={16} aria-hidden="true" /><span className="sr-only">Filtrar projetos por nome</span><input type="search" name="busca-projetos" autoComplete="off" placeholder="Filtrar por nome…" value={busca} onChange={(e) => setBusca(e.target.value)} /></label></div>
   {erro && <p role="alert" className="criar-erro">{erro}</p>}
   {carregando ? <p role="status" className="criar-vazio-projetos">Carregando suas criações…</p> : projetos.length ? <div className="criar-galeria">{projetos.map((item) => <a href={endereco(item.tipo, item.id)} className="criar-recente" key={`${item.tipo}/${item.id}`}><Miniatura item={item} /><div className="criar-recente-info"><strong>{item.titulo}</strong><span>{rotuloRecente(item)} · {Number.isNaN(Date.parse(item.data)) ? 'Data não informada' : new Date(item.data).toLocaleDateString('pt-BR')}</span></div></a>)}</div>
    : <div className="criar-vazio-projetos" role="status"><FileText size={24} aria-hidden="true" /><h4>{busca ? 'Nenhum projeto encontrado' : filtro === 'Compartilhados' ? 'Nenhum projeto compartilhado' : 'Sua próxima ideia começa aqui'}</h4><p>{busca ? 'Tente outro título ou mude o filtro.' : filtro === 'Compartilhados' ? 'O servidor ainda não oferece compartilhamento de projetos.' : 'Converse com o Criar aqui em cima ou escolha um formato. Suas criações aparecerão aqui.'}</p></div>}
   {maisBiblioteca}
  </section>
 </section>;
 return <section className="criar" aria-label="Criar">
  <aside className="criar-conversa">
   <header className="criar-cabecalho"><a className="k-icone" href="#/criar" aria-label="Voltar aos projetos" title="Voltar aos projetos"><ArrowLeft size={18} /></a><div><span className="criar-sobretitulo">Um pedido, uma peça</span><h2>Criar</h2></div><button className="k-icone" aria-label="Nova criação" title="Nova criação" disabled={emCurso || operando} onClick={() => navegar(tipo)}><Plus size={18} /></button></header>
   <div className="criar-dialogo" role="log" aria-label="Conversa da criação" aria-live="polite">
    <div className="criar-fala koema"><span className="criar-assinatura"><Sparkles size={15} aria-hidden="true" />Koema</span><p>{aberto ? 'A peça está aqui. Podemos refinar juntos.' : 'O que vamos criar hoje?'}</p><p className="criar-suave">{aberto?.tipo === 'lamina' ? 'Selecione um elemento no canvas para pedir uma mudança nele.' : 'Uma lâmina para comunicar uma ideia ou uma imagem para dar forma a ela.'}</p></div>
    {falas.length === 0 && ficha?.pedido && <div className="criar-fala voce"><span className="criar-assinatura">Pedido original</span><p>{ficha.pedido}</p></div>}
    {falas.map((f, i) => <div key={i} className={`criar-fala ${f.papel}`}><span className="criar-assinatura">{f.papel === 'voce' ? 'Você' : 'Koema'}</span><p>{f.texto}</p></div>)}
    {emCurso && <div className="criar-trabalhando" role="status"><span className="criar-pontos" aria-hidden="true"><i /><i /><i /></span><span>{gerando ? edicao ? 'Refinando a lâmina…' : 'Criando sua peça…' : trabalho ? progresso(trabalho) : 'Gerando…'}</span></div>}
    {ocupado(trabalho) && <button className="k-btn k-btn-sm" disabled={operando} onClick={async () => { setOperando(true); try { await api.enviar('imagens/cancelar', { trabalho: trabalhoId }); } catch (e) { setErro(mensagemErro(e)); } finally { setOperando(false); } }}>Cancelar geração</button>}
    <div ref={fimConversa} />
   </div>
   {trabalho?.estado === 'pronto' && trabalho.imagens.length > 1 && <div className="criar-resultados" aria-label="Imagens geradas">{trabalho.imagens.map((id, i) => <button key={id} onClick={() => navegar('imagem', id)} aria-label={`Abrir imagem ${i + 1}`}><img alt={`Resultado ${i + 1}`} src={naUrl(arquivoImagem(id))} width={72} height={72} /></button>)}</div>}
   {erro && <p role="alert" className="criar-erro">{erro}</p>}
   {selecao && edicao && <div className="criar-contexto"><span>Pedir sobre <strong>{selecao.elemento.id}</strong></span><button className="k-btn k-btn-sm" onClick={() => setSelecao(null)}>Peça inteira</button></div>}
   <form className="criar-compositor" onSubmit={(e) => { e.preventDefault(); void enviar(); }}>
    <label htmlFor="criar-pedido" className="sr-only">{edicao ? 'Pedir alteração na lâmina' : 'Descreva o que quer criar'}</label>
    <textarea ref={compositor} id="criar-pedido" name="pedido" value={pedido} onChange={(e) => setPedido(e.target.value)} rows={4} maxLength={edicao ? 2000 : tipo === 'imagem' ? motor.dado?.limites?.pedido_caracteres || 1500 : 8000} placeholder={selecao && edicao ? `O que mudar em ${selecao.elemento.id}?…` : edicao ? 'O que podemos melhorar?…' : 'Descreva sua ideia…'} onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void enviar(); } }} />
    <div className="criar-compositor-barra"><button type="submit" className="criar-enviar ml-auto" aria-label={edicao ? 'Pedir alteração' : 'Criar peça'} disabled={!!bloqueioEnvio} aria-describedby={bloqueioEnvio ? 'criar-bloqueio' : undefined}><ArrowUp size={18} /></button></div>
    {bloqueioEnvio && <p id="criar-bloqueio" role="status" className="mt-2 text-k-sm text-koema-muted">{bloqueioEnvio}</p>}
   </form>
   <div className="criar-apoio">
    <span>{tipo === 'imagem' ? 'Gerada no motor local deste computador' /* 18/11 auditoria: Imagem não tem nuvem; dizer à vista */ : modeloDestino === 'local' ? 'Local' : 'Nuvem'} · Ctrl Enter para enviar</span>
    {/* onda30e (item 6): a escolha fica à vista, fora do fold fechado — não só citada, mutável aqui mesmo */}
    {tipo !== 'imagem' && <label className="criar-modelo-destino">Responde por
     <select value={modeloDestino} onChange={(e) => { modeloDestinoTocado.current = true; setModeloDestino(e.target.value as 'local' | 'nuvem'); }} disabled={!sobre.dado?.modelos?.nuvem && !sobre.dado?.modelos?.local}>
      <option value="local" disabled={!sobre.dado?.modelos?.local}>Modelo local{!sobre.dado?.modelos?.local ? ' (indisponível)' : ''}</option>
      <option value="nuvem" disabled={!sobre.dado?.modelos?.nuvem}>Sua assinatura/fonte{!sobre.dado?.modelos?.nuvem ? ' (indisponível)' : ''}</option>
     </select></label>}
    {tipo !== 'imagem' && modeloDestino === 'nuvem' && <ModeloCriar valor={destinoExterno} automatico={aberto ? 'Manter modelo da peça' : 'Automático'} mudar={(v) => { modeloDestinoTocado.current = true; setDestinoExterno(v); }} />}
    {anteriorPedido && <button disabled={emCurso} onClick={() => { setPedido(anteriorPedido); compositor.current?.focus(); }}>Pedir de novo</button>}
   </div>
   <details className="criar-opcoes"><summary>{tipo === 'imagem' ? 'Opções da imagem' : 'Resumo do pedido e sistema de design'}</summary>
    {tipo === 'imagem' ? <div className="criar-campos"><label>Proporção<select value={proporcao} onChange={(e) => setProporcao(e.target.value)}>{(motor.dado?.proporcoes || ['1:1', '16:9', '9:16', '4:3', '3:2'].map((nome) => ({ nome }))).map((p) => <option key={p.nome}>{p.nome}</option>)}</select></label><label>Quantidade<select value={quantidade} onChange={(e) => setQuantidade(Number(e.target.value))}>{Array.from({ length: motor.dado?.limites?.quantidade || 4 }, (_, i) => <option key={i + 1}>{i + 1}</option>)}</select></label></div>
     : <div className="criar-campos"><label>Sistema<select value={sistema} onChange={(e) => setSistema(e.target.value)}>{sistemas.map((s) => <option key={s.id} value={s.id}>{s.nome}</option>)}{!sistemas.length && <option value="">Nenhum disponível</option>}</select></label><label>Para quem<input value={para} maxLength={200} onChange={(e) => setPara(e.target.value)} /></label><label>Mensagem única<input value={mensagem} maxLength={400} onChange={(e) => setMensagem(e.target.value)} /></label></div>}
   </details>
   <details className="criar-opcoes"><summary>Disponibilidade e detalhes</summary><p>{motivo || 'Motor local disponível.'}</p>{tipo === 'imagem' ? <><p>{motor.dado?.modelo?.nome}</p><p>{motor.dado?.modelo?.arquivos.map((a) => `${a.papel}: ${a.presente ? 'presente' : 'ausente'}`).join(' · ')}</p><p>{motor.dado?.fila ? `${motor.dado.fila.gerando.length} gerando · ${motor.dado.fila.esperando} na fila` : 'Fila não informada pelo servidor.'}</p><p>{motor.dado?.portao?.motivo}</p><p>{motor.dado?.biblioteca?.pasta}</p></> : <p>Elementos: {sobre.dado?.catalogo?.elementos.join(', ') || 'Aguardando catálogo'}</p>}<button className="k-btn k-btn-sm" onClick={() => { void sobre.denovo(); void motor.denovo(); void carregar(); }}>Atualizar</button></details>
  </aside>
  <div className="criar-artefato">
   <header className="criar-barra">
    <nav aria-label="Tipo de artefato"><button aria-current={tipo === 'lamina' ? 'page' : undefined} disabled={emCurso || operando} onClick={() => navegar('lamina')}><FileText size={15} />Lâmina</button><button aria-current={tipo === 'deck' ? 'page' : undefined} disabled={emCurso || operando} onClick={() => navegar('deck')}><Layers size={15} />Deck</button><button aria-current={tipo === 'imagem' ? 'page' : undefined} disabled={emCurso || operando} onClick={() => navegar('imagem')}><ImageIcon size={15} />Imagem</button></nav>
    <button className="k-icone" aria-label="Atualizar recentes" disabled={carregando} onClick={() => void carregar()}><RefreshCw size={15} /></button>
   </header>
   {!aberto ? <div className="criar-recentes">
    <div className="criar-recentes-titulo"><div><span className="criar-sobretitulo">Seu espaço de criação</span><h3>Recentes</h3></div><span className="criar-suave">Lâminas e imagens, juntas</span></div>
    {carregando && <p role="status">Carregando suas criações…</p>}
    {!carregando && lista.length === 0 ? <div className="criar-primeira"><div className="criar-folha"><FileText size={38} strokeWidth={1} /><span>Sua próxima ideia<br />ganha forma aqui.</span></div><h3>Comece com uma ideia</h3><p>Peça à Koema ao lado. Sua criação aparece neste espaço.</p><div className="criar-sugestoes">{['Uma lâmina com os resultados do trimestre', 'Uma imagem de uma floresta ao amanhecer'].map((t, i) => <button key={t} onClick={() => { navegar(i ? 'imagem' : 'lamina'); setTimeout(() => { setPedido(t); compositor.current?.focus(); }, 0); }}>{i ? <ImageIcon size={16} /> : <FileText size={16} />}{t}</button>)}</div></div>
     : <div className="criar-galeria">{lista.map((item) => <a href={endereco(item.tipo, item.id)} className="criar-recente" key={`${item.tipo}/${item.id}`}><Miniatura item={item} /><div className="criar-recente-info"><strong>{item.titulo}</strong><span>{rotuloRecente(item)} · {Number.isNaN(Date.parse(item.data)) ? 'Data não informada' : new Date(item.data).toLocaleDateString('pt-BR')}</span></div></a>)}</div>}
    {paginaBib < paginasBib && <button className="k-btn criar-mais" disabled={maisImagens} onClick={async () => { setMaisImagens(true); try { const d = await api.biblioteca(paginaBib + 1); setImagens((a) => [...a, ...d.itens.filter((n) => !a.some((i) => i.id === n.id))]); setPaginaBib(d.pagina); setPaginasBib(d.paginas); } catch (e) { setErro(mensagemErro(e)); } finally { setMaisImagens(false); } }}>{maisImagens ? 'Carregando…' : 'Mais imagens da biblioteca'}</button>}
   </div> : <>
    <div className="criar-ferramentas"><button className="k-icone criar-voltar-barra" onClick={() => { window.location.hash = '#/criar'; }} aria-label="Voltar aos recentes" disabled={operando || emCurso}><ArrowLeft size={16} /></button><strong title={titulo}>{titulo}</strong>
     <label className="sr-only" htmlFor="criar-escala">Escala do artefato</label><select id="criar-escala" value={escala} onChange={(e) => setEscala(e.target.value)}><option value="auto">Ajustar</option><option value="50">50%</option><option value="100">100%</option></select>
     {edicao ? <><button disabled={operando || (!sujo && versao === base)} onClick={() => void salvar()}>{versao !== base ? 'Salvar como nova versão' : sujo ? 'Salvar' : 'Salvo'}</button>{sujo && <button disabled={operando} onClick={() => void carregarLamina(aberto.id, versao)}>Descartar</button>}<button disabled={operando || sujo || !peca || sobre.dado?.exportar?.png?.ok === false} title={sobre.dado?.exportar?.png?.motivo} onClick={() => void exportar('png')}>PNG</button><button disabled={operando || sujo || !peca || sobre.dado?.exportar?.pdf?.ok === false} title={sobre.dado?.exportar?.pdf?.motivo} onClick={() => void exportar('pdf')}>PDF</button></>
      : <a href={naUrl(arquivoImagem(aberto.id))} download={`${aberto.id}.png`} target="_blank" rel="noopener noreferrer">PNG</a>}
     <button disabled={carregandoArtefato || (edicao && !peca)} onClick={() => void copiar()}><Copy size={13} />{copiado ? 'Copiado' : 'Copiar'}</button>
    </div>
    {exportado && <div className="criar-exportado" role="status"><span>Arquivo gerado: <code>{exportado}</code></span><button onClick={() => { void navigator.clipboard.writeText(exportado).then(() => setCaminhoCopiado(true)).catch((e) => setErro(mensagemErro(e))); }}>{caminhoCopiado ? 'Caminho copiado' : 'Copiar caminho'}</button></div>}
    {edicao && <div className="criar-versoes" aria-label="Versões da lâmina">{versoes.map((v) => <button key={v.n} aria-pressed={v.n === versao} title={`${v.origem} · ${new Date(v.em).toLocaleString('pt-BR')}`} disabled={operando || emCurso} onClick={() => void abrirVersao(v.n)}>v{v.n}</button>)}<span>{operando ? 'Atualizando…' : sujo ? 'Alterações sem salvar · salve para atualizar a prévia' : 'Clique em uma versão para ver e comparar'}</span></div>}
    {diff && <div className="criar-diff" role="status"><strong>Diferença v{diff.a} → v{diff.b}</strong>{diff.igual ? <span>Sem alterações.</span> : <><span>+ {diff.acrescentados.map((e) => e.id).join(', ') || 'nenhum'}</span><span>− {diff.tirados.map((e) => e.id).join(', ') || 'nenhum'}</span>{diff.alterados.map((e) => <span key={e.id}>{e.id}: {e.campos.map((c) => c.campo).join(', ')}</span>)}{diff.peca.length > 0 && <span>Peça: {diff.peca.map((c) => c.campo).join(', ')}</span>}</>}<button onClick={() => setDiff(null)}>Fechar diferença</button></div>}
    {carregandoArtefato ? <div className="criar-espera" role="status">Abrindo seu artefato…</div>
     : edicao ? peca && html ? <CanvasLamina peca={peca} html={html} escala={escala} selecao={selecao} selecionar={setSelecao} alterar={(s, novo) => { setPeca((p) => p ? editar(p, s, novo) : p); setSujo(true); }} /> : <div className="criar-espera">Não foi possível abrir a lâmina.<button className="k-btn" onClick={() => void carregarLamina(aberto.id)}>Tentar de novo</button></div>
      : <div className="criar-imagem-area"><div className="criar-imagem-scroll"><img src={naUrl(arquivoImagem(aberto.id))} alt={ficha?.pedido || 'Imagem criada localmente'} onLoad={(e) => setLarguraImagem(e.currentTarget.naturalWidth)} style={escala === 'auto' ? {} : { width: larguraImagem * Number(escala) / 100, maxWidth: 'none', maxHeight: 'none' }} onError={() => setErro('A imagem não pôde ser carregada. Atualize os recentes ou abra outra imagem.')} /></div><details className="criar-origem"><summary>Ficha de proveniência</summary><pre>{JSON.stringify(ficha, null, 2)}</pre></details></div>}
   </>}
  </div>
 </section>;
}
