# Architecture

This follows the operation-contract pattern of the TimeTrack architecture document
(`nwshq/timetrack`, `docs/superpowers/specs/2026-12-07-operation-layer-design.md`), adapted to a
service with no accounts.

```
web form ─┐
REST ─────┤
MCP ──────┼─> OperationRunner ─> surface and caller ─> booking token ─> fields ─> handle() ─> present()
A2A ──────┤                                                              └─> BookingEngine
CLI ─REST─┘
```

## The pieces

| Path                      | Holds                                                                                                                                                                                                                                                                                                                                                         |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/core/engine.js`      | `BookingEngine`: the ledger, offers, holds, the calendar state machine, mail, reminders. No HTTP                                                                                                                                                                                                                                                              |
| `src/core/providers.js`   | The engine's view of the outside world, composed from `src/core/providers/`: `remote.js` (the one HTTP client and its safe error codes), `grants.js` (OAuth tokens), `availability.js` (busy times from Google and Outlook), `google-calendar.js` (the organizer calendar) and `mail.js` (message text and invitations). The only code that leaves the Worker |
| `src/core/states.js`      | The booking states, which ones have calendar work outstanding, and how they move. `engine.advance()` runs one step per state                                                                                                                                                                                                                                  |
| `src/core/event-types.js` | `EventTypes`: event types and booking rules read from `POLICY_JSON`                                                                                                                                                                                                                                                                                           |
| `src/operations/`         | `Operation`, `Field`, `Actor`, `OperationRunner`, `OperationRegistry`                                                                                                                                                                                                                                                                                         |
| `src/operations/catalog/` | One class per operation, and `BookingPresenter`                                                                                                                                                                                                                                                                                                               |
| `src/surfaces/`           | One class per surface. Each only translates. `catalog.js` lists the machine surfaces `SURFACES` can turn on and the contract a surface meets. `tim.js` and `fonts.js` hold the page brand                                                                                                                                                                     |
| `src/app.js`              | Wires the above; host check, rate limit, the optional private trial (`src/core/private-trial.js`), routing                                                                                                                                                                                                                                                    |
| `src/worker.js`           | The Durable Object and the Worker entry                                                                                                                                                                                                                                                                                                                       |
| `cli/askforatime.js`      | The CLI, a client of REST                                                                                                                                                                                                                                                                                                                                     |

## An operation

```js
export class CancelBooking extends Operation {
  get name() {
    return 'bookings.cancel';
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

`audience` is `Guest` by default or `Owner`. `isWebOnly` marks a step only a person may take.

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

| TimeTrack                                           | Here                                                | Why                                                                                                                    |
| --------------------------------------------------- | --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| A signed-in user with permissions                   | A capability: the booking token, or the owner token | Guests have no account. Asking for one would be the UI this service avoids                                             |
| `Field::record` asks a policy                       | `Field.booking()` verifies the token's signature    | Holding the link is the whole authority                                                                                |
| Web-only operations hide form details               | One web-only operation, `bookings.confirm`          | It is the proof that a person reads the guest's mailbox                                                                |
| Audit log row per write, in the write's transaction | Not built                                           | Bookings carry `channel` and `agent`. A log belongs in the runner when it is added                                     |
| A2A tasks stored 30 days                            | Not stored                                          | Every result is readable again through `bookings.get`                                                                  |
| Laravel validation and transactions                 | The engine's own checks inside the Durable Object   | A Durable Object runs one turn at a time, so a check and its write with nothing awaited between them cannot interleave |

## Storage

One Durable Object named `owner` holds everything. `BookingEngine.migrate()` only adds: four
columns (`event_type`, `channel`, `agent`, `expires`) on top of the original schema, and two
states, `held` and `expired`. A booking token in a `GET` query string is as exposed as the
manage link itself, which is also a URL; request logging is off in `wrangler.jsonc`.
