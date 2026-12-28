import { Branding } from '../core/branding.js';
import { MIN } from '../core/schedule.js';
import { deliver } from '../core/providers/resend.js';
import { digest } from './devices.js';
import { unreadableNotice } from '../mail/notice.js';
import { letterHtml, letterText } from '../mail/render.js';

/** How long a calendar stays unreadable before the owner hears of it, so a hiccup is not mail. */
export const PATIENCE = 30 * MIN;
const RETRY = 60 * MIN,
  MAX_TRIES = 5,
  WEEK = 7 * 24 * 60 * MIN;

/**
 * Tells an owner, once, that a calendar can't be read. That closes their link, and only a guest
 * would notice. When a read fails, the owner's alarm is set to read again after PATIENCE. If it
 * still fails then, one email names every such calendar. A calendar that recovers is forgotten,
 * so a later failure is a new one.
 */
export class Lookout {
  /** @param owner the HostedOwner whose `health` says which calendars fail. */
  constructor(owner) {
    this.owner = owner;
  }
  get untold() {
    return Object.entries(this.owner.health).filter(
      ([, h]) => !h.told && (h.tries ?? 0) < MAX_TRIES,
    );
  }
  /** Sets the alarm for the next look, when there is one to take. Never fails the read it follows. */
  watch() {
    if (!this.untold.length || !this.owner.live) return;
    const work = this.schedule().catch((error) =>
      console.error('Calendar check not scheduled:', error?.name),
    );
    this.owner.options.defer?.(work);
  }
  async schedule() {
    const due = this.untold.map(([, h]) => h.next ?? h.since + PATIENCE);
    if (!due.length) return;
    const { engine } = await this.owner.app();
    await engine.wake(Math.max(5 * MIN, Math.min(...due) - this.owner.now()));
  }
  due() {
    const now = this.owner.now();
    return this.untold.filter(([, h]) => (h.next ?? h.since + PATIENCE) <= now);
  }
  /** Runs on the owner's alarm: reads again what has failed for long enough, then writes. */
  async check() {
    if (!this.owner.live) return;
    if (this.due().length) {
      const { engine } = await this.owner.app(),
        now = this.owner.now();
      // The read reports to noteHealth, which forgets every calendar that answered.
      await engine.provider.busy(now, now + WEEK).catch(() => {});
      await this.tell(this.due().map(([source]) => source));
    }
    await this.schedule();
  }
  async tell(sources) {
    const { owner } = this,
      calendars = owner.connections
        .describe()
        .filter((c) => sources.includes(c.source))
        .map((c) => ({
          source: c.source,
          kind: c.id === 'main' ? 'main' : c.kind,
          name: c.name,
          since: c.failing,
        }));
    if (!calendars.length) return;
    let outcome;
    try {
      await this.send(calendars);
      outcome = () => ({ told: owner.now() });
    } catch (error) {
      console.error('Calendar notice not sent:', error?.diagnostic ?? error?.name);
      outcome = (h) => ({ tries: (h.tries ?? 0) + 1, next: owner.now() + RETRY });
    }
    // Other reads may have run meanwhile, so only a failure that is still the same one is marked.
    const before = owner.health,
      after = { ...before };
    for (const { source, since } of calendars)
      if (before[source]?.since === since)
        after[source] = { ...before[source], ...outcome(before[source]) };
    owner.saveHealth(before, after);
  }
  async send(calendars) {
    const { record, env } = this.owner,
      brand = new Branding({ OWNER_NAME: record.displayName, PRIVACY_URL: env.PRIVACY_URL }),
      origin = 'https://' + env.APP_HOST;
    const letter = unreadableNotice({
      calendars,
      page: origin + '/#calendars',
      zone: record.settings.zone,
      owner: record.displayName,
    });
    // The same failures make the same key, so a retry after a lost answer is not sent twice.
    const failures = await digest(JSON.stringify(calendars.map((c) => [c.source, c.since])));
    return deliver(env.RESEND_API_KEY, 'calendars.' + record.id + '.' + failures, {
      from: 'Ask for a time <' + env.MAIL_FROM + '>',
      to: [record.email],
      ...(env.SUPPORT_EMAIL && { reply_to: env.SUPPORT_EMAIL }),
      subject: letter.subject,
      html: letterHtml(letter, { brand, origin }),
      text: letterText(letter, { brand }),
    });
  }
}
