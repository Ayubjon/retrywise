import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CATEGORIES, isRetryable } from '../src/categories.js';

test('transient categories are retryable', () => {
  for (const c of ['rate_limit', 'overloaded', 'server_error', 'timeout', 'network']) {
    assert.equal(isRetryable(c), true, `${c} should be retryable`);
  }
});

test('permanent categories are not retryable', () => {
  for (const c of ['context_length_exceeded', 'invalid_request', 'authentication', 'permission', 'not_found', 'content_filter']) {
    assert.equal(isRetryable(c), false, `${c} should not be retryable`);
  }
});

test('unknown is not retryable and unknown categories are safe', () => {
  assert.equal(isRetryable('unknown'), false);
  assert.equal(isRetryable('does_not_exist'), false);
});

test('every category has a description', () => {
  for (const [name, meta] of Object.entries(CATEGORIES)) {
    assert.equal(typeof meta.description, 'string', `${name} needs a description`);
    assert.ok(meta.description.length > 0);
  }
});
