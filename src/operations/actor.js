/** Who is calling: the surface the request came through, and whether it proved it is the owner. */
export class Actor {
  constructor(channel, { owner = false } = {}) {
    this.channel = channel;
    this.owner = owner;
  }
  get isPerson() {
    return this.channel === 'web';
  }
  static web() {
    return new Actor('web');
  }
}
