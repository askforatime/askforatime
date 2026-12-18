import test from 'node:test';
import assert from 'node:assert/strict';
import { CALENDAR_WORK, RELEASED, State } from '../src/core/states.js';

test('booking states keep the words already stored in existing ledgers', () => {
  // These strings are in the bookings table of every deployment, book.ivannovak.com included.
  assert.deepEqual(Object.values(State).sort(), [
    'cancelled',
    'cancelling',
    'confirmed',
    'conflict',
    'creating',
    'discarding',
    'expired',
    'held',
    'move_issued',
    'moving',
    'reserved',
  ]);
  for (const state of [...CALENDAR_WORK, ...RELEASED])
    assert.ok(Object.values(State).includes(state));
  assert.equal(
    CALENDAR_WORK.filter((s) => RELEASED.includes(s)).length,
    0,
    'a released booking has no calendar work',
  );
});
