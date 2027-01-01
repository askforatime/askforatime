---
title: Build with Tim
search_title: 'Booking API for AI agents: MCP, REST and A2A reference'
description: Find times and book meetings from your own agent or app over MCP, REST with OpenAPI, A2A or the command line. Endpoints, a worked example, limits and errors.
mood: found
---

# Build with Tim

Every Ask for a time link is also an API. An agent or app can read open times, ask for one, and
move or cancel what it booked, over MCP, REST, A2A or the command line. Each runs the same operations
under the same rules.

In the examples, `https://book.example.com` stands for any link, hosted or self-hosted.

## Where everything is

| Address on the link            | What it is                                                                        |
| ------------------------------ | --------------------------------------------------------------------------------- |
| `/mcp`                         | MCP over streamable HTTP, without sessions. The server card is `/mcp/server-card` |
| `/api/v1/<operation>`          | REST. The whole API is described at `/api/v1/openapi.json`                        |
| `/a2a`                         | A2A. The agent card is `/.well-known/agent-card.json`                             |
| `/.well-known/ai-catalog.json` | A catalog that points at the three above                                          |
| `/llms.txt`                    | The same in prose, for a model that reads text                                    |

Guests need no key. Reads and bookings are open to anyone who has the link, as the booking page is.

`https://mcp.askforatime.com/mcp` is one MCP address for every hosted link. Its tools take one more
input, `calendar`, which names the link, such as `sam.askforatime.com`. It has the guest's operations
only. To set it up in an app, see [Connect your assistant](connect-assistants.md).

## Operations

| Operation             | MCP tool              | Who may use it                | What it does                                                                                             |
| --------------------- | --------------------- | ----------------------------- | -------------------------------------------------------------------------------------------------------- |
| `service.describe`    | `service_describe`    | anyone                        | Who the link belongs to, the meetings on offer, the booking rules and the steps to book                  |
| `event-types.list`    | `event-types_list`    | anyone                        | The meetings on offer                                                                                    |
| `availability.list`   | `availability_list`   | anyone                        | One week of open times, starting at the first week that has any, and a signed offer, good for 15 minutes |
| `bookings.create`     | `bookings_create`     | anyone                        | Book an offered time for a guest                                                                         |
| `bookings.get`        | `bookings_get`        | whoever holds the manage link | Status, time, meeting link and what happens next                                                         |
| `bookings.reschedule` | `bookings_reschedule` | whoever holds the manage link | Move to another offered time                                                                             |
| `bookings.cancel`     | `bookings_cancel`     | whoever holds the manage link | Cancel, or decline a held time                                                                           |
| `bookings.list`       | `bookings_list`       | the owner                     | Upcoming bookings and how each was made                                                                  |
| `passes.issue`        | `passes_issue`        | the owner                     | Let one guest's assistant book without the confirmation email                                            |
| `invites.create`      | `invites_create`      | the owner                     | One link that offers only the times you chose; `availability.list` with `invite` lists them              |

`bookings.confirm` is the guest's step on the web and appears on no other surface. `bookings.pay` is the guest's step on the web
too, for a [meeting that costs money](#a-meeting-with-a-price).

## Book a time, start to finish

Reads are `GET` with a query string. Writes are `POST` with a JSON body.

### 1. Read the open times

```sh
book=https://book.example.com
curl "$book/api/v1/availability.list?event_type=30min&time_zone=Europe/Madrid"
```

```json
{
  "event_type": "30min",
  "minutes": 30,
  "time_zone": "Europe/Madrid",
  "week": 0,
  "last_week": 2,
  "from": "2026-12-14",
  "to": "2026-12-20",
  "slots": [{ "start": "2026-12-14T15:00:00.000Z", "end": "2026-12-14T15:30:00.000Z" }],
  "offer": "<a long signed string>",
  "offer_expires": "2026-12-14T12:15:00.000Z"
}
```

`event-types.list` gives the names to use as `event_type`. Weeks run seven days from today, and
`last_week` is the last one you can ask for.

### 2. Ask for one

Send a `start` from the list with the `offer` it came with. `agent` is the name your assistant goes
by, which the guest and the owner see.

```sh
curl -X POST "$book/api/v1/bookings.create" -H 'Content-Type: application/json' -d '{
  "event_type": "30min",
  "start": "2026-12-14T15:00:00.000Z",
  "offer": "<the offer from step 1>",
  "guest_email": "dana@example.com",
  "agent": "Dana’s assistant"
}'
```

The answer, shortened:

```json
{
  "booking": "<the booking token>",
  "status": "awaiting_confirmation",
  "start": "2026-12-14T15:00:00.000Z",
  "confirm_by": "2026-12-14T14:00:00.000Z",
  "manage_url": "https://book.example.com/manage/<the booking token>"
}
```

Keep the token. `bookings.get`, `bookings.reschedule` and `bookings.cancel` take it as `booking`.
Sending the same request again with the same offer is safe: it doesn't book twice.

### 3. Let the guest confirm

Tell your person that the time is held, and that the meeting is booked once they confirm from Tim's
email. Read `bookings.get` later to see whether they did.

### A meeting with a price

Some meetings cost money. `service.describe` and `availability.list` then give a `price`, such as
`$150`, so tell your person before you ask for a time. The booking comes back held, as always, with
a `payment`:

```json
"payment": {
  "status": "due",
  "price": "$150",
  "amount": 15000,
  "currency": "USD",
  "refundable_until": "2026-12-13T15:00:00.000Z"
}
```

The guest confirms by paying, from the link in Tim's email. An agent never gets the payment page,
and a pass doesn't waive the price. `status` is then `paid`, and after a cancellation
`refund_pending` or `refunded`. Cancelling after `refundable_until` doesn't give the money back, so
say so before you cancel. Moving a paid meeting is free.

## Who decides

A booking from an agent is held until the guest confirms on the web, before `confirm_by`. Two
things change that, both chosen by the owner of the link:

- A **pass** lets one trusted guest's agent book directly. The owner makes it with `passes.issue`, and
  the agent sends it as `pass`.
- On a self-hosted link, `bookings.agents` can be `direct` for everyone, or `off` to turn agents
  away. See [More control over hours and meetings](self-host.md#more-control-over-hours-and-meetings). Hosted
  links always hold.

## Act for the owner

`bookings.list`, `passes.issue` and `invites.create` need the
[owner key](connect-assistants.md#your-owner-key), over REST, MCP or A2A:

```sh
curl "$book/api/v1/bookings.list" -H "Authorization: Bearer $ASKFORATIME_OWNER_TOKEN"
```

## Limits

Counted over 15 minutes unless it says otherwise:

| What                                               | Limit              |
| -------------------------------------------------- | ------------------ |
| REST and A2A writes, per link and IP address       | 25                 |
| REST reads, per link and IP address                | 160                |
| MCP calls of any kind, per link and IP address     | 160                |
| Held bookings for one guest, per link              | 3                  |
| Requests for one guest, through the shared address | 3, and 10 in a day |

An A2A call counts as a write even when it only reads.

## Errors

A refusal is worded so that an agent can fix its request and try again:

```json
{
  "error": {
    "code": "invalid",
    "message": "Enter valid email addresses",
    "fields": { "guest_email": "Enter valid email addresses" }
  }
}
```

| Status     | `code`            | What it means                                                      |
| ---------- | ----------------- | ------------------------------------------------------------------ |
| 400 or 422 | `invalid`         | Something in the request is missing or wrong. `fields` says what   |
| 401        | `unauthenticated` | The operation needs the owner key                                  |
| 403        | `forbidden`       | The rules of the link don't allow it                               |
| 404        | `not_found`       | No such operation, event type or booking                           |
| 409        | `conflict`        | The time was taken, or the booking has changed. Read it again      |
| 429        | `rate_limited`    | Too many requests. Wait, then try again                            |
| 503        | `unavailable`     | A calendar can't be read just now. Nothing was booked. Try shortly |

Over MCP a refusal is a tool result marked `isError`, with the message as its text. Over A2A it is a
`rejected` or `failed` task with the reason.

## A2A

Send `message/send` to `/a2a` with a data part that names an operation as the skill:

```json
{
  "jsonrpc": "2.0",
  "id": 1,
  "method": "message/send",
  "params": {
    "message": {
      "role": "user",
      "parts": [
        {
          "kind": "data",
          "data": { "skill": "availability.list", "input": { "event_type": "30min" } }
        }
      ]
    }
  }
}
```

Tasks are not stored. Read a booking again with `bookings.get`.

## The command line

The CLI is in the [repository](https://github.com/askforatime/askforatime). It reads the link's
OpenAPI document and calls it, so it always matches the service.

```sh
node cli/askforatime.js https://book.example.com
node cli/askforatime.js https://book.example.com availability.list --event_type 30min
ASKFORATIME_OWNER_TOKEN=... node cli/askforatime.js https://you.askforatime.com passes.issue --guest_email dana@example.com
```

## How assistants find all this

An assistant that knows only the link can find everything else. Every booking page sends a `Link`
header that points at `/.well-known/ai-catalog.json`, and `/llms.txt` says the same in prose. So an
assistant handed `https://book.example.com/intro` in an email can book it without any setup, if it can
make web requests of its own.

## Poppy and Slack

A self-hosted link also speaks [Poppy](https://personalagentprotocol.org/docs/1.0/spec), the
Personal Agent Protocol, when the owner lists `poppy` in `SURFACES`. A personal agent finds it at
`/.well-known/poppy.json` and talks at `/poppy/conversations`. A message's `data` names an operation,
such as `{"operation": "availability.list", "input": {"event_type": "intro"}}`. When the agent asks to
hand off to a person, Tim answers with the soonest times to meet instead.

With `slack` in `SURFACES`, `/askforatime @dana` in Slack posts three times for Dana, and a click books
one for her. Setting it up is in [Tim in Slack](../slack.md).

Hosted links have neither yet.
