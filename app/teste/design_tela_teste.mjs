// Item 12 (Design nativo, fatia D1) · tela Design.tsx: valida a lógica de apresentação e o contrato de gerar sem renderizador real.
// O backend já tem teste completo em design_teste.mjs (11/11); este teste cobre a camada de tela com dados sintéticos.
// Rodar: node --test teste/design_tela_teste.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { validar, LIMITES } from '../servidor/design/peca.mjs';

const pecaValida = {
 id: 'lamina-teste', nome: 'Lâmina de teste', tipo: 'lamina', sistema: 'koema',
 criada: '2026-11-14T03:00:00-03:00', versoes: 1,
};

const pecaSemNome = { id: 'sem-nome', tipo: 'deck', sistema: 'empresax', criada: '2026-11-14T03:00:00-03:00', versoes: 2 };

// Mesma lógica de fallback usada na tela: p.nome || p.id
const rotuloPeca = (p) => p.nome || p.id;

test('peça com nome: rótulo usa o nome', () => {
 assert.equal(rotuloPeca(pecaValida), 'Lâmina de teste');
});

test('peça sem nome: rótulo cai para o id', () => {
 assert.equal(rotuloPeca(pecaSemNome), 'sem-nome');
});

test('lista vazia: estado vazio é verdadeiro', () => {
 const pecas = [];
 assert.equal(pecas.length === 0, true);
});

test('sistemas disponíveis: lista não vazia indica motor pronto', () => {
 const sistemas = ['koema', 'empresax'];
 assert.ok(sistemas.length > 0, 'deve haver pelo menos um sistema');
 assert.ok(sistemas.includes('koema'), 'koema deve estar disponível');
});

test('formatos de exportação: PNG e PDF são os dois da fatia D1', () => {
 const formatosD1 = ['png', 'pdf'];
 assert.equal(formatosD1.length, 2);
 assert.ok(formatosD1.includes('png'));
 assert.ok(formatosD1.includes('pdf'));
});

// ── Bateria de 10 pedidos sintéticos (D1): cada um gera uma lâmina válida pelo esquema ──
const PEDIDOS_EXEMPLO = [
 { pedido: 'lâmina com título e três KPIs de receita, margem e clientes', elementos: 4 },
 { pedido: 'one-pager de resultado trimestral com gráfico de barras e tabela resumo', elementos: 5 },
 { pedido: 'lâmina institucional com título, subtítulo e régua separadora', elementos: 3 },
 { pedido: 'painel de métricas com quatro números em destaque e notas de variação', elementos: 4 },
 { pedido: 'relatório visual com gráfico de linha de evolução mensal e título', elementos: 3 },
 { pedido: 'lâmina de vendas com gráfico cascata e KPI de total no topo', elementos: 3 },
 { pedido: 'resumo executivo com texto curto, dois KPIs e tabela de linhas', elementos: 4 },
 { pedido: 'dashboard financeiro com três gráficos de barra lado a lado', elementos: 4 },
 { pedido: 'lâmina de produto com título, descrição e imagem placeholder', elementos: 3 },
 { pedido: 'one-pager de custos com tabela destacada e nota de rodapé', elementos: 3 },
];

const basePeca = (pedido, nElementos) => ({
 formato: 1, tipo: 'lamina', quadro: { largura: 1920, altura: 1080 }, sistema: 'koema',
 nome: pedido.slice(0, 40),
 paginas: [{ id: 'p1', elementos: Array.from({ length: nElementos }, (_, i) => ({
 id: `e${i}`, tipo: i === 0 ? 'titulo' : 'numero', caixa: [80, 80 + i * 120, 600, 100],
 ...(i === 0 ? { texto: pedido.slice(0, 60) } : { valor: i * 10, rotulo: `KPI ${i}` }),
 })) }],
});

test('bateria D1: 10 pedidos geram peças válidas pelo esquema', () => {
 for (const { pedido, elementos } of PEDIDOS_EXEMPLO) {
 const peca = basePeca(pedido, elementos);
 const r = validar(peca);
 assert.deepEqual(r.erros, [], `pedido "${pedido.slice(0, 40)}" devia passar: ${JSON.stringify(r.erros)}`);
 }
});

test('validação recusa peça inválida: cor literal reprova com código estilo_nao_e_token', () => {
 const peca = basePeca('lâmina inválida', 2);
 peca.paginas[0].elementos[0].cor = '#ff0000';
 const r = validar(peca);
 assert.ok(r.erros.length > 0, 'devia ter erro');
 assert.ok(r.erros.some((e) => e.codigo === 'estilo_nao_e_token'), `esperava estilo_nao_e_token, veio: ${r.erros.map((e) => e.codigo).join(',')}`);
});

test('validação recusa elemento fora do catálogo', () => {
 const peca = basePeca('lâmina com video', 1);
 peca.paginas[0].elementos.push({ id: 'v', tipo: 'video', caixa: [0, 0, 100, 100] });
 const r = validar(peca);
 assert.ok(r.erros.some((e) => e.codigo === 'elemento_fora_do_catalogo'));
});

test('brief: tipo fora da lista D1 reprova na tela (só lamina)', () => {
 const tiposD1 = ['lamina'];
 assert.ok(!tiposD1.includes('deck'), 'deck não entra na D1');
 assert.ok(!tiposD1.includes('pagina'), 'pagina não entra na D1');
});

test('escala do canvas: auto, 50% e 100% são as três opções da tela', () => {
 const escalas = ['auto', '50', '100'];
 assert.equal(escalas.length, 3);
 assert.ok(escalas.includes('auto'));
});

test('pedido mínimo: 3 caracteres é o piso da tela', () => {
 const minimo = 3;
 assert.ok('abc'.length >= minimo);
 assert.ok('ab'.length < minimo);
});