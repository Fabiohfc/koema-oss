// Contrato opcional de cálculos declarados por página (retrocompatível).
// Valida operações aritméticas restritas sem eval; erros entram na tentativa normal antes de gravar.
// Não verifica prosa arbitrária nem origem factual — apenas a coerência numérica declarada.

export const OPERACOES = Object.freeze(['participacao_percentual', 'variacao_percentual', 'soma']);
export const PRECISOES = Object.freeze([0, 1, 2, 3, 4]);
const TOLERANCIA_PADRAO = 1e-9;

const eObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const eNumFinito = (v) => typeof v === 'number' && Number.isFinite(v);

/** Arredonda para N casas decimais usando fator de escala inteiro para evitar drift de ponto flutuante. */
function arredondar(valor, precisao) {
  if (!Number.isFinite(valor)) return NaN;
  if (!Number.isInteger(precisao) || precisao < 0) return NaN;
  const fator = 10 ** precisao;
  // Math.round lida corretamente com sinais negativos em JS moderno
  return Math.round(valor * fator) / fator;
}

/** Compara dois números com tolerância relativa/absoluta mista. */
function igualComTolerancia(a, b, precisao) {
  if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
  const arredA = arredondar(a, precisao);
  const arredB = arredondar(b, precisao);
  if (!Number.isFinite(arredA) || !Number.isFinite(arredB)) return false;
  const diff = Math.abs(arredA - arredB);
  // tolerância absoluta baseada na precisão + margem mínima para zeros
  const tol = Math.max(TOLERANCIA_PADRAO, 10 ** (-precisao) * 0.5);
  return diff <= tol;
}

/** Executa uma operação restrita. Devolve { ok, valor?, erro? }. Nunca lança. */
export function executarCalculo(calc) {
  if (!eObj(calc)) return { ok: false, erro: 'calculo_invalido' };
  const { operacao, operandos, precisao } = calc;

  if (!OPERACOES.includes(operacao)) return { ok: false, erro: 'operacao_desconhecida' };
  if (!PRECISOES.includes(precisao)) return { ok: false, erro: 'precisao_invalida' };
  if (!Array.isArray(operandos)) return { ok: false, erro: 'operandos_invalidos' };

  if (operacao === 'soma') {
    if (operandos.length < 1) return { ok: false, erro: 'operandos_insuficientes' };
    if (!operandos.every(eNumFinito)) return { ok: false, erro: 'operando_nao_finito' };
    const total = operandos.reduce((acc, v) => acc + v, 0);
    if (!Number.isFinite(total)) return { ok: false, erro: 'resultado_nao_finito' };
    return { ok: true, valor: arredondar(total, precisao) };
  }

  if (operacao === 'participacao_percentual') {
    if (operandos.length !== 2) return { ok: false, erro: 'operandos_insuficientes' };
    const [parte, base] = operandos;
    if (!eNumFinito(parte) || !eNumFinito(base)) return { ok: false, erro: 'operando_nao_finito' };
    if (base === 0) return { ok: false, erro: 'base_zero' };
    const resultado = (parte / base) * 100;
    if (!Number.isFinite(resultado)) return { ok: false, erro: 'resultado_nao_finito' };
    return { ok: true, valor: arredondar(resultado, precisao) };
  }

  if (operacao === 'variacao_percentual') {
    if (operandos.length !== 2) return { ok: false, erro: 'operandos_insuficientes' };
    const [inicial, final] = operandos;
    if (!eNumFinito(inicial) || !eNumFinito(final)) return { ok: false, erro: 'operando_nao_finito' };
    if (inicial === 0) return { ok: false, erro: 'base_zero' };
    const resultado = ((final - inicial) / Math.abs(inicial)) * 100;
    if (!Number.isFinite(resultado)) return { ok: false, erro: 'resultado_nao_finito' };
    return { ok: true, valor: arredondar(resultado, precisao) };
  }

  return { ok: false, erro: 'operacao_desconhecida' };
}

/** Valida um array de cálculos de uma página. Devolve lista de erros.
 *  `elementosIds` = Set de ids válidos na página (incluindo filhos de grupo). */
export function validarCalculos(calculos, elementosIds) {
  const erros = [];
  if (calculos === undefined || calculos === null) return erros;
  if (!Array.isArray(calculos)) {
    erros.push({ onde: 'calculos', codigo: 'calculos_invalidos', mensagem: '"calculos" tem de ser uma lista' });
    return erros;
  }
  const vistos = new Set();
  for (const [i, calc] of calculos.entries()) {
    const prefixo = `calculos[${i}]`;
    if (!eObj(calc)) {
      erros.push({ onde: prefixo, codigo: 'calculo_invalido', mensagem: 'cada cálculo é um objeto' });
      continue;
    }
    // Campos obrigatórios
    for (const campo of ['id', 'operacao', 'operandos', 'resultado', 'precisao', 'elemento']) {
      if (calc[campo] === undefined) {
        erros.push({ onde: `${prefixo}.${campo}`, codigo: 'campo_faltando', mensagem: `falta o campo "${campo}"` });
      }
    }
    // id único
    if (typeof calc.id === 'string') {
      if (vistos.has(calc.id)) {
        erros.push({ onde: `${prefixo}.id`, codigo: 'id_repetido', mensagem: `o id "${calc.id}" já foi usado em outro cálculo` });
      } else {
        vistos.add(calc.id);
      }
    } else if (calc.id !== undefined) {
      erros.push({ onde: `${prefixo}.id`, codigo: 'calculo_invalido', mensagem: 'id tem de ser string' });
    }
    // operacao
    if (calc.operacao !== undefined && !OPERACOES.includes(calc.operacao)) {
      erros.push({ onde: `${prefixo}.operacao`, codigo: 'operacao_desconhecida', mensagem: `"${calc.operacao}" não é aceito`, OPERACOES });
    }
    // precisao
    if (calc.precisao !== undefined && !PRECISOES.includes(calc.precisao)) {
      erros.push({ onde: `${prefixo}.precisao`, codigo: 'precisao_invalida', mensagem: `precisão tem de ser 0–4`, PRECISOES });
    }
    // elemento vinculado
    if (typeof calc.elemento === 'string') {
      if (!elementosIds.has(calc.elemento)) {
        erros.push({ onde: `${prefixo}.elemento`, codigo: 'elemento_inexistente', mensagem: `o elemento "${calc.elemento}" não existe nesta página` });
      }
    } else if (calc.elemento !== undefined) {
      erros.push({ onde: `${prefixo}.elemento`, codigo: 'calculo_invalido', mensagem: 'elemento tem de ser string com id válido' });
    }
    // origem (opcional)
    if (calc.origem !== undefined && (typeof calc.origem !== 'string' || !calc.origem.trim())) {
      erros.push({ onde: `${prefixo}.origem`, codigo: 'calculo_invalido', mensagem: 'origem, quando presente, tem de ser texto não vazio' });
    }
    // Execução e conferência do resultado
    const exec = executarCalculo(calc);
    if (!exec.ok) {
      erros.push({ onde: prefixo, codigo: exec.erro, mensagem: mapaErro(exec.erro) });
      continue;
    }
    if (typeof calc.resultado !== 'number' || !Number.isFinite(calc.resultado)) {
      erros.push({ onde: `${prefixo}.resultado`, codigo: 'resultado_invalido', mensagem: 'resultado tem de ser número finito' });
      continue;
    }
    if (!igualComTolerancia(calc.resultado, exec.valor, calc.precisao ?? 2)) {
      erros.push({
        onde: `${prefixo}.resultado`,
        codigo: 'resultado_divergente',
        mensagem: `resultado declarado ${calc.resultado} diverge do calculado ${exec.valor} (${calc.operacao}, precisão ${calc.precisao ?? 2})`,
      });
    }
  }
  return erros;
}

function mapaErro(codigo) {
  const mapa = {
    calculo_invalido: 'cálculo malformado',
    operacao_desconhecida: 'operação não está no catálogo aceito',
    precisao_invalida: 'precisão tem de ser 0, 1, 2, 3 ou 4',
    operandos_invalidos: 'operandos tem de ser uma lista de números',
    operandos_insuficientes: 'quantidade de operandos incompatível com a operação',
    operando_nao_finito: 'todo operando tem de ser número finito',
    base_zero: 'divisão por zero: base ou valor inicial não pode ser zero',
    resultado_nao_finito: 'o cálculo produziu resultado não finito',
  };
  return mapa[codigo] || 'erro desconhecido no cálculo';
}

/** Extrai todos os ids de elementos de uma página (incluindo filhos de grupo). */
export function idsDeElementos(pagina) {
  const ids = new Set();
  for (const e of pagina?.elementos || []) {
    if (e?.id) ids.add(e.id);
    if (e?.tipo === 'grupo') {
      for (const f of e.elementos || []) {
        if (f?.id) ids.add(f.id);
      }
    }
  }
  return ids;
}