/**
 * Everything Tim says in Slack, as Block Kit messages. Tim speaks in the first person, briefly
 * and warmly. No booking logic lives here: it only words what the operations returned.
 */

/** Escapes text for Slack mrkdwn, so a name or an agent label cannot ping or link. */
export const esc = (text) =>
  String(text ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');

/** A time Slack renders in each reader's own zone, with a fallback for notifications. */
export const slackTime = (iso, zone = 'UTC') => {
  const t = Date.parse(iso);
  return (
    '<!date^' + Math.floor(t / 1000) + '^{date_short_pretty} at {time}|' + label(t, zone) + '>'
  );
};

/** A plain label in one zone, for button text where Slack renders no dates: "Thu, Dec 18, 3:00 PM". */
export function label(t, zone) {
  return new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(t));
}

const text = (t) => ({ type: 'mrkdwn', text: t });
const section = (t) => ({ type: 'section', text: text(t) });
const context = (...parts) => ({ type: 'context', elements: parts.map(text) });
const button = (caption, extra) => ({
  type: 'button',
  text: { type: 'plain_text', text: caption.slice(0, 75), emoji: true },
  ...extra,
});
const message = (fallback, blocks, extra = {}) => ({ text: fallback, blocks, ...extra });
const who = (member, email) => (member ? '<@' + member + '>' : esc(email));
// "30-minute meeting" already says how long it is; any other title gets the length after it.
const meeting = (type) =>
  '*' +
  esc(type.title) +
  '*' +
  (type.title.includes(type.minutes + '-minute') ? '' : ' (' + type.minutes + ' min)') +
  (type.price ? ' for ' + type.price.text : '');
// Tim's face as a custom emoji (SLACK_TIM_EMOJI, such as :tim:), or nothing: the app icon is Tim.
const lead = (face) => (face ? face + ' ' : '');

export const Tim = {
  /** Three open times as buttons. `forUser` is the only person who may take one. */
  offer({ owner, type, picks, zone, forUser, mention, page, others = [], fresh = false, face }) {
    const hello = fresh
      ? 'Oops, that one just went. Here are fresh times'
      : mention
        ? 'Hi <@' + forUser + '>! I found three times'
        : 'Here are three times I found';
    const buttons = picks.map((slot, i) =>
      button(label(Date.parse(slot.start), zone), {
        action_id: 'book_' + i,
        value: JSON.stringify({
          e: type.slug,
          s: Date.parse(slot.start),
          u: forUser,
          w: slot.week,
        }),
        ...(i === 0 && { style: 'primary' }),
      }),
    );
    buttons.push(button('See every time', { action_id: 'open_page', url: page }));
    return message(hello + ' to meet ' + owner + '.', [
      section(lead(face) + hello + ' to meet ' + esc(owner) + ' for a ' + meeting(type) + '.'),
      { type: 'actions', block_id: 'times', elements: buttons },
      context(
        'Shown in ' +
          esc(zone.replaceAll('_', ' ')) +
          ' time. One click and I’ll ' +
          (type.price ? 'hold it while you pay.' : 'book it.') +
          (others.length
            ? ' Other meetings: ' + others.map((t) => '`' + t.slug + '`').join(', ') + '.'
            : ''),
      ),
    ]);
  },
  /** The owner asked for their own times: a preview to share, since they can't book themself. */
  preview({ type, picks, zone, page, others = [], face }) {
    const times = picks.map((slot) => '• ' + esc(label(Date.parse(slot.start), zone))).join('\n');
    return message('Your next open times.', [
      section(
        lead(face) +
          'Here are three open times you could share for a ' +
          meeting(type) +
          ':\n' +
          times,
      ),
      context(
        'To offer them, type `/askforatime @someone`, or mention me with their name. <' +
          page +
          '|See every time>.' +
          (others.length
            ? ' Other meetings: ' + others.map((t) => '`' + t.slug + '`').join(', ') + '.'
            : ''),
      ),
    ]);
  },
  noTimes({ owner, type, page }) {
    return message('No open times right now.', [
      section(
        ':sweat_smile: I looked everywhere, but ' +
          esc(owner) +
          ' has no open times for a ' +
          meeting(type) +
          ' soon. <' +
          page +
          '|The booking page> shows anything that opens up.',
      ),
    ]);
  },
  /** Replaces the buttons once a time is taken. Public, so it never carries the manage link. */
  booked(result, { owner, type, member }) {
    if (result.status === 'awaiting_confirmation')
      return message('Holding that time.', [
        section(
          ':hourglass_flowing_sand: I’m holding ' +
            slackTime(result.start) +
            ' for ' +
            who(member, result.guest_email) +
            ' and ' +
            esc(owner) +
            '. Check your email to ' +
            (result.payment ? 'pay for' : 'confirm') +
            ' it, and I’ll put it on the calendar.',
        ),
      ]);
    return message('Booked!', [
      section(
        ':tada: Done! ' +
          who(member, result.guest_email) +
          ' and ' +
          esc(owner) +
          ' are meeting ' +
          slackTime(result.start) +
          ' for a ' +
          meeting(type) +
          '. The invitation is on its way, and I sent the details in a DM.',
      ),
    ]);
  },
  notYours(forUser) {
    return message(
      'These times are for someone else.',
      [
        section(
          'These times are for <@' +
            forUser +
            '>. Type `/askforatime` and I’ll find some just for you.',
        ),
      ],
      { response_type: 'ephemeral', replace_original: false },
    );
  },
  noAddress(page) {
    return message(
      'I can’t see your email address.',
      [
        section(
          ':thinking_face: I can’t see a confirmed email address on your Slack profile, so I can’t send you an invitation from here. <' +
            page +
            '|Pick a time on the booking page> instead.',
        ),
      ],
      { response_type: 'ephemeral', replace_original: false },
    );
  },
  refused(reason) {
    return message(reason, [section(':no_entry_sign: ' + esc(reason))], {
      response_type: 'ephemeral',
      replace_original: false,
    });
  },
  unavailable() {
    return message(
      'The calendar is unavailable.',
      [section(':zzz: I can’t reach the calendar right now. Try again in a minute?')],
      { response_type: 'ephemeral', replace_original: false },
    );
  },
  ownerOnly(owner) {
    return Tim.refused('Only ' + owner + ' can ask me that.');
  },
  help({ owner, types, isOwner, face }) {
    const lines = [
      lead(face) + '*Need a time? Ask Tim.*',
      '`/askforatime` shows you three times to meet ' + esc(owner) + '.',
      '`/askforatime @someone` offers them three times, right here in the channel.',
      'Add a meeting name to pick the kind: ' +
        types.map((t) => '`' + t.slug + '`').join(', ') +
        '.',
      'You can also mention me in a thread, or DM me.',
    ];
    if (isOwner)
      lines.push(
        '_Just for you:_ `/askforatime bookings` lists what’s coming up, and `/askforatime pass @someone` lets their agent book without the confirmation email.',
      );
    return message('How to ask Tim for a time.', [section(lines.join('\n'))], {
      response_type: 'ephemeral',
    });
  },
  /** The owner's upcoming bookings. Ephemeral: it is the owner's alone. */
  bookings(list, members) {
    if (!list.length)
      return message(
        'Nothing booked.',
        [section('Your calendar is wide open. Nothing booked yet!')],
        {
          response_type: 'ephemeral',
        },
      );
    const lines = list
      .slice(0, 15)
      .map(
        (b) =>
          '• ' +
          slackTime(b.start) +
          ' · `' +
          b.event_type +
          '` · ' +
          who(members[b.guest_email], b.guest_email) +
          ' · ' +
          b.status.replaceAll('_', ' ') +
          ' · via ' +
          esc(b.channel) +
          (b.agent ? ' (' + esc(b.agent) + ')' : ''),
      );
    if (list.length > 15) lines.push('…and ' + (list.length - 15) + ' more.');
    return message('Your upcoming bookings.', [section('*Coming up*\n' + lines.join('\n'))], {
      response_type: 'ephemeral',
    });
  },
  pass(issued, member) {
    return message(
      'Here is the pass.',
      [
        section(
          ':ticket: Here’s a pass for ' +
            who(member, issued.guest_email) +
            '. Their agent sends it as `pass` with `bookings.create` and books without the confirmation email. It works until ' +
            slackTime(issued.expires) +
            ' and can’t be taken back, so share it only with them.',
        ),
        section('```' + issued.pass + '```'),
      ],
      { response_type: 'ephemeral' },
    );
  },

  // Direct messages, sent after any surface changes a booking.

  /** To the guest, when an agent asked for a time for them. The confirm step stays on the web. */
  guestHeld(result, { owner, type, agent }) {
    return message('An agent asked for a time for you.', [
      section(
        ':wave: Hi, it’s Tim. ' +
          (agent ? '*' + esc(agent) + '*' : 'An assistant') +
          ' asked for a ' +
          meeting(type) +
          ' with ' +
          esc(owner) +
          ' for you, ' +
          slackTime(result.start) +
          '. Nothing is on the calendar until you ' +
          (result.payment ? 'pay' : 'say yes') +
          '. I’ll hold it until ' +
          slackTime(result.confirm_by) +
          '.',
      ),
      {
        type: 'actions',
        elements: [
          button(result.payment ? 'Review and pay' : 'Review and confirm', {
            action_id: 'open_manage',
            url: result.manage_url,
            style: 'primary',
          }),
        ],
      },
      context('Didn’t ask for this? Just ignore it and I’ll let the time go.'),
    ]);
  },
  guestConfirmed(result, { owner, type }) {
    return message('You’re booked.', [
      section(
        ':white_check_mark: You’re all set with ' +
          esc(owner) +
          ' ' +
          slackTime(result.start) +
          ' for a ' +
          meeting(type) +
          '.' +
          (result.meeting_url ? ' <' + result.meeting_url + '|Join link>' : ''),
      ),
      context('<' + result.manage_url + '|Move or cancel>. Keep this link to yourself.'),
    ]);
  },
  /** To the owner, about any change on any surface. */
  ownerNotice(result, { event, member, channel, agent }) {
    const guest = who(member, result.guest_email),
      at = slackTime(result.start),
      via = ' via ' + esc(channel) + (agent ? ' (' + esc(agent) + ')' : '');
    const lines = {
      created:
        result.status === 'awaiting_confirmation'
          ? ':hourglass_flowing_sand: ' +
            guest +
            ' was offered ' +
            at +
            via +
            '. I’m waiting for them to confirm.'
          : ':calendar: New booking! ' + guest + ', ' + at + via + '.',
      confirmed: ':white_check_mark: ' + guest + ' confirmed ' + at + '.',
      moved: ':arrows_counterclockwise: ' + guest + ' moved to ' + at + via + '.',
      cancelled: ':wave: ' + guest + ' cancelled ' + at + via + '.',
    };
    return message(lines[event].replace(/<[^>]*\|([^>]*)>/g, '$1'), [
      section(lines[event] + ' `' + result.event_type + '`'),
    ]);
  },
};
