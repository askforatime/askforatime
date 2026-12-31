---
title: Connect your assistant
search_title: Connect Claude or ChatGPT to a booking link with MCP
description: Add one address to Claude, ChatGPT, Cursor or another MCP app, and your assistant can find a time and ask for it with anyone who has an Ask for a time link.
mood: checking
---

# Connect your assistant

Your AI assistant can find open times with someone, ask for one, and move or cancel it later. You
add one address, once:

```
https://mcp.askforatime.com/mcp
```

It reaches every link that ends in `askforatime.com`. You need no account, no sign-in and no key.
All you need is the booking link of the person you want to meet.

## Set it up

### Claude

On the web or in the desktop app:

1. Go to **Customize > Connectors**, press **+ Add**, then **Add custom connector**.
2. Name it _Ask for a time_ and enter `https://mcp.askforatime.com/mcp`.
3. Leave authentication as **No sign in**, and press **Add**.

It then works in Claude's phone apps too. On a Team or Enterprise plan, an owner adds it first, under
**Organization settings > Connectors**.

### ChatGPT

On the web:

1. Open **Plugins**, press **+**, then **Add custom MCP server**.
2. Name it _Ask for a time_ and enter `https://mcp.askforatime.com/mcp` as the server URL.
3. Choose **No authentication**, accept the notice, create it, and install it.
4. In a chat, type `@` and pick it.

Your plan and workspace settings decide whether you can add your own servers.

### Claude Code, Codex and Gemini CLI

```sh
claude mcp add --transport http askforatime https://mcp.askforatime.com/mcp
codex mcp add askforatime --url https://mcp.askforatime.com/mcp
gemini mcp add --transport http askforatime https://mcp.askforatime.com/mcp
```

### Cursor, VS Code and other apps

Most apps read a list of servers from a settings file. For Cursor that is `.cursor/mcp.json`, and for
Copilot in VS Code it is `.mcp.json` in your workspace:

```json
{
  "mcpServers": {
    "askforatime": { "type": "http", "url": "https://mcp.askforatime.com/mcp" }
  }
}
```

If an app asks for the transport, choose **streamable HTTP**.

## Try it

Swap in the link of the person you want to meet, and your own email address:

- _"Use Ask for a time to find 30 minutes with sam.askforatime.com next week."_
- _"Ask for Tuesday at 10 with sam.askforatime.com. I'm dana@example.com."_
- _"Move my meeting to Thursday afternoon."_ Paste the manage link from your email with it.
- _"Cancel this booking."_ Paste the manage link here too.

In Claude and other apps that can show it, the open times appear as Tim's time picker, and a booking
appears as a card. Elsewhere your assistant lists the times in words.

## What happens when it books

The time is **held**, not booked. The guest gets an email with a **manage link**, and the meeting
reaches the calendar only once they open it and confirm. If nobody confirms within two hours, the
time is released.

That last step is a web page on purpose. It proves that a person who reads that inbox agreed, and no
assistant can take it. A trusted guest can skip it with a [pass](share-your-link.md#give-a-trusted-guest-a-pass)
from the owner of the link.

## What your assistant can do

| Tool                  | Reads or changes | What it does                                                           |
| --------------------- | ---------------- | ---------------------------------------------------------------------- |
| `service_describe`    | Reads            | Says whose link it is, which meetings they offer and how booking works |
| `event-types_list`    | Reads            | Lists the meetings on offer                                            |
| `availability_list`   | Reads            | Lists a week of open times, starting at the first week that has any    |
| `bookings_create`     | Changes          | Holds a time and emails the guest to confirm. With a pass, books it    |
| `bookings_get`        | Reads            | Looks up one booking. Needs its manage link                            |
| `bookings_reschedule` | Changes          | Moves one booking to another open time. Needs its manage link          |
| `bookings_cancel`     | Changes          | Cancels one booking, or gives back a held time. Needs its manage link  |

Most apps ask you before they use a tool that changes something.

## What we receive

Only what your assistant sends to a tool: whose link it is, the time you chose, the guest's email
address, and a note if you add one. We don't see the rest of your chat. The
[privacy policy](../legal/privacy.md) says what we keep and for how long.

## Use it with your own link

Your link has an address of its own, which ends in `/mcp`. Add it with your **owner key** and your
assistant can also list your bookings, make an invite with a few chosen times, and give a pass to
someone you trust. In Claude Code:

```sh
claude mcp add --transport http my-calendar https://you.askforatime.com/mcp \
  --header "Authorization: Bearer $ASKFORATIME_OWNER_TOKEN"
```

In Claude's own apps, add the key under **Request headers** when you add the connector.

Then ask: _"Who is booked with me this week?"_ or _"Make Dana an invite for Tuesday at 10 or
Wednesday at 2."_

## Your owner key

The owner key unlocks your bookings, your passes and your invites. On the hosted service, open
**Show my owner key** in your settings, where you can also replace it. If you run Tim yourself, you
get it in step 7 of [Run Tim yourself](self-host.md#7-prepare-your-secrets).

Keep it private, like a password, and give it only to assistants that act for you.

## Links on someone's own domain

The shared address reaches hosted links only. When someone runs Tim on their own domain, add their
link followed by `/mcp` instead, such as `https://book.example.com/mcp`. Everything else is the same.

## When something goes wrong

| You see                                     | Do this                                                                                            |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| No time picker, only a list of times        | Disconnect the connector, connect it again and start a new chat. Some apps show times only as text |
| Your assistant searches the web instead     | Name it: _"Use Ask for a time to…"_, or pick it from the chat's tools                              |
| _There's no link by that name_              | Check the spelling of the link, or ask the person for it again                                     |
| _…is not an askforatime.com link_           | They run Tim on their own domain. Add [that link's own address](#links-on-someones-own-domain)     |
| No open times in any week                   | The person is fully booked, or Tim can't read one of their calendars. Ask them                     |
| _This link isn't taking bookings right now_ | The person has paused their link. Ask them                                                         |
| The meeting isn't on the calendar           | The guest still has to confirm. Look for Tim's email, in the spam folder too                       |
| _Too many requests_                         | Wait 15 minutes, or open the link and pick a time there                                            |

Still stuck? Write to [hello@askforatime.com](mailto:hello@askforatime.com), or see [Support](../support.md).

Building something of your own? The [developer reference](developers.md) covers MCP, REST, A2A and
the command line.
