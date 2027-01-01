import { b64, bytes } from '../crypto.js';
import { MIN } from '../schedule.js';
import { recipients } from '../guests.js';
import { letter } from '../../mail/letter.js';
import { letterHtml, letterText } from '../../mail/render.js';
import { iso, parse } from './remote.js';

/** The kinds of mail that carry the calendar invitation as an attachment. */
const INVITATIONS = new Set(['confirmed', 'rescheduled']);

const mimeBase64 = (text) =>
  b64(bytes(text))
    .match(/.{1,76}/g)
    .join('\r\n');

export const carriesInvitation = (kind) => INVITATIONS.has(kind);
/** Every version of one mail about a booking: its subject, its HTML and its plain text. */
export function drawMail(row, kind, url, brand) {
  const words = letter(row, kind, url, brand);
  return {
    subject: words.subject,
    html: letterHtml(words, { brand, origin: new URL(url).origin }),
    text: letterText(words, { brand }),
  };
}

/**
 * A header value as RFC 2047 encoded words when it is not plain ASCII. Each word holds whole
 * characters and stays under the 75-character limit.
 */
export function headerText(value) {
  const text = value.replace(/[\r\n]+/g, ' ');
  if (/^[\x20-\x7e]*$/.test(text)) return text;
  return text
    .match(/.{1,10}/gu)
    .map((part) => '=?UTF-8?B?' + b64(bytes(part)) + '?=')
    .join('\r\n ');
}

const part = (type, text) => [
  'Content-Type: ' + type + '; charset=UTF-8',
  'Content-Transfer-Encoding: base64',
  '',
  mimeBase64(text),
];
const multipart = (type, boundary, parts) => [
  'Content-Type: multipart/' + type + '; boundary="' + boundary + '"',
  '',
  ...parts.flatMap((lines) => ['--' + boundary, ...lines]),
  '--' + boundary + '--',
  '',
];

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

/** The whole RFC 5322 message for a mail to the owner themself. `id` makes its Message-ID. */
export function composeNotice({ address, id, subject, html, text }) {
  return [
    'From: ' + address,
    'To: ' + address,
    'Subject: ' + headerText(subject),
    'Message-ID: <' + id + '@' + address.split('@')[1] + '>',
    'MIME-Version: 1.0',
    ...multipart('alternative', 'words-notice', [
      part('text/plain', text),
      part('text/html', html),
    ]),
  ].join('\r\n');
}

/**
 * The whole RFC 5322 message for one mail about a booking. An invitation (`confirmed`,
 * `rescheduled`) also carries the event as an .ics attachment; the caller verifies the event
 * first.
 */
export function composeMessage(row, kind, event, url, { brand, destination }) {
  const { subject, html, text } = drawMail(row, kind, url, brand);
  const headers = [
    'From: ' + destination,
    'To: ' + recipients(row).join(',\r\n '),
    'Subject: ' + headerText(subject),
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
  // The last alternative is the one a client prefers, so the plain text comes first.
  const words = multipart('alternative', 'words-' + row.id, [
    part('text/plain', text),
    part('text/html', html),
  ]);
  if (!carriesInvitation(kind)) return headers.concat(words).join('\r\n');
  return headers
    .concat(
      multipart('mixed', 'booking-' + row.id, [
        words,
        [
          'Content-Type: text/calendar; charset=UTF-8; method=REQUEST',
          'Content-Disposition: attachment; filename="invitation.ics"',
          'Content-Transfer-Encoding: base64',
          '',
          mimeBase64(invitationIcs(row, event, url, { brand, destination })),
        ],
      ]),
    )
    .join('\r\n');
}
