import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { evaluateRollout } from '../servidor/estudio/critica/ratchet.mjs';

const FROZEN_NOW = () => new Date('2026-05-13T00:00:00Z');

function isoDay(offsetDays) {
  const data = new Date(FROZEN_NOW().getTime() - offsetDays * 24 * 60 * 60 * 1000);
  return data.toISOString().slice(0, 10);
}

function passingRow(date, adapter = 'mock') {
  return { date, adapter, shippedRate: 0.95, cleanParseRate: 0.98, totalRuns: 100 };
}

function failingRow(date, adapter = 'mock') {
  return { date, adapter, shippedRate: 0.30, cleanParseRate: 0.40, totalRuns: 100 };
}

describe('OD137 · evaluateRollout', () => {
  it('promotes M0 -> M1 when every day in the window passes both thresholds', () => {
    const history = Array.from({ length: 14 }, (_, index) => passingRow(isoDay(index)));
    const decision = evaluateRollout({ current: 'M0', history, now: FROZEN_NOW });
    assert.equal(decision.kind, 'promote');
    if (decision.kind === 'promote') {
      assert.equal(decision.from, 'M0');
      assert.equal(decision.to, 'M1');
      assert.equal(decision.evidenceDays, 14);
    }
  });

  it('promotes M2 -> M3 when every day passes', () => {
    const history = Array.from({ length: 14 }, (_, index) => passingRow(isoDay(index)));
    const decision = evaluateRollout({ current: 'M2', history, now: FROZEN_NOW });
    assert.equal(decision.kind, 'promote');
    if (decision.kind === 'promote') {
      assert.equal(decision.to, 'M3');
    }
  });

  it('holds at M3 when already at the ceiling (cannot promote further)', () => {
    const history = Array.from({ length: 14 }, (_, index) => passingRow(isoDay(index)));
    const decision = evaluateRollout({ current: 'M3', history, now: FROZEN_NOW });
    assert.equal(decision.kind, 'hold');
    if (decision.kind === 'hold') {
      assert.equal(decision.current, 'M3');
      assert.match(decision.reason, /already at M3/);
      assert.equal(decision.passingDays, 14);
    }
  });

  it('holds when one day in the window is a near-miss (89% shipped)', () => {
    const history = Array.from({ length: 14 }, (_, index) => passingRow(isoDay(index)));
    history[5] = {
      date: isoDay(5), adapter: 'mock', shippedRate: 0.89,
      cleanParseRate: 0.98, totalRuns: 100,
    };
    const decision = evaluateRollout({ current: 'M1', history, now: FROZEN_NOW });
    assert.equal(decision.kind, 'hold');
    if (decision.kind === 'hold') {
      assert.equal(decision.passingDays, 13);
      assert.equal(decision.observedDays, 14);
      assert.match(decision.reason, /near-miss/);
    }
  });

  it('holds with "insufficient data" when only some window days have rows', () => {
    const history = Array.from({ length: 7 }, (_, index) => passingRow(isoDay(index)));
    const decision = evaluateRollout({ current: 'M1', history, now: FROZEN_NOW });
    assert.equal(decision.kind, 'hold');
    if (decision.kind === 'hold') {
      assert.equal(decision.observedDays, 7);
      assert.equal(decision.passingDays, 7);
      assert.match(decision.reason, /insufficient data/);
    }
  });

  it('demotes M2 -> M1 when any day breaches the demote floor (shipped < 0.45)', () => {
    const history = Array.from({ length: 14 }, (_, index) => passingRow(isoDay(index)));
    history[3] = failingRow(isoDay(3));
    const decision = evaluateRollout({ current: 'M2', history, now: FROZEN_NOW });
    assert.equal(decision.kind, 'demote');
    if (decision.kind === 'demote') {
      assert.equal(decision.from, 'M2');
      assert.equal(decision.to, 'M1');
      assert.match(decision.reason, /fell below 45%/);
    }
  });

  it('cannot demote past M0; holds with a "would-demote" reason instead', () => {
    const history = Array.from({ length: 14 }, (_, index) => passingRow(isoDay(index)));
    history[3] = failingRow(isoDay(3));
    const decision = evaluateRollout({ current: 'M0', history, now: FROZEN_NOW });
    assert.equal(decision.kind, 'hold');
    if (decision.kind === 'hold') {
      assert.equal(decision.current, 'M0');
      assert.match(decision.reason, /already at M0/);
    }
  });

  it('aggregates across adapters per day as a weighted mean', () => {
    const history = [];
    for (let index = 0; index < 14; index += 1) {
      const date = isoDay(index);
      history.push({ date, adapter: 'A', shippedRate: 0.95, cleanParseRate: 0.98, totalRuns: 100 });
      history.push({ date, adapter: 'B', shippedRate: 0.92, cleanParseRate: 0.97, totalRuns: 100 });
    }
    const decision = evaluateRollout({ current: 'M1', history, now: FROZEN_NOW });
    assert.equal(decision.kind, 'promote');
  });

  it('does not double-count rows outside the window', () => {
    const history = Array.from({ length: 14 }, (_, index) => passingRow(isoDay(index)));
    history.push(failingRow(isoDay(14)));
    const decision = evaluateRollout({ current: 'M1', history, now: FROZEN_NOW });
    assert.equal(decision.kind, 'promote');
  });

  it('clean-parse-rate gate fails the day even when shipped clears', () => {
    const history = Array.from({ length: 14 }, (_, index) => ({
      date: isoDay(index), adapter: 'mock', shippedRate: 0.95,
      cleanParseRate: 0.88, totalRuns: 100,
    }));
    const decision = evaluateRollout({ current: 'M1', history, now: FROZEN_NOW });
    assert.equal(decision.kind, 'hold');
    if (decision.kind === 'hold') {
      assert.equal(decision.passingDays, 0);
      assert.match(decision.reason, /near-miss/);
    }
  });

  it('refuses to promote on a zero-windowDays request even with no history (Codex + lefarcen P1)', () => {
    const decision = evaluateRollout({
      current: 'M1', history: [], windowDays: 0, now: FROZEN_NOW,
    });
    assert.equal(decision.kind, 'hold');
    if (decision.kind === 'hold') {
      assert.match(decision.reason, /invalid windowDays/);
      assert.equal(decision.passingDays, 0);
      assert.equal(decision.observedDays, 0);
    }
  });

  it('refuses to evaluate on a negative windowDays', () => {
    const decision = evaluateRollout({
      current: 'M1', history: [], windowDays: -7, now: FROZEN_NOW,
    });
    assert.equal(decision.kind, 'hold');
    if (decision.kind === 'hold') {
      assert.match(decision.reason, /invalid windowDays/);
    }
  });

  it('refuses to evaluate on an out-of-range shippedThreshold', () => {
    const decision = evaluateRollout({
      current: 'M1', history: [], shippedThreshold: 1.5, now: FROZEN_NOW,
    });
    assert.equal(decision.kind, 'hold');
    if (decision.kind === 'hold') {
      assert.match(decision.reason, /invalid shippedThreshold/);
    }
  });

  it('refuses to evaluate on a negative cleanParseThreshold', () => {
    const decision = evaluateRollout({
      current: 'M1', history: [], cleanParseThreshold: -0.1, now: FROZEN_NOW,
    });
    assert.equal(decision.kind, 'hold');
    if (decision.kind === 'hold') {
      assert.match(decision.reason, /invalid cleanParseThreshold/);
    }
  });

  it('refuses NaN on every numeric input (PerishCode follow-up on PR #1499)', () => {
    const windowNaN = evaluateRollout({
      current: 'M1', history: [], windowDays: Number.NaN, now: FROZEN_NOW,
    });
    assert.equal(windowNaN.kind, 'hold');
    if (windowNaN.kind === 'hold') {
      assert.match(windowNaN.reason, /invalid windowDays/);
    }

    const shippedNaN = evaluateRollout({
      current: 'M1', history: [], shippedThreshold: Number.NaN, now: FROZEN_NOW,
    });
    assert.equal(shippedNaN.kind, 'hold');
    if (shippedNaN.kind === 'hold') {
      assert.match(shippedNaN.reason, /invalid shippedThreshold/);
    }

    const cleanNaN = evaluateRollout({
      current: 'M1', history: [], cleanParseThreshold: Number.NaN, now: FROZEN_NOW,
    });
    assert.equal(cleanNaN.kind, 'hold');
    if (cleanNaN.kind === 'hold') {
      assert.match(cleanNaN.reason, /invalid cleanParseThreshold/);
    }
  });
});
