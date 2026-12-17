import { b64, bytes, seal, sign, unseal, url64 } from './crypto.js';
import { MIN } from './schedule.js';
import { recipients } from './guests.js';
import { Branding } from './branding.js';

const google = 'https://www.googleapis.com';
const graph = 'https://graph.microsoft.com/v1.0';
const oauth = 'https://oauth2.googleapis.com/token';
const iso = (t) => new Date(t).toISOString();
const mimeBase64 = (text) =>
  b64(bytes(text))
    .match(/.{1,76}/g)
    .join('\r\n');
const lower = (s) => String(s ?? '').toLowerCase();
const parse = (s) => {
  const t = Date.parse(s);
  if (!Number.isFinite(t)) throw Error('Invalid provider time');
  return t;
};
// These tokens may be returned to an authenticated trial operator. Provider messages,
// URLs, account identifiers, request IDs and raw response bodies must never be included.
const safeReasons = new Set([
  'invalid_grant',
  'invalid_client',
  'invalid_request',
  'unauthorized_client',
  'invalid_scope',
  'interaction_required',
  'consent_required',
  'access_denied',
  'forbidden',
  'notFound',
  'rateLimitExceeded',
  'userRateLimitExceeded',
  'quotaExceeded',
  'accessNotConfigured',
  'insufficientPermissions',
  'InvalidAuthenticationToken',
  'Authorization_RequestDenied',
  'ErrorAccessDenied',
  'ErrorInvalidUser',
  'MailboxNotEnabledForRESTAPI',
  'BadRequest',
  'ErrorInvalidRequest',
  'Request_BadRequest',
  'invalidArgument',
  'backendError',
  'unavailable',
]);
const providerReason = (value) => (safeReasons.has(value) ? value : 'rejected');
export class RemoteError extends Error {
  constructor(status, stage, reason) {
    super('Provider unavailable');
    this.status = status;
    this.diagnostic = [stage, status, reason].join('/');
  }
}
function stageOf(url) {
  const { hostname, pathname } = new URL(url);
  if (hostname === 'oauth2.googleapis.com') return 'google-refresh';
  if (hostname === 'login.microsoftonline.com') return 'microsoft-refresh';
  if (hostname === 'openidconnect.googleapis.com') return 'google-identity';
  if (hostname === 'graph.microsoft.com')
    return pathname.endsWith('/me') ? 'microsoft-identity' : 'microsoft-availability';
  if (hostname === 'www.googleapis.com' && pathname.endsWith('/freeBusy'))
    return 'google-availability';
  return 'provider-write';
}
const validations = new Map([
  ['Unexpected grant', 'grant-config'],
  ['Incomplete grant', 'grant-response'],
  ['Grant scope mismatch', 'scope'],
  ['Account mismatch', 'identity-mismatch'],
  ['Empty Google calendar group', 'empty-configuration'],
  ['Missing calendar', 'incomplete-calendar-response'],
  ['Incomplete availability range', 'coverage'],
  ['Invalid provider time', 'time-format'],
  ['Incomplete calendar time', 'time-format'],
  ['Invalid busy interval', 'busy-range'],
  ['Incomplete calendar pages', 'pagination'],
]);
function availabilityError(error, provider) {
  if (error instanceof RemoteError) return error;
  return new RemoteError(
    0,
    provider + '-validation',
    validations.get(error?.message) ?? 'internal',
  );
}
function transportReason(error) {
  const message = String(error?.message ?? '').toLowerCase();
  if (['TimeoutError', 'AbortError'].includes(error?.name) || /time.?out|timed out/.test(message))
    return 'timeout';
  if (/invalid redirect|redirect mode/.test(message)) return 'unsupported-redirect';
  if (/abortsignal|abort signal|signal.+type/.test(message)) return 'unsupported-signal';
  if (
    /different request|request context|current request|io context|i\/o context|outside.*handler/.test(
      message,
    )
  )
    return 'request-context';
  if (/transaction|concurrency|input gate|output gate/.test(message)) return 'object-gate';
  if (/resource limit|cpu|subrequest|too many|exceeded.*limit/.test(message))
    return 'runtime-limit';
  if (/certificate|ssl|tls/.test(message)) return 'tls';
  if (/name resolution|dns|resolve host|enotfound/.test(message)) return 'dns';
  if (/disconnect|connection lost|connection reset|econnreset/.test(message))
    return 'connection-lost';
  if (/forbidden|not permitted|disallow|blocked/.test(message)) return 'egress-denied';
  if (/connection refused|econnrefused/.test(message)) return 'connection-refused';
  if (/cancel/.test(message)) return 'request-cancelled';
  if (/internal error/.test(message)) return 'runtime-internal';
  if (/fetch failed|network|failed to fetch/.test(message)) return 'fetch-failed';
  if (error?.name === 'TypeError') return 'unclassified-type';
  if (error?.name === 'ReferenceError') return 'unclassified-reference';
  return 'unclassified-transport';
}
async function request(url, { method = 'GET', token, body, headers = {} } = {}) {
  const stage = stageOf(url);
  const options = { method, redirect: 'manual', headers: { ...headers } };
  if (token) options.headers.Authorization = 'Bearer ' + token;
  if (body instanceof URLSearchParams) {
    options.headers['Content-Type'] = 'application/x-www-form-urlencoded';
    options.body = body.toString();
  } else if (body !== undefined) {
    options.body = JSON.stringify(body);
    options.headers['Content-Type'] = 'application/json';
  }
  let response, deadline;
  try {
    const controller = new AbortController();
    options.signal = controller.signal;
    deadline = setTimeout(() => controller.abort(), 12000);
  } catch (error) {
    throw new RemoteError(0, stage, 'deadline-setup');
  }
  try {
    response = await fetch(url, options);
  } catch (error) {
    throw new RemoteError(0, stage, transportReason(error));
  } finally {
    clearTimeout(deadline);
  }
  if (response.status >= 300 && response.status < 400)
    throw new RemoteError(response.status, stage, 'redirect');
  if (!response.ok) {
    let error;
    try {
      error = (await response.json())?.error;
    } catch {}
    const reason = providerReason(
      typeof error === 'string' ? error : (error?.errors?.[0]?.reason ?? error?.code),
    );
    throw new RemoteError(response.status, stage, reason);
  }
  if (response.status === 204) return null;
  try {
    return await response.json();
  } catch {
    throw new RemoteError(response.status, stage, 'invalid-json');
  }
}
function interval(start, end) {
  const a = parse(start),
    b = parse(end);
  if (a >= b) throw Error('Invalid busy interval');
  return [a, b];
}
function graphTime(t) {
  if (t?.timeZone !== 'UTC' || !t.dateTime) throw Error('Incomplete calendar time');
  return t.dateTime.replace(/Z$/, '') + 'Z';
}
export class Providers {
  constructor(env, sql, keypair) {
    this.owner = JSON.parse(env.OWNER_CONFIG_JSON);
    this.brand = new Branding(env);
    this.clients = JSON.parse(env.OAUTH_CLIENTS_JSON);
    this.grants = JSON.parse(env.OAUTH_GRANTS_JSON ?? '{}');
    this.sql = sql;
    this.keys = keypair;
    this.cache = new Map();
    this.refreshing = new Map();
    this.destination = this.owner.destination;
    const writers = this.owner.google.filter((g) =>
      g.calendars.some((c) => lower(c.calendar_id) === lower(this.destination)),
    );
    this.owner.outlook ??= [];
    if (writers.length !== 1) throw Error('Incomplete booking calendar configuration');
    this.writer = writers[0].account;
  }
  async token(provider, account) {
    const key = provider + ':' + account,
      cached = this.cache.get(key);
    if (cached && cached.expires > Date.now() + 90000) return cached.access;
    if (!this.refreshing.has(key)) {
      this.refreshing.set(
        key,
        this.refresh(provider, account, key).finally(() => this.refreshing.delete(key)),
      );
    }
    return this.refreshing.get(key);
  }
  async refresh(provider, account, key) {
    const g = this.grants[key],
      googleAccount = provider === 'google';
    const client = this.clients[googleAccount ? 'google' : 'microsoft'];
    const authority = googleAccount
      ? oauth
      : 'https://login.microsoftonline.com/' + client.tenant_id + '/oauth2/v2.0/token';
    if (
      !g?.refresh ||
      !g.subject ||
      g.client !== client.client_id ||
      g.authority !== authority ||
      (!googleAccount && !/^[0-9a-f-]{36}$/i.test(client.tenant_id))
    )
      throw Error('Unexpected grant');
    const { signing, storage } = await this.keys;
    const label = key + ':' + (await sign(signing, 'seed', g.refresh));
    const prev = this.sql.exec('SELECT value FROM grants WHERE label=?', label).toArray()[0];
    const refresh = prev ? await unseal(storage, label, prev.value) : g.refresh;
    const fields = new URLSearchParams({
      grant_type: 'refresh_token',
      client_id: client.client_id,
      refresh_token: refresh,
    });
    if (googleAccount) fields.set('client_secret', client.client_secret);
    const result = await request(authority, { method: 'POST', body: fields });
    if (result.refresh_token) {
      const encrypted = await seal(storage, label, result.refresh_token);
      this.sql.exec('INSERT OR REPLACE INTO grants(label,value) VALUES(?,?)', label, encrypted);
    }
    if (!result.access_token || !(result.expires_in > 0) || lower(result.token_type) !== 'bearer')
      throw Error('Incomplete grant');
    const scopes = new Set((result.scope ?? g.scopes.join(' ')).split(' '));
    if (googleAccount && scopes.has('email'))
      scopes.add('https://www.googleapis.com/auth/userinfo.email');
    if (!g.scopes.every((s) => scopes.has(s))) throw Error('Grant scope mismatch');
    const user = await request(
      googleAccount
        ? 'https://openidconnect.googleapis.com/v1/userinfo'
        : graph + '/me?$select=id,mail,userPrincipalName',
      { token: result.access_token },
    );
    const match = googleAccount
      ? user.email_verified === true &&
        lower(user.email) === lower(account) &&
        user.sub === g.subject
      : [user.mail, user.userPrincipalName].map(lower).includes(lower(account)) &&
        user.id === g.subject;
    if (!match) throw Error('Account mismatch');
    this.cache.set(key, {
      access: result.access_token,
      expires: Date.now() + result.expires_in * 1000,
    });
    return result.access_token;
  }
  async busy(from, to) {
    const results = await Promise.allSettled([
      ...this.owner.google.map((group) =>
        (async () => {
          const ids = group.calendars.map((c) => c.calendar_id);
          if (!ids.length) throw Error('Empty Google calendar group');
          const result = await request(google + '/calendar/v3/freeBusy', {
            method: 'POST',
            token: await this.token('google', group.account),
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
          const token = await this.token('outlook', mailbox.mailbox);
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
    ]);
    const failed = results.find((result) => result.status === 'rejected');
    if (failed) throw failed.reason;
    return results.flatMap((result) => result.value);
  }
  async calendar(method, suffix, body, etag) {
    return request(
      google +
        '/calendar/v3/calendars/' +
        encodeURIComponent(this.destination) +
        '/events' +
        suffix,
      {
        token: await this.token('google', this.writer),
        method,
        body,
        headers: etag ? { 'If-Match': etag } : {},
      },
    );
  }
  async get(id) {
    try {
      return await this.calendar('GET', '/' + id);
    } catch (error) {
      if ([404, 410].includes(error.status)) return null;
      throw error;
    }
  }
  async create(row) {
    try {
      return await this.calendar('POST', '?conferenceDataVersion=1', {
        id: row.id,
        start: { dateTime: iso(row.start) },
        end: { dateTime: iso(row.start + row.minutes * MIN) },
        summary: this.brand.title,
        visibility: 'private',
        transparency: 'opaque',
        guestsCanInviteOthers: false,
        conferenceData: {
          createRequest: { requestId: row.id, conferenceSolutionKey: { type: 'hangoutsMeet' } },
        },
      });
    } catch (error) {
      if (error.status === 409) return this.get(row.id);
      throw error;
    }
  }
  assertSlot(row, event, start) {
    if (
      event?.id !== row.id ||
      event.status !== 'confirmed' ||
      lower(event.organizer?.email) !== lower(this.destination) ||
      parse(event.start.dateTime) !== start ||
      parse(event.end.dateTime) !== start + row.minutes * MIN ||
      !event.etag
    )
      throw Error('Event changed');
  }
  discardable(row, event, expired) {
    if (!event || event.status !== 'confirmed') return false;
    this.assertSlot(row, event, row.start);
    const create = event.conferenceData?.createRequest;
    return (
      !event.attendeesOmitted &&
      !(event.attendees ?? []).length &&
      (expired || (create?.requestId === row.id && create?.status?.statusCode === 'failure'))
    );
  }
  async discard(row, event, expired) {
    if (!event || event.status === 'cancelled') return;
    if (!this.discardable(row, event, expired)) throw Error('Pending event changed');
    try {
      await this.calendar('DELETE', '/' + row.id + '?sendUpdates=none', undefined, event.etag);
    } catch (error) {
      if (![404, 410].includes(error.status)) throw error;
    }
  }
  check(row, event, start, { guest = false, manage } = {}) {
    this.assertSlot(row, event, start);
    const c = event.conferenceData,
      create = c?.createRequest;
    if (
      !c ||
      (create?.requestId === row.id && (!create.status || create.status.statusCode === 'pending'))
    )
      return null;
    if (create && (create.requestId !== row.id || create.status?.statusCode !== 'success'))
      throw Error('Unexpected conference');
    if (c.conferenceSolution?.key?.type !== 'hangoutsMeet')
      throw Error('Unexpected conference type');
    const video = c.entryPoints?.find((e) => e.entryPointType === 'video')?.uri;
    if (
      !video ||
      !/^https:\/\/meet\.google\.com\/[a-z0-9-]+$/i.test(video) ||
      (row.meet && video !== row.meet)
    )
      throw Error('Unexpected meeting URL');
    const attendees = (event.attendees ?? []).map((a) => lower(a.email));
    const expected = recipients(row);
    if (
      event.attendeesOmitted ||
      attendees.some((a) => !expected.includes(a) && a !== lower(this.destination))
    )
      throw Error('Unexpected guest');
    if (
      guest &&
      (!expected.every((address) => attendees.includes(address)) ||
        !event.description?.includes(manage))
    )
      throw Error('Incomplete invitation');
    return video;
  }
  async invite(row, event, manage) {
    if (!this.check(row, event, row.start)) return null;
    if (
      !recipients(row).every((address) =>
        (event.attendees ?? []).some((a) => lower(a.email) === address),
      )
    ) {
      const note = (row.discussion ?? '')
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;');

      event = await this.calendar(
        'PATCH',
        '/' + row.id + '?conferenceDataVersion=1&sendUpdates=all',
        {
          attendees: recipients(row).map((email) => ({ email })),
          guestsCanInviteOthers: false,
          description:
            (note ? 'Discussion: ' + note + '\n\n' : '') +
            'Reschedule or cancel this booking: ' +
            manage,
        },
        event.etag,
      );
    }
    return this.check(row, event, row.start, { guest: true, manage }) ? event : null;
  }
  async move(row, event, manage) {
    if (parse(event?.start?.dateTime) === row.target) {
      if (!this.check(row, event, row.target, { guest: true, manage }))
        throw Error('Unverified conference');
      return event;
    }
    if (!this.check(row, event, row.start, { guest: true, manage }))
      throw Error('Unverified original');
    const result = await this.calendar(
      'PATCH',
      '/' + row.id + '?conferenceDataVersion=1&sendUpdates=all',
      {
        start: { dateTime: iso(row.target) },
        end: { dateTime: iso(row.target + row.minutes * MIN) },
      },
      event.etag,
    );
    if (!this.check(row, result, row.target, { guest: true, manage }))
      throw Error('Unverified change');
    return result;
  }
  async cancel(row, event, manage) {
    if (!event || event.status === 'cancelled') return;
    if (!this.check(row, event, row.start, { guest: true, manage }))
      throw Error('Unverified event');
    try {
      await this.calendar('DELETE', '/' + row.id + '?sendUpdates=all', undefined, event.etag);
    } catch (error) {
      if (![404, 410].includes(error.status)) throw error;
    }
  }
  async mail(row, kind, event, url) {
    const cancelled = kind === 'cancelled',
      reminder = kind === 'reminder',
      zone = row.guest_zone || this.brand.zone,
      confirm = kind === 'confirm';
    const date = new Intl.DateTimeFormat('en-US', {
      dateStyle: 'full',
      timeStyle: 'short',
      timeZone: zone,
    }).format(row.start);
    const call = this.brand.titleInSentence;
    const text =
      (confirm
        ? (row.agent ? 'An assistant (' + row.agent + ')' : 'An assistant') +
          ' asked to book ' +
          call +
          ' for you. Nothing is scheduled until you confirm.'
        : cancelled
          ? 'Your call has been canceled.'
          : reminder
            ? 'This is your reminder for your ' + call + '.'
            : 'Your ' + call + ' is scheduled.') +
      '\n\n' +
      date +
      ' (' +
      zone +
      ')' +
      (confirm
        ? '\n\nConfirm or decline: ' +
          url +
          '\n\nIf you did not ask for this, ignore this message and the hold will lapse.'
        : cancelled
          ? ''
          : '\n\nJoin Google Meet: ' + row.meet + '\n\nReschedule or cancel: ' + url);
    const subject =
      {
        confirmed: 'Invitation',
        rescheduled: 'Updated invitation',
        cancelled: 'Canceled',
        reminder: 'Reminder',
        confirm: 'Please confirm',
      }[kind] +
      ': ' +
      this.brand.title;
    const headers = [
      'From: ' + this.destination,
      'To: ' + recipients(row).join(',\r\n '),
      'Subject: ' + subject,
      'Message-ID: <booking.' +
        row.id +
        '.' +
        row.revision +
        '.' +
        kind +
        '@' +
        this.destination.split('@')[1] +
        '>',
      'MIME-Version: 1.0',
    ];
    let content = headers
      .concat([
        'Content-Type: text/plain; charset=UTF-8',
        'Content-Transfer-Encoding: base64',
        '',
        mimeBase64(text),
      ])
      .join('\r\n');
    if (!cancelled && !reminder && !confirm) {
      if (!this.check(row, event, row.start, { guest: true, manage: url }))
        throw Error('Unverified invitation');
      const uid = event?.iCalUID;
      if (!uid || /[\r\n]/.test(uid)) throw Error('Missing calendar identity');
      const dateICS = (t) =>
        iso(t)
          .replace(/[-:]/g, '')
          .replace(/\.\d{3}/, '');
      const escaped = (s) =>
        s.replaceAll('\\', '\\\\').replaceAll(';', '\\;').replaceAll(',', '\\,');
      const lines = [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//' + this.brand.owner.replace(/[^\w .-]/g, '') + '//Booking//EN',
        'METHOD:REQUEST',
        'BEGIN:VEVENT',
        'UID:' + escaped(uid),
        'DTSTAMP:' + dateICS(parse(event.updated)),
        'SEQUENCE:' + Number(event.sequence ?? 0),
        'DTSTART:' + dateICS(row.start),
        'DTEND:' + dateICS(row.start + row.minutes * MIN),
        'SUMMARY:' + escaped(this.brand.title),
        'ORGANIZER:mailto:' + this.destination,
        ...recipients(row).map((address) => 'ATTENDEE;RSVP=TRUE:mailto:' + address),
        'LOCATION:' + row.meet,
        'DESCRIPTION:' + escaped('Manage your booking: ' + url),
        'END:VEVENT',
        'END:VCALENDAR',
      ];
      const ics = lines.map((l) => l.match(/.{1,72}/gu).join('\r\n ')).join('\r\n') + '\r\n';
      const boundary = 'booking-' + row.id;
      content = headers
        .concat([
          'Content-Type: multipart/mixed; boundary="' + boundary + '"',
          '',
          '--' + boundary,
          'Content-Type: text/plain; charset=UTF-8',
          'Content-Transfer-Encoding: base64',
          '',
          mimeBase64(text),
          '--' + boundary,
          'Content-Type: text/calendar; charset=UTF-8; method=REQUEST',
          'Content-Disposition: attachment; filename="invitation.ics"',
          'Content-Transfer-Encoding: base64',
          '',
          mimeBase64(ics),
          '--' + boundary + '--',
          '',
        ])
        .join('\r\n');
    }
    let token;
    try {
      token = await this.token('google', this.writer);
    } catch (error) {
      error.beforeSend = true;
      throw error;
    }
    const result = await request('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
      method: 'POST',
      token,
      body: { raw: url64(bytes(content)) },
    });
    if (!result.id) throw Error('Missing email receipt');
    return result.id;
  }
}
