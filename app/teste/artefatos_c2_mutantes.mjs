// C1-S · cada mutação tem de derrubar teste/artefatos_c1_teste.mjs. Restaura o fonte sempre. Rodar: node teste/artefatos_c1_mutantes.mjs
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const raiz = fileURLToPath(new URL('..', import.meta.url)), A = 'servidor/artefatos/', U = 'src/v2/criar/';
const M = [
  ['esc deixa de escapar "<"', 'modelos.mjs', ".replace(/</g, '&lt;')", ""],
  ['título da <title> sem escape', 'modelos.mjs', "<title>${esc(titulo)}</title>", "<title>${titulo}</title>"],
  ['nota do slide sem escape', 'modelos.mjs', "<aside>${esc(nota)}</aside>", "<aside>${nota}</aside>"],
  ['valor do indicador sem escape', 'modelos.mjs', "<strong>${esc(texto(k.valor, `kpis[${i}].valor`))}</strong>", "<strong>${texto(k.valor, `kpis[${i}].valor`)}</strong>"],
  ['cartão do quadro sem escape', 'modelos.mjs', "<div data-cartao>${esc(", "<div data-cartao>${("],
  ['limite de slides estourado', 'modelos.mjs', "{ min: 1, max: 60 }", "{ min: 1, max: 600 }"],
  ['limite de tamanho de texto estourado', 'modelos.mjs', "const MAX_TEXTO = 2000;", "const MAX_TEXTO = 2000000;"],
  ['série aceita valor que não é número', 'modelos.mjs', "if (typeof n !== 'number' || !Number.isFinite(n)) nao(", "if (false) nao("],
  ['documento deixa de ser editável', 'modelos.mjs', 'contenteditable="true" ', ''],
  ['barras deixam de ser proporcionais', 'modelos.mjs', "Math.round(Math.max(0, nums[i]) / maior * 100)", "50"],
  ['tipo desconhecido não é recusado', 'modelos.mjs', "if (typeof tipo !== 'string' || !Object.prototype.hasOwnProperty.call(TIPOS, tipo)) nao(", "if (false) nao("],
  ['slides sem rótulo no botão anterior', 'modelos.mjs', 'aria-label="Slide anterior"', ''],
  ['html e tipo juntos aceitos', 'artefatos.mjs', "if (html != null) recusa(400, 'informe html OU", "if (false) recusa(400, 'informe html OU"],
  ['troca de tipo de artefato existente permitida', 'artefatos.mjs', "if ((meta.tipo || 'pagina') !== tipoUsado) recusa(", "if (false) recusa("],
  ['rota /tipos vira escrita', 'rotas.mjs', "roteador.leitura(`${P}/tipos`", "roteador.escrita(`${P}/tipos`"],
];
const roda = () => spawnSync(process.execPath, ['--test', 'teste/artefatos_c2_teste.mjs'], { cwd: raiz, encoding: 'utf8', timeout: 120000 });
if (roda().status !== 0) { console.log('BASE VERMELHA'); process.exit(2); }
let vivos = 0;
for (const [nome, arq, de, para] of M) {
  const f = raiz + (arq.endsWith('.ts') ? U : A) + arq, orig = fs.readFileSync(f, 'utf8');
  if (!orig.includes(de)) { console.log(`INVÁLIDO   ${nome}`); vivos++; continue; }
  let morto = false; try { fs.writeFileSync(f, orig.replace(de, () => para)); const r = roda(); morto = r.status !== 0 && /^not ok/m.test(r.stdout || ''); } finally { fs.writeFileSync(f, orig); }
  if (!morto) vivos++; console.log(`${morto ? 'MORTO     ' : 'SOBREVIVEU'} ${nome}`);
}
console.log(`# mutantes: ${M.length}, sobreviventes/inválidos: ${vivos}`); process.exit(vivos ? 1 : 0);
