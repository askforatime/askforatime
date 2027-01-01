import { dayKey } from '../core/schedule.js';
import { Refusal, refuseUnless } from '../core/refusal.js';
import { Actor } from '../operations/actor.js';
import { RescheduleBooking } from '../operations/catalog/reschedule-booking.js';
import { link, markup } from './html.js';
import { readBody } from './json.js';

async function formData(request) {
  refuseUnless(
    request.headers.get('Content-Type')?.split(';')[0] === 'application/x-www-form-urlencoded',
    415,
    'Unsupported form',
  );
  try {
    return new URLSearchParams(await readBody(request));
  } catch (error) {
    if (error.status === 413) throw new Refusal(413, 'Form too large');
    if (error.status === 400) throw new Refusal(400, 'Missing form');
    throw error;
  }
}

/**
 * The human surface: the slot picker at `/<event type>`, an owner's invite at `/i/<invite>` (the
 * same picker, showing only the times the owner chose) and the manage link at
 * `/manage/<token>`. It runs the same operations as every other surface and renders HTML.
 *
 * `MOVED_TO` retires a deployment without stranding its guests: opening a booking page goes to that
 * address instead, while manage links, invites and a form that was already open keep working here.
 */
export class HumanSurface {
  constructor({ engine, env, registry, runner, pages }) {
    this.movedTo = env.MOVED_TO;
    this.engine = engine;
    this.registry = registry;
    this.runner = runner;
    this.pages = pages;
    this.actor = Actor.web();
  }
  run(name, input, bound) {
    return this.runner.run(this.registry.get(name), input, this.actor, { bound });
  }
  route(url) {
    const slug = /^\/([a-z0-9][a-z0-9-]*)\/?$/.exec(url.pathname)?.[1],
      token = /^\/manage\/([0-9a-f]{32}\.[A-Za-z0-9_-]{43})\/?$/.exec(url.pathname)?.[1],
      invite = /^\/i\/(i1\.[A-Za-z0-9_-]{1,1500}\.[A-Za-z0-9_-]{43})\/?$/.exec(url.pathname)?.[1];
    return { type: slug && this.engine.types.bySlug(slug), token, invite };
  }
  async fetch(request, url) {
    const { pages } = this;
    if (url.pathname === '/timezone.js' && request.method === 'GET') return pages.timezoneScript();
    if (url.pathname === '/picker.js' && request.method === 'GET') return pages.pickerScript();
    const font = /^\/fonts\/([a-z0-9-]+)\.woff2$/.exec(url.pathname)?.[1];
    if (font && request.method === 'GET') {
      const response = pages.font(font);
      refuseUnless(response, 404, 'Page unavailable');
      return response;
    }
    let { type, token, invite } = this.route(url),
      row;
    const home = url.pathname === '/';
    if (this.movedTo && request.method === 'GET' && (home || type))
      return pages.redirect(this.movedTo);
    if (home && request.method === 'GET') return this.index();
    if (invite) return this.invited(request, url, invite);
    refuseUnless(type || token, 404, 'Page unavailable');
    if (token) {
      row = await this.engine.managed(token);
      refuseUnless(row, 404, 'Page unavailable');
      type = this.engine.types.forRow(row);
    }
    if (request.method === 'GET') {
      if (row && (row.state !== 'confirmed' || !url.searchParams.has('reschedule')))
        return pages.management(
          await this.engine.current(row),
          url.pathname,
          row.guest_zone || this.engine.zone,
          type.slug,
        );
      return this.picker(url, type, row);
    }
    refuseUnless(
      request.headers.get('Origin') === url.origin,
      403,
      'Please submit the booking form from this site.',
    );
    const form = await formData(request),
      action = form.get('action');
    if (!row) return this.book(form, type);
    const bound = { booking: row };
    if (action === 'cancel') await this.run('bookings.cancel', {}, bound);
    else if (action === 'confirm') await this.run('bookings.confirm', {}, bound);
    else if (action === 'pay') return this.pay(row, '/manage/' + token);
    else {
      refuseUnless(
        action === 'move' && row.state === 'confirmed',
        409,
        'Booking change in progress',
      );
      try {
        await this.run(
          'bookings.reschedule',
          { start: form.get('start'), offer: form.get('offer') },
          bound,
        );
      } catch (error) {
        if (error.message !== RescheduleBooking.KEPT) throw error;
        return pages.page(
          'That time is no longer available',
          markup`<p>Your original booking is still scheduled.</p>${link(url.pathname, 'Manage booking')}`,
          409,
          { mood: 'gone', say: 'Someone grabbed that time first.' },
        );
      }
    }
    return pages.redirect('/manage/' + token);
  }
  /** On to Stripe's page, or back to the booking when there is nothing left to pay. */
  async pay(booking, manage) {
    const { payment_page } = await this.run('bookings.pay', {}, { booking });
    return this.pages.redirect(payment_page ?? manage);
  }
  index() {
    const list = this.engine.types
      .all()
      .map((t) => markup`<p>${link('/' + t.slug, t.title)}${t.price && ' · ' + t.price.text}</p>`);
    return this.pages.page('Book a meeting', list, 200, {
      say: "Hi, I'm Tim. Which meeting with " + this.pages.brand.owner + '?',
      preview: this.pages.bookingPreview('/'),
    });
  }
  async picker(url, type, row) {
    const week = url.searchParams.get('week'),
      zone = url.searchParams.get('zone');
    const list = await this.run(
      'availability.list',
      {
        ...(row ? {} : { event_type: type.slug }),
        ...(week !== null && { week: week === '' ? 0 : week }),
        ...(zone && { time_zone: zone }),
      },
      row && { booking: row },
    );
    const { engine } = this;
    return this.pages.listPage({
      minutes: type.minutes,
      ...(!row && { price: type.price, refundNotice: type.refundNotice }),
      slots: list.slots.map((slot) => Date.parse(slot.start)),
      zone: list.time_zone,
      path: url.pathname,
      week: list.week,
      lastWeek: list.last_week,
      from: dayKey(engine.now(), engine.zone) + list.week * 7,
      offer: list.offer,
      current: row?.start,
      detectZone: !url.searchParams.has('zone') && !row?.guest_zone,
    });
  }
  /** An invite: its still-open times on the picker, and a booking from them. */
  async invited(request, url, invite) {
    if (request.method === 'GET') {
      const zone = url.searchParams.get('zone'),
        list = await this.run('availability.list', { invite, ...(zone && { time_zone: zone }) }),
        type = this.engine.types.bySlug(list.event_type);
      return this.pages.listPage({
        minutes: type.minutes,
        price: type.price,
        refundNotice: type.refundNotice,
        slots: list.slots.map((slot) => Date.parse(slot.start)),
        zone: list.time_zone,
        path: url.pathname,
        week: 0,
        lastWeek: 0,
        offer: list.offer,
        detectZone: !url.searchParams.has('zone'),
        invited: { email: list.guest_email ?? '', page: '/' + type.slug },
      });
    }
    refuseUnless(
      request.headers.get('Origin') === url.origin,
      403,
      'Please submit the booking form from this site.',
    );
    const read = await this.engine.readInvite(invite);
    refuseUnless(read?.type, 404, 'Page unavailable');
    return this.book(await formData(request), read.type);
  }
  async book(form, type) {
    refuseUnless(form.get('action') === 'book', 400, 'Invalid action');
    const extras = (form.get('additional') ?? '').trim();
    refuseUnless(extras.length <= 2048, 400, 'Additional guest list is too long');
    const booking = await this.run('bookings.create', {
      event_type: type.slug,
      start: form.get('start'),
      offer: form.get('offer'),
      guest_email: form.get('email') ?? '',
      additional_emails: extras,
      note: form.get('discussion') ?? '',
    });
    const manage = '/manage/' + booking.booking;
    if (booking.payment?.status !== 'due') return this.pages.redirect(manage);
    try {
      return await this.pay(await this.engine.managed(booking.booking), manage);
    } catch (error) {
      // The time is held, and its page has a button to try again.
      console.error('Payment page not opened:', error?.diagnostic ?? error?.name);
      return this.pages.redirect(manage);
    }
  }
}
