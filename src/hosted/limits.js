import { Branding } from '../core/branding.js';
import { validEmail } from '../core/guests.js';
import { sign } from '../core/crypto.js';
import { MIN } from '../core/schedule.js';
import { deliver } from '../core/providers/resend.js';
import { letterHtml, letterText } from '../mail/render.js';
import { signingKey } from './session.js';

const HOUR = 60 * MIN;
/**
 * How many times may be asked for through the shared assistant address. Each one mails a guest
 * who may not know it was asked, so they are counted across every link.
 */
export const REQUEST_LIMITS = [
  { name: 'guest', window: 15 * MIN, most: 3 },
  { name: 'guest', window: 24 * HOUR, most: 10 },
  { name: 'service', window: HOUR, most: 200 },
];

/** Counts requests in the Directory object, which every link shares. Holds no address, only its key. */
export class RequestLimits {
  constructor(sql, clock = Date.now) {
    this.sql = sql;
    this.clock = clock;
    sql.exec(
      'CREATE TABLE IF NOT EXISTS requests(key TEXT PRIMARY KEY, n INTEGER NOT NULL, until INTEGER NOT NULL)',
    );
  }
  count(key) {
    return this.sql.exec('SELECT n FROM requests WHERE key=?', key).toArray()[0]?.n ?? 0;
  }
  add({ key, until }) {
    this.sql.exec(
      'INSERT INTO requests(key, n, until) VALUES(?, 1, ?) ON CONFLICT(key) DO UPDATE SET n=n+1',
      key,
      until,
    );
  }
  /**
   * Counts one request for a guest, named by guestKey(). Nothing is awaited, so two at once can't
   * both take the last place.
   * @returns `{ ticket }`, to give back if nothing was sent, or `{ refused }` with the limit's
   *   name. The first refusal of each window by the service limit also carries `alert`, a ticket
   *   to give back if telling the operator fails.
   */
  take(guest) {
    const now = this.clock();
    this.sql.exec('DELETE FROM requests WHERE until<=?', now);
    const counted = REQUEST_LIMITS.map(({ name, window, most }) => {
      const bucket = Math.floor(now / window);
      return {
        name,
        most,
        key: [name, window, bucket, name === 'guest' ? guest : ''].join(':'),
        until: (bucket + 1) * window,
      };
    });
    const full = counted.find(({ key, most }) => this.count(key) >= most);
    if (!full) {
      for (const one of counted) this.add(one);
      return { ticket: counted.map((c) => c.key) };
    }
    if (full.name !== 'service') return { refused: full.name };
    const alert = { key: 'alert:' + full.key, until: full.until };
    if (this.count(alert.key)) return { refused: full.name };
    this.add(alert);
    return { refused: full.name, alert: [alert.key] };
  }
  giveBack(ticket) {
    for (const key of ticket) this.sql.exec('UPDATE requests SET n=n-1 WHERE key=? AND n>0', key);
  }
}

/**
 * What a guest is counted under: a keyed hash of the mailbox their address reaches, so
 * dana+1@example.com is dana@example.com. Null when it isn't an address.
 */
export async function guestKey(serviceKey, value) {
  const address = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (!validEmail(address)) return null;
  const at = address.lastIndexOf('@'),
    host = address.slice(at + 1);
  let box = address.slice(0, at).split('+')[0];
  if (host === 'gmail.com' || host === 'googlemail.com') box = box.replaceAll('.', '');
  return sign(await signingKey(serviceKey, 'guest limit'), 'guest', box + '@' + host);
}

/** Tells the operator that the service limit was reached. Unbranded: it isn't Tim talking to a customer. */
export async function sendCeilingNotice(env, now = Date.now()) {
  const { most } = REQUEST_LIMITS.find((l) => l.name === 'service');
  const brand = new Branding({ OWNER_NAME: 'Ask for a time', THEME: 'plain' }),
    origin = 'https://' + env.APP_HOST;
  const lead =
    'Assistants asked for ' +
    most +
    ' times in an hour through the shared address, so it is refusing new requests until the hour ends.';
  const letter = {
    kind: 'notice',
    subject: 'The shared assistant address reached its hourly limit',
    preview: lead,
    heading: 'Hourly limit reached',
    title: 'The shared assistant address',
    status: 'Check',
    owner: 'Ask for a time',
    lead,
    items: [
      {
        name: 'mcp.' + env.HOSTED_DOMAIN,
        detail: 'Limit reached ' + new Date(now).toUTCString(),
        fix: 'If this is real use, raise the limit in src/hosted/limits.js. If not, look for one guest list or one link being targeted.',
      },
    ],
    note: 'Links, booking pages and personal assistant addresses are not affected.',
    action: { label: 'Check recent mail', href: 'https://resend.com/emails' },
    manage: null,
  };
  return deliver(env.RESEND_API_KEY, 'ceiling.' + env.APP_HOST + '.' + Math.floor(now / HOUR), {
    from: 'Ask for a time <' + env.MAIL_FROM + '>',
    to: [env.SUPPORT_EMAIL],
    subject: letter.subject,
    html: letterHtml(letter, { brand, origin }),
    text: letterText(letter, { brand }),
  });
}
