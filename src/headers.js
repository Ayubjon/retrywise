// Parse provider rate-limit headers into a concrete "wait this many ms" value.
// Supports the common shapes used by OpenAI and Anthropic.

/**
 * Read a header case-insensitively from a plain object or a Headers-like
 * instance (anything with a .get method).
 * @param {object} headers
 * @param {string} name
 * @returns {string|null}
 */
export function getHeader(headers, name) {
  if (!headers) return null;
  if (typeof headers.get === 'function') {
    const v = headers.get(name);
    return v == null ? null : String(v);
  }
  const lower = name.toLowerCase();
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() === lower) {
      const v = headers[key];
      return v == null ? null : String(v);
    }
  }
  return null;
}

/**
 * Parse an HTTP Retry-After value (seconds or an HTTP-date) into milliseconds.
 * @param {string} value
 * @param {number} now epoch ms used to resolve HTTP-date values
 * @returns {number|null}
 */
export function parseRetryAfter(value, now = Date.now()) {
  if (value == null) return null;
  const trimmed = String(value).trim();
  if (trimmed === '') return null;

  // delta-seconds (may be fractional, e.g. "1.5")
  if (/^\d+(\.\d+)?$/.test(trimmed)) {
    return Math.round(parseFloat(trimmed) * 1000);
  }

  // HTTP-date
  const when = Date.parse(trimmed);
  if (!Number.isNaN(when)) {
    return Math.max(0, when - now);
  }
  return null;
}

/**
 * Parse provider-specific reset durations like "1s", "750ms", "2m30s".
 * Returns milliseconds, or null if unparseable.
 * @param {string} value
 * @returns {number|null}
 */
export function parseResetDuration(value) {
  if (value == null) return null;
  const s = String(value).trim();
  if (s === '') return null;

  // Plain number => seconds (OpenAI sometimes returns a bare number).
  if (/^\d+(\.\d+)?$/.test(s)) return Math.round(parseFloat(s) * 1000);

  const re = /(\d+(?:\.\d+)?)(ms|s|m|h)/g;
  let total = 0;
  let matched = false;
  let m;
  while ((m = re.exec(s)) !== null) {
    matched = true;
    const n = parseFloat(m[1]);
    switch (m[2]) {
      case 'ms': total += n; break;
      case 's': total += n * 1000; break;
      case 'm': total += n * 60_000; break;
      case 'h': total += n * 3_600_000; break;
    }
  }
  return matched ? Math.round(total) : null;
}

// Headers we consult, in priority order.
const RESET_HEADERS = [
  'retry-after',
  'x-ratelimit-reset-requests',
  'x-ratelimit-reset-tokens',
  'anthropic-ratelimit-requests-reset',
  'anthropic-ratelimit-tokens-reset',
];

/**
 * Extract a recommended wait time (ms) from a header bag, consulting the
 * standard Retry-After header first and then provider reset headers.
 * @param {object} headers
 * @param {number} now
 * @returns {number|null}
 */
export function retryAfterMsFromHeaders(headers, now = Date.now()) {
  const retryAfter = getHeader(headers, 'retry-after');
  const fromRetryAfter = parseRetryAfter(retryAfter, now);
  if (fromRetryAfter != null) return fromRetryAfter;

  for (const name of RESET_HEADERS) {
    if (name === 'retry-after') continue;
    const raw = getHeader(headers, name);
    if (raw == null) continue;

    // Anthropic resets are absolute RFC-3339 timestamps; OpenAI resets are
    // durations. Try timestamp first, then duration.
    const asDate = Date.parse(raw);
    if (!Number.isNaN(asDate) && /[-T:]/.test(raw)) {
      return Math.max(0, asDate - now);
    }
    const asDuration = parseResetDuration(raw);
    if (asDuration != null) return asDuration;
  }
  return null;
}
