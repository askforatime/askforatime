import { seal, unseal } from '../core/crypto.js';
import { Availability } from '../core/providers/availability.js';
import { AppleCalendars } from '../core/providers/apple.js';
import { feedAddress } from '../core/providers/feed.js';
import { OAuthGrants } from '../core/providers/grants.js';
import { OutlookCalendars } from '../core/providers/outlook.js';
import { lower } from '../core/providers/remote.js';
import { GOOGLE_BUSY_SCOPES, GOOGLE_SCOPES } from './google.js';
import { MICROSOFT_SCOPES, tokenAddress } from './microsoft.js';

const WEEK = 7 * 86400000;
/** The most calendars one owner can connect, so a page of times never waits on hundreds. */
export const MAX_CONNECTIONS = 20;
const GOOGLE_TOKEN = 'https://oauth2.googleapis.com/token';

export const Kind = { Google: 'google', Microsoft: 'outlook', Apple: 'apple', Feed: 'feed' };
/** Why a calendar was not connected. The account page has the words for each. */
export const Problem = {
  Unreadable: 'unreadable',
  ApplePassword: 'apple-password',
  Address: 'address',
  Unknown: 'unknown-calendar',
  Already: 'already',
  Full: 'full',
};

const freshId = () => crypto.randomUUID().replaceAll('-', '').slice(0, 12);
const sealLabel = (id) => 'hosted calendar ' + id;

/**
 * The calendars an owner connects beyond their main Google one: more Google accounts, more
 * calendars in an account, Apple accounts and calendar links. They are kept in the owner's
 * record, each secret (a Google grant, an Apple password, a link) sealed with the owner's own
 * key, and handed to the booking service in the shape a self-hoster writes in owner.json.
 *
 * A calendar is read once before it is kept, so one that can't be read is never connected and
 * never closes the owner's link.
 */
export class Connections {
  /** @param owner the HostedOwner whose record holds the connections. */
  constructor(owner) {
    this.owner = owner;
  }
  get list() {
    return this.owner.record?.connections ?? [];
  }
  async storageKey() {
    return (await this.owner.keys(this.owner.record.id)).storage;
  }
  async secretOf(connection) {
    return unseal(await this.storageKey(), sealLabel(connection.id), connection.secret);
  }

  /** Adds another Google account, or renews the access of one already here. */
  async addGoogle({ subject, email, refresh }) {
    const { record } = this.owner;
    if (subject === record.subject) return { problem: Problem.Already };
    const known = this.list.find((c) => c.kind === Kind.Google && c.subject === subject);
    return this.keep({
      ...known,
      kind: Kind.Google,
      name: email,
      subject,
      account: email,
      calendars: known?.calendars ?? [],
      secret: refresh,
    });
  }
  /** Adds a Microsoft account with every calendar it holds, or renews the access of one here. */
  async addMicrosoft({ subject, tenant, email, refresh }) {
    const known = this.list.find((c) => c.kind === Kind.Microsoft && c.subject === subject);
    const connection = {
      ...known,
      kind: Kind.Microsoft,
      name: email,
      subject,
      tenant,
      account: email,
      skip: known?.skip ?? [],
      secret: refresh,
    };
    try {
      const tokens = await this.tokens(this.grants([connection], [refresh]));
      const items = await new OutlookCalendars({ mailbox: email }).list(
        await tokens.token('outlook', email),
      );
      connection.items = items.map(({ id, name }) => ({ name, path: id }));
    } catch (error) {
      console.error('Calendar not connected:', error?.diagnostic ?? error?.name);
      return { problem: Problem.Unreadable };
    }
    return this.keep(connection);
  }
  /** Adds one more calendar, by its ID, to the main Google account or a connected one. */
  async addGoogleCalendar(account, calendar) {
    const { record } = this.owner;
    calendar = String(calendar ?? '').trim();
    if (!/^[^\s@]+@[^\s@]+$/.test(calendar) || calendar.length > 300)
      return { problem: Problem.Unknown };
    const connection = this.list.find((c) => c.kind === Kind.Google && c.account === account);
    if (!connection && account !== record.email) return { problem: Problem.Unknown };
    const calendars = connection ? connection.calendars : (record.calendars ?? []);
    if ([account, ...calendars].some((c) => lower(c) === lower(calendar)))
      return { problem: Problem.Already };
    if (this.count >= MAX_CONNECTIONS) return { problem: Problem.Full };
    const problem = await this.unreadable({
      google: [{ account, calendars: [{ calendar_id: calendar }] }],
    });
    if (problem) return { problem };
    // The read above let other changes in, so the list is taken again as it is now.
    if (connection)
      this.change(connection.id, (c) => ({ ...c, calendars: [...c.calendars, calendar] }));
    else this.owner.update({ calendars: [...(this.owner.record.calendars ?? []), calendar] });
    return { id: connection?.id ?? 'main' };
  }
  /** Adds an Apple account, or replaces the password of one already here. */
  async addApple(account, password) {
    account = lower(account).trim();
    // Apple shows the password as xxxx-xxxx-xxxx-xxxx. Its hyphens and spaces don't matter.
    const letters = String(password ?? '').replace(/[\s-]/g, '');
    if (!/^[^\s@:]+@[^\s@:]+$/.test(account) || !/^[a-z]{16}$/i.test(letters))
      return { problem: Problem.ApplePassword };
    password = letters.toLowerCase().match(/.{4}/g).join('-');
    const known = this.list.find((c) => c.kind === Kind.Apple && c.account === account);
    let items;
    try {
      items = await new AppleCalendars({ account, password }).list();
    } catch (error) {
      return { problem: error?.status === 401 ? Problem.ApplePassword : Problem.Unreadable };
    }
    return this.keep({
      ...known,
      kind: Kind.Apple,
      name: account,
      account,
      items: items.map(({ name, path, source }) => ({ name, path, subscribed: !!source })),
      skip: known?.skip ?? [],
      secret: password,
    });
  }
  /** Adds a calendar somebody publishes as a link. The link may be a secret, so it is sealed. */
  async addFeed(link, name) {
    let url;
    try {
      url = feedAddress(String(link ?? '').trim());
    } catch {
      return { problem: Problem.Address };
    }
    for (const c of this.list)
      if (c.kind === Kind.Feed && (await this.secretOf(c)) === url.href)
        return { problem: Problem.Already };
    return this.keep({
      kind: Kind.Feed,
      name:
        String(name ?? '')
          .trim()
          .slice(0, 60) || url.hostname,
      secret: url.href,
    });
  }
  /** Which calendars of an Apple or Microsoft account count: those in `paths`. New ones always count. */
  choose(id, paths) {
    this.change(id, (c) =>
      c.items ? { ...c, skip: c.items.map((i) => i.path).filter((p) => !paths.includes(p)) } : c,
    );
  }
  /**
   * Stops checking a calendar and forgets its secret. `calendar` removes only that calendar of a
   * Google account. Returns the Google grant that is no longer needed, for the caller to revoke.
   */
  async remove(id, calendar) {
    if (id === 'main') {
      const calendars = (this.owner.record.calendars ?? []).filter((c) => c !== calendar);
      this.owner.update({ calendars });
      return null;
    }
    const connection = this.list.find((c) => c.id === id);
    if (!connection) return null;
    if (calendar) {
      this.change(id, (c) => ({ ...c, calendars: c.calendars?.filter((x) => x !== calendar) }));
      return null;
    }
    const grant = connection.kind === Kind.Google ? await this.secretOf(connection) : null;
    this.owner.update({ connections: this.list.filter((c) => c.id !== id) });
    this.forgetGrant(connection);
    return grant && { subject: connection.subject, refresh: grant };
  }

  /** Deletes the newer grant a provider handed out while the calendar was connected. */
  forgetGrant({ kind, account }) {
    if (kind !== Kind.Google && kind !== Kind.Microsoft) return;
    const prefix = kind + ':' + account + ':';
    this.owner.storage.sql.exec(
      'DELETE FROM grants WHERE substr(label,1,?)=?',
      prefix.length,
      prefix,
    );
  }
  get count() {
    const extra = (c) => c.calendars?.length ?? 0;
    return this.list.reduce((n, c) => n + 1 + extra(c), 0) + extra(this.owner.record);
  }
  change(id, edit) {
    this.owner.update({ connections: this.list.map((c) => (c.id === id ? edit(c) : c)) });
  }
  /** Reads the calendar once, then stores it with its secret sealed. */
  async keep(connection) {
    if (!connection.id && this.count >= MAX_CONNECTIONS) return { problem: Problem.Full };
    const id = connection.id ?? freshId();
    const entry = {
      ...connection,
      id,
      secret: await seal(await this.storageKey(), sealLabel(id), connection.secret),
    };
    const problem = await this.unreadable(this.config([entry], [connection.secret]), {
      ...this.grants([entry], [connection.secret]),
    });
    if (problem) return { problem };
    this.owner.update({ connections: [...this.list.filter((c) => c.id !== id), entry] });
    this.owner.clearHealth(sourceOf(entry));
    return { id };
  }
  /** The owner's access tokens, with `grants` added to the ones already kept. */
  async tokens(grants) {
    const { owner } = this,
      settings = await owner.settings();
    await owner.app(); // Makes the table a rotated grant is kept in.
    return new OAuthGrants(
      {
        ...settings,
        OAUTH_GRANTS_JSON: JSON.stringify({ ...JSON.parse(settings.OAUTH_GRANTS_JSON), ...grants }),
      },
      owner.storage.sql,
      owner.keys(owner.record.id),
    );
  }
  /** Tries to read the coming week. Returns why it couldn't, or nothing. */
  async unreadable(config, grants) {
    const tokens = await this.tokens(grants);
    const now = Date.now();
    try {
      await new Availability(
        { google: [], outlook: [], ...config },
        tokens,
        this.owner.record.settings.zone,
      ).busy(now, now + WEEK);
    } catch (error) {
      console.error('Calendar not connected:', error?.diagnostic ?? error?.name);
      return error?.diagnostic?.endsWith('/notFound') ? Problem.Unknown : Problem.Unreadable;
    }
  }

  /** The connections as OWNER_CONFIG_JSON names them. */
  config(list, secrets) {
    const of = (kind) => list.map((c, i) => [c, secrets[i]]).filter(([c]) => c.kind === kind);
    return {
      google: of(Kind.Google).map(([c]) => ({
        account: c.account,
        calendars: [c.account, ...c.calendars].map((calendar_id) => ({ calendar_id })),
      })),
      outlook: of(Kind.Microsoft).map(([c]) => ({ mailbox: c.account, skip: c.skip })),
      apple: of(Kind.Apple).map(([c, password]) => ({
        account: c.account,
        password,
        skip: c.skip,
      })),
      feeds: of(Kind.Feed).map(([c, url]) => ({ url, id: c.id })),
    };
  }
  /** The Google and Microsoft connections' grants as OAUTH_GRANTS_JSON names them. */
  grants(list, secrets) {
    const { env } = this.owner;
    return Object.fromEntries(
      list
        .map((c, i) => [c, secrets[i]])
        .filter(([c]) => c.kind === Kind.Google || c.kind === Kind.Microsoft)
        .map(([c, refresh]) => [
          sourceOf(c),
          {
            subject: c.subject,
            refresh,
            ...(c.kind === Kind.Google
              ? {
                  client: env.GOOGLE_CLIENT_ID,
                  authority: GOOGLE_TOKEN,
                  scopes: GOOGLE_BUSY_SCOPES,
                }
              : {
                  client: env.MICROSOFT_CLIENT_ID,
                  tenant: c.tenant,
                  authority: tokenAddress(c.tenant),
                  scopes: MICROSOFT_SCOPES,
                }),
          },
        ]),
    );
  }
  /** Everything the booking service needs to check every calendar: its config and its grants. */
  async settings(record, mainRefresh) {
    const list = record.connections ?? [],
      secrets = await Promise.all(list.map((c) => this.secretOf(c)));
    const { google, ...rest } = this.config(list, secrets);
    const main = [record.email, ...(record.calendars ?? [])];
    return {
      config: {
        destination: record.email,
        google: [
          { account: record.email, calendars: main.map((calendar_id) => ({ calendar_id })) },
          ...google,
        ],
        ...rest,
      },
      grants: {
        ...this.grants(list, secrets),
        ['google:' + record.email]: {
          subject: record.subject,
          client: this.owner.env.GOOGLE_CLIENT_ID,
          authority: GOOGLE_TOKEN,
          refresh: mainRefresh,
          scopes: GOOGLE_SCOPES,
        },
      },
    };
  }
  /** The connections for the account page: what is checked and what can't be read, no secrets. */
  describe() {
    const { record } = this.owner,
      health = this.owner.health;
    return [
      {
        id: 'main',
        kind: Kind.Google,
        name: record.email,
        calendars: record.calendars ?? [],
        source: 'google:' + record.email,
        failing: health['google:' + record.email]?.since,
      },
      ...this.list.map((c) => ({
        id: c.id,
        kind: c.kind,
        name: c.name,
        calendars: c.calendars ?? [],
        items: (c.items ?? []).map((i) => ({ ...i, on: !c.skip.includes(i.path) })),
        source: sourceOf(c),
        failing: health[sourceOf(c)]?.since,
      })),
    ];
  }
}

/** The name Availability reports a connection under. */
const sourceOf = (c) => c.kind + ':' + (c.kind === Kind.Feed ? c.id : c.account);
