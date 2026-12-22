import { bytes, sign, url64, verify } from '../core/crypto.js';
import { signingKey } from './session.js';

const MINUTE = 60000;
/** The address the phone apps listen on for the end of sign-in. Never taken from a request. */
export const APP_RETURN = 'askforatime://signed-in';
/** How many phones and tablets one owner may have signed in at once. The oldest goes first. */
export const MAX_DEVICES = 10;

const random = (n) => url64(crypto.getRandomValues(new Uint8Array(n)));
export const digest = async (text) => url64(await crypto.subtle.digest('SHA-256', bytes(text)));

/** Compares two strings in time that depends only on their length. */
export function sameText(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** A device name as the owner will see it in their list: plain text, one line, short. */
export function deviceName(value) {
  return (
    String(value ?? '')
      .replace(/[\u0000-\u001f\u007f]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 60) || 'Phone'
  );
}

/**
 * A device key: `d1.<owner>.<device>.<secret>`. The owner id says which object to ask, the
 * device id which entry, and only a hash of the secret is stored, so a leaked record does not
 * sign anyone in.
 */
export function parseDeviceKey(key) {
  const match = /^d1\.([A-Za-z0-9_-]{22})\.([A-Za-z0-9_-]{16})\.([A-Za-z0-9_-]{43})$/.exec(
    key ?? '',
  );
  return match && { owner: match[1], device: match[2], secret: match[3] };
}

export async function newDevice(owner, id, name, now) {
  const secret = random(32);
  return {
    key: ['d1', owner, id, secret].join('.'),
    entry: { id, name: deviceName(name), hash: await digest(secret), created: now },
  };
}

/**
 * The one-time code that ends a phone's sign-in. The app starts sign-in with a PKCE challenge,
 * the account pages send it back a code bound to that challenge, and only the app that holds
 * the verifier can trade the code for a device key, within five minutes, once.
 */
export class AppCodes {
  constructor(serviceKey, clock = Date.now) {
    this.key = signingKey(serviceKey, 'app code');
    this.clock = clock;
  }
  static challengeOk(challenge) {
    return /^[A-Za-z0-9_-]{43}$/.test(challenge ?? '');
  }
  async issue(owner, name, challenge) {
    const body = url64(
      bytes(JSON.stringify([owner, deviceName(name), challenge, this.clock() + 5 * MINUTE])),
    );
    return body + '.' + (await sign(await this.key, 'app code', body));
  }
  /**
   * What a code names when its signature, date and verifier hold: the owner, the device name
   * and the device id the code always makes, so trading it twice finds the device already there.
   */
  async redeem(code, verifier) {
    const [body, mac] = String(code ?? '').split('.');
    if (!body || body.length > 1000 || !(await verify(await this.key, 'app code', body, mac)))
      return null;
    const text = atob(body.replaceAll('-', '+').replaceAll('_', '/'));
    const [owner, name, challenge, until] = JSON.parse(
      new TextDecoder().decode(Uint8Array.from(text, (c) => c.charCodeAt(0))),
    );
    if (!(until > this.clock())) return null;
    if (typeof verifier !== 'string' || !sameText(await digest(verifier), challenge)) return null;
    return { owner, name, device: (await digest(code)).slice(0, 16) };
  }
}
