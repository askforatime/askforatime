# Decisions

**Status: sections 1 to 3 are built. Section 4 was settled by building the hosted service without
Composio.** Each section gives a recommendation, what is built, and what was rejected. The three open questions come first, then Composio. What is built can be switched
in `POLICY_JSON` or `SURFACES` without code changes.

## 1. How does an agent guest prove it acts for a real person?

**Recommendation: it does not have to. The person proves it, by email, once.**

A booking that arrives over REST, MCP or A2A is **held**: the time is reserved, the guest is
mailed their manage link, and the calendar event is created only when they open the link and
confirm. `bookings.confirm` is web-only, so the caller that asked cannot confirm. An
unconfirmed hold lapses after `hold_minutes` (120) and frees the time.

For a guest the owner already trusts, `passes.issue` signs a pass bound to one guest address.
An agent that presents it books at once.

| Rule (`POLICY_JSON.bookings`) | Values                       | Default   |
| ----------------------------- | ---------------------------- | --------- |
| `agents`                      | `confirm`, `direct`, `off`   | `confirm` |
| `web`                         | `direct`, `confirm`          | `direct`  |
| `hold_minutes`, `max_holds`   | minutes; open holds in total | 120; 6    |

**Why**

- No standard today lets a stranger's agent prove which person sent it. Web Bot Auth, the
  IETF effort that sites and bot vendors are adopting, signs requests to identify the agent
  operator; its charter puts authenticating the end user out of scope
  ([webbotauth charter](https://datatracker.ietf.org/group/webbotauth/about/)). OAuth
  delegation with an actor claim needs an identity provider both sides already trust, and an
  open booking page has none.
- What the owner needs is not the agent's identity. It is that the named guest wants the
  meeting. Control of the guest's mailbox is that proof, and it reuses a surface that already
  exists: the manage link.
- It is stricter than the web form is today. The form accepts any address typed into it.
  `web: "confirm"` applies the same rule to the page if that ever matters.
- It caps abuse. A guest address may have two open holds, and three new ones per 15 minutes;
  the calendar has `max_holds` in total; the existing per-address and per-IP limits still apply.

**What it does not do.** Nothing stops a script from driving the web form, as nothing does
today. The `agent` field is a label the caller chose, shown to the guest and the owner, and
proves nothing. A pass cannot be revoked before it expires and can be reused until then.

**Rejected**

- _Trust a declared identity or user agent._ Free to forge.
- _Verify the agent with Web Bot Auth and stop there._ It says which company's agent called,
  not for whom. Worth adding later as a rate-limit signal.
- _Require an OIDC token for the guest's address._ Sound, and the natural next tier, but every
  agent would need a provider the service is configured to trust. Add it when a caller asks.
- _Accounts for guests._ This is the UI the service exists to avoid.

## 2. What is the discovery format at the booking host?

**Recommendation: an AI Catalog at `/.well-known/ai-catalog.json` that points to one card per
protocol, plus `/llms.txt`.** All of it is generated from the operation registry.

| Document        | Path                           | For                                                        |
| --------------- | ------------------------------ | ---------------------------------------------------------- |
| AI Catalog      | `/.well-known/ai-catalog.json` | An agent that knows only the host                          |
| MCP Server Card | `/mcp/server-card`             | MCP clients, before connecting                             |
| A2A Agent Card  | `/.well-known/agent-card.json` | A2A clients; one skill per operation with its input schema |
| OpenAPI 3.1     | `/api/v1/openapi.json`         | REST clients and the CLI                                   |
| `llms.txt`      | `/llms.txt`                    | A model reading prose                                      |

Each booking page also sends `Link: </.well-known/ai-catalog.json>; rel="service-desc"`.

**Why:** the MCP Server Card extension (SEP-2127, Final) names the AI Catalog as the
domain-level entry point and reserves `<streamable-http-url>/server-card` for the card
([SEP-2127](https://modelcontextprotocol.io/seps/2127-mcp-server-cards),
[discovery.md](https://github.com/modelcontextprotocol/experimental-ext-server-card/blob/main/docs/discovery.md)).
A2A has its own well-known card. One catalog that links both means the host answers each
client in the format it already looks for, and nothing here is a format of our own.

**Unverified.** The server card follows the published schema as read on 2026-12-17. The
catalog entry types for the A2A card (`application/a2a-agent-card+json`) and for OpenAPI are my
reading of the pattern, not taken from the AI Catalog specification; check them against
[Agent-Card/ai-catalog](https://github.com/Agent-Card/ai-catalog) before relying on them. The
agent card declares A2A `0.3.0` and puts `inputSchema` on each skill, as TimeTrack does; that
field is not part of the A2A card schema. No document here has been read by a real client.

**Rejected:** a format of our own at the root; DNS TXT discovery (drafts only, and it cannot
describe a path); listing tools in the server card (the extension excludes them on purpose).

## 3. Do event types move from fixed 30/60 routes to policy-defined ones?

**Recommendation: yes, and it is built, with the fixed routes as one case of it.**

`POLICY_JSON` now takes named event types. The name is the route and the `event_type` that
operations take.

```json
{
  "owner_zone": "America/Chicago",
  "defaults": { "weekly_hours": {} },
  "event_types": { "intro": { "minutes": 30 }, "working-session": { "minutes": 60 } }
}
```

The original shape, `{"30": {...}, "60": {...}}`, still loads and yields `/30min` and `/60min`.
book.ivannovak.com keeps that shape through the cutover and changes nothing.

**Why:** an agent chooses by meaning ("an intro call"), not by a path it must already know,
and a template with two hard-coded lengths is not a template. Each type has its own hours,
notice, buffers and daily limit; overlap is still checked across all of them.

**Limits.** All event types share one owner zone, one destination calendar and one meeting
title. Two types may have the same length. Names that would shadow a surface (`api`, `mcp`,
`a2a`, `manage`, `connect`) are refused.

**Rejected:** keeping `/30min` and `/60min` as code and adding types beside them, which leaves
two ways to define a meeting.

## 4. Composio, for a later hosted multi-tenant version

**Outcome (December 2026):** the hosted service in `src/hosted/` uses the same direct integrations as
the template, with its own Google and Microsoft apps. Composio was not adopted. What follows is the
reasoning from before it was built.

**Recommendation: not for the self-deploy template. For a hosted version, evaluate it as a
second implementation of the provider interface, against the checklist below, before any
commitment.**

**Template:** direct integration stays. A person deploying their own copy would otherwise
need a Composio account, would hand a third party their calendar and mail tokens, and would
pay per call for what about 600 lines already do. It would also undercut the point that this
is easy to run yourself.

**Hosted:** what Composio would take over is per-tenant consent, token storage and refresh.
That is real work at many tenants and little at one. What it would not obviously take over is getting a Google OAuth app verified: its pricing
page describes "bring your own OAuth app" as Composio using your application, so that app is
still yours to verify. The alternative is a shared app that Composio runs; I assume, without
having checked, that guests' owners would then consent to Composio's app, not yours. Its pricing changed on August 15, 2026 and meters tool calls
([composio.dev/updated-pricing](https://composio.dev/updated-pricing)), so cost scales with
availability reads, and each picker page reads every conflict calendar.

The boundary to evaluate is already in the code: the engine calls ten methods on
`Providers` (`busy`, `get`, `create`, `discardable`, `discard`, `check`, `invite`, `move`,
`cancel`, `mail`). The tests replace it with a fake. A `ComposioProviders` class is the whole
experiment.

| The engine relies on                                             | Why                                                                 | Check in Composio                               |
| ---------------------------------------------------------------- | ------------------------------------------------------------------- | ----------------------------------------------- |
| A caller-chosen, stable Google event ID                          | A lost create response is recovered by reading the same ID          | Can the tool set the event `id`?                |
| ETags on update and delete                                       | A move or cancel must not overwrite an external edit                | Are `If-Match` and the returned ETag exposed?   |
| `conferenceData` with a caller-chosen request ID                 | One Meet link per booking across retries                            | Passed through unchanged?                       |
| Free/busy across several calendars, with partial failure visible | A calendar that did not answer must close availability, not open it | Are per-calendar errors returned, or flattened? |
| Raw Gmail send with a deterministic `Message-ID`                 | No duplicate invitation after an ambiguous send                     | Is there a raw send, or only a composed one?    |
| Microsoft `calendarView` with paging                             | Outlook conflicts                                                   | Supported, with paging?                         |
| Refresh-token rotation persisted before use                      | A rotated Microsoft token must survive a crash                      | Handled for us, and observable when it fails?   |

If any of the first five is missing, the answer is no without further work: those are the
properties the 19 original tests exist to protect. If all pass, measure calls per booking and
price a month. Nango and Scalekit came up as alternatives while I looked; I have not
evaluated either.

## Smaller decisions made along the way

- **MCP tool names** replace the dot with an underscore (`bookings_create`), as TimeTrack does.
- **The key derivation label** stays `ivannovak-booking-v1` for every deployment. It is not a
  secret, and changing it would break every manage link at book.ivannovak.com.
- **An offer can be used once.** A second booking needs a second `availability.list`.
- **A repeated `bookings.create`** with the same offer and input returns the same booking.
- **Poppy conversations are signed out and deterministic.** A Company Agent backed by a model
  would read free text, but it would also need a model key and would answer in words nobody
  reviewed. The operations already say everything this calendar can do, so the agent runs them
  from `data` and says so when asked in prose. A handoff answers with times to meet the owner,
  because no one staffs a live desk; that is the behaviour proposed to the Poppy working group.
- **Poppy `jwks_uri` must share the last two host labels with `client_id`.** The spec says "the
  same domain"; this reading accepts `keys.agent.example` for `agent.example` and refuses other
  sites. It is wrong for domains like `co.uk`, where it is too lenient, not too strict.
