// D887 · fatia 5 · esquema de saída validado PELO APP, para qualquer família de modelo (a CLI do Claude confere sozinha; Codex só no modo estrito; API/local/outras não conferem nada).
// Subconjunto de JSON Schema que os esquemas do Criar/Deck/Artefatos usam: type, enum, const, required, additionalProperties:false, properties, items, minItems/maxItems, minLength/maxLength, pattern, minimum/maximum, anyOf.

// Padrão com quantificador sobre grupo que já tem quantificador ((a+)+, (x*)*…) é o molde da regex catastrófica: não roda, é dito como não suportado.
const PADRAO_PERIGOSO = /\((?:[^()\\]|\\.)*[+*](?:[^()\\]|\\.)*\)[+*{]/;
const pontos = (v) => { let n = 0; for (const _ of v) n++; return n; }; // tamanho em pontos de código, como o JSON Schema
const MAX_ERROS = 50, MAX_PATTERN = 1000; // pattern só roda em texto curto: regex catastrófica não trava o servidor
const tipoDe = (v) => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v);
const bate = (v, t) => (t === 'number' ? typeof v === 'number' && Number.isFinite(v) : t === 'integer' ? Number.isInteger(v) : tipoDe(v) === t);

// Devolve a lista de erros [{ onde, mensagem }]; vazia = válido. `onde` é o caminho (ex.: slides[2].titulo).
export function validarEsquema(valor, esquema, onde = '$', erros = [], profundidade = 0) {
  if (erros.length >= MAX_ERROS) return erros; // teto de erros: o resto não muda o veredito e não custa mais trabalho
  if (profundidade > 40) { erros.push({ onde, mensagem: 'estrutura funda demais' }); return erros; }
  const e = (mensagem) => erros.push({ onde, mensagem });
  // anyOf é uma restrição como as outras: as irmãs (required, type…) continuam valendo.
  if (esquema.anyOf && !esquema.anyOf.some((s) => validarEsquema(valor, s, onde, [], profundidade + 1).length === 0)) e('não bate com nenhuma das formas aceitas');
  if (Object.hasOwn(esquema, 'const') && valor !== esquema.const) { e(`deve ser exatamente ${JSON.stringify(esquema.const)}`); return erros; }
  if (esquema.type && !bate(valor, esquema.type)) { e(`deve ser ${esquema.type}, veio ${tipoDe(valor)}`); return erros; }
  if (esquema.enum && !esquema.enum.includes(valor)) e(`valor fora da lista permitida (${esquema.enum.slice(0, 8).join(', ')}${esquema.enum.length > 8 ? ', …' : ''})`);
  if (typeof valor === 'string') {
    const n = pontos(valor);
    if (esquema.minLength != null && n < esquema.minLength) e(`texto curto demais (mínimo ${esquema.minLength})`);
    if (esquema.maxLength != null && n > esquema.maxLength) e(`texto longo demais (máximo ${esquema.maxLength})`);
    if (esquema.pattern) {
      if (PADRAO_PERIGOSO.test(esquema.pattern)) e('padrão não suportado (quantificador aninhado)');
      else if (n > Math.min(esquema.maxLength ?? MAX_PATTERN, MAX_PATTERN)) { if (esquema.maxLength == null || n <= esquema.maxLength) e('texto longo demais para conferir o formato'); }
      else if (!new RegExp(esquema.pattern).test(valor)) e(`formato inválido (${esquema.pattern})`);
    }
  }
  if (typeof valor === 'number') {
    if (esquema.minimum != null && valor < esquema.minimum) e(`menor que o mínimo ${esquema.minimum}`);
    if (esquema.maximum != null && valor > esquema.maximum) e(`maior que o máximo ${esquema.maximum}`);
  }
  if (Array.isArray(valor)) {
    if (esquema.minItems != null && valor.length < esquema.minItems) e(`lista com poucos itens (mínimo ${esquema.minItems})`);
    if (esquema.maxItems != null && valor.length > esquema.maxItems) e(`lista com itens demais (máximo ${esquema.maxItems})`);
    if (esquema.items) for (let i = 0; i < valor.length && erros.length < MAX_ERROS; i++) validarEsquema(valor[i], esquema.items, `${onde}[${i}]`, erros, profundidade + 1);
  }
  if (valor && typeof valor === 'object' && !Array.isArray(valor)) {
    const props = esquema.properties || {};
    for (const k of esquema.required || []) if (!Object.hasOwn(valor, k)) erros.push({ onde: `${onde}.${k}`, mensagem: 'campo obrigatório ausente' });
    if (esquema.additionalProperties === false) for (const k of Object.keys(valor)) if (!Object.hasOwn(props, k) && erros.length < MAX_ERROS) erros.push({ onde: `${onde}.${k}`, mensagem: 'campo não previsto' });
    for (const [k, s] of Object.entries(props)) if (Object.hasOwn(valor, k)) validarEsquema(valor[k], s, `${onde}.${k}`, erros, profundidade + 1);
  }
  return erros;
}

// O modo estrito de provedor (saída estruturada do Codex) exige: todo objeto com additionalProperties:false e TODAS as propriedades em `required`. Esquema com campo opcional não serve.
export function compativelComEstrito(esquema, profundidade = 0) {
  if (!esquema || typeof esquema !== 'object' || profundidade > 40) return false;
  if (esquema.anyOf && !esquema.anyOf.every((s) => compativelComEstrito(s, profundidade + 1))) return false;
  if (esquema.type === 'object') {
    const props = esquema.properties || {}, req = new Set(esquema.required || []);
    if (esquema.additionalProperties !== false || !Object.keys(props).every((k) => req.has(k)) || ![...req].every((k) => Object.hasOwn(props, k))) return false;
    return Object.values(props).every((s) => compativelComEstrito(s, profundidade + 1));
  }
  if (esquema.type === 'array') return esquema.items ? compativelComEstrito(esquema.items, profundidade + 1) : false;
  return true;
}

// Resposta de modelo sem saída estruturada: JSON puro, JSON em cerca ``` ou o primeiro objeto {…} de nível raiz que parseie (fora de array e de texto entre aspas). Só objeto simples; array, número etc. = null.
function objetosDeTopo(t) { // varredura: chaves/colchetes só contam fora de string; string só é rastreada dentro de um objeto (aspas soltas na prosa não confundem)
  const achados = []; const pilha = []; let ini = -1, emStr = false, esc = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (emStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') emStr = false; continue; }
    if (c === '"' && pilha.includes('{')) { emStr = true; continue; }
    if (c === '{') { if (!pilha.length) ini = i; pilha.push('{'); }
    else if (c === '[') pilha.push('[');
    else if (c === '}' || c === ']') { if (pilha.at(-1) === (c === '}' ? '{' : '[')) { pilha.pop(); if (c === '}' && !pilha.length) achados.push(t.slice(ini, i + 1)); } }
  }
  return achados;
}
export function extrairObjeto(texto) {
  const t = String(texto ?? '').trim(), cerca = /```(?:json)?\s*([\s\S]*?)```/i.exec(t);
  for (const c of [t, cerca?.[1]]) {
    if (!c) continue;
    let o; try { o = JSON.parse(c); } catch { continue; }
    return o && typeof o === 'object' && !Array.isArray(o) ? o : null;
  }
  for (const c of objetosDeTopo(t)) { try { const o = JSON.parse(c); if (o && typeof o === 'object' && !Array.isArray(o)) return o; } catch { /* próximo */ } }
  return null;
}

// JSON.parse arredonda inteiro além de 2^53-1: devolver o objeto "normalizado" trocaria o valor em silêncio.
export function temInteiroInseguro(v, profundidade = 0) {
  if (typeof v === 'number') return Number.isInteger(v) && !Number.isSafeInteger(v);
  if (profundidade > 40 || !v || typeof v !== 'object') return false;
  return Object.values(v).some((x) => temInteiroInseguro(x, profundidade + 1));
}
