/**
 * askforatime.com: the static site, plus one form. `POST /early-list` adds an address to the
 * early list, a segment of contacts in Resend, and answers with a redirect to a static page,
 * so the form works without any script. Every other request is a static file.
 *
 * Secrets: RESEND_API_KEY (a Resend key with full access, since sending-only keys cannot
 * manage contacts). Vars: RESEND_SEGMENT_ID. Binding: SIGNUPS, a rate limiter.
 */
const RESEND = 'https://api.resend.com';
const EMAIL = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:"]{2,}$/;

const go = (origin, page) =>
  new Response(null, { status: 303, headers: { Location: origin + '/early-list/' + page + '/' } });

/** Reads the posted form, or nothing if it is not a small urlencoded form. */
async function form(request) {
  const type = request.headers.get('Content-Type')?.split(';')[0];
  if (type !== 'application/x-www-form-urlencoded') return null;
  const text = await request.text();
  return text.length > 2048 ? null : new URLSearchParams(text);
}

/** Adds one address to the early list. Returns true once Resend has it. */
export async function join(email, env, fetcher = fetch) {
  const call = (path, body) =>
    fetcher(RESEND + path, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + env.RESEND_API_KEY,
        'Content-Type': 'application/json',
        'User-Agent': 'askforatime-site',
      },
      body: JSON.stringify(body),
    });
  // Creating fails harmlessly for someone already a contact; adding to the segment then
  // works for both, so a second signup is not an error.
  await call('/contacts', { email, unsubscribed: false });
  const added = await call(
    '/contacts/' + encodeURIComponent(email) + '/segments/' + env.RESEND_SEGMENT_ID,
    {},
  );
  return added.ok;
}

export async function signup(request, env, fetcher = fetch) {
  const origin = new URL(request.url).origin;
  if (request.headers.get('Origin') && request.headers.get('Origin') !== origin)
    return new Response('Forbidden', { status: 403 });
  const data = await form(request);
  if (!data) return go(origin, 'oops');
  // A field people never see. Bots fill it; they are thanked and nothing is stored.
  if (data.get('website')) return go(origin, 'thanks');
  const email = (data.get('email') ?? '').trim().toLowerCase();
  if (email.length > 254 || !EMAIL.test(email)) return go(origin, 'oops');
  const ip = request.headers.get('CF-Connecting-IP') ?? 'unknown';
  if (env.SIGNUPS && !(await env.SIGNUPS.limit({ key: ip })).success) return go(origin, 'oops');
  try {
    return go(origin, (await join(email, env, fetcher)) ? 'thanks' : 'oops');
  } catch {
    return go(origin, 'oops');
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/early-list' && request.method === 'POST') return signup(request, env);
    return env.ASSETS.fetch(request);
  },
};
