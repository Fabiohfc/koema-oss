// Processo filho em memória para os testes ACP portados do Open Design.
// O OD sobe `node fake-vela.mjs` / `node -e <script>` de verdade; a regra da Koema proíbe
// processo real em teste, então o mesmo script roda aqui dentro com um `process` falso:
// stdin/stdout/stderr são PassThrough, `exit()` encerra o "filho" (emite exit/close) e
// `kill()` entrega o sinal aos handlers do script ou termina pelo sinal, como o SO faria.
// shortcut: exit() não interrompe o código síncrono que vem depois da chamada (num processo
// real interromperia); os scripts usados chamam exit() como última instrução do ramo.
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';

let nextPid = 90_000;

export function criarProcessoEmMemoria({ env = {}, argv = [] } = {}) {
  const child = new EventEmitter();
  child.stdin = new PassThrough();
  child.stdout = new PassThrough();
  child.stderr = new PassThrough();
  child.pid = nextPid++;
  child.exitCode = null;
  child.signalCode = null;
  child.killed = false;

  const timers = new Set();
  const signalHandlers = new Map();
  let exited = false;

  const finish = (code, signal) => {
    if (exited) return;
    exited = true;
    for (const handle of timers) {
      clearTimeout(handle);
      clearInterval(handle);
    }
    timers.clear();
    child.exitCode = signal ? null : code;
    child.signalCode = signal ?? null;
    if (!child.stdout.writableEnded) child.stdout.end();
    if (!child.stderr.writableEnded) child.stderr.end();
    setImmediate(() => {
      child.emit('exit', child.exitCode, child.signalCode);
      child.emit('close', child.exitCode, child.signalCode);
    });
  };

  const proc = new EventEmitter();
  Object.assign(proc, {
    argv: [process.execPath, 'fake-child', ...argv],
    env,
    stdin: child.stdin,
    stdout: child.stdout,
    stderr: child.stderr,
    pid: child.pid,
    execPath: process.execPath,
    platform: process.platform,
    cwd: () => process.cwd(),
    exit: (code = 0) => finish(code, null),
  });
  proc.on = (event, handler) => {
    if (/^SIG/.test(event)) {
      const list = signalHandlers.get(event) ?? [];
      list.push(handler);
      signalHandlers.set(event, list);
      return proc;
    }
    return EventEmitter.prototype.on.call(proc, event, handler);
  };

  child.kill = (signal = 'SIGTERM') => {
    if (exited) return false;
    child.killed = true;
    const handlers = signalHandlers.get(signal);
    if (handlers?.length && signal !== 'SIGKILL') {
      for (const handler of handlers) handler(signal);
      return true;
    }
    finish(null, signal);
    return true;
  };

  const relogio = {
    setTimeout: (fn, ms, ...args) => {
      const handle = setTimeout(() => {
        timers.delete(handle);
        if (!exited) fn(...args);
      }, ms);
      timers.add(handle);
      return handle;
    },
    clearTimeout: (handle) => { timers.delete(handle); clearTimeout(handle); },
    setInterval: (fn, ms, ...args) => {
      const handle = setInterval(() => { if (!exited) fn(...args); }, ms);
      timers.add(handle);
      return handle;
    },
    clearInterval: (handle) => { timers.delete(handle); clearInterval(handle); },
  };

  // escritas depois do exit somem, como num processo que já morreu
  for (const stream of [child.stdout, child.stderr]) {
    const write = stream.write.bind(stream);
    stream.write = (chunk, ...rest) => (exited || stream.writableEnded ? false : write(chunk, ...rest));
  }

  return { child, proc, relogio };
}

// Equivalente a `spawn(process.execPath, ['-e', source])`.
export function executarScriptEmMemoria(source, { env = {} } = {}) {
  const { child, proc, relogio } = criarProcessoEmMemoria({ env });
  const run = new Function(
    'process', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval',
    source,
  );
  setImmediate(() => {
    try {
      run(proc, relogio.setTimeout, relogio.clearTimeout, relogio.setInterval, relogio.clearInterval);
    } catch (error) {
      child.stderr.write(`${error?.stack ?? error}\n`);
      proc.exit(1);
    }
  });
  return child;
}

// Equivalente a `spawn(process.execPath, [modulo, ...argv])` para um módulo que exporta run(ctx).
export function executarModuloEmMemoria(run, { env = {}, argv = [] } = {}) {
  const { child, proc, relogio } = criarProcessoEmMemoria({ env, argv });
  setImmediate(() => {
    try {
      run({
        argv: proc.argv,
        stdin: proc.stdin,
        stdout: proc.stdout,
        stderr: proc.stderr,
        env: proc.env,
        exit: proc.exit,
        process: proc,
        ...relogio,
      });
    } catch (error) {
      child.stderr.write(`${error?.stack ?? error}\n`);
      proc.exit(1);
    }
  });
  return child;
}
