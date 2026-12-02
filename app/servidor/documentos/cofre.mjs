import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { realAteOndeExiste } from '../harness/ferramentas.mjs';
import { SEGMENTO_DOCUMENTOS_PRIVADO, caminhoDocumentosPrivados } from './privacidade.mjs';
import { aliasesFisicos, cruza, dentro, montagensAtuais } from './montagens.mjs';

import { abreSemLink } from '../onda2/comum.mjs';
const erro = codigo => Object.assign(new Error(codigo), { codigo, status: 503 });
const invalido = () => erro('documentos_caminho_invalido');
const stat = p => fs.lstatSync(p, { bigint: true, throwIfNoEntry: false });
const igual = (a, b) => a && b && a.dev === b.dev && a.ino === b.ino;

function identidade(p) {
  try {
    if (!path.isAbsolute(p)) return null;
    const real = fs.realpathSync.native(p);
    fs.accessSync(real, fs.constants.R_OK | fs.constants.X_OK);
    const st = stat(real);
    return st?.isDirectory() ? { real, st } : null;
  } catch { return null; }
}

function conferir(p, inicial) {
  const atual = identidade(p);
  if (!inicial || atual?.real !== inicial.real || !igual(atual.st, inicial.st)) throw invalido();
  return atual.real;
}

function caminhoConferido(fn) {
  try { return fn(); } catch (e) {
    if (e.codigo === 'documentos_migracao_necessaria') throw e;
    throw invalido();
  }
}

// Uma instância por bootstrap. A identidade do perfil é a grafia canônica
// efetiva de DADOS. dev/ino impedem adotar um diretório substituto nessa vida.
export function criarCofreDocumentos({ home, dados }) {
  const casa = identidade(home), estado = identidade(dados);
  const conhecidos = new Map();
  let pilotoVisto;
  // O descritor só serve para localizar a árvore antiga se DADOS for
  // renomeado. Nunca identifica um perfil para abrir SQLite.
  let fdEstado;
  if (estado && process.platform === 'linux') {
    try {
      fdEstado = abreSemLink(estado.real, fs.constants.O_RDONLY | fs.constants.O_DIRECTORY);
      if (!igual(fs.fstatSync(fdEstado, { bigint: true }), estado.st)) fechar();
    } catch { fechar(); }
  }
  function fechar() {
    if (fdEstado !== undefined) fs.closeSync(fdEstado);
    fdEstado = undefined;
  }

  function pastaConferida(p, privada) {
    const st = stat(p);
    if (conhecidos.has(p) && !igual(st, conhecidos.get(p))) throw invalido();
    if (st) {
      if (!st.isDirectory() || fs.realpathSync.native(p) !== p) throw invalido();
      if (st.uid !== BigInt(process.getuid()) || (privada ? (st.mode & 0o777n) !== 0o700n : (st.mode & 0o022n) !== 0n)) throw invalido();
      fs.accessSync(p, fs.constants.X_OK);
      conhecidos.set(p, st);
    }
    return st;
  }

  function raizConferida(montagens) {
    const pai = path.join(conferir(home, casa), '.koema');
    const raiz = path.join(pai, SEGMENTO_DOCUMENTOS_PRIVADO);
    const stCasa = stat(casa.real);
    if (stCasa.uid !== BigInt(process.getuid()) || (stCasa.mode & 0o022n) !== 0n) throw invalido();
    if (montagens.some(m => m.ponto === pai || dentro(m.ponto, raiz))) throw invalido();
    pastaConferida(pai, false);
    pastaConferida(raiz, true);
    if (realAteOndeExiste(raiz) !== raiz) throw invalido();
    return raiz;
  }

  function piloto(base) {
    const antigo = caminhoDocumentosPrivados(base);
    const pai = stat(path.dirname(antigo));
    if (pai && !pai.isDirectory()) throw invalido();
    const st = stat(antigo);
    if (st && !st.isDirectory()) throw invalido();
    if (pilotoVisto && !igual(st, pilotoVisto)) throw invalido();
    if (st) pilotoVisto = st;
    // Um piloto observado e depois removido não autoriza criar outro nesta ponte.
    return st ? antigo : null;
  }

  // Registrar identidades já presentes também na ponte ociosa. Uma falha
  // local só será devolvida na operação que depende dessa identidade.
  let fronteiraInicial = true, legadoInicial = true;
  try { raizConferida(montagensAtuais()); } catch { fronteiraInicial = false; }
  try { piloto(conferir(dados, estado)); } catch { legadoInicial = false; }

  function perfil() {
    return caminhoConferido(() => {
      const base = conferir(dados, estado);
      if (!legadoInicial) throw invalido();
      if (piloto(base)) throw erro('documentos_migracao_necessaria');
      if (!fronteiraInicial) throw invalido();
      const montagens = montagensAtuais();
      const raiz = raizConferida(montagens);
      if (cruza(base, raiz) || aliasesFisicos(raiz, montagens).some(p => p !== raiz)) throw invalido();
      const slot = path.join(raiz, createHash('sha256').update(base).digest('hex'));
      pastaConferida(slot, true);
      return slot;
    });
  }

  function reservasDaCaixa(montagens) {
    return caminhoConferido(() => {
      if (!fronteiraInicial) throw invalido();
      const reservas = [raizConferida(montagens)];
      // Conferir o piloto pela identidade da partida mesmo se o caminho de
      // DADOS sumiu. Nenhum acesso SQLite e nenhuma adoção do redirecionamento.
      if (fdEstado === undefined) throw invalido();
      const ref = '/proc/self/fd/' + fdEstado;
      if (fs.fstatSync(fdEstado).nlink !== 0) {
        const base = fs.readlinkSync(ref);
        if (!path.isAbsolute(base)) throw invalido();
        try {
          if (piloto(ref)) reservas.push(caminhoDocumentosPrivados(base));
        } catch (e) {
          // Sem permissão de busca em DADOS, a caixa ainda pode usar um
          // grant disjunto se não houver piloto previamente identificado.
          if (e.code !== 'EACCES' || pilotoVisto || !legadoInicial) throw e;
          reservas.push(base);
        }
      } else if (pilotoVisto) throw invalido();
      return reservas;
    });
  }

  return { perfil, reservasDaCaixa, fechar, dadosValidos: () => {
    try { conferir(dados, estado); return true; } catch { return false; }
  } };
}
