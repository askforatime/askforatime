import {
  availabilityError,
  interval,
  iso,
  parse,
  providerReason,
  request,
  RemoteError,
} from './remote.js';
import { AppleCalendars } from './apple.js';
import { CalendarFeed } from './feed.js';

const google = 'https://www.googleapis.com';
const graph = 'https://graph.microsoft.com/v1.0';

function graphTime(t) {
  if (t?.timeZone !== 'UTC' || !t.dateTime) throw Error('Incomplete calendar time');
  return t.dateTime.replace(/Z$/, '') + 'Z';
}

/**
 * When the owner is busy, read from every configured Google calendar group, Outlook mailbox,
 * Apple account and subscribed calendar. Any source that fails or answers incompletely closes availability.
 */
export class Availability {
  /**
   * @param report called after each read with every source ("google:<account>", "feed:<id>") and
   *   the RemoteError it failed with, or null, so an owner can be told which one needs them.
   */
  constructor(owner, tokens, zone, report) {
    this.report = report;
    this.sources = [
      ...owner.google.map((g) => 'google:' + g.account),
      ...owner.outlook.map((m) => 'outlook:' + m.mailbox),
      ...(owner.apple ?? []).map((a) => 'apple:' + a.account),
      ...(owner.feeds ?? []).map((f, i) => 'feed:' + (f.id ?? i)),
    ];
    this.owner = owner;
    this.tokens = tokens;
    const feed = (url) => new CalendarFeed(url, zone);
    this.apple = (owner.apple ?? []).map((a) => new AppleCalendars(a, zone, feed));
    this.feeds = (owner.feeds ?? []).map((f) => feed(f.url));
  }
  async busy(from, to) {
    const results = await Promise.allSettled([
      ...this.owner.google.map((group) =>
        (async () => {
          const ids = group.calendars.map((c) => c.calendar_id);
          if (!ids.length) throw Error('Empty Google calendar group');
          const result = await request(google + '/calendar/v3/freeBusy', {
            method: 'POST',
            token: await this.tokens.token('google', group.account),
            body: { timeMin: iso(from), timeMax: iso(to), items: ids.map((id) => ({ id })) },
          });
          if (parse(result.timeMin) > from || parse(result.timeMax) < to)
            throw Error('Incomplete availability range');
          return ids.flatMap((id) => {
            const c = result.calendars?.[id];
            if (c?.errors?.length)
              throw new RemoteError(
                200,
                'google-availability',
                providerReason(c.errors[0]?.reason),
              );
            if (!c || !Array.isArray(c.busy)) throw Error('Missing calendar');
            return c.busy.map((b) => interval(b.start, b.end));
          });
        })().catch((e) => {
          throw availabilityError(e, 'google');
        }),
      ),
      ...this.owner.outlook.map((mailbox) =>
        (async () => {
          const token = await this.tokens.token('outlook', mailbox.mailbox);
          const calendar = mailbox.calendar_id
            ? '/calendars/' + encodeURIComponent(mailbox.calendar_id)
            : '';
          let url =
            graph +
            '/users/' +
            encodeURIComponent(mailbox.mailbox) +
            calendar +
            '/calendarView?' +
            new URLSearchParams({
              startDateTime: iso(from),
              endDateTime: iso(to),
              $select: 'start,end,isCancelled,showAs',
              $top: '250',
            });
          const busy = [],
            seen = new Set();
          while (url) {
            if (
              new URL(url).origin !== 'https://graph.microsoft.com' ||
              seen.has(url) ||
              seen.size >= 100
            )
              throw Error('Incomplete calendar pages');
            seen.add(url);
            const page = await request(url, {
              token,
              headers: { Prefer: 'outlook.timezone="UTC"' },
            });
            if (!Array.isArray(page.value)) throw Error('Missing calendar');
            for (const item of page.value)
              if (item.isCancelled !== true && item.showAs !== 'free')
                busy.push(interval(graphTime(item.start), graphTime(item.end)));
            url = page['@odata.nextLink'];
          }
          return busy;
        })().catch((e) => {
          throw availabilityError(e, 'microsoft');
        }),
      ),
      ...this.apple.map((account) =>
        account.busy(from, to).catch((e) => {
          throw availabilityError(e, 'apple');
        }),
      ),
      ...this.feeds.map((feed) =>
        feed.busy(from, to).catch((e) => {
          throw availabilityError(e, 'feed');
        }),
      ),
    ]);
    this.report?.(
      results.map((result, i) => ({ source: this.sources[i], error: result.reason ?? null })),
    );
    const failed = results.find((result) => result.status === 'rejected');
    if (failed) throw failed.reason;
    return results.flatMap((result) => result.value);
  }
}
