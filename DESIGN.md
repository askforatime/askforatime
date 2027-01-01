# Design

The principles Ask for a time is built on, and the rules that keep it that way. Every change is
measured against this file. [ARCHITECTURE.md](ARCHITECTURE.md) says how the system is built today;
this file says why, and what a change must respect. If a change needs a rule here to bend, change
this file in the same pull request and say why.

## What the product is

- **Agents book on a person's behalf.** Ask for a time replaces a booking page with a service that
  people and their AI assistants use the same way.
- **People see only three screens:** calendar consent, the slot picker and the manage link. No
  accounts, no sign-up, no dashboard. A new need is met by an operation, not a screen.
- **The hosted service bends this for owners only.** A hosted owner signs in with Google (which is
  also calendar consent), pays through Stripe's own pages and has one settings page at
  my.askforatime.com. Calendars have a page of their own under it, because an owner may juggle
  twenty: one line per account, switches that save themselves, and one way to add another. Guests still see only the slot picker and the manage link, and an owner's
  booking service is the same code a self-hoster runs.
- **So does a self-hosted link, for its owner only.** `/setup` on the link is the calendar consent
  screen, grown to hold what consent needs: the owner's own Google app, their sign-in, hours and
  calendars. It is the hosted account page's own code without names or billing, so the two can't
  drift apart. Nobody claims a link without its setup code, and after that only the Google account
  it was set up with gets in. A deployment run from files has no such page.
- **The phone apps bend it the same way, for owners only.** An owner's app has three screens of
  its own: Home (what's next and the times to offer), a booking, and Settings. Its settings are
  the account page's own record, read and written through `/app/` on the account host, so the web
  and the phone cannot disagree. Each phone signs in with Google once and gets its own device key,
  which the owner can sign out on its own; the booking service still sees only the owner key.
  Guests never need the app: every ask is a link that opens the slot picker or an App Clip.
- **A person stays in charge.** A booking an agent asks for is held until the guest confirms it on
  the web, from the email it gets. Only a pass the owner issued lets an agent book directly.
  Confirming a hold is web-only, on every surface, Slack included.
- **An invite is the owner choosing, and the guest's tap is the guest confirming.** An owner can
  sign a few open times into one link (`invites.create`). A guest who picks one of them on the
  web is booking in person, so the pick is their confirmation and the web rule applies, as on the
  slot picker. An agent that books from an invite is still held like any other agent booking.
- **Paying is how a guest confirms a meeting that has a price.** So a paid booking is always held
  first, whoever asks and whatever `bookings` or a pass says, and nothing reaches the calendar
  before the money does. Paying is web-only (`bookings.pay`): an assistant is told the price and the
  refund terms, and never gets the payment page. The ChatGPT and Claude directories both turn away
  services that sell or move money from inside a chat.
- **The money is the owner's, from guest to bank.** It goes to the owner's own Stripe account, on
  Stripe's own page. We hold none of it, take no cut and never see a card. On a hosted link
  the owner connects Stripe once and is still the seller. Meetings with a price stay off the shared
  assistant address, which is listed in those directories.
- **When in doubt, the guest gets their money back.** If the time is gone by the time they have paid,
  or the owner calls it off, the refund is full and nobody has to ask for it.
- **It is free to run yourself, where you like.** The same code runs on a server of the owner's own,
  as one Node process with one SQLite file, and in their Cloudflare account, with no other service.
  Neither is a lesser version: a feature that works on one works on the other. The hosted layer stays thin and flat-priced.
- **The hosted layer asks for as little as it can.** It requests no Gmail scope: booking mail goes
  through Resend from the service's own domain, and replies go to the owner. Its only sensitive
  Google scope is `calendar.events.owned`, and only the account bookings go to is asked for it.
- **Every calendar an owner has counts, or none do.** A time is offered only when it is free in
  all of them. A calendar that can't be read closes the link, is named first on the calendars page, and
  after half an hour is one email to the owner,
  because offering a time that is taken is the worse mistake. An Apple calendar needs an
  app-specific password, which can open more than calendars: the page says so before it asks, the
  password is sealed with the owner's key, and it is sent only to Apple.

## One operation, many surfaces

- **Declare each operation once** in `src/operations/catalog/`: its name, who may call it, its
  fields, what it does and what it returns. REST, MCP, A2A, Poppy, Slack, the CLI and the pages all
  run it through `OperationRunner`.
- **A surface only translates.** It reads its protocol's request, runs an operation and writes its
  protocol's answer. It decides nothing about bookings. If two surfaces would need the same logic,
  that logic belongs in an operation or the engine.
- **The surfaces must agree.** `test/surfaces.test.js` fails if REST, MCP and A2A expose different
  operations or inputs. A new surface joins that test.
- **The shared assistant address adds only whose calendar.** `mcp.askforatime.com` offers what a
  link's own `/mcp` offers a guest, with one more input, `calendar`, and `test/shared-mcp.test.js`
  fails on any other difference. It has no owner operations, never lists or searches names, and
  never contacts another host: a self-hosted link is answered with its own address.
- **A chat app may draw the slot picker and a booking, and they are the same screens.** Where an
  assistant's app shows MCP Apps, `availability.list` appears as the web picker's own week and
  times, and a booking as a card. It adds no new power: the page reads what the assistant reads,
  picking a time asks the assistant to ask for it, and the guest still confirms from the email.
  The page never collects an address, never books by itself and never links to the confirm step.
  Apps without it get the same answer as text.
- **Limits count what can be harmed, not who is calling.** Assistants call from their company's
  addresses, so an address says little. Requests are counted per link, per guest mailbox across
  every link, and for the whole service, because each one mails someone.
- **A tool says what it does before it runs.** Every operation has a title, and MCP marks each one
  that writes and each one that can mail a guest, so an assistant asks its person first.
- **An answer over MCP holds facts, not instructions.** How to book is told once, when an assistant
  connects, because directories refuse services that steer an assistant from inside an answer. So
  `service_describe` leaves out the `how_to_book` that REST and A2A, which have no such greeting,
  still give. Tools are named one way there, `availability_list`, in every description.
- **Every operation declares its answer too.** `output()` describes it with `src/operations/shape.js`,
  MCP and OpenAPI publish it, and a test checks real answers against it.
- **A new surface is one catalog entry** in `src/surfaces/catalog.js` and its own folder. `app.js`
  does not name surfaces.

## Where rules live

Each kind of rule has one home (see the table in ARCHITECTURE.md). In short:

- Who may call what: the operation's `audience` and `isWebOnly`, checked by the runner.
- Which booking a caller may touch: the signed manage token, resolved before any other field.
- What a value may be: its `Field`.
- What the state allows: the engine, checked in the same turn as the write, with nothing awaited
  in between.
- Booking rules that differ by channel are data (`bookings.web`, `bookings.slack`,
  `bookings.agents` in `POLICY_JSON`), not `if` branches.

## Safety by construction

- **Refuse, don't crash.** `Refusal` is the only error a caller sees. Anything else is a fault and
  the caller gets a generic message.
- **Escape by default.** Pages are built with the `markup` template tag (`src/surfaces/html.js`),
  which escapes every value unless it is already markup. Slack text goes through its own `esc`.
- **Capabilities, not accounts.** Holding a manage link is the whole authority over a booking.
  Tokens and signatures are checked with HMAC verification, never compared with `===`.
- **Nothing personal in logs or diagnostics.** Logs carry operation names and error names only.
  Provider diagnostics carry only allowlisted codes.
- **Trust nothing from a provider until checked.** Every calendar event read back is verified
  against the booking before the booking moves on.
- **Never repeat a side effect.** Record the step before trying it, so a retry finishes it instead
  of doing it twice (see "A booking's life" in ARCHITECTURE.md).

## Compatibility

- book.ivannovak.com is retired: its booking pages lead to ivan.askforatime.com. The manage links it
  issued must keep working until its last booking is over (docs/retire-book-ivannovak.md). Never rename its Worker, Durable Object class, binding or
  migration tag, never change `BOOKING_KEY` or the key salt, and never change a stored state word.
- Storage changes are additive. `migrate()` adds columns and tables and never rewrites or drops.
- Refactors keep behaviour. When a change should not alter output, prove it: the pages refactor
  compared every rendered page byte for byte before and after.

## Code

- **Plain modern JavaScript on Node and workerd, no runtime dependencies.** Dev tools are pinned.
  Reach for a dependency only when writing it ourselves would be less safe.
- **Small classes with one job**, named for what they are (`GoogleCalendar`, `PrivateTrial`). A
  file that does several jobs is split, as `providers.js` was.
- **Name things instead of repeating literals.** Booking states come from `State`, never a string.
- **Comments say why**, and what a reader cannot see from the code. A comment that repeats the
  code is removed.
- **Copy is data.** Wording lives in tables or in one module per voice (`src/mail/letter.js`,
  Slack's `tim.js`), not in nested ternaries.
- **Tests describe behaviour** in sentences a person can read, run against the real app with an
  in-memory calendar, and never get skipped to turn CI green.
- **Formatting is Prettier's.** `npm run lint` must pass.

## Brand and voice

- The brand is **Tim**, the playful yellow clock mascot (direction C). Don't propose hybrids or
  other directions.
- Colours: Tim yellow `#FFC83D`, navy outline `#1F2340`, sky `#DFF1FF`, coral `#FF6B5E`. Type:
  Baloo 2 for headings and the lowercase wordmark, Nunito for body text, both self-hosted so no
  font host sees a guest.
- **Tim speaks in the first person**, briefly and warmly: "I found some times with Ivan." Tagline:
  "Need a time? Ask Tim."
- Tim's moods (asking, checking, found, booked, gone) each have a short CSS loop that stops under
  `prefers-reduced-motion`.
- **Picking a time is day first, then time, then details.** The slot picker shows a week as a strip
  of days, the picked day's times as buttons, and the guest's fields only once a time is picked.
  No time is picked for the guest, except an invite's only one. Days with nothing open can't be
  picked, and the button names the time it books. It works without its script.
- **Open times start at the first week that has any.** `availability.list` does this when no week is
  asked for, so the web picker and every assistant open on the same days. Weeks are counted from
  today, not from a Monday, so every answer gives its first and last date.
- **In a chat, Tim is a guest.** The chat app brings the background, the text colours and the type
  (Claude and ChatGPT both ask for that), and Tim brings himself, the yellow and the rounded
  shapes. The wordmark and Baloo 2 stay out. It fits the chat's light and dark themes and loads
  nothing from anywhere.
- **Mail is a screen too.** Every email gets the same care as a page: Tim, the time in the guest's
  own zone, one clear next step, and dark mode. Never send bare text. The facts stay live text, so
  an email still works with its pictures blocked.
- **Mail keeps guests private.** Its pictures come from the owner's own origin at an address every
  guest shares, so there is no open tracking. It never quotes a note, because anyone can ask for a
  time in someone else's name.
- **A link is a screen too.** A booking link pasted into a chat shows Tim and, for an invite with
  one time, that time with its zone named. A preview never carries the guest's address, and its
  picture comes from the owner's own origin at an address every guest shares.
- **Every hosted page and email a guest sees carries one quiet way to get a link of their own.** It
  sits in the footer beside the wordmark, never above it, never in a chat, and it doesn't say whose
  link the guest came from. A self-hosted copy shows none unless its owner sets `JOIN_URL`.
- `THEME=plain` keeps the unbranded pages and mail for a deployment that is not ready to switch.

## Working on it

- Every change gets its own branch, its own git worktree off the newest `main` and an early draft
  pull request. Pull requests are squash-merged one at a time.
- Pull request titles are Conventional Commits. They decide the next version (see
  [CONTRIBUTING.md](CONTRIBUTING.md)). A release tags a version, sends the phone apps to internal testers and deploys nothing.
- Deploying to production, merging and changing production secrets are a person's decision. Test
  deploys go to separate test Workers.
