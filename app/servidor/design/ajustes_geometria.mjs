// Ajustes mecânicos na geração: nunca mudam palavras, números ou evidências.
// A validação completa e a medição no navegador continuam obrigatórias depois.
import { LIMITES } from './peca.mjs';
export function ajustarGeometria(peca, sistema, roteiro) {
  if (!Array.isArray(peca?.paginas) || peca.paginas.length>LIMITES.paginas) return peca;
  for (let pi=0; pi<peca.paginas.length; pi++) {
    const pagina = peca.paginas[pi];
    const elementos = pagina?.elementos;
    if (!Array.isArray(elementos) || elementos.length>60) continue;
    separarMetricas(elementos);
    limparLegendaGraficoVazia(elementos);
    for (const g of elementos) {
      if (g?.tipo !== 'grupo' || !Array.isArray(g.elementos) || g.elementos.length>60 || !caixaValida(g.caixa)) continue;
      separarMetricas(g.elementos);
      limparLegendaGraficoVazia(g.elementos);
      const [x,y,w,h] = g.caixa;
      const relativa = e => caixaValida(e?.caixa) && contem([0,0,w,h],e.caixa);
      const absoluta = e => caixaValida(e?.caixa) && contem(g.caixa,e.caixa);
      if (!g.elementos.every(relativa) && g.elementos.every(absoluta))
        for (const e of g.elementos) e.caixa = [e.caixa[0]-x,e.caixa[1]-y,e.caixa[2],e.caixa[3]];
    }
    alinharTituloDoRoteiro(elementos, roteiro?.slides?.[pi]?.titulo);
    ajustarTextos(elementos,1920,1080,sistema);
    // Segunda opção de composição: quando título ainda transborda após ajuste local,
    // tenta banda de título com largura útil e desloca corpo para baixo.
    recomporPaginaSeTituloTransborda(elementos,1920,1080,sistema);
    for (const g of elementos) if (g?.tipo === 'grupo' && Array.isArray(g.elementos) && caixaValida(g.caixa))
      ajustarTextos(g.elementos,g.caixa[2],g.caixa[3],sistema);
  }
  return peca;
}
const caixaValida = c => Array.isArray(c) && c.length===4 && c.every(Number.isFinite) && c[2]>0 && c[3]>0;
const contem = (a,b) => b[0]>=a[0] && b[1]>=a[1] && b[0]+b[2]<=a[0]+a[2] && b[1]+b[3]<=a[1]+a[3];
const cruza = (a,b) => Math.min(a[0]+a[2],b[0]+b[2])-Math.max(a[0],b[0])>2 && Math.min(a[1]+a[3],b[1]+b[3])-Math.max(a[1],b[1])>2;
// Remove campo legenda vazio de gráfico (opcional no esquema); preserva se houver conteúdo.
function limparLegendaGraficoVazia(elementos) {
  for (const e of elementos) {
    if (e?.tipo === 'grafico' && Object.hasOwn(e, 'legenda')) {
      const lg = e.legenda;
      if (lg === '' || lg === null || lg === undefined) delete e.legenda;
    }
  }
}
// Se a página tem exatamente um elemento titulo e ele não bate com o roteiro, substitui pelo título planejado.
// Quando há zero ou múltiplos títulos, não mexe: a conferência de deck já devolve erro de titulo_roteiro.
function alinharTituloDoRoteiro(elementos, tituloRoteiro) {
  if (typeof tituloRoteiro !== 'string' || !tituloRoteiro.trim()) return;
  const titulos = elementos.filter(e => e?.tipo === 'titulo');
  if (titulos.length !== 1) return;
  const t = titulos[0];
  if (typeof t.texto === 'string' && t.texto.trim() === tituloRoteiro.trim()) return;
  t.texto = tituloRoteiro.trim();
}
function alturaDoTexto(texto, largura, estilo, sis) {
  if (typeof texto !== 'string' || !largura || largura <= 0) return null;
  const t = sis?.tipo?.[estilo];
  if (!t || !t.t || !t.a) return null;
  const chars = Math.max(1, Math.floor(largura / (0.6 * t.t)));
  const linhas = texto.split('\n').reduce((n, l) => n + Math.max(1, Math.ceil(l.length / chars)), 0);
  return Math.ceil((linhas * t.t * t.a + 4) / 8) * 8;
}
function ajustarTextos(elementos, w, h, sis) {
  for (const e of elementos) {
    if (!['titulo', 'texto'].includes(e?.tipo) || !caixaValida(e.caixa) || typeof e.texto !== 'string') continue;
    // Display é para poucas palavras; título mantém o destaque sem transformar
    // um parágrafo em letras gigantes. A frase é preservada integralmente.
    if (e.estilo === 'display' && e.texto.length > 45 && sis?.tipo?.titulo) e.estilo = 'titulo';
    const estilo = e.estilo || (e.tipo === 'titulo' ? 'titulo' : 'corpo');
    const atualH = alturaDoTexto(e.texto, e.caixa[2], estilo, sis);
    if (atualH == null || atualH <= e.caixa[3]) continue;
    // Tenta primeiro ampliar a largura dentro da margem do container sem colidir; só depois cresce a altura.
    let melhor = null;
    const passo = 8;
    const maxW = w - e.caixa[0];
    for (let nw = e.caixa[2] + passo; nw <= maxW; nw += passo) {
      const nh = alturaDoTexto(e.texto, nw, estilo, sis);
      if (nh == null) continue;
      const cand = [e.caixa[0], e.caixa[1], nw, nh];
      if (!contem([0, 0, w, h], cand)) break;
      if (elementos.some(o => o !== e && o?.tipo !== 'forma' && caixaValida(o?.caixa) && cruza(cand, o.caixa))) continue;
      melhor = cand;
      if (nh <= e.caixa[3]) break; // já coube na altura original
    }
    if (melhor) { e.caixa = melhor; continue; }
    // Sem ganho de largura viável: tenta só altura, como antes.
    const nova = [e.caixa[0], e.caixa[1], e.caixa[2], atualH];
    if (!contem([0, 0, w, h], nova)) continue;
    const bloqueia = elementos.some(outro => outro !== e && outro?.tipo !== 'forma' && caixaValida(outro?.caixa) && cruza(nova, outro.caixa));
    if (!bloqueia) e.caixa = nova;
  }
}

// Segunda opção de composição: aplicada SOMENTE quando o título ainda transborda
// após ajustarTextos. Propõe banda de título com largura útil (margem simétrica),
// mede altura realista do token e desloca o corpo para baixo sem colidir.
// Preserva IDs, textos, números e evidências; só muda caixa/estilo.
// Se não houver solução material, não altera nada (o gerador recebe os erros originais).
function recomporPaginaSeTituloTransborda(elementos, w, h, sis) {
  const titulo = elementos.find(e => e?.tipo === 'titulo' && caixaValida(e.caixa) && typeof e.texto === 'string');
  if (!titulo) return;
  const estiloAtual = titulo.estilo || 'titulo';
  const hAtual = alturaDoTexto(titulo.texto, titulo.caixa[2], estiloAtual, sis);
  if (hAtual == null || hAtual <= titulo.caixa[3]) return; // já cabe, nada a fazer

  // Hierarquia permitida: display -> titulo -> subtitulo. Nunca vira legenda/corpo.
  const hierarquia = ['display', 'titulo', 'subtitulo'];
  const idxAtual = hierarquia.indexOf(estiloAtual);
  const candidatos = idxAtual >= 0 ? hierarquia.slice(idxAtual) : [estiloAtual];

  const margemX = Math.max(80, titulo.caixa[0]);
  const maxW = w - 2 * margemX;
  if (maxW < 320) return;

  let melhor = null;
  for (const est of candidatos) {
    const nh = alturaDoTexto(titulo.texto, maxW, est, sis);
    if (nh == null) continue;
    const novaCaixaTitulo = [margemX, titulo.caixa[1], maxW, nh];
    if (!contem([0, 0, w, h], novaCaixaTitulo)) continue;

    // Deslocamento vertical necessário para o corpo
    const delta = Math.max(0, (titulo.caixa[1] + nh) - (titulo.caixa[1] + titulo.caixa[3]));
    const corpoCandidatos = [];
    let viavel = true;
    for (const e of elementos) {
      if (e === titulo || !caixaValida(e.caixa)) continue;
      if (e.tipo === 'forma') continue; // formas decorativas não deslocam
      const novoY = e.caixa[1] + delta;
      const novaCaixa = [e.caixa[0], novoY, e.caixa[2], e.caixa[3]];
      if (!contem([0, 0, w, h], novaCaixa)) { viavel = false; break; }
      // Verifica colisão com outros elementos (exceto título que será movido)
      for (const o of elementos) {
        if (o === e || o === titulo || !caixaValida(o.caixa) || o.tipo === 'forma') continue;
        const outroY = o.caixa[1] + delta;
        const outraCaixa = [o.caixa[0], outroY, o.caixa[2], o.caixa[3]];
        if (cruza(novaCaixa, outraCaixa)) { viavel = false; break; }
      }
      if (!viavel) break;
      corpoCandidatos.push({ e, novaCaixa });
    }
    if (!viavel) continue;

    // Verifica se título novo não colide com corpo deslocado
    let tituloColide = false;
    for (const { novaCaixa } of corpoCandidatos) {
      if (cruza(novaCaixaTitulo, novaCaixa)) { tituloColide = true; break; }
    }
    if (tituloColide) continue;

    melhor = { est, novaCaixaTitulo, corpoCandidatos };
    break; // primeira solução viável na hierarquia é a melhor
  }

  if (!melhor) return;
  titulo.caixa = melhor.novaCaixaTitulo;
  if (melhor.est !== estiloAtual) titulo.estilo = melhor.est;
  for (const { e, novaCaixa } of melhor.corpoCandidatos) e.caixa = novaCaixa;
}

export function unidadesMistas(g) {
  if(g?.tipo!=='grafico' || !Array.isArray(g.dados?.categorias))return false;
  const u=g.dados.categorias.map(c=>typeof c!=='string'?null: /%/.test(c)?'percentual':/\bdias?\b/i.test(c)?'dias':/\bhoras?\b|\(h\)/i.test(c)?'horas':/R\$/.test(c)?'reais':null);
  return u.every(Boolean) && new Set(u).size>1;
}
function separarMetricas(elementos) {
  for(let i=elementos.length-1;i>=0;i--){
    const g=elementos[i];
    if(!unidadesMistas(g)||g.forma!=='barra'||!caixaValida(g.caixa)||typeof g.id!=='string')continue;
    const {categorias,series}=g.dados,n=categorias.length;
    if(n<2||n>3||!Array.isArray(series)||!series.every(s=>Array.isArray(s.valores)&&s.valores.length===n&&s.valores.every(Number.isFinite)))continue;
    if(categorias.some(c=>(g.titulo ? g.titulo+' · '+c : c).length>120))continue;
    const [x,y,w,h]=g.caixa,largura=(w-32*(n-1))/n;if(largura<360)continue;
    const ids=new Set(elementos.map(e=>e?.id));
    const graficos=categorias.map((categoria,j)=>{
      let k=0,id=g.id.slice(0,32)+'_m'+(j+1);while(ids.has(id))id=g.id.slice(0,28)+'_m'+(j+1)+'_'+(++k);ids.add(id);
      return {...g,id,caixa:[x+j*(largura+32),y,largura,h],titulo:g.titulo ? g.titulo+' · '+categoria : categoria,
        dados:{categorias:[categoria],series:series.map(s=>({...s,valores:[s.valores[j]]}))}};
    });
    elementos.splice(i,1,...graficos);
  }
}
