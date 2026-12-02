// Onda 23: importação LOCAL de mods declarativos. Nenhum byte recebido é executado.
// A confirmação fica presa aos bytes da quarentena, nunca a um caminho relido da origem.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { lerZip } from '../personalizar/zip.mjs';
import { analisar } from '../conexoes/verificacao.mjs';
import { enderecoRemoto } from '../git/git.mjs';
import { recusa, sha, exigeConfirmacao, tokenInterno, semLinkDoSistema } from '../onda2/comum.mjs';
import { validarManifesto } from './mods.mjs';
import { verificarMod } from './verificacao.mjs';
import { exigeArvoreSemLinks } from './armazenamento.mjs';

export const LIMITES_PACOTE = Object.freeze({ entradas: 100, arquivo: 512 * 1024, total: 2 * 1024 * 1024, zip: 2 * 1024 * 1024, fundo: 6, quarentenas: 12 });
const QID = /^[a-f0-9]{32}$/;
const CODIGO = /\b(fetch|XMLHttpRequest|WebSocket|RTCPeerConnection|eval|Function|child_process|require)\b|(?:node:|from\s+['"])(?:fs|net|http|https)\b|\bfs\s*\.|https?:\/\//i;
const PROGRAMA = /\.(?:[cm]?js|tsx?|jsx|py|sh|bat|cmd|ps1|exe|dll|so|wasm)$/i;
// M3: nome reservado do Windows (CON, PRN, AUX, NUL, COM1-9, LPT1-9; com ou sem extensão, qualquer caixa) e nome
// terminado em ponto ou espaço são recusados em toda plataforma (gravação em Windows é imprevisível nos dois casos).
const RESERVADO_WIN = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.[^./]*)?$/i;
// exportado só para o teste unitário do M3 (teste/onda28_seg_teste.mjs); uso real continua interno a este arquivo.
export const caminho = (r) => typeof r === 'string' && r.length <= 240 && !/[\\\x00-\x1f\x7f:%]/.test(r) && r.split('/').length <= LIMITES_PACOTE.fundo
  && r.split('/').every((p) => /^[a-zA-Z0-9_. -]{1,80}$/.test(p) && p !== '.' && p !== '..' && !/[. ]$/.test(p) && !RESERVADO_WIN.test(p));
const falha = (t) => recusa(422, t);

// Nenhum ancestral é link. Falha se o conteúdo da pasta mudar para link enquanto é lido.
function semLink(p) {
  const abs = path.resolve(p);
  if (abs !== p) falha('Use um caminho absoluto, sem atalhos ou partes vazias.');
  const canon = semLinkDoSistema(abs); // só o link do sistema no prefixo (/var no macOS) é resolvido; qualquer outro segue recusado
  let a = path.parse(canon).root;
  for (const parte of canon.slice(a.length).split(path.sep).filter(Boolean)) {
    a = path.join(a, parte);
    if (fs.lstatSync(a).isSymbolicLink()) falha('A origem contém um link simbólico. Links não entram.');
  }
  return abs;
}
function lerRegular(p, teto) {
  semLink(p);
  const fd = fs.openSync(p, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
  try {
    const st = fs.fstatSync(fd);
    if (!st.isFile() || st.size > teto) falha('O arquivo é especial ou excede o tamanho permitido.');
    const b = Buffer.alloc(teto + 1); let n = 0, l;
    while (n < b.length && (l = fs.readSync(fd, b, n, b.length - n, null)) > 0) n += l;
    if (n > teto) falha('O arquivo cresceu durante a leitura.');
    return b.subarray(0, n);
  } finally { fs.closeSync(fd); }
}
export function abrirPacote(c) {
  const enviado = c?.zipBase64 != null;
  if (enviado && (c.pasta != null || c.zip != null)) recusa(400, 'Escolha uma única origem.');
  if (!enviado && (typeof c?.pasta === 'string') === (typeof c?.zip === 'string')) recusa(400, 'Informe uma pasta local ou um arquivo .zip local.');
  const out = [], nomes = new Set(); let bytes = 0, n = 0;
  const conta = () => { if (++n > LIMITES_PACOTE.entradas) falha('O pacote tem entradas demais.'); };
  const nome = (r) => {
    if (!caminho(r) || nomes.has(r.toLowerCase())) falha('O pacote tem caminho inválido, repetido ou que sai da pasta.');
    nomes.add(r.toLowerCase());
  };
  const poe = (r, dado) => {
    if (dado.length > LIMITES_PACOTE.arquivo || (bytes += dado.length) > LIMITES_PACOTE.total) falha('O pacote descompactado excede o limite de tamanho.');
    out.push({ rel: r, dados: dado });
  };
  if (c.zip || enviado) {
    let es;
    try {
      if (enviado && (typeof c.zipBase64 !== 'string' || c.zipBase64.length > Math.ceil(LIMITES_PACOTE.zip / 3) * 4 || !/^[A-Za-z0-9+/]*={0,2}$/.test(c.zipBase64))) falha('O arquivo enviado excede o limite ou não é válido.');
      const b = enviado ? Buffer.from(c.zipBase64, 'base64') : lerRegular(c.zip, LIMITES_PACOTE.zip);
      if (enviado && b.toString('base64') !== c.zipBase64) falha('O arquivo enviado não é válido.');
      if (b.length > LIMITES_PACOTE.zip) falha('O zip excede o limite de tamanho.');
      es = lerZip(b, { maxEntradas: LIMITES_PACOTE.entradas });
    }
    catch (e) { falha(e.status ? e.message : 'Não consegui abrir o zip dentro dos limites.'); }
    let totalDeclarado = 0;
    for (const e of es) {
      conta(); nome(e.pasta ? e.nome.slice(0, -1) : e.nome);
      if (e.link || ![0, 0o100000, 0o040000].includes(e.tipoUnix)) falha('O zip contém link ou arquivo especial.');
      if (e.cifrado || ![0, 8].includes(e.metodo)) falha('O zip usa senha ou um tipo de compressão não aceito.');
      if (e.tamanho > LIMITES_PACOTE.arquivo || (totalDeclarado += e.tamanho) > LIMITES_PACOTE.total) falha('O zip descompactado excede o limite de tamanho.');
    }
    try { for (const e of es) if (!e.pasta) { const b = e.ler(LIMITES_PACOTE.arquivo); if (b.length !== e.tamanho) falha('O zip declarou um tamanho diferente do conteúdo.'); poe(e.nome, b); } }
    catch (e) { falha(e.status ? e.message : 'O zip descompactado excede o limite ou está corrompido.'); }
  } else {
    const raiz = semLink(c.pasta);
    if (!fs.lstatSync(raiz).isDirectory()) falha('A origem não é uma pasta.');
    const anda = (dir, rel = '') => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        conta(); const r = rel ? `${rel}/${e.name}` : e.name, p = path.join(dir, e.name); nome(r);
        const st = fs.lstatSync(p);
        if (st.isSymbolicLink() || (!st.isDirectory() && !st.isFile())) falha('A pasta contém link ou arquivo especial.');
        if (st.isDirectory()) anda(p, r); else poe(r, lerRegular(p, LIMITES_PACOTE.arquivo));
      }
    };
    anda(raiz);
  }
  if (!out.length) falha('O pacote está vazio.');
  return out.sort((a, b) => a.rel.localeCompare(b.rel));
}

export function verificarPacote(arqs) {
  const recursos = arqs.map((a) => ({ nome: a.rel, descricao: a.dados.toString('utf8') }));
  const a = analisar({ pedido: { tipo: 'api' }, recursos, quarentena: 'Arquivos isolados na pasta de dados do app. Nada foi executado.' });
  const mod = arqs.find((x) => x.rel === 'mod.json');
  const v = mod && validarManifesto(mod.dados.toString('utf8'));
  const extra = [];
  if (!v?.ok) extra.push('O pacote precisa de uma descrição de comportamento compatível, na pasta principal. Veja o formato em Detalhe técnico.');
  for (const x of arqs) {
    const t = x.dados.toString('utf8');
    if (!/\.(json|md|txt)$/i.test(x.rel) || x.dados.includes(0) || PROGRAMA.test(x.rel) || CODIGO.test(t)) extra.push(`Não instalo código, conteúdo binário ou acesso à rede: ${x.rel}.`);
  }
  if (mod && v?.ok) {
    const m = verificarMod(mod.dados.toString('utf8'));
    a.riscos.push(...m.riscos);
    a.cartao = m.cartao;
    if (m.veredito === 'nao_ligo') a.veredito = 'nao_ligo';
  }
  if (a.riscos.some((r) => r.regra === 'injecao') || extra.length) { a.veredito = 'nao_ligo'; a.anulavel = false; }
  a.cartao = { ...a.cartao, o_que_e: 'Pacote de lembretes, comandos e painéis deste computador.', para_onde: 'Não abre conexões. Só as regras descritas aqui entram no app; arquivos de apoio não são instalados.',
    riscos: [...a.riscos.map((r) => r.texto), ...extra], desfecho: a.veredito === 'nao_ligo' ? 'Não ligo.' : a.veredito === 'com_limites' ? 'Pode ligar com limites.' : 'Pode ligar.',
    o_que_mudaria: a.veredito === 'nao_ligo' ? 'Use um pacote no formato aceito, sem instruções escondidas, programas ou acesso à rede.' : null };
  return a;
}

// Um só caminho para pasta, ZIP e upload: limites, cópia isolada, releitura e hash.
export function criarQuarentenaPacotes(dir) {
  const pasta = (id) => { if (!QID.test(id ?? '')) recusa(400, 'Pacote inválido.'); const p = path.join(dir, 'quarentena', id); exigeArvoreSemLinks(p); return p; };
  const identidade = (arqs) => sha(arqs.map((a) => `${a.rel}\0${sha(a.dados)}`).join('\n'));
  return {
    pasta,
    preparar(c) {
      exigeArvoreSemLinks(dir);
      const arqs = abrirPacote(c);
      fs.mkdirSync(path.join(dir, 'quarentena'), { recursive: true, mode: 0o700 });
      if (fs.readdirSync(path.join(dir, 'quarentena')).length >= LIMITES_PACOTE.quarentenas) recusa(409, 'Há muitas conferências abertas. Feche uma antes de importar outra.');
      const id = crypto.randomBytes(16).toString('hex'), base = pasta(id);
      fs.mkdirSync(base, { mode: 0o700 });
      try {
        for (const a of arqs) { const p = path.join(base, a.rel); fs.mkdirSync(path.dirname(p), { recursive: true, mode: 0o700 }); fs.writeFileSync(p, a.dados, { mode: 0o600, flag: 'wx' }); }
      } catch (e) { fs.rmSync(base, { recursive: true, force: true }); throw e; }
      return this.reler(id);
    },
    reler(id) { const arqs = abrirPacote({ pasta: pasta(id) }); return { id, sha: identidade(arqs), arqs, arquivos: arqs.map((a) => ({ nome: a.rel, bytes: a.dados.length })) }; },
    descartar(id) { const base = pasta(id); semLink(base); fs.rmSync(base, { recursive: true, force: true }); },
  };
}

export function criarPacotesMods({ dir, mods }) {
  const q = criarQuarentenaPacotes(dir), pasta = q.pasta;
  const exigeLigada = () => { if (!mods.ligada) recusa(403, 'Habilite os mods antes de importar.'); exigeArvoreSemLinks(dir); };
  return {
    previa(c) { exigeLigada(); const { arqs, ...pre } = q.preparar(c); return { ...pre, verificacao: verificarPacote(arqs) }; },
    instalar(c) {
      exigeLigada();
      const base = pasta(c.id), { arqs, sha: s } = q.reler(c.id), verificacao = verificarPacote(arqs);
      if (s !== c.sha) recusa(409, 'O pacote mudou desde a conferência. Confira de novo.');
      if (verificacao.veredito === 'nao_ligo') recusa(422, 'O pacote foi recusado. Não há confirmação que libere esta importação.', { verificacao });
      const bruto = arqs.find((a) => a.rel === 'mod.json').dados.toString('utf8');
      exigeConfirmacao(c, `Instalar o pacote local, conferência sha256 ${s}.\n${verificacao.cartao.desfecho}\n${verificacao.cartao.riscos.join('\n')}\nTexto exato das regras que serão instaladas:\n${bruto}\nO mod entra desligado. Só estas regras entram na instalação; nada é executado.`);
      // Aprovação interna encadeada: a pessoa acabou de aprovar os MESMOS bytes.
      let pre;
      try { mods.instalar({ manifesto: bruto }); } catch (e) { if (e.status !== 428) throw e; pre = e.extra; }
      const r = mods.instalar({ manifesto: bruto, confirmacao: tokenInterno(pre.resumo) });
      fs.rmSync(base, { recursive: true });
      return r;
    },
    descartar(c) {
      exigeLigada(); const base = pasta(c.id); semLink(base);
      fs.rmSync(base, { recursive: true, force: true }); return { feito: 'Conferência local descartada.' };
    },
    limpar(c) {
      exigeLigada();
      const q = path.join(dir, 'quarentena'); exigeArvoreSemLinks(q);
      const ids = fs.existsSync(q) ? fs.readdirSync(q).filter((id) => QID.test(id)).sort() : [];
      if (!ids.length) return { feito: 'Não há conferências anteriores para descartar.' };
      exigeConfirmacao(c, `Descartar ${ids.length} conferências locais ainda não instaladas. Mods instalados não mudam.\nConferências: ${ids.join(', ')}`);
      for (const id of ids) { const base = pasta(id); semLink(base); fs.rmSync(base, { recursive: true, force: true }); }
      return { feito: 'Conferências anteriores descartadas. Mods instalados não mudaram.' };
    },
    pedirGit(c) {
      exigeLigada(); const remoto = enderecoRemoto(c.url);
      if (!remoto) recusa(400, 'Endereço Git recusado pelo portão do app. Use um endereço https ou ssh aceito.');
      const resumo = `Registrar pedido de mod de ${remoto.url}. Nada será baixado ou instalado. Uma futura transferência deve passar pelo portão Git do app, com configuração permitida.`;
      exigeConfirmacao(c, resumo);
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      exigeArvoreSemLinks(path.join(dir, 'pedidos-git.jsonl'));
      fs.appendFileSync(path.join(dir, 'pedidos-git.jsonl'), JSON.stringify({ id: crypto.randomBytes(16).toString('hex'), url: remoto.url, estado: 'precisa da sua decisão', baixado: false }) + '\n', { mode: 0o600 });
      return { feito: 'Pedido Git registrado. Nada foi baixado.', baixado: false };
    },
  };
}

export function registrarPacotesMods(roteador, pacotes) {
  for (const acao of ['previa', 'instalar', 'descartar', 'limpar', 'pedirGit']) roteador.escrita(`/api/k/mods/pacotes/${acao}`, (c) => pacotes[acao](c));
}
