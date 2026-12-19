import { b64, bytes } from '../crypto.js';
import { recipients } from '../guests.js';
import { carriesInvitation, invitationIcs, messageText, subjectOf } from './mail.js';
import { request } from './remote.js';

/**
 * Booking mail sent through Resend instead of the organizer's Gmail, so a hosted owner grants
 * no Gmail scope. Mail comes from `MAIL_FROM` (an address on a domain Resend has verified) and
 * replies go to the organizer. The idempotency key is the same id the Gmail path writes as the
 * Message-ID, so a retry after a lost answer is not sent twice.
 */
export class ResendMail {
  constructor({ apiKey, from, brand, destination }) {
    if (!apiKey || !from) throw Error('Incomplete mail configuration');
    this.apiKey = apiKey;
    this.from = from;
    this.brand = brand;
    this.destination = destination;
  }
  /** The JSON body Resend's /emails endpoint takes for one mail about a booking. */
  message(row, kind, event, url) {
    const { brand, destination } = this;
    const body = {
      from: brand.owner + ' via Ask for a time <' + this.from + '>',
      to: recipients(row),
      reply_to: destination,
      subject: subjectOf(kind, brand),
      text: messageText(row, kind, url, brand),
    };
    if (carriesInvitation(kind))
      body.attachments = [
        {
          filename: 'invitation.ics',
          content: b64(bytes(invitationIcs(row, event, url, { brand, destination }))),
          content_type: 'text/calendar; charset=UTF-8; method=REQUEST',
        },
      ];
    return body;
  }
  async send(row, kind, event, url) {
    const result = await request('https://api.resend.com/emails', {
      method: 'POST',
      token: this.apiKey,
      headers: { 'Idempotency-Key': 'booking.' + row.id + '.' + row.revision + '.' + kind },
      body: this.message(row, kind, event, url),
    });
    if (!result?.id) throw Error('Missing email receipt');
    return result.id;
  }
}
