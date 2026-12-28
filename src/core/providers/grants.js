import { seal, sign, unseal } from '../crypto.js';
import { lower, request } from './remote.js';

const oauth = 'https://oauth2.googleapis.com/token';
const graph = 'https://graph.microsoft.com/v1.0';

/**
 * Access tokens for the owner's Google and Microsoft accounts. Each comes from a refresh grant
 * in `OAUTH_GRANTS_JSON`; a rotated refresh token is kept sealed in the `grants` table. A token
 * is only handed out once the account behind it is the one the grant names.
 */
export class OAuthGrants {
  constructor(env, sql, keypair) {
    this.clients = JSON.parse(env.OAUTH_CLIENTS_JSON);
    this.grants = JSON.parse(env.OAUTH_GRANTS_JSON ?? '{}');
    this.sql = sql;
    this.keys = keypair;
    this.cache = new Map();
    this.refreshing = new Map();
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
    // One app can serve many organizations; then each grant names the one it came from.
    const tenant = g?.tenant ?? client.tenant_id;
    const authority = googleAccount
      ? oauth
      : 'https://login.microsoftonline.com/' + tenant + '/oauth2/v2.0/token';
    if (
      !g?.refresh ||
      !g.subject ||
      g.client !== client.client_id ||
      g.authority !== authority ||
      (!googleAccount && !/^[0-9a-f-]{36}$/i.test(tenant))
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
    if (client.client_secret) fields.set('client_secret', client.client_secret);
    const result = await request(authority, { method: 'POST', body: fields });
    if (result.refresh_token) {
      const encrypted = await seal(storage, label, result.refresh_token);
      this.sql.exec('INSERT OR REPLACE INTO grants(label,value) VALUES(?,?)', label, encrypted);
    }
    if (!result.access_token || !(result.expires_in > 0) || lower(result.token_type) !== 'bearer')
      throw Error('Incomplete grant');
    const scopes = new Set(
      (result.scope ?? g.scopes.join(' '))
        .split(' ')
        .map((s) => s.replace(/^https:\/\/graph\.microsoft\.com\//i, '')),
    );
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
}
