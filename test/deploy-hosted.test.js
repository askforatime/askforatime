import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { unstable_readConfig as readConfig } from 'wrangler';

const config = fileURLToPath(new URL('../deploy/hosted/wrangler.jsonc', import.meta.url));

test('the hosted Worker stores no logs, because each would hold a request address', () => {
  for (const env of [undefined, 'test']) {
    const { observability } = readConfig({ config, env });
    assert.equal(observability.enabled, false);
    assert.ok(!observability.logs?.enabled && !observability.traces?.enabled);
  }
});
