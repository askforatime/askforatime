import { interval, iso, lower, request } from './remote.js';

const GRAPH = 'https://graph.microsoft.com';

function graphTime(t) {
  if (t?.timeZone !== 'UTC' || !t.dateTime) throw Error('Incomplete calendar time');
  return t.dateTime.replace(/Z$/, '') + 'Z';
}

/**
 * One Outlook mailbox, read through Microsoft Graph. A mailbox checks its default calendar, or
 * the one in `calendar_id`. With a `skip` list it checks every calendar the account holds except
 * those, looked up at each read so that a new calendar counts at once.
 */
export class OutlookCalendars {
  /** @param token () => an access token for the mailbox's own account. */
  constructor({ mailbox, calendar_id: calendarId, skip }, token) {
    this.path = '/v1.0/users/' + encodeURIComponent(mailbox);
    this.calendarId = calendarId;
    this.skip = skip && new Set(skip.map(lower));
    this.token = token;
  }
  async busy(from, to) {
    const token = await this.token();
    if (!this.skip) return this.read(token, this.path, this.calendarId, from, to);
    const calendars = (await this.list(token)).filter((c) => !this.skip.has(lower(c.id)));
    const times = await Promise.all(
      calendars.map((c) => this.read(token, '/v1.0/me', c.id, from, to)),
    );
    return times.flat();
  }
  /** Every calendar of the signed-in account. */
  async list(token) {
    const calendars = await this.pages(
      GRAPH + '/v1.0/me/calendars?' + new URLSearchParams({ $select: 'id,name', $top: '100' }),
      token,
    );
    if (!calendars.length || !calendars.every((c) => c.id)) throw Error('Incomplete calendar list');
    return calendars.map(({ id, name }) => ({ id, name: name ?? '' }));
  }
  async read(token, path, calendarId, from, to) {
    const events = await this.pages(
      GRAPH +
        path +
        (calendarId ? '/calendars/' + encodeURIComponent(calendarId) : '') +
        '/calendarView?' +
        new URLSearchParams({
          startDateTime: iso(from),
          endDateTime: iso(to),
          $select: 'start,end,isCancelled,showAs',
          $top: '250',
        }),
      token,
    );
    return events
      .filter((item) => item.isCancelled !== true && item.showAs !== 'free')
      .map((item) => interval(graphTime(item.start), graphTime(item.end)));
  }
  /** Follows a list to its last page. */
  async pages(url, token) {
    const items = [],
      seen = new Set();
    while (url) {
      if (new URL(url).origin !== GRAPH || seen.has(url) || seen.size >= 100)
        throw Error('Incomplete calendar pages');
      seen.add(url);
      const page = await request(url, { token, headers: { Prefer: 'outlook.timezone="UTC"' } });
      if (!Array.isArray(page.value)) throw Error('Missing calendar');
      items.push(...page.value);
      url = page['@odata.nextLink'];
    }
    return items;
  }
}
