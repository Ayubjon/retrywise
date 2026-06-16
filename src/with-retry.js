// Drive an async function with retrywise's policy. Provider-agnostic: pass any
// async function that throws on failure (an OpenAI/Anthropic SDK call, a fetch
// wrapper, etc.) and retrywise handles classification, waiting and giving up.
import { createRetryPolicy } from './policy.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * @typedef {import('./policy.js').PolicyOptions} PolicyOptions
 */

/**
 * Call `fn` and retry it according to a retrywise policy.
 *
 * @template T
 * @param {() => Promise<T>} fn  the operation to run (and retry)
 * @param {PolicyOptions & {
 *   sleep?: (ms: number) => Promise<void>,
 *   onRetry?: (info: import('./policy.js').Evaluation) => void,
 *   signal?: AbortSignal,
 * }} [options]
 * @returns {Promise<T>}
 */
export async function withRetry(fn, options = {}) {
  const { sleep: sleepFn = sleep, onRetry, signal, ...policyOpts } = options;
  const policy = createRetryPolicy(policyOpts);

  let attempt = 1;
  // eslint-disable-next-line no-constant-condition
  while (true) {
    if (signal?.aborted) throw signal.reason ?? new Error('Aborted');
    try {
      return await fn();
    } catch (err) {
      const evaluation = policy.evaluate(err, attempt);
      if (!evaluation.retry) throw err;
      if (onRetry) onRetry(evaluation);
      await sleepFn(evaluation.delayMs);
      attempt += 1;
    }
  }
}
