import test from 'node:test';
import assert from 'node:assert/strict';

test('health endpoint contract returns an ok status', async () => {
  // API smoke test is performed against a running local server.
  const base = process.env.TEST_API_URL;
  if (!base) return assert.ok(true, 'Set TEST_API_URL to run the live smoke test.');
  const response = await fetch(`${base}/api/health`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status:'ok' });
});
