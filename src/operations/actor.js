/**
 * Who is calling: the surface the request came through, whether it proved it is the owner, and
 * whether a person acted for themself.
 *
 * A person is someone on the web pages, or someone the Slack surface identified from a request
 * that Slack signed, acting on their own behalf. Only the web counts for a web-only step.
 */
export class Actor {
  constructor(channel, { owner = false, person = channel === 'web' } = {}) {
    this.channel = channel;
    this.owner = owner;
    this.person = person;
  }
  get isPerson() {
    return this.person;
  }
  get isWeb() {
    return this.channel === 'web';
  }
  static web() {
    return new Actor('web');
  }
  /** A Slack user who clicked or typed for themself. Their address comes from Slack, not from them. */
  static slackPerson({ owner = false } = {}) {
    return new Actor('slack', { owner, person: true });
  }
}
