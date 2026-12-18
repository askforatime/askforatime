/**
 * Verifies the `Poppy-Session` header of the Personal Agent Protocol 1.0 (section 5.3): the
 * agent's client metadata and keys, the delegation that vouches for the signing key, and the
 * Session JWT itself. It answers who is asking (client and User ID); it never grants account access.
 */
const DAY_SECONDS = 86400;
const LIMIT = 64 * 1024;
const ID = /^[A-Za-z0-9_-]{1,256}$/;
const utf8 = new TextEncoder();

export class PoppyError extends Error {
  constructor(status, error, extra = {}, description) {
    super(description ?? error);
    this.status = status;
    this.error = error;
    this.extra = extra;
  }
  body() {
    return { error: this.error, ...this.extra };
  }
}
const invalid = (why) => new PoppyError(400, 'invalid_session', {}, why);

const fromUrl64 = (text) =>
  Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));
const url64 = (data) =>
  btoa(Array.from(new Uint8Array(data), (n) => String.fromCharCode(n)).join(''))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');

/** A compact JWS, split and decoded; the signature is checked separately. */
export function decodeJwt(token) {
  const parts = String(token ?? '').split('.');
  if (parts.length !== 3 || !parts.every((p) => /^[A-Za-z0-9_-]*$/.test(p)))
    throw invalid('Not a compact JWT');
  try {
    const decode = (p) => JSON.parse(new TextDecoder().decode(fromUrl64(p)));
    const header = decode(parts[0]),
      payload = decode(parts[1]);
    if (!isObject(header) || !isObject(payload)) throw Error();
    return {
      header,
      payload,
      signed: utf8.encode(parts[0] + '.' + parts[1]),
      signature: fromUrl64(parts[2]),
    };
  } catch {
    throw invalid('Unreadable JWT');
  }
}
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** RFC 7638 thumbprint of a P-256 public key. */
export async function thumbprint(jwk) {
  const canonical = JSON.stringify({ crv: jwk.crv, kty: jwk.kty, x: jwk.x, y: jwk.y });
  return url64(await crypto.subtle.digest('SHA-256', utf8.encode(canonical)));
}

const ALGORITHMS = {
  ES256: {
    import: { name: 'ECDSA', namedCurve: 'P-256' },
    verify: { name: 'ECDSA', hash: 'SHA-256' },
    kty: 'EC',
  },
  PS384: {
    import: { name: 'RSA-PSS', hash: 'SHA-384' },
    verify: { name: 'RSA-PSS', saltLength: 48 },
    kty: 'RSA',
  },
};
async function verifyWith(jwk, alg, jwt) {
  const algorithm = ALGORITHMS[alg];
  if (!algorithm || !isObject(jwk) || jwk.kty !== algorithm.kty || 'd' in jwk) return false;
  try {
    const { kty, crv, x, y, n, e } = jwk,
      key = await crypto.subtle.importKey(
        'jwk',
        kty === 'EC' ? { kty, crv, x, y } : { kty, n, e },
        algorithm.import,
        false,
        ['verify'],
      );
    return await crypto.subtle.verify(algorithm.verify, key, jwt.signature, jwt.signed);
  } catch {
    return false;
  }
}

/**
 * An HTTPS URL this service may fetch for a Personal Agent: no loopback, private or link-local
 * address (section 3), and no bare IP address at all, since a Worker cannot see where a name resolves.
 */
export function fetchable(text) {
  let url;
  try {
    url = new URL(text);
  } catch {
    return false;
  }
  const host = url.hostname.toLowerCase();
  return (
    url.protocol === 'https:' &&
    !url.username &&
    !url.password &&
    host.includes('.') &&
    !host.endsWith('.localhost') &&
    !host.endsWith('.local') &&
    !host.endsWith('.internal') &&
    !/^[\d.]+$/.test(host) &&
    !host.startsWith('[')
  );
}
/** "The same domain as client_id" (4.1), read as the same registrable-looking last two labels. */
const site = (host) => host.toLowerCase().split('.').slice(-2).join('.');

export class PoppyIdentity {
  /**
   * @param audience the Company's identifier (3.2): `https://{domain}`, since this service has no issuer
   * @param fetcher how documents are fetched, replaceable in tests
   */
  constructor({ audience, fetcher = (...a) => fetch(...a), clock = Date.now, window = 60 }) {
    this.audience = audience;
    this.fetcher = fetcher;
    this.now = () => Math.floor(clock() / 1000);
    this.window = window;
    this.clients = new Map();
    this.delegations = new Map();
  }

  /** Section 5.3. Returns `{client, clientName, sub, agentId, sid}` or throws `invalid_session`. */
  async verify(request, url) {
    const header = request.headers.get('Poppy-Session');
    if (!header) throw invalid('Missing Poppy-Session header');
    const jwt = decodeJwt(header),
      { header: h, payload: p } = jwt;
    if (h.typ !== 'poppy-session+jwt' || h.alg !== 'ES256') throw invalid('Wrong typ or alg');
    if (typeof h.kid !== 'string' || typeof h.poppy_dlg !== 'string')
      throw invalid('Missing kid or delegation');
    if (typeof p.iss !== 'string' || !fetchable(p.iss)) throw invalid('Bad iss');
    if (p.aud !== this.audience) throw invalid('Wrong aud');
    if (typeof p.sid !== 'string' || !ID.test(p.sid)) throw invalid('Bad sid');
    if (typeof p.sub !== 'string' || !p.sub || p.sub.length > 256) throw invalid('Bad sub');
    if (p.agent_id !== undefined && (typeof p.agent_id !== 'string' || p.agent_id.length > 256))
      throw invalid('Bad agent_id');
    if (typeof p.jti !== 'string' || !p.jti) throw invalid('Missing jti');
    if (p.htm !== request.method) throw invalid('htm does not match');
    if (typeof p.htu !== 'string' || !sameTarget(p.htu, url)) throw invalid('htu does not match');
    const now = this.now();
    if (!Number.isFinite(p.iat) || Math.abs(now - p.iat) > this.window)
      throw invalid('iat outside the acceptance window');
    // This service issues no access tokens, so a request can never carry one for `ath` to cover.
    if (p.ath !== undefined) throw invalid('ath without an access token this service issued');

    const client = await this.client(p.iss),
      delegated = await this.delegation(h.poppy_dlg, p.iss, client, now);
    if (h.kid !== delegated.thumbprint) throw invalid('kid is not the delegated key');
    if (!(await verifyWith(delegated.jwk, 'ES256', jwt))) throw invalid('Bad signature');
    return {
      client: p.iss,
      clientName: typeof client.name === 'string' ? client.name.slice(0, 80) : '',
      sub: p.sub,
      agentId: p.agent_id,
      sid: p.sid,
    };
  }

  /** Delegated keys (5.2): checked against the agent's published keys, then cached until expiry. */
  async delegation(token, iss, client, now) {
    const cached = this.delegations.get(token);
    if (cached && cached.iss === iss && cached.exp > now) return cached;
    const jwt = decodeJwt(token),
      { header: h, payload: p } = jwt;
    if (h.typ !== 'poppy-delegation+jwt' || !(h.alg in ALGORITHMS))
      throw invalid('Bad delegation header');
    const key = client.keys.find((k) => k.kid === h.kid);
    if (!key || !(await verifyWith(key, h.alg, jwt))) throw invalid('Bad delegation signature');
    if (p.iss !== iss) throw invalid('Delegation from another client');
    if (!Number.isFinite(p.iat) || !Number.isFinite(p.exp) || p.exp <= now)
      throw invalid('Delegation expired');
    if (p.exp - p.iat > DAY_SECONDS) throw invalid('Delegation lasts over 24 hours');
    const jwk = p.cnf?.jwk;
    if (!isObject(jwk) || jwk.kty !== 'EC' || jwk.crv !== 'P-256' || 'd' in jwk)
      throw invalid('Bad delegated key');
    const entry = { iss, exp: p.exp, jwk, thumbprint: await thumbprint(jwk) };
    if (this.delegations.size > 500) this.delegations.clear();
    this.delegations.set(token, entry);
    return entry;
  }

  /** Client metadata (4.1) and its key set, cached for five minutes. */
  async client(iss) {
    const cached = this.clients.get(iss);
    if (cached && cached.until > Date.now()) return cached;
    const metadata = await this.document(iss);
    if (metadata.client_id !== iss) throw invalid('client_id is not its own URL');
    const jwksUri = metadata.jwks_uri;
    if (
      typeof jwksUri !== 'string' ||
      !fetchable(jwksUri) ||
      site(new URL(jwksUri).hostname) !== site(new URL(iss).hostname)
    )
      throw invalid('jwks_uri is not on the client domain');
    const jwks = await this.document(jwksUri);
    if (!Array.isArray(jwks.keys)) throw invalid('Key set has no keys');
    const entry = {
      name: metadata.client_name,
      keys: jwks.keys.filter(isObject),
      until: Date.now() + 5 * 60 * 1000,
    };
    if (this.clients.size > 50) this.clients.clear();
    this.clients.set(iss, entry);
    return entry;
  }
  async document(url) {
    let response;
    try {
      response = await this.fetcher(url, {
        redirect: 'manual',
        headers: { Accept: 'application/json' },
      });
    } catch {
      throw invalid('Could not fetch ' + url);
    }
    if (response.status !== 200) throw invalid('Fetching ' + url + ' gave ' + response.status);
    const text = await response.text();
    if (text.length > LIMIT) throw invalid('Document too large: ' + url);
    try {
      const body = JSON.parse(text);
      if (!isObject(body)) throw Error();
      return body;
    } catch {
      throw invalid('Not JSON: ' + url);
    }
  }
}

/** `htu` against the request, as RFC 9449 §4.3 compares them: scheme, host and path, no query or fragment. */
function sameTarget(htu, url) {
  try {
    const claimed = new URL(htu);
    return (
      claimed.protocol === url.protocol &&
      claimed.host.toLowerCase() === url.host.toLowerCase() &&
      claimed.pathname === url.pathname
    );
  } catch {
    return false;
  }
}
