#!/usr/bin/env node
// retrywise CLI — classify an LLM API error and print a retry decision.
//
//   echo '{"status":429,"headers":{"retry-after":"2"}}' | retrywise
//   retrywise --status 503 --attempt 2
//   retrywise --status 500 --json
import { classify } from '../src/classify.js';
import { shouldRetry } from '../src/policy.js';

const HELP = `retrywise — classify LLM API errors and compute retry/backoff decisions

Usage:
  retrywise [options]              read an error JSON object from stdin
  retrywise --status <code> [opts] classify a bare HTTP status code

Options:
  --status <code>     HTTP status code to classify (instead of stdin JSON)
  --attempt <n>       retry attempt number (default 1); enables a backoff delay
  --max-retries <n>   max retries for the policy (default 5)
  --base-ms <n>       base backoff delay in ms (default 500)
  --max-ms <n>        backoff ceiling in ms (default 30000)
  --jitter <mode>     none | full | equal (default equal)
  --json              print the decision as JSON
  -h, --help          show this help

Examples:
  echo '{"status":429,"headers":{"retry-after":"2"}}' | retrywise
  retrywise --status 503 --attempt 3 --jitter none
`;

function parseArgs(argv) {
  const opts = { json: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    switch (a) {
      case '-h': case '--help': opts.help = true; break;
      case '--json': opts.json = true; break;
      case '--status': opts.status = Number(argv[++i]); break;
      case '--attempt': opts.attempt = Number(argv[++i]); break;
      case '--max-retries': opts.maxRetries = Number(argv[++i]); break;
      case '--base-ms': opts.baseMs = Number(argv[++i]); break;
      case '--max-ms': opts.maxMs = Number(argv[++i]); break;
      case '--jitter': opts.jitter = argv[++i]; break;
      default:
        process.stderr.write(`Unknown option: ${a}\n`);
        opts.help = true;
    }
  }
  return opts;
}

function readStdin() {
  return new Promise((resolve) => {
    let data = '';
    if (process.stdin.isTTY) return resolve('');
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (c) => { data += c; });
    process.stdin.on('end', () => resolve(data));
  });
}

function render(decision, evaluation) {
  const tick = decision.retryable ? '↻ retryable' : '✗ permanent';
  const lines = [
    `category   : ${decision.category}`,
    `provider   : ${decision.provider}`,
    `status     : ${decision.status ?? '—'}`,
    `decision   : ${tick}`,
    `reason     : ${decision.reason}`,
  ];
  if (decision.retryAfterMs != null) lines.push(`retry-after: ${decision.retryAfterMs}ms (from headers)`);
  if (evaluation) {
    lines.push('');
    lines.push(evaluation.retry
      ? `→ retry attempt ${evaluation.attempt} after ${evaluation.delayMs}ms`
      : `→ do not retry (${evaluation.reason})`);
  }
  return lines.join('\n');
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    process.stdout.write(HELP);
    return;
  }

  let input;
  if (Number.isFinite(opts.status)) {
    input = { status: opts.status };
  } else {
    const raw = (await readStdin()).trim();
    if (!raw) {
      process.stderr.write('No input. Provide --status <code> or pipe an error JSON.\n\n');
      process.stdout.write(HELP);
      process.exitCode = 2;
      return;
    }
    try {
      input = JSON.parse(raw);
    } catch {
      process.stderr.write('Could not parse stdin as JSON.\n');
      process.exitCode = 2;
      return;
    }
  }

  const decision = classify(input);

  let evaluation = null;
  if (opts.attempt != null) {
    // Only forward options the user actually set, so policy defaults apply.
    const policyOpts = {};
    if (Number.isFinite(opts.maxRetries)) policyOpts.maxRetries = opts.maxRetries;
    if (Number.isFinite(opts.baseMs)) policyOpts.baseMs = opts.baseMs;
    if (Number.isFinite(opts.maxMs)) policyOpts.maxMs = opts.maxMs;
    if (opts.jitter) policyOpts.jitter = opts.jitter;
    evaluation = shouldRetry(input, opts.attempt, policyOpts);
  }

  if (opts.json) {
    process.stdout.write(JSON.stringify(evaluation ? { decision, evaluation } : decision, null, 2) + '\n');
  } else {
    process.stdout.write(render(decision, evaluation) + '\n');
  }

  // Exit code: 0 retryable, 1 permanent — handy in shell pipelines.
  process.exitCode = decision.retryable ? 0 : 1;
}

main();
