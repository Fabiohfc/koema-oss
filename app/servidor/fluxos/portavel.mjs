// Pacote local de rascunho manual. O digest confere integridade, não identidade.
import { recusa } from '../onda2/comum.mjs';
import { derivarGrafo } from './grafo.mjs';
import { ID, shaDe, validar } from './modelo.mjs';

const SCHEMA='koema.fluxos.portavel/v1', TETO=65536;
const falha = (status, msg) => recusa(status, msg);
const obj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const so = (v, k) => obj(v) && Object.keys(v).every(x => k.includes(x));
const objetoCorreto = (v,k) => so(v,k) && Object.keys(v).length === k.length;
const texto = v => JSON.stringify(v,null,2)+'\n';
const tamanho = str => Buffer.byteLength(str, 'utf8');
const opcional = v => v===undefined || typeof v==='string';
const escalar = v => v===null || ['string','number','boolean'].includes(typeof v);
const formaPasso = p => so(p,['id','tipo','nome','params','proximo']) &&
    typeof p.id==='string' && opcional(p.nome) && opcional(p.proximo) &&
    ['aviso_app','condicao'].includes(p.tipo) && obj(p.params) && Object.values(p.params).every(escalar);
export const idDoNome = nome => nome.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()
  .replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,40);

function validarSubconjunto(definicao) {
  if (!so(definicao,['id','nome','descricao','gatilhos','passos']) ||
      typeof definicao.nome!=='string' || !opcional(definicao.descricao) ||
      !Array.isArray(definicao.gatilhos) || definicao.gatilhos.length!==1 ||
      !objetoCorreto(definicao.gatilhos[0],['id','tipo']) || definicao.gatilhos[0].tipo!=='manual' || typeof definicao.gatilhos[0].id!=='string' ||
      !Array.isArray(definicao.passos) || !definicao.passos.length || definicao.passos.length>50 ||
      !definicao.passos.every(formaPasso) ||
      !validar(definicao).ok) return falha(422,'Este pacote só aceita fluxo manual válido, com condições e avisos locais.');
  const grafo=derivarGrafo(definicao);
  if (grafo.avisos.length || grafo.nos.length>52 || grafo.ligacoes.length>101)
    return falha(422,'Topologia fora dos limites do formato portátil.');
  return grafo;
}

function svg(grafo) {
  const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'})[c]);
  const rotulos={manual:'Início manual',condicao:'Condição',aviso_app:'Aviso no app',fim:'Fim'};
  const mid=i=>52+i*65, indices=new Map(grafo.nos.map((n,i)=>[n.id,i]));
  const altura=mid(grafo.nos.length)+14;
  const nos=grafo.nos.map((n,i)=>`<g><rect x="28" y="${mid(i)-18}" width="290" height="36" rx="6" fill="#f4f7ff" stroke="#566d9b"/><text x="42" y="${mid(i)+5}">${esc(rotulos[n.tipo])}${n.classe==='passo'?' · '+esc(n.id):''}</text></g>`).join('');
  const ligacoes=grafo.ligacoes.map((l,i)=>{
    const de=mid(indices.get(l.de)), para=mid(indices.get(l.para));
    const x=363+(i%13)*15, desloc=l.saida==='falso'?8:-8;
    return `<g><path d="M318 ${de+desloc} H${x} V${para+desloc} H322" fill="none" stroke="${l.saida==='falso'?'#745864':'#2e5279'}" marker-end="url(#ponta)"/><title>${esc(l.de)} → ${esc(l.para)} (${esc(l.saida)})</title><text x="${x+4}" y="${de+desloc-2}" font-size="11">${esc(l.saida)}</text></g>`;
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="${altura}" viewBox="0 0 640 ${altura}" role="img" data-versao="1"><title>Grafo manual da automação</title><defs><marker id="ponta" markerWidth="7" markerHeight="7" refX="6" refY="3" orient="auto"><path d="M0 0 L6 3 L0 6 Z" fill="#2e5279"/></marker></defs><rect width="640" height="${altura}" fill="white"/><g font-family="sans-serif" font-size="14" fill="#18253d">${nos}${ligacoes}</g></svg>\n`;
}

export function exportarPortavel(definicao, formato) {
  const g=validarSubconjunto(definicao), {id:_id,...fluxo}=definicao;
  const pacote={schema:SCHEMA,fluxo,sha256:shaDe(fluxo)}, conteudo=texto(pacote);
  if (tamanho(conteudo)>TETO) return falha(413,'Pacote portátil excede 64 KiB.');
  if (formato==='json') return {formato,conteudo};
  if (formato==='svg') return {formato,conteudo:svg(g)};
  return falha(400,'Formato de exportação não suportado.');
}

export function previaPortavel(c, acervo) {
  if (!objetoCorreto(c,['arquivo','nome']) || typeof c.arquivo!=='string' ||
      typeof c.nome!=='string' || !c.nome.trim() || c.nome.length>80)
    return falha(400,'Escolha um arquivo e um nome para o rascunho.');
  if (tamanho(c.arquivo)>TETO) return falha(413,'Pacote portátil excede 64 KiB.');
  let p;
  try { p=JSON.parse(c.arquivo); } catch { return falha(422,'O arquivo não é um pacote portátil válido.'); }
  if (!objetoCorreto(p,['schema','fluxo','sha256']) || p.schema!==SCHEMA ||
      !so(p.fluxo,['nome','descricao','gatilhos','passos']) || !Object.hasOwn(p.fluxo,'nome') ||
      typeof p.sha256!=='string' || !/^[a-f0-9]{64}$/.test(p.sha256))
    return falha(422,'Formato de pacote não suportado.');
  // Valide profundidade/forma pelo modelo antes do hash canônico.
  const definicaoFonte={...p.fluxo,id:'portavel-verificacao'};
  validarSubconjunto(definicaoFonte);
  if (texto(p)!==c.arquivo || shaDe(p.fluxo)!==p.sha256) return falha(422,'O conteúdo mudou após a exportação.');
  const nome=c.nome.trim(), id=idDoNome(nome);
  if (!ID.test(id) || id==='nova' || acervo.versoes(id).length)
    return falha(409,'Já existe uma automação com este nome ou ele é reservado. Escolha outro.');
  const definicao={...p.fluxo,id,nome};
  validarSubconjunto(definicao);
  return {definicao};
}
