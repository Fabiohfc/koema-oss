// Tradução de infraestrutura para os testes portados do Open Design: o subconjunto de
// `expect` e `vi` (vitest) que esses testes usam, em cima de node:assert e de um relógio falso.
// Não muda entradas nem expectativas dos casos; só dá a eles o mesmo vocabulário.
import assert from 'node:assert/strict';
import { isDeepStrictEqual, inspect } from 'node:util';
import { after as nodeAfter, test as nodeTest } from 'node:test';

const ASYM = Symbol('asymmetric');

function asymmetric(name, match) {
  return { [ASYM]: true, match, toString: () => name, [inspect.custom]: () => name };
}

function isPlain(value) {
  return value !== null && typeof value === 'object';
}

// Igualdade no estilo vitest: toEqual ignora chaves com undefined; subset = toMatchObject.
function equals(actual, expected, subset = false) {
  if (isPlain(expected) && expected[ASYM]) return expected.match(actual);
  if (Object.is(actual, expected)) return true;
  if (expected instanceof RegExp || actual instanceof RegExp) return String(actual) === String(expected);
  if (expected instanceof Date || actual instanceof Date) {
    return actual instanceof Date && expected instanceof Date && actual.getTime() === expected.getTime();
  }
  if (!isPlain(actual) || !isPlain(expected)) return false;
  if (Array.isArray(expected) !== Array.isArray(actual)) return false;
  if (Array.isArray(expected)) {
    if (actual.length !== expected.length) return false;
    return expected.every((item, index) => equals(actual[index], item, subset));
  }
  if (expected instanceof Map || expected instanceof Set) return isDeepStrictEqual(actual, expected);
  const keys = Object.keys(expected).filter((key) => subset || expected[key] !== undefined);
  for (const key of keys) {
    if (subset && !(key in actual)) return false;
    if (!equals(actual[key], expected[key], subset)) return false;
  }
  if (!subset) {
    const extra = Object.keys(actual).filter((key) => actual[key] !== undefined && !(key in expected));
    if (extra.length) return false;
    const missing = keys.filter((key) => !(key in actual) && expected[key] !== undefined);
    if (missing.length) return false;
  }
  return true;
}

function fail(message, actual, expected) {
  throw new assert.AssertionError({ message, actual, expected });
}

function makeMatchers(actual, negate) {
  const check = (ok, message, expected) => {
    if (negate ? ok : !ok) fail(`${negate ? 'not ' : ''}${message}`, actual, expected);
  };
  const show = (value) => inspect(value, { depth: 6, breakLength: 120 });
  return {
    toBe: (expected) => check(Object.is(actual, expected), `expected ${show(actual)} to be ${show(expected)}`, expected),
    toEqual: (expected) => check(equals(actual, expected), `expected ${show(actual)} to equal ${show(expected)}`, expected),
    toStrictEqual: (expected) => check(isDeepStrictEqual(actual, expected), 'expected strict equality', expected),
    toMatchObject: (expected) => check(equals(actual, expected, true), `expected ${show(actual)} to match ${show(expected)}`, expected),
    toContain: (item) => check(
      typeof actual === 'string' ? actual.includes(item) : Array.from(actual ?? []).includes(item),
      `expected ${show(actual)} to contain ${show(item)}`,
      item,
    ),
    toContainEqual: (item) => check(
      Array.from(actual ?? []).some((entry) => equals(entry, item)),
      `expected ${show(actual)} to contain equal ${show(item)}`,
      item,
    ),
    toHaveLength: (length) => check(actual?.length === length, `expected length ${actual?.length} to be ${length}`, length),
    toMatch: (pattern) => check(
      typeof pattern === 'string' ? String(actual).includes(pattern) : pattern.test(String(actual)),
      `expected ${show(actual)} to match ${pattern}`,
      pattern,
    ),
    toBeGreaterThan: (n) => check(actual > n, `expected ${actual} > ${n}`, n),
    toBeGreaterThanOrEqual: (n) => check(actual >= n, `expected ${actual} >= ${n}`, n),
    toBeLessThan: (n) => check(actual < n, `expected ${actual} < ${n}`, n),
    toBeLessThanOrEqual: (n) => check(actual <= n, `expected ${actual} <= ${n}`, n),
    toBeTruthy: () => check(Boolean(actual), `expected ${show(actual)} to be truthy`),
    toBeFalsy: () => check(!actual, `expected ${show(actual)} to be falsy`),
    toBeUndefined: () => check(actual === undefined, `expected ${show(actual)} to be undefined`),
    toBeDefined: () => check(actual !== undefined, 'expected value to be defined'),
    toBeNull: () => check(actual === null, `expected ${show(actual)} to be null`),
    toBeTypeOf: (type) => check(typeof actual === type, `expected typeof ${typeof actual} to be ${type}`, type),
    toBeInstanceOf: (ctor) => check(actual instanceof ctor, `expected instance of ${ctor?.name}`),
    toHaveProperty: (key, ...rest) => {
      const value = rest[0];
      const pathParts = Array.isArray(key) ? key : String(key).split('.');
      let cursor = actual;
      let found = true;
      for (const part of pathParts) {
        if (cursor != null && Object.prototype.hasOwnProperty.call(Object(cursor), part)) cursor = cursor[part];
        else { found = false; break; }
      }
      const ok = found && (rest.length === 0 || equals(cursor, value));
      check(ok, `expected ${show(actual)} to have property ${String(key)}`);
    },
    toThrow: (expected) => {
      let threw = false;
      let error;
      try { actual(); } catch (caught) { threw = true; error = caught; }
      check(threw && matchesError(error, expected), `expected function to throw ${expected ?? ''}`);
    },
  };
}

function matchesError(error, expected) {
  if (expected === undefined) return true;
  const message = error instanceof Error ? error.message : String(error);
  if (typeof expected === 'string') return message.includes(expected);
  if (expected instanceof RegExp) return expected.test(message);
  if (typeof expected === 'function') return error instanceof expected;
  return equals(error, expected, true);
}

export function expect(actual) {
  const matchers = makeMatchers(actual, false);
  matchers.not = makeMatchers(actual, true);
  matchers.rejects = {
    toThrow: async (expected) => {
      let threw = false;
      let error;
      try { await actual; } catch (caught) { threw = true; error = caught; }
      if (!threw || !matchesError(error, expected)) fail(`expected promise to reject with ${expected ?? ''}`, error, expected);
    },
  };
  matchers.resolves = new Proxy({}, {
    get: (_target, name) => async (...args) => makeMatchers(await actual, false)[name](...args),
  });
  return matchers;
}

expect.any = (ctor) => asymmetric(`Any<${ctor?.name}>`, (value) => {
  if (ctor === String) return typeof value === 'string' || value instanceof String;
  if (ctor === Number) return typeof value === 'number' || value instanceof Number;
  if (ctor === Boolean) return typeof value === 'boolean' || value instanceof Boolean;
  if (ctor === Function) return typeof value === 'function';
  if (ctor === Object) return value !== null && typeof value === 'object';
  return value instanceof ctor;
});
expect.objectContaining = (expected) => asymmetric(
  `ObjectContaining(${inspect(expected)})`,
  (value) => isPlain(value) && equals(value, expected, true),
);
expect.arrayContaining = (expected) => asymmetric(
  `ArrayContaining(${inspect(expected)})`,
  (value) => Array.isArray(value) && expected.every((item) => value.some((entry) => equals(entry, item))),
);
expect.stringContaining = (text) => asymmetric(`StringContaining(${text})`, (value) => String(value).includes(text));
expect.stringMatching = (re) => asymmetric(`StringMatching(${re})`, (value) => new RegExp(re).test(String(value)));

// ---------- relógio falso (equivalente a vi.useFakeTimers do vitest) ----------
const real = {
  setTimeout: globalThis.setTimeout,
  clearTimeout: globalThis.clearTimeout,
  setInterval: globalThis.setInterval,
  clearInterval: globalThis.clearInterval,
  setImmediate: globalThis.setImmediate,
  clearImmediate: globalThis.clearImmediate,
  Date: globalThis.Date,
};
let fake = null;

// O vitest derruba o worker ao fim do arquivo; o node:test espera o event loop esvaziar.
// Sessões ACP que um caso deixa abertas mantêm o watchdog de estágio (timer real) vivo,
// então registramos os timers reais criados durante os testes e os limpamos no fim do arquivo.
const realPending = new Set();
globalThis.setTimeout = function trackedSetTimeout(fn, delay, ...args) {
  const handle = real.setTimeout(function tracked(...inner) {
    realPending.delete(handle);
    return fn(...inner);
  }, delay, ...args);
  realPending.add(handle);
  return handle;
};
globalThis.setInterval = function trackedSetInterval(fn, delay, ...args) {
  const handle = real.setInterval(fn, delay, ...args);
  realPending.add(handle);
  return handle;
};
globalThis.clearTimeout = (handle) => { realPending.delete(handle); real.clearTimeout(handle); };
globalThis.clearInterval = (handle) => { realPending.delete(handle); real.clearInterval(handle); };
const tracked = {
  setTimeout: globalThis.setTimeout,
  setInterval: globalThis.setInterval,
  clearTimeout: globalThis.clearTimeout,
  clearInterval: globalThis.clearInterval,
};
nodeAfter(() => {
  for (const handle of realPending) {
    real.clearTimeout(handle);
    real.clearInterval(handle);
  }
  realPending.clear();
});

function installFake() {
  const clock = { now: real.Date.now(), timers: new Map(), seq: 1 };
  const add = (fn, delay, args, interval) => {
    const id = clock.seq++;
    const ms = Math.max(0, Number(delay) || 0);
    clock.timers.set(id, { id, fn, args, at: clock.now + ms, interval: interval ? Math.max(1, ms) : 0 });
    return { id, ref() { return this; }, unref() { return this; }, hasRef: () => true, [Symbol.toPrimitive]: () => id };
  };
  const clear = (handle) => {
    if (handle == null) return;
    clock.timers.delete(typeof handle === 'object' ? handle.id : Number(handle));
  };
  globalThis.setTimeout = (fn, delay, ...args) => add(fn, delay, args, false);
  globalThis.setInterval = (fn, delay, ...args) => add(fn, delay, args, true);
  globalThis.setImmediate = (fn, ...args) => add(fn, 0, args, false);
  globalThis.clearTimeout = clear;
  globalThis.clearInterval = clear;
  globalThis.clearImmediate = clear;
  const RealDate = real.Date;
  class FakeDate extends RealDate {
    constructor(...args) {
      if (args.length === 0) super(clock.now);
      else super(...args);
    }
    static now() { return clock.now; }
  }
  globalThis.Date = FakeDate;
  fake = clock;
}

function uninstallFake() {
  Object.assign(globalThis, real, tracked);
  fake = null;
}

async function flushMicrotasks() {
  // deixa promessas, process.nextTick e I/O em memória (PassThrough) andarem entre timers
  for (let i = 0; i < 5; i++) await new Promise((resolve) => real.setImmediate(resolve));
}

function nextDue(limit) {
  let best = null;
  for (const timer of fake.timers.values()) {
    if (timer.at <= limit && (!best || timer.at < best.at || (timer.at === best.at && timer.id < best.id))) best = timer;
  }
  return best;
}

export const vi = {
  fn(impl) {
    const calls = [];
    let implementation = impl;
    const mock = function mockFn(...args) {
      calls.push(args);
      return implementation ? implementation.apply(this, args) : undefined;
    };
    mock.mock = { calls };
    mock.mockImplementation = (next) => { implementation = next; return mock; };
    mock.mockReturnValue = (value) => { implementation = () => value; return mock; };
    mock.mockResolvedValue = (value) => { implementation = async () => value; return mock; };
    return mock;
  },
  useFakeTimers() {
    if (!fake) installFake();
    return vi;
  },
  useRealTimers() {
    if (fake) uninstallFake();
    return vi;
  },
  setSystemTime(value) {
    if (!fake) throw new Error('setSystemTime requires fake timers');
    fake.now = value instanceof real.Date ? value.getTime() : Number(value);
  },
  async advanceTimersByTimeAsync(ms) {
    if (!fake) throw new Error('advanceTimersByTimeAsync requires fake timers');
    const clock = fake;
    const limit = clock.now + ms;
    await flushMicrotasks();
    for (;;) {
      const timer = nextDue(limit);
      if (!timer) break;
      clock.now = Math.max(clock.now, timer.at);
      if (timer.interval) timer.at += timer.interval;
      else clock.timers.delete(timer.id);
      timer.fn(...timer.args);
      await flushMicrotasks();
    }
    clock.now = limit;
    await flushMicrotasks();
  },
  async runAllTimersAsync() {
    for (let guard = 0; fake && fake.timers.size && guard < 10_000; guard++) {
      const timer = nextDue(Infinity);
      await vi.advanceTimersByTimeAsync(Math.max(0, timer.at - fake.now));
    }
  },
  getTimerCount: () => (fake ? fake.timers.size : 0),
};

// Ganchos estilo vitest em cima de node:test (vitest aceita timeout como 3º argumento).
export { afterEach, beforeEach, describe } from 'node:test';

function vitestStyle(runner) {
  const wrapped = (name, fn, options) => {
    const opts = typeof options === 'number' ? { timeout: options } : (options ?? {});
    return runner(name, opts, fn);
  };
  wrapped.skip = (name, fn) => runner.skip(name, fn);
  wrapped.each = (rows) => (name, fn, options) => {
    for (const row of rows) {
      const args = Array.isArray(row) ? row : [row];
      let i = 0;
      const title = String(name).replace(/%[sdjo]/g, () => String(args[i++]))
        .replace(/\$(\w+)/g, (m, key) => (row && typeof row === 'object' && key in row ? String(row[key]) : m));
      wrapped(title, () => fn(...args), options);
    }
  };
  return wrapped;
}
export const test = vitestStyle(nodeTest);
export const it = test;
