# Ask for a time

**An open-source booking link for people and for their AI assistants.** Share one link, and guests
pick an open time on a page, or their assistant asks for one over MCP, REST or A2A. A person always
confirms.

- **See it:** [askforatime.com](https://askforatime.com)
- **Connect Claude, ChatGPT, Cursor or another MCP app:** add `https://mcp.askforatime.com/mcp`, then
  follow [Connect your assistant](https://askforatime.com/guides/connect-assistants/)
- **Run it yourself, free:** [the setup guide](https://askforatime.com/guides/self-host/), about 45 minutes
- **Build on it:** [the developer reference](https://askforatime.com/guides/developers/)
- **Ask something:** [questions, answered](https://askforatime.com/guides/questions/) or [support](https://askforatime.com/support/)

It runs as one Cloudflare Worker with one SQLite-backed Durable Object, talks to Google Calendar,
Gmail, Microsoft Graph and iCloud directly, and needs no other service. `src/hosted/` runs the same
code for many owners at askforatime.com, and `apps/` holds the owner's iPhone and Android apps.

## What it does

Every capability is an **operation**, declared once in `src/operations/catalog/`. Each surface
runs the same operations and only translates its own request and response.

| Operation             | Kind        | Who                         | What it does                                                                          |
| --------------------- | ----------- | --------------------------- | ------------------------------------------------------------------------------------- |
| `service.describe`    | read        | anyone                      | Owner, event types, booking rules and the steps to book                               |
| `event-types.list`    | read        | anyone                      | The meetings on offer                                                                 |
| `availability.list`   | read        | anyone                      | One week of open times, from the first with any, and a signed offer, valid 15 minutes |
| `bookings.create`     | write       | anyone                      | Book an offered time for a guest                                                      |
| `bookings.get`        | read        | holder of the booking token | Status, time, meeting link, what happens next                                         |
| `bookings.reschedule` | write       | holder of the booking token | Move to another offered time                                                          |
| `bookings.cancel`     | destructive | holder of the booking token | Cancel, or decline a pending request                                                  |
| `bookings.confirm`    | write       | the guest, web only         | Agree to a booking an agent asked for                                                 |
| `bookings.pay`        | write       | the guest, web only         | Pay for a held booking that costs money, which confirms it                            |
| `bookings.list`       | read        | owner                       | Upcoming bookings and the channel each came through                                   |
| `passes.issue`        | write       | owner                       | Let one guest's agent book without the confirmation email                             |
| `invites.create`      | write       | owner                       | One link that offers only the times the owner chose                                   |

| Surface   | Where                                                                                                                      | Notes                                                                                                                                                                   |
| --------- | -------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Web       | `/<event type>`, `/i/<invite>`, `/manage/<token>`                                                                          | The only UI: a slot picker and a manage link                                                                                                                            |
| REST      | `GET` or `POST /api/v1/<operation>`                                                                                        | `GET /api/v1/openapi.json` is generated                                                                                                                                 |
| MCP       | `POST /mcp`                                                                                                                | Stateless streamable HTTP; tools are named `bookings_create`                                                                                                            |
| A2A       | `POST /a2a`                                                                                                                | `message/send` with `{"skill": "bookings.create", "input": {...}}`                                                                                                      |
| Poppy     | `/.well-known/poppy.json`, `/poppy/conversations`                                                                          | Personal Agent Protocol 1.0, signed out. A message's `data` is `{"operation": "bookings.create", "input": {...}}`; asking for a person returns times to meet. See below |
| Slack     | `POST /slack/commands`, `/slack/events`, `/slack/interactions`                                                             | Tim, a bot: `/askforatime @dana` offers three times as buttons. Off unless `SURFACES` has `slack`; see [docs/slack.md](docs/slack.md)                                   |
| CLI       | `node cli/askforatime.js <origin> <operation> --field value`                                                               | A client of REST; holds no logic. Reads `ASKFORATIME_OWNER_TOKEN` for owner operations                                                                                  |
| Discovery | `/.well-known/ai-catalog.json`, `/.well-known/agent-card.json`, `/.well-known/poppy.json`, `/mcp/server-card`, `/llms.txt` | See [docs/decisions.md](docs/decisions.md)                                                                                                                              |

A self-hosted copy has no account system. A guest's authority over a booking is the signed token in its
manage link. The owner's authority is `OWNER_TOKEN`, sent as a bearer token.

## Booking as an agent

```sh
book=https://book.example.com
curl "$book/api/v1/availability.list?event_type=intro&time_zone=Europe/Madrid"
curl -X POST "$book/api/v1/bookings.create" -H 'Content-Type: application/json' -d '{
  "event_type": "intro", "start": "<a start from the list>", "offer": "<the offer>",
  "guest_email": "dana@example.com", "agent": "Dana’s assistant" }'
```

The answer has `status: "awaiting_confirmation"`. The time is held for two hours, Dana gets an
email with her manage link, and nothing reaches the calendar until she opens it and confirms.
An agent cannot take that step on any surface. If the owner has issued a pass for Dana's
address (`passes.issue`), her agent sends it as `pass` and the booking is confirmed at once.
`POLICY_JSON.bookings` changes these rules; see [policy.example.json](policy.example.json).

## Personal Agent Protocol (Poppy)

[Poppy 1.0](https://personalagentprotocol.org/docs/1.0/spec) lets a person's agent find a
company's agent from `/.well-known/poppy.json` and talk to it. This service publishes that file
with its own domain as the organization, lists REST and MCP under `apis`, and runs a
conversation endpoint at `/poppy/conversations` (section 8 of the spec).

- **Signed out only.** There are no accounts, so there is no OAuth issuer and
  `/.well-known/oauth-protected-resource` is a 404, which the spec reads as "no sign-in". Every
  request still carries a `Poppy-Session` JWT, verified as section 5.3 says: the agent's client
  metadata and keys are fetched without following redirects, the delegation is checked (`ES256`
  or `PS384`), then the Session JWT (`ES256`, `aud` = `https://<host>`, `htm`/`htu`, `iat` within
  a minute). A conversation belongs to the agent's `client_id` and User ID.
- **The Company Agent is not a model.** It runs operations asked for in a message's `data`
  (`{"operation": "availability.list", "input": {"event_type": "intro"}}`) and answers free text
  with how to ask and the list of operations. `context.time_zone` fills in `time_zone` for
  `availability.list`, and the agent's verified `client_name` fills in `agent` on a booking.
  Bookings made here are held for the guest's email confirmation, as on every other machine surface.
- **Handoff becomes a meeting.** `POST /poppy/conversations/<id>/handoff` looks for a person,
  finds none, and answers with the soonest open times and a ready `bookings.create` input. This is
  the gap Poppy leaves: its handoff assumes someone is free now.
- **Also supported:** retries by request ID, `wait` on any `POST` or read, cursors, closing, and
  Direct Conversations the User opens. Not supported: streaming (reads return JSON, which the
  spec allows), `user_requested` (this agent never asks for the User), sign-in and extensions.
  Conversations untouched for 30 days are deleted.

## Deploy your own

The step-by-step walkthrough, with Google's console and troubleshooting, is
[docs/guides/self-host.md](docs/guides/self-host.md). In short:

1. Copy `wrangler.jsonc`, set `name`, the route, `PUBLIC_ORIGIN`, `OWNER_NAME` and `MEETING_TITLE`.
2. Write your policy from `policy.example.json`: event types, hours, limits, booking rules.
3. Grant calendar access. Today this is a local step: `scripts/consent/owner_oauth.py` runs the
   Google and Microsoft consent in your browser and keeps the grants in a private directory,
   and `scripts/consent/prepare_secrets.py` turns them into a secrets file. An in-Worker
   consent page is designed but not built; see "Not built yet".
4. `wrangler secret bulk <file>` with these secrets, then `wrangler deploy`.

| Secret               | Contents                                                                                                                                  |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `BOOKING_KEY`        | 32 random bytes, base64. Signs manage links and offers and encrypts stored grants. Never replace it: every issued link would stop working |
| `OWNER_CONFIG_JSON`  | Calendars to check for conflicts and the one Google calendar that receives bookings. Outlook, Apple and subscribed calendars are optional |
| `OAUTH_CLIENTS_JSON` | Google client ID and secret; Microsoft client and tenant ID if Outlook is used                                                            |
| `OAUTH_GRANTS_JSON`  | The grants from step 3                                                                                                                    |
| `POLICY_JSON`        | Your policy                                                                                                                               |
| `OWNER_TOKEN`        | Optional. A long random string that unlocks the owner operations                                                                          |

`TRIAL_ACCESS_TOKEN` and `TRIAL_GUEST` are optional. Together they put the whole host, machine
surfaces included, behind a private trial in which bookings may invite only `TRIAL_GUEST`.
`SURFACES` lists the machine surfaces that are on (`api,mcp,a2a,poppy`); empty serves the pages alone.

## The pages people see

The slot picker, the manage link and the consent callback are drawn in the Ask for a time
brand: Tim, a yellow clock, speaks for the calendar in the first person and changes mood
with the page (waving, checking, pointing at times, jumping when booked, shrugging when a time
is gone). His loops stop under `prefers-reduced-motion`. Baloo 2 and Nunito are served by the
Worker itself from `src/surfaces/fonts.js` (SIL OFL, `assets/fonts/`), so no font host sees a
guest's visit. `THEME=plain` keeps the original unbranded pages.

## Develop

```sh
npm ci                  # Node 22.13 or later
npm test                # SQLite and simulated providers, and the provider adapter in workerd
npm run test:consent    # the local consent scripts (Python 3.9 or later)
npm run lint            # Prettier; npm run format fixes it
npm run check           # wrangler deploy --dry-run
```

CI runs all four on every pull request. Versions and releases come from Conventional Commit
pull request titles; see [CONTRIBUTING.md](CONTRIBUTING.md).

`test/legacy.test.js` is the original Worker's tests with only their import paths changed;
its check of book.ivannovak.com's own schedules moved to `test/deploy-ivannovak.test.js`.
`test/cutover.test.js` opens a ledger created by the original Worker and uses a manage link it
issued. To add a capability, add one class to `src/operations/catalog/` and list it in
`index.js`; `test/surfaces.test.js` fails if REST, MCP and A2A then disagree.

- [ARCHITECTURE.md](ARCHITECTURE.md): how operations, the runner and surfaces fit
- [apps/ios](apps/ios/README.md) and [apps/android](apps/android/README.md): the owner's phone apps
- [DESIGN.md](DESIGN.md): the principles and rules every change is held to
- [docs/decisions.md](docs/decisions.md): agent identity, discovery, event types, Composio
- [docs/cutover.md](docs/cutover.md): moving book.ivannovak.com to this repository
- [docs/retire-book-ivannovak.md](docs/retire-book-ivannovak.md): retiring it for ivan.askforatime.com
- [docs/guides/](docs/guides/): the guides for owners and assistants, also published by `site/`
  as askforatime.com (`node site/build.mjs`, deployed with `deploy/site/wrangler.jsonc`)

## Not built yet

- **Calendar consent in a self-hosted Worker.** Consent still runs on the owner's machine with the
  scripts above. The hosted service has it on the web.
- **An audit log** of operations by channel. Bookings record their channel and agent label only.
- **Stored A2A tasks.** `tasks/get` answers "not found"; a caller reads the booking instead.

## History

Ask for a time was extracted from `ivannovak/ivannovak-web` (`booking/cloudflare/`, commit
`c752073`), where it serves book.ivannovak.com. That deployment lives in `deploy/ivannovak/` and
keeps its original Worker name, Durable Object class and migration tag; see
[docs/cutover.md](docs/cutover.md). The key derivation salt in `src/core/crypto.js` carries its
name and is the same for every deployment.

## License

[MIT](LICENSE). The fonts in `assets/fonts/` keep their own SIL Open Font License.
