import { DescribeService } from './describe-service.js';
import { ListEventTypes } from './list-event-types.js';
import { ListAvailability } from './list-availability.js';
import { CreateBooking } from './create-booking.js';
import { GetBooking } from './get-booking.js';
import { RescheduleBooking } from './reschedule-booking.js';
import { CancelBooking } from './cancel-booking.js';
import { ConfirmBooking } from './confirm-booking.js';
import { PayForBooking } from './pay-for-booking.js';
import { ListBookings } from './list-bookings.js';
import { IssuePass } from './issue-pass.js';
import { CreateInvite } from './create-invite.js';

/** Every operation the service has. Add a class here and each surface exposes it. */
export const OPERATIONS = [
  DescribeService,
  ListEventTypes,
  ListAvailability,
  CreateBooking,
  GetBooking,
  RescheduleBooking,
  CancelBooking,
  ConfirmBooking,
  PayForBooking,
  ListBookings,
  IssuePass,
  CreateInvite,
];
