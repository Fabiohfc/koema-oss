// Item 7.2 · capacidades criadas pela Koema (ESPEC r2 7.2 + regras r3..r12): função pura `rodar(entrada)` JSON→JSON,
// testada no executor isolado, publicada só depois do cartão humano. Pasta: `<dir>/<nome>/{manifesto.json, v<n>/}` e o
// diário `<dir>/reservas.log` (só acréscimo; impede reutilizar número). O manifesto é o único ponto de publicação e leitura.
// Travas (por nome e global do diário): publicar/remover são síncronos num fio único, então a seção inteira já é exclusiva.
import fs from 'node:fs';
import path from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import { Recusa, limpa, sha, tenta, semLinkDoSistema, semNomeCurto } from '../onda2/comum.mjs';
import { criarExecutor, OCUPADO, SEM_MEMORIA, SEM_MEDIDA } from './executor.mjs';

const RE_NOME = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;
const RE_ID = /^[a-z][a-z0-9]*(-[a-z0-9]+)*(@v[0-9]{1,4}-[0-9a-f]{64})?$/; // R12-1: `nome@v<n>` sem sha é recusado
const RESERVADOS = new Set(['con', 'nul', 'prn', 'aux', ...[1, 2, 3, 4, 5, 6, 7, 8, 9].flatMap((i) => [`com${i}`, `lpt${i}`])]);
const SUGESTAO = 'responder sem capacidade com o melhor parcial';
// Manifesto: cada versão cabe em 2 KB (sha 64, descrição ≤ 300 caracteres mesmo escapada, data ≤ 40); teto dimensionado para v9999.
const KB = 1024, TETO_N = 9999, TETO_MANIFESTO = TETO_N * 2 * KB, TETO_CODIGO = 20 * KB, TETO_TESTE = 16 * KB, TETO_LINHA = 4 * KB;
const RE_CHAVE = /^[1-9][0-9]{0,3}$/, RE_SHA = /^[0-9a-f]{64}$/;
const O = fs.constants, NOFOLLOW = O.O_NOFOLLOW || 0; // O_NOFOLLOW não existe no Windows; lá vale só a conferência por lstat
const NOVO = O.O_WRONLY | O.O_CREAT | O.O_EXCL | NOFOLLOW, ACRESCIMO = O.O_WRONLY | O.O_APPEND | NOFOLLOW; // acréscimo nunca cria

const falha = (status, motivo, causa) => { throw Object.assign(new Recusa(status, motivo), { motivo }, causa ? { causa } : {}); };
const ordena = (v) => Array.isArray(v) ? v.map(ordena)
  : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, ordena(v[k])])) : v;
const canon = (v) => JSON.stringify(ordena(v));
const shaDe = (codigo, teste) => sha(canon({ codigo, teste }));
const bytes = (s) => Buffer.byteLength(s ?? '', 'utf8');
const indisponivel = (motivo) => [OCUPADO, SEM_MEMORIA, SEM_MEDIDA].includes(motivo) || /^executor/.test(motivo);
const nomeValido = (n) => typeof n === 'string' && n.length <= 40 && RE_NOME.test(n) && !RESERVADOS.has(n);
// Manifesto só é usado depois de conferido inteiro: nenhum campo dele vira caminho além da chave numérica da versão.
const manifestoValido = (m, nome) => !!m && typeof m === 'object' && m.nome === nome && Number.isInteger(m.maior_n) && m.maior_n >= 0 && m.maior_n <= TETO_N
  && !!m.versoes && typeof m.versoes === 'object' && !Array.isArray(m.versoes)
  && Object.entries(m.versoes).every(([k, v]) => RE_CHAVE.test(k) && Number(k) <= m.maior_n && !!v && typeof v === 'object'
    && typeof v.sha === 'string' && RE_SHA.test(v.sha) && typeof v.ativa === 'boolean' && typeof v.descricao === 'string' && v.descricao.length <= 300
    && typeof v.criada_em === 'string' && v.criada_em.length <= 40);
const escreveTudo = (fd, txt) => { const b = Buffer.from(txt, 'utf8'); for (let o = 0; o < b.length;) { const n = fs.writeSync(fd, b, o); if (n <= 0) throw new Error('escrita incompleta'); o += n; } };

// Forma comparável de um caminho real. POSIX: o próprio caminho. Windows: sem prefixo \\?\ (UNC vira \\), resolvido e em
// minúsculas, para caixa e forma da letra de unidade não fecharem a âncora por engano.
const norma = (p, plataforma) => plataforma !== 'win32' ? p
  : path.win32.resolve(p.replace(/^\\\\\?\\(UNC\\)?/i, (_m, unc) => (unc ? '\\\\' : ''))).toLowerCase();
export const mesmoCaminho = (a, b, plataforma = process.platform) => norma(a, plataforma) === norma(b, plataforma);
const dentroDe = (p, raiz, plataforma) => { const [x, r] = [norma(p, plataforma), norma(raiz, plataforma)];
  const sep = plataforma === 'win32' ? '\\' : path.sep; return x === r || x.startsWith(r.endsWith(sep) ? r : r + sep); };

export function criarCapacidades({ dir, soLeitura = false, plataforma = process.platform, execPath = process.execPath, env = process.env,
  limiarLivre = 2.5 * 1024 ** 3, memoriaLivre = null, raizCgroup = '/sys/fs/cgroup', raizProc = '/proc', prazos = {}, transporte, quickjs, aposConferir } = {}) {
  // raizProc, transporte, quickjs e aposConferir: injeção só para testes; em produção valem /proc, process.type, o pacote
  // resolvido e nenhum gancho (aposConferir roda entre a conferência de uma pasta e o seu uso).
  dir = semNomeCurto(semLinkDoSistema(dir)); // nome curto 8.3 do Windows vira longo; prefixo do sistema (/var → /private/var no macOS) já resolvido; link de outro dono segue recusado
  const executar = criarExecutor({ execPath, env, plataforma, limiarLivre, memoriaLivre, raizCgroup, raizProc, prazos, ...(transporte ? { transporte } : {}), ...(quickjs ? { quickjs } : {}) });
  let est = { ok: false, motivo: 'autoteste do executor ainda não rodou' }, autotesteFeito = null;
  const exigeOk = () => est.ok || falha(503, est.motivo);
  const exigeEscrita = () => { exigeOk(); if (soLeitura) falha(403, 'instância só-leitura: capacidades não são gravadas nem removidas'); };

  // Durabilidade (R7-1, R8-2): arquivo com fsync; diretório com fsync, cujo EPERM/EISDIR só é ignorado no Windows.
  const syncDir = (d) => {
    let fd;
    try { fd = fs.openSync(d, 'r'); fs.fsyncSync(fd); }
    catch (e) { if (!(process.platform === 'win32' && ['EPERM', 'EISDIR'].includes(e.code))) throw e; } // semântica do disco real, não da plataforma simulada
    finally { if (fd !== undefined) fs.closeSync(fd); }
  };
  // O nome ainda é o arquivo do descritor (dev:ino)? Sem O_NOFOLLOW (Windows) é o que prova que lemos/gravamos o conferido.
  const mesmoArquivo = (arq, fd, nome) => {
    const a = lstat(arq), f = fs.fstatSync(fd);
    if (!a || a.isSymbolicLink() || a.ino !== f.ino || a.dev !== f.dev) falha(409, `caminho inseguro: ${nome} trocado durante a operação; nada confirmado`);
  };
  const grava = (arq, txt, flags = NOVO) => {
    const fd = fs.openSync(arq, flags, 0o600);
    try { escreveTudo(fd, txt); fs.fsyncSync(fd); mesmoArquivo(arq, fd, path.basename(arq)); } finally { fs.closeSync(fd); }
  };

  // Confinamento (R3-D(3)). <dir> confiável: pasta comum, não link, e realpath(<dir>) igual a ele. Partes vêm só do nome
  // validado, de `v<n>`/`tmp-<n>` numéricos e de nomes fixos.
  // Linux com /proc: cada pasta é aberta (O_DIRECTORY|O_NOFOLLOW) a partir do descritor da mãe e conferida no descritor;
  // toda operação filha (abrir, criar, renomear, apagar, listar, fsync) usa /proc/self/fd/<fd>/<entrada>. Trocar uma pasta
  // por link depois da conferência não redireciona nada: o descritor segue a pasta conferida.
  // Sem /proc (Windows, macOS): conferência por nome (lstat + realpath) refeita logo antes de cada operação que muda algo;
  // resta a janela entre essa reconferência e a chamada, porque o Node não tem openat/renameat (limite declarado).
  const porFd = plataforma === 'linux' && !!O.O_DIRECTORY && fs.existsSync('/proc/self/fd');
  const NAO_BLOQUEIA = O.O_NONBLOCK || 0;
  const ABRE_DIR = O.O_RDONLY | (O.O_DIRECTORY || 0) | NOFOLLOW;
  const inseguro = (p, quer = 'dir') => falha(409, `caminho inseguro: ${p || 'pasta de capacidades'} é link ou não é ${quer === 'dir' ? 'pasta' : 'arquivo'} comum`);
  const real = (p) => ((plataforma === 'win32' && fs.realpathSync.native) || fs.realpathSync)(p);
  const lstat = (p) => { try { return fs.lstatSync(p); } catch (e) { if (e.code === 'ENOENT') return null; throw e; } };
  const abreDir = (p, rotulo) => {
    try { return fs.openSync(p, ABRE_DIR); }
    catch (e) { if (e.code === 'ENOENT') return null; if (['ELOOP', 'ENOTDIR'].includes(e.code)) inseguro(rotulo); throw e; }
  };
  // Âncora da raiz: devolve o lstat conferido de <dir> (null se ainda não existe).
  const raiz = () => {
    const st = lstat(dir); if (!st) return null;
    if (st.isSymbolicLink() || !st.isDirectory()) inseguro('');
    if (!mesmoCaminho(real(dir), dir, plataforma)) falha(409, 'caminho inseguro: a pasta de capacidades passa por link');
    return st;
  };
  const porNome = (partes) => { // conferência por nome (modo sem /proc e reconferência)
    if (!raiz()) return null;
    let p = dir;
    for (const parte of partes) { const st = lstat(p = path.join(p, parte)); if (!st) return null; if (st.isSymbolicLink() || !st.isDirectory()) inseguro(parte); }
    if (partes.length && !dentroDe(real(p), dir, plataforma)) falha(409, 'caminho inseguro: fora da pasta de capacidades');
    return p;
  };
  // Identidade (ino/dev) da pasta conferida. confirma(): o nome ainda aponta para ESSA pasta (não link, mesma identidade e,
  // por nome, mesma conferência de realpath); senão o resultado não é confirmado. No modo por nome vale antes E depois de
  // cada operação (ler, listar, criar, acrescentar, renomear, apagar); no modo por descritor, antes de confirmar publicação ou
  // remoção. As operações de arquivo passam todas pelos métodos da alça, que fazem esse par antes/depois.
  // Cadeia (nos dois modos): a alça filha guarda a mãe (`pai`) e confirma também a identidade dela até a raiz, cujo realpath
  // é reconferido: mover a pasta conferida para dentro de outra mãe não passa. `dono`: a filha fecha a cadeia que abriu.
  const alca = (fd, partes, p, pai = null, dono = false) => { const ident = fd === null ? lstat(p) : fs.fstatSync(fd); const h = {
    partes,
    confirma() {
      pai?.confirma();
      const st = lstat(path.join(dir, ...partes));
      if (!st || st.isSymbolicLink() || !st.isDirectory() || st.ino !== ident.ino || st.dev !== ident.dev
        || ((fd === null || !partes.length) && porNome(partes) === null))
        falha(409, `caminho inseguro: pasta ${partes.join('/') || 'de capacidades'} trocada durante a operação; resultado não confirmado`);
    },
    em: (e) => (fd === null ? path.join(p, e) : `/proc/self/fd/${fd}/${e}`),
    guarda(fn) { h.reconfere(); const r = fn(); h.depois(); return r; },
    lista: () => h.guarda(() => fs.readdirSync(fd === null ? p : `/proc/self/fd/${fd}`)),
    cria: (e, txt) => h.guarda(() => grava(h.em(e), txt)),
    criaPasta: (e) => h.guarda(() => fs.mkdirSync(h.em(e), { mode: 0o700 })),
    renomeia: (a, b) => h.guarda(() => fs.renameSync(h.em(a), h.em(b))),
    apaga: (e) => h.guarda(() => fs.rmSync(h.em(e), { recursive: true, force: true })), // rm não segue link
    sync: () => (fd === null ? syncDir(p) : fs.fsyncSync(fd)),
    reconfere: () => { if (fd === null) h.confirma(); },   // antes de mudar (modo por nome)
    depois: () => { if (fd === null) h.confirma(); },      // logo depois de mudar (modo por nome)
    fecha: () => { if (fd !== null) fs.closeSync(fd); if (dono) pai?.fecha(); },
    // Subpasta a partir desta: por nome, só sob a identidade da mãe conferida agora; por descritor, a partir do fd dela.
    filhaSemGancho(sub, dono = false) {
      if (fd !== null) { const f = abreDir(h.em(sub), sub); return f === null ? null : alca(f, [...partes, sub], null, h, dono); }
      h.confirma();
      const st = lstat(h.em(sub)); if (!st) return null;
      if (st.isSymbolicLink() || !st.isDirectory()) inseguro(sub);
      const fi = alca(null, [...partes, sub], h.em(sub), h, dono);
      fi.confirma();
      return fi;
    },
    filha(sub) {
      const fi = h.filhaSemGancho(sub);
      if (fi) try { aposConferir?.(fi.partes); } catch (e) { fi.fecha(); throw e; }
      return fi;
    },
  }; return h; };
  const abre = (partes) => {
    let h;
    if (!porFd) { // por nome: raiz conferida e cadeia mãe→filha, cada nível sob a identidade do anterior
      if (porNome([]) === null) return null;
      h = alca(null, [], dir);
      for (const parte of partes) { const f = h.filhaSemGancho(parte, true); if (!f) return null; h = f; }
    }
    else {
      const st = raiz(); if (!st) return null;
      const fd = abreDir(dir, ''); if (fd === null) return null;
      const f = fs.fstatSync(fd);
      if (f.ino !== st.ino || f.dev !== st.dev) { fs.closeSync(fd); falha(409, 'caminho inseguro: a pasta de capacidades mudou durante a conferência'); }
      // Mantém os descritores dos ancestrais: a cadeia inteira é reconferida antes de confirmar publicação ou remoção.
      h = alca(fd, [], dir);
      for (const parte of partes) {
        let f;
        try { f = h.filhaSemGancho(parte, true); } catch (e) { h.fecha(); throw e; }
        if (!f) { h.fecha(); return null; }
        h = f;
      }
    }
    try { aposConferir?.(partes); } catch (e) { h.fecha(); throw e; }
    return h;
  };
  const comPasta = (partes, fn) => { const h = abre(partes); if (!h) return null; try { return fn(h); } finally { h.fecha(); } };

  // No descritor aberto: arquivo comum e sem link físico (nlink 1); vale para leitura e para o acréscimo ao diário.
  const confereFd = (fd, nome, status) => { const st = fs.fstatSync(fd); if (!st.isFile() || st.nlink !== 1) falha(status, `caminho inseguro: ${nome} não é arquivo comum único (link físico ou tipo errado)`); return st; };
  const abreArq = (h, nome, flags) => {
    // Só arquivo comum já no lstat (FIFO, socket, dispositivo nunca são abertos); O_NONBLOCK impede travar se trocarem depois.
    h.reconfere();
    const st = lstat(h.em(nome)); if (!st) return null;
    if (st.isSymbolicLink() || !st.isFile()) inseguro(nome, 'arq');
    aposConferir?.([...h.partes, nome]); // gancho de teste entre a inspeção e a abertura
    let fd;
    try { fd = fs.openSync(h.em(nome), flags | NAO_BLOQUEIA); }
    catch (e) { if (e.code === 'ENOENT') return null; if (e.code === 'ELOOP') inseguro(nome, 'arq'); throw e; }
    try {
      const f = fs.fstatSync(fd); // o aberto é o inspecionado (dev:ino), em qualquer plataforma
      if (f.ino !== st.ino || f.dev !== st.dev) falha(409, `caminho inseguro: ${nome} trocado entre a conferência e a abertura; nada confirmado`);
      h.depois();
    } catch (e) { fs.closeSync(fd); throw e; }
    return fd;
  };
  const lerEm = (h, nome, teto, status) => {
    const fd = abreArq(h, nome, O.O_RDONLY | NOFOLLOW); if (fd === null) return null;
    try {
      const st = confereFd(fd, nome, status);
      if (st.size > teto) falha(status, `${nome} acima de ${teto / KB} KB`);
      const b = fs.readFileSync(fd); if (b.length > teto) falha(status, `${nome} acima de ${teto / KB} KB`);
      h.depois(); // a pasta ainda é a conferida depois de ler
      return b.toString('utf8');
    } finally { fs.closeSync(fd); }
  };
  const gravaAtomico = (h, arquivo, txt) => {
    const tmp = `tmp-${arquivo}`;
    h.cria(tmp, txt); h.renomeia(tmp, arquivo); h.sync();
  };

  const vazio = (nome) => ({ nome, maior_n: 0, versoes: {} });
  const lerManifestoEm = (h, nome) => {
    const txt = lerEm(h, 'manifesto.json', TETO_MANIFESTO, 500);
    if (txt === null) return vazio(nome);
    const m = tenta(() => JSON.parse(txt), null);
    return manifestoValido(m, nome) ? m : falha(500, `manifesto de ${nome} inválido; nada foi alterado`);
  };
  const lerManifesto = (nome) => comPasta([nome], (h) => lerManifestoEm(h, nome)) ?? vazio(nome);
  const gravaManifesto = (h, m) => gravaAtomico(h, 'manifesto.json', JSON.stringify(m, null, 1));
  const ativas = (m) => Object.keys(m.versoes).map(Number).filter((n) => m.versoes[n].ativa).sort((a, b) => a - b);
  const idDe = (nome, n, v) => `${nome}@v${n}-${v.sha}`;
  const item = (m, n) => { const v = m.versoes[n]; return { nome: m.nome, descricao: v.descricao, id: idDe(m.nome, n, v), sha: v.sha, versao: n, criada_em: v.criada_em }; };

  // Limpeza idempotente no começo de toda escrita autorizada do nome (R7-1): tmp-*, órfãs e versões inativas.
  const limpar = (h, m) => {
    for (const e of h.lista()) {
      const k = /^v(\d+)$/.exec(e)?.[1];
      if (!e.startsWith('tmp-') && !(k && !m.versoes[k]?.ativa)) continue;
      h.apaga(e);
    }
  };

  // Diário (R10-1, R11-2): só linhas terminadas em '\n' contam; fragmento final ganha '\n' antes da próxima reserva.
  // Leitura incremental, sem teto global (o diário só cresce): maior n do nome e se o arquivo termina sem '\n'.
  // Linha acima de 4 KB não é reserva válida: descartada até o próximo '\n', sem acumular.
  const AUSENTE = 'diário de reservas ausente; publicação abortada (o autoteste de partida o cria)';
  const lerDiario = (hr, nome) => {
    const fd = abreArq(hr, 'reservas.log', O.O_RDONLY | NOFOLLOW) ?? falha(500, AUSENTE);
    try {
      confereFd(fd, 'reservas.log', 500);
      const buf = Buffer.alloc(64 * KB), dec = new StringDecoder('utf8');
      let resto = '', longa = false, maior = 0, ultimo = 0x0a, n;
      while ((n = fs.readSync(fd, buf, 0, buf.length, null)) > 0) {
        ultimo = buf[n - 1];
        const linhas = (resto + dec.write(buf.subarray(0, n))).split('\n'); resto = linhas.pop();
        for (const l of linhas) {
          const r = longa ? null : tenta(() => JSON.parse(l), null); longa = false;
          if (r?.nome === nome && Number.isInteger(r.n)) maior = Math.max(maior, r.n);
        }
        if (resto.length > TETO_LINHA) { resto = ''; longa = true; }
      }
      return { maior, semFim: ultimo !== 0x0a };
    } finally { fs.closeSync(fd); }
  };

  // Resolvedor único (R3-D(3), R12-1): nome → maior versão ativa; id completo → versão ativa com sha idêntico.
  function carregar(id) {
    if (typeof id !== 'string' || !RE_ID.test(id)) return null;
    const [nome, resto] = id.split('@');
    if (!nomeValido(nome)) return null;
    const m = lerManifesto(nome);
    const n = resto ? Number(/^v(\d+)-/.exec(resto)[1]) : ativas(m).at(-1), s = resto?.slice(resto.indexOf('-') + 1);
    const v = m.versoes[n];
    if (!v?.ativa || (s && v.sha !== s)) return null;
    const [codigo, testeTxt] = comPasta([nome, `v${n}`], (h) => [lerEm(h, 'codigo.js', TETO_CODIGO, 409), lerEm(h, 'teste.json', TETO_TESTE, 409)]) ?? [null, null];
    const teste = tenta(() => JSON.parse(testeTxt), undefined);
    if (codigo === null || teste === undefined || shaDe(codigo, teste) !== v.sha) {
      try { falha(409, `${idDe(nome, n, v)}: arquivos não conferem com o sha publicado; não rodo`); } catch (e) { e.dano = true; throw e; }
    }
    return { id: idDe(nome, n, v), nome, codigo, teste };
  }

  // <dir> só nasce (sem recursão) dentro da pasta de dados já existente e conferida, pelo descritor dela quando há /proc.
  function criarRaiz() {
    const pai = path.dirname(dir), st = lstat(pai) || falha(409, 'pasta de dados ausente; não crio a pasta de capacidades');
    if (st.isSymbolicLink() || !st.isDirectory() || !mesmoCaminho(real(pai), pai, plataforma)) falha(409, 'caminho inseguro: a pasta de dados passa por link');
    if (!porFd) {
      fs.mkdirSync(dir, { mode: 0o700 });
      const st2 = lstat(pai);
      if (!st2 || st2.isSymbolicLink() || st2.ino !== st.ino || st2.dev !== st.dev) falha(409, 'caminho inseguro: a pasta de dados mudou durante a criação');
      raiz() || falha(409, 'pasta de capacidades sumiu ao ser criada'); syncDir(pai); return;
    }
    const fd = abreDir(pai, 'pasta de dados') ?? falha(409, 'pasta de dados ausente; não crio a pasta de capacidades');
    try {
      const f = fs.fstatSync(fd);
      if (f.ino !== st.ino || f.dev !== st.dev) falha(409, 'caminho inseguro: a pasta de dados mudou durante a conferência');
      fs.mkdirSync(`/proc/self/fd/${fd}/${path.basename(dir)}`, { mode: 0o700 }); fs.fsyncSync(fd);
    } finally { fs.closeSync(fd); }
  }

  // Versão íntegra = o mesmo resolvedor de rodar acha o id exato (codigo.js e teste.json presentes, sha igual).
  // Só dano comprovado (arquivo ausente ou sha diferente) conta como "não íntegra"; 409 de confinamento/identidade sobe e aborta.
  const integra = (id) => { try { return carregar(id)?.id === id; } catch (e) { if (e.dano) return false; throw e; } };
  // Versão ativa íntegra com esse sha (da mais recente para a mais antiga), ou undefined.
  const integraCom = (nome, m, s) => ativas(m).reverse().find((n) => m.versoes[n].sha === s && integra(idDe(nome, n, m.versoes[n])));
  const CAUSA_INDISPONIVEL = new Set(['fila', 'memoria', 'inicio', 'tempo']);

  async function rodaAutoteste() {
    try {
      // Único ponto que cria <dir> e o diário (R10-1), e só com escrita; links recusados mesmo em só-leitura.
      // <dir> só nasce (sem recursão) dentro da pasta de dados já existente e conferida: nada é criado sob pai não ancorado.
      const diarioOk = (h) => { const fd = abreArq(h, 'reservas.log', O.O_RDONLY | NOFOLLOW); if (fd === null) return false; try { confereFd(fd, 'reservas.log', 409); return true; } finally { fs.closeSync(fd); } };
      const temDiario = comPasta([], diarioOk);       // null: <dir> ainda não existe
      if (!temDiario && !soLeitura) {
        if (temDiario === null) criarRaiz();
        comPasta([], (h) => { h.cria('reservas.log', ''); h.depois(); h.sync(); return true; }) ?? falha(409, 'pasta de capacidades sumiu ao ser criada');
      }
      const a = await executar({ isento: true, entrada: { a: 2, b: 3 }, codigo: `function rodar(e) {
        const tipos = [typeof fetch, typeof process, typeof require, typeof WebSocket, typeof XMLHttpRequest, typeof std, typeof os];
        return import('os').then(() => 'aceito', () => 'rejeitado').then((imp) => ({ soma: e.a + e.b, imp, tipos })); }` });
      if (!a.ok) throw new Error(a.motivo);
      if (a.saida.soma !== 5) throw new Error('soma errada');
      if (a.saida.imp !== 'rejeitado') throw new Error('import() não foi rejeitado');
      if (a.saida.tipos.some((t) => t !== 'undefined')) throw new Error('API de host visível ao código');
      // O corte tem de ser o INTERNO (interrupt handler); a morte pela ponte não comprova o teto de parede do interpretador.
      const b = await executar({ isento: true, parede: 300, entrada: null, codigo: 'function rodar() { while (true) {} }' });
      if (b.ok || b.corte !== 'interno' || !/tempo esgotado/.test(b.motivo)) throw new Error(`laço infinito não teve corte interno do interpretador (${b.corte || 'sem corte'}: ${b.motivo})`);
      est = { ok: true, motivo: null };
    } catch (e) { est = { ok: false, motivo: `executor de capacidades indisponível: ${e.message}` }; }
    return est;
  }

  return {
    autoteste: () => (autotesteFeito ||= rodaAutoteste()),
    estado: () => est,

    listar() {
      exigeOk();
      return comPasta([], (hr) => hr.lista().filter(nomeValido).sort()
        .map((nome) => { const m = comPasta([nome], (h) => lerManifestoEm(h, nome)), n = m && ativas(m).at(-1); return n ? item(m, n) : null; })
        .filter(Boolean)) ?? [];
    },

    async preparar({ nome, descricao, codigo, teste } = {}) {
      exigeOk();
      if (typeof nome !== 'string' || nome.length > 40 || !RE_NOME.test(nome)) falha(400, 'nome inválido: use letras minúsculas, números e hífen (até 40)');
      if (RESERVADOS.has(nome)) falha(400, `nome reservado pelo sistema: ${nome}`);
      if (typeof descricao !== 'string' || !descricao.trim() || descricao.length > 300) falha(400, 'descrição obrigatória, até 300 caracteres');
      if (typeof codigo !== 'string' || !codigo.trim() || bytes(codigo) > TETO_CODIGO) falha(400, 'código obrigatório, até 20 KB');
      if (!teste || typeof teste !== 'object' || !('entrada' in teste) || !('esperado' in teste)) falha(400, 'teste precisa de { entrada, esperado }');
      const testeTxt = JSON.stringify(teste);
      if (bytes(canon(teste)) > TETO_TESTE) falha(400, 'teste acima de 16 KB');
      if ([codigo, descricao, testeTxt].some((x) => limpa(x) !== x)) falha(400, 'código, descrição ou teste contém padrão de segredo; não gravo');
      const s = shaDe(codigo, teste);
      // Mesmo sha numa versão ativa → devolve a existente (R6-2, antes do teto: R8-3).
      // Reuso só de versão íntegra; versão com arquivo faltando ou alterado não é devolvida (publicar a repara).
      const m = lerManifesto(nome), igual = integraCom(nome, m, s);
      if (igual) return { existente: item(m, igual) };
      // Indisponibilidade do executor (fila, memória, início, tempo) → 503 com causa, para o resultado R6-4; resultado
      // errado ou erro do código → 422 ('codigo' ou 'saida').
      const r = await executar({ codigo, entrada: teste.entrada });
      if (!r.ok) falha(CAUSA_INDISPONIVEL.has(r.causa) ? 503 : 422, `teste não rodou: ${r.motivo}`, r.causa);
      if (canon(r.saida) !== canon(teste.esperado)) falha(422, `teste falhou: esperado ${canon(teste.esperado)}, saiu ${canon(r.saida)}`, 'codigo');
      const resumo = [`Criar capacidade "${nome}"`, `Descrição: ${descricao}`, 'Código:', codigo,
        `Teste: entrada ${canon(teste.entrada)} → saída ${canon(r.saida)} (igual ao esperado)`, `sha: ${s}`].join('\n');
      return { pacote: { nome, descricao, codigo, teste, sha: s }, resumo };
    },

    // Só depois do cartão aprovado. Ordem durável: R9-2, R8-1, limpeza, deduplicação, reserva (R10-1/R11-2), R7-1 (1)(2)(3)+R12-2.
    publicar(pacote) {
      exigeEscrita();
      const { nome, descricao, codigo, teste, sha: s } = pacote || {};
      if (!nomeValido(nome) || typeof descricao !== 'string' || descricao.length > 300 || typeof codigo !== 'string' || shaDe(codigo, teste) !== s) falha(400, 'pacote inválido ou alterado depois do cartão');
      return comPasta([], (hr) => {
        const diar = lerDiario(hr, nome);              // diário conferido antes de qualquer gravação
        let hn = hr.filha(nome);
        try {
          const m = hn ? lerManifestoEm(hn, nome) : vazio(nome); // conferido antes de limpar ou gravar
          // Reuso só de versão íntegra; versão danificada com o mesmo sha fica como está (o cartão é de criação, não de
          // remoção) e uma versão NOVA é publicada. Teto e reuso antes de qualquer mudança (inclusive a limpeza).
          const igual = integraCom(nome, m, s);
          if (igual) return { id: idDe(nome, igual, m.versoes[igual]), nome, versao: igual, sha: s };
          const n = Math.max(diar.maior, m.maior_n) + 1;
          if (n > TETO_N) falha(422, `${nome} chegou ao limite de v${TETO_N}; crie com outro nome`);
          if (hn) limpar(hn, m);
          hr.sync(); syncDir(path.dirname(dir));
          hr.reconfere();
          const fd = abreArq(hr, 'reservas.log', ACRESCIMO) ?? falha(500, AUSENTE); // sem O_CREAT: o diário tem de existir
          try {
            confereFd(fd, 'reservas.log', 500); escreveTudo(fd, `${diar.semFim ? '\n' : ''}${JSON.stringify({ nome, n, em: new Date().toISOString() })}\n`); fs.fsyncSync(fd);
            mesmoArquivo(hr.em('reservas.log'), fd, 'reservas.log'); // o acréscimo foi no diário que ainda está no nome
          }
          finally { fs.closeSync(fd); }
          hr.depois();
          // Nome novo: a pasta só nasce depois da reserva durável (R8-1).
          if (!hn) {
            hr.criaPasta(nome);
            hn = hr.filha(nome) ?? falha(409, 'pasta do nome sumiu ao ser criada');
            hr.sync(); syncDir(path.dirname(dir));
          }
          m.maior_n = n; gravaManifesto(hn, m);                                                    // (1) reserva no manifesto
          hn.criaPasta(`tmp-${n}`);                        // (2) versão completa
          const ht = hn.filha(`tmp-${n}`) ?? falha(409, 'versão temporária sumiu');
          try { ht.cria('codigo.js', codigo); ht.cria('teste.json', canon(teste)); ht.sync(); } finally { ht.fecha(); }
          hn.renomeia(`tmp-${n}`, `v${n}`); hn.sync();
          m.versoes[n] = { sha: s, descricao, criada_em: new Date().toISOString(), ativa: true };    // (3) publicação
          m.maior_n = Math.max(m.maior_n, n); gravaManifesto(hn, m);
          hn.confirma(); // o nome ainda identifica a pasta usada no commit; senão a publicação não é confirmada
          const id = idDe(nome, n, m.versoes[n]);
          if (!integra(id)) falha(500, `${id}: a versão gravada não confere pelo resolvedor; publicação não confirmada`);
          return { id, nome, versao: n, sha: s };
        } finally { hn?.fecha(); }
      }) ?? falha(500, AUSENTE);
    },

    async rodar({ id, entrada } = {}) {
      // causa: 'fila'|'tempo'|'memoria'|'inicio'|'codigo'|'saida' (capacidade ausente, adulterada ou entrada grande = 'codigo').
      const nao = (motivo, causa) => ({ ok: false, motivo, causa, sugestao: SUGESTAO });
      if (!est.ok) return nao(est.motivo, 'inicio');
      try {
        if (bytes(JSON.stringify(entrada ?? null)) > 256 * KB) return nao('entrada acima de 256 KB', 'codigo');
        const c = carregar(id);
        if (!c) return nao(`capacidade ${String(id).slice(0, 120)} removida ou inexistente`, 'codigo');
        const r = await executar({ codigo: c.codigo, entrada: entrada ?? null });
        return r.ok ? { ok: true, saida: r.saida, id: c.id } : nao(r.motivo, r.causa);
      } catch (e) { return nao(e.motivo || e.message, 'codigo'); }
    },

    async testar({ nome } = {}) {
      exigeOk();
      const c = carregar(nome) || falha(404, `capacidade ${nome} removida ou inexistente`);
      const r = await executar({ codigo: c.codigo, entrada: c.teste.entrada });
      if (!r.ok && indisponivel(r.motivo)) falha(503, r.motivo);
      return { ok: r.ok && canon(r.saida) === canon(c.teste.esperado), saida: r.saida, esperado: c.teste.esperado, ...(r.ok ? {} : { motivo: r.motivo, causa: r.causa }) };
    },

    // Versões ativas do nome (para a tela mostrar e vincular a remoção ao conjunto exato).
    versoes({ nome } = {}) {
      exigeOk();
      if (!nomeValido(nome)) falha(400, 'nome inválido');
      const m = lerManifesto(nome);
      return ativas(m).map((n) => { const { nome: _n, ...v } = item(m, n); return v; });
    },

    // Código conferido da versão ativa mais recente, pelo mesmo resolvedor e com o sha reconferido.
    codigo({ nome } = {}) {
      exigeOk();
      if (!nomeValido(nome)) falha(400, 'nome inválido');
      const c = carregar(nome) || falha(404, `capacidade ${nome} removida ou inexistente`);
      const [, n, sha] = /@v(\d+)-([0-9a-f]{64})$/.exec(c.id);
      return { nome, versao: Number(n), id: c.id, sha, codigo: c.codigo, teste: c.teste };
    },

    // Remove as versões ativas do nome: manifesto com ativa:false (atômico) e só então apaga as pastas. maior_n não desce.
    // Com `ids` (ids completos que a tela mostrou), o conjunto ativo tem de ser exatamente esse; senão 409 e nada muda.
    remover({ nome, ids } = {}) {
      exigeEscrita();
      if (!nomeValido(nome)) falha(400, 'nome inválido');
      const ausente = () => falha(404, `capacidade ${nome} removida ou inexistente`);
      return comPasta([nome], (h) => {
        const m = lerManifestoEm(h, nome);
        limpar(h, m); // conclui remoção interrompida (manifesto já inativo, pasta ainda presente) antes de decidir
        const vs = ativas(m);
        if (!vs.length) ausente();
        if (ids !== undefined) {
          const atuais = vs.map((n) => idDe(nome, n, m.versoes[n])).sort();
          if (!Array.isArray(ids) || canon([...new Set(ids)].sort()) !== canon(atuais) || ids.length !== atuais.length)
            falha(409, 'as versões ativas mudaram desde a confirmação; confira de novo antes de remover');
        }
        for (const n of vs) m.versoes[n].ativa = false;
        gravaManifesto(h, m);
        limpar(h, m); h.sync(); h.confirma();
        return { feito: `capacidade ${nome} removida (${vs.map((n) => `v${n}`).join(', ')})` };
      }) ?? ausente();
    },
  };
}
