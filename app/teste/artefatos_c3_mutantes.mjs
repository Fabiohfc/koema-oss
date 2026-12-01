// C1-S · cada mutação tem de derrubar teste/artefatos_c1_teste.mjs. Restaura o fonte sempre. Rodar: node teste/artefatos_c1_mutantes.mjs
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const raiz = fileURLToPath(new URL('..', import.meta.url)), A = 'servidor/artefatos/', U = 'src/v2/criar/';
const M = [
  ['coleção aceita qualquer nome (caminho)', 'banco.mjs', "const COLECAO = /^[a-z0-9][a-z0-9_-]{0,31}$/", "const COLECAO = /^.{0,32}$/"],
  ['id de registro aceita qualquer nome', 'banco.mjs', "DOC = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/", "DOC = /^.*$/"],
  ['limite de 16 KB por registro removido (as DUAS checagens)', 'banco.mjs', [["objeto(dados); if (Buffer.byteLength(JSON.stringify(dados), 'utf8') >= LIMITES.registro_bytes) nao(413,", "objeto(dados); if (false) nao(413,"], ["if (Buffer.byteLength(JSON.stringify(d[id].dados), 'utf8') >= LIMITES.registro_bytes) nao(413,", "if (false) nao(413,"]]],
  ['limite de 500 registros removido', 'banco.mjs', "if (!atual && Object.keys(d).length >= LIMITES.registros) nao(", "if (false) nao("],
  ['limite de 10 coleções removido', 'banco.mjs', "existentes.length >= LIMITES.colecoes) nao(", "existentes.length >= 1e9) nao("],
  ['limite de 1 MB no total removido', 'banco.mjs', "> LIMITES.total_bytes) nao(", "> 1e12) nao("],
  ['controle otimista por rev removido', 'banco.mjs', "if (rev != null && rev !== (atual?.rev ?? 0)) nao(409,", "if (false) nao(409,"],
  ['docs volta a herdar do Object (sem protótipo nulo)', 'banco.mjs', "Object.assign(Object.create(null), j && j.versao", "Object.assign({}, j && j.versao"],
  ['comentário sem teto de tamanho', 'banco.mjs', "if (texto.length > LIMITES.comentario_texto) nao(400,", "if (false) nao(400,"],
  ['comentários sem teto de quantidade', 'banco.mjs', "itens.length >= LIMITES.comentarios) nao(413,", "itens.length >= 1e9) nao(413,"],
  ['comentário em versão que não existe aceito', 'banco.mjs', "versao >= 1 && versao <= versoes)", "true)"],
  ['runtime aceita resposta de qualquer origem', 'runtime.mjs', "if(!d||d.koema!==2||e.source!==P)return;", "if(!d||d.koema!==2)return;"],
  ['runtime funciona fora do visualizador (aba própria)', 'runtime.mjs', "if(!P||P===W){no(", "if(false){no("],
  ['runtime injetado no fim, depois dos scripts da página', 'runtime.mjs', "return m ? h.slice(0, m.index + m[0].length) + TAG + h.slice(m.index + m[0].length) : TAG + h;", "return h + TAG;"],
  ['rota db vira leitura (sem token+Origin)', 'rotas.mjs', "roteador.escrita(`${P}/db`,", "roteador.leitura(`${P}/db`,"],
  ['rota comentar vira leitura', 'rotas.mjs', "roteador.escrita(`${P}/comentar`,", "roteador.leitura(`${P}/comentar`,"],
  ['ponte usa o id que a página mandar', 'ponteArtefato.ts', "db/listar?${q({ id, colecao:", "db/listar?${q({ id: String(a.id ?? id), colecao:"],
  ['ponte aceita método desconhecido', 'ponteArtefato.ts', "default: return { id: m.id, erro: `método desconhecido: ${m.metodo.slice(0, 40)}` };", "default: return { id: m.id, resultado: await api.ler(String(m.metodo)) };"],
  ['ponte aceita mensagem de resposta (koema:2) como pedido', 'ponteArtefato.ts', "(m as Pedido).koema === 1 &&", "(m as Pedido).koema >= 1 &&"],
];
const roda = () => spawnSync(process.execPath, ['--test', 'teste/artefatos_c3_teste.mjs', 'teste/artefatos_c3_ui_teste.mjs'], { cwd: raiz, encoding: 'utf8', timeout: 120000 });
if (roda().status !== 0) { console.log('BASE VERMELHA'); process.exit(2); }
let vivos = 0;
for (const [nome, arq, de, para] of M) {
  const f = raiz + (arq.endsWith('.ts') ? U : A) + arq, orig = fs.readFileSync(f, 'utf8');
  const pares = Array.isArray(de) ? de : [[de, para]]; // vários trechos de uma vez (defesa em profundidade)
  if (!pares.every(([d]) => orig.includes(d))) { console.log(`INVÁLIDO   ${nome}`); vivos++; continue; }
  let morto = false; try { fs.writeFileSync(f, pares.reduce((t, [d, q]) => t.replace(d, () => q), orig)); const r = roda(); morto = r.status !== 0 && /^not ok/m.test(r.stdout || ''); } finally { fs.writeFileSync(f, orig); }
  if (!morto) vivos++; console.log(`${morto ? 'MORTO     ' : 'SOBREVIVEU'} ${nome}`);
}
console.log(`# mutantes: ${M.length}, sobreviventes/inválidos: ${vivos}`); process.exit(vivos ? 1 : 0);
