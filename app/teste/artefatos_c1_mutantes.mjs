// C1-S · cada mutação tem de derrubar teste/artefatos_c1_teste.mjs. Restaura o fonte sempre. Rodar: node teste/artefatos_c1_mutantes.mjs
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const raiz = fileURLToPath(new URL('..', import.meta.url)), A = 'servidor/artefatos/', U = 'src/v2/criar/';
const M = [
  ['apagar sem exigir confirmar', 'artefatos.mjs', "if (confirmar !== id) recusa(400,", "if (false) recusa(400,"],
  ['apagar destrói em vez de mover (rmSync)', 'artefatos.mjs', "fs.renameSync(pasta, dest);", "fs.rmSync(pasta, { recursive: true, force: true });"],
  // (mutante 'lixeira sobrescreve no mesmo carimbo' retirado: com o id reservado pela lixeira o mesmo id não é apagado duas vezes; o laço fica como defesa inalcançável pela API)
  ['republicar ignora a base', 'artefatos.mjs', "if (base != null && (typeof base !== 'string' || base !== sha(atual))) recusa(409,", "if (false) recusa(409,"],
  ['publicar aceita HTML vazio', 'artefatos.mjs', "if (!h.trim()) recusa(400, 'html vazio');\n    if (Buffer", "if (false) recusa(400, 'html vazio');\n    if (Buffer"],
  ['fixar aceita qualquer valor', 'artefatos.mjs', "if (typeof fixado !== 'boolean') recusa(400,", "if (false) recusa(400,"],
  ['lista não põe fixados primeiro', 'artefatos.mjs', "(Number(b.fixado) - Number(a.fixado)) || ", ""],
  ['URL estável sem checar Host', 'previa.mjs', "if (!hosts.has(req.headers.host || '')) return texto(res, 403, 'host não permitido');\n    const site", "const site"],
  ['URL estável sem CSP sandbox', 'previa.mjs', "res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': CSP_PREVIEW, 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'cache-control': 'no-store', 'x-frame-options': 'SAMEORIGIN' });\n    res.end(html); return true;\n  }\n  return { atende, PREFIXO: prefixo };\n}", "res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });\n    res.end(html); return true;\n  }\n  return { atende, PREFIXO: prefixo };\n}"],
  ['URL estável aceita POST', 'previa.mjs', "if (req.method !== 'GET') return texto(res, 405, 'só GET');\n    const partes", "const partes"],
  ['id apagado deixa de ser reservado pela lixeira', 'artefatos.mjs', "n.startsWith(`${id}-`) &&", "false &&"],
  ['URL estável sem checar Origin', 'previa.mjs', "|| (origin && !hosts.has(", "|| (false && !hosts.has("],
  ['URL estável sem referrer-policy', 'previa.mjs', "'referrer-policy': 'no-referrer', 'cache-control': 'no-store', 'x-frame-options': 'SAMEORIGIN' });\n    res.end(html); return true;", "'cache-control': 'no-store', 'x-frame-options': 'SAMEORIGIN' });\n    res.end(html); return true;"],
  ['URL estável com CSP que permite same-origin', 'previa.mjs', "'content-security-policy': CSP_PREVIEW, 'x-content-type-options': 'nosniff', 'referrer-policy'", "'content-security-policy': CSP_PREVIEW.replace('sandbox allow-scripts', 'sandbox allow-scripts allow-same-origin'), 'x-content-type-options': 'nosniff', 'referrer-policy'"],
  ['rota fixar vira leitura (sem token/Origin)', 'rotas.mjs', "roteador.escrita(`${P}/fixar`,", "roteador.leitura(`${P}/fixar`,"],
  ['botão ignora bloco ```html', 'publicarHtml.ts', "const m = /```html", "const m = /```zzzz"],
  ['chave do vínculo igual para qualquer HTML', 'publicarHtml.ts', "return (h >>> 0).toString(36) + html.length.toString(36);", "return 'x';"],
  ['lixeira ilegível libera o id (falha aberta)', 'artefatos.mjs', "if (e?.code !== 'ENOENT') recusa(503,", "if (false) recusa(503,", 'rapido'],
  ['`criar` sem a reserva de id da lixeira', 'artefatos.mjs', "    while (idEmUso(finalId)) {\n      finalId = `${id}-${sufixo++}`", "    while (fs.existsSync(path.join(raiz, finalId, 'meta.json'))) {\n      finalId = `${id}-${sufixo++}`", 'rapido'],
  ['vínculo empresta o artefato de outro HTML (hash colidido)', 'publicarHtml.ts', "r && r.html === html && typeof r.id", "r && typeof r.id", 'rapido'],
  ['URL estável sem a meta CSP no corpo', 'artefatos.mjs', "const html = aplicarCsp(htmlBruto, CSP_PREVIEW);", "const html = htmlBruto;", 'rapido'],
  ['URL estável serve artefato não publicado (lerPublicado não confere)', 'artefatos.mjs', ".publicado !== true) recusa(404,", ".publicado !== true && false) recusa(404,"],
  ['publicar não marca o artefato como publicado', 'artefatos.mjs', "meta.base = sha(h); meta.publicado = true;", "meta.base = sha(h);"],
  ['publicar/apagar viram leitura (sem Origin+token)', 'rotas.mjs', "roteador.escrita(`${P}/apagar`,", "roteador.leitura(`${P}/apagar`,"],
];
const roda = () => spawnSync(process.execPath, ['--test', 'teste/artefatos_c1_teste.mjs', 'teste/artefatos_c1_ui_teste.mjs'], { cwd: raiz, encoding: 'utf8', timeout: 120000 });
if (roda().status !== 0) { console.log('BASE VERMELHA'); process.exit(2); }
let vivos = 0;
for (const [nome, arq, de, para] of M) {
  const f = raiz + (arq.endsWith('.ts') ? U : A) + arq, orig = fs.readFileSync(f, 'utf8');
  if (!orig.includes(de)) { console.log(`INVÁLIDO   ${nome}`); vivos++; continue; }
  let morto = false; try { fs.writeFileSync(f, orig.replace(de, () => para)); const r = roda(); morto = r.status !== 0 && /^not ok/m.test(r.stdout || ''); } finally { fs.writeFileSync(f, orig); }
  if (!morto) vivos++; console.log(`${morto ? 'MORTO     ' : 'SOBREVIVEU'} ${nome}`);
}
console.log(`# mutantes: ${M.length}, sobreviventes/inválidos: ${vivos}`); process.exit(vivos ? 1 : 0);
