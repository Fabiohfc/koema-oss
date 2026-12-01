import { TOKENS_COR, TOKENS_TIPO, TIPOS_PECA, GRAFICOS, FORMAS, ALINHAMENTOS, LIMITES } from './peca.mjs';

const texto = max => ({ type: 'string', minLength: 1, maxLength: max });
const lista = (items, minItems = 1, maxItems = 60) => ({ type: 'array', items, minItems, maxItems });
const obj = (properties, required) => ({ type: 'object', properties, required, additionalProperties: false });
const id = { ...texto(40), pattern: '^[a-z][a-z0-9_-]*$' };
const cor = { type: 'string', enum: [...TOKENS_COR] };
const alinhamento = { type: 'string', enum: [...ALINHAMENTOS] };
const ref = obj({ dado: texto(64) }, ['dado']);
const celula = { anyOf: [{ type: 'number' }, { type: 'string', maxLength: LIMITES.rotulo }] };
const valor = { anyOf: [celula, ref] };

// A CLI confere tipos e envelope. As regras por tipo de elemento ficam no
// validador do app, que devolve erros junto do rascunho. Uma união discriminada
// completa fazia a CLI gastar várias gerações escondidas e abortar antes disso.
function elemento(comGrupo) {
  const series = obj({ categorias: lista(texto(40), 1, LIMITES.pontos), series: lista(obj({ nome: texto(60), valores: lista({ type: 'number' }, 1, LIMITES.pontos) }, ['nome', 'valores']), 1, LIMITES.series) }, ['categorias', 'series']);
  const livre = max => ({ type: 'string', maxLength: max });
  const propriedades = {
    id, tipo: {type:'string', enum: ['titulo','texto','numero','tabela','grafico','imagem','forma', ...(comGrupo ? ['grupo'] : [])]},
    caixa: lista({type:'number'},4,4), texto: livre(LIMITES.texto),
    estilo: {type:'string',enum:[...TOKENS_TIPO]}, cor, alinhamento, valor,
    rotulo: livre(LIMITES.rotulo), nota: livre(LIMITES.rotulo), cor_nota: cor,
    colunas: lista(obj({titulo: livre(LIMITES.rotulo), alinhamento},['titulo']),1,LIMITES.colunas),
    linhas: {anyOf:[lista(lista(celula,1,LIMITES.colunas),1,LIMITES.linhas),ref]},
    destaque: {type:'integer',minimum:0,maximum:LIMITES.linhas-1},
    forma: {type:'string',enum:[...GRAFICOS,...FORMAS]}, dados:{anyOf:[series,ref]},
    titulo: livre(LIMITES.rotulo), total: livre(40), origem: livre(100), legenda: livre(LIMITES.rotulo), fundo:cor,borda:cor,
  };
  if (comGrupo) propriedades.elementos = lista(elemento(false),1,LIMITES.elementos);
  return obj(propriedades,['id','tipo','caixa']);
}

export function esquemaRoteiro(quantidade) {
  return obj({ slides: lista(obj({ titulo: texto(LIMITES.titulo), evidencia: texto(800), composicao: texto(800) }, ['titulo', 'evidencia', 'composicao']), quantidade || 1, quantidade || LIMITES.paginas) }, ['slides']);
}

export function esquemaPeca({ tipo, sistema, quantidade } = {}) {
  const calculo = obj({
    id, operacao: { type: 'string', enum: ['participacao_percentual', 'variacao_percentual', 'soma'] },
    operandos: lista({ type: 'number' }, 1, 20), resultado: { type: 'number' },
    precisao: { type: 'integer', minimum: 0, maximum: 4 },
    origem: texto(200), elemento: id,
  }, ['id', 'operacao', 'operandos', 'resultado', 'precisao', 'elemento']);
  const pagina = obj({ id, titulo: texto(LIMITES.titulo), fundo: cor, notas: texto(LIMITES.notas), elementos: lista(elemento(true), 1, LIMITES.elementos), calculos: lista(calculo, 0, 40) }, ['id', 'elementos']);
  return obj({ formato: { type: 'number', const: 1 }, tipo: tipo ? { type: 'string', const: tipo } : { type: 'string', enum: [...TIPOS_PECA] }, nome: texto(80),
    quadro: obj({ largura: { type: 'number', const: 1920 }, altura: { type: 'number', const: 1080 } }, ['largura', 'altura']),
    sistema: sistema ? { type: 'string', const: sistema } : texto(40), paginas: lista(pagina, quantidade || 1, quantidade || (tipo === 'lamina' ? 1 : LIMITES.paginas)) },
  ['formato', 'tipo', 'nome', 'quadro', 'sistema', 'paginas']);
}
