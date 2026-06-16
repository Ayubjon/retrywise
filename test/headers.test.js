import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  getHeader,
  parseRetryAfter,
  parseResetDuration,
  retryAfterMsFromHeaders,
} from '../src/headers.js';

test('getHeader is case-insensitive on plain objects', () => {
  const h = { 'Retry-After': '5', 'X-Thing': 'a' };
  assert.equal(getHeader(h, 'retry-after'), '5');
  assert.equal(getHeader(h, 'RETRY-AFTER'), '5');
  assert.equal(getHeader(h, 'missing'), null);
});

test('getHeader supports Headers-like objects with .get', () => {
  const h = new Map([['retry-after', '7']]);
  // Map.get is case-sensitive; wrap to look like fetch Headers
  const headersLike = { get: (k) => h.get(k.toLowerCase()) ?? null };
  assert.equal(getHeader(headersLike, 'Retry-After'), '7');
});

test('parseRetryAfter handles delta-seconds', () => {
  assert.equal(parseRetryAfter('5'), 5000);
  assert.equal(parseRetryAfter('1.5'), 1500);
  assert.equal(parseRetryAfter('0'), 0);
});

test('parseRetryAfter handles HTTP-date', () => {
  const now = Date.parse('2026-01-01T00:00:00Z');
  const future = 'Thu, 01 Jan 2026 00:00:10 GMT';
  assert.equal(parseRetryAfter(future, now), 10000);
});

test('parseRetryAfter returns null on garbage / empty', () => {
  assert.equal(parseRetryAfter('not-a-date'), null);
  assert.equal(parseRetryAfter(''), null);
  assert.equal(parseRetryAfter(null), null);
});

test('parseResetDuration parses compound durations', () => {
  assert.equal(parseResetDuration('1s'), 1000);
  assert.equal(parseResetDuration('750ms'), 750);
  assert.equal(parseResetDuration('2m30s'), 150000);
  assert.equal(parseResetDuration('6m0s'), 360000);
  assert.equal(parseResetDuration('1h'), 3600000);
});

test('parseResetDuration treats a bare number as seconds', () => {
  assert.equal(parseResetDuration('3'), 3000);
});

test('retryAfterMsFromHeaders prefers Retry-After', () => {
  const h = { 'retry-after': '2', 'x-ratelimit-reset-tokens': '60s' };
  assert.equal(retryAfterMsFromHeaders(h), 2000);
});

test('retryAfterMsFromHeaders falls back to OpenAI reset duration', () => {
  const h = { 'x-ratelimit-reset-requests': '1.5s' };
  assert.equal(retryAfterMsFromHeaders(h), 1500);
});

test('retryAfterMsFromHeaders resolves Anthropic absolute timestamp', () => {
  const now = Date.parse('2026-01-01T00:00:00Z');
  const h = { 'anthropic-ratelimit-requests-reset': '2026-01-01T00:00:05Z' };
  assert.equal(retryAfterMsFromHeaders(h, now), 5000);
});

test('retryAfterMsFromHeaders returns null when nothing present', () => {
  assert.equal(retryAfterMsFromHeaders({}), null);
  assert.equal(retryAfterMsFromHeaders(null), null);
});
