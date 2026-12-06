// Caixa de areia para comandos (onda núcleo 1, parte B) · o comando roda num processo PRÓPRIO, dentro de `bwrap` (bubblewrap, sem privilégio),
// onde quem barra é o sistema operacional, não a leitura do texto do comando:
//   · só existe o que foi montado: /usr e o mínimo de /etc (somente leitura), /proc, /dev e /tmp PRÓPRIOS; a casa do dono NÃO é montada
//     (sem ~/.koema, chaves, cofre, histórico); /run e /tmp de fora não existem lá dentro (soquetes de agente, do tmux e do barramento somem);
//   · escrita só nas pastas permitidas; toda ÁRVORE DO APP e todo `.git` achados nelas entram somente leitura por cima;
//   · sem rede (namespace de rede próprio: só um `lo` vazio), sem capacidade, ambiente mínimo (PATH, HOME, LANG, TMPDIR), tempo e saída com teto.
// Por que a árvore inteira do app e não só os arquivos de guarda: com um arquivo montado somente leitura, `mv servidor servidor_x` (a pasta
// de cima não é ponto de montagem) seguido de recriar o caminho troca a guarda sem escrever nela. Medido nesta máquina antes de escrever isto.
// Onda núcleo 2: LIGADA à ferramenta `rodar_comando` do harness (atrás da chave de servidor `caixa_de_areia`, desligada de fábrica). É a única
// via de comando sem cartão; o classificador por texto (`controle.mjs`) virou só roteador. Limites de recurso por comando (`ulimit` do shell de
// dentro, antes do comando): processos, tempo de CPU, tamanho de cada arquivo gravado e memória; `/tmp` de dentro com teto.
// O pai de árvore aninhada não é mais renomeável: cada pasta entre a pasta permitida e a árvore (ou `.git`) vira ponto de montagem.
// shortcut: o teto de escrita é POR ARQUIVO (`ulimit -f`) e o `/tmp` tem teto; não há teto do TOTAL gravado nas pastas permitidas num comando
// (exigiria cota de disco); o que limita o total é o tempo. Subir para cota por projeto se virar caso real.
// shortcut: árvore do app ou `.git` a mais de `PROFUNDIDADE` níveis da pasta permitida não é vista; subir o número se virar caso real.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { emDocumentosPrivados, guardaFisicaDocumentos, SEGMENTO_DOCUMENTOS_PRIVADO } from '../documentos/privacidade.mjs';
import { aliasesFisicos, cruza, montagensAtuais } from '../documentos/montagens.mjs';
import { realAteOndeExiste } from '../harness/ferramentas.mjs';
import { Recusa, abreSemLink } from '../onda2/comum.mjs';

export const BWRAP = '/usr/bin/bwrap';
export const LIMITES_AREIA = Object.freeze({ tempoMs: 20_000, saida: 64 * 1024, comando: 4000, pastas: 20_000,
  processos: 128, cpuS: 20, arquivoKiB: 64 * 1024, memoriaKiB: 4 * 1024 * 1024, tmpBytes: 64 * 1024 * 1024 }); // núcleo 2: tetos de recurso por comando
const PROFUNDIDADE = 4;
const ETC = ['ld.so.cache', 'ld.so.conf', 'ld.so.conf.d', 'passwd', 'group', 'nsswitch.conf', 'alternatives', 'localtime'];
const dentro = (p, base) => p === base || p.startsWith(base + path.sep);
const real = (p) => { try { return fs.realpathSync(p); } catch { return null; } };

// Árvores do app (reconhecidas pela estrutura, como `raizDoApp`) e repositórios dentro das pastas permitidas. Link simbólico não é seguido.
export function achados(pastas) {
  const arvores = new Set(), gits = new Set(); let vistas = 0;
  const anda = (d, nivel) => {
    if (++vistas > LIMITES_AREIA.pastas) throw new Recusa(413, 'caixa de areia: pasta permitida grande demais para conferir (teto de pastas visitadas)');
    if (fs.existsSync(path.join(d, 'servidor', 'koema-ui.mjs'))) { arvores.add(d); return; } // a árvore inteira fica somente leitura: não precisa descer
    let itens = [];
    try { itens = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of itens) {
      if (!e.isDirectory()) continue;
      if (e.name === '.git') gits.add(path.join(d, e.name));
      else if (e.name !== 'node_modules' && nivel < PROFUNDIDADE) anda(path.join(d, e.name), nivel + 1);
    }
  };
  for (const p of pastas) {
    for (let a = p; path.dirname(a) !== a; a = path.dirname(a)) if (fs.existsSync(path.join(a, 'servidor', 'koema-ui.mjs'))) arvores.add(a); // a pasta permitida está DENTRO de uma árvore
    anda(p, 0);
  }
  return { arvores: [...arvores].sort(), gits: [...gits].filter((g) => ![...arvores].some((a) => dentro(g, a))).sort() };
}

// Núcleo 2 · "tocar em credencial sempre pede cartão" continua valendo: arquivo ou pasta com NOME de credencial (a régua é de quem chama:
// `segredo(nome)`) dentro das pastas permitidas fica FORA de alcance na caixa (arquivo vira vazio, pasta vira vazia). `.git` não entra aqui
// (fica somente leitura). Link simbólico não é coberto (o alvo de fora não existe lá dentro; o de dentro vale pelo nome dele).
// shortcut: mesma profundidade do levantamento (`PROFUNDIDADE` níveis); credencial mais funda que isso não é escondida.
export function segredosEm(pastas, segredo) {
  const arquivos = [], dirs = []; let vistas = 0;
  if (typeof segredo !== 'function') return { arquivos, dirs };
  const anda = (d, nivel) => {
    if (++vistas > LIMITES_AREIA.pastas) throw new Recusa(413, 'caixa de areia: pasta permitida grande demais para conferir (teto de pastas visitadas)');
    let itens = [];
    try { itens = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of itens) {
      if (e.name === '.git' || e.name === 'node_modules' || e.isSymbolicLink()) continue;
      const p = path.join(d, e.name);
      if (segredo(e.name)) { (e.isDirectory() ? dirs : e.isFile() ? arquivos : []).push(p); continue; }
      if (e.isDirectory() && nivel < PROFUNDIDADE) anda(p, nivel + 1);
    }
  };
  for (const p of pastas) anda(p, 0);
  if (arquivos.length + dirs.length > 2000) throw new Error('caixa de areia: arquivos com nome de credencial demais nas pastas permitidas');
  return { arquivos: arquivos.sort(), dirs: dirs.sort() };
}

const conflitoDocumentos = () => new Recusa(403, 'caixa de areia: a montagem cruza a área privada de Documentos');

function fronteiraDaCaixa(casa, cofre, documentosPrivados) {
  try {
    const montagens = montagensAtuais();
    const reservadas = cofre ? cofre.reservasDaCaixa(montagens) : [path.join(casa, '.koema', SEGMENTO_DOCUMENTOS_PRIVADO)];
    if (documentosPrivados != null) reservadas.push(documentosPrivados);
    const caminhos = new Set();
    for (const p of reservadas) {
      const efetivo = realAteOndeExiste(p);
      for (const raiz of [p, efetivo]) {
        for (const alias of aliasesFisicos(raiz, montagens)) caminhos.add(alias);
      }
    }
    const privado = guardaFisicaDocumentos(montagens, true);
    const raizes = [...caminhos];
    return p => privado(p) || raizes.some(raiz => cruza(p, raiz));
  } catch {
    throw new Recusa(503, 'caixa de areia: não foi possível conferir o cofre de Documentos');
  }
}

// Mantém os próprios grants. Um grant conflitante só pode sair do plano se
// outra raiz já conferida permite o cwd do job.
export function planoDaCaixa({ pastas, cwd, home = os.homedir(), segredo = null, somenteLeitura = [], documentosPrivados = null, cofre = null, grantsDaCaixa = null }) {
  const autorizadas = [...new Set((pastas || []).map(real))];
  if (!autorizadas.length || autorizadas.some(p => !p || p === '/' || !fs.statSync(p).isDirectory())) throw new Error('caixa de areia: pasta permitida que não existe ou não resolve');
  const casa = real(home) ?? home, onde = real(cwd);
  if (autorizadas.some(p => dentro(casa, p))) throw new Error('caixa de areia: a casa do dono não pode ficar dentro de uma pasta permitida');
  const cruzaDocumentos = fronteiraDaCaixa(casa, cofre, documentosPrivados);
  const gravaveis = autorizadas.filter(p => !cruzaDocumentos(p));
  if (onde && (emDocumentosPrivados(onde) || (autorizadas.some(p => dentro(onde, p)) && !gravaveis.some(p => dentro(onde, p))))) throw conflitoDocumentos();
  if (!onde || !gravaveis.some(p => dentro(onde, p))) throw new Error('caixa de areia: a pasta atual tem de estar dentro de uma pasta permitida');
  // D1025: só a pasta permitida que CONTÉM a pasta atual entra na caixa. Montar (e levantar a cada comando) todas fazia `~/work`, com milhões
  // de pastas, estourar o teto de pastas visitadas: NENHUM comando rodava e o harness dizia só "a escrita falhou".
  const rw = gravaveis.filter(p => dentro(onde, p));
  const { arvores, gits } = achados(rw), a = ['--unshare-all', '--die-with-parent', '--new-session', '--cap-drop', 'ALL', '--clearenv',
    '--setenv', 'PATH', '/usr/bin:/usr/sbin', '--setenv', 'HOME', casa, '--setenv', 'LANG', 'C.UTF-8', '--setenv', 'TMPDIR', '/tmp',
    '--ro-bind', '/usr', '/usr', '--symlink', 'usr/bin', '/bin', '--symlink', 'usr/sbin', '/sbin', '--symlink', 'usr/lib', '/lib', '--symlink', 'usr/lib64', '/lib64'];
  for (const e of ETC) if (fs.existsSync(`/etc/${e}`)) a.push('--ro-bind', `/etc/${e}`, `/etc/${e}`);
  a.push('--proc', '/proc', '--dev', '/dev', '--size', String(LIMITES_AREIA.tmpBytes), '--tmpfs', '/tmp', '--tmpfs', '/run', '--dir', casa);
  for (const p of rw) a.push('--bind', p, p);
  // núcleo 2: toda pasta ENTRE a pasta permitida e uma árvore do app (ou um `.git`) vira ponto de montagem (gravável por dentro, mas não dá
  // para renomear nem remover a própria pasta: EBUSY). Fecha "renomear o pai da árvore aninhada e recriar o caminho". Da mais rasa à mais funda.
  const pais = new Set();
  for (const alvo of [...arvores, ...gits]) { const base = rw.find((p) => dentro(alvo, p)); for (let d = path.dirname(alvo); base && d !== base && dentro(d, base); d = path.dirname(d)) pais.add(d); }
  for (const d of [...pais].filter((d) => !arvores.some((t) => dentro(d, t))).sort((x, y) => x.length - y.length)) a.push('--bind', d, d);
  for (const p of [...arvores, ...gits]) a.push('--ro-bind', p, p); // por cima: vale mesmo com a pasta de cima gravável
  // `somenteLeitura` (núcleo 2): pastas de ESTADO DO APP que ficam dentro das permitidas (propostas de mudança, casos, peças, propostas de mod).
  // O app lê essas pastas como dado dele fora da caixa; aqui dentro dá para ler, não para gravar. Só as que existem (não se cria ponto de montagem).
  const fixas = [...new Set((somenteLeitura || []).map(real).filter((p) => p && rw.some((b) => dentro(p, b) && p !== b)))];
  for (const p of fixas) a.push('--ro-bind', p, p);
  const ocultos = segredosEm(rw, segredo); // por cima de tudo: nem lido nem gravado lá dentro
  for (const d of ocultos.dirs) a.push('--tmpfs', d);
  for (const f of ocultos.arquivos) a.push('--ro-bind', '/dev/null', f);
  if (ocultos.dirs.some((d) => dentro(onde, d))) throw new Error('caixa de areia: a pasta atual tem nome de credencial');
  // Também as sobreposições de leitura (inclusive uma árvore do app acima
  // do grant) são fontes do host. Nenhuma delas pode trazer o cofre.
  const fontes = [];
  for (let i = 0; i < a.length; i++) {
    if (a[i] === '--bind' || a[i] === '--ro-bind') {
      const caminho = fs.realpathSync.native(a[i + 1]);
      if (cruzaDocumentos(caminho)) throw conflitoDocumentos();
      const st = fs.statSync(caminho, { bigint: true });
      if (a[i] === '--bind' && grantsDaCaixa && rw.includes(a[i + 2])) {
        const inicial = grantsDaCaixa.get(a[i + 2]);
        if (!inicial || inicial.dev !== st.dev || inicial.ino !== st.ino) {
          throw new Recusa(403, 'caixa de areia: a identidade da pasta permitida mudou desde a partida');
        }
      }
      fontes.push({ indice: i, caminho, dev: String(st.dev), ino: String(st.ino) });
      i += 2;
    }
  }
  a.push('--chdir', onde);
  return { argv: a, fontes, pastas: rw, cwd: onde, arvores, gits, pais: [...pais].sort(), ocultos: ocultos.arquivos.length + ocultos.dirs.length };
}

// O bwrap desta máquina funciona sem privilégio? (namespaces de usuário podem estar desligados por política)
export function conferirCaixa() {
  if (!fs.existsSync(BWRAP)) return { ok: false, motivo: `${BWRAP} não existe` };
  const r = spawnSync(BWRAP, ['--unshare-all', '--die-with-parent', '--ro-bind', '/usr', '/usr', '--symlink', 'usr/bin', '/bin', '--symlink', 'usr/lib64', '/lib64', '--symlink', 'usr/lib', '/lib', '--proc', '/proc', '--dev', '/dev', '/usr/bin/true'], { env: {}, timeout: 5000 });
  return r.status === 0 ? { ok: true, motivo: null } : { ok: false, motivo: `bwrap não rodou sem privilégio (${String(r.stderr || r.error?.message || '').trim().slice(0, 160) || `código ${r.status}`})` };
}

// Roda UM texto de comando no shell DE DENTRO da caixa (o texto pode ter o que quiser: redirecionamento, subshell, `--`; quem barra é a montagem).
// Devolve { codigo, saida, cortada, estourou, ms, integra }. `integra: false` = uma árvore do app mudou de lugar durante a execução (o pai de
// uma árvore aninhada pode ser renomeado: não dá para impedir com a pasta de cima gravável; fica DETECTADO e dito).
// `registro`: arquivo .jsonl que recebe uma linha por comando (o que rodou, onde, código de saída).
export function rodarNaCaixa(texto, { pastas, cwd, home, segredo = null, somenteLeitura = [], documentosPrivados = null, cofre = null, grantsDaCaixa = null, tempoMs = LIMITES_AREIA.tempoMs, saida: teto = LIMITES_AREIA.saida, registro = null, agora = Date.now } = {}) {
  if (typeof texto !== 'string' || !texto.trim() || texto.length > LIMITES_AREIA.comando || texto.includes('\0')) throw new Error('caixa de areia: comando vazio, grande demais ou com byte nulo');
  const plano = planoDaCaixa({ pastas, cwd, home, segredo, somenteLeitura, documentosPrivados, cofre, grantsDaCaixa }), antes = plano.arvores.map((p) => fs.statSync(p).ino), t0 = agora(), tinha = new Set([...plano.arvores, ...plano.gits]);
  return new Promise((resolve) => {
    // O texto do comando continua sendo UM argumento ($1): o shell de fora só aplica os tetos (que o de dentro não consegue subir) e troca de lugar.
    const L = LIMITES_AREIA, tetos = `ulimit -c 0 -u ${L.processos} -t ${L.cpuS} -f ${L.arquivoKiB} -v ${L.memoriaKiB} || exit 97; exec /usr/bin/bash --noprofile --norc -c "$1"`;
    const argv = [...plano.argv], stdio = ['ignore', 'pipe', 'pipe'];
    let f;
    try {
      // O bwrap recebe as identidades conferidas, por descritor. Uma troca
      // de link após o plano não pode escolher uma nova fonte para o bind.
      for (const { indice, caminho, dev, ino } of plano.fontes) {
        const fd = abreSemLink(caminho, fs.constants.O_RDONLY | fs.constants.O_NONBLOCK);
        const filho = stdio.length;
        stdio.push(fd);
        const st = fs.fstatSync(fd, { bigint: true });
        if (String(st.dev) !== dev || String(st.ino) !== ino) throw conflitoDocumentos();
        argv[indice] += '-fd';
        argv[indice + 1] = String(filho);
      }
      const reservada = fronteiraDaCaixa(real(home ?? os.homedir()) ?? home, cofre, documentosPrivados);
      if (real(cwd) !== plano.cwd || plano.pastas.some(p => real(p) !== p)) throw conflitoDocumentos();
      for (const [i, fonte] of plano.fontes.entries()) {
        const efetivo = fs.realpathSync.native('/proc/self/fd/' + stdio[i + 3]);
        if (efetivo !== fonte.caminho || reservada(efetivo)) throw conflitoDocumentos();
      }
      f = spawn(BWRAP, [...argv, '/usr/bin/bash', '--noprofile', '--norc', '-c', tetos, 'caixa', texto], { env: {}, stdio });
    } finally {
      for (const fd of stdio.slice(3)) fs.closeSync(fd);
    }
    const partes = []; let n = 0, cortada = false, estourou = false;
    const junta = (b) => { if (n >= teto) { cortada = true; f.kill('SIGKILL'); return; } partes.push(b.subarray(0, teto - n)); n += b.length; if (n > teto) { cortada = true; f.kill('SIGKILL'); } };
    f.stdout.on('data', junta); f.stderr.on('data', junta);
    const relogio = setTimeout(() => { estourou = true; f.kill('SIGKILL'); }, tempoMs);
    let feito = false;
    const fim = (codigo, erro) => {
      if (feito) return; feito = true;
      clearTimeout(relogio);
      const integra = plano.arvores.every((p, i) => { try { return fs.statSync(p).ino === antes[i]; } catch { return false; } });
      // núcleo 2: `.git` ou árvore do app que NASCEU durante o comando não estava somente leitura (não existia): fica dito. Um repositório novo
      // pode trazer programa configurado, que rodaria FORA da caixa se o dono usar git naquela pasta.
      let novos = []; try { const d = achados(plano.pastas); novos = [...d.arvores, ...d.gits].filter((p) => !tinha.has(p)).slice(0, 8); } catch { novos = ['(não deu para conferir)']; }
      const r = { codigo, saida: Buffer.concat(partes).toString('utf8'), cortada, estourou, ms: agora() - t0, integra, novos, ocultos: plano.ocultos, cwd: plano.cwd, ...(erro ? { erro } : {}) };
      if (registro && (!cofre || cofre.dadosValidos())) { try { fs.appendFileSync(registro, JSON.stringify({ ts: t0, comando: texto, cwd: plano.cwd, codigo, ms: r.ms, cortada, estourou, integra, ...(novos.length ? { novos } : {}) }) + '\n', { mode: 0o600 }); } catch { /* o registro não derruba o comando */ } }
      resolve(r);
    };
    f.on('error', (e) => fim(null, String(e.message).slice(0, 160)));
    f.on('close', (codigo) => fim(codigo));
  });
}
