// A small retry-policy engine: given an error and which attempt you're on,
// decide whether to retry and how long to wait.
import { classify } from './classify.js';
import { computeDelay } from './backoff.js';

/**
 * @typedef {Object} PolicyOptions
 * @property {number} [maxRetries=5]   max retries after the initial attempt
 * @property {number} [baseMs=500]
 * @property {number} [factor=2]
 * @property {number} [maxMs=30000]
 * @property {'none'|'full'|'equal'} [jitter='equal']
 * @property {boolean} [respectRetryAfter=true]  honor server Retry-After
 * @property {string[]} [retryOn]      override which categories are retryable
 * @property {() => number} [rng]
 */

/**
 * @typedef {Object} Evaluation
 * @property {boolean} retry      whether to retry
 * @property {number} delayMs     how long to wait before the retry (0 if not retrying)
 * @property {number} attempt     the attempt number evaluated
 * @property {import('./classify.js').Decision} decision  the classification
 * @property {string} reason      why this evaluation was reached
 */

const DEFAULTS = {
  maxRetries: 5,
  baseMs: 500,
  factor: 2,
  maxMs: 30_000,
  jitter: 'equal',
  respectRetryAfter: true,
  retryOn: null,
};

/**
 * Create a reusable retry policy.
 * @param {PolicyOptions} [options]
 */
export function createRetryPolicy(options = {}) {
  const o = { ...DEFAULTS, ...options };

  /**
   * Evaluate an error for a given attempt number.
   * @param {*} error
   * @param {number} attempt 1-based: 1 = the first retry being considered
   * @param {{ now?: number }} [ctx]
   * @returns {Evaluation}
   */
  function evaluate(error, attempt, ctx = {}) {
    const decision = classify(error, { now: ctx.now });
    const retryableCategory = o.retryOn
      ? o.retryOn.includes(decision.category)
      : decision.retryable;

    if (!retryableCategory) {
      return {
        retry: false, delayMs: 0, attempt, decision,
        reason: `Not retrying: ${decision.category} is not retryable.`,
      };
    }
    if (attempt > o.maxRetries) {
      return {
        retry: false, delayMs: 0, attempt, decision,
        reason: `Not retrying: exhausted maxRetries (${o.maxRetries}).`,
      };
    }

    const delayMs = computeDelay(attempt, {
      baseMs: o.baseMs,
      factor: o.factor,
      maxMs: o.maxMs,
      jitter: o.jitter,
      rng: o.rng,
      retryAfterMs: o.respectRetryAfter ? decision.retryAfterMs : null,
    });

    const src = decision.retryAfterMs != null && o.respectRetryAfter
      ? 'server Retry-After'
      : 'exponential backoff';
    return {
      retry: true, delayMs, attempt, decision,
      reason: `Retrying ${decision.category} (attempt ${attempt}/${o.maxRetries}) in ${delayMs}ms via ${src}.`,
    };
  }

  return { evaluate, options: o };
}

/**
 * One-shot helper: should this error be retried on this attempt?
 * @param {*} error
 * @param {number} attempt
 * @param {PolicyOptions & { now?: number }} [options]
 * @returns {Evaluation}
 */
export function shouldRetry(error, attempt, options = {}) {
  const { now, ...policyOpts } = options;
  return createRetryPolicy(policyOpts).evaluate(error, attempt, { now });
}
