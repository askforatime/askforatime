/** A Slack Web API error. `code` is Slack's own error string, such as `users_not_found`. */
export class SlackError extends Error {
  constructor(method, code) {
    super('Slack ' + method + ' failed: ' + code);
    this.code = code;
  }
}

const READS = new Set(['users.info', 'users.lookupByEmail']);

/**
 * The few Slack Web API methods Tim uses, with the bot token. Reads go form-encoded, as Slack
 * requires for them; writes go as JSON. `fetcher` is replaceable for tests.
 */
export class SlackApi {
  constructor(token, fetcher = (...args) => fetch(...args)) {
    this.token = token;
    this.fetcher = fetcher;
  }
  async call(method, params = {}) {
    const read = READS.has(method),
      response = await this.fetcher('https://slack.com/api/' + method, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + this.token,
          'Content-Type': read
            ? 'application/x-www-form-urlencoded'
            : 'application/json; charset=utf-8',
        },
        body: read ? new URLSearchParams(params).toString() : JSON.stringify(params),
      });
    const data = await response
      .json()
      .catch(() => ({ ok: false, error: 'http_' + response.status }));
    if (!data.ok) throw new SlackError(method, data.error ?? 'unknown');
    return data;
  }
  /** A person's Slack profile, or undefined for a bot, a deactivated account or no access. */
  async person(user) {
    try {
      const { user: found } = await this.call('users.info', { user });
      return found && !found.is_bot && !found.deleted ? found : undefined;
    } catch (error) {
      if (error instanceof SlackError) return undefined;
      throw error;
    }
  }
  /** The Slack member whose account address is `email`, if the workspace has one. */
  async memberByEmail(email) {
    try {
      const { user } = await this.call('users.lookupByEmail', { email });
      return user && !user.is_bot && !user.deleted ? user : undefined;
    } catch (error) {
      if (error instanceof SlackError) return undefined;
      throw error;
    }
  }
  /** Posts to a channel, a thread or, given a member ID, the member's DM with Tim. */
  post(channel, message, extra = {}) {
    return this.call('chat.postMessage', { channel, ...message, ...extra });
  }
  postEphemeral(channel, user, message, extra = {}) {
    return this.call('chat.postEphemeral', { channel, user, ...message, ...extra });
  }
  /** Answers through a `response_url` from a command or a click. Only Slack's own hooks host. */
  async respond(url, message) {
    if (!/^https:\/\/hooks\.slack\.com\//.test(url ?? '')) return;
    await this.fetcher(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify(message),
    });
  }
}
