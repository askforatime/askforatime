/** One calendar's events, each with a Meet link from the start. */
function changeEvent(google, { method, body, headers }, calendar, id) {
  const sent = body ? JSON.parse(body) : {},
    known = google.events.get(id);
  if (method === 'POST') {
    const event = {
      ...sent,
      status: 'confirmed',
      organizer: { email: calendar },
      iCalUID: sent.id + '@google.com',
      updated: new Date().toISOString(),
      sequence: 0,
      etag: '"1"',
      conferenceData: {
        conferenceSolution: { key: { type: 'hangoutsMeet' } },
        createRequest: { ...sent.conferenceData.createRequest, status: { statusCode: 'success' } },
        entryPoints: [{ entryPointType: 'video', uri: 'https://meet.google.com/abc-defg-hij' }],
      },
    };
    google.events.set(sent.id, event);
    return Response.json(event);
  }
  if (!known) return Response.json({}, { status: 404 });
  if (method === 'GET') return Response.json(known);
  if (headers['If-Match'] !== known.etag) return Response.json({}, { status: 412 });
  if (method === 'DELETE') {
    google.events.delete(id);
    return new Response(null, { status: 204 });
  }
  Object.assign(known, sent, { etag: '"' + (Number(known.etag.slice(1, -1)) + 1) + '"' });
  return Response.json(known);
}

/**
 * Google, as much of it as a self-hosted link talks to: sign-in, free/busy, the calendar that
 * bookings go to, and Gmail. Replaces the global fetch until `restore()`.
 */
export function fakeGoogle({ email = 'sam@example.test', name = 'Sam Lee', subject = 'g-1' } = {}) {
  const google = {
    account: { email, name, subject },
    off: new Set(),
    events: new Map(),
    mail: [],
    probes: 0,
    scope: null,
    secret: null,
  };
  const disabled = () =>
    Response.json({ error: { errors: [{ reason: 'accessNotConfigured' }] } }, { status: 403 });
  const real = globalThis.fetch;
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(input);
    if (url.hostname === '127.0.0.1') return real(input, init);
    if (url.hostname === 'oauth2.googleapis.com') {
      const sent = new URLSearchParams(init.body);
      if (google.secret && sent.get('client_secret') !== google.secret)
        return Response.json({ error: 'invalid_client' }, { status: 401 });
      google.redirect = sent.get('redirect_uri') ?? google.redirect;
      return Response.json({
        access_token: 'access',
        expires_in: 3600,
        token_type: 'Bearer',
        ...(sent.get('grant_type') === 'authorization_code' && { refresh_token: 'refresh' }),
        scope:
          google.scope ??
          'openid ' +
            ['userinfo.email', 'calendar.events.freebusy', 'calendar.events.owned', 'gmail.send']
              .map((s) => 'https://www.googleapis.com/auth/' + s)
              .join(' '),
      });
    }
    if (url.hostname === 'openidconnect.googleapis.com')
      return Response.json({
        sub: google.account.subject,
        email: google.account.email,
        email_verified: true,
        name: google.account.name,
      });
    if (url.hostname === 'gmail.googleapis.com') {
      if (google.off.has('gmail')) return disabled();
      const { raw } = JSON.parse(init.body);
      if (!raw) {
        google.probes++;
        return Response.json(
          { error: { errors: [{ reason: 'invalidArgument' }] } },
          { status: 400 },
        );
      }
      google.mail.push(Buffer.from(raw, 'base64url').toString());
      return Response.json({ id: 'mail-' + google.mail.length });
    }
    if (url.pathname.endsWith('/freeBusy')) {
      if (google.off.has('calendar')) return disabled();
      const { timeMin, timeMax, items } = JSON.parse(init.body);
      const calendars = Object.fromEntries(items.map(({ id }) => [id, { busy: [] }]));
      return Response.json({ timeMin, timeMax, calendars });
    }
    const event = /\/calendars\/([^/]+)\/events(?:\/([0-9a-f]+))?$/.exec(url.pathname);
    if (event) return changeEvent(google, init, decodeURIComponent(event[1]), event[2]);
    throw Error('Unexpected request to ' + url);
  };
  google.restore = () => (globalThis.fetch = real);
  return google;
}
