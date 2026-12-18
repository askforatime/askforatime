# Tim in Slack

The Slack app is one more surface on the same operations. Tim, the bot, never books anything
the web, REST, MCP or A2A could not: he runs `availability.list`, `bookings.create`,
`bookings.list` and `passes.issue` through the same `OperationRunner`, and only words the
answers. The code is in `src/surfaces/slack/`.

## What people can do

| In Slack                              | What happens                                                                                                                          | Operation                                   |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| `/askforatime`                        | Tim shows you, privately, three open times on three different days (reading ahead week by week if he has to), in your Slack time zone | `availability.list`                         |
| `/askforatime @dana`                  | Tim posts three times for Dana in the channel. Only Dana's clicks count                                                               | `availability.list`                         |
| `/askforatime @dana working-session`  | The same, for another event type                                                                                                      | `availability.list`                         |
| Click a time                          | Tim books it for the person who clicked, at the address on their Slack profile, and replaces the buttons with "Done!"                 | `availability.list`, then `bookings.create` |
| Mention `@Tim` in a thread, or DM him | The same as the command, answered in the thread or the DM                                                                             | as above                                    |
| `/askforatime` (owner)                | Your next three open times, privately, as text to share rather than buttons                                                           | `availability.list`                         |
| `/askforatime bookings` (owner)       | Upcoming bookings, privately                                                                                                          | `bookings.list`                             |
| `/askforatime pass @dana 30` (owner)  | A pass that lets Dana's agent book without the confirmation email, privately                                                          | `passes.issue`                              |
| `/askforatime help`                   | What Tim can do                                                                                                                       | none                                        |

Tim also sends DMs after a booking changes on any surface. This is a runner observer
(`SlackNotifier`), so the web page, REST, MCP and A2A all trigger it:

- The owner (`SLACK_OWNER_USER`) hears about each new booking, hold, confirmation, move and
  cancellation they did not make themself, with the channel and agent label.
- A guest whose email belongs to a workspace member hears when an agent holds a time for them,
  with a **Review and confirm** button that opens their manage page. They also get their details
  (meeting link and manage link) after booking in Slack and after confirming a hold.

## The safety rules, and where they live

- **Agent bookings stay held until the guest confirms on the web.** `bookings.confirm` is still
  web-only. The runner now checks `actor.isWeb` for web-only steps, so a Slack user, even one
  acting for themself and even the owner, cannot confirm. Tim's DM about a hold is a link, not a
  confirm button. A test covers this.
- **A click books only for the clicker.** The guest address is read from Slack
  (`users.info`, with `users:read.email`), never from text someone typed. A button carries the
  member it is for, and another member's click gets "These times are for @dana". A profile with an
  unconfirmed address (`is_email_confirmed: false`) is sent to the booking page instead.
- **Such a click is a person acting for themself,** like the web page, where anyone can type
  any address. `Actor.slackPerson()` records `channel: "slack"` and no agent label.
  `POLICY_JSON.bookings.slack` decides what happens: `direct`, `confirm` (held until the guest
  confirms from the email) or `off`. It defaults to the `web` rule.
- **Every request is signed.** `/slack/*` checks Slack's v0 HMAC signature against
  `SLACK_SIGNING_SECRET` and refuses one older than five minutes. Without the secret the paths
  answer 404. Slack requests skip the owner bearer and trial gate, since the signature is their
  proof, and are throttled per Slack member rather than by IP, because they all come from Slack.
- **Public messages never carry a manage link.** It goes to the guest by DM.
- **Offers are not kept in messages.** A button holds the event type, the start and the week.
  On a click, Tim asks `availability.list` again and books with the fresh offer, so a button
  works as long as its time is free, and a taken time gets fresh buttons ("Oops, that one just
  went").

Slack wants an answer within three seconds, so the surface acknowledges at once and does the
work through the Durable Object's `waitUntil`, answering with the response URL or the Web API.

## Set it up

1. Turn the surface on: add `slack` to `SURFACES` (for example `api,mcp,a2a,slack`), and set
   `SLACK_OWNER_USER` to your Slack member ID (Profile, ⋯, Copy member ID).
2. At <https://api.slack.com/apps>, **Create New App**, **From a manifest**, and paste
   [`slack/manifest.json`](../slack/manifest.json) with `book.example.com` replaced by your host.
3. **Install to Workspace**. Copy the **Bot User OAuth Token** (`xoxb-…`) and, from **Basic
   Information**, the **Signing Secret**.
4. `wrangler secret put SLACK_BOT_TOKEN` and `wrangler secret put SLACK_SIGNING_SECRET`, then
   `wrangler deploy`.
5. In **Event Subscriptions**, let Slack verify the request URL (Tim answers the challenge once
   the Worker is deployed with the secret).
6. Under **Basic Information**, **Display Information**, upload
   [`slack/tim-icon.png`](../slack/tim-icon.png) as the app icon.

| Setting                | Kind   | Contents                                                                                                                 |
| ---------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------ |
| `SLACK_SIGNING_SECRET` | secret | Verifies that a request came from Slack                                                                                  |
| `SLACK_BOT_TOKEN`      | secret | Lets Tim post, DM and read profiles                                                                                      |
| `SLACK_OWNER_USER`     | var    | The owner's Slack member ID: owner commands and owner DMs                                                                |
| `SLACK_TIM_EMOJI`      | var    | Optional. A custom emoji of Tim's face, such as `:tim:`, to start Tim's offers. Without it the app icon is his only face |

Scopes: `commands`, `chat:write`, `im:write`, `im:history` (DMs to Tim), `app_mentions:read`,
`users:read`, `users:read.email` (the clicker's address, and matching guests to members).

## Slack's own AI agents

An agent that works in Slack and speaks MCP books through `POST /mcp`, as any agent does. Its
bookings follow `bookings.agents`: held until the guest confirms, and Tim DMs the guest about
the hold if they are in the workspace.

## Not built yet

- **One app for many workspaces.** One deployment serves one owner and one workspace, with a
  bot token set by hand. A Slack Marketplace app needs OAuth installs and a token per team, which
  belongs with the hosted, multi-tenant layer.
- **Understanding free text.** Tim reads `@someone` and an event type name. "Next Tuesday
  afternoon" is ignored for now; that is where a model would help.
- **Confirming a hold inside Slack.** Kept on the web on purpose. If wanted later, it is a
  decision about whether a Slack-verified address may stand in for the mailbox.
- **An App Home tab** with the owner's upcoming bookings.
