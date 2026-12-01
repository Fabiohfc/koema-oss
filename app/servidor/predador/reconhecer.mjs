// Predador P1 (D499) · reconhecedor por CÓDIGO: sem modelo, sem processo filho e sem abrir o conteúdo.
// O que ele olha, e só isso: os primeiros bytes (assinatura), o tamanho, o nome e a extensão, a LISTA DE NOMES de um zip
// (diretório central, lido do fim do arquivo: nada é descompactado), a lista de nomes de uma pasta (com teto, sem seguir link),
// a forma de uma URL (domínio e caminho) e o texto digitado. Nunca renderiza, extrai texto ou descompacta.
// O sha256 lê os bytes para comparar com casos anteriores ("já visto"); não interpreta nada.
import fsReal from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { sha, recusa, tenta } from '../onda2/comum.mjs';
import { detectar } from '../modelos/escolher.mjs'; // a régua de confidencial é a da D494, por importação
import { eSegredo } from '../onda1/arquivos.mjs';
import { proibido } from '../harness/ferramentas.mjs';

export const TETOS = Object.freeze({ cabeca: 512, hash: 32 * 1024 * 1024, zipCauda: 1024 * 1024, zipItens: 5000, pastaItens: 2000, pastaFundo: 4, texto: 20000, nome: 120, amostra: 30,
  bombaBytes: 1024 ** 3, bombaRazao: 100, bombaItens: 20000 });

const E = (s) => new Set(s.split(' '));
const EXT = { exec: E('exe msi dll so dylib appimage deb rpm apk dmg pkg jar bin run com scr sh bash bat cmd ps1 desktop'), script: E('sh bash bat cmd ps1'),
  doc: E('pdf doc docx xls xlsx xlsm xlsb ppt pptx odt ods odp csv tsv txt md rtf key numbers pages png jpg jpeg gif webp json yaml yml'),
  midia: E('mp4 mkv webm mov avi mp3 wav m4a srt vtt html htm epub'), codigo: E('py js ts tsx jsx mjs rs go c h cpp java kt swift rb php cs lua sql'), extensao: E('crx xpi vsix') };
// Tira controle, bidi e largura zero: nome de alvo é texto hostil e só aparece na tela como texto puro, cortado.
export const nomeLimpo = (s) => String(s ?? '').replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩]/g, '').slice(0, TETOS.nome);
const ext = (nome) => path.extname(String(nome)).slice(1).toLowerCase();

export function assinatura(b) {
  const h = (o, ...x) => x.every((v, i) => b[o + i] === v), a = (o, s) => b.length >= o + s.length && b.toString('latin1', o, o + s.length) === s;
  if (!b.length) return 'vazio';
  if (h(0, 0x7f, 0x45, 0x4c, 0x46)) return 'elf';
  if (a(0, 'MZ')) return 'pe';
  if ([0xfeedface, 0xfeedfacf, 0xcefaedfe, 0xcffaedfe, 0xcafebabe].includes(b.length >= 4 ? b.readUInt32BE(0) : -1)) return 'macho';
  if (a(0, '#!')) return 'script';
  if (a(0, 'PK\x03\x04') || a(0, 'PK\x05\x06')) return 'zip';
  if (a(0, 'Cr24')) return 'crx';
  if (a(0, '%PDF')) return 'pdf';
  if (h(0, 0xd0, 0xcf, 0x11, 0xe0)) return 'ole';
  if (h(0, 0x89, 0x50, 0x4e, 0x47)) return 'png';
  if (h(0, 0xff, 0xd8, 0xff)) return 'jpeg';
  if (a(0, 'GIF8')) return 'gif';
  if (a(0, 'RIFF') && a(8, 'WEBP')) return 'webp';
  if (a(0, 'RIFF') && a(8, 'AVI ')) return 'avi';
  if (a(4, 'ftyp')) return 'mp4';
  if (h(0, 0x1a, 0x45, 0xdf, 0xa3)) return 'mkv';
  if (a(0, 'ID3')) return 'mp3';
  if (a(0, '!<arch>\n')) return 'deb';
  if (h(0, 0xed, 0xab, 0xee, 0xdb)) return 'rpm';
  if (h(0, 0x1f, 0x8b)) return 'gzip';
  if (h(0, 0xfd, 0x37, 0x7a, 0x58)) return 'xz';
  if (a(0, 'BZh')) return 'bzip2';
  if (h(0, 0x37, 0x7a, 0xbc, 0xaf)) return '7z';
  if (a(0, 'Rar!')) return 'rar';
  if (a(257, 'ustar')) return 'tar';
  return b.includes(0) ? 'binario' : 'texto';
}
const EXECUTAVEL = E('elf pe macho script deb rpm'), COMPACTADO = E('gzip xz bzip2 7z rar tar');

// Licença só pelo NOME do arquivo na listagem. "LICENSE" sozinho não diz qual é: fica "não sei", nunca nível 0.
const RE_LIC = /^(licen[cs]e|licença|copying|unlicense|copyright)([-._ ].*)?$/i;
export function licencaPorNomes(nomes) {
  const arq = nomes.filter((n) => !n.includes('/') && RE_LIC.test(n));
  if (!arq.length) return { achado: 'nao_achei', texto: 'não achei arquivo de licença na listagem', nivel_provavel: null };
  const junto = arq.join(' ').toLowerCase(), amostra = arq.slice(0, 3).map(nomeLimpo);
  if (/agpl|lgpl|gpl|copying/.test(junto)) return { achado: 'arquivo_na_listagem', nomes_vistos: amostra, texto: 'o nome do arquivo indica licença copyleft: ler pode, trazer trecho para código não copyleft não', copyleft: true, nivel_provavel: null };
  if (/\b(mit|apache|bsd|isc)\b|unlicense/.test(junto.replace(/[-._]/g, ' '))) return { achado: 'arquivo_na_listagem', nomes_vistos: amostra, texto: 'o nome do arquivo indica licença permissiva; confirmar lendo o arquivo', nivel_provavel: 0 };
  return { achado: 'arquivo_na_listagem', nomes_vistos: amostra, texto: 'há arquivo de licença; qual licença é, não sei sem abrir', nivel_provavel: null };
}

// Classe e risco pela lista de nomes (zip ou pasta). `nomes` relativos, com "/".
function porListagem(nomes) {
  const partes = nomes.map((n) => n.split('/')), comum = partes.length > 1 && partes.every((p) => p.length > 1 && p[0] === partes[0][0]);
  const rel = nomes.map((n) => (comum ? n.split('/').slice(1).join('/') : n)).filter(Boolean), baixo = new Set(rel.map((n) => n.toLowerCase())), raiz = rel.filter((n) => !n.replace(/\/$/, '').includes('/'));
  const tem = (...x) => x.some((n) => baixo.has(n)), risco = [];
  if (rel.some((n) => /(^|\/)(install|setup|bootstrap|postinstall|preinstall|configure)(\.(sh|bash|py|ps1|bat|cmd))?$/i.test(n)) || tem('makefile', 'setup.py')) risco.push('script_de_instalacao');
  if (tem('package.json')) risco.push('pode_ter_gancho_de_instalacao');
  if (rel.some((n) => EXT.exec.has(ext(n)) && !EXT.script.has(ext(n)))) risco.push('executavel_na_listagem');
  let tipo = null;
  if (tem('androidmanifest.xml', 'meta-inf/manifest.mf')) tipo = 'binario_app';
  else if (tem('[content_types].xml')) tipo = 'documento';
  else if (tem('extension.vsixmanifest') || (tem('manifest.json') && !tem('package.json', 'pyproject.toml'))) tipo = 'extensao';
  else if (tem('skill.md')) tipo = 'skill_prompt';
  else if (tem('package.json', 'cargo.toml', 'pyproject.toml', 'go.mod', 'setup.py', 'makefile', 'cmakelists.txt') || rel.some((n) => /^\.git(\/|$)/.test(n)) || raiz.some((n) => /^readme/i.test(n) || RE_LIC.test(n))) tipo = 'repositorio';
  return { tipo, risco, licenca: licencaPorNomes(raiz.map((n) => n.replace(/\/$/, ''))), amostra: raiz.slice(0, TETOS.amostra).map(nomeLimpo) };
}

const DOM = { repositorio: E('github.com gitlab.com codeberg.org bitbucket.org sr.ht git.sr.ht gitea.com'), video: E('youtube.com youtu.be vimeo.com instagram.com tiktok.com twitch.tv'),
  artigo: E('arxiv.org medium.com substack.com dev.to news.ycombinator.com wikipedia.org'), loja: E('chromewebstore.google.com addons.mozilla.org marketplace.visualstudio.com open-vsx.org') };
const noDominio = (d, conj) => [...conj].some((x) => d === x || d.endsWith('.' + x));

export function criarReconhecedor({ fs = fsReal, home = os.homedir(), raizesKoema = ['.koema', '.claude', 'koema'].map((r) => path.join(home, r)) } = {}) {
  const base = (origem) => ({ origem, tipo: null, confianca: 'alta', tamanho: null, assinatura: null, extensao: null, nome: null, listagem: null, dominio: null,
    licenca: { achado: 'nao_achei', texto: 'não achei licença só olhando por fora', nivel_provavel: null }, risco: [], sha256: null, sha_parcial: false, notas: [] });
  const fecha = (r, marcas) => { // confidencial só sobe; devolve o TIPO do que disparou, nunca o trecho
    const tipos = detectar(marcas);
    return { ...r, risco: [...new Set([...r.risco, ...(tipos.length ? ['confidencial'] : [])])].sort(), confidencial: { sim: tipos.length > 0, tipos } };
  };

  function deBytes(r, cabeca, nome, leZip) {
    const sig = assinatura(cabeca), e = ext(nome), nomeBaixo = String(nome).toLowerCase();
    r.assinatura = sig; r.extensao = e || null; r.nome = nomeLimpo(path.basename(String(nome)));
    if (EXECUTAVEL.has(sig)) {
      r.tipo = 'binario_app'; r.risco.push(sig === 'script' ? 'script' : 'executavel');
      // a assinatura vence a extensão: programa com nome de documento é tratado como programa
      if (e && !EXT.exec.has(e) && !(sig === 'script' && EXT.codigo.has(e))) r.risco.push('executavel_disfarcado');
    } else if (sig === 'zip') {
      const z = leZip();
      r.listagem = { itens: z.itens, cortada: z.cortada, descompactado_bytes: z.total, amostra: [] };
      if (z.bomba) r.risco.push('compactado_bomba');
      if (z.zip64) r.risco.push('listagem_incompleta');
      const p = porListagem(z.nomes);
      r.listagem.amostra = p.amostra; r.risco.push(...p.risco); r.licenca = p.licenca;
      r.tipo = p.tipo ?? (EXT.extensao.has(e) ? 'extensao' : EXT.doc.has(e) ? 'documento' : EXT.exec.has(e) ? 'binario_app' : null);
      if (!r.tipo) { r.tipo = 'repositorio'; r.confianca = 'baixa'; }
    } else if (sig === 'crx') r.tipo = 'extensao';
    else if (sig === 'ole') { r.tipo = e === 'msi' ? 'binario_app' : 'documento'; if (e === 'msi') r.risco.push('executavel'); else r.risco.push('pode_ter_macro'); }
    else if (['pdf', 'png', 'jpeg', 'gif', 'webp'].includes(sig)) r.tipo = 'documento';
    else if (['mp4', 'mkv', 'avi', 'mp3'].includes(sig)) r.tipo = 'video_artigo';
    else if (COMPACTADO.has(sig)) { r.tipo = 'repositorio'; r.confianca = 'baixa'; r.risco.push('compactado_sem_listagem'); r.notas.push('compactado que não lista sem descompactar: não abri'); }
    else if (sig === 'texto') {
      if (/^(skill|agents|claude)\.md$/.test(path.basename(nomeBaixo)) || e === 'prompt' || (/prompt/.test(path.basename(nomeBaixo)) && ['md', 'txt'].includes(e))) r.tipo = 'skill_prompt';
      else if (EXT.script.has(e)) { r.tipo = 'binario_app'; r.risco.push('script'); }
      else if (EXT.midia.has(e)) r.tipo = 'video_artigo';
      else if (EXT.codigo.has(e)) { r.tipo = 'repositorio'; r.confianca = 'baixa'; }
      else r.tipo = 'documento';
      if (['xlsm', 'docm', 'pptm'].includes(e)) r.risco.push('pode_ter_macro');
    } else { // vazio ou binário sem assinatura conhecida
      r.tipo = EXT.doc.has(e) ? 'documento' : EXT.midia.has(e) ? 'video_artigo' : 'binario_app'; r.confianca = 'baixa'; r.risco.push(sig === 'vazio' ? 'vazio' : 'tipo_desconhecido');
    }
    if (['xlsm', 'docm', 'pptm'].includes(e) && !r.risco.includes('pode_ter_macro')) r.risco.push('pode_ter_macro');
    return r;
  }

  // Diretório central do zip, a partir de uma função que lê um pedaço (posição, tamanho). Só nomes e tamanhos declarados.
  function listaZip(le, tamanho) {
    const vazio = { nomes: [], itens: 0, total: 0, cortada: false, bomba: false, zip64: false };
    const n = Math.min(tamanho, 65557), cauda = le(tamanho - n, n);
    let p = -1;
    for (let i = cauda.length - 22; i >= 0; i--) if (cauda.readUInt32LE(i) === 0x06054b50) { p = i; break; }
    if (p < 0) return { ...vazio, zip64: true };
    const itens = cauda.readUInt16LE(p + 10), cdTam = cauda.readUInt32LE(p + 12), cdPos = cauda.readUInt32LE(p + 16);
    if (itens === 0xffff || cdPos === 0xffffffff || cdPos + 46 > tamanho) return { ...vazio, itens, zip64: true }; // shortcut: zip64 não é listado; subir se aparecer alvo real assim
    const cd = le(cdPos, Math.min(cdTam, TETOS.zipCauda, tamanho - cdPos)), nomes = [];
    let o = 0, total = 0, comp = 0;
    while (o + 46 <= cd.length && cd.readUInt32LE(o) === 0x02014b50 && nomes.length < TETOS.zipItens) {
      const nn = cd.readUInt16LE(o + 28), ne = cd.readUInt16LE(o + 30), nc = cd.readUInt16LE(o + 32);
      comp += cd.readUInt32LE(o + 20); total += cd.readUInt32LE(o + 24);
      nomes.push(cd.toString('utf8', o + 46, Math.min(o + 46 + nn, cd.length)).replace(/\\/g, '/')); o += 46 + nn + ne + nc;
    }
    const cortada = nomes.length < itens;
    return { nomes, itens, total, cortada, zip64: false, bomba: total > TETOS.bombaBytes || itens > TETOS.bombaItens || (tamanho > 0 && total / tamanho > TETOS.bombaRazao) };
  }

  function arquivo(caminho, st) {
    const r = base('arquivo'); r.tamanho = st.size;
    if (st.mode & 0o111) r.risco.push('bit_de_execucao');
    const fd = fs.openSync(caminho, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
    try {
      if (!fs.fstatSync(fd).isFile()) recusa(400, 'o alvo não é um arquivo comum');
      const le = (pos, n) => { const b = Buffer.alloc(Math.max(0, n)); return b.subarray(0, n > 0 ? fs.readSync(fd, b, 0, n, pos) : 0); };
      deBytes(r, le(0, TETOS.cabeca), caminho, () => listaZip(le, st.size));
      const teto = Math.min(st.size, TETOS.hash), soma = crypto.createHash('sha256'); // leitura síncrona em pedaços
      for (let pos = 0; pos < teto; pos += 65536) soma.update(le(pos, Math.min(65536, teto - pos)));
      r.sha256 = soma.digest('hex'); r.sha_parcial = st.size > TETOS.hash; // acima do teto: sha do começo + tamanho
      if (r.sha_parcial) r.sha256 = sha(`${r.sha256}:${st.size}`);
    } finally { fs.closeSync(fd); }
    return r;
  }

  function pasta(caminho) {
    const r = base('pasta'), nomes = [], fila = [['', 0]];
    let links = 0, bytes = 0, cortada = false;
    while (fila.length && !cortada) {
      const [rel, fundo] = fila.shift();
      for (const d of tenta(() => fs.readdirSync(path.join(caminho, rel), { withFileTypes: true }), [])) { // readdir não segue link
        if (nomes.length >= TETOS.pastaItens) { cortada = true; break; }
        const filho = rel ? `${rel}/${d.name}` : d.name;
        if (d.isSymbolicLink()) { links++; nomes.push(filho); continue; } // contado, nunca seguido nem lido
        nomes.push(d.isDirectory() ? filho + '/' : filho);
        if (d.isDirectory()) { if (fundo + 1 < TETOS.pastaFundo) fila.push([filho, fundo + 1]); else cortada = true; } else if (d.isFile()) bytes += tenta(() => fs.lstatSync(path.join(caminho, filho)).size, 0);
      }
    }
    const p = porListagem(nomes);
    r.nome = nomeLimpo(path.basename(caminho)); r.tamanho = bytes; r.listagem = { itens: nomes.length, cortada, links_simbolicos: links, amostra: p.amostra };
    r.risco.push(...p.risco, ...(links ? ['link_simbolico'] : [])); r.licenca = p.licenca; r.tipo = p.tipo ?? 'repositorio'; if (!p.tipo) r.confianca = 'baixa';
    if (cortada) r.notas.push(`listagem parou no teto (${TETOS.pastaItens} itens, ${TETOS.pastaFundo} níveis): o tamanho é "pelo menos"`);
    r.sha256 = sha([...nomes].sort().join('\n')); r.sha_parcial = true; // pasta: sha da lista de nomes, não do conteúdo
    return r;
  }

  function deCaminho(caminho) {
    if (typeof caminho !== 'string' || !path.isAbsolute(caminho) || caminho.includes('\0') || caminho.length > 1024) recusa(400, 'caminho inválido: precisa ser absoluto');
    const limpo = path.resolve(caminho), st = tenta(() => fs.lstatSync(limpo), null) ?? recusa(404, 'o alvo não existe neste caminho');
    const real = path.join(tenta(() => fs.realpathSync(path.dirname(limpo)), path.dirname(limpo)), path.basename(limpo)); // só as pastas são resolvidas; o último nome fica como está
    const casa = tenta(() => fs.realpathSync(home), home), dentro = (p, b) => p === b || p.startsWith(b + path.sep);
    if (real.split(path.sep).some((s) => eSegredo(s)) || ['.ssh', '.gnupg', '.local/share/keyrings', '.koema/secrets'].some((s) => dentro(real, path.join(casa, s)))) recusa(403, 'isso é segredo ou credencial: não entra como alvo');
    let r;
    if (st.isSymbolicLink()) { // não segue, não lê: só diz o que é
      r = base('link_simbolico'); r.nome = nomeLimpo(path.basename(limpo)); r.extensao = ext(limpo) || null; r.risco.push('link_simbolico'); r.confianca = 'baixa';
      r.tipo = EXT.doc.has(r.extensao) ? 'documento' : 'binario_app'; r.notas.push('o alvo é um link simbólico: não segui nem li; solte o arquivo de verdade'); r.sha256 = sha(`link:${real}`); r.sha_parcial = true;
    } else if (st.isDirectory()) r = pasta(real);
    else if (st.isFile()) r = arquivo(real, st);
    else recusa(400, 'o alvo não é arquivo nem pasta');
    if (raizesKoema.some((k) => dentro(real, tenta(() => fs.realpathSync(k), k)))) { // peça da própria Koema: vence o tipo do arquivo
      r.tipo = 'koema'; r.confianca = 'alta'; r.licenca = { achado: 'nosso', texto: 'peça da própria Koema', nivel_provavel: 0 };
      if (proibido(real, home)) { r.risco.push('peca_de_controle'); r.notas.push('é peça de controle: o Predador estuda e propõe; a edição é sua, com decisão no painel'); }
    }
    return fecha({ ...r, caminho: real }, { conteudos: [{ caminho: real, texto: path.basename(real) }] });
  }

  function deUrl(texto) {
    const u = tenta(() => new URL(texto), null);
    if (!u || !['http:', 'https:'].includes(u.protocol) || texto.length > 2048) recusa(400, 'link inválido: só http e https');
    const r = base('url'), d = u.hostname.toLowerCase().replace(/^www\./, ''), cam = u.pathname, e = ext(cam), seg = cam.split('/').filter(Boolean);
    if (u.username || u.password) { r.risco.push('credencial_no_link'); r.notas.push('o link trazia usuário ou senha: tirei e não guardei'); u.username = ''; u.password = ''; }
    r.dominio = d; r.extensao = e || null; r.url = u.href.slice(0, 2048);
    if (EXT.exec.has(e) || /\/releases\/download\//.test(cam)) { r.tipo = 'binario_app'; r.risco.push('executavel', 'precisa_baixar'); }
    else if (noDominio(d, DOM.loja) || (d === 'chrome.google.com' && seg[0] === 'webstore')) { r.tipo = 'extensao'; r.risco.push('precisa_baixar'); r.licenca = { achado: 'dominio', texto: 'loja de extensões: fechado até prova; termos da loja lidos primeiro', nivel_provavel: null }; }
    else if (noDominio(d, DOM.repositorio) && seg.length >= 2) { r.tipo = 'repositorio'; r.risco.push('precisa_baixar'); r.licenca = { achado: 'dominio', texto: 'hospedagem de código: a licença está no repositório; ler é o primeiro passo do plano', nivel_provavel: null }; }
    else if (noDominio(d, DOM.video)) r.tipo = 'video_artigo';
    else if (noDominio(d, DOM.artigo) || e === 'pdf' || seg.some((s) => /^(blog|post|posts|article|articles|artigo|news|paper|abs)$/i.test(s))) r.tipo = 'video_artigo';
    else { r.tipo = 'site_servico'; r.licenca = { achado: 'nao_achei', texto: 'site: os termos de uso são lidos antes de qualquer automação', nivel_provavel: null }; }
    r.sha256 = sha(`url:${u.protocol}//${d}${cam.replace(/\/+$/, '')}${u.search}`);
    return fecha(r, { fala: r.url });
  }

  function deTexto(texto) {
    if (typeof texto !== 'string' || !texto.trim() || texto.length > TETOS.texto) recusa(400, `texto de 1 a ${TETOS.texto} caracteres`);
    const t = texto.trim();
    if (/^https?:\/\/\S+$/i.test(t)) return deUrl(t);
    const r = base('texto'); r.tipo = 'ideia'; r.tamanho = Buffer.byteLength(t);
    r.licenca = { achado: 'nosso', texto: 'ideia sua: não há alvo de terceiro', nivel_provavel: 0 };
    r.sha256 = sha(`texto:${t.toLowerCase().replace(/\s+/g, ' ')}`);
    return fecha(r, { fala: t });
  }

  // Conteúdo colado (print, trecho): os bytes chegam pela tela; mesmo exame dos primeiros bytes.
  function deColado(bytes, nome = 'colado') {
    if (!Buffer.isBuffer(bytes)) recusa(400, 'conteúdo inválido');
    const r = base('colado'); r.tamanho = bytes.length;
    deBytes(r, bytes.subarray(0, TETOS.cabeca), nome, () => listaZip((pos, n) => bytes.subarray(Math.max(0, pos), Math.max(0, pos) + n), bytes.length));
    r.sha256 = sha(bytes);
    return fecha(r, { conteudos: [{ texto: nomeLimpo(nome) }] });
  }

  // item = { caminho } | { url } | { texto } | { bytes, nome }
  return function reconhecer(item = {}) {
    if (item.caminho != null) return deCaminho(item.caminho);
    if (item.url != null) return deUrl(String(item.url));
    if (item.bytes != null) return deColado(item.bytes, item.nome);
    return deTexto(item.texto);
  };
}
