/**
 * What Tim does and says at the top of each kind of email. The words are drawn into the banner
 * (scripts/mail/draw.mjs) and repeated as its alternative text, so change them here and redraw.
 */
export const SCENES = {
  confirm: { mood: 'asking', say: 'Is this time good for you?' },
  confirmed: { mood: 'booked', say: 'You’re booked!' },
  rescheduled: { mood: 'found', say: 'Here’s your new time!' },
  cancelled: { mood: 'asking', say: 'All done. It’s off the calendar.' },
  refunded: { mood: 'gone', say: 'Sorry, that time is gone.' },
  unreadable: { mood: 'gone', say: 'I’ve lost sight of a calendar.' },
  reminder: { mood: 'asking', say: 'Your meeting is coming up!' },
};

/** The size a banner is shown at. It is drawn at twice this. */
export const BANNER = { width: 554, height: 180 };
