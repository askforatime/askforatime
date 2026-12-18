import { DatabaseSync } from 'node:sqlite';
import { BookingApp } from '../src/app.js';
import { MIN } from '../src/core/schedule.js';

export const origin = 'https://book.example.test';
export const guest = 'guest@example.test';
export const monday = Date.parse('2026-12-14T12:00:00Z');
const weekdays = Object.fromEntries(
  ['mon', 'tue', 'wed', 'thu', 'fri'].map((d) => [d, [['09:00', '16:00']]]),
);
export const policy = {
  owner_zone: 'America/Chicago',
  weekly_hours: weekdays,
  horizon_days: 14,
  notice_minutes: 30,
  step_minutes: 30,
  buffer_before_minutes: 0,
  buffer_after_minutes: 0,
  daily_limit: 3,
};
/** Durable Object storage over an in-memory SQLite database. */
export function store(db = new DatabaseSync(':memory:')) {
  let alarm = null;
  return {
    db,
    sql: {
      exec(query, ...args) {
        const rows = db.prepare(query).all(...args);
        return { toArray: () => rows };
      },
    },
    transactionSync(f) {
      db.exec('BEGIN');
      try {
        const result = f();
        db.exec('COMMIT');
        return result;
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    },
    async getAlarm() {
      return alarm;
    },
    async setAlarm(v) {
      alarm = v;
    },
  };
}
/** A calendar and mailbox that live in memory. */
export function fakeProvider() {
  const events = new Map(),
    sent = [];
  const provider = {
    async busy() {
      return [...events.values()].map((e) => [
        Date.parse(e.start.dateTime),
        Date.parse(e.end.dateTime),
      ]);
    },
    async get(id) {
      return events.get(id);
    },
    async create(row) {
      const event = {
        id: row.id,
        start: { dateTime: new Date(row.start).toISOString() },
        end: { dateTime: new Date(row.start + row.minutes * MIN).toISOString() },
      };
      events.set(row.id, event);
      return event;
    },
    discardable: () => false,
    check: () => 'https://meet.google.com/abc-defg-hij',
    async invite(row, event, url) {
      event.guest = row.guest;
      event.url = url;
      return event;
    },
    async move(row, event) {
      event.start.dateTime = new Date(row.target).toISOString();
      event.end.dateTime = new Date(row.target + row.minutes * MIN).toISOString();
      return event;
    },
    async cancel(row) {
      events.delete(row.id);
    },
    async mail(row, kind, event, url) {
      sent.push({ kind, to: row.guest, url, agent: row.agent });
      return 'receipt';
    },
  };
  return { provider, events, sent };
}
export function fixture({
  policies,
  env = {},
  storage = store(),
  surfaces,
  fetcher,
  options = {},
} = {}) {
  const settings = {
    PUBLIC_ORIGIN: origin,
    BOOKING_KEY: btoa('k'.repeat(32)),
    POLICY_JSON: JSON.stringify(policies ?? { 30: policy, 60: policy }),
    OWNER_TOKEN: 'owner-secret',
    ...env,
  };
  const { provider, events, sent } = fakeProvider();
  let now = monday;
  const app = new BookingApp(storage, settings, {
    provider,
    clock: () => now,
    surfaces,
    fetcher,
    ...options,
  });
  const call = async (path, { method = 'GET', body, headers = {} } = {}) => {
    const response = await app.fetch(
      new Request(origin + path, {
        method,
        headers: { ...(body && { 'Content-Type': 'application/json' }), ...headers },
        body: body && JSON.stringify(body),
      }),
    );
    const text = await response.text();
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
    return { status: response.status, data, headers: response.headers };
  };
  return {
    app,
    events,
    sent,
    storage,
    call,
    advance: (t) => (now += t),
    now: () => now,
    api: (name, input, headers) =>
      input === undefined || app.registry.get(name).kind === 'query'
        ? call('/api/v1/' + name + '?' + new URLSearchParams(input ?? {}), { headers })
        : call('/api/v1/' + name, { method: 'POST', body: input, headers }),
    form: (path, fields) =>
      app.fetch(
        new Request(origin + path, {
          method: 'POST',
          headers: { Origin: origin },
          body: new URLSearchParams(fields),
        }),
      ),
    ownerHeaders: { Authorization: 'Bearer owner-secret' },
  };
}
