import { describe, test } from 'node:test';

// expect estrito no estilo vitest (toEqual rejeita chave extra, expect.any etc.), compartilhado com as outras ondas.
export { expect } from './fixtures/od_vitest_compat.mjs';

export function it(...args) {
  return test(...args);
}

it.each = (cases) => (template, callback) => {
  for (const entry of cases) {
    const values = Array.isArray(entry) ? entry : [entry];
    let title = template;
    values.forEach((value) => {
      title = title.replace(/%s|%d/, String(value));
    });
    title = title.replace(/\$label/g, String(values[0]?.label ?? 'case'));
    test(`${title} [${JSON.stringify(values)}]`, () => callback(...values));
  }
};

const nativeSetTimeout = globalThis.setTimeout;
const flushMicrotasks = () => new Promise((resolve) => setImmediate(resolve));
let realSetTimeout;
let realClearTimeout;
let fakeTasks;
let fakeNow;
let nextFakeId;

export const vi = {
  useFakeTimers() {
    if (fakeTasks) return;
    realSetTimeout = globalThis.setTimeout;
    realClearTimeout = globalThis.clearTimeout;
    fakeTasks = new Map();
    fakeNow = 0;
    nextFakeId = 1;
    globalThis.setTimeout = (callback, delay = 0, ...args) => {
      const task = {
        id: nextFakeId++,
        callback: () => callback(...args),
        at: fakeNow + Number(delay),
        unref() {},
      };
      fakeTasks.set(task.id, task);
      return task;
    };
    globalThis.clearTimeout = (handle) => fakeTasks.delete(handle?.id);
  },
  advanceTimersByTime(duration) {
    const end = fakeNow + duration;
    while (true) {
      const next = [...fakeTasks.values()]
        .filter((task) => task.at <= end)
        .sort((left, right) => left.at - right.at || left.id - right.id)[0];
      if (!next) break;
      fakeTasks.delete(next.id);
      fakeNow = next.at;
      next.callback();
    }
    fakeNow = end;
  },
  // Equivalente a vi.advanceTimersByTimeAsync: drena microtarefas entre timers.
  async advanceTimersByTimeAsync(duration) {
    const end = fakeNow + duration;
    while (true) {
      await flushMicrotasks();
      const next = [...fakeTasks.values()]
        .filter((task) => task.at <= end)
        .sort((left, right) => left.at - right.at || left.id - right.id)[0];
      if (!next) break;
      fakeTasks.delete(next.id);
      fakeNow = next.at;
      next.callback();
    }
    fakeNow = end;
    await flushMicrotasks();
  },
  // Equivalente a vi.waitFor (padrão do vitest: 1000 ms, intervalo 50 ms).
  async waitFor(callback, { timeout = 1000, interval = 50 } = {}) {
    const startedAt = Date.now();
    while (true) {
      try {
        return await callback();
      } catch (error) {
        if (Date.now() - startedAt >= timeout) throw error;
        await new Promise((resolve) => nativeSetTimeout(resolve, interval));
      }
    }
  },
  useRealTimers() {
    if (!fakeTasks) return;
    globalThis.setTimeout = realSetTimeout;
    globalThis.clearTimeout = realClearTimeout;
    fakeTasks = undefined;
  },
};

export { describe };
