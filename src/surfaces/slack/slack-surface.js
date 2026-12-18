import { Refusal, refuseUnless } from '../../core/refusal.js';
import { Actor } from '../../operations/actor.js';
import { readBody } from '../json.js';
import { Tim } from './tim.js';

const PATHS = ['/slack/commands', '/slack/interactions', '/slack/events'];
const WORDS = ['help', 'bookings', 'pass'];
const MEMBER = /<@([UW][A-Z0-9]+)(?:\|[^>]*)?>/g;

const hexBytes = (hex) => new Uint8Array(hex.match(/../g).map((h) => parseInt(h, 16)));
const validZone = (zone) => {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone });
    return !!zone;
  } catch {
    return false;
  }
};
const empty = () => new Response(null, { status: 200 });

/**
 * Slack: Tim, a bot that offers three open times as buttons and books the one a person clicks.
 *
 * - `POST /slack/commands`: `/askforatime [@someone] [meeting]`, plus `bookings` and `pass` for
 *   the owner.
 * - `POST /slack/events`: a mention of Tim in a channel or thread, and DMs to Tim.
 * - `POST /slack/interactions`: a click on a time.
 *
 * Every request must carry Slack's signature. Slack wants an answer within three seconds, so the
 * surface answers at once and does the work through `defer`, replying with Slack's response URL
 * or the Web API. It runs the same operations as every surface, through the runner.
 *
 * A click books for the person who clicked, at the address on their Slack profile, never at an
 * address typed into Slack. That person is an Actor that acts for themself, as on the web, and
 * `POLICY_JSON.bookings.slack` decides whether they confirm by email first. Confirming a time an
 * agent holds stays on the web: Tim's DM about it is a link to the manage page.
 */
export class SlackSurface {
  constructor({ engine, registry, runner, env, brand, slack, defer }) {
    this.engine = engine;
    this.registry = registry;
    this.runner = runner;
    this.env = env;
    this.brand = brand;
    this.slack = slack;
    this.defer = defer;
    this.ownerMember = env.SLACK_OWNER_USER || '';
    this.face = env.SLACK_TIM_EMOJI || '';
  }
  /** Slack signs every request, so the app's owner token, trial gate and throttle stand aside. */
  get verifiesRequests() {
    return true;
  }
  handles(url) {
    return PATHS.includes(url.pathname);
  }
  async fetch(request, url) {
    refuseUnless(request.method === 'POST', 405, 'Use POST.');
    const body = await readBody(request, 64 * 1024);
    await this.verify(request, body);
    if (url.pathname === '/slack/events') {
      let envelope;
      try {
        envelope = JSON.parse(body);
      } catch {
        throw new Refusal(400, 'Body is not valid JSON');
      }
      if (envelope.type === 'url_verification')
        return new Response(JSON.stringify({ challenge: String(envelope.challenge ?? '') }), {
          headers: { 'Content-Type': 'application/json' },
        });
      // Slack retries when an answer was slow. The first delivery is already being handled.
      if (!request.headers.get('X-Slack-Retry-Num') && envelope.type === 'event_callback')
        this.later(this.onEvent(envelope));
      return empty();
    }
    const form = new URLSearchParams(body);
    if (url.pathname === '/slack/commands') this.later(this.onCommand(form));
    else {
      let payload;
      try {
        payload = JSON.parse(form.get('payload') ?? '');
      } catch {
        throw new Refusal(400, 'Missing payload');
      }
      if (payload.type === 'block_actions') this.later(this.onAction(payload));
    }
    return empty();
  }
  later(work) {
    this.defer(work.catch(() => {}));
  }
  /** Slack's v0 signature over the raw body, made with the app's signing secret. */
  async verify(request, body) {
    const secret = this.env.SLACK_SIGNING_SECRET,
      stamp = request.headers.get('X-Slack-Request-Timestamp') ?? '',
      signature = request.headers.get('X-Slack-Signature') ?? '';
    refuseUnless(secret, 404, 'Page unavailable');
    refuseUnless(
      /^\d{1,12}$/.test(stamp) && Math.abs(this.engine.now() / 1000 - Number(stamp)) <= 300,
      401,
      'Stale or unsigned request.',
    );
    refuseUnless(/^v0=[0-9a-f]{64}$/.test(signature), 401, 'Unsigned request.');
    const encode = (s) => new TextEncoder().encode(s),
      key = await crypto.subtle.importKey(
        'raw',
        encode(secret),
        { name: 'HMAC', hash: 'SHA-256' },
        false,
        ['verify'],
      );
    refuseUnless(
      await crypto.subtle.verify(
        'HMAC',
        key,
        hexBytes(signature.slice(3)),
        encode('v0:' + stamp + ':' + body),
      ),
      401,
      'Bad signature.',
    );
  }

  // Where a request comes from, and how Tim answers there.

  async onCommand(form) {
    const url = form.get('response_url'),
      reply = (message, { visible = false } = {}) =>
        this.slack.respond(url, {
          ...message,
          response_type: visible ? 'in_channel' : 'ephemeral',
        });
    await this.guarded(reply, () =>
      this.ask({ user: form.get('user_id'), text: form.get('text') ?? '', reply }),
    );
  }
  async onEvent({ event, authorizations }) {
    if (!event || event.bot_id || event.subtype || !event.user) return;
    const direct = event.type === 'message' && event.channel_type === 'im';
    if (event.type !== 'app_mention' && !direct) return;
    const bot = authorizations?.[0]?.user_id,
      thread = direct ? {} : { thread_ts: event.thread_ts ?? event.ts },
      reply = (message, { visible = false } = {}) =>
        direct || visible
          ? this.slack.post(event.channel, message, thread)
          : this.slack.postEphemeral(event.channel, event.user, message, thread);
    const text = String(event.text ?? '').replace(MEMBER, (all, id) => (id === bot ? ' ' : all));
    await this.guarded(reply, () => this.ask({ user: event.user, text, reply }));
  }
  async onAction(payload) {
    const action = payload.actions?.[0],
      url = payload.response_url,
      reply = (message) => this.slack.respond(url, message);
    if (!action?.action_id?.startsWith('book_')) return; // Link buttons need no answer.
    await this.guarded(reply, () => this.take(payload.user?.id, action.value, reply));
  }
  /** Runs one request, and turns a refusal or a fault into a word from Tim. */
  async guarded(reply, work) {
    try {
      await work();
    } catch (error) {
      await reply(error instanceof Refusal ? Tim.refused(error.message) : Tim.unavailable());
    }
  }

  // What Tim does.

  actor(user) {
    return Actor.slackPerson({ owner: !!this.ownerMember && user === this.ownerMember });
  }
  run(name, input, user) {
    return this.runner.run(this.registry.get(name), input, this.actor(user));
  }
  page(type) {
    return this.env.PUBLIC_ORIGIN + '/' + type.slug;
  }
  /** Reads a command or a mention: who it is for, which meeting, and the owner's words. */
  parse(text) {
    const members = [...text.matchAll(MEMBER)].map((m) => m[1]),
      words = text
        .replace(/<[^>]*>/g, ' ')
        .toLowerCase()
        .split(/\s+/)
        .filter(Boolean),
      types = this.engine.types;
    return {
      members,
      word: words.find((w) => WORDS.includes(w)),
      type: words.map((w) => types.bySlug(w)).find(Boolean),
      days: Number(words.find((w) => /^\d{1,3}$/.test(w))) || undefined,
    };
  }
  async ask({ user, text, reply }) {
    refuseUnless(user, 400, 'Missing user.');
    await this.engine.throttle('slack', user, 40);
    const { members, word, type: named, days } = this.parse(text),
      isOwner = this.actor(user).owner,
      types = this.engine.types.all();
    if (word === 'help')
      return reply(Tim.help({ owner: this.brand.owner, types, isOwner, face: this.face }));
    if (word === 'bookings') {
      if (!isOwner) return reply(Tim.ownerOnly(this.brand.owner));
      const { bookings } = await this.run('bookings.list', {}, user);
      const addresses = [...new Set(bookings.slice(0, 15).map((b) => b.guest_email))],
        found = await Promise.all(addresses.map((a) => this.slack.memberByEmail(a)));
      return reply(
        Tim.bookings(bookings, Object.fromEntries(addresses.map((a, i) => [a, found[i]?.id]))),
      );
    }
    if (word === 'pass') {
      if (!isOwner) return reply(Tim.ownerOnly(this.brand.owner));
      const target = members[0] && (await this.slack.person(members[0])),
        email = target?.profile?.email;
      if (!email) return reply(Tim.refused('Tell me who the pass is for, like `pass @dana 30`.'));
      const issued = await this.run(
        'passes.issue',
        { guest_email: email, ...(days && { days }) },
        user,
      );
      return reply(Tim.pass(issued, target.id));
    }
    const forUser = members[0] ?? user,
      person = await this.slack.person(forUser);
    if (!person) return reply(Tim.refused('I can only find times for people, not bots.'));
    const type = named ?? types[0],
      zone = validZone(person.tz) ? person.tz : this.engine.zone;
    const picks = await this.pick(type, zone, user);
    if (!picks.length)
      return reply(Tim.noTimes({ owner: this.brand.owner, type, page: this.page(type) }));
    const others = named ? [] : types.slice(1),
      page = this.page(type);
    if (isOwner && forUser === user)
      return reply(Tim.preview({ type, picks, zone, page, others, face: this.face }));
    const offer = Tim.offer({
      owner: this.brand.owner,
      type,
      picks,
      zone,
      forUser,
      mention: forUser !== user,
      page,
      others,
      face: this.face,
    });
    return reply(offer, { visible: forUser !== user });
  }
  /**
   * Three open times, from availability.list, one per day where it can, earliest first. Each
   * keeps the week it was listed in, so a click can ask for that week again.
   */
  async pick(type, zone, user, count = 3) {
    const day = (s) => new Date(s.start).toLocaleDateString('en-US', { timeZone: zone }),
      slots = [],
      seen = new Set();
    // Read week after week until there are open times on enough different days.
    for (let week = 0; week <= 8 && seen.size < count; week++) {
      const listed = await this.run(
        'availability.list',
        { event_type: type.slug, time_zone: zone, week },
        user,
      );
      for (const slot of listed.slots) {
        slots.push({ ...slot, week });
        seen.add(day(slot));
      }
      if (week >= listed.last_week) break;
    }
    const picks = [],
      days = new Set();
    for (const slot of slots)
      if (picks.length < count && !days.has(day(slot))) {
        picks.push(slot);
        days.add(day(slot));
      }
    for (const slot of slots) if (picks.length < count && !picks.includes(slot)) picks.push(slot);
    return picks.sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
  }
  /** A click on a time: book it for the person who clicked, with a fresh offer for that time. */
  async take(user, value, reply) {
    let wanted;
    try {
      wanted = JSON.parse(value);
    } catch {
      return;
    }
    const type = this.engine.types.bySlug(String(wanted.e ?? ''));
    if (!type || !Number.isSafeInteger(wanted.s)) return;
    if (user !== wanted.u) return reply(Tim.notYours(wanted.u));
    await this.engine.throttle('slack', user, 40);
    const person = await this.slack.person(user),
      email = person?.profile?.email;
    if (!email || person.is_email_confirmed === false) return reply(Tim.noAddress(this.page(type)));
    const zone = validZone(person.tz) ? person.tz : this.engine.zone,
      week = Number.isSafeInteger(wanted.w) ? wanted.w : 0;
    const fresh = async () => {
      const picks = await this.pick(type, zone, user);
      return reply({
        ...(picks.length
          ? Tim.offer({
              owner: this.brand.owner,
              type,
              picks,
              zone,
              forUser: user,
              page: this.page(type),
              fresh: true,
              face: this.face,
            })
          : Tim.noTimes({ owner: this.brand.owner, type, page: this.page(type) })),
        replace_original: true,
      });
    };
    // The offer in a message is long gone, so ask again for the week the time was in.
    let listed;
    for (const w of new Set([week, Math.max(0, week - 1)])) {
      const found = await this.run(
        'availability.list',
        { event_type: type.slug, time_zone: zone, week: w },
        user,
      );
      if (found.slots.some((s) => Date.parse(s.start) === wanted.s)) {
        listed = found;
        break;
      }
    }
    if (!listed) return fresh();
    let result;
    try {
      result = await this.run(
        'bookings.create',
        {
          event_type: type.slug,
          start: new Date(wanted.s).toISOString(),
          offer: listed.offer,
          guest_email: email,
        },
        user,
      );
    } catch (error) {
      if (error instanceof Refusal && error.status === 409) return fresh();
      throw error;
    }
    return reply({
      ...Tim.booked(result, { owner: this.brand.owner, type, member: user }),
      replace_original: true,
    });
  }
}
