import { MIN } from '../schedule.js';
import { recipients } from '../guests.js';
import { iso, lower, parse, request } from './remote.js';

const google = 'https://www.googleapis.com';

/**
 * The organizer calendar: the one Google calendar (`destination`) that bookings are written
 * to. Every write is conditional on the event's etag, and every event read back is checked
 * against the booking before it is trusted.
 */
export class GoogleCalendar {
  constructor({ destination, writer, tokens, brand }) {
    this.destination = destination;
    this.writer = writer;
    this.tokens = tokens;
    this.brand = brand;
  }
  async calendar(method, suffix, body, etag) {
    return request(
      google +
        '/calendar/v3/calendars/' +
        encodeURIComponent(this.destination) +
        '/events' +
        suffix,
      {
        token: await this.tokens.token('google', this.writer),
        method,
        body,
        headers: etag ? { 'If-Match': etag } : {},
      },
    );
  }
  async get(id) {
    try {
      return await this.calendar('GET', '/' + id);
    } catch (error) {
      if ([404, 410].includes(error.status)) return null;
      throw error;
    }
  }
  async create(row) {
    try {
      return await this.calendar('POST', '?conferenceDataVersion=1', {
        id: row.id,
        start: { dateTime: iso(row.start) },
        end: { dateTime: iso(row.start + row.minutes * MIN) },
        summary: this.brand.title,
        visibility: 'private',
        transparency: 'opaque',
        guestsCanInviteOthers: false,
        conferenceData: {
          createRequest: { requestId: row.id, conferenceSolutionKey: { type: 'hangoutsMeet' } },
        },
      });
    } catch (error) {
      if (error.status === 409) return this.get(row.id);
      throw error;
    }
  }
  assertSlot(row, event, start) {
    if (
      event?.id !== row.id ||
      event.status !== 'confirmed' ||
      lower(event.organizer?.email) !== lower(this.destination) ||
      parse(event.start.dateTime) !== start ||
      parse(event.end.dateTime) !== start + row.minutes * MIN ||
      !event.etag
    )
      throw Error('Event changed');
  }
  discardable(row, event, expired) {
    if (!event || event.status !== 'confirmed') return false;
    this.assertSlot(row, event, row.start);
    const create = event.conferenceData?.createRequest;
    return (
      !event.attendeesOmitted &&
      !(event.attendees ?? []).length &&
      (expired || (create?.requestId === row.id && create?.status?.statusCode === 'failure'))
    );
  }
  async discard(row, event, expired) {
    if (!event || event.status === 'cancelled') return;
    if (!this.discardable(row, event, expired)) throw Error('Pending event changed');
    try {
      await this.calendar('DELETE', '/' + row.id + '?sendUpdates=none', undefined, event.etag);
    } catch (error) {
      if (![404, 410].includes(error.status)) throw error;
    }
  }
  check(row, event, start, { guest = false, manage } = {}) {
    this.assertSlot(row, event, start);
    const c = event.conferenceData,
      create = c?.createRequest;
    if (
      !c ||
      (create?.requestId === row.id && (!create.status || create.status.statusCode === 'pending'))
    )
      return null;
    if (create && (create.requestId !== row.id || create.status?.statusCode !== 'success'))
      throw Error('Unexpected conference');
    if (c.conferenceSolution?.key?.type !== 'hangoutsMeet')
      throw Error('Unexpected conference type');
    const video = c.entryPoints?.find((e) => e.entryPointType === 'video')?.uri;
    if (
      !video ||
      !/^https:\/\/meet\.google\.com\/[a-z0-9-]+$/i.test(video) ||
      (row.meet && video !== row.meet)
    )
      throw Error('Unexpected meeting URL');
    const attendees = (event.attendees ?? []).map((a) => lower(a.email));
    const expected = recipients(row);
    if (
      event.attendeesOmitted ||
      attendees.some((a) => !expected.includes(a) && a !== lower(this.destination))
    )
      throw Error('Unexpected guest');
    if (
      guest &&
      (!expected.every((address) => attendees.includes(address)) ||
        !event.description?.includes(manage))
    )
      throw Error('Incomplete invitation');
    return video;
  }
  async invite(row, event, manage) {
    if (!this.check(row, event, row.start)) return null;
    if (
      !recipients(row).every((address) =>
        (event.attendees ?? []).some((a) => lower(a.email) === address),
      )
    ) {
      const note = (row.discussion ?? '')
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;');

      event = await this.calendar(
        'PATCH',
        '/' + row.id + '?conferenceDataVersion=1&sendUpdates=all',
        {
          attendees: recipients(row).map((email) => ({ email })),
          guestsCanInviteOthers: false,
          description:
            (note ? 'Discussion: ' + note + '\n\n' : '') +
            'Reschedule or cancel this booking: ' +
            manage,
        },
        event.etag,
      );
    }
    return this.check(row, event, row.start, { guest: true, manage }) ? event : null;
  }
  async move(row, event, manage) {
    if (parse(event?.start?.dateTime) === row.target) {
      if (!this.check(row, event, row.target, { guest: true, manage }))
        throw Error('Unverified conference');
      return event;
    }
    if (!this.check(row, event, row.start, { guest: true, manage }))
      throw Error('Unverified original');
    const result = await this.calendar(
      'PATCH',
      '/' + row.id + '?conferenceDataVersion=1&sendUpdates=all',
      {
        start: { dateTime: iso(row.target) },
        end: { dateTime: iso(row.target + row.minutes * MIN) },
      },
      event.etag,
    );
    if (!this.check(row, result, row.target, { guest: true, manage }))
      throw Error('Unverified change');
    return result;
  }
  async cancel(row, event, manage) {
    if (!event || event.status === 'cancelled') return;
    if (!this.check(row, event, row.start, { guest: true, manage }))
      throw Error('Unverified event');
    try {
      await this.calendar('DELETE', '/' + row.id + '?sendUpdates=all', undefined, event.etag);
    } catch (error) {
      if (![404, 410].includes(error.status)) throw error;
    }
  }
}
