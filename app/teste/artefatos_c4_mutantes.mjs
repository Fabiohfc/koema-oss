// C1-S · cada mutação tem de derrubar teste/artefatos_c1_teste.mjs. Restaura o fonte sempre. Rodar: node teste/artefatos_c1_mutantes.mjs
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const raiz = fileURLToPath(new URL('..', import.meta.url)), A = 'servidor/artefatos/', U = 'src/v2/criar/';
const M = [
  ['declaração aceita capacidade desconhecida', 'capacidades.mjs', "if (!Object.prototype.hasOwnProperty.call(DESCRICOES, cap)) nao(", "if (false) nao("],
  ['fonte de dados sem validar o formato', 'capacidades.mjs', "if (typeof f !== 'string' || !FONTE.test(f)) nao(", "if (false) nao("],
  ['sem teto de fontes', 'capacidades.mjs', "spec.fontes.length > LIMITES_CAP.fontes) nao(", "spec.fontes.length > 1e9) nao("],
  ['aprovação deixa de ser presa à declaração exata (as DUAS camadas: estado e republicação)', 'capacidades.mjs', [["ap[capacidade]?.spec === specSha(spec) ? ap[capacidade].estado : 'pendente'", "ap[capacidade] ? ap[capacidade].estado : 'pendente'"], ["velhas[cap] && velhas[cap].spec === specSha(spec) && (meta.capacidades || {})[cap]", "velhas[cap]"]]],
  ['nome de arquivo aceita qualquer coisa', 'capacidades.mjs', "NOME_ARQ = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/", "NOME_ARQ = /^.{0,99}$/"],
  ['base64 sem validar (as DUAS camadas: formato e canônico)', 'capacidades.mjs', [["if (typeof base64 !== 'string' || base64.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(base64)) nao(400,", "if (typeof base64 !== 'string') nao(400,"], ["if (buf.toString('base64') !== base64) nao(400,", "if (false) nao(400,"]]],
  ['texto e base64 juntos aceitos', 'capacidades.mjs', "if (temT === temB) nao(400,", "if (false) nao(400,"],
  ['limite de 2 MB por arquivo estourado', 'capacidades.mjs', "arquivo_bytes: 2 * 1024 * 1024,", "arquivo_bytes: 2 * 1024 * 1024 * 100,"],
  ['sem teto de 20 arquivos', 'capacidades.mjs', "atuais.length >= LIMITES_CAP.arquivos) nao(", "atuais.length >= 1e9) nao("],
  ['sem teto de 10 MB no total', 'capacidades.mjs', "> LIMITES_CAP.total_bytes) nao(", "> 1e12) nao("],
  ['limitador de perguntas sem teto', 'capacidades.mjs', "if (l.length >= max) {", "if (false) {"],
  ['usar sem exigir aprovação', 'artefatos.mjs', "if (e.estado !== 'aprovada') recusa(403,", "if (false) recusa(403,"],
  ['usar sem exigir declaração', 'artefatos.mjs', "if (!e) recusa(403, 'capacidade não declarada por este artefato', {", "if (false) recusa(403, 'capacidade não declarada por este artefato', {"],
  ['dados lê fonte que não foi declarada', 'artefatos.mjs', "if (!e.spec.fontes.includes(a.fonte)) recusa(403,", "if (false) recusa(403,"],
  ['pergunta sem teto de tamanho', 'artefatos.mjs', "prompt.length > LIMITES_CAP.prompt) recusa(400,", "prompt.length > 1e9) recusa(400,"],
  ['resposta do modelo sem corte', 'artefatos.mjs', ".slice(0, LIMITES_CAP.resposta)", ""],
  ['decidir aceita capacidade não declarada', 'artefatos.mjs', "if (typeof capacidade !== 'string' || !Object.prototype.hasOwnProperty.call(decl, capacidade)) recusa(400, 'capacidade não declarada por este artefato');", "if (false) recusa(400, 'capacidade não declarada por este artefato');"],
  ['republicar não revê as aprovações', 'artefatos.mjs', "meta.aprovacoes = aprovacoesMantidas(meta, decl);", "meta.aprovacoes = meta.aprovacoes;"],
  ['erro do provedor deixa de ser 502', 'artefatos.mjs', "recusa(502, `o modelo não respondeu:", "recusa(500, `o modelo não respondeu:"],
  ['rota capacidade (o cartão) vira leitura', 'rotas.mjs', "roteador.escrita(`${P}/capacidade`,", "roteador.leitura(`${P}/capacidade`,"],
  ['rota usar vira leitura', 'rotas.mjs', "roteador.escrita(`${P}/usar`,", "roteador.leitura(`${P}/usar`,"],
  ['runtime não converte bytes em base64', 'runtime.mjs', "a.base64=b64(c instanceof ArrayBuffer?new Uint8Array(c):c)", "a.texto=String(c)"],
  ['CSP com connect-src aberto', 'previa.mjs', "connect-src 'none';", "connect-src https:;"],
  ['decidir aprova a declaração vigente sem conferir a que o cartão mostrou', 'artefatos.mjs', "if (specSha(spec) !== specSha(decl[capacidade])) recusa(409,", "if (false) recusa(409,"],
  ['republicar sem rollback da versão órfã', 'artefatos.mjs', "tenta(() => fs.unlinkSync(arqVersao), null); throw e;", "throw e;"],
  ['declaração aceita campo desconhecido', 'capacidades.mjs', "if (Object.keys(spec).some((k) => !(cap === 'dados' && k === 'fontes'))) nao(", "if (false) nao("],
  ['base64 não canônico aceito', 'capacidades.mjs', "if (buf.toString('base64') !== base64) nao(400,", "if (false) nao(400,"],
  ['pedido expirado executa quando o dono permite tarde', 'ponteArtefato.ts', "if (opcoes.aindaVale && !opcoes.aindaVale()) return", "if (false) return"],
  ['ponte deixa passar pendente sem cartão', 'ponteArtefato.ts', "if (d.estado === 'pendente' && !(opcoes.aprovar && await opcoes.aprovar(", "if (false && !(opcoes.aprovar && await opcoes.aprovar("],
  ['ponte deixa passar negada', 'ponteArtefato.ts', "if (d.estado === 'negada') return", "if (false) return"],
  ['ponte deixa passar não declarada', 'ponteArtefato.ts', "if (!d) return { id: m.id, erro: `Esta página não declarou", "if (false) return { id: m.id, erro: `Esta página não declarou"],
  ['ponte usa o id que a página mandar (capacidades)', 'ponteArtefato.ts', "'d/artefatos/usar', { id, capacidade, metodo, args: a }", "'d/artefatos/usar', { id: String(a.id ?? id), capacidade, metodo, args: a }"],
];
const roda = () => spawnSync(process.execPath, ['--test', 'teste/artefatos_c4_teste.mjs', 'teste/artefatos_c4_ui_teste.mjs'], { cwd: raiz, encoding: 'utf8', timeout: 120000 });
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
