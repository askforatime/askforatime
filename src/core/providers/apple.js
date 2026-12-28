import { b64, bytes } from '../crypto.js';
import { busyTimes } from '../icalendar.js';
import { child, children, parseXml } from '../xml.js';
import { isApple, lower, requestText } from './remote.js';

const HOME = 'https://caldav.icloud.com/';
const DAV = 'DAV:';
const CALDAV = 'urn:ietf:params:xml:ns:caldav';
const SERVER = 'http://calendarserver.org/ns/';
const NAMESPACES = `xmlns="${DAV}" xmlns:c="${CALDAV}" xmlns:s="${SERVER}"`;
const propfind = (props) =>
  `<?xml version="1.0" encoding="utf-8"?><propfind ${NAMESPACES}><prop>${props}</prop></propfind>`;
/** An instant in iCalendar's UTC form, 20270104T150000Z. */
const stamp = (t) => new Date(t).toISOString().replace(/[-:]|\.\d+/g, '');

/**
 * An owner's Apple calendars, read from iCloud over CalDAV with an app-specific password, which
 * is the only way Apple lets another service read them. Every calendar in the account counts,
 * including the ones it subscribes to, except those named in `skip`. It only ever reads.
 */
export class AppleCalendars {
  /**
   * @param account.account the Apple Account's email address.
   * @param account.password an app-specific password made at account.apple.com.
   * @param account.skip names (or paths) of calendars that should not block a time.
   * @param feed (url) => a CalendarFeed, for the calendars the account subscribes to.
   */
  constructor({ account, password, skip = [] }, zone, feed) {
    this.account = account;
    this.authorization = 'Basic ' + b64(bytes(account + ':' + password));
    this.skip = new Set(skip.map(lower));
    this.zone = zone;
    this.feed = feed;
    this.feeds = new Map();
  }
  async busy(from, to) {
    const calendars = (await this.list()).filter(
      (c) => !this.skip.has(lower(c.name)) && !this.skip.has(lower(c.path)),
    );
    const times = await Promise.all(
      calendars.map((c) => (c.source ? this.subscribed(c.source) : this).read(c, from, to)),
    );
    return times.flat();
  }
  subscribed(url) {
    if (!this.feeds.has(url)) this.feeds.set(url, this.feed(url));
    const feed = this.feeds.get(url);
    return { read: (_calendar, from, to) => feed.busy(from, to) };
  }
  /** The events of one calendar that touch from..to. */
  async read(calendar, from, to) {
    const responses = await this.ask('REPORT', calendar.url, {
      depth: 1,
      body: `<?xml version="1.0" encoding="utf-8"?><c:calendar-query ${NAMESPACES}><prop><c:calendar-data/></prop><c:filter><c:comp-filter name="VCALENDAR"><c:comp-filter name="VEVENT"><c:time-range start="${stamp(from)}" end="${stamp(to)}"/></c:comp-filter></c:comp-filter></c:filter></c:calendar-query>`,
    });
    return responses.flatMap(({ props }) => {
      const data = child(props, CALDAV, 'calendar-data')?.text;
      if (!data) throw Error('Missing calendar');
      return busyTimes(data, from, to, { zone: this.zone, account: this.account });
    });
  }
  /** Every calendar in the account that can hold events: its name, address, path and, if any, feed. */
  async list() {
    const home = await this.home();
    const responses = await this.ask('PROPFIND', home, {
      depth: 1,
      body: propfind(
        '<resourcetype/><displayname/><c:supported-calendar-component-set/><s:source/>',
      ),
    });
    const calendars = [];
    for (const { href, props } of responses) {
      const type = child(props, DAV, 'resourcetype');
      // An entry that doesn't say what it is could be a calendar, so it can't be passed over.
      if (!type) throw Error('Incomplete calendar list');
      const name = child(props, DAV, 'displayname')?.text.trim() ?? '';
      // The path stays the same when Apple moves an account to another of its servers.
      const url = this.address(href, home),
        path = new URL(url).pathname;
      if (child(type, SERVER, 'subscribed')) {
        const source = child(child(props, SERVER, 'source'), DAV, 'href')?.text.trim();
        if (!source) throw Error('Incomplete calendar list');
        calendars.push({ name, url, path, source });
      } else if (child(type, CALDAV, 'calendar')) {
        const kinds = children(
          child(props, CALDAV, 'supported-calendar-component-set'),
          CALDAV,
          'comp',
        ).map((c) => c.attributes.name);
        // A list of reminders is also a calendar here, and never holds an event.
        if (!kinds.length || kinds.includes('VEVENT')) calendars.push({ name, url, path });
      }
    }
    if (!calendars.length) throw Error('Incomplete calendar list');
    return calendars;
  }
  /** Where the account keeps its calendars. It doesn't move, so it is looked up once. */
  async home() {
    if (this.homeUrl) return this.homeUrl;
    const find = async (url, props, namespace, name) => {
      const [found] = await this.ask('PROPFIND', url, { depth: 0, body: propfind(props) });
      const href = child(child(found?.props, namespace, name), DAV, 'href')?.text.trim();
      if (!href) throw Error('Incomplete calendar list');
      return this.address(href, url);
    };
    const principal = await find(HOME, '<current-user-principal/>', DAV, 'current-user-principal');
    this.homeUrl = await find(principal, '<c:calendar-home-set/>', CALDAV, 'calendar-home-set');
    return this.homeUrl;
  }
  /** Resolves an address the server gave, which must still be Apple's: the password goes there. */
  address(href, base) {
    const url = new URL(href, base);
    if (url.protocol !== 'https:' || !isApple(url.hostname))
      throw Error('Invalid calendar address');
    return url.href;
  }
  /** One CalDAV request. Returns each answer's address and the properties the server found. */
  async ask(method, url, { depth, body }) {
    const { text, location } = await requestText(url, {
      method,
      body,
      stage: 'apple-availability',
      headers: {
        Authorization: this.authorization,
        Depth: String(depth),
        'Content-Type': 'application/xml; charset=utf-8',
      },
    });
    if (location !== undefined) throw Error('Invalid calendar address');
    const root = parseXml(text);
    if (root.name !== 'multistatus' || root.namespace !== DAV)
      throw Error('Incomplete calendar list');
    return children(root, DAV, 'response').map((response) => ({
      href: child(response, DAV, 'href')?.text.trim() ?? '',
      props: children(response, DAV, 'propstat')
        .find((p) => / 200( |$)/.test(child(p, DAV, 'status')?.text.trim() ?? ''))
        ?.children.find((c) => c.name === 'prop' && c.namespace === DAV),
    }));
  }
}
