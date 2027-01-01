import { keys, sign, url64, verify, bytes } from './crypto.js';
import { dayKey, grid, interval, MIN, overlaps } from './schedule.js';
import { reminderDue } from './reminders.js';
import { Providers } from './providers.js';
import { recipients } from './guests.js';
import { PrivateTrial } from './private-trial.js';
import { EventTypes } from './event-types.js';
import { Refusal, refuseUnless } from './refusal.js';
import { BOOKING_ROWS, PAGE_OPEN, PAYMENT_WORK, Payment, Payments } from './payments.js';
import { CALENDAR_WORK, RELEASED, State, sqlList } from './states.js';

const writeRejected = (error) => error.status >= 400 && error.status < 500 && error.status !== 408;
const freshId = () => crypto.randomUUID().replaceAll('-', '');
const statesPending = sqlList(CALENDAR_WORK);
const active = 'state NOT IN ' + sqlList(RELEASED);
const DAY = 86400000;

/** How many weeks past an empty first one to look when no week was asked for. */
const LOOK_AHEAD = 3;

/** How long a paid meeting waits for someone on the web, who goes straight to Stripe's page. */
const PAY_MINUTES = 35;

/**
 * The booking ledger of one owner: offers, holds, the calendar state machine, mail and
 * reminders. It knows nothing about HTTP. Every surface reaches it through operations.
 */
export class BookingEngine {
  constructor(storage, env, { provider, clock = Date.now, onCalendarsRead } = {}) {
    this.storage = storage;
    this.sql = storage.sql;
    this.env = env;
    this.now = clock;
    this.running = new Map();
    this.reading = new Set();
    this.keys = keys(env.BOOKING_KEY);
    this.trial = new PrivateTrial(env);
    this.types = new EventTypes(JSON.parse(env.POLICY_JSON));
    this.policies = this.types.policies;
    this.zone = this.types.zone;
    this.payments = new Payments(this);
    this.migrate();
    this.provider = provider ?? new Providers(env, this.sql, this.keys, { onCalendarsRead });
  }
  /** Additive only: a deployment that already holds bookings must open unchanged. */
  migrate() {
    for (const ddl of [
      'CREATE TABLE IF NOT EXISTS bookings(id TEXT PRIMARY KEY, guest TEXT NOT NULL, minutes INTEGER NOT NULL,start INTEGER NOT NULL,state TEXT NOT NULL,target INTEGER,revision INTEGER NOT NULL DEFAULT 0,meet TEXT,retry INTEGER NOT NULL DEFAULT 0,attempts INTEGER NOT NULL DEFAULT 0)',
      'CREATE INDEX IF NOT EXISTS bookings_start ON bookings(start)',
      'CREATE TABLE IF NOT EXISTS reminders(id TEXT PRIMARY KEY,revision INTEGER NOT NULL,due INTEGER NOT NULL,state TEXT NOT NULL,receipt TEXT)',
      'CREATE INDEX IF NOT EXISTS reminders_due ON reminders(state,due)',
      'CREATE TABLE IF NOT EXISTS grants(label TEXT PRIMARY KEY,value TEXT NOT NULL)',
      'CREATE TABLE IF NOT EXISTS rates(key TEXT PRIMARY KEY,bucket INTEGER NOT NULL,n INTEGER NOT NULL)',
      'CREATE TABLE IF NOT EXISTS mail(id TEXT NOT NULL,revision INTEGER NOT NULL,kind TEXT NOT NULL,state TEXT NOT NULL,receipt TEXT,PRIMARY KEY(id,revision))',
    ])
      this.sql.exec(ddl);
    Payments.migrate(this.sql);
    const columns = new Set(this.rows('PRAGMA table_info(bookings)').map((c) => c.name));
    for (const [column, definition] of [
      ['additional', "TEXT NOT NULL DEFAULT '[]'"],
      ['discussion', "TEXT NOT NULL DEFAULT ''"],
      ['guest_zone', "TEXT NOT NULL DEFAULT ''"],
      ['target_zone', "TEXT NOT NULL DEFAULT ''"],
      ['event_type', "TEXT NOT NULL DEFAULT ''"],
      ['channel', "TEXT NOT NULL DEFAULT 'web'"],
      ['agent', "TEXT NOT NULL DEFAULT ''"],
      ['expires', 'INTEGER'],
    ]) {
      if (!columns.has(column))
        this.sql.exec('ALTER TABLE bookings ADD COLUMN ' + column + ' ' + definition);
    }
  }
  rows(query, ...args) {
    return this.sql.exec(query, ...args).toArray();
  }
  row(id) {
    return this.rows(BOOKING_ROWS + ' WHERE bookings.id=?', id)[0];
  }
  async signature(purpose, text) {
    return sign((await this.keys).signing, purpose, text);
  }
  async authorized(purpose, text, sig) {
    return verify((await this.keys).signing, purpose, text, sig);
  }

  // Manage links. The token after /manage/ is the guest's whole authority over a booking.
  async token(id) {
    return id + '.' + (await this.signature('manage', id));
  }
  async path(id) {
    return '/manage/' + (await this.token(id));
  }
  async manageUrl(id) {
    return this.env.PUBLIC_ORIGIN + (await this.path(id));
  }
  /** The booking a manage token names, or nothing when the token is not ours. */
  async managed(token) {
    const match = /^([0-9a-f]{32})\.([A-Za-z0-9_-]{43})$/.exec(String(token ?? ''));
    if (!match || !(await this.authorized('manage', match[1], match[2]))) return undefined;
    return this.row(match[1]);
  }

  // Passes. The owner signs one for a guest address; an agent that presents it books directly.
  async issuePass(email, days) {
    const body = url64(bytes(email + '|' + (this.now() + days * DAY)));
    return 'p1.' + body + '.' + (await this.signature('pass', body));
  }
  async passPermits(pass, email) {
    const [version, body, mac] = String(pass ?? '').split('.');
    if (version !== 'p1' || !body || !(await this.authorized('pass', body, mac ?? '')))
      return false;
    const [address, expires] = atob(body.replaceAll('-', '+').replaceAll('_', '/')).split('|');
    return address === email && Number(expires) > this.now();
  }

  // Invites. The owner signs a few chosen times, and a guest picks one of them later.
  async issueInvite(type, starts, guest, days) {
    const expires = Math.min(this.now() + days * DAY, Math.max(...starts));
    const body = url64(
      bytes([type.key, expires, starts.join(','), encodeURIComponent(guest ?? '')].join('|')),
    );
    return { invite: 'i1.' + body + '.' + (await this.signature('invite', body)), expires };
  }
  /** What an invite names, or nothing when it is not ours. An expired one says so. */
  async readInvite(invite) {
    const [version, body, mac] = String(invite ?? '').split('.');
    if (version !== 'i1' || !body || !(await this.authorized('invite', body, mac ?? '')))
      return undefined;
    try {
      const text = new TextDecoder().decode(
        Uint8Array.from(atob(body.replaceAll('-', '+').replaceAll('_', '/')), (c) =>
          c.charCodeAt(0),
        ),
      );
      const [key, expires, starts, guest] = text.split('|');
      return {
        type: this.types.get(key),
        expires: Number(expires),
        starts: starts.split(',').map(Number),
        guest: decodeURIComponent(guest ?? '') || undefined,
      };
    } catch {
      return undefined;
    }
  }

  async throttle(label, value, limit) {
    const bucket = Math.floor(this.now() / (15 * MIN)),
      key = await this.signature('rate', label + ':' + value);
    this.sql.exec('DELETE FROM rates WHERE bucket<?', bucket - 1);
    const row = this.rows(
      'INSERT INTO rates VALUES(?,?,1) ON CONFLICT(key) DO UPDATE SET n=CASE WHEN bucket=excluded.bucket THEN n+1 ELSE 1 END,bucket=excluded.bucket RETURNING n',
      key,
      bucket,
    )[0];
    refuseUnless(row.n <= limit, 429, 'Too many requests. Please try again later.');
  }
  span(type, start) {
    return interval(type.policy, start, type.minutes);
  }
  reservations(first, last) {
    const margin =
      2 * DAY +
      Math.max(
        ...this.types.all().map((t) => {
          const p = t.policy;
          return (t.minutes + p.buffer_before_minutes + p.buffer_after_minutes) * MIN;
        }),
      );
    return this.rows(
      'SELECT id,minutes,event_type,start,target FROM bookings WHERE ' +
        active +
        ' AND ((start BETWEEN ? AND ?) OR (target BETWEEN ? AND ?))',
      first - margin,
      last + margin,
      first - margin,
      last + margin,
    );
  }
  available(start, key, ignore, rows = this.reservations(start, start)) {
    const type = this.types.get(key),
      span = this.span(type, start),
      day = dayKey(start, this.zone);
    let count = 0;
    for (const row of rows) {
      if (ignore === row.id) continue;
      const held = this.types.forRow(row),
        times = [row.start, row.target].filter((v) => v != null);
      if (times.some((t) => overlaps(span, this.span(held, t)))) return false;
      if (held === type && times.some((t) => dayKey(t, this.zone) === day)) count++;
    }
    return !type.policy.daily_limit || count < type.policy.daily_limit;
  }
  offered(start, key) {
    return (
      Number.isSafeInteger(start) &&
      start >= this.now() &&
      start <= this.now() + 367 * DAY &&
      grid(this.policies, key, this.now(), dayKey(start, this.zone), 1).includes(start)
    );
  }

  /**
   * Busy times for a list. Lists asked for at the same moment share one read, because every read
   * calls each calendar and a Worker may make only so many calls at once. A booking never uses
   * this: `clear()` reads for itself.
   */
  async busyForList(first, last) {
    const from = Math.floor(first / DAY) * DAY,
      to = Math.ceil(last / DAY) * DAY;
    for (const read of this.reading) if (read.from <= from && read.to >= to) return read.busy;
    const read = { from, to, busy: this.provider.busy(from, to) };
    this.reading.add(read);
    try {
      return await read.busy;
    } finally {
      this.reading.delete(read);
    }
  }
  /**
   * One week of open times, with a signed offer that binds a later booking to this list. With no
   * `week` it is the first one that has any, found with one read of the calendars.
   */
  async slots(type, { week, zone, row, only } = {}) {
    const p = type.policy,
      lastWeek = Math.floor(p.horizon_days / 7),
      today = dayKey(this.now(), this.zone);
    refuseUnless(
      week === undefined || (Number.isInteger(week) && week >= 0 && week <= lastWeek),
      400,
      'Invalid week',
    );
    const ahead = week === undefined && !only ? Math.min(LOOK_AHEAD, lastWeek) : 0;
    week ??= 0;
    zone ||= row?.guest_zone || this.zone;
    try {
      if (zone.length > 80) throw Error();
      new Intl.DateTimeFormat('en', { timeZone: zone });
    } catch {
      throw new Refusal(400, 'Invalid time zone');
    }
    // An invite lists only the times the owner chose, wherever they fall.
    let slots = only
      ? only.filter((t) => this.offered(t, type.key))
      : grid(this.policies, type.key, this.now(), today + week * 7, (ahead + 1) * 7);
    if (slots.length) {
      const busy = await this.busyForList(
        this.span(type, slots[0])[0],
        this.span(type, slots.at(-1))[1],
      );
      const reservations = this.reservations(slots[0], slots.at(-1));
      slots = slots.filter(
        (t) =>
          this.available(t, type.key, row?.id, reservations) &&
          !busy.some((i) => overlaps(i, this.span(type, t))),
      );
    }
    if (ahead) {
      const weekOf = (t) => Math.floor((dayKey(t, this.zone) - today) / 7);
      week = slots.length ? weekOf(slots[0]) : ahead;
      slots = slots.filter((t) => weekOf(t) === week);
    }
    // Signing the list's exact instants binds the submitted time to what the guest saw.
    const expires = this.now() + 15 * MIN;
    const manifest = [
      freshId(),
      type.key,
      expires,
      row?.id ?? '-',
      row?.revision ?? 0,
      zone,
      slots.join(','),
    ].join('|');
    const mac = await this.signature('offer', manifest);
    return { type, slots, zone, week, lastWeek, expires, offer: manifest + '~' + mac };
  }
  async readOffer(offer, start, type, row) {
    const [manifest, mac] = String(offer ?? '').split('~');
    refuseUnless(await this.authorized('offer', manifest, mac ?? ''), 400, 'Invalid offer');
    const [id, key, expires, owner, revision, zone, slots] = manifest.split('|');
    refuseUnless(
      key === String(type.key) && owner === (row?.id ?? '-') && +revision === (row?.revision ?? 0),
      409,
      'Booking has changed',
    );
    refuseUnless(
      +expires > this.now() &&
        slots.split(',').includes(String(start)) &&
        this.offered(start, type.key),
      409,
      'Offer expired. Choose a time again.',
    );
    return { id, start, zone };
  }
  async wake(delay = 5000) {
    const next = this.now() + delay,
      current = await this.storage.getAlarm();
    if (current == null || current > next) await this.storage.setAlarm(next);
  }

  /**
   * Takes the offered time. A direct booking goes to the calendar at once. A held one keeps
   * the time and mails the guest, and reaches the calendar only when the guest confirms. A
   * meeting with a price is always held, because paying for it is how the guest confirms.
   */
  async book(
    type,
    {
      offer,
      start,
      guest,
      additional = [],
      discussion = '',
      hold = false,
      channel = 'web',
      agent = '',
    },
  ) {
    const read = await this.readOffer(offer, start, type);
    const emails = [guest, ...additional];
    refuseUnless(
      this.trial.permits(emails),
      403,
      'Bookings are currently limited to the private trial.',
    );
    for (const address of emails) await this.throttle('guest', address, 8);
    await this.wake();
    const id = read.id,
      // Someone on the web pays there and then. Anyone else needs the link by mail.
      mails = hold || (!!type.price && channel !== 'web');
    hold ||= !!type.price;
    // A repeat of the same request is not a new hold, so only a new one is counted.
    if (hold && !this.row(id)) {
      await this.throttle('hold', guest, 3);
      // Cancelling frees a hold but not the mail it sent, so holds are also counted per link.
      await this.throttle('hold', 'every guest', 25);
    }
    // Nothing may be awaited between this read and the insert below.
    const existing = this.row(id);
    if (existing)
      refuseUnless(
        existing.start === read.start &&
          existing.guest === guest &&
          this.types.forRow(existing) === type &&
          existing.additional === JSON.stringify(additional) &&
          existing.discussion === discussion,
        409,
        'Offer already used',
      );
    else {
      refuseUnless(this.available(read.start, type.key), 409, 'Time is no longer available');
      if (hold) this.refuseExcessHolds(guest);
      const { hold_minutes } = this.types.rules,
        minutes = mails ? hold_minutes : Math.min(hold_minutes, PAY_MINUTES);
      this.storage.transactionSync(() => {
        this.sql.exec(
          'INSERT INTO bookings(id,guest,minutes,start,state,additional,discussion,guest_zone,event_type,channel,agent,expires) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',
          id,
          guest,
          type.minutes,
          read.start,
          hold ? State.Held : State.Reserved,
          JSON.stringify(additional),
          discussion,
          read.zone,
          type.stored,
          channel,
          agent,
          hold ? Math.min(read.start, this.now() + minutes * MIN) : null,
        );
        if (type.price) this.payments.owe(id, type);
        if (mails)
          this.sql.exec(
            "INSERT INTO mail(id,revision,kind,state) VALUES(?,0,'confirm','pending')",
            id,
          );
      });
    }
    return { id, outcome: await this.run(id) };
  }
  refuseExcessHolds(guest) {
    const held = this.rows('SELECT guest FROM bookings WHERE state=?', State.Held);
    refuseUnless(
      held.length < this.types.rules.max_holds && held.filter((r) => r.guest === guest).length < 2,
      429,
      'Too many bookings are awaiting confirmation. Please try again later.',
    );
  }
  /** Moves a booking to `state`, setting `changes` (column: value) in the same statement. */
  setState(id, state, changes = {}) {
    const columns = Object.keys(changes);
    this.sql.exec(
      'UPDATE bookings SET ' + ['state', ...columns].map((c) => c + '=?').join(',') + ' WHERE id=?',
      state,
      ...Object.values(changes),
      id,
    );
  }
  /** The guest opened the manage link and agreed: the hold becomes an ordinary booking. */
  async confirm(row) {
    await this.wake();
    row = this.row(row.id);
    this.refuseLapsed(row);
    if (row.state === State.Held) {
      refuseUnless(!row.payment, 409, 'This meeting is confirmed by paying for it.');
      this.storage.transactionSync(() => this.reserve(row.id));
    }
    return this.run(row.id);
  }
  refuseLapsed(row) {
    refuseUnless(
      row.state === State.Held ? row.expires > this.now() : row.state !== State.Expired,
      409,
      'This hold has lapsed. Choose a time again.',
    );
  }
  /** A hold its guest agreed to: ready for the calendar. */
  reserve(id) {
    this.setState(id, State.Reserved, { expires: null, retry: 0, attempts: 0 });
    this.sql.exec(
      "UPDATE mail SET state='expired' WHERE id=? AND revision=0 AND state='pending'",
      id,
    );
  }
  /**
   * The guest wants to pay for a held booking. Returns the address of Stripe's page, or nothing
   * when there is nothing left to pay. The calendars are read first, so nobody is asked to pay
   * for a time that has gone.
   */
  async pay(row) {
    await this.wake();
    row = this.row(row.id);
    this.refuseLapsed(row);
    if (row.state !== State.Held || !row.payment) return undefined;
    if (row.payment === Payment.Due && !(await this.clear(row, row.start))) {
      const now = this.row(row.id);
      if (now.state === State.Held && now.payment === Payment.Due)
        this.setState(row.id, State.Conflict, { expires: null });
      return undefined;
    }
    return this.payments.page(row.id);
  }
  /** The booking as it stands now. While its guest is on Stripe's page, that means asking Stripe. */
  async current(row) {
    if (row.payment === Payment.Open) await this.run(row.id);
    return this.row(row.id);
  }
  /** `byOwner`: the owner called it off, so a paid guest gets their money back whenever it is. */
  async cancel(row, { byOwner = false } = {}) {
    await this.wake();
    row = this.row(row.id);
    if (row.state === State.Held) {
      this.setState(row.id, State.Cancelled, { expires: null, retry: 0, attempts: 0 });
      this.sql.exec("UPDATE mail SET state='expired' WHERE id=? AND state='pending'", row.id);
      // Stripe's page may still be open, and has to be closed.
      return row.payment ? this.run(row.id) : undefined;
    }
    if ([State.Cancelled, State.Cancelling, State.Expired].includes(row.state))
      return this.run(row.id);
    refuseUnless(row.state === State.Confirmed, 409, 'Booking change in progress');
    this.storage.transactionSync(() => {
      this.setState(row.id, State.Cancelling, { retry: 0, attempts: 0 });
      this.payments.cancelled(row, { byOwner });
    });
    return this.run(row.id);
  }
  async move(row, { offer, start }) {
    refuseUnless(row.state === State.Confirmed, 409, 'Booking change in progress');
    const type = this.types.forRow(row),
      read = await this.readOffer(offer, start, type, row);
    refuseUnless(read.start !== row.start, 400, 'Choose a different time');
    await this.wake();
    const current = this.row(row.id);
    refuseUnless(
      current.state === State.Confirmed && current.revision === row.revision,
      409,
      'Booking has changed',
    );
    refuseUnless(this.available(read.start, type.key, row.id), 409, 'Time is no longer available');
    this.storage.transactionSync(() => {
      this.setState(row.id, State.Moving, {
        target: read.start,
        target_zone: read.zone,
        retry: 0,
        attempts: 0,
      });
      this.payments.moved(current);
    });
    return this.run(row.id);
  }

  async run(id) {
    if (!this.running.has(id)) {
      this.running.set(
        id,
        this.advance(id)
          .then(async (result) => {
            await this.remind(id);
            return result;
          })
          .catch((error) => {
            const row = this.row(id);
            // Loud but impersonal: the state and the provider's stage/status/reason, or the
            // engine's own fixed message, never the guest or the event.
            console.error(
              'Booking step failed:',
              row?.state ?? 'gone',
              error?.diagnostic ?? (error?.name === 'Error' ? error.message : error?.name),
            );
            if (row) {
              const retry = Math.min(60 * MIN, 15000 * 2 ** Math.min(row.attempts, 8));
              this.sql.exec(
                'UPDATE bookings SET retry=?,attempts=attempts+1 WHERE id=?',
                this.now() + retry,
                id,
              );
            }
          })
          .finally(() => this.running.delete(id)),
      );
    }
    return this.running.get(id);
  }
  async clear(row, start) {
    const span = this.span(this.types.forRow(row), start);
    return !(await this.provider.busy(...span)).some((i) => overlaps(span, i));
  }
  /**
   * Takes the booking one step on: a payment that may have arrived, the calendar work its state
   * calls for, any mail due, then any refund. Throws to be retried later; `run` schedules the
   * retry. A calendar or a mailbox that fails never keeps a guest's refund waiting.
   */
  async advance(id) {
    await this.payments.settle(id);
    try {
      return await this.work(id);
    } finally {
      await this.payments.refund(id);
    }
  }
  async work(id) {
    const row = this.row(id);
    if (!this.trial.permits(recipients(row))) throw Error('Recipient outside private trial');
    const manage = await this.manageUrl(id);
    let event;
    const step = {
      [State.Reserved]: this.place,
      [State.Creating]: this.place,
      [State.Moving]: this.relocate,
      [State.MoveIssued]: this.relocate,
      [State.Discarding]: this.discardEvent,
      [State.Cancelling]: this.removeEvent,
    }[row.state];
    if (step) {
      const outcome = await step.call(this, row, manage);
      if (outcome.stop && !this.payments.releaseLost(id)) return outcome.result;
      event = outcome.event;
    } else this.payments.releaseLost(id);
    await this.sendPendingMail(id, event, manage);
  }
  /** reserved, creating: create the organizer event, wait for its meeting, then invite the guests. */
  async place(row, manage) {
    const id = row.id,
      key = this.types.forRow(row).key;
    let event;
    if (row.state === State.Creating) event = await this.provider.get(id);
    if (!event) {
      if (!this.offered(row.start, key) || !(await this.clear(row, row.start))) {
        // A stale provider read after an interrupted insert cannot release the hold.
        if (row.state === State.Creating) throw Error('Awaiting definitive organizer event');
        this.setState(id, State.Conflict);
        return { stop: true };
      }
      this.setState(id, State.Creating);
      try {
        event = await this.provider.create(row);
      } catch (error) {
        if (row.state === State.Reserved && writeRejected(error)) this.setState(id, State.Reserved);
        throw error;
      }
    }
    if (event?.id === id && event.status === 'cancelled') {
      this.setState(id, State.Conflict);
      return { stop: true };
    }
    const expired = row.start <= this.now();
    if (this.provider.discardable(row, event, expired)) {
      this.setState(id, State.Discarding);
      await this.provider.discard(row, event, expired);
      this.setState(id, State.Conflict);
      return { stop: true };
    }
    if (expired) {
      // A previous guest invitation may have succeeded before its response was lost.
      if (!this.provider.check(row, event, row.start, { guest: true, manage }))
        throw Error('Unverified past booking');
    } else event = await this.provider.invite(row, event, manage);
    if (!event) throw Error('Conference pending');
    const meet = this.provider.check(row, event, row.start, { guest: true, manage });
    if (!meet) throw Error('Meeting not ready');
    this.finish(row, 'confirmed', row.start, meet);
    if (row.payment === Payment.Paid) this.onPaid?.(this.row(id));
    return { event };
  }
  /** moving, move_issued: move the event to `target`, or give up the move if that time is taken. */
  async relocate(row, manage) {
    const id = row.id,
      key = this.types.forRow(row).key;
    let event = await this.provider.get(id);
    if (!event) throw Error('Event missing');
    if (Date.parse(event.start.dateTime) !== row.target) {
      if (!this.offered(row.target, key) || !(await this.clear(row, row.target))) {
        if (row.state === State.MoveIssued) throw Error('Awaiting definitive event location');
        this.setState(id, State.Confirmed, {
          target: null,
          target_zone: '',
          retry: 0,
          attempts: 0,
        });
        return { stop: true, result: 'move_conflict' };
      }
    }
    this.setState(id, State.MoveIssued);
    try {
      event = await this.provider.move(row, event, manage);
    } catch (error) {
      if (row.state === State.Moving && writeRejected(error)) this.setState(id, State.Moving);
      throw error;
    }
    this.finish(row, 'rescheduled', row.target, row.meet);
    return { event };
  }
  /** discarding: remove an organizer event that never became a booking. */
  async discardEvent(row) {
    const event = await this.provider.get(row.id);
    await this.provider.discard(row, event, row.start <= this.now());
    this.setState(row.id, State.Conflict);
    return { stop: true };
  }
  /** cancelling: remove the event and tell the guests. */
  async removeEvent(row, manage) {
    const event = await this.provider.get(row.id);
    await this.provider.cancel(row, event, manage);
    this.finish(row, 'cancelled', row.start, row.meet);
    return { event };
  }
  /** Sends the mail due for the booking's current revision, at most once. */
  async sendPendingMail(id, event, manage) {
    const row = this.row(id);
    const pending = this.rows(
      "SELECT kind FROM mail WHERE id=? AND revision=? AND state='pending'",
      id,
      row.revision,
    )[0];
    if (!pending) return;
    const eventless = ['cancelled', 'confirm', 'refunded'].includes(pending.kind);
    if (row.start <= this.now() && !['cancelled', 'refunded'].includes(pending.kind)) {
      this.sql.exec("UPDATE mail SET state='expired' WHERE id=? AND revision=?", id, row.revision);
      return;
    }
    if (!event && !eventless) event = await this.provider.get(id);
    // Once submitted to Gmail, an ambiguous network result must not cause a duplicate send.
    this.sql.exec("UPDATE mail SET state='sending' WHERE id=? AND revision=?", id, row.revision);
    try {
      const receipt = await this.provider.mail(row, pending.kind, event, manage);
      this.sql.exec(
        "UPDATE mail SET state='sent',receipt=? WHERE id=? AND revision=?",
        receipt,
        id,
        row.revision,
      );
    } catch (error) {
      const retryable = error.beforeSend || [401, 403, 429].includes(error.status);
      this.sql.exec(
        'UPDATE mail SET state=? WHERE id=? AND revision=?',
        retryable ? 'pending' : 'unknown',
        id,
        row.revision,
      );
      throw error;
    }
  }
  /** Queues a mail under a new revision, for news that no calendar step brings. */
  queueMail(id, kind) {
    this.sql.exec('UPDATE bookings SET revision=revision+1 WHERE id=?', id);
    this.sql.exec(
      "INSERT INTO mail(id,revision,kind,state) SELECT id,revision,?,'pending' FROM bookings WHERE id=?",
      kind,
      id,
    );
  }
  async remind(id) {
    const reminder = this.rows(
      "SELECT * FROM reminders WHERE id=? AND state='pending' AND due<=?",
      id,
      this.now(),
    )[0];
    if (!reminder) return;
    const row = this.row(id);
    if (row.state !== State.Confirmed || row.revision !== reminder.revision) return;
    if (!this.trial.permits(recipients(row))) throw Error('Recipient outside private trial');
    if (row.start <= this.now()) {
      this.sql.exec(
        "UPDATE reminders SET state='expired' WHERE id=? AND revision=?",
        id,
        row.revision,
      );
      return;
    }
    let submitted = false;
    try {
      const url = await this.manageUrl(id);
      const event = await this.provider.get(id);
      if (!event || event.status === 'cancelled') {
        this.sql.exec(
          "UPDATE reminders SET state='obsolete' WHERE id=? AND revision=?",
          id,
          row.revision,
        );
        return;
      }
      if (!this.provider.check(row, event, row.start, { guest: true, manage: url }))
        throw Error('Unverified reminder');
      const claimed = this.rows(
        "UPDATE reminders SET state='sending' WHERE id=? AND revision=? AND state='pending' AND EXISTS(SELECT 1 FROM bookings b WHERE b.id=reminders.id AND b.revision=reminders.revision AND b.state=?) RETURNING id",
        id,
        row.revision,
        State.Confirmed,
      );
      if (!claimed.length) return;
      submitted = true;
      const receipt = await this.provider.mail(row, 'reminder', event, url);
      this.sql.exec(
        "UPDATE reminders SET state='sent',receipt=? WHERE id=? AND revision=?",
        receipt,
        id,
        row.revision,
      );
    } catch (error) {
      const retry = !submitted || error.beforeSend || [401, 403, 429].includes(error.status);
      this.sql.exec(
        'UPDATE reminders SET state=?,due=? WHERE id=? AND revision=?',
        retry ? 'pending' : 'unknown',
        Math.min(row.start, this.now() + 5 * MIN),
        id,
        row.revision,
      );
    }
  }
  finish(row, kind, start, meet) {
    this.storage.transactionSync(() => {
      this.sql.exec('DELETE FROM reminders WHERE id=?', row.id);
      const advanceMinutes = this.types.forRow(row).policy.reminder_minutes;
      const due = kind !== 'cancelled' && reminderDue(start, advanceMinutes, this.now());
      if (due)
        this.sql.exec(
          "INSERT INTO reminders(id,revision,due,state) VALUES(?,?,?,'pending')",
          row.id,
          row.revision + 1,
          due,
        );
      this.sql.exec(
        "UPDATE bookings SET state=?,start=?,target=NULL,guest_zone=COALESCE(NULLIF(target_zone,''),guest_zone),target_zone='',meet=?,revision=revision+1,retry=0,attempts=0 WHERE id=?",
        kind === 'cancelled' ? State.Cancelled : State.Confirmed,
        start,
        meet,
        row.id,
      );
      this.sql.exec(
        "INSERT INTO mail(id,revision,kind,state) VALUES(?,?,?,'pending')",
        row.id,
        row.revision + 1,
        kind,
      );
    });
  }
  async alarm() {
    // A hold nobody confirmed gives its time back. One with Stripe's page open waits for `settle`.
    this.sql.exec(
      'UPDATE bookings SET state=? WHERE state=? AND expires<=? AND NOT ' + PAGE_OPEN,
      State.Expired,
      State.Held,
      this.now(),
    );
    const work =
      '(state IN ' +
      statesPending +
      ' OR ' +
      PAYMENT_WORK +
      " OR EXISTS(SELECT 1 FROM mail m WHERE m.id=bookings.id AND m.revision=bookings.revision AND m.state='pending'))";
    const due = this.rows(
      'SELECT id FROM bookings WHERE ' + work + ' AND retry<=? ORDER BY retry LIMIT 4',
      this.now(),
    );
    const reminders = this.rows(
      "SELECT r.id FROM reminders r JOIN bookings b ON b.id=r.id AND b.revision=r.revision WHERE b.state=? AND r.state='pending' AND r.due<=? AND b.retry<=? ORDER BY r.due LIMIT 4",
      State.Confirmed,
      this.now(),
      this.now(),
    );
    const ids = new Set([...due, ...reminders].map((r) => r.id));
    // Install a watchdog before provider requests so interruption cannot strand a calendar mutation.
    if (ids.size) await this.storage.setAlarm(this.now() + MIN);
    await Promise.all([...ids].map((id) => this.run(id)));
    const { next } = this.rows('SELECT MIN(retry) AS next FROM bookings WHERE ' + work)[0];
    const notice = this.rows(
      "SELECT MIN(MAX(r.due,b.retry)) AS due FROM reminders r JOIN bookings b ON b.id=r.id AND b.revision=r.revision WHERE b.state=? AND r.state='pending'",
      State.Confirmed,
    )[0].due;
    const lapse = this.rows(
      'SELECT MIN(expires) AS due FROM bookings WHERE state=? AND NOT ' + PAGE_OPEN,
      State.Held,
    )[0].due;
    const alarms = [next, notice, lapse].filter((t) => t != null);
    if (alarms.length) await this.wake(Math.max(1000, Math.min(...alarms) - this.now()));
  }
}
