// Normalize a wide range of LLM API error shapes into a single decision.
import { CATEGORIES, isRetryable } from './categories.js';
import { retryAfterMsFromHeaders } from './headers.js';

/**
 * @typedef {Object} Decision
 * @property {string} provider   'openai' | 'anthropic' | 'unknown'
 * @property {string} category   one of CATEGORIES
 * @property {boolean} retryable
 * @property {number|null} status  HTTP status code if known
 * @property {number|null} retryAfterMs  recommended wait from headers, if any
 * @property {string} reason     human-readable explanation
 */

// Network-level error codes that mean "the request never got an answer".
const NETWORK_CODES = new Set([
  'ECONNRESET', 'ECONNREFUSED', 'EPIPE', 'ENOTFOUND',
  'EAI_AGAIN', 'ENETUNREACH', 'EHOSTUNREACH', 'EADDRNOTAVAIL',
  'UND_ERR_SOCKET', 'UND_ERR_CONNECT_TIMEOUT',
]);

const TIMEOUT_CODES = new Set(['ETIMEDOUT', 'ESOCKETTIMEDOUT', 'UND_ERR_HEADERS_TIMEOUT']);

function dig(obj, ...path) {
  let cur = obj;
  for (const key of path) {
    if (cur == null) return undefined;
    cur = cur[key];
  }
  return cur;
}

/** Pull a numeric HTTP status out of whatever shape we were given. */
function extractStatus(err) {
  const candidates = [
    err?.status,
    err?.statusCode,
    err?.response?.status,
    dig(err, 'error', 'status'),
  ];
  for (const c of candidates) {
    const n = Number(c);
    if (Number.isInteger(n) && n >= 100 && n < 600) return n;
  }
  return null;
}

/** Pull the provider error "type" / "code" string if present. */
function extractType(err) {
  return (
    dig(err, 'error', 'type') ||
    dig(err, 'response', 'data', 'error', 'type') ||
    err?.type ||
    dig(err, 'error', 'code') ||
    err?.code ||
    null
  );
}

function extractHeaders(err) {
  return err?.headers || dig(err, 'response', 'headers') || null;
}

function detectProvider(err, type, headers) {
  const headerKeys = headers
    ? (typeof headers.get === 'function' ? '' : Object.keys(headers).join(' ').toLowerCase())
    : '';
  if (headerKeys.includes('anthropic-')) return 'anthropic';
  if (headerKeys.includes('x-ratelimit-') || headerKeys.includes('openai-')) return 'openai';

  const hay = [
    err?.provider,
    dig(err, 'constructor', 'name'),
    type,
    JSON.stringify(dig(err, 'error') ?? '').slice(0, 200),
  ].filter(Boolean).join(' ').toLowerCase();
  if (hay.includes('anthropic') || hay.includes('claude')) return 'anthropic';
  if (hay.includes('openai') || hay.includes('gpt')) return 'openai';
  return 'unknown';
}

/**
 * Decide the category from a status code + provider type string.
 * @returns {string}
 */
function categorize(status, type, message) {
  const t = String(type || '').toLowerCase();
  const msg = String(message || '').toLowerCase();

  // Provider type strings are the most reliable signal.
  if (t.includes('context_length') || t.includes('context window') ||
      msg.includes('context length') || msg.includes('maximum context') ||
      msg.includes('too many tokens')) {
    return 'context_length_exceeded';
  }
  if (t.includes('content_filter') || t.includes('content_policy') ||
      msg.includes('content management policy') || msg.includes('content filter')) {
    return 'content_filter';
  }
  if (t.includes('overloaded') || msg.includes('overloaded')) return 'overloaded';
  if (t.includes('rate_limit') || t.includes('rate limit')) return 'rate_limit';
  if (t.includes('authentication') || t.includes('invalid_api_key')) return 'authentication';
  if (t.includes('permission')) return 'permission';
  if (t.includes('not_found')) return 'not_found';

  // Fall back to HTTP status.
  switch (status) {
    case 400: return 'invalid_request';
    case 401: return 'authentication';
    case 403: return 'permission';
    case 404: return 'not_found';
    case 408: return 'timeout';
    case 413: return 'invalid_request';
    case 422: return 'invalid_request';
    case 429: return 'rate_limit';
    case 500: return 'server_error';
    case 502: return 'overloaded';
    case 503: return 'overloaded';
    case 504: return 'timeout';
    default:
      if (status != null && status >= 500) return 'server_error';
      if (status != null && status >= 400) return 'invalid_request';
      return 'unknown';
  }
}

/**
 * Classify any LLM API error into a structured retry decision.
 * Accepts SDK error objects, raw `{status, headers, ...}` shapes, plain
 * numbers (a status code), or thrown network errors.
 * @param {*} input
 * @param {{ now?: number }} [opts]
 * @returns {Decision}
 */
export function classify(input, opts = {}) {
  const now = opts.now ?? Date.now();

  // A bare status code.
  if (typeof input === 'number') {
    const category = categorize(input, null, null);
    return {
      provider: 'unknown',
      category,
      retryable: isRetryable(category),
      status: input,
      retryAfterMs: null,
      reason: CATEGORIES[category].description,
    };
  }

  const err = input || {};
  const code = err?.code;
  const message = err?.message || dig(err, 'error', 'message') || '';

  // Pure network / timeout failures (no HTTP status at all).
  const status = extractStatus(err);
  if (status == null) {
    if (TIMEOUT_CODES.has(code) || /timed? ?out/i.test(message)) {
      return decision('unknown', 'timeout', null, extractHeaders(err), now,
        `Network timeout${code ? ` (${code})` : ''}.`);
    }
    if (NETWORK_CODES.has(code) || err?.name === 'FetchError' || /network|socket|fetch failed/i.test(message)) {
      return decision('unknown', 'network', null, extractHeaders(err), now,
        `Network failure${code ? ` (${code})` : ''}.`);
    }
  }

  const type = extractType(err);
  const headers = extractHeaders(err);
  const provider = detectProvider(err, type, headers);
  const category = categorize(status, type, message);

  let reason = CATEGORIES[category].description;
  if (status != null) reason += ` (HTTP ${status}${type ? `, ${type}` : ''})`;
  else if (type) reason += ` (${type})`;

  return decision(provider, category, status, headers, now, reason);
}

function decision(provider, category, status, headers, now, reason) {
  return {
    provider,
    category,
    retryable: isRetryable(category),
    status,
    retryAfterMs: retryAfterMsFromHeaders(headers, now),
    reason,
  };
}
