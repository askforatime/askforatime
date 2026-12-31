---
title: Connect your assistant
description: Let Claude, ChatGPT, Cursor or your own agent book with you, or with anyone who uses Tim.
mood: checking
---

# Connect your assistant

Every Ask for a time link speaks to AI assistants as well as to people. An assistant can find
open times, book them, and move or cancel what it booked, through whichever door it knows:
MCP, OpenAPI (REST), A2A or the command line. Each door runs the same operations under the same
rules, so nothing an assistant can do is hidden from the person.

In the examples, `https://book.example.com` stands for any Ask for a time link. Use your own,
or the link of the person you want to meet.

## One address for every hosted link

To let your assistant book with anyone whose link ends in `askforatime.com`, add this address once:

```
https://mcp.askforatime.com/mcp
```

It needs no sign-in. Say whose link you mean when you ask, such as _"Find me 30 minutes with
sam.askforatime.com next week."_ The setup below is the same, with this address in place of a link.

It has only what a guest can do. For a link someone runs themselves, or to use your owner key, add
that link's own address, which ends in `/mcp`.

## The one rule assistants can't skip

When an assistant books, the time is **held**, not booked. The guest gets an email with a
manage link, and the meeting reaches the calendar only once the guest opens it and confirms.
That last step is a web page on purpose: it proves a person who reads that inbox agreed. No
surface lets an assistant take it.

Two ways around the hold, both chosen by the owner of the link:

- A **pass** lets one trusted guest's assistant book directly. The owner issues it with
  `passes.issue` and gives it to the guest. Their assistant sends it as `pass`.
- The owner can set `bookings.agents` to `direct` for everyone, or `off` to turn assistants
  away. See [Choose your hours and meetings](self-host.md#5-choose-your-hours-and-meetings). Hosted
  links always hold.

## Claude

**Claude on the web, desktop or mobile.** Go to **Customize > Connectors**, choose **Add custom
connector**, and enter the link followed by `/mcp`, such as `https://book.example.com/mcp`. Leave
authentication as **No sign-in**. Then ask: _"Find me 30 minutes with Sam next week."_

**Claude Code.**

```sh
claude mcp add --transport http sam-calendar https://book.example.com/mcp
```

For your own link, add your owner key so Claude can also list your bookings and issue passes:

```sh
claude mcp add --transport http my-calendar https://book.yourname.com/mcp \
  --header "Authorization: Bearer $ASKFORATIME_OWNER_TOKEN"
```

## ChatGPT

On the web, open **Plugins**, press **+**, then **Add custom MCP server**. Give it a name, enter
`https://book.example.com/mcp` as the server URL, choose **No authentication**, and create it.
Install it, then type `@` in a chat to pick it. Your plan and workspace settings decide whether
custom servers are allowed.

## Cursor, VS Code and other MCP clients

Most clients take a server URL in their MCP settings file. For Cursor, `.cursor/mcp.json`:

```json
{
  "mcpServers": {
    "sam-calendar": { "url": "https://book.example.com/mcp" }
  }
}
```

The server speaks streamable HTTP at `/mcp`, without sessions. Its server card is at `/mcp/server-card`.

## What an assistant can do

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

`bookings.confirm` is the guest's step on the web and appears on no other surface.

## REST and OpenAPI

Reads are `GET` with a query string. Writes are `POST` with a JSON body. The whole API is
described at `/api/v1/openapi.json`, which most agent frameworks can load as tools.

```sh
book=https://book.example.com
curl "$book/api/v1/availability.list?event_type=intro&time_zone=Europe/Madrid"
curl -X POST "$book/api/v1/bookings.create" -H 'Content-Type: application/json' -d '{
  "event_type": "intro",
  "start": "<a start from the list>",
  "offer": "<the offer from the list>",
  "guest_email": "dana@example.com",
  "agent": "Dana’s assistant"
}'
```

The answer has `"status": "awaiting_confirmation"` and a `booking` token. Keep the token: it is
what `bookings.get`, `bookings.reschedule` and `bookings.cancel` take. A refusal comes back as
`{"error": {"code", "message", "fields"}}` with a 4xx status, worded so an assistant can fix
its request and try again.

## A2A

The agent card is at `/.well-known/agent-card.json`. Send `message/send` to `/a2a` with a data
part that names an operation as the skill:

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
          "data": { "skill": "availability.list", "input": { "event_type": "intro" } }
        }
      ]
    }
  }
}
```

A refusal comes back as a `rejected` task with the reason. Tasks are not stored: read a booking
again with `bookings.get`.

## The command line

The CLI reads the link's OpenAPI document and calls it, so it always matches the service.

```sh
node cli/askforatime.js https://book.example.com
node cli/askforatime.js https://book.example.com availability.list --event_type intro
ASKFORATIME_OWNER_TOKEN=... node cli/askforatime.js https://book.yourname.com passes.issue --guest_email dana@example.com
```

## How assistants find all this

An assistant that knows only the link can find everything else:

| Address                        | For                                                                                |
| ------------------------------ | ---------------------------------------------------------------------------------- |
| `/.well-known/ai-catalog.json` | A catalog pointing at the MCP server card, the agent card and the OpenAPI document |
| `/llms.txt`                    | The same in prose, for a model that reads text                                     |
| `Link` header on every page    | Points at the catalog                                                              |

So an assistant handed `https://book.example.com/intro` in an email can book it without any setup.

## Your owner key

`OWNER_TOKEN` unlocks `bookings.list`, `passes.issue` and `invites.create` on your own link. Send it as
`Authorization: Bearer <token>`. On the hosted service, open **Show my owner key** in your settings,
where you can also replace it. Self-hosters get it in step 7 of
[Run Tim yourself](self-host.md#7-prepare-your-secrets). Keep it private, like a password, and
give it only to assistants that act for you.

## Personal agents that speak Poppy

A link also speaks [Poppy](https://personalagentprotocol.org/docs/1.0/spec), the Personal
Agent Protocol, when the owner lists `poppy` in `SURFACES`. A personal agent finds it at
`/.well-known/poppy.json` and talks at `/poppy/conversations`. A message's `data` names an
operation, such as `{"operation": "availability.list", "input": {"event_type": "intro"}}`. When
the agent asks to hand off to a person, Tim answers with the soonest times to meet instead.
Bookings made this way are held for the guest's confirmation, as on every other surface. Hosted
links don't speak Poppy yet.

## Tim in Slack

On a link with `slack` in `SURFACES`, `/askforatime @dana` in Slack posts three times for Dana,
and a click books it for her. The owner can also list bookings and issue passes from Slack.
Setting up the Slack app is in [Tim in Slack](../slack.md). It works on links you run yourself, not
on hosted links yet.
