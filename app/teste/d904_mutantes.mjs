// D904 · cada mutação tem de derrubar a prova. Restaura sempre (NUNCA matar no meio). Rodar: TMPDIR=$HOME/work/nav1_tmp node teste/d904_mutantes.mjs
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const raiz = fileURLToPath(new URL('..', import.meta.url));
const T = ['teste/catalogo_personalizar_teste.mjs'], C = 'servidor/personalizar/catalogo.mjs';
const M = [
  ['copia com permissão de execução', C, "fs.writeFileSync(d, fs.readFileSync(fd), { mode: 0o600, flag: 'wx' });", "fs.writeFileSync(d, fs.readFileSync(fd), { mode: 0o755, flag: 'wx' });", T],
  ['gravaPrivado com arquivo aberto', C, "fs.writeFileSync(tmp, texto, { mode: 0o600, flag: 'wx' });", "fs.writeFileSync(tmp, texto, { mode: 0o644, flag: 'wx' });", T],
  ['temporário previsível', C, "const tmp = `${alvo}.${crypto.randomBytes(5).toString('hex')}.tmp`;", "const tmp = `${alvo}.tmp`;", T],
  ['link de pasta do catálogo é usado', C, "const garantePasta = () => { if (ehLink(pluginsDir) || ehLink(PACOTES) || ehLink(path.join(pluginsDir, 'removidos'))) recusa(", "const garantePasta = () => { if (false) recusa(", T],
  ['cópia não é conferida depois de copiar', C, "if (shaDest !== shaCartao || inv3.arqs.length !== inv.arqs.length || inv3.bytes !== inv.bytes) {", "if (false) {", T],
  ['falha na importação deixa a cópia', C, "catch (e) { if (e?.status) throw e; limpaTudo();", "catch (e) { if (e?.status) throw e;", T],
  ['catálogo ilegível vira vazio', C, ": { ok: false, plugins: [] }; };", ": { ok: true, plugins: [] }; };", T],
  ['ligados ilegível vira vazio', C, ": { ok: false, j: {} }; };", ": { ok: true, j: {} }; };", T],
  ['ligados null é aceito', C, "j === undefined || j === null || typeof j !== 'object'", "j === undefined || typeof j !== 'object'", T],
  ['desfazer apaga em vez de mover', C, "fs.renameSync(meta.pacote, path.join(removidos, nome));", "fs.rmSync(meta.pacote, { recursive: true, force: true });", T],
  ['pacotes aberta', C, "fs.mkdirSync(PACOTES, { recursive: true, mode: 0o700 }); fs.chmodSync(pluginsDir, 0o700); fs.chmodSync(PACOTES, 0o700);", "fs.mkdirSync(PACOTES, { recursive: true, mode: 0o755 });", T],
  ['link simbólico passa', C, "if (e.isSymbolicLink()) throw new Error(`link simbólico no plugin (${path.relative(raiz, cam)})`);", "", T],
  ['arquivo especial passa', C, "else throw new Error(`arquivo especial no plugin (${path.relative(raiz, cam)})`);", "", T],
  ['nome com controle passa', C, "if (/[\\u0000-\\u001f\\u007f]/.test(e.name)) throw new Error('nome de arquivo com caractere de controle');", "", T],
  ['sem teto de profundidade', C, "if (prof > TETO_PROF) throw new Error('pasta funda demais');", "", T],
  ['sem teto de arquivos', C, "if (arqs.length > TETO_ARQS) throw new Error(`mais de ${TETO_ARQS} arquivos`);", "", T],
  ['sem teto de bytes', C, "if (bytes > TETO_BYTES) throw new Error('maior que 5 MB');", "", T],
  ['.git é copiado', C, "if (e.name === '.git') continue;", "", T],
  ['pasta fora do marketplace passa', C, "if (!pasta || !(pasta === raizMk || pasta.startsWith(raizMk + path.sep)) || pasta === raizMk) {", "if (!pasta) {", T],
  ['origem de internet é importável', C, "else motivo = 'o plugin vem de um endereço na internet", "else if (false) motivo = 'o plugin vem de um endereço na internet", T],
  ['nome fora do padrão passa', C, "if (!NOME_PLUGIN.test(p.name)) { pasta = null;", "if (false) { pasta = null;", T],
  ['cartão sem o conteúdo', C, " Conteúdo (sha256 dos arquivos): ${shaCartao.slice(0, 16)}.`;", "`;", T],
  ['sem revalidar depois do cartão', C, "if (mudou) recusa(409,", "if (false) recusa(409,", T],
  ['sobrescreve destino existente', C, "if (tenta(() => fs.lstatSync(destino), null)) recusa(409, 'já existe uma pasta", "if (false) recusa(409, 'já existe uma pasta", T],
  ['importar liga sozinho', C, "return it.fonte === 'koema' ? pluginLigar(it, c) : pluginImportar(it, c);", "return pluginLigar(it, c);", T],
  ['liga item já ligado', C, "if (it.ligado) recusa(409, 'esse plugin já está ligado na Koema');", "", T],
  ['ligados corrompido é sobrescrito', C, "if (j === undefined || j === null || typeof j !== 'object' || Array.isArray(j)) recusa(409, 'o arquivo ligados.json", "if (false) recusa(409, 'o arquivo ligados.json", T],
  ['desfaz importação ligada', C, "if (lig[`${nome}@koema`] === true) recusa(409,", "if (false) recusa(409,", T],
  ['desfazer não restaura o catálogo', C, "else if (intacto) fs.renameSync(CAT_PROPRIO, path.join(pasta, 'criado_pela_carga.json'));", "else if (intacto) 0;", T],
  ['catálogo mexido é restaurado por cima', C, "intacto = bruto !== null && sha(bruto) === meta.sha_depois, nome = meta.plugin;", "intacto = bruto !== null, nome = meta.plugin;", T],
  ['carga fora do catálogo desfaz', C, "if (meta.arquivo !== CAT_PROPRIO && meta.arquivo !== LIGADOS) recusa(409,", "if (false) recusa(409,", T],
  ['carga com nome inválido passa', C, "if (typeof c.carga !== 'string' || !CARGA.test(c.carga)) recusa(400, 'carga inválida');", "", T],
  ['recibo adulterado é aceito', C, "if (meta.carga !== c.carga) recusa(409, 'o recibo desta carga não bate com o nome dela: não desfaço daqui');", "", T],
  ['removidos/<carga> link é usado', C, "if (ehLink(removidos)) recusa(409, 'a pasta removidos/<carga> é um link: não uso');", "", T],
  ['ligar muda permissão antes de checar link', C, "  function pluginLigar(it, c) {\n    garantePasta();\n", "  function pluginLigar(it, c) {\n", T],
  ['desfazer ligar sem checar link', C, "  function desfazerLigar(c, pasta, meta) {\n    garantePasta();\n", "  function desfazerLigar(c, pasta, meta) {\n", T],
  ['cópia abre bloqueando', C, " | fs.constants.O_NONBLOCK);", ");", T],
  ['plugin vazio passa', C, "if (!arqs.length) throw new Error('plugin vazio (nenhum arquivo para copiar)');", "", T],
  ['texto de fora sem filtro de tipo', C, "const txt = (v, n) => limpa(typeof v === 'string' ? v : '').slice(0, n);", "const txt = (v, n) => limpa(String(v ?? '')).slice(0, n);", T],
  ['listar cria a pasta', C, "  function plugins() {\n", "  function plugins() { fs.mkdirSync(pluginsDir, { recursive: true });\n", T],
  ['plugin ainda no Claude aparece duplicado', C, ".filter((x) => !x.na_koema)", "", T],
  ['plugin do catálogo com nome ruim passa', C, "j.plugins.filter((p) => NOME_PLUGIN.test(String(p?.name ?? '')))", "j.plugins", T],
  ['app executa algo', C, "import os from 'node:os';", "import os from 'node:os'; import { execSync } from 'node:child_process';", T],
];
const roda = (t) => spawnSync(process.execPath, ['--test', ...t], { cwd: raiz, encoding: 'utf8', timeout: 200000, env: process.env });
const base = roda(T); if (base.status !== 0 || /^not ok/m.test(base.stdout || '')) { console.log('ABORTADO: a prova não está verde sem mutação'); process.exit(2); }
let vivos = 0;
for (const [nome, arq, de, para, testes] of M) {
  const f = raiz + arq, orig = fs.readFileSync(f, 'utf8');
  if (!orig.includes(de)) { console.log(`INVÁLIDO   ${nome}`); vivos++; continue; }
  let morto = false; try { fs.writeFileSync(f, orig.replace(de, () => para)); const r = roda(testes); morto = r.status !== 0 && (/^not ok/m.test(r.stdout || '') || r.signal === 'SIGTERM' || r.error?.code === 'ETIMEDOUT'); } finally { fs.writeFileSync(f, orig); }
  if (!morto) vivos++; console.log(`${morto ? 'MORTO     ' : 'SOBREVIVEU'} ${nome}`);
}
console.log(`# mutantes: ${M.length}, sobreviventes/inválidos: ${vivos}`); process.exit(vivos ? 1 : 0);
