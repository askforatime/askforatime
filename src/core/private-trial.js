/**
 * An optional private trial, off unless `TRIAL_ACCESS_TOKEN` is set. While it is on, every
 * page and surface asks for that token (or the owner token), and bookings may invite only
 * `TRIAL_GUEST`, so a deployment can be tried end to end before anyone else can book.
 *
 * The settings are read on each call, so removing the token opens the host at once.
 */
export class PrivateTrial {
  constructor(env) {
    this.env = env;
  }
  get on() {
    return !!this.env.TRIAL_ACCESS_TOKEN;
  }
  get token() {
    return this.env.TRIAL_ACCESS_TOKEN;
  }
  get hasGuest() {
    return !!this.env.TRIAL_GUEST?.trim();
  }
  get guest() {
    return this.env.TRIAL_GUEST?.trim().toLowerCase();
  }
  /** Whether a booking may invite all of these addresses. */
  permits(emails) {
    return !this.on || emails.every((address) => address === this.guest);
  }
}
