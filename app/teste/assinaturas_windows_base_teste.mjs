// Predator 19/12: no Windows a base padrão das assinaturas ficava no TEMP, dentro da home, e o raiz() recusava
// tudo ('etapa cwd'): nenhuma assinatura conectava. A base vai para fora da home, com a ACL fechada no usuário.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import * as A from '../servidor/assinaturas/assinaturas.mjs';

const WIN = { SystemDrive: 'C:', USERNAME: 'usuario', USERDOMAIN: 'MAQUINA', TEMP: 'C:\\Users\\usuario\\AppData\\Local\\Temp' };
const HOME = 'C:\\Users\\usuario';
const dentro = (p, casa) => { const r = path.win32.relative(casa.toLowerCase(), p.toLowerCase()); return r === '' || (!r.startsWith('..') && !path.win32.isAbsolute(r)); };

test('win32: base padrão das assinaturas fica fora da home e fora do TEMP do usuário', () => {
  assert.equal(typeof A.basePadraoAssinaturas, 'function', 'basePadraoAssinaturas precisa existir');
  const b = A.basePadraoAssinaturas({ plataforma: 'win32', ambiente: WIN, tmp: WIN.TEMP });
  assert.equal(b, 'C:\\koema-assinaturas-usuario');
  assert.equal(dentro(b, HOME), false, 'a base não pode ficar na home');
  assert.equal(dentro(HOME, b), false, 'a base não pode ser ancestral da home');
  // a fórmula antiga (TEMP + koema-assinaturas) caía dentro da home: era isso que derrubava o Predator
  assert.equal(dentro(path.win32.join(WIN.TEMP, 'koema-assinaturas'), HOME), true);
});

test('win32: nome do usuário estranho não escapa da pasta; sem SystemDrive usa C:', () => {
  const b = A.basePadraoAssinaturas({ plataforma: 'win32', ambiente: { USERNAME: '..\\..\\x y' } });
  assert.equal(path.win32.dirname(b), 'C:\\');
  assert.match(path.win32.basename(b), /^koema-assinaturas-[A-Za-z0-9._-]+$/);
});

test('linux: base padrão continua no XDG_RUNTIME_DIR ou no tmp', () => {
  assert.equal(A.basePadraoAssinaturas({ plataforma: 'linux', ambiente: { XDG_RUNTIME_DIR: '/run/user/1000' } }), '/run/user/1000/koema-assinaturas');
  assert.equal(A.basePadraoAssinaturas({ plataforma: 'linux', ambiente: {}, tmp: '/tmp' }), '/tmp/koema-assinaturas');
});

const EU = 'S-1-5-21-1-2-3-1001', OUTRO = 'S-1-5-21-1-2-3-1002';
const aclBoa = (x = {}) => ({ eu: EU, dono: EU, protegida: true, regras: [{ sid: EU, tipo: 'Allow' }], ...x });

test('win32: corta a herança, dá controle só ao usuário e confere a ACL efetiva por SID', () => {
  const chamadas = [];
  A.protegerPastaWindows('C:\\koema-assinaturas-usuario', { ambiente: WIN, executar: (bin, args, op) => { chamadas.push([bin, args, op]); return bin === 'icacls' ? '' : JSON.stringify(aclBoa()); } });
  assert.deepEqual(chamadas[0].slice(0, 2), ['icacls', ['C:\\koema-assinaturas-usuario', '/inheritance:r', '/grant:r', 'MAQUINA\\usuario:(OI)(CI)F']]);
  assert.equal(chamadas[1][0], 'powershell.exe');
  assert.equal(chamadas[1][2].env.KOEMA_PASTA_ACL, 'C:\\koema-assinaturas-usuario', 'o caminho vai por variável, nunca colado no comando');
  assert.equal(A.semPsModulePath({ PSModulePath: 'C:\\pwsh7', psmodulepath: 'x', PATH: 'p' }).PATH, 'p');
  assert.deepEqual(Object.keys(A.semPsModulePath({ PSModulePath: 'C:\\pwsh7', psmodulepath: 'x', PATH: 'p' })), ['PATH'], 'PSModulePath do PowerShell 7 não chega ao powershell.exe');
  const envs = []; A.protegerPastaWindows('C:\\y', { ambiente: { ...WIN, PSModulePath: 'C:\\pwsh7\\Modules' }, executar: (bin, args, op) => { envs.push(op.env); return bin === 'icacls' ? '' : JSON.stringify(aclBoa()); } });
  assert.equal(envs[1].PSModulePath, undefined, 'o powershell.exe nasce sem o PSModulePath herdado do PowerShell 7');
  assert.ok(!chamadas[1][1].join(' ').includes('koema-assinaturas-usuario'));
  assert.throws(() => A.protegerPastaWindows('C:\\x', { ambiente: {}, executar: () => '' }), /usuário do Windows/);
  assert.throws(() => A.protegerPastaWindows('C:\\x', { ambiente: WIN, executar: () => { throw new Error('icacls falhou'); } }), /icacls falhou/);
});

test('win32: pasta pré-criada por outro usuário, com ACE alheia ou herança aberta é recusada', () => {
  assert.doesNotThrow(() => A.conferirAclWindows(aclBoa()));
  assert.doesNotThrow(() => A.conferirAclWindows(aclBoa({ dono: 'S-1-5-32-544', regras: { sid: EU, tipo: 'Allow' } })), 'Administradores como dono e regra única (objeto) passam');
  assert.throws(() => A.conferirAclWindows(aclBoa({ dono: OUTRO })), /dono é outro usuário/);
  assert.throws(() => A.conferirAclWindows(aclBoa({ regras: [{ sid: EU, tipo: 'Allow' }, { sid: 'S-1-5-11', tipo: 'Allow' }] })), /outro usuário/);
  assert.throws(() => A.conferirAclWindows(aclBoa({ protegida: false })), /herança/);
  assert.throws(() => A.conferirAclWindows(aclBoa({ regras: [] })), /não tem acesso/);
  assert.throws(() => A.conferirAclWindows(null), /ilegível/);
  assert.doesNotThrow(() => A.conferirAclWindows(aclBoa({ regras: [{ sid: EU, tipo: 'Allow' }, { sid: OUTRO, tipo: 'Deny' }] })), 'regra de negação para outro não abre a pasta');
});

test('win32: criarAssinaturas protege a pasta uma vez antes de rodar o subcomando de estado', async () => {
  const fs = await import('node:fs'), os = await import('node:os');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'kwin-base-'));
  let protecoes = 0, cwdVisto = null;
  const a = A.criarAssinaturas({
    plataforma: 'win32', base, home: path.join(os.tmpdir(), 'kwin-casa-inexistente'),
    lancadores: [{ id: 'claude', nome: 'Claude', bin: 'claude' }], instalado: () => true,
    protegerPasta: () => { protecoes += 1; },
    executarEstado: (bin, args, op, cb) => { cwdVisto = op.cwd; cb(null, '{"loggedIn":true}', ''); },
  });
  await a.catalogo(); await a.catalogo({ conversa: 'outra' });
  assert.equal(protecoes, 1);
  assert.equal(cwdVisto, fs.realpathSync(base));
  fs.rmSync(base, { recursive: true, force: true });
});

test('win32: raiz do disco trancada cai na reserva em ProgramData (fora da home), com a ACL protegida do mesmo jeito', async () => {
  assert.equal(A.basePadraoAssinaturas({ plataforma: 'win32', ambiente: { ...WIN, ProgramData: 'C:\\ProgramData' }, reserva: true }), 'C:\\ProgramData\\koema-assinaturas-usuario');
  assert.equal(A.basePadraoAssinaturas({ plataforma: 'linux', ambiente: {}, reserva: true }), null);
  const fs = await import('node:fs'), os = await import('node:os');
  const raizTrancada = fs.mkdtempSync(path.join(os.tmpdir(), 'kwin-trancada-')), reserva = fs.mkdtempSync(path.join(os.tmpdir(), 'kwin-reserva-'));
  fs.chmodSync(raizTrancada, 0o500);
  const protegidas = [];
  const a = A.criarAssinaturas({
    plataforma: 'win32', base: path.join(raizTrancada, 'koema-assinaturas-usuario'), baseReserva: path.join(reserva, 'koema-assinaturas-usuario'),
    home: path.join(os.tmpdir(), 'kwin-casa-inexistente'), lancadores: [{ id: 'claude', nome: 'Claude', bin: 'claude' }], instalado: () => true,
    protegerPasta: (b) => protegidas.push(b), executarEstado: (bin, args, op, cb) => cb(null, '{"loggedIn":true}', ''),
  });
  try {
    await a.catalogo();
    assert.deepEqual(protegidas, [path.join(reserva, 'koema-assinaturas-usuario')]);
  } finally { fs.chmodSync(raizTrancada, 0o700); fs.rmSync(raizTrancada, { recursive: true, force: true }); fs.rmSync(reserva, { recursive: true, force: true }); }
});
