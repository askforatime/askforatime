import { b64, bytes } from '../crypto.js';
import { MIN } from '../schedule.js';
import { recipients } from '../guests.js';
import { iso, parse } from './remote.js';

const SUBJECTS = {
  confirmed: 'Invitation',
  rescheduled: 'Updated invitation',
  cancelled: 'Canceled',
  reminder: 'Reminder',
  confirm: 'Please confirm',
};
/** The kinds of mail that carry the calendar invitation as an attachment. */
const INVITATIONS = new Set(['confirmed', 'rescheduled']);

const mimeBase64 = (text) =>
  b64(bytes(text))
    .match(/.{1,76}/g)
    .join('\r\n');

export const carriesInvitation = (kind) => INVITATIONS.has(kind);
/** The subject line of one mail about a booking. */
export const subjectOf = (kind, brand) => SUBJECTS[kind] + ': ' + brand.title;

/** The plain-text body of one mail about a booking, in the guest's time zone. */
export function messageText(row, kind, url, brand) {
  const zone = row.guest_zone || brand.zone,
    call = brand.titleInSentence;
  const date = new Intl.DateTimeFormat('en-US', {
    dateStyle: 'full',
    timeStyle: 'short',
    timeZone: zone,
  }).format(row.start);
  const opening = {
    confirm:
      (row.agent ? 'An assistant (' + row.agent + ')' : 'An assistant') +
      ' asked to book ' +
      call +
      ' for you. Nothing is scheduled until you confirm.',
    cancelled: 'Your call has been canceled.',
    reminder: 'This is your reminder for your ' + call + '.',
  };
  const closing = {
    confirm:
      '\n\nConfirm or decline: ' +
      url +
      '\n\nIf you did not ask for this, ignore this message and the hold will lapse.',
    cancelled: '',
  };
  return (
    (opening[kind] ?? 'Your ' + call + ' is scheduled.') +
    '\n\n' +
    date +
    ' (' +
    zone +
    ')' +
    (closing[kind] ?? '\n\nJoin Google Meet: ' + row.meet + '\n\nReschedule or cancel: ' + url)
  );
}

/** An iCalendar REQUEST for the booking, carrying the provider event's UID and sequence. */
export function invitationIcs(row, event, url, { brand, destination }) {
  const uid = event?.iCalUID;
  if (!uid || /[\r\n]/.test(uid)) throw Error('Missing calendar identity');
  const dateICS = (t) =>
    iso(t)
      .replace(/[-:]/g, '')
      .replace(/\.\d{3}/, '');
  const escaped = (s) => s.replaceAll('\\', '\\\\').replaceAll(';', '\\;').replaceAll(',', '\\,');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//' + brand.owner.replace(/[^\w .-]/g, '') + '//Booking//EN',
    'METHOD:REQUEST',
    'BEGIN:VEVENT',
    'UID:' + escaped(uid),
    'DTSTAMP:' + dateICS(parse(event.updated)),
    'SEQUENCE:' + Number(event.sequence ?? 0),
    'DTSTART:' + dateICS(row.start),
    'DTEND:' + dateICS(row.start + row.minutes * MIN),
    'SUMMARY:' + escaped(brand.title),
    'ORGANIZER:mailto:' + destination,
    ...recipients(row).map((address) => 'ATTENDEE;RSVP=TRUE:mailto:' + address),
    'LOCATION:' + row.meet,
    'DESCRIPTION:' + escaped('Manage your booking: ' + url),
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return lines.map((l) => l.match(/.{1,72}/gu).join('\r\n ')).join('\r\n') + '\r\n';
}

/**
 * The whole RFC 5322 message for one mail about a booking. An invitation (`confirmed`,
 * `rescheduled`) also carries the event as an .ics attachment; the caller verifies the event
 * first.
 */
export function composeMessage(row, kind, event, url, { brand, destination }) {
  const text = messageText(row, kind, url, brand);
  const headers = [
    'From: ' + destination,
    'To: ' + recipients(row).join(',\r\n '),
    'Subject: ' + subjectOf(kind, brand),
    'Message-ID: <booking.' +
      row.id +
      '.' +
      row.revision +
      '.' +
      kind +
      '@' +
      destination.split('@')[1] +
      '>',
    'MIME-Version: 1.0',
  ];
  if (!carriesInvitation(kind))
    return headers
      .concat([
        'Content-Type: text/plain; charset=UTF-8',
        'Content-Transfer-Encoding: base64',
        '',
        mimeBase64(text),
      ])
      .join('\r\n');
  const ics = invitationIcs(row, event, url, { brand, destination });
  const boundary = 'booking-' + row.id;
  return headers
    .concat([
      'Content-Type: multipart/mixed; boundary="' + boundary + '"',
      '',
      '--' + boundary,
      'Content-Type: text/plain; charset=UTF-8',
      'Content-Transfer-Encoding: base64',
      '',
      mimeBase64(text),
      '--' + boundary,
      'Content-Type: text/calendar; charset=UTF-8; method=REQUEST',
      'Content-Disposition: attachment; filename="invitation.ics"',
      'Content-Transfer-Encoding: base64',
      '',
      mimeBase64(ics),
      '--' + boundary + '--',
      '',
    ])
    .join('\r\n');
}
