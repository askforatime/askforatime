import { Price } from './price.js';
import { minutesOf, policyFor } from './schedule.js';

const RESERVED = new Set([
  'api',
  'mcp',
  'a2a',
  'manage',
  'connect',
  'timezone.js',
  'picker.js',
  'llms.txt',
]);
const SLUG = /^[a-z0-9][a-z0-9-]{0,39}$/;
const SCHEDULE_FIELDS = [
  'owner_zone',
  'weekly_hours',
  'horizon_days',
  'step_minutes',
  'notice_minutes',
  'buffer_before_minutes',
  'buffer_after_minutes',
  'daily_limit',
  'reminder_minutes',
  'price',
  'refund_notice_minutes',
];

/** How long before a paid meeting a guest can still cancel for a refund, unless the owner says. */
const REFUND_NOTICE = 1440;

/** One bookable meeting: its length, its route, its scheduling rules and what it costs, if anything. */
export class EventType {
  constructor(key, slug, policy) {
    this.key = key;
    this.slug = slug;
    this.policy = policy;
    this.minutes = minutesOf(policy, key);
    this.title = policy.title || this.minutes + '-minute meeting';
    this.description = policy.description || '';
    this.price = Price.read(policy.price);
    this.refundNotice = policy.refund_notice_minutes ?? REFUND_NOTICE;
    if (!Number.isSafeInteger(this.refundNotice) || this.refundNotice < 0)
      throw Error('Invalid refund_notice_minutes');
  }
  /** What a booking row stores: nothing for a legacy length-keyed type, else the slug. */
  get stored() {
    return typeof this.key === 'number' ? '' : this.key;
  }
}

/**
 * The event types of one owner, read from POLICY_JSON.
 *
 * Two shapes are accepted. The legacy one is keyed by length, `{"30": {...}, "60": {...}}`,
 * and serves `/30min` and `/60min`. The current one names each type:
 * `{"owner_zone": ..., "defaults": {...}, "event_types": {"intro": {"minutes": 30, ...}}}`.
 */
export class EventTypes {
  constructor(document) {
    this.policies = {};
    this.types = new Map();
    const named = document.event_types;
    for (const [name, own] of Object.entries(named ?? document)) {
      const key = named ? name : Number(name),
        slug = named ? name : name + 'min';
      if (!SLUG.test(slug) || RESERVED.has(slug)) throw Error('Invalid event type name');
      const policy = named ? EventTypes.merge(document, own) : own;
      this.policies[key] = policy;
      policyFor(this.policies, key);
      this.types.set(String(key), new EventType(key, slug, policy));
    }
    if (!this.types.size) throw Error('Missing scheduling policy');
    const zones = new Set(this.all().map((t) => t.policy.owner_zone));
    if (zones.size !== 1) throw Error('Use a shared owner zone');
    this.zone = [...zones][0];
    this.rules = EventTypes.bookingRules(named ? document.bookings : undefined);
  }
  static merge(document, own) {
    const policy = { ...document.defaults, ...own };
    policy.owner_zone ??= document.owner_zone;
    for (const name of Object.keys(policy))
      if (!SCHEDULE_FIELDS.includes(name) && !['minutes', 'title', 'description'].includes(name))
        throw Error('Unknown event type setting: ' + name);
    return policy;
  }
  /** Who may book without the guest confirming by mail first. */
  static bookingRules(given = {}) {
    const rules = { web: 'direct', agents: 'confirm', hold_minutes: 120, max_holds: 6, ...given };
    if (!['direct', 'confirm'].includes(rules.web)) throw Error('Invalid bookings.web');
    if (!['direct', 'confirm', 'off'].includes(rules.agents))
      throw Error('Invalid bookings.agents');
    // A Slack user books for their own Slack address. By default that is treated like the web.
    rules.slack ??= rules.web;
    if (!['direct', 'confirm', 'off'].includes(rules.slack)) throw Error('Invalid bookings.slack');
    for (const name of ['hold_minutes', 'max_holds'])
      if (!Number.isSafeInteger(rules[name]) || rules[name] < 1)
        throw Error('Invalid bookings.' + name);
    return rules;
  }
  all() {
    return [...this.types.values()];
  }
  get(key) {
    return this.types.get(String(key));
  }
  bySlug(slug) {
    return this.all().find((t) => t.slug === slug);
  }
  /** The type a stored booking belongs to, including rows written before types had names. */
  forRow(row) {
    const type =
      (row.event_type && this.get(row.event_type)) ||
      this.get(row.minutes) ||
      this.bySlug(row.minutes + 'min') ||
      this.all().find((t) => t.minutes === row.minutes);
    if (!type) throw Error('Booking has no event type');
    return type;
  }
}
