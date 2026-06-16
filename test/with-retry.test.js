import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withRetry } from '../src/with-retry.js';

const instantSleep = () => Promise.resolve();

test('returns immediately on success', async () => {
  let calls = 0;
  const result = await withRetry(async () => { calls++; return 'ok'; }, { sleep: instantSleep });
  assert.equal(result, 'ok');
  assert.equal(calls, 1);
});

test('retries transient errors then succeeds', async () => {
  let calls = 0;
  const result = await withRetry(async () => {
    calls++;
    if (calls < 3) throw { status: 503 };
    return 'done';
  }, { sleep: instantSleep, maxRetries: 5 });
  assert.equal(result, 'done');
  assert.equal(calls, 3);
});

test('throws immediately on non-retryable error', async () => {
  let calls = 0;
  await assert.rejects(
    withRetry(async () => { calls++; throw { status: 401 }; }, { sleep: instantSleep }),
    (e) => e.status === 401,
  );
  assert.equal(calls, 1);
});

test('gives up after maxRetries and rethrows the last error', async () => {
  let calls = 0;
  await assert.rejects(
    withRetry(async () => { calls++; throw { status: 500 }; }, { sleep: instantSleep, maxRetries: 2 }),
    (e) => e.status === 500,
  );
  // initial attempt + 2 retries = 3 calls
  assert.equal(calls, 3);
});

test('onRetry callback is invoked with evaluations', async () => {
  const seen = [];
  let calls = 0;
  await withRetry(async () => {
    calls++;
    if (calls < 2) throw { status: 429, headers: { 'retry-after': '1' } };
    return 'ok';
  }, { sleep: instantSleep, onRetry: (e) => seen.push(e) });
  assert.equal(seen.length, 1);
  assert.equal(seen[0].decision.category, 'rate_limit');
  assert.equal(seen[0].delayMs, 1000);
});

test('honors an already-aborted signal', async () => {
  const ac = new AbortController();
  ac.abort(new Error('stop'));
  await assert.rejects(
    withRetry(async () => 'never', { signal: ac.signal, sleep: instantSleep }),
    /stop/,
  );
});
