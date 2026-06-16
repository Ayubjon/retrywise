import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRetryPolicy, shouldRetry } from '../src/policy.js';

const fixedRng = () => 0.5;

test('retries a 429 with backoff', () => {
  const p = createRetryPolicy({ rng: fixedRng, jitter: 'none', baseMs: 500 });
  const e = p.evaluate({ status: 429 }, 1);
  assert.equal(e.retry, true);
  assert.equal(e.delayMs, 500);
  assert.equal(e.decision.category, 'rate_limit');
});

test('does not retry a 401', () => {
  const e = shouldRetry({ status: 401 }, 1);
  assert.equal(e.retry, false);
  assert.equal(e.delayMs, 0);
  assert.match(e.reason, /not retryable/);
});

test('stops after maxRetries', () => {
  const p = createRetryPolicy({ maxRetries: 3, jitter: 'none' });
  assert.equal(p.evaluate({ status: 500 }, 3).retry, true);
  const over = p.evaluate({ status: 500 }, 4);
  assert.equal(over.retry, false);
  assert.match(over.reason, /exhausted/);
});

test('respects server Retry-After', () => {
  const e = shouldRetry(
    { status: 429, headers: { 'retry-after': '4' } },
    1,
    { jitter: 'none', baseMs: 500 },
  );
  assert.equal(e.delayMs, 4000);
  assert.match(e.reason, /Retry-After/);
});

test('respectRetryAfter:false ignores the header', () => {
  const e = shouldRetry(
    { status: 429, headers: { 'retry-after': '4' } },
    1,
    { jitter: 'none', baseMs: 500, respectRetryAfter: false },
  );
  assert.equal(e.delayMs, 500);
});

test('custom retryOn overrides default retryability', () => {
  // Treat invalid_request as retryable, server_error as not.
  const p = createRetryPolicy({ retryOn: ['invalid_request'], jitter: 'none' });
  assert.equal(p.evaluate({ status: 400 }, 1).retry, true);
  assert.equal(p.evaluate({ status: 500 }, 1).retry, false);
});

test('attempt number is echoed back', () => {
  const e = shouldRetry({ status: 503 }, 2, { jitter: 'none' });
  assert.equal(e.attempt, 2);
});

test('a realistic loop converges to give up on a permanent error', () => {
  const p = createRetryPolicy({ maxRetries: 5, jitter: 'none' });
  let attempt = 1;
  let retries = 0;
  // Permanent error: should never retry.
  while (attempt <= 10) {
    const e = p.evaluate({ status: 400 }, attempt);
    if (!e.retry) break;
    retries++;
    attempt++;
  }
  assert.equal(retries, 0);
});
