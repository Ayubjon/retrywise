# retrywise

> Classify OpenAI / Anthropic LLM API errors and compute the **right** retry & backoff decision. Zero dependencies.

![retrywise CLI demo](assets/demo.png)

When an LLM API call fails, you have to answer two questions before you can react:

1. **Should I even retry?** A `429` or `503` is transient — retrying works. A `401` or a context-length error is permanent — retrying just burns money and time.
2. **How long should I wait?** A blind `setTimeout` ignores the `Retry-After` header the server already gave you, and a fixed delay causes thundering-herd retries.

Every SDK wrapper reinvents this logic, usually badly. **retrywise** is a tiny, framework-agnostic library + CLI that gets it right for both OpenAI and Anthropic error shapes — and it has **no dependencies**.

---

## Features

- **Classifies any error shape** — OpenAI/Anthropic SDK errors, raw `{ status, headers }`, axios-style `response`, bare status codes, or thrown network errors (`ECONNRESET`, `ETIMEDOUT`, …).
- **Knows what's retryable** — `rate_limit`, `overloaded`, `server_error`, `timeout`, `network` are retryable; `authentication`, `context_length_exceeded`, `content_filter`, `invalid_request`, … are not.
- **Honors the server** — parses `Retry-After` (seconds *or* HTTP-date) and provider reset headers (`x-ratelimit-reset-*`, `anthropic-ratelimit-*-reset`) into a concrete wait in ms.
- **Exponential backoff with jitter** — `full`, `equal`, or `none`. Deterministic when you pass an `rng` (great for tests).
- **`withRetry()` driver** — wrap any async call and let retrywise classify, wait, and give up for you. Supports `AbortSignal` and an `onRetry` hook.
- **CLI** — pipe an error JSON or pass `--status` to get an instant decision (with a shell-friendly exit code).
- **Zero dependencies, ESM, fully tested** (`node --test`).

## Install

```bash
npm install retrywise
# or use the CLI without installing:
npx retrywise --status 429 --attempt 1
```

Requires Node.js >= 18.

## Quick start

### Wrap a call and forget about it

```js
import { withRetry } from 'retrywise';
import OpenAI from 'openai';

const openai = new OpenAI();

const completion = await withRetry(
  () => openai.chat.completions.create({
    model: 'gpt-4o-mini',
    messages: [{ role: 'user', content: 'Hello!' }],
  }),
  {
    maxRetries: 5,
    onRetry: (e) => console.warn(e.reason), // "Retrying rate_limit (attempt 1/5) in 2000ms via server Retry-After."
  },
);
```

Works exactly the same with the Anthropic SDK — retrywise reads both providers' error shapes.

### Just ask: should I retry this?

```js
import { shouldRetry } from 'retrywise';

const evaluation = shouldRetry(error, attempt, { maxRetries: 5 });
// {
//   retry: true,
//   delayMs: 2000,
//   attempt: 1,
//   decision: { provider: 'openai', category: 'rate_limit', retryable: true, status: 429, retryAfterMs: 2000, reason: '...' },
//   reason: 'Retrying rate_limit (attempt 1/5) in 2000ms via server Retry-After.'
// }
```

### Classify only

```js
import { classify } from 'retrywise';

classify({ status: 401 });
// { provider: 'unknown', category: 'authentication', retryable: false, status: 401, retryAfterMs: null, reason: 'Invalid or missing API key. (HTTP 401)' }

classify({ status: 529, error: { type: 'overloaded_error' } });
// { provider: 'anthropic', category: 'overloaded', retryable: true, ... }
```

### Reusable policy

```js
import { createRetryPolicy } from 'retrywise';

const policy = createRetryPolicy({
  maxRetries: 4,
  baseMs: 500,
  jitter: 'equal',
  // Optionally override which categories are retryable:
  // retryOn: ['rate_limit', 'overloaded', 'server_error'],
});

const e = policy.evaluate(error, attempt);
if (e.retry) await new Promise((r) => setTimeout(r, e.delayMs));
```

## CLI

```bash
# Pipe an error JSON
echo '{"status":429,"headers":{"retry-after":"2"}}' | npx retrywise --attempt 1

# Or classify a bare status code
npx retrywise --status 503 --attempt 3 --jitter none

# Machine-readable
npx retrywise --status 500 --json
```

Exit code is `0` for retryable errors and `1` for permanent ones, so you can branch in scripts:

```bash
if npx retrywise --status "$code" >/dev/null; then echo "retrying…"; fi
```

| Option | Description |
| --- | --- |
| `--status <code>` | Classify a bare HTTP status code instead of stdin JSON |
| `--attempt <n>` | Retry attempt number; adds a computed backoff delay |
| `--max-retries <n>` | Policy max retries (default 5) |
| `--base-ms <n>` | Base backoff delay (default 500) |
| `--max-ms <n>` | Backoff ceiling (default 30000) |
| `--jitter <mode>` | `none` \| `full` \| `equal` (default `equal`) |
| `--json` | Emit JSON |

## Error categories

| Category | Retryable | Typical cause |
| --- | :---: | --- |
| `rate_limit` | ✅ | HTTP 429, rate/quota limits |
| `overloaded` | ✅ | Provider overloaded (502/503/529) |
| `server_error` | ✅ | HTTP 5xx |
| `timeout` | ✅ | Request timed out (408/504, `ETIMEDOUT`) |
| `network` | ✅ | Connection failure (`ECONNRESET`, …) |
| `context_length_exceeded` | ❌ | Input exceeds the context window |
| `invalid_request` | ❌ | Malformed request (400/422) |
| `authentication` | ❌ | Bad API key (401) |
| `permission` | ❌ | Not permitted (403) |
| `not_found` | ❌ | Unknown model/resource (404) |
| `content_filter` | ❌ | Blocked by moderation |

## How it works

```
error  ──▶  classify()  ──▶  { category, retryable, status, retryAfterMs }
                                        │
                                        ▼
                          policy.evaluate(error, attempt)
                                        │
                 retryable? ── no ──▶  give up (rethrow)
                     │
                    yes
                     ▼
   delay = retryAfterMs (if present) else exponential backoff + jitter, capped
```

## API

- `classify(error, { now? })` → `Decision`
- `shouldRetry(error, attempt, options?)` → `Evaluation`
- `createRetryPolicy(options?)` → `{ evaluate(error, attempt), options }`
- `withRetry(fn, options?)` → `Promise<T>` — drives `fn`, retrying per policy
- `computeDelay(attempt, options?)` / `schedule(attempts, options?)` — backoff math
- `CATEGORIES` / `isRetryable(category)` — the category table

## Why not just use the SDK's built-in retries?

The official SDKs do retry, but their behavior is opaque and not configurable per error category, you can't inspect *why* a decision was made, and you can't reuse the logic for your own `fetch` calls, queues, or non-SDK providers. retrywise gives you the decision as plain data you control.

## Development

```bash
npm test   # node --test, 56 tests, zero deps
```

## Support

retrywise is free and open source. If it saved you a 3am pager alert and you'd like to say thanks, an optional crypto tip is always welcome (never expected):

- **USDT — Ethereum (ERC-20):** `0xad39bdf2df0b8dd6991150fcea0a156150ed19b8`
- Verify: <https://etherscan.io/address/0xad39bdf2df0b8dd6991150fcea0a156150ed19b8>

> Please send only on the **Ethereum (ERC-20)** network. Thank you for your support! 🙏

## License

[MIT](LICENSE) © 2026 Ayubjon
