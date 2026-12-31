import test from 'node:test';
import assert from 'node:assert/strict';
import worker, { signup } from '../site/worker.js';
import { files } from '../site/build.mjs';

const origin = 'https://askforatime.com';
const env = { RESEND_API_KEY: 're_test', RESEND_SEGMENT_ID: 'seg_1' };
const post = (body, headers = {}) =>
  new Request(origin + '/early-list', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...headers },
    body,
  });
/** A stand-in for Resend that records each call and answers with the given statuses. */
function resend(...statuses) {
  const calls = [];
  const fetcher = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body), auth: init.headers.Authorization });
    return new Response('{}', { status: statuses[calls.length - 1] ?? 200 });
  };
  return { calls, fetcher };
}
const where = (response) => response.headers.get('Location');

test('a signup adds the address to the early list segment and thanks the person', async () => {
  const { calls, fetcher } = resend(200, 200);
  const response = await signup(post('email=Dana%40Example.com'), env, fetcher);
  assert.equal(response.status, 303);
  assert.equal(where(response), origin + '/early-list/thanks/');
  assert.deepEqual(
    calls.map((c) => c.url),
    [
      'https://api.resend.com/contacts',
      'https://api.resend.com/contacts/dana%40example.com/segments/seg_1',
    ],
  );
  assert.equal(calls[0].body.email, 'dana@example.com');
  assert.equal(calls[0].auth, 'Bearer re_test');
});

test('signing up twice is not an error', async () => {
  const { fetcher } = resend(409, 200);
  assert.equal(
    where(await signup(post('email=dana@example.com'), env, fetcher)),
    origin + '/early-list/thanks/',
  );
});

test('a bad address, a bot, another site and a failing Resend never store anything wrongly', async () => {
  const quiet = resend();
  assert.equal(
    where(await signup(post('email=not-an-address'), env, quiet.fetcher)),
    origin + '/early-list/oops/',
  );
  assert.equal(
    where(await signup(post('email=a@b.co&website=spam'), env, quiet.fetcher)),
    origin + '/early-list/thanks/',
  );
  assert.equal(
    (await signup(post('email=a@b.co', { Origin: 'https://evil.test' }), env, quiet.fetcher))
      .status,
    403,
  );
  assert.equal(quiet.calls.length, 0);
  const down = resend(500, 500);
  assert.equal(
    where(await signup(post('email=a@b.co'), env, down.fetcher)),
    origin + '/early-list/oops/',
  );
  const limited = { ...env, SIGNUPS: { limit: async () => ({ success: false }) } };
  assert.equal(
    where(await signup(post('email=a@b.co'), limited, quiet.fetcher)),
    origin + '/early-list/oops/',
  );
});

test('every other request is a static file', async () => {
  const served = [];
  const assets = { fetch: async (r) => (served.push(new URL(r.url).pathname), new Response('ok')) };
  await worker.fetch(new Request(origin + '/early-list/'), { ...env, ASSETS: assets });
  await worker.fetch(new Request(origin + '/'), { ...env, ASSETS: assets });
  assert.deepEqual(served, ['/early-list/', '/']);
});

test('the site offers the form where people decide, and its pages exist', () => {
  const site = files();
  for (const path of ['index.html', 'early-list/index.html', 'early-list/oops/index.html'])
    assert.match(site[path], /<form class="signup" method="post" action="\/early-list">/, path);
  assert.ok(site['early-list/thanks/index.html']);
  assert.match(site._headers, /form-action 'self'/);
  // The form replaces the mailto signup. Only the pages people write from give an address.
  for (const [path, contents] of Object.entries(site))
    if (!/^(privacy|terms|support|guides\/(connect-assistants|questions))[/.]/.test(path))
      assert.doesNotMatch(contents, /mailto:/, path);
});
