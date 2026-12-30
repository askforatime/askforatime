import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { unstable_readConfig as readConfig } from 'wrangler';

const config = fileURLToPath(new URL('../deploy/hosted/wrangler.jsonc', import.meta.url));

test('the hosted Worker logs its own errors but no requests, as the privacy policy says', () => {
  for (const env of [undefined, 'test']) {
    const { observability } = readConfig({ config, env });
    assert.equal(observability.logs.enabled, true, 'a failed booking step must leave a trace');
    assert.equal(observability.logs.invocation_logs, false, 'a request log holds manage links');
    assert.equal(observability.redact_query_string, true);
    assert.ok(!observability.traces?.enabled, 'a trace holds request addresses too');
  }
});
