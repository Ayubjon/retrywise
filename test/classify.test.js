import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classify } from '../src/classify.js';

test('classifies a bare status code', () => {
  const d = classify(429);
  assert.equal(d.category, 'rate_limit');
  assert.equal(d.retryable, true);
  assert.equal(d.status, 429);
});

test('OpenAI-style rate limit error with reset header', () => {
  const err = {
    status: 429,
    error: { type: 'rate_limit_exceeded', message: 'Rate limit reached' },
    headers: { 'x-ratelimit-reset-requests': '2s' },
  };
  const d = classify(err);
  assert.equal(d.provider, 'openai');
  assert.equal(d.category, 'rate_limit');
  assert.equal(d.retryable, true);
  assert.equal(d.retryAfterMs, 2000);
});

test('Anthropic overloaded error is retryable', () => {
  const err = {
    status: 529,
    error: { type: 'overloaded_error', message: 'Anthropic API is overloaded' },
  };
  const d = classify(err);
  assert.equal(d.provider, 'anthropic');
  assert.equal(d.category, 'overloaded');
  assert.equal(d.retryable, true);
});

test('context length exceeded is detected and not retryable', () => {
  const err = {
    status: 400,
    error: { type: 'invalid_request_error', code: 'context_length_exceeded',
             message: "This model's maximum context length is 8192 tokens" },
  };
  const d = classify(err);
  assert.equal(d.category, 'context_length_exceeded');
  assert.equal(d.retryable, false);
});

test('401 maps to authentication, not retryable', () => {
  const d = classify({ status: 401 });
  assert.equal(d.category, 'authentication');
  assert.equal(d.retryable, false);
});

test('500 maps to server_error and is retryable', () => {
  const d = classify({ status: 500 });
  assert.equal(d.category, 'server_error');
  assert.equal(d.retryable, true);
});

test('content filter is detected from type', () => {
  const err = { status: 400, error: { type: 'content_filter' } };
  const d = classify(err);
  assert.equal(d.category, 'content_filter');
  assert.equal(d.retryable, false);
});

test('network ECONNRESET classified as network', () => {
  const err = Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' });
  const d = classify(err);
  assert.equal(d.category, 'network');
  assert.equal(d.retryable, true);
  assert.equal(d.status, null);
});

test('timeout classified from code', () => {
  const err = Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' });
  const d = classify(err);
  assert.equal(d.category, 'timeout');
  assert.equal(d.retryable, true);
});

test('honors Retry-After over reset headers', () => {
  const now = Date.parse('2026-01-01T00:00:00Z');
  const err = { status: 429, headers: { 'retry-after': '3', 'x-ratelimit-reset-tokens': '99s' } };
  const d = classify(err, { now });
  assert.equal(d.retryAfterMs, 3000);
});

test('reads status from response.status (axios-style)', () => {
  const err = { response: { status: 503, headers: { 'retry-after': '1' } } };
  const d = classify(err);
  assert.equal(d.category, 'overloaded');
  assert.equal(d.retryAfterMs, 1000);
});

test('unknown shape falls back to unknown category', () => {
  const d = classify({ message: 'something weird' });
  assert.equal(d.category, 'unknown');
  assert.equal(d.retryable, false);
});

test('reason is always a non-empty string', () => {
  for (const input of [429, { status: 500 }, { code: 'ECONNRESET' }, {}]) {
    const d = classify(input);
    assert.equal(typeof d.reason, 'string');
    assert.ok(d.reason.length > 0);
  }
});
