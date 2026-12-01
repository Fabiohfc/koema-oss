// F0 · armazenagem local do snapshot. O agendador é quem escolhe e valida seus campos.
import { closeSync, lstatSync, mkdirSync, openSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const TETO = 8 << 20, VERSAO = 1;
const privado = st => typeof process.getuid !== 'function' || (st.uid === process.getuid() && !(st.mode & 0o077));
const tamanhoValido = valor => typeof valor === 'string' && Buffer.byteLength(valor) <= TETO;

function conferirPasta(pasta) {
  const dir = lstatSync(pasta);
  if (!dir.isDirectory() || !privado(dir)) throw Error('Diretório da fila inválido.');
}

// Sonda sem escrita para restaurar fila existente na partida. Um perfil novo
// não ganha diretório/banco só porque a ponte foi aberta ou consultada.
export function temFilaEnxame(arquivo) {
  try {
    conferirPasta(dirname(resolve(arquivo)));
    lstatSync(arquivo);
    return true;
  } catch (e) {
    if (e?.code === 'ENOENT') return false;
    throw e;
  }
}

function prepararArquivo(local) {
  const pasta = dirname(local);
  mkdirSync(pasta, { recursive: true, mode: 0o700 });
  conferirPasta(pasta);
  try { closeSync(openSync(local, 'wx', 0o600)); }
  catch (e) { if (e?.code !== 'EEXIST') throw e; }
  const arq = lstatSync(local);
  if (!arq.isFile() || arq.nlink !== 1 || !privado(arq)) throw Error('Arquivo da fila inválido.');
}

function donoSaiu(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 0) throw Error('Dono da fila inválido.');
  try { process.kill(pid, 0); return false; }
  catch (e) { return e?.code === 'ESRCH'; }
}

function transacao(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    try { db.exec('ROLLBACK'); } catch { /* SQLite pode ter revertido sozinho. */ }
    throw e;
  }
}

export function abrirFilaEnxame(arquivo, { inicial, validar, recuperar }) {
  // A ausência do SQLite nativo desabilita só a fila, não a carga desta ponte.
  const DatabaseSync = process.getBuiltinModule?.('node:sqlite')?.DatabaseSync;
  if (typeof DatabaseSync !== 'function') throw Error('SQLite nativo indisponível.');
  const local = resolve(arquivo);
  prepararArquivo(local);
  const db = new DatabaseSync(local);
  const serializar = s => {
    validar(s);
    const body = JSON.stringify(s);
    if (!tamanhoValido(body)) throw Error('Snapshot da fila grande demais.');
    return body;
  };

  try {
    db.exec('PRAGMA busy_timeout=1000; PRAGMA synchronous=FULL; PRAGMA secure_delete=ON;');
    if (db.prepare('PRAGMA journal_mode').get().journal_mode !== 'delete') throw Error('Journal de fila desconhecido.');
    const estado = transacao(db, () => {
      const v = db.prepare('PRAGMA user_version').get().user_version;
      if (v === 0 && db.prepare('SELECT count(*) AS n FROM sqlite_schema').get().n === 0) {
        db.exec('CREATE TABLE fila (slot INTEGER PRIMARY KEY CHECK (slot=1), dono INTEGER NOT NULL, snapshot TEXT NOT NULL); PRAGMA user_version=1;');
        db.prepare('INSERT INTO fila (slot, dono, snapshot) VALUES (1, ?, ?)').run(process.pid, serializar(inicial));
        return inicial;
      }
      if (v !== VERSAO) throw Error('Versão da fila desconhecida.');
      if (db.prepare('PRAGMA quick_check').get()?.quick_check !== 'ok') throw Error('Fila corrompida.');
      // Este SELECT e o UPDATE de propriedade têm o mesmo lock de escrita.
      const row = db.prepare('SELECT dono, snapshot FROM fila WHERE slot=1').get();
      if (!row || !donoSaiu(row.dono) || !tamanhoValido(row.snapshot)) throw Error('Fila sem propriedade exclusiva.');
      const antes = JSON.parse(row.snapshot);
      validar(antes);
      const depois = recuperar(antes);
      const r = db.prepare('UPDATE fila SET dono=?, snapshot=? WHERE slot=1 AND dono=?')
        .run(process.pid, serializar(depois), row.dono);
      if (r.changes !== 1) throw Error('Não adquiri a fila.');
      return depois;
    });
    return {
      estado,
      gravar(novo) {
        const body = serializar(novo);
        transacao(db, () => {
          const r = db.prepare('UPDATE fila SET snapshot=? WHERE slot=1 AND dono=?').run(body, process.pid);
          if (r.changes !== 1) throw Error('Propriedade da fila perdida.');
        });
      },
    };
  } catch (e) {
    db.close();
    throw e;
  }
}
