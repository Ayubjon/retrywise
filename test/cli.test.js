import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const BIN = fileURLToPath(new URL('../bin/retrywise.js', import.meta.url));

function run(args, stdin) {
  return new Promise((resolve) => {
    const child = execFile('node', [BIN, ...args], (err, stdout, stderr) => {
      resolve({ code: err?.code ?? 0, stdout, stderr });
    });
    if (stdin != null) { child.stdin.write(stdin); child.stdin.end(); }
    else child.stdin.end();
  });
}

test('--status 429 reports retryable and exits 0', async () => {
  const { code, stdout } = await run(['--status', '429']);
  assert.match(stdout, /rate_limit/);
  assert.match(stdout, /retryable/);
  assert.equal(code, 0);
});

test('--status 401 reports permanent and exits 1', async () => {
  const { code, stdout } = await run(['--status', '401']);
  assert.match(stdout, /authentication/);
  assert.match(stdout, /permanent/);
  assert.equal(code, 1);
});

test('reads error JSON from stdin', async () => {
  const { stdout } = await run([], '{"status":503,"headers":{"retry-after":"2"}}');
  assert.match(stdout, /overloaded/);
  assert.match(stdout, /2000ms/);
});

test('--json emits valid JSON', async () => {
  const { stdout } = await run(['--status', '500', '--json']);
  const obj = JSON.parse(stdout);
  assert.equal(obj.category, 'server_error');
  assert.equal(obj.retryable, true);
});

test('--attempt adds a backoff delay line', async () => {
  const { stdout } = await run(['--status', '503', '--attempt', '2', '--jitter', 'none']);
  assert.match(stdout, /retry attempt 2 after 1000ms/);
});

test('--help prints usage', async () => {
  const { stdout } = await run(['--help']);
  assert.match(stdout, /Usage:/);
});
