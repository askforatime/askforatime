import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MIN, grid } from '../src/core/schedule.js';

// book.ivannovak.com's own policy, not the template's: its event types must keep offering the
// schedules its owner confirmed when it replaced Calendly.
const monday = Date.parse('2026-12-14T12:00:00Z');
const livePolicy = JSON.parse(
  readFileSync(new URL('../deploy/ivannovak/policy.json', import.meta.url)),
);

test('published event policies match the confirmed Calendly schedules in local time', () => {
  for (const n of [30, 60]) {
    const p = livePolicy[n],
      offered = grid(livePolicy, n, monday, undefined, 35);
    assert.equal(p.owner_zone, 'America/Chicago');
    assert.equal(p.daily_limit, n === 30 ? 6 : 4);
    assert.equal(p.buffer_before_minutes, 0);
    assert.equal(p.buffer_after_minutes, 0);
    assert.equal(p.reminder_minutes, 1440);
    assert.ok(
      offered.every((t) => t >= monday + 1440 * MIN && t + n * MIN <= monday + 30 * 1440 * MIN),
    );
    const tuesday = offered.filter((t) => new Date(t).toISOString().startsWith('2026-12-15'));
    assert.equal(tuesday[0], Date.parse('2026-12-15T19:00:00Z'));
    assert.equal(tuesday.at(-1) + n * MIN, Date.parse('2026-12-15T22:00:00Z'));
    assert.equal(tuesday.length, n === 30 ? 6 : 3);
    assert.ok(tuesday.slice(1).every((v, i) => v - tuesday[i] === n * MIN));
    assert.ok(offered.every((t) => ![0, 6].includes(new Date(t).getUTCDay())));
  }
});

test('its booking pages lead to the link that replaced it', () => {
  const config = readFileSync(
    new URL('../deploy/ivannovak/wrangler.jsonc', import.meta.url),
    'utf8',
  );
  assert.match(config, /"MOVED_TO": "https:\/\/ivan\.askforatime\.com\/"/);
});
