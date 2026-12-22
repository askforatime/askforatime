import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { fixture, guest } from './support.js';

/**
 * The phone apps decode the answers in apps/contract/ in their own unit tests. This keeps those
 * files honest: each must still have the shape the service answers with. After a deliberate
 * change to an operation, run `UPDATE_CONTRACT=1 node --test test/apps-contract.test.js`, then `npm run format`.
 * The `app-*.json` answers come from the account host, so test/hosted.test.js checks those.
 */
const file = (name) => new URL('../apps/contract/' + name + '.json', import.meta.url);

/** The names and types in a value, with a list read as the shapes its entries take. */
function shape(value) {
  if (Array.isArray(value)) {
    const shapes = new Set(value.map((v) => JSON.stringify(shape(v))));
    return [...shapes].sort().map((s) => JSON.parse(s));
  }
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((k) => [k, shape(value[k])]),
    );
  return value === null ? 'null' : typeof value;
}

async function answers() {
  const f = fixture();
  const ask = async (name, input, headers) => {
    const { status, data } = await f.api(name, input, headers);
    assert.equal(status, 200, name);
    return data;
  };
  const list = () => ask('availability.list', { event_type: '30min', week: 1 });
  // An offer books one time, so each booking lists again.
  const book = async (extra) => {
    const { offer, slots } = await list();
    return ask('bookings.create', {
      event_type: '30min',
      start: slots[0].start,
      offer,
      guest_email: guest,
      ...extra,
    });
  };
  const open = await list();
  await book({ agent: 'Claude' });
  const { pass } = await ask('passes.issue', { guest_email: guest }, f.ownerHeaders);
  await book({ pass, additional_emails: ['also@example.test'] });
  return {
    'service.describe': await ask('service.describe'),
    'availability.list': open,
    'bookings.list': await ask('bookings.list', {}, f.ownerHeaders),
    'invites.create': await ask(
      'invites.create',
      { event_type: '30min', starts: open.slots.slice(6, 9).map((s) => s.start) },
      f.ownerHeaders,
    ),
    refusal: (await f.api('bookings.list')).data,
  };
}

test('the answers the phone apps are tested with match what the service sends', async () => {
  for (const [name, answer] of Object.entries(await answers())) {
    if (process.env.UPDATE_CONTRACT)
      writeFileSync(file(name), JSON.stringify(answer, null, 2) + '\n');
    assert.deepEqual(shape(JSON.parse(readFileSync(file(name)))), shape(answer), name);
  }
});
