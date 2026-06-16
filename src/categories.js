// Canonical error categories that LLM API failures fall into, with whether
// retrying the same request can reasonably succeed.

/** @typedef {keyof typeof CATEGORIES} Category */

export const CATEGORIES = Object.freeze({
  // Transient — retrying (after a wait) is the right move.
  rate_limit: { retryable: true, description: 'Rate or quota limit hit (HTTP 429).' },
  overloaded: { retryable: true, description: 'Provider temporarily overloaded.' },
  server_error: { retryable: true, description: 'Server-side error (HTTP 5xx).' },
  timeout: { retryable: true, description: 'Request timed out.' },
  network: { retryable: true, description: 'Connection / network failure.' },

  // Permanent — retrying the same request will fail the same way.
  context_length_exceeded: { retryable: false, description: 'Input exceeds the model context window.' },
  invalid_request: { retryable: false, description: 'Malformed or invalid request.' },
  authentication: { retryable: false, description: 'Invalid or missing API key.' },
  permission: { retryable: false, description: 'Authenticated but not permitted.' },
  not_found: { retryable: false, description: 'Model or resource not found.' },
  content_filter: { retryable: false, description: 'Blocked by content moderation.' },

  unknown: { retryable: false, description: 'Could not classify the error.' },
});

/**
 * Whether a category is retryable.
 * @param {string} category
 * @returns {boolean}
 */
export function isRetryable(category) {
  return Boolean(CATEGORIES[category]?.retryable);
}
