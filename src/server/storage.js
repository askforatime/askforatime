import { chmodSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/** The longest wait one timer can hold, a little under 25 days. */
const LONGEST = 2 ** 31 - 1;
const RETRY = 60000;

/**
 * What the booking service uses of a Durable Object's storage, over one SQLite file: `sql.exec`,
 * `transactionSync` and one alarm. Like a Durable Object there is only ever one of it: the file
 * stays locked while it is open, so a second server can't book the same times.
 *
 * The alarm lives in memory. `BookingEngine.alarm()` works out from the ledger what is due, so
 * running it once at the start picks up whatever a stopped server missed.
 */
export class FileStorage {
  constructor(path) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    this.db = new DatabaseSync(path);
    this.db.exec('PRAGMA locking_mode=EXCLUSIVE; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL');
    this.db.exec('BEGIN IMMEDIATE; COMMIT');
    // It holds the owner's sign-ins and the key they are sealed with.
    if (path !== ':memory:') chmodSync(path, 0o600);
    this.sql = {
      exec: (query, ...args) => {
        const rows = this.db.prepare(query).all(...args);
        return { toArray: () => rows };
      },
    };
    this.due = null;
  }
  transactionSync(work) {
    this.db.exec('BEGIN');
    try {
      const result = work();
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }
  /** Names what the alarm runs, and runs it now for anything that came due while stopped. */
  onAlarm(work) {
    this.work = work;
    return this.ring();
  }
  async getAlarm() {
    return this.due;
  }
  async setAlarm(time) {
    this.due = time;
    clearTimeout(this.timer);
    this.timer = setTimeout(
      () => (Date.now() < time ? this.setAlarm(time) : this.ring()),
      Math.min(LONGEST, Math.max(0, time - Date.now())),
    );
  }
  async ring() {
    this.due = null;
    try {
      await this.work();
    } catch (error) {
      console.error('Alarm failed:', error?.diagnostic ?? error?.name);
      if (!this.closed) await this.setAlarm(Date.now() + RETRY);
    }
  }
  close() {
    this.closed = true;
    clearTimeout(this.timer);
    this.db.close();
  }
}
