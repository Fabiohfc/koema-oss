// Avaliação pequena e sintética da busca BM25 local. Não lê memórias do usuário.
// Execução: cd app && node scripts/avaliar_memoria_sintetica.mjs
import { bm25 } from '../servidor/identidade/memoria_local.mjs';

const docs = [
  { id: 'rede', texto: 'A internet falhou e o roteador perdeu conexão.' },
  { id: 'financas', texto: 'O orçamento do projeto precisa ser revisado.' },
  { id: 'reuniao', texto: 'A reunião com a equipe será terça-feira.' },
  { id: 'viagem', texto: 'A viagem de férias será no Peru.' },
  { id: 'saude', texto: 'O exercício físico acontece pela manhã.' },
];
const casos = [
  { grupo: 'palavras_em_comum', consulta: 'roteador conexão', esperado: 'rede' },
  { grupo: 'palavras_em_comum', consulta: 'orçamento projeto', esperado: 'financas' },
  { grupo: 'palavras_em_comum', consulta: 'equipe reunião', esperado: 'reuniao' },
  { grupo: 'parafrase', consulta: 'equipamento de rede sem acesso', esperado: 'rede' },
  { grupo: 'parafrase', consulta: 'planejamento financeiro da iniciativa', esperado: 'financas' },
  { grupo: 'parafrase', consulta: 'encontro de trabalho na terça', esperado: 'reuniao' },
  { grupo: 'parafrase', consulta: 'destino das férias', esperado: 'viagem' },
  { grupo: 'parafrase', consulta: 'treino matinal', esperado: 'saude' },
];

for (const radical of [false, true]) {
  const resultados = casos.map(({ grupo, consulta, esperado }) => {
    const ranking = bm25(docs, consulta, { limite: 5, radical });
    const indice = ranking.findIndex((item) => item.id === esperado);
    return { grupo, consulta, esperado, primeiro: ranking[0]?.id ?? null, posicao: indice < 0 ? null : indice + 1 };
  });
  const grupos = Object.fromEntries(['palavras_em_comum', 'parafrase'].map((grupo) => {
    const itens = resultados.filter((r) => r.grupo === grupo);
    return [grupo, { casos: itens.length, primeiro: itens.filter((r) => r.posicao === 1).length, entre_cinco: itens.filter((r) => r.posicao !== null).length }];
  }));
  console.log(JSON.stringify({ modo: radical ? 'bm25_radical' : 'bm25_exato', grupos, resultados }, null, 2));
}
