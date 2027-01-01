---
title: Privacy policy
description: What the hosted Ask for a time collects, why, who helps us run it, and how to get your data deleted.
updated: 30 December 2026
---

# Privacy policy

Ask for a time gives you a booking link that people and their AI assistants can use to find a time
with you. This policy covers the hosted service at askforatime.com and the people it touches: the
owners who have a link, the guests who book with them, and anyone who joins our early list.

Ask for a time is run by Novak Web Solutions, LLC ("NWS", "we", "us").

If you run Ask for a time yourself from the open-source template, your copy runs on your own
server or Cloudflare account and we never see its data. This policy does not apply to it.

The short version: Tim looks for when you are busy, and never keeps or shares what your meetings
are about. He
touches only the calendar events he created. We don't sell data, show ads or use your data to
train AI models, and you can delete everything at any time.

## What we collect

**If you have a link (an owner):**

- **Your Google account basics:** your name, email address and Google account ID, from Google
  sign-in. They make your account, so there is no password to keep.
- **Your free and busy times** for the calendars you choose. From Google we see only the start and end of
  each busy block, never titles, descriptions, attendees or locations of your other events.
- **The other calendars you connect**, if you do. For a Microsoft account, its email address,
  account ID, the names of its calendars and an encrypted key that shows us when you are busy,
  not what your meetings are about. For an Apple account, its email address, the
  names of its calendars and the app-specific password you make for us. For a calendar link, the
  link and the name you give it. Apple and calendar links send us whole events, not only busy
  times. We work out when you are busy from them and never store the events. A link's events can
  stay in memory for up to five minutes.
- **The events Tim creates** for your bookings. Tim reads, changes and cancels only those.
- **A key to your calendar** (an OAuth refresh token), stored encrypted, so Tim can keep checking
  your availability while you are away. Apple passwords and calendar links are encrypted too.
- **Your settings:** your link name, your hours, your meeting types and your booking rules.
- **The phones you sign in to our app**, if you do: the name each phone gives, when it signed in and a
  one-way fingerprint of its key.
- **Billing status:** whether your plan is active and the Stripe customer and subscription IDs
  that tell us so. We never see or store your card.
- **Your Stripe account for charging guests**, if you connect one: its ID, whether it can take
  payments and the prices you set. What you tell Stripe about yourself stays with Stripe.

**If you book with someone (a guest):** your name, email address, time zone, the time you chose
and anything you write in the booking note. If an assistant booked for you, we also keep the name
it gave and whether you confirmed. If the meeting has a price, we keep the amount, whether it was
paid or refunded and Stripe's IDs for the payment. You pay on Stripe's page, to the person you are
booking, and we never see your card.

**If you join the early list:** your email address.

**When anyone visits:** the service needs your IP address to answer a request and to limit
abuse. For the rate limit we keep only a keyed, one-way count per address, and our own request and
error logs are not stored. When an assistant asks for a time through mcp.askforatime.com,
we count requests to each guest's email address for about a day, so nobody is flooded. The count
uses a scrambled code, not the address itself. Cloudflare, which hosts the service, keeps a sample of the requests it
receives, with the page address and your IP address, for about a month. Only we and Cloudflare can
see it.

We use one cookie to keep an owner signed in, and one that lasts at most 15 minutes while they sign
in with Google or connect a Google or Microsoft account. There are no analytics, advertising or tracking
scripts, and our fonts are served by us so no font host sees you.

## How we use it

- To show your availability to the people and assistants you share your link with, and only as
  free or busy.
- To create, move and cancel the calendar events for bookings made through your link, with a
  Google Meet link and an invitation for your guest.
- To send booking emails: the "please confirm" email for a booking an assistant asked for, the
  invitation, updates, cancellations and reminders.
- To email you, once, when we can no longer read one of your calendars and your link stops
  showing times.
- To run your account and your plan, and to answer you when you write to us.
- To keep the service safe: rate limits, and holds that lapse if a guest never confirms.

We use a guest's details only to run the booking they made, and to share them with the owner
they booked.

## Google user data

When you connect a Google account, Ask for a time asks for these permissions and uses each one
only as described:

| Permission                                                                           | Why                                                                                                                                             |
| ------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Sign in with Google (`openid`, `email`, `profile`)                                   | To create your account and know it's you.                                                                                                       |
| See availability on your calendars (`calendar.events.freebusy`)                      | To offer only the times you are free. We read busy blocks, not event details.                                                                   |
| See, create, change and delete events on calendars you own (`calendar.events.owned`) | To put a booked meeting on your calendar, move it when a guest reschedules, and remove it when they cancel. Tim acts only on events he created. |

We do not ask to read or send your email. Booking emails are sent from askforatime.com by our
email provider.

Ask for a time's use and transfer to any other app of information received from Google APIs will
adhere to the [Google API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy),
including the Limited Use requirements. In particular:

- We use Google user data only to provide and improve the booking features you can see in the
  app.
- We transfer it to others only as needed to provide those features (to the guest you booked
  with, and to the processors below that host and run the service), to comply with law, or as
  part of a merger or sale with notice to you.
- We never use it for advertising, never sell it, and never use it to train or improve
  generalized AI or machine-learning models.
- No person at Ask for a time reads it, unless you ask us to for support, it is needed for
  security or to comply with law, or it has been aggregated and anonymised for operations.

## Apple calendars

Apple gives other services one way to read an iCloud calendar: an app-specific password that you
make and can cancel at [account.apple.com](https://account.apple.com/). Such a password could also
open your iCloud Mail and Contacts. We use it only to read your calendars, send it only to Apple,
and erase it when you disconnect the account.

## Who helps us run it

We share data only with the companies that run parts of the service for us, each bound to use it
only for that job:

| Company    | What it does                                                    | What it handles                                    |
| ---------- | --------------------------------------------------------------- | -------------------------------------------------- |
| Cloudflare | Hosts the service and stores each owner's data in its own store | Everything above                                   |
| Google     | Sign-in, calendar and Google Meet                               | Your account basics, availability and Tim's events |
| Apple      | iCloud calendars, only if you connect them                      | Your Apple email address and the password you made |
| Microsoft  | Outlook calendar, only if you connect one                       | Your availability                                  |
| Stripe     | Payments, through Link as merchant of record                    | Your email address, billing details and card       |
| Stripe     | Payments to an owner who charges for a meeting                  | A guest's email address, the meeting time and card |
| Resend     | Sends booking emails and the early-list email                   | The email address and the booking details in it    |

Data may be processed in the United States and other countries where these companies operate. We
don't sell or rent personal information, and we don't share it for cross-context advertising.

## How long we keep it

- Your account, settings, bookings and calendar key: as long as your account is open. Delete
  your account and we delete them, and the calendar key, within 30 days. Removing Ask for a time
  from your Google account's [third-party connections](https://myaccount.google.com/connections)
  revokes the key at once. For Microsoft, remove it at [My Apps](https://myapps.microsoft.com/) or, for a
  personal account, at [your app permissions](https://account.live.com/consent/Manage).
- A booking hold that nobody confirms lapses on its own and keeps no calendar event.
- Billing records: Stripe keeps them as long as the law requires.
- The early list: until the hosted service opens and we send the one email, or until you leave.

## Your choices and rights

You can see and change your settings, pause your link and delete your account from your settings
page. Write to us for a copy of your bookings, or if you want us to do any of this for you. Wherever you live,
you can ask us what we hold about you, ask for a copy, ask us to correct or delete it, or object
to how we use it, and we answer within 30 days. If you are in the EU, the UK or California you
have these rights by law too, and you may complain to your data protection authority.

A guest can ask the owner they booked with, or us, to delete their booking details.

## Security

Every link a guest gets is signed, refresh tokens are encrypted at rest, and each owner's data
lives in its own store, apart from everyone else's. All traffic is encrypted in transit. The code
is open source, so anyone can check how it works.

## Children

Ask for a time is not meant for children under 16, and we don't knowingly collect their data.

## Changes

If we change this policy, we update the date at the top. If a change matters, we email owners
before it takes effect.

## Contact

Write to [hello@askforatime.com](mailto:hello@askforatime.com) with any question or request.
