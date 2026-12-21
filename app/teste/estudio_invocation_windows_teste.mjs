// Sondas de motor no Windows: `.cmd` (CLI instalado pelo npm) vai por cmd.exe com aspas e %VAR% neutralizados.
import test from 'node:test'; import assert from 'node:assert/strict';
import { execAgentFile } from '../servidor/estudio/runtimes/invocation.mjs';

const comoWindows = (t) => {
  const original = Object.getOwnPropertyDescriptor(process, 'platform');
  Object.defineProperty(process, 'platform', { value: 'win32' });
  t.after(() => Object.defineProperty(process, 'platform', original));
};
const capturar = (command, args, env) => new Promise((resolve) => {
  execAgentFile(command, args, { env }, (cmd, argv, opts, cb) => { resolve({ cmd, argv, opts }); cb(null, '', ''); });
});

test('win32: codex.cmd vira cmd.exe /d /s /c com argumentos literais', async (t) => {
  comoWindows(t);
  const r = await capturar('C:\\Users\\Ana Paula\\npm\\codex.cmd', ['--version', '100%OK', 'a "b"'], { ComSpec: 'C:\\Windows\\cmd.exe' });
  assert.equal(r.cmd, 'C:\\Windows\\cmd.exe');
  assert.deepEqual(r.argv, ['/d', '/s', '/c', '""C:\\Users\\Ana Paula\\npm\\codex.cmd" --version "100"^%"OK" "a ""b""""']);
  assert.equal(r.opts.windowsVerbatimArguments, true);
  assert.equal(r.opts.killSignal, 'SIGKILL');
});

test('win32: .exe e outras plataformas passam direto', async (t) => {
  const direto = await capturar('/usr/bin/codex', ['--version'], {});
  assert.deepEqual([direto.cmd, direto.argv, direto.opts.windowsVerbatimArguments], ['/usr/bin/codex', ['--version'], undefined]);
  comoWindows(t);
  const exe = await capturar('C:\\bin\\codex.exe', ['--version'], {});
  assert.deepEqual([exe.cmd, exe.argv], ['C:\\bin\\codex.exe', ['--version']]);
});
