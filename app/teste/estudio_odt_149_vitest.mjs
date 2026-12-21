// OD149 · infraestrutura de teste: os testes do OD usam vitest; aqui o mesmo vocabulário
// (describe/it/expect/vi) roda sobre node:test + node:assert, sem pacote novo.
// Só a infraestrutura muda: casos, entradas e expectativas ficam como no OD.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { registerHooks } from 'node:module';
import { inspect } from 'node:util';
import {
  after as nodeAfterAll,
  afterEach as nodeAfterEach,
  beforeEach as nodeBeforeEach,
  describe as nodeDescribe,
  mock,
  test as nodeTest,
} from 'node:test';

export const describe = nodeDescribe;
export const beforeEach = nodeBeforeEach;
export const afterEach = nodeAfterEach;
export const afterAll = nodeAfterAll;

function formatTitle(template, values) {
  let title = String(template);
  const [first] = values;
  if (first && typeof first === 'object' && !Array.isArray(first)) {
    title = title.replace(/\$([A-Za-z_][\w.]*)/g, (all, key) =>
      key.split('.').reduce((value, part) => value?.[part], first) ?? all);
  }
  for (const value of values) {
    title = title.replace(/%[sdij]/, typeof value === 'string' ? value : inspect(value));
  }
  return title;
}

function makeEach(run) {
  return (cases) => (template, callback) => {
    cases.forEach((entry, index) => {
      const values = Array.isArray(entry) ? entry : [entry];
      run(`${formatTitle(template, values)} [${index}]`, () => callback(...values));
    });
  };
}

function makeIt(run) {
  const it = (title, fn) => run(title, fn);
  it.each = makeEach(run);
  return it;
}

export const it = makeIt(nodeTest);
it.skip = (title, fn) => nodeTest.skip(title, fn);
// vitest it.runIf(cond): fora da plataforma o caso fica pulado com o motivo visível.
it.runIf = (condition) => makeIt(condition
  ? nodeTest
  : (title, fn) => nodeTest.skip(`${title} — motivo: só roda em ${process.platform === 'win32'
    ? 'POSIX' : 'Windows real'} (it.runIf do OD)`, fn));
export const test = it;

function isAsymmetric(value) {
  return Boolean(value) && typeof value.asymmetricMatch === 'function';
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

// toEqual do vitest: recursivo, ignora propriedades undefined, aceita matchers assimétricos.
export function equals(actual, expected) {
  if (isAsymmetric(expected)) return expected.asymmetricMatch(actual);
  if (Object.is(actual, expected)) return true;
  if (actual instanceof Date && expected instanceof Date) return actual.getTime() === expected.getTime();
  if (actual instanceof RegExp && expected instanceof RegExp) return String(actual) === String(expected);
  if (Array.isArray(expected)) {
    return Array.isArray(actual)
      && actual.length === expected.length
      && expected.every((value, index) => equals(actual[index], value));
  }
  if (expected instanceof Map) {
    return actual instanceof Map && actual.size === expected.size
      && [...expected].every(([key, value]) => actual.has(key) && equals(actual.get(key), value));
  }
  if (expected instanceof Set) {
    return actual instanceof Set && actual.size === expected.size
      && [...expected].every((value) => actual.has(value));
  }
  if (isPlainObject(expected)) {
    if (!isPlainObject(actual)) return false;
    const keys = new Set([...Object.keys(actual), ...Object.keys(expected)]);
    for (const key of keys) {
      if (actual[key] === undefined && expected[key] === undefined) continue;
      if (!equals(actual[key], expected[key])) return false;
    }
    return true;
  }
  return false;
}

function matchesObject(actual, expected) {
  if (isAsymmetric(expected)) return expected.asymmetricMatch(actual);
  if (Array.isArray(expected)) {
    return Array.isArray(actual)
      && actual.length === expected.length
      && expected.every((value, index) => matchesObject(actual[index], value));
  }
  if (isPlainObject(expected)) {
    return actual !== null && typeof actual === 'object'
      && Object.keys(expected).every((key) => key in Object(actual)
        && matchesObject(actual[key], expected[key]));
  }
  return equals(actual, expected);
}

function show(value) {
  return inspect(value, { depth: 8, breakLength: 120 });
}

function readPath(value, keyPath) {
  const parts = Array.isArray(keyPath) ? keyPath : [keyPath];
  let current = value;
  for (const part of parts) {
    if (current === null || current === undefined || !(part in Object(current))) {
      return { found: false };
    }
    current = current[part];
  }
  return { found: true, value: current };
}

function makeMatchers(actual, negate) {
  const check = (pass, message) => {
    if (negate ? pass : !pass) {
      throw new assert.AssertionError({
        message: `${negate ? 'not ' : ''}${message}`,
        actual,
        stackStartFn: check,
      });
    }
  };
  return {
    toBe: (expected) => check(Object.is(actual, expected),
      `expected ${show(actual)} to be ${show(expected)}`),
    toEqual: (expected) => check(equals(actual, expected),
      `expected ${show(actual)} to equal ${show(expected)}`),
    toStrictEqual: (expected) => check(equals(actual, expected),
      `expected ${show(actual)} to strictly equal ${show(expected)}`),
    toMatchObject: (expected) => check(matchesObject(actual, expected),
      `expected ${show(actual)} to match object ${show(expected)}`),
    toContain: (expected) => check(
      typeof actual === 'string' ? actual.includes(expected) : Boolean(actual?.includes?.(expected)),
      `expected ${show(actual)} to contain ${show(expected)}`),
    toContainEqual: (expected) => check(
      Array.isArray(actual) && actual.some((entry) => equals(entry, expected)),
      `expected ${show(actual)} to contain equal ${show(expected)}`),
    toBeDefined: () => check(actual !== undefined, 'expected value to be defined'),
    toBeUndefined: () => check(actual === undefined, `expected ${show(actual)} to be undefined`),
    toBeNull: () => check(actual === null, `expected ${show(actual)} to be null`),
    toBeTruthy: () => check(Boolean(actual), `expected ${show(actual)} to be truthy`),
    toBeFalsy: () => check(!actual, `expected ${show(actual)} to be falsy`),
    toMatch: (expected) => check(
      expected instanceof RegExp ? expected.test(actual) : String(actual).includes(expected),
      `expected ${show(actual)} to match ${show(expected)}`),
    toBeGreaterThan: (value) => check(actual > value, `expected ${show(actual)} > ${value}`),
    toBeGreaterThanOrEqual: (value) => check(actual >= value, `expected ${show(actual)} >= ${value}`),
    toBeLessThan: (value) => check(actual < value, `expected ${show(actual)} < ${value}`),
    toBeLessThanOrEqual: (value) => check(actual <= value, `expected ${show(actual)} <= ${value}`),
    toHaveLength: (length) => check(actual?.length === length,
      `expected ${show(actual)} to have length ${length}`),
    toHaveProperty: (...args) => {
      const result = readPath(actual, args[0]);
      const pass = args.length > 1 ? result.found && equals(result.value, args[1]) : result.found;
      check(pass, `expected ${show(actual)} to have property ${show(args[0])}`);
    },
    toThrow: (expected) => {
      let thrown;
      try {
        actual();
      } catch (error) {
        thrown = error;
      }
      let pass = thrown !== undefined;
      const message = String(thrown?.message ?? thrown);
      if (pass && expected instanceof RegExp) pass = expected.test(message);
      else if (pass && typeof expected === 'string') pass = message.includes(expected);
      check(pass, `expected function to throw ${show(expected)}, got ${show(thrown)}`);
    },
    toHaveBeenCalledWith: (...expected) => check(
      actual.mock.calls.some((call) => equals(call, expected)),
      `expected mock to have been called with ${show(expected)}; calls ${show(actual.mock.calls)}`),
    toHaveBeenCalled: () => check(actual.mock.calls.length > 0, 'expected mock to have been called'),
    toHaveBeenCalledTimes: (count) => check(actual.mock.calls.length === count,
      `expected ${count} calls, got ${actual.mock.calls.length}`),
  };
}

function settle(promise, negate, expectRejection) {
  const handler = {};
  for (const name of Object.keys(makeMatchers(undefined, false))) {
    handler[name] = async (...args) => {
      let value;
      try {
        const resolved = await promise;
        if (expectRejection) throw new assert.AssertionError({ message: 'expected promise to reject' });
        value = resolved;
      } catch (error) {
        if (!expectRejection || error instanceof assert.AssertionError) throw error;
        value = error;
      }
      return makeMatchers(value, negate)[name](...args);
    };
  }
  return handler;
}

export function expect(actual) {
  const matchers = makeMatchers(actual, false);
  matchers.not = makeMatchers(actual, true);
  Object.defineProperty(matchers, 'resolves', { get: () => settle(actual, false, false) });
  Object.defineProperty(matchers, 'rejects', { get: () => settle(actual, false, true) });
  return matchers;
}

expect.objectContaining = (expected) => ({
  asymmetricMatch: (actual) => actual !== null && typeof actual === 'object'
    && Object.keys(expected).every((key) => equals(actual[key], expected[key])),
  [inspect.custom]: () => `objectContaining(${show(expected)})`,
});
expect.arrayContaining = (expected) => ({
  asymmetricMatch: (actual) => Array.isArray(actual)
    && expected.every((value) => actual.some((entry) => equals(entry, value))),
  [inspect.custom]: () => `arrayContaining(${show(expected)})`,
});
expect.stringContaining = (expected) => ({
  asymmetricMatch: (actual) => typeof actual === 'string' && actual.includes(expected),
  [inspect.custom]: () => `stringContaining(${show(expected)})`,
});
expect.any = (constructor) => ({
  asymmetricMatch: (actual) => (constructor === String ? typeof actual === 'string'
    : constructor === Number ? typeof actual === 'number'
      : constructor === Boolean ? typeof actual === 'boolean'
        : constructor === Function ? typeof actual === 'function'
          : actual instanceof constructor),
  [inspect.custom]: () => `any(${constructor.name})`,
});

function fn(initial) {
  let implementation = initial;
  const queue = [];
  const spy = (...args) => {
    spy.mock.calls.push(args);
    const next = queue.length ? queue.shift() : implementation;
    return next ? next(...args) : undefined;
  };
  spy.mock = { calls: [] };
  spy.mockImplementation = (next) => { implementation = next; return spy; };
  spy.mockImplementationOnce = (next) => { queue.push(next); return spy; };
  spy.mockReturnValue = (value) => spy.mockImplementation(() => value);
  spy.mockResolvedValue = (value) => spy.mockImplementation(() => Promise.resolve(value));
  spy.mockRejectedValue = (value) => spy.mockImplementation(() => Promise.reject(value));
  spy.mockResolvedValueOnce = (value) => spy.mockImplementationOnce(() => Promise.resolve(value));
  spy.mockRejectedValueOnce = (value) => spy.mockImplementationOnce(() => Promise.reject(value));
  spy.mockReset = () => {
    implementation = undefined;
    queue.length = 0;
    spy.mock.calls = [];
    return spy;
  };
  spy.mockClear = () => { spy.mock.calls = []; return spy; };
  spy.getMockImplementation = () => implementation;
  return spy;
}

// vi.mock: o node não tem mock de módulo sem flag experimental; um gancho de resolução
// (module.registerHooks) troca o módulo pelo objeto que a fábrica do teste devolve.
// O teste chama `await vi.mock(new URL(spec, import.meta.url).href, fábrica)` antes de
// importar (dinamicamente) quem consome o módulo — o vitest faz o mesmo içando o vi.mock.
const moduleMocks = new Map();
const ORIGINAL_MARK = 'od149-original';
let hooksRegistered = false;

function registerMockHooks() {
  if (hooksRegistered) return;
  hooksRegistered = true;
  registerHooks({
    resolve(specifier, context, nextResolve) {
      const resolved = nextResolve(specifier, context);
      const [base, query = ''] = resolved.url.split('?');
      if (!moduleMocks.has(base) || query.includes(ORIGINAL_MARK)) return resolved;
      return { url: moduleMocks.get(base), shortCircuit: true };
    },
  });
}

async function mockModule(url, factory) {
  registerMockHooks();
  const importOriginal = () => import(`${url}?${ORIGINAL_MARK}`);
  const exports = await factory(importOriginal);
  globalThis.__od149ModuleMocks ??= new Map();
  globalThis.__od149ModuleMocks.set(url, exports);
  const names = Object.keys(exports).filter((name) => /^[A-Za-z_$][\w$]*$/.test(name));
  const source = [
    `const m = globalThis.__od149ModuleMocks.get(${JSON.stringify(url)});`,
    ...names.map((name) => `export const ${name} = m[${JSON.stringify(name)}];`),
  ].join('\n');
  moduleMocks.set(url, `data:text/javascript,${encodeURIComponent(source)}`);
}

// Ambiente hermético: o OD roda estes testes num CI sem CLIs instaladas; esta máquina tem
// claude/codex/opencode/... em ~/.local/bin e /usr/local/bin. Sem isto a detecção acharia e
// executaria os binários reais. HOME e OD_AGENT_HOME viram uma pasta vazia — OD_AGENT_HOME é o
// isolamento do próprio OD (executables.ts:83: tira /usr/local e Homebrew da busca) — e o PATH
// perde as pastas da casa real e /usr/local/bin. Os testes só veem os binários falsos que criam.
const realHome = process.env.HOME || '';
const hermeticHome = mkdtempSync(path.join(tmpdir(), 'od149-home-'));
process.env.HOME = hermeticHome;
process.env.OD_AGENT_HOME = hermeticHome;
process.env.PATH = (process.env.PATH || '').split(path.delimiter)
  .filter((entry) => entry && !(realHome && entry.startsWith(realHome)))
  .filter((entry) => !['/usr/local/bin', '/opt/homebrew/bin'].includes(entry))
  .join(path.delimiter);
process.on('exit', () => rmSync(hermeticHome, { recursive: true, force: true }));

const stubbedEnv = new Map();
let fakeDate = false;

export const vi = {
  fn,
  // vi.resetModules: o ESM do node não descarta módulos; o teste reimporta com
  // `?geracao=${vi.moduleGeneration}` para reavaliar o módulo (infraestrutura).
  moduleGeneration: 0,
  resetModules: () => { vi.moduleGeneration += 1; },
  mocked: (value) => value,
  mock: mockModule,
  importActual: (url) => import(`${url}?${ORIGINAL_MARK}`),
  // vi.useFakeTimers({ toFake: ['Date'] }) → relógio falso do node:test só para Date.
  useFakeTimers: () => {
    if (fakeDate) return;
    mock.timers.enable({ apis: ['Date'], now: Date.now() });
    fakeDate = true;
  },
  setSystemTime: (value) => mock.timers.setTime(value instanceof Date ? value.getTime() : Number(value)),
  useRealTimers: () => {
    if (!fakeDate) return;
    mock.timers.reset();
    fakeDate = false;
  },
  stubEnv: (name, value) => {
    if (!stubbedEnv.has(name)) stubbedEnv.set(name, process.env[name]);
    process.env[name] = value;
  },
  unstubAllEnvs: () => {
    for (const [name, value] of stubbedEnv) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    stubbedEnv.clear();
  },
};
