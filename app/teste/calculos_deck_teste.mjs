// Testes focalizados do contrato opcional de cálculos declarados por página.
// Cobre: erro real 6/26≠30%, sinais negativos, base zero, precisão e retrocompatibilidade.
import { executarCalculo, validarCalculos, idsDeElementos } from '../servidor/design/calculos.mjs';
import { validar } from '../servidor/design/peca.mjs';

const assert = (cond, msg) => { if (!cond) throw new Error(msg); };
const igual = (a, b, msg) => assert(a === b, `${msg}: esperado ${b}, recebido ${a}`);
const proximo = (a, b, tol, msg) => assert(Math.abs(a - b) <= tol, `${msg}: esperado ~${b}, recebido ${a}`);

// --- executarCalculo ---

// Erro real: 6/26 = 23,076...%, não 30%
{
 const r = executarCalculo({ operacao: 'participacao_percentual', operandos: [6, 26], precisao: 1 });
 assert(r.ok, '6/26 deve calcular sem erro');
 proximo(r.valor, 23.1, 0.05, '6/26≈23.1%');
}

// Sinais negativos em participação
{
 const r = executarCalculo({ operacao: 'participacao_percentual', operandos: [-6, 26], precisao: 1 });
 assert(r.ok, 'parte negativa deve calcular');
 proximo(r.valor, -23.1, 0.05, '-6/26≈-23.1%');
}

// Variação percentual positiva
{
 const r = executarCalculo({ operacao: 'variacao_percentual', operandos: [100, 120], precisao: 1 });
 assert(r.ok, 'variação positiva');
 proximo(r.valor, 20.0, 0.05, '100→120=+20%');
}

// Variação percentual negativa
{
 const r = executarCalculo({ operacao: 'variacao_percentual', operandos: [100, 80], precisao: 1 });
 assert(r.ok, 'variação negativa');
 proximo(r.valor, -20.0, 0.05, '100→80=-20%');
}

// Base zero em participação
{
 const r = executarCalculo({ operacao: 'participacao_percentual', operandos: [6, 0], precisao: 1 });
 assert(!r.ok && r.erro === 'base_zero', 'divisão por zero em participação deve falhar com base_zero');
}

// Base zero em variação
{
 const r = executarCalculo({ operacao: 'variacao_percentual', operandos: [0, 10], precisao: 1 });
 assert(!r.ok && r.erro === 'base_zero', 'divisão por zero em variação deve falhar com base_zero');
}

// Soma simples
{
 const r = executarCalculo({ operacao: 'soma', operandos: [10, 20, 30], precisao: 0 });
 assert(r.ok, 'soma deve calcular');
 igual(r.valor, 60, '10+20+30=60');
}

// Soma com negativos
{
 const r = executarCalculo({ operacao: 'soma', operandos: [10, -3, 5], precisao: 0 });
 assert(r.ok, 'soma com negativos');
 igual(r.valor, 12, '10-3+5=12');
}

// Precisão 0 arredonda inteiro
{
 const r = executarCalculo({ operacao: 'participacao_percentual', operandos: [1, 3], precisao: 0 });
 assert(r.ok, 'precisão 0');
 igual(r.valor, 33, '1/3≈33% com precisão 0');
}

// Precisão 4 mantém casas
{
 const r = executarCalculo({ operacao: 'participacao_percentual', operandos: [1, 3], precisao: 4 });
 assert(r.ok, 'precisão 4');
 proximo(r.valor, 33.3333, 0.00005, '1/3≈33.3333% com precisão 4');
}

// Operando não finito
{
 const r = executarCalculo({ operacao: 'soma', operandos: [1, Infinity], precisao: 0 });
 assert(!r.ok && r.erro === 'operando_nao_finito', 'Infinity deve ser rejeitado');
}

// Operação desconhecida
{
 const r = executarCalculo({ operacao: 'media', operandos: [1, 2], precisao: 1 });
 assert(!r.ok && r.erro === 'operacao_desconhecida', 'operação fora do catálogo deve falhar');
}

// --- validarCalculos ---

const idsPagina = new Set(['num1', 'num2', 'txt1']);

// Cálculo válido vinculado a elemento existente
{
 const erros = validarCalculos([{
 id: 'c1', operacao: 'participacao_percentual', operandos: [6, 26],
 resultado: 23.1, precisao: 1, elemento: 'num1', origem: 'fonte.pdf p.2'
 }], idsPagina);
 igual(erros.length, 0, 'cálculo válido não deve gerar erros');
}

// Resultado divergente (o erro real: declarou 30 mas é 23.1)
{
 const erros = validarCalculos([{
 id: 'c2', operacao: 'participacao_percentual', operandos: [6, 26],
 resultado: 30, precisao: 1, elemento: 'num1'
 }], idsPagina);
 assert(erros.length > 0, 'resultado 30 para 6/26 deve gerar erro');
 assert(erros.some(e => e.codigo === 'resultado_divergente'), 'erro deve ser resultado_divergente');
}

// Elemento inexistente
{
 const erros = validarCalculos([{
 id: 'c3', operacao: 'soma', operandos: [1, 2],
 resultado: 3, precisao: 0, elemento: 'inexistente'
 }], idsPagina);
 assert(erros.some(e => e.codigo === 'elemento_inexistente'), 'elemento inexistente deve gerar erro');
}

// Base zero gera erro na validação
{
 const erros = validarCalculos([{
 id: 'c4', operacao: 'participacao_percentual', operandos: [5, 0],
 resultado: 0, precisao: 1, elemento: 'num1'
 }], idsPagina);
 assert(erros.some(e => e.codigo === 'base_zero'), 'base zero deve gerar erro base_zero');
}

// Id repetido
{
 const erros = validarCalculos([
 { id: 'dup', operacao: 'soma', operandos: [1], resultado: 1, precisao: 0, elemento: 'num1' },
 { id: 'dup', operacao: 'soma', operandos: [2], resultado: 2, precisao: 0, elemento: 'num2' },
 ], idsPagina);
 assert(erros.some(e => e.codigo === 'id_repetido'), 'id repetido deve gerar erro');
}

// calculos undefined/null não gera erro (retrocompatibilidade)
{
 igual(validarCalculos(undefined, idsPagina).length, 0, 'undefined é aceito');
 igual(validarCalculos(null, idsPagina).length, 0, 'null é aceito');
}

// --- idsDeElementos ---
{
 const pagina = { elementos: [
 { id: 'a', tipo: 'titulo' },
 { id: 'b', tipo: 'grupo', elementos: [{ id: 'c', tipo: 'numero' }, { id: 'd', tipo: 'texto' }] },
 ]};
 const ids = idsDeElementos(pagina);
 assert(ids.has('a') && ids.has('b') && ids.has('c') && ids.has('d'), 'deve incluir filhos de grupo');
 igual(ids.size, 4, 'tamanho correto');
}

// --- Integração com validar() de peca.mjs ---

const pecaBase = {
 formato: 1, tipo: 'lamina', quadro: { largura: 1920, altura: 1080 }, sistema: 'koema',
 paginas: [{ id: 'p1', elementos: [{ id: 'e1', tipo: 'numero', caixa: [80, 80, 200, 100], valor: 23.1 }] }],
};

// Peça sem calculos segue válida (retrocompatibilidade)
{
 const r = validar(pecaBase);
 assert(r.ok, 'peça sem calculos deve ser válida');
}

// Peça com calculos válidos
{
 const peca = { ...pecaBase, paginas: [{ ...pecaBase.paginas[0], calculos: [{
 id: 'c1', operacao: 'participacao_percentual', operandos: [6, 26],
 resultado: 23.1, precisao: 1, elemento: 'e1'
 }] }] };
 const r = validar(peca);
 assert(r.ok, 'peça com cálculo válido deve passar');
}

// Peça com cálculo errado falha
{
 const peca = { ...pecaBase, paginas: [{ ...pecaBase.paginas[0], calculos: [{
 id: 'c1', operacao: 'participacao_percentual', operandos: [6, 26],
 resultado: 30, precisao: 1, elemento: 'e1'
 }] }] };
 const r = validar(peca);
 assert(!r.ok, 'peça com cálculo divergente deve falhar');
 assert(r.erros.some(e => e.codigo === 'resultado_divergente'), 'erro deve ser resultado_divergente');
}

console.log('calculos_deck_teste: todos os testes passaram');