import { busyTimes } from '../icalendar.js';
import { requestText } from './remote.js';

const FRESH = 5 * 60000;

/** The https address of a calendar link, or an error when it isn't one on the public web. */
export function feedAddress(text, base) {
  let url;
  try {
    url = new URL(String(text).replace(/^(webcals?|http):/i, 'https:'), base);
  } catch {
    throw Error('Invalid calendar address');
  }
  const host = url.hostname;
  if (
    url.protocol !== 'https:' ||
    url.port ||
    url.username ||
    url.password ||
    // Names only: no IP addresses, and nothing that lives on a private network.
    !/^(?=.*\.[a-z][a-z0-9-]+$)[a-z0-9.-]+$/i.test(host) ||
    /\.(local|localhost|internal|home|lan|arpa)$/i.test(host)
  )
    throw Error('Invalid calendar address');
  return url;
}

/**
 * A subscribed calendar: an iCalendar link somebody publishes, read without credentials. The
 * link itself can be a secret, so it never appears in an error. What it says is kept for five
 * minutes, so that paging through weeks doesn't fetch it again each time.
 */
export class CalendarFeed {
  constructor(url, zone) {
    this.url = url;
    this.zone = zone;
  }
  async busy(from, to) {
    return busyTimes(await this.read(), from, to, { zone: this.zone });
  }
  async read() {
    if (this.kept && this.kept.until > Date.now()) return this.kept.text;
    let url = feedAddress(this.url);
    for (let hops = 0; hops < 4; hops++) {
      const { text, location } = await requestText(url.href, {
        stage: 'feed-availability',
        headers: { Accept: 'text/calendar, */*;q=0.1' },
      });
      if (location === undefined) {
        this.kept = { text, until: Date.now() + FRESH };
        return text;
      }
      url = feedAddress(location, url);
    }
    throw Error('Invalid calendar address');
  }
}
