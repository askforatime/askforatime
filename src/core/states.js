/**
 * Where a booking is. The calendar is changed only in the "calendar work" states, and each of
 * those is written down before its step is tried, so a step that was interrupted (a lost
 * response, a restarted object) is recognised and finished, never repeated.
 *
 *   held      -> reserved (guest confirms), cancelled (guest cancels), expired (nobody confirms)
 *   reserved  -> creating -> confirmed
 *   reserved, creating -> conflict (the time was taken), or discarding -> conflict
 *   confirmed -> moving -> move_issued -> confirmed; moving -> confirmed (new time taken)
 *   confirmed -> cancelling -> cancelled
 */
export const State = Object.freeze({
  /** Waiting for the guest to confirm on the web. Nothing is on the calendar. */
  Held: 'held',
  /** Ready to be placed on the calendar. Calendar work. */
  Reserved: 'reserved',
  /** The organizer event is being created. Calendar work. */
  Creating: 'creating',
  /** On the calendar with the guests invited. */
  Confirmed: 'confirmed',
  /** A move to `target` was asked for. Calendar work. */
  Moving: 'moving',
  /** The move was sent to the calendar and awaits its answer. Calendar work. */
  MoveIssued: 'move_issued',
  /** The guest cancelled; the event is being removed. Calendar work. */
  Cancelling: 'cancelling',
  /** An event that could not become a booking is being removed. Calendar work. */
  Discarding: 'discarding',
  Cancelled: 'cancelled',
  /** The time was taken before the booking reached the calendar. */
  Conflict: 'conflict',
  /** A hold nobody confirmed in time. */
  Expired: 'expired',
});

/** States with calendar work outstanding. */
export const CALENDAR_WORK = Object.freeze([
  State.Reserved,
  State.Creating,
  State.Moving,
  State.MoveIssued,
  State.Cancelling,
  State.Discarding,
]);

/** States that no longer hold a time. */
export const RELEASED = Object.freeze([State.Cancelled, State.Conflict, State.Expired]);

/** A list of states as an SQL value list. The values are the constants above, never input. */
export const sqlList = (states) => '(' + states.map((s) => "'" + s + "'").join(',') + ')';
