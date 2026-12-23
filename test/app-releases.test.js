import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { VERSION } from '../src/version.js';
import { sendToInternalTesting } from '../scripts/release/play.mjs';

const read = (path) => readFile(new URL('../' + path, import.meta.url), 'utf8');

/** Google Play as this script sees it. `refuse` names the call that fails, and how. */
function play(refuse = () => null) {
  const calls = [];
  const fetch = async (url, { method, headers, body }) => {
    const path = new URL(url).pathname.replace(/^.*\/edits/, '');
    const status = path.includes('/tracks/') ? JSON.parse(body).releases[0].status : null;
    calls.push([method, path, status].filter(Boolean).join(' '));
    assert.equal(headers.Authorization, 'Bearer token');
    const message = refuse(path, calls);
    if (message) return Response.json({ error: { message } }, { status: 400 });
    return Response.json(path === '' ? { id: 'e1' } : { versionCode: 7 });
  };
  return { calls, fetch };
}

test('both phone apps carry the version of the release', async () => {
  const line = (text) => text.match(/(\d+\.\d+\.\d+)\S* (?:#|\/\/) x-release-please-version/)?.[1];
  assert.equal(line(await read('apps/android/app/build.gradle.kts')), VERSION);
  assert.equal(line(await read('apps/ios/project.yml')), VERSION);
});

test('an Android release goes to internal testing and nowhere else', async () => {
  const { calls, fetch } = play();
  const sent = await sendToInternalTesting(Buffer.from('aab'), 'token', fetch);
  assert.deepEqual(sent, { versionCode: 7, status: 'completed' });
  assert.deepEqual(calls, [
    'POST',
    'POST /e1/bundles',
    'PUT /e1/tracks/qa completed',
    'POST /e1:validate',
    'POST /e1:commit',
  ]);
});

test('while the store listing is unfinished, the release waits as a draft', async () => {
  const { calls, fetch } = play((path) =>
    path.endsWith(':validate')
      ? 'Only releases with status draft may be created on draft app.'
      : null,
  );
  const sent = await sendToInternalTesting(Buffer.from('aab'), 'token', fetch);
  assert.equal(sent.status, 'draft');
  assert.deepEqual(calls.slice(-2), ['PUT /e1/tracks/qa draft', 'POST /e1:commit']);
});

test('any other refusal stops the release before it is committed', async () => {
  const { calls, fetch } = play((path) =>
    path.includes('/bundles') ? 'Version code 7 has already been used.' : null,
  );
  await assert.rejects(
    sendToInternalTesting(Buffer.from('aab'), 'token', fetch),
    /Version code 7 has already been used/,
  );
  assert.equal(
    calls.some((call) => call.endsWith(':commit')),
    false,
  );
});
