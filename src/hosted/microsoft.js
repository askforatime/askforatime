import { lower, request } from '../core/providers/remote.js';
import { challenge, random } from './google.js';

/** What a Microsoft account grants: who it is, and when it is busy, without event details. */
export const MICROSOFT_SCOPES = ['User.Read', 'Calendars.ReadBasic'];
const LOGIN = 'https://login.microsoftonline.com/';
export const tokenAddress = (tenant) => LOGIN + tenant + '/oauth2/v2.0/token';

/**
 * Connecting a Microsoft account, from any organization or a personal one, so its calendars can
 * be checked. It is never a way to sign in to Ask for a time.
 */
export class MicrosoftConsent {
  constructor({ clientId, clientSecret, redirect }) {
    this.clientId = clientId;
    this.clientSecret = clientSecret;
    this.redirect = redirect;
  }
  async start() {
    const state = random(),
      verifier = random();
    const url = new URL(LOGIN + 'common/oauth2/v2.0/authorize');
    url.search = new URLSearchParams({
      client_id: this.clientId,
      redirect_uri: this.redirect,
      response_type: 'code',
      response_mode: 'query',
      scope: ['openid', 'profile', 'offline_access', ...MICROSOFT_SCOPES].join(' '),
      prompt: 'select_account',
      state,
      code_challenge: await challenge(verifier),
      code_challenge_method: 'S256',
    });
    return { url: url.href, state, verifier };
  }
  async finish(code, verifier) {
    const tokens = await request(tokenAddress('common'), {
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
    const granted = new Set(
      String(tokens.scope ?? '')
        .split(' ')
        .map(shortScope),
    );
    if (!MICROSOFT_SCOPES.every((s) => granted.has(s)) || !tokens.refresh_token)
      return { missing: MICROSOFT_SCOPES };
    const user = await request(
      'https://graph.microsoft.com/v1.0/me?$select=id,mail,userPrincipalName',
      { token: tokens.access_token },
    );
    const email = lower(user.mail || user.userPrincipalName);
    // The token came straight from Microsoft over TLS, so its claims need no second check.
    const tenant = claims(tokens.id_token).tid;
    if (!user.id || !email || !tenant) return { missing: ['account'] };
    return { subject: user.id, email, tenant, refresh: tokens.refresh_token };
  }
}
/** Microsoft names a scope with or without its address. */
export const shortScope = (scope) => scope.replace(/^https:\/\/graph\.microsoft\.com\//i, '');
function claims(idToken) {
  try {
    const body = String(idToken).split('.')[1].replaceAll('-', '+').replaceAll('_', '/');
    return JSON.parse(atob(body));
  } catch {
    return {};
  }
}
