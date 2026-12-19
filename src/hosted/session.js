import { sign, verify } from '../core/crypto.js';
import { ownerKey } from './owner.js';

const DAY = 86400000;
const COOKIE = '__Host-aft';

/** The HMAC key for one purpose of the account pages, derived from the service key. */
export async function signingKey(serviceKey, purpose) {
  const secret = Uint8Array.from(atob(await ownerKey(serviceKey, 'console:' + purpose)), (c) =>
    c.charCodeAt(0),
  );
  return crypto.subtle.importKey('raw', secret, { name: 'HMAC', hash: 'SHA-256' }, false, [
    'sign',
    'verify',
  ]);
}

export function cookies(request) {
  return Object.fromEntries(
    (request.headers.get('Cookie') ?? '')
      .split(';')
      .map((c) => c.trim().split('='))
      .filter(([k, v]) => k && v)
      .map(([k, ...v]) => [k, v.join('=')]),
  );
}

/**
 * A signed-in owner, kept in one host-only cookie for 30 days: the owner id, when it ends and
 * an HMAC over both. Nothing else about the owner is in it.
 */
export class Sessions {
  constructor(serviceKey, clock = Date.now) {
    this.key = signingKey(serviceKey, 'session');
    this.clock = clock;
  }
  async cookie(owner) {
    const until = this.clock() + 30 * DAY,
      value = owner + '.' + until;
    const mac = await sign(await this.key, 'session', value);
    return (
      COOKIE + '=' + value + '.' + mac + '; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=2592000'
    );
  }
  clear() {
    return COOKIE + '=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0';
  }
  /** The owner id the request's cookie names, or null. */
  async owner(request) {
    const [owner, until, mac] = (cookies(request)[COOKIE] ?? '').split('.');
    if (!owner || !(Number(until) > this.clock())) return null;
    return (await verify(await this.key, 'session', owner + '.' + until, mac)) ? owner : null;
  }
}
