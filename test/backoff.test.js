import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeDelay, schedule } from '../src/backoff.js';

const noJitter = { jitter: 'none' };

test('exponential growth with no jitter', () => {
  assert.equal(computeDelay(1, { baseMs: 500, factor: 2, ...noJitter }), 500);
  assert.equal(computeDelay(2, { baseMs: 500, factor: 2, ...noJitter }), 1000);
  assert.equal(computeDelay(3, { baseMs: 500, factor: 2, ...noJitter }), 2000);
  assert.equal(computeDelay(4, { baseMs: 500, factor: 2, ...noJitter }), 4000);
});

test('caps at maxMs', () => {
  assert.equal(computeDelay(10, { baseMs: 1000, factor: 2, maxMs: 5000, ...noJitter }), 5000);
});

test('retryAfterMs overrides the curve but is clamped to maxMs', () => {
  assert.equal(computeDelay(1, { retryAfterMs: 7000, maxMs: 30000 }), 7000);
  assert.equal(computeDelay(1, { retryAfterMs: 99000, maxMs: 30000 }), 30000);
});

test('full jitter stays within [0, capped] using deterministic rng', () => {
  const d0 = computeDelay(3, { baseMs: 500, factor: 2, jitter: 'full', rng: () => 0 });
  const d1 = computeDelay(3, { baseMs: 500, factor: 2, jitter: 'full', rng: () => 1 });
  assert.equal(d0, 0);
  assert.equal(d1, 2000);
});

test('equal jitter stays within [capped/2, capped]', () => {
  const lo = computeDelay(3, { baseMs: 500, factor: 2, jitter: 'equal', rng: () => 0 });
  const hi = computeDelay(3, { baseMs: 500, factor: 2, jitter: 'equal', rng: () => 1 });
  assert.equal(lo, 1000); // 2000/2
  assert.equal(hi, 2000); // 2000/2 + 2000/2
});

test('attempt is clamped to at least 1', () => {
  assert.equal(computeDelay(0, { baseMs: 500, ...noJitter }), 500);
  assert.equal(computeDelay(-5, { baseMs: 500, ...noJitter }), 500);
});

test('schedule returns one delay per attempt', () => {
  const s = schedule(4, { baseMs: 100, factor: 2, ...noJitter });
  assert.deepEqual(s, [100, 200, 400, 800]);
});

test('delays are always non-negative integers', () => {
  for (let a = 1; a <= 8; a++) {
    const d = computeDelay(a, { rng: () => 0.42 });
    assert.ok(Number.isInteger(d) && d >= 0);
  }
});
