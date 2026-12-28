import { url64, bytes } from '../core/crypto.js';
import { lower, request } from '../core/providers/remote.js';

/** The Google permissions a hosted owner grants. Sign-in and free/busy are non-sensitive. */
export const GOOGLE_SCOPES = [
  'https://www.googleapis.com/auth/userinfo.email',
  'https://www.googleapis.com/auth/calendar.events.freebusy',
  'https://www.googleapis.com/auth/calendar.events.owned',
];

/** What a further Google account grants: who it is, and when it is busy. Nothing is written there. */
export const GOOGLE_BUSY_SCOPES = GOOGLE_SCOPES.slice(0, 2);

const AUTHORIZE = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN = 'https://oauth2.googleapis.com/token';

export const random = (n = 32) => url64(crypto.getRandomValues(new Uint8Array(n)));
export const challenge = async (verifier) =>
  url64(await crypto.subtle.digest('SHA-256', bytes(verifier)));

/**
 * Sign in with Google, which is also calendar consent: one visit to Google makes the account
 * and grants the calendar. PKCE and a state value tie the answer to the browser that asked.
 */
export class GoogleSignIn {
  constructor({ clientId, clientSecret, redirect }) {
    this.clientId = clientId;
    this.clientSecret = clientSecret;
    this.redirect = redirect;
  }
  /** Where to send the browser, and the one-time values to keep in a cookie until it returns. */
  async start({ hint, scopes = GOOGLE_SCOPES } = {}) {
    const state = random(),
      verifier = random();
    const url = new URL(AUTHORIZE);
    url.search = new URLSearchParams({
      client_id: this.clientId,
      redirect_uri: this.redirect,
      response_type: 'code',
      scope: ['openid', 'email', 'profile', ...scopes.slice(1)].join(' '),
      access_type: 'offline',
      // Without select_account Google signs in whoever the browser already knows, with no choice.
      prompt: 'select_account consent',
      include_granted_scopes: 'false',
      state,
      code_challenge: await challenge(verifier),
      code_challenge_method: 'S256',
      ...(hint && { login_hint: hint }),
    });
    return { url: url.href, state, verifier };
  }
  /**
   * Trades the code for tokens and reads who signed in. Refuses an answer that lacks a
   * calendar permission or a verified address, so a half-granted account never becomes an owner.
   */
  async finish(code, verifier, scopes = GOOGLE_SCOPES) {
    const tokens = await request(TOKEN, {
      method: 'POST',
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        code_verifier: verifier,
        client_id: this.clientId,
        client_secret: this.clientSecret,
        redirect_uri: this.redirect,
      }),
    });
    const granted = new Set(String(tokens.scope ?? '').split(' '));
    const missing = scopes.slice(1).filter((s) => !granted.has(s));
    if (missing.length) return { missing };
    const user = await request('https://openidconnect.googleapis.com/v1/userinfo', {
      token: tokens.access_token,
    });
    if (user.email_verified !== true || !user.sub || !user.email) return { missing: ['email'] };
    return {
      subject: user.sub,
      email: lower(user.email),
      displayName: user.name || user.given_name || '',
      refresh: tokens.refresh_token,
    };
  }
  /** Revokes the grant at Google, when an owner deletes their account. */
  static async revoke(token) {
    await request('https://oauth2.googleapis.com/revoke', {
      method: 'POST',
      body: new URLSearchParams({ token }),
    }).catch(() => {});
  }
}
