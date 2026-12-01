// D887-5 · cada mutação tem de derrubar a prova. Restaura sempre. Rodar: TMPDIR=$HOME/work/nav1_tmp node teste/d887_5_mutantes.mjs
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const raiz = fileURLToPath(new URL('..', import.meta.url));
const T = ['teste/d887_5_esquema_teste.mjs'], V = 'servidor/design/esquema_valida.mjs', G = 'servidor/design/gerador_nuvem.mjs';
const M = [
  ['campo obrigatório não conferido', V, "for (const k of esquema.required || []) if (!Object.hasOwn(valor, k))", "for (const k of []) if (!Object.hasOwn(valor, k))", T],
  ['campo extra aceito', V, "if (esquema.additionalProperties === false) for", "if (false) for", T],
  ['tipo não conferido', V, "if (esquema.type && !bate(valor, esquema.type))", "if (false)", T],
  ['enum ignorado', V, "if (esquema.enum && !esquema.enum.includes(valor))", "if (false)", T],
  ['const ignorado', V, "if (Object.hasOwn(esquema, 'const') && valor !== esquema.const)", "if (false)", T],
  ['itens da lista não conferidos', V, "if (esquema.items) for (let i = 0;", "if (false) for (let i = 0;", T],
  ['lista conferida só até 500', V, "i < valor.length && erros.length < MAX_ERROS; i++", "i < Math.min(valor.length, 500) && erros.length < MAX_ERROS; i++", T],
  ['mínimo numérico ignorado', V, "if (esquema.minimum != null && valor < esquema.minimum)", "if (false)", T],
  ['maxLength de texto ignorado', V, "if (esquema.maxLength != null && n > esquema.maxLength)", "if (false)", T],
  ['pattern roda em texto longo (ReDoS)', V, "else if (n > Math.min(esquema.maxLength ?? MAX_PATTERN, MAX_PATTERN))", "else if (false)", T],
  ['estrito aceita required fora de properties', V, "|| ![...req].every((k) => Object.hasOwn(props, k))", "", T],
  ['estrito ignora o próprio objeto com anyOf', V, "if (esquema.anyOf && !esquema.anyOf.every((s) => compativelComEstrito(s, profundidade + 1))) return false;", "if (esquema.anyOf) return esquema.anyOf.every((s) => compativelComEstrito(s, profundidade + 1));", T],
  ['limites de lista ignorados', V, "if (esquema.minItems != null && valor.length < esquema.minItems)", "if (false)", T],
  ['anyOf aceita tudo', V, "if (esquema.anyOf && !esquema.anyOf.some((s) => validarEsquema(valor, s, onde, [], profundidade + 1).length === 0)) e(", "if (false) e(", T],
  ['anyOf dispensa as restrições irmãs', V, "if (esquema.anyOf && !esquema.anyOf.some((s) => validarEsquema(valor, s, onde, [], profundidade + 1).length === 0)) e('não bate com nenhuma das formas aceitas');", "if (esquema.anyOf) { if (!esquema.anyOf.some((s) => validarEsquema(valor, s, onde, [], profundidade + 1).length === 0)) e('não bate com nenhuma das formas aceitas'); return erros; }", T],
  ['pattern ignorado', V, "else if (!new RegExp(esquema.pattern).test(valor))", "else if (false)", T],
  ['mínimo/máximo numérico ignorado', V, "if (esquema.maximum != null && valor > esquema.maximum)", "if (false)", T],
  ['estrito aceita campo opcional', V, "!Object.keys(props).every((k) => req.has(k))", "false", T],
  ['estrito aceita sem additionalProperties:false', V, "esquema.additionalProperties !== false ||", "", T],
  ['pattern perigoso roda', V, "if (PADRAO_PERIGOSO.test(esquema.pattern)) e('padrão não suportado (quantificador aninhado)');\n      else if", "if (false) e('x');\n      else if", T],
  ['tamanho em unidades UTF-16', V, "const n = pontos(valor);", "const n = valor.length;", T],
  ['extrator sem varredura de topo (só recorte)', V, "for (const c of objetosDeTopo(t))", "for (const c of [t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1)])", T],
  ['varredura aceita objeto dentro de array', V, "if (c === '{') { if (!pilha.length) ini = i; pilha.push('{'); }\n    else if (c === '[') pilha.push('[');\n    else if (c === '}' || c === ']') { if (pilha.at(-1) === (c === '}' ? '{' : '[')) { pilha.pop(); if (c === '}' && !pilha.length) achados.push(t.slice(ini, i + 1)); } }", "if (c === '{') { ini = i; pilha.push('{'); }\n    else if (c === '[') pilha.push('[');\n    else if (c === '}' || c === ']') { if (pilha.at(-1) === (c === '}' ? '{' : '[')) { pilha.pop(); if (c === '}') achados.push(t.slice(ini, i + 1)); } }", T],
  ['varredura ignora strings', V, "if (c === '\"' && pilha.includes('{')) { emStr = true; continue; }", "", T],
  ['inteiro inseguro aceito', G, "if (temInteiroInseguro(o)) throw", "if (false) throw", T],
  ['extrator aceita array', V, "return o && typeof o === 'object' && !Array.isArray(o) ? o : null;", "return o && typeof o === 'object' ? o : null;", T],
  ['Codex nunca recebe nativo', G, "(familia === 'codex' && compativelComEstrito(esquema))", "false", T],
  ['Codex recebe nativo mesmo não estrito', G, "(familia === 'codex' && compativelComEstrito(esquema))", "(familia === 'codex')", T],
  ['Gemini/outras recebem nativo', G, "familia === 'claude' ||", "true ||", T],
  ['API (fonte) não conferida', G, "texto: esquema ? conferir(saida, esquema) : saida, destino: d };\n    }\n    const estrutura", "texto: saida, destino: d };\n    }\n    const estrutura", T],
  ['assinatura não conferida', G, "texto: esquema ? conferir(saida.texto, esquema) : saida.texto", "texto: saida.texto", T],
  ['resposta fora do esquema passa', G, "if (erros.length) throw new Error(", "if (false) throw new Error(", T],
  ['não normaliza (devolve texto cru)', G, "return JSON.stringify(o);", "return texto;", T],
  ['Deck: esquema nativo some para o roteiro', G, "const estrutura = nativa(LANCADOR[d.assinatura]?.familia, esquemaSaida)", "const estrutura = false", T],
  ['Deck: peça com esquema vai ao Codex (sem checar estrito)', G, "const estrutura = nativa(LANCADOR[d.assinatura]?.familia, esquemaSaida)", "const estrutura = (esquemaSaida && ['claude', 'codex'].includes(LANCADOR[d.assinatura]?.familia))", T],
];
const roda = (t) => spawnSync(process.execPath, ['--test', ...t], { cwd: raiz, encoding: 'utf8', timeout: 240000, env: process.env });
let vivos = 0;
for (const [nome, arq, de, para, testes] of M) {
  const f = raiz + arq, orig = fs.readFileSync(f, 'utf8');
  if (!orig.includes(de)) { console.log(`INVÁLIDO   ${nome}`); vivos++; continue; }
  let morto = false; try { fs.writeFileSync(f, orig.replace(de, () => para)); const r = roda(testes); morto = r.status !== 0 && /^not ok/m.test(r.stdout || ''); } finally { fs.writeFileSync(f, orig); }
  if (!morto) vivos++; console.log(`${morto ? 'MORTO     ' : 'SOBREVIVEU'} ${nome}`);
}
console.log(`# mutantes: ${M.length}, sobreviventes/inválidos: ${vivos}`); process.exit(vivos ? 1 : 0);
