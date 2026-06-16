// Exponential backoff with jitter. Pure and deterministic when given an rng.

/**
 * @typedef {Object} BackoffOptions
 * @property {number} [baseMs=500]    delay for the first retry
 * @property {number} [factor=2]      exponential growth factor
 * @property {number} [maxMs=30000]   ceiling for a single delay
 * @property {'none'|'full'|'equal'} [jitter='equal']  jitter strategy
 * @property {number|null} [retryAfterMs]  server-provided wait; overrides the curve
 * @property {() => number} [rng]     0..1 source (default Math.random)
 */

const DEFAULTS = {
  baseMs: 500,
  factor: 2,
  maxMs: 30_000,
  jitter: 'equal',
  retryAfterMs: null,
};

/**
 * Compute the delay (ms) before retry attempt `attempt` (1-based: attempt 1 is
 * the first retry, after the initial call failed).
 *
 * When `retryAfterMs` is provided it takes precedence over the exponential
 * curve (a server telling you when to come back beats guessing), but it is
 * still clamped to `maxMs`.
 *
 * @param {number} attempt 1-based retry number
 * @param {BackoffOptions} [options]
 * @returns {number} non-negative integer milliseconds
 */
export function computeDelay(attempt, options = {}) {
  const o = { ...DEFAULTS, ...options };
  const rng = o.rng || Math.random;
  const n = Math.max(1, Math.floor(attempt));

  if (o.retryAfterMs != null && Number.isFinite(o.retryAfterMs)) {
    return Math.round(Math.min(Math.max(0, o.retryAfterMs), o.maxMs));
  }

  const raw = o.baseMs * Math.pow(o.factor, n - 1);
  const capped = Math.min(raw, o.maxMs);

  switch (o.jitter) {
    case 'none':
      return Math.round(capped);
    case 'full':
      // random in [0, capped]
      return Math.round(rng() * capped);
    case 'equal':
    default:
      // half fixed, half random: [capped/2, capped]
      return Math.round(capped / 2 + rng() * (capped / 2));
  }
}

/**
 * Produce the full schedule of delays for `attempts` retries. Handy for logging
 * or previewing a policy.
 * @param {number} attempts
 * @param {BackoffOptions} [options]
 * @returns {number[]}
 */
export function schedule(attempts, options = {}) {
  const out = [];
  for (let i = 1; i <= attempts; i++) out.push(computeDelay(i, options));
  return out;
}
