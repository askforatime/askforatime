# Architecture

How Ask for a time is built: the pieces, where each rule lives, and what may not change. Read
[DESIGN.md](DESIGN.md) for the principles behind it and the rules for adding to it.

This follows the operation-contract pattern of the TimeTrack architecture document
(`nwshq/timetrack`, `docs/superpowers/specs/2026-12-07-operation-layer-design.md`), adapted to a
service with no accounts.

```
web pages ─┐
REST ──────┤
MCP ───────┤
A2A ───────┼─> OperationRunner ─> surface and caller ─> booking token ─> fields ─> handle() ─> present()
Poppy ─────┤          │                                                      └─> BookingEngine ─> Providers
Slack ─────┤          └─> observers (Slack DMs), after each write                   (SQLite)     (Google, Outlook, Apple, Gmail)
CLI ─REST──┘
```

One Worker, one Durable Object (`BookingCalendar`, named `owner`) and its SQLite storage hold one
owner's whole service. `src/worker.js` hands every request to `createService` (`src/service.js`) and
from there to `BookingApp` (`src/app.js`), which
checks the host, picks the surface, applies the owner token, the optional private trial and the
address throttle, and lets the surface translate. Every surface runs the same operations through
the same runner.

## Running it yourself

`createService(storage, env)` returns one owner's service, `{ fetch, alarm }`, for whatever runs it:

- **With `OWNER_CONFIG_JSON`** it is a `BookingApp` that reads everything from its settings
  (docs/self-host-files.md). Every deployment made before the setup page is one of these.
- **Without it** it is a `SelfHostedOwner` (`src/selfhost/owner.js`), set up in the browser at `/setup`.
  It extends `HostedOwner`, so the owner's record, calendars, health and the email about an unreadable
  calendar are the hosted service's. What the hosted service takes from its settings it keeps in its
  own `hosted` table: the booking key, the Google app (its secret sealed), the address and the setup
  code. Mail goes through the owner's Gmail. `SetupConsole` (`src/selfhost/console.js`) extends the
  hosted `Console` in the same way, under the `base` path `/setup`, with the two steps before sign-in.

The setup code comes from `SETUP_CODE`. A server without one makes its own, prints it until the first
sign-in and then forgets it. Entering the code says where the link lives: without `PUBLIC_ORIGIN`, the
address the page was opened at becomes the link's, and a former address redirects there.

Two things run that service:

| Runs on                        | Entry                                                                             | Storage and alarm                                                                                                      | HTTPS   |
| ------------------------------ | --------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- | ------- |
| Cloudflare                     | `src/service.js`, `src/worker.js`                                                 | What runs for one owner (see [Running it yourself](#running-it-yourself)), and the Durable Object and the Worker entry |
| `src/selfhost/`, `src/server/` | The setup page of a self-hosted link, and the server that runs without Cloudflare |
| Your server                    | `src/server/main.js`                                                              | `FileStorage`: one SQLite file, one timer                                                                              | A proxy |

`src/server/` does for Node what the Workers runtime does by itself. `storage.js` has the few methods
of a Durable Object's storage that the code uses. It keeps the file locked, because the engine relies
on being the only writer. `http.js` turns Node's requests into the ones a Worker gets, and takes the
guest's address from the proxy. `public-fetch.js` is how Poppy reads the documents a stranger's agent
names: a server can reach a private network, which a Worker can't, so it connects to public addresses
only. `Dockerfile` and `compose.yaml` put it behind Caddy. Nothing outside `src/server/` may import
from `node:`, and `test/server.test.js` and `test/selfhost-workerd.test.cjs` set up both.

## The hosted service

`src/hosted/` runs many owners from one Worker (`deploy/hosted/wrangler.jsonc`), without changing
the booking code. Each owner is one Durable Object (`OwnerCalendar`, named by a random owner id)
that runs the same `BookingApp`, given the settings a self-hoster would deploy with
(`HostedOwner.settings()`): its origin is `https://<name>.askforatime.com`, its booking key is
derived from `HOSTED_KEY` and the owner id, its Google grant is the one the owner gave at sign-in
(stored sealed), and `MAIL_PROVIDER=resend` sends its mail through Resend
(`src/core/providers/resend.js`). One `OwnerDirectory` object maps link names, Google accounts and
Stripe customers to owner ids, so a name is claimed in one place.

| Path                           | Holds                                                                                                                                 |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| `src/hosted/worker.js`         | The entry: `APP_HOST` goes to the account pages, `<name>.HOSTED_DOMAIN` to that owner                                                 |
| `src/hosted/console.js`        | The account pages: claim a name, sign in, start the plan, hours, calendars, delete, Stripe's webhook                                  |
| `src/hosted/owner.js`          | `HostedOwner`: the owner's record, their settings as booking settings, and the app                                                    |
| `src/hosted/directory.js`      | `Directory`: names, Google accounts and Stripe customers to owner ids                                                                 |
| `src/hosted/google.js`         | Sign in with Google, which is also calendar consent (PKCE, state cookie)                                                              |
| `src/hosted/microsoft.js`      | Connecting a Microsoft account's calendars (PKCE, state cookie). Never a way to sign in                                               |
| `src/hosted/stripe.js`         | Checkout ($0.99 now, then $1.99 a month or $19.99 a year), the billing portal and webhook checks                                      |
| `src/hosted/payouts.js`        | `Payouts`: connecting an owner's own Stripe account; their prices, and "Getting paid" on the account page                             |
| `src/hosted/session.js`        | The signed, host-only session cookie                                                                                                  |
| `src/hosted/devices.js`        | The phone apps' device keys and the one-time sign-in codes that make them (PKCE-bound, 5 minutes)                                     |
| `src/hosted/app-api.js`        | `/app/`: the JSON the phone apps call for the owner's account, hours, pause and sign-out                                              |
| `src/hosted/connections.js`    | `Connections`: the further Google accounts, Microsoft and Apple accounts and calendar links an owner connects, sealed in their record |
| `src/hosted/calendars-page.js` | "Calendars I check": the page, its summary on the account page, the steps to add one, and the switches' script                        |
| `src/hosted/lookout.js`        | `Lookout`: emails the owner once when a calendar stays unreadable for half an hour                                                    |
| `src/hosted/shared-mcp.js`     | `SharedMcp`: the one MCP address for every hosted link, `mcp.HOSTED_DOMAIN`                                                           |
| `src/hosted/limits.js`         | `RequestLimits`: requests made there, counted per guest and for the service, and the notice when the service limit is hit             |
| `src/hosted/names.js`          | Which link names are allowed                                                                                                          |

`mcp.askforatime.com` is one MCP address for every hosted link, so a directory can list it.
`SharedMcp` extends the ordinary `McpSurface`: it builds its tools from the same operations, adds
`calendar` to each, finds the owner in the directory and runs the call in that owner's object
through `HostedOwner.ask`. A link answers 120 such calls in 15 minutes. `bookings.create` is also
counted by `RequestLimits` in the directory object: 3 per guest mailbox in 15 minutes and 10 a day
across all links, and 200 an hour for the service, after which `SUPPORT_EMAIL` gets one notice.
A request the link refuses is given back. Only a keyed hash of the guest's address is kept, until
its window ends and the next request clears it. `mcp` is a reserved link name, and the wildcard route already reaches it.

A phone app signs in at `/app/signin` with a PKCE challenge. After Google, the account pages
send a one-time code to `askforatime://signed-in` (never an address from the request), and the
app trades the code and its verifier at `POST /app/token` for a device key
(`d1.<owner>.<device>.<secret>`; only the secret's hash is stored, at most 10 devices). The app
sends that key to `/app/` and to the owner's link, where `HostedOwner.asOwner` passes the
request on with the owner key, so the booking service and its operations are unchanged.
Self-hosters' apps use the link and the owner key directly. The iPhone app is in `apps/ios/`
(SwiftUI, project generated by XcodeGen from `project.yml`); its README says how it is built.

`OWNER_PLACES` limits how many owners there may be. Once they are taken, the account pages send new
people to the early list, before Google is asked anything, and owners sign in as before. It is set
in production until Google approves the calendar permissions; without it there is no limit.

A link takes bookings while its Stripe subscription is `trialing`, `active` or `past_due` and the
owner has not paused it. With `STRIPE_MANAGED_PAYMENTS` on, checkout uses Stripe's Managed
Payments, so Stripe (as Link) is the merchant of record and handles sales tax and VAT; the product
carries tax code `txcd_10103000` (SaaS, personal use), and prices add tax on top unless their tax
behavior is set to inclusive in Stripe. Deleting an account cancels the subscription, revokes the Google grants
and erases the owner's object and directory rows. `test/hosted.test.js` covers the pieces and
`test/hosted-workerd.test.cjs` runs the Worker in workerd from sign-up to an open link.

## The pieces

| Path                      | Holds                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/core/engine.js`      | `BookingEngine`: the ledger, offers, holds, the calendar state machine, mail, reminders. No HTTP                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `src/core/providers.js`   | The engine's view of the outside world, composed from `src/core/providers/`: `remote.js` (the one HTTP client and its safe error codes), `grants.js` (OAuth tokens), `availability.js` (busy times from Google, Outlook, Apple and subscribed calendars; `outlook.js`, `apple.js` and `feed.js` read the last three), `google-calendar.js` (the organizer calendar) and `mail.js` (messages and invitations; their words and look come from `src/mail/`). The only code that leaves the Worker                                                                                                                                                                                                                              |
| `src/core/states.js`      | The booking states, which ones have calendar work outstanding, and how they move. `engine.advance()` runs one step per state                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `src/core/payments.js`    | `Payments`: what a paid booking costs, its Stripe page and its refund, in a `payments` table of its own. `price.js` reads and words a price                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `src/core/reminders.js`   | When a booking's reminder goes out, and when short notice means an hour before or none                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `src/core/event-types.js` | `EventTypes`: event types and booking rules read from `POLICY_JSON`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `src/operations/`         | `Operation`, `Field`, `Shape` (answers as JSON Schema), `Actor`, `OperationRunner`, `OperationRegistry`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `src/operations/catalog/` | One class per operation, and `BookingPresenter`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `src/surfaces/`           | One class per surface. Each only translates. `catalog.js` lists the machine surfaces `SURFACES` can turn on and the contract a surface meets. `picker.js` draws the slot picker's days, times and script. `chat/` is the picker and booking card that chat apps show for an MCP tool's result: `cards.js` draws them with `picker.js`, `view.js` runs them, `bridge.js` talks to the chat app, `newest.js` folds away a picker the assistant has listed again, and `scripts/chat/build.mjs` bundles them into `page.js`, which MCP serves as a `ui://` resource. `tim.js`, `page-style.js` and `fonts.js` hold the page brand, and `previews.js` the pictures chat apps show with a link (`scripts/previews/` redraws them) |
| `src/mail/`               | The emails. `letter.js` holds the words of each kind as data, `render.js` draws them as HTML and as plain text, `scenes.js` says what Tim does at the top, and `art.js` serves the banners at `/mail/<kind>.gif` (or `.png` for reduced motion). `scripts/mail/` redraws the banners                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `src/app.js`              | Wires the above; host check, rate limit, the optional private trial (`src/core/private-trial.js`), routing                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `src/worker.js`           | The Durable Object and the Worker entry                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `cli/askforatime.js`      | The CLI, a client of REST                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `site/`                   | askforatime.com: the homepage, the guides in `docs/guides/` and the privacy policy and terms in `docs/legal/` and the support page in `docs/support.md`, rendered to static pages by `build.mjs`, with the site map, link previews, `llms.txt` and Markdown copies that search engines and assistants read. `worker.js` adds one form, the early list, which stores addresses in a Resend segment. Deployed apart from every booking Worker with `deploy/site/wrangler.jsonc`                                                                                                                                                                                                                                               |

## The Android app

`apps/android/` is the owner's app, in Kotlin and Jetpack Compose. Like the CLI it is a client of
REST, so it runs operations and decides nothing about bookings. A hosted owner signs in with Google
through `/app/` on the account host and changes their hours there; a self-hoster gives their link
and owner key. `apps/contract/` holds real answers from the service, which the app's own tests
decode, and `test/apps-contract.test.js` fails when the service stops answering in that shape. The
app has its own workflow, `.github/workflows/android.yml`, and [its own
README](apps/android/README.md).

`.github/workflows/release.yml` sends both phone apps to internal testers when a release is made:
Android through `scripts/release/play.mjs`, iPhone through Xcode and `apps/ios/ExportOptions.plist`.
[docs/app-releases.md](docs/app-releases.md) has the setup.

## An operation

```js
export class CancelBooking extends Operation {
  get name() {
    return 'bookings.cancel';
  }
  get title() {
    return 'Cancel a booking';
  }
  get description() {
    return 'Cancels a booking ...';
  }
  get kind() {
    return Kind.Destructive;
  } // Query, Command or Destructive
  input() {
    return [Field.booking().required()];
  }
  async handle({ booking }) {
    await this.engine.cancel(booking);
    return this.engine.row(booking.id);
  }
  present(row) {
    return new BookingPresenter(this.engine).present(row);
  }
}
```

`title` is what a person reads when their assistant asks to run it. `audience` is `Guest` by default or `Owner`. `mailsPeople` marks a step that can mail a guest. `isWebOnly` marks a step only a person may take.

## Where a rule lives

| Question                                   | Place                                                                                   | Example                                                     |
| ------------------------------------------ | --------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| May this caller use this surface for this? | The runner: `isWebOnly`, `audience`                                                     | An agent cannot run `bookings.confirm`                      |
| May this caller touch this booking?        | `Field.booking()`: the runner resolves the manage token before it reads any other field | A wrong token is "Booking not found" whatever else was sent |
| Is this value acceptable?                  | The field's type and limits                                                             | An email address, an ISO time with an offset                |
| Does the state allow this?                 | The engine, in the same turn as the write                                               | The time is still free; the booking is still confirmed      |

The runner refuses an input name the operation does not declare, on every surface.

## What each surface translates

|       | Reads                                        | Writes                                                      | A refusal becomes                                                                                 |
| ----- | -------------------------------------------- | ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Web   | `GET` page                                   | Same-origin form `POST`, then a redirect to the manage link | An HTML page with the message (a field error is 400)                                              |
| REST  | `GET` with a query string                    | `POST` with a JSON object                                   | `{"error": {"code", "message", "fields"}}` with 4xx                                               |
| MCP   | `tools/call`                                 | `tools/call`                                                | A tool result with `isError`                                                                      |
| A2A   | `message/send`                               | `message/send`                                              | A `rejected` or `failed` Task                                                                     |
| Poppy | A conversation message with `data.operation` | The same                                                    | A Company message whose `data.error` holds the refusal; protocol errors are `{"error": "<code>"}` |
| Slack | A command, mention or DM                     | A click on a time                                           | A private message from Tim                                                                        |

The runner takes observers (`runner.observe(fn)`), called after each write that succeeds. Tim's
DMs are one (`SlackNotifier`, registered by Slack's entry in `src/surfaces/catalog.js`), so a
booking made on any surface can be announced in Slack without the surface knowing. A failing
observer never reaches the caller; it is logged with the operation name and error only.

`Refusal` is the only error a surface shows. Anything else is a fault and the caller gets a
generic message. A JSON write needs `Content-Type: application/json`, which a page on another
site cannot send without a preflight the service never answers.

## Differences from the TimeTrack design

| TimeTrack                                           | Here                                                           | Why                                                                                                                    |
| --------------------------------------------------- | -------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| A signed-in user with permissions                   | A capability: the booking token, or the owner token            | Guests have no account. Asking for one would be the UI this service avoids                                             |
| `Field::record` asks a policy                       | `Field.booking()` verifies the token's signature               | Holding the link is the whole authority                                                                                |
| Web-only operations hide form details               | Two web-only operations, `bookings.confirm` and `bookings.pay` | The first is the proof that a person reads the guest's mailbox. The second keeps paying out of chats                   |
| Audit log row per write, in the write's transaction | Not built                                                      | Bookings carry `channel` and `agent`. A log belongs in the runner when it is added                                     |
| A2A tasks stored 30 days                            | Not stored                                                     | Every result is readable again through `bookings.get`                                                                  |
| Laravel validation and transactions                 | The engine's own checks inside the Durable Object              | A Durable Object runs one turn at a time, so a check and its write with nothing awaited between them cannot interleave |

## Surfaces plug in through one catalog

`src/surfaces/catalog.js` lists every machine surface `SURFACES` can turn on, as
`{ name, create(parts), listed }`. A surface is `{ handles(url), fetch(request, url, actor) }`,
and may add:

- `verifiesRequests`: it proves each request itself (Slack's signatures), so the app skips the
  owner token, the private trial and the address throttle for it.
- `refusal(error)`: its protocol has its own error shape (Poppy).
- `listed: true` on its entry puts it in the discovery catalog at `/.well-known/ai-catalog.json`.

An unknown name in `SURFACES` fails at startup. The human surface (`src/surfaces/human.js`, with
`pages.js` and `html.js`) is always on.

## A booking's life

`src/core/states.js` names the states and how they move. The calendar is changed only from the
states with calendar work outstanding, and each is written before its step is tried, so a step
that was interrupted is recognised and finished, never repeated:

```
held      -> reserved (guest confirms), cancelled (guest cancels), expired (nobody confirms)
reserved  -> creating -> confirmed
reserved, creating -> conflict (the time was taken), or discarding -> conflict
confirmed -> moving -> move_issued -> confirmed; moving -> confirmed (new time taken)
confirmed -> cancelling -> cancelled
```

`engine.advance()` runs one step per state (`place`, `relocate`, `discardEvent`, `removeEvent`),
then `sendPendingMail()`. A step that throws is retried by the alarm with backoff. Mail and
reminders have their own small state per booking revision, so a mail is sent at most once.

### A paid booking

An event type with a `price` is always held, and paying is what moves it from `held` to `reserved`.
The money has states of its own in the `payments` table, one row per paid booking, with the price and
refund terms it was made at:

```
due -> open (the guest went to Stripe's page) -> paid
open -> due (the page closed unpaid), or refunding (paid, but the hold was gone)
paid -> refunding (cancelled in time, or the time was taken) -> refunded
```

There is no webhook. `payments.settle()` asks Stripe when the guest comes back, when anyone reads
the booking, every two minutes from the alarm while a page is open, and before the hold is let go.
While Stripe can't be reached, a time that may have been paid for stays held. The page and the hold
end together, and opening it twice makes one page (the idempotency key is the booking and the page's
end). The calendars are read before the guest is sent to pay and again after, and a time lost in
between is refunded with a `refunded` mail. Each answer from Stripe is checked against the booking,
its amount and its currency. `engine.advance()` always tries an owed refund, even when the calendar
or the mail fails.

`src/core/providers/stripe.js` is the owner's own Stripe account, through `STRIPE_SECRET_KEY`.
`src/hosted/stripe.js` is a different thing: our own subscriptions.

A hosted owner charges through an account of their own too. `src/hosted/payouts.js` makes it with
Stripe Connect (Accounts v2), sends the owner to Stripe's page to fill it in, and keeps its id and
whether it is ready in their record as `payments`, beside the `prices` they set. The same adapter then
calls Stripe with our platform key and a `Stripe-Account` header (`STRIPE_ACCOUNT`), so each payment
is a direct charge: the owner is the seller, and no fee is added for us. The platform is a second
Stripe account of ours (`STRIPE_CONNECT_KEY`), because one that uses Managed Payments can't be a
Connect platform. Without that key the account page doesn't offer any of this. Meetings with a price
are left out at `mcp.askforatime.com` (`HostedOwner.ask`). Deleting an account closes open payment
pages and finishes refunds first, and stops if Stripe can't be reached.

Every mail is one letter drawn twice, as HTML and as plain text, whichever way it is sent (Gmail or
Resend). Its pictures come from the owner's own origin, before the throttle and the private trial,
and the hosted Worker answers them for any link, so mail about a paused or deleted link still looks
whole.

The hosted service writes one more, to the owner: `src/mail/notice.js`, when a calendar can't be read.
`HostedOwner.noteHealth` hears of every read, `Lookout` sets the owner's alarm to read again half an
hour after the first failure, and what still fails then is one email. A calendar that answers is
forgotten, so its next failure is a new one. A paused link sends nothing.

## The outside world

`src/core/providers.js` is the only code that leaves the Worker. It composes
`src/core/providers/`: `remote.js` (the one HTTP client: deadline, no redirects, and a
`RemoteError` whose diagnostic holds only allowlisted codes), `grants.js`, `availability.js`,
`outlook.js`, `apple.js`, `feed.js`, `google-calendar.js`, `mail.js`, `stripe.js` (payments for meetings) and `resend.js` (the hosted service's mail). Every event read back from Google is checked against the
booking before it is trusted. Tests replace the whole provider with the in-memory one in
`test/support.js`, which has the same shape.

### Combining calendars

A time is offered only when it is free in every calendar in `OWNER_CONFIG_JSON`: `google`,
`outlook`, `apple` and `feeds`. They are read together, and one that fails or answers
incompletely closes availability, because offering a time that is taken is the worse mistake.

Every read calls each calendar, a dozen requests for a busy owner, and Cloudflare caps how many a
Worker makes at once (50 on its Free plan). So a list with no `week` looks for the first open one
in a single read, and lists asked for at the same moment share a read (`busyForList` in the
engine). A booking always reads for itself.

Google and Microsoft answer with busy times. Apple calendars (CalDAV, `apple.js`) and subscribed
ones (`feed.js`) answer with iCalendar text, which `src/core/icalendar.js` turns into busy times:
time zones, recurrence rules, moved and skipped occurrences. A rule or zone it doesn't know throws
rather than being skipped. An Apple password is sent only to `icloud.com` hosts, whatever address
the server gives, and the feeds an account subscribes to are fetched without it. Links must be
public `https` names, checked again at each redirect.

On the hosted service an owner connects calendars on their own page, `/calendars`. `Connections` reads each
once before keeping it, seals its secret with the owner's key, and hands all of them to the booking
service as the same `OWNER_CONFIG_JSON` a self-hoster writes. A further Google account is asked
only for `calendar.events.freebusy`. After every read `Availability` reports which sources failed,
and `HostedOwner` keeps that so the calendars page can name the calendar that needs its owner.

## Storage

One Durable Object named `owner` holds everything. `BookingEngine.migrate()` only adds: four
columns (`event_type`, `channel`, `agent`, `expires`) on top of the original schema, and two
states, `held` and `expired`. A surface that keeps state of its own owns tables named after it
(`poppy_*`) and creates them itself. A booking token in a `GET` query string is as exposed as the
manage link itself, which is also a URL; request logging is off in `wrangler.jsonc`. The
hosted Worker stores no logs either, because Cloudflare keeps the request address with every entry;
`wrangler tail` shows its errors live.

## Keys and capabilities

Every key is derived from `BOOKING_KEY` with HKDF and the fixed salt in `src/core/crypto.js`.
Manage links, offers, passes, rate-limit buckets and sealed refresh tokens all depend on it, so
changing `BOOKING_KEY` or the salt breaks every link already sent. There are no accounts: a manage
link is a guest's whole authority over one booking, the owner token unlocks owner operations, and
a pass signed by the owner lets an agent book one address directly. An invite (`i1.` in
`engine.issueInvite`) is the owner's signature over one event type, up to five start times, an
expiry and an optional guest address. It grants nothing by itself: `availability.list` with an
invite lists whichever of its times are still open, and the booking then goes through the
ordinary offer and channel rules. The human surface serves it at `/i/<invite>`.

## What must not change

book.ivannovak.com runs this code from `deploy/ivannovak/`, retired: `MOVED_TO` sends its booking
pages to ivan.askforatime.com, and only its manage links still work there. Its Worker name
(`ivannovak-booking`), Durable Object class (`BookingCalendar`), binding (`BOOKINGS`), migration
tag (`v1`), `BOOKING_KEY` and the stored state words keep its ledger and every link it issued
working. `test/cutover.test.js` and `test/states.test.js` guard them.
