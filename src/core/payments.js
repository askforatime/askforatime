import { refundTerms } from './price.js';
import { DAY, MIN } from './schedule.js';
import { State } from './states.js';

/**
 * Where the money for one booking is. Each step is written down before the one after it, like a
 * booking's own states, so an interrupted one is finished and never repeated:
 *
 *   due       -> open (the guest went to Stripe's page) -> paid
 *   open      -> due (that page closed unpaid)
 *   open      -> refunding (paid, but the hold was gone)
 *   paid      -> refunding (cancelled in time, or the time was taken) -> refunded
 */
export const Payment = Object.freeze({
  Due: 'due',
  Open: 'open',
  Paid: 'paid',
  Refunding: 'refunding',
  Refunded: 'refunded',
});

/** A booking with its payment. A free one has nothing in the payment's columns. */
export const BOOKING_ROWS =
  'SELECT bookings.*,p.amount,p.currency,p.state AS payment,p.notice AS refund_notice,p.firm,p.session,p.closes,p.intent FROM bookings LEFT JOIN payments p ON p.id=bookings.id';

/** Whether a booking has payment work outstanding, as SQL over `bookings`. */
export const PAYMENT_WORK =
  "EXISTS(SELECT 1 FROM payments p WHERE p.id=bookings.id AND (p.state IN ('open','refunding') OR (p.state='paid' AND bookings.state='" +
  State.Conflict +
  "')))";
/** Whether the guest has Stripe's page open, so the hold can't end before Stripe is asked. */
export const PAGE_OPEN =
  "EXISTS(SELECT 1 FROM payments p WHERE p.id=bookings.id AND p.state='open')";

/** Stripe keeps a page open for 30 minutes at least and a day at most. */
const SHORTEST = 30 * MIN,
  LONGEST = DAY - 60 * MIN;
/** How often Stripe is asked about an open page, for a guest who paid and never came back. */
const ASK_EVERY = 2 * MIN;

/** The last moment a cancellation gives the money back, or nothing once that has passed for good. */
export const refundableUntil = (row) =>
  row.firm ? undefined : row.start - row.refund_notice * MIN;

/** The refund terms of one booking as they stand now: a meeting soon enough has none left. */
export const termsNow = (row, now) =>
  refundableUntil(row) >= now
    ? refundTerms(row.refund_notice)
    : 'The meeting is too soon for a refund if you cancel.';

/**
 * The money side of the ledger: what a paid booking costs, the Stripe page its guest pays on,
 * and refunds. Paying is how the guest confirms, so a paid booking is always held first.
 *
 * Stripe is asked, never told to call: there is no webhook to set up. The service asks when the
 * guest comes back, every two minutes while a page is open, and before it lets a hold go.
 */
export class Payments {
  constructor(engine) {
    this.engine = engine;
  }
  static migrate(sql) {
    sql.exec(
      "CREATE TABLE IF NOT EXISTS payments(id TEXT PRIMARY KEY,amount INTEGER NOT NULL,currency TEXT NOT NULL,state TEXT NOT NULL,notice INTEGER NOT NULL,firm INTEGER NOT NULL DEFAULT 0,closes INTEGER,session TEXT NOT NULL DEFAULT '',intent TEXT NOT NULL DEFAULT '')",
    );
  }
  /** Moves the money of booking `id` to `state`, setting `changes` in the same statement. */
  set(id, state, changes = {}) {
    const columns = Object.keys(changes);
    this.engine.sql.exec(
      'UPDATE payments SET ' + ['state', ...columns].map((c) => c + '=?').join(',') + ' WHERE id=?',
      state,
      ...Object.values(changes),
      id,
    );
  }
  /** Writes down what a new booking costs and its refund terms, so later settings can't change them. */
  owe(id, { price, refundNotice }) {
    this.engine.sql.exec(
      'INSERT INTO payments(id,amount,currency,state,notice) VALUES(?,?,?,?,?)',
      id,
      price.amount,
      price.currency,
      Payment.Due,
      refundNotice,
    );
  }
  /**
   * The address of Stripe's page for a held booking, or nothing when there is nothing left to
   * pay. The page and the hold end together, so nobody can pay for a time that was let go.
   */
  async page(id) {
    const { engine } = this;
    let row = engine.row(id);
    if (row.payment === Payment.Open) {
      const found = await this.look(row);
      if (found.status === 'open') return found.url;
      await engine.run(id);
      row = engine.row(id);
    }
    if (row.state !== State.Held || row.payment !== Payment.Due) return undefined;
    const now = engine.now();
    // The same end time makes the same request, which Stripe answers with the same page.
    const closes =
      row.closes > now + SHORTEST
        ? row.closes
        : Math.min(Math.max(row.expires, now + SHORTEST + MIN), now + LONGEST);
    this.set(id, Payment.Due, { closes });
    engine.setState(id, State.Held, { expires: Math.max(row.expires, closes) });
    let page;
    try {
      page = await engine.provider.openPayment(engine.row(id), await engine.manageUrl(id));
    } catch (error) {
      // Refused outright, so the next try is a new request.
      if (error.status >= 400 && error.status < 500) this.set(id, Payment.Due, { closes: null });
      throw error;
    }
    // Written even if the hold ended meanwhile: an open page is one that has to be closed.
    if (engine.row(id).payment === Payment.Due) this.set(id, Payment.Open, { session: page.id });
    this.askAgain(id);
    await engine.wake(ASK_EVERY);
    return engine.row(id).state === State.Held ? page.url : undefined;
  }
  look(row) {
    return this.engine.provider.payment(row);
  }
  askAgain(id) {
    const { expires } = this.engine.row(id),
      next = this.engine.now() + ASK_EVERY;
    this.engine.sql.exec(
      'UPDATE bookings SET retry=?,attempts=0 WHERE id=?',
      expires ? Math.min(next, expires) : next,
      id,
    );
  }
  /** Asks Stripe about an open page and acts on the answer. */
  async settle(id) {
    const { engine } = this;
    let row = engine.row(id);
    if (row.payment !== Payment.Open) return;
    const found = await this.look(row);
    row = engine.row(id);
    if (row.payment !== Payment.Open) return;
    const held = row.state === State.Held;
    if (found.status === 'paid') {
      engine.storage.transactionSync(() => {
        this.set(id, held ? Payment.Paid : Payment.Refunding, { intent: found.intent });
        if (held) engine.reserve(id);
        else engine.queueMail(id, 'refunded');
      });
      return;
    }
    const lapsed = !held || row.expires <= engine.now();
    if (found.status === 'open') {
      if (!lapsed) return this.askAgain(id);
      // Stripe refuses this when the guest pays at the same moment. Then it is asked again.
      await engine.provider.closePayment(row);
    }
    engine.storage.transactionSync(() => {
      this.set(id, Payment.Due, { closes: null, session: '' });
      if (held && lapsed && engine.row(id).state === State.Held)
        engine.setState(id, State.Expired, { expires: null });
    });
  }
  /** The time was taken after the guest paid for it: the money goes back, and a mail says so. */
  releaseLost(id) {
    const row = this.engine.row(id);
    if (row.state !== State.Conflict || row.payment !== Payment.Paid) return false;
    this.engine.storage.transactionSync(() => {
      this.set(id, Payment.Refunding);
      this.engine.queueMail(id, 'refunded');
    });
    return true;
  }
  /** Called in the turn that cancels a booking. The owner's own cancellation always refunds. */
  cancelled(row, { byOwner }) {
    if (row.payment !== Payment.Paid) return;
    if (byOwner || this.engine.now() <= (refundableUntil(row) ?? -Infinity))
      this.set(row.id, Payment.Refunding);
  }
  /** Called in the turn that moves a booking. A late move doesn't bring the refund back. */
  moved(row) {
    if (row.payment === Payment.Paid && this.engine.now() > (refundableUntil(row) ?? -Infinity))
      this.set(row.id, Payment.Paid, { firm: 1 });
  }
  /**
   * Ends every open page and gives back what is owed, for a ledger about to be erased. Nobody can
   * then pay for a meeting nothing remembers. Throws when Stripe can't be reached.
   */
  async windUp() {
    const { engine } = this;
    const ids = (where) =>
      engine.sql
        .exec('SELECT p.id FROM payments p JOIN bookings ON bookings.id=p.id WHERE ' + where)
        .toArray()
        .map((row) => row.id);
    for (const id of ids("p.state='open'")) {
      const row = engine.row(id),
        found = await this.look(row);
      if (found.status === 'paid') this.set(id, Payment.Refunding, { intent: found.intent });
      else {
        // Stripe refuses this when the guest pays at the same moment, and nothing is erased.
        if (found.status === 'open') await engine.provider.closePayment(row);
        this.set(id, Payment.Due, { closes: null, session: '' });
      }
    }
    for (const id of ids("p.state='paid' AND bookings.state='" + State.Conflict + "'"))
      this.set(id, Payment.Refunding);
    for (const id of ids("p.state='refunding'")) await this.refund(id);
  }
  async refund(id) {
    const row = this.engine.row(id);
    if (row.payment !== Payment.Refunding) return;
    await this.engine.provider.refundPayment(row);
    this.set(id, Payment.Refunded);
  }
}
