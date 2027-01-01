---
title: Run Tim yourself
search_title: Self-host a free, open-source booking page on Cloudflare
description: Put Ask for a time, an open-source booking page, on your own Cloudflare account and your own domain, for free. Ten steps, about 45 minutes.
mood: found
---

# Run Tim yourself

Ask for a time is a free, open template. You deploy it to your own Cloudflare account, it books
meetings on your own Google calendar, and your bookings never leave your account. The first
setup takes about 45 minutes, most of it in Google's console. After that, updates are one command.

> Rather not do the setup? [Let us host it](hosted.md) for $1.99 a month or $19.99 a year, after a $0.99 trial, plus tax.

## What you need

| You need                                             | Why                                                                                    |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------- |
| A Cloudflare account                                 | Tim runs as one Worker with one Durable Object. The free plan is enough for one person |
| A domain on Cloudflare, or a `workers.dev` address   | Your booking link, such as `book.yourname.com`                                         |
| A Google account, Gmail or Workspace                 | Bookings land on this calendar, and guests get their emails from this address          |
| Node.js 22.13 or later, Python 3.9 or later, and git | To run the tests, the calendar connection and `wrangler`                               |

Outlook, Apple and subscribed calendars can be checked for conflicts too. See
[Add an Outlook calendar](#add-an-outlook-calendar), [Add an Apple calendar](#add-an-apple-calendar)
and [Add a subscribed calendar](#add-a-subscribed-calendar).

> Working with an AI coding assistant such as Claude Code? Open a terminal in an empty folder and
> paste this: _"Clone https://github.com/askforatime/askforatime and follow docs/guides/self-host.md
> with me. Stop and ask me whenever a step needs my browser or my accounts."_ It can run every
> command below. You still click through Google's console yourself.

## 1. Get the code

```sh
git clone https://github.com/askforatime/askforatime.git
cd askforatime
node --test test/*.test.js
npx wrangler login
```

The tests need no accounts. They should all pass before you go on.

## 2. Make a private folder

Your calendar grants and secrets live outside the code, in a folder only you can read. The
scripts refuse to use a folder that others can read or one inside the checkout.

```sh
mkdir -m 700 ~/.askforatime ~/.askforatime/grants
```

## 3. Create your Google app

Google lets a program reach a calendar only through an app registered in Google Cloud. This
app is yours alone and nobody else ever sees it. This is the fiddly step, so take it slowly.

1. Open the [Google Cloud console](https://console.cloud.google.com/) and create a project,
   for example `askforatime`.
2. In **APIs & Services > Library**, enable the **Google Calendar API** and the **Gmail API**.
3. Open **Google Auth Platform** (it may still be called the OAuth consent screen). Choose
   **External** for a Gmail account, or **Internal** for a Workspace account. Give the app a
   name and your email address.
4. Under **Data access**, add these three scopes:
   `.../auth/calendar.events.freebusy`, `.../auth/calendar.events.owned` and `.../auth/gmail.send`.
5. Under **Audience**, press **Publish app** so its status reads **In production**. An app left
   in **Testing** loses its calendar access after seven days. You don't need Google to verify
   it, because you are its only user. Internal apps skip this step.
6. Under **Clients**, create a client of type **Desktop app**. Download its JSON file and save it
   as `~/.askforatime/google-client.json`, then run `chmod 600 ~/.askforatime/google-client.json`.

What Tim asks for, and why:

| Scope                      | Tim uses it to                                                           |
| -------------------------- | ------------------------------------------------------------------------ |
| `calendar.events.freebusy` | See when you're busy. He never reads what your meetings are about        |
| `calendar.events.owned`    | Add, move and cancel the meetings he booked, with a Google Meet link     |
| `gmail.send`               | Send guests their invitation, reminder and manage link from your address |

## 4. Tell Tim about your calendars

Save this as `~/.askforatime/owner.json`, with your own address:

```json
{
  "destination": "you@example.com",
  "google": [
    {
      "account": "you@example.com",
      "calendars": [{ "calendar_id": "you@example.com" }]
    }
  ],
  "outlook": []
}
```

- `destination` is the calendar that receives bookings, and the address guests' emails come from.
- `calendars` lists every calendar Tim checks for conflicts. Your main calendar's ID is your
  email address. Find the IDs of the others in Google Calendar under **Settings > Integrate calendar**.
- To check calendars in a second Google account, add a second entry under `google`. Each account
  is connected separately in step 6.

## 5. Choose your hours and meetings

```sh
cp policy.example.json ~/.askforatime/policy.json
```

Edit it to suit you. Each event type becomes a page: `intro` is served at `/intro`.

| Setting                                         | Means                                                                                             | Example                                             |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| `owner_zone`                                    | Your time zone                                                                                    | `"Europe/Madrid"`                                   |
| `weekly_hours`                                  | When you take meetings, per weekday                                                               | `"mon": [["09:00", "12:00"], ["14:00", "17:00"]]`   |
| `horizon_days`                                  | How far ahead guests can book                                                                     | `30`                                                |
| `notice_minutes`                                | The least notice you need                                                                         | `1440` (one day)                                    |
| `buffer_before_minutes`, `buffer_after_minutes` | Free time kept around each meeting                                                                | `10`                                                |
| `daily_limit`                                   | The most meetings of a type in one day                                                            | `4`                                                 |
| `step_minutes`                                  | How far apart the offered start times are                                                         | `30`                                                |
| `reminder_minutes`                              | When the reminder email goes out                                                                  | `1440`                                              |
| `price`                                         | What a guest pays to book it. See [Charge for a meeting](#charge-for-a-meeting)                   | `"150 USD"`                                         |
| `refund_notice_minutes`                         | How long before a paid meeting a guest can still cancel for a full refund                         | `1440`                                              |
| `event_types`                                   | Your meetings, by page name: `minutes`, `title`, an optional `description`, and any setting above | `"intro": { "minutes": 30, "title": "Intro call" }` |
| `bookings.web`                                  | `direct` books at once. `confirm` asks people to confirm by email first                           | `"direct"`                                          |
| `bookings.agents`                               | The same for AI assistants, plus `off` to turn them away                                          | `"confirm"`                                         |
| `bookings.slack`                                | The same for clicks in Slack. It follows `bookings.web` unless set                                | `"direct"`                                          |
| `bookings.hold_minutes`, `bookings.max_holds`   | How long an unconfirmed booking holds its time, and how many may wait at once                     | `120`, `6`                                          |

Settings under `defaults` apply to every event type unless the event type sets its own.

## 6. Connect your calendar

```sh
export BOOKING_GOOGLE_CLIENT_FILE=~/.askforatime/google-client.json
export BOOKING_GRANT_DIR=~/.askforatime/grants
export BOOKING_EMAIL_PROVIDER=gmail
python3 scripts/consent/owner_oauth.py --config ~/.askforatime/owner.json --provider google --index 1
```

Your browser opens Google's sign-in. Pick the account from `owner.json`. Google warns that it
hasn't verified the app, which is expected for an app only you use: choose **Advanced**, then
**Go to** your app's name. Tick every permission. Tim jumps for joy, and the terminal says
_Account verified and offline grant saved._

For a second Google account, run the last line again with `--index 2`.

## 7. Prepare your secrets

```sh
python3 scripts/consent/prepare_secrets.py --private-dir ~/.askforatime \
  --policy ~/.askforatime/policy.json --output ~/.askforatime/secrets.json
```

This writes six secrets to `~/.askforatime/secrets.json`:

| Secret               | Holds                                                                                                                        |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `BOOKING_KEY`        | Signs every manage link and encrypts the stored grants. **Never change it**: every link already sent would stop working      |
| `OWNER_TOKEN`        | Your own key, for your assistant to list your bookings and issue passes. See [Connect your assistant](connect-assistants.md) |
| `OWNER_CONFIG_JSON`  | Your `owner.json`                                                                                                            |
| `OAUTH_CLIENTS_JSON` | Your Google app's client ID and secret                                                                                       |
| `OAUTH_GRANTS_JSON`  | The calendar grants from step 6                                                                                              |
| `POLICY_JSON`        | Your hours and meetings                                                                                                      |

Back this file up somewhere safe, such as a password manager. It is the only copy of `BOOKING_KEY`.

## 8. Name your Worker

Make your own deploy settings so that updates to the template never overwrite them:

```sh
mkdir -p deploy/me && cp wrangler.jsonc deploy/me/wrangler.jsonc
```

In `deploy/me/wrangler.jsonc`, set `"main": "../../src/worker.js"`, then:

| Setting         | Set it to                                                                                                              |
| --------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `name`          | A name for the Worker, such as `askforatime`                                                                           |
| `PUBLIC_ORIGIN` | Your link, such as `https://book.yourname.com`, with no trailing slash                                                 |
| `OWNER_NAME`    | Your name, as guests see it                                                                                            |
| `MEETING_TITLE` | The invitation's title, such as `Meeting with Sam Lee`                                                                 |
| `PRIVACY_URL`   | Optional. A page that says what you keep about guests                                                                  |
| `JOIN_URL`      | Optional. Where "Get your own link" at the foot of your pages and emails leads. Leave it out and nothing is shown      |
| `routes`        | `[{ "pattern": "book.yourname.com", "custom_domain": true }]`                                                          |
| `SURFACES`      | `api,mcp,a2a,poppy` lets AI assistants book. Add `slack` for [Tim in Slack](../slack.md). Empty serves the pages alone |

Moving to another link later? Set `MOVED_TO` to its address. Your booking pages then send guests
there, and the manage links they already have keep working.

`THEME` is `tim` unless you set it to `plain`, which leaves Tim and his colours off the pages and emails.

No domain on Cloudflare? Set `"workers_dev": true`, remove `routes`, deploy once to learn your
`https://<name>.<you>.workers.dev` address, put it in `PUBLIC_ORIGIN`, and deploy again.

## 9. Deploy

```sh
npx wrangler deploy -c deploy/me/wrangler.jsonc
npx wrangler secret bulk ~/.askforatime/secrets.json -c deploy/me/wrangler.jsonc
```

The first command creates the Worker and its Durable Object. The second gives it its secrets,
and the Worker starts using them within a few seconds.

## 10. Check that it works

- Open your link, such as `https://book.yourname.com/`. Tim lists your meetings.
- Open one, such as `/intro`, and book a time from another email address. The invitation should
  arrive from your address with a Google Meet link and a manage link.
- Ask the service to describe itself, the way an AI assistant would:

```sh
node cli/askforatime.js https://book.yourname.com service.describe
curl https://book.yourname.com/llms.txt
```

Your link is live. Next, [connect your AI assistant](connect-assistants.md) and
[share your link](share-your-link.md).

## Update to a new version

```sh
git pull
node --test test/*.test.js
npx wrangler deploy -c deploy/me/wrangler.jsonc
```

Your secrets and bookings stay as they are.

## Change your hours or reconnect a calendar

Edit `policy.json` or `owner.json`, run step 6 again if you reconnected or added an account,
then prepare the secrets without new keys and send them:

```sh
python3 scripts/consent/prepare_secrets.py --private-dir ~/.askforatime \
  --policy ~/.askforatime/policy.json --output ~/.askforatime/update.json --without-keys
npx wrangler secret bulk ~/.askforatime/update.json -c deploy/me/wrangler.jsonc
rm ~/.askforatime/update.json
```

`--without-keys` leaves `BOOKING_KEY` and `OWNER_TOKEN` alone, so every link already sent keeps working.

## Charge for a meeting

Put a price on a meeting and the guest pays before it reaches your calendar. The money goes straight
to your own Stripe account. Ask for a time takes no part of it and never sees a card.

1. In Stripe, open **Developers > API keys** and create a **restricted key** that can write
   **Checkout Sessions** and **Refunds**. Leave everything else at **None**. Start with a key from a
   Stripe sandbox, so you can pay with the test card `4242 4242 4242 4242`.
2. Give the key to your Worker:

   ```sh
   npx wrangler secret put STRIPE_SECRET_KEY -c deploy/me/wrangler.jsonc
   ```

3. Add a `price` to the event type in `policy.json`, then
   [send the change](#change-your-hours-or-reconnect-a-calendar):

   ```json
   "advice": { "minutes": 60, "title": "Advice call", "price": "150 USD" }
   ```

Add the key first: a price without one stops the Worker, rather than giving the meeting away. You
can charge in USD, EUR, GBP, CAD, AUD, NZD, CHF, SEK, NOK, DKK, SGD, HKD, MXN, BRL, PLN or JPY.

- **On your pages**, the button says what the meeting costs and leads to Stripe's page. The time is
  held for 35 minutes while the guest pays, and opens up again if they don't.
- **From an assistant or Slack**, Tim holds the time and emails the guest a link to pay. The
  assistant is told the price but never gets the payment page. A pass doesn't waive the price.
- **Moving a paid meeting is free.**
- **Cancelling refunds the guest in full** until a day before the meeting. Change that with
  `refund_notice_minutes`. When you cancel it yourself, with your owner key, the guest always gets
  the money back. If the time is taken while the guest is paying, Tim refunds them and emails them.

Stripe keeps its processing fee when you refund. Guests pay by card, Apple Pay or Google Pay. Tax on
what you charge is yours to work out: Tim adds none. Deleting the meeting
in Google Calendar doesn't refund anyone, so cancel it through your assistant instead. There is no webhook to set up, because Tim asks
Stripe whether the guest has paid.

## Add an Outlook calendar

Tim can check Outlook calendars for conflicts. Bookings still land on your Google calendar.

1. In the [Microsoft Entra admin center](https://entra.microsoft.com/), register an app under
   **App registrations**. Add a **Mobile and desktop** platform with the redirect URI
   `http://localhost`, and the delegated Microsoft Graph permissions `User.Read`,
   `Calendars.ReadBasic` and `offline_access`.
2. Save `~/.askforatime/microsoft-client.json` with
   `{"BOOKING_MS_CLIENT_ID": "<application ID>", "BOOKING_MS_TENANT_ID": "<directory ID>"}`
   and `chmod 600` it.
3. Add `{"mailbox": "you@company.com"}` under `outlook` in `owner.json`.
4. Connect it with the IDs from step 2 in the environment:

```sh
export BOOKING_MS_CLIENT_ID=<application ID> BOOKING_MS_TENANT_ID=<directory ID>
python3 scripts/consent/owner_oauth.py --config ~/.askforatime/owner.json --provider outlook --index 1
```

Then send the updated secrets as in [Change your hours or reconnect a calendar](#change-your-hours-or-reconnect-a-calendar).

## Add an Apple calendar

Tim can check the calendars in your iCloud account, including the ones you subscribe to there.
Apple has no sign-in for this, so it uses an app-specific password. That password could also open
your iCloud Mail and Contacts. Tim never does, but keep it as safe as the rest of this folder.

1. At [account.apple.com](https://account.apple.com/), under **Sign-In and Security**, make an
   **app-specific password** named after your Worker.
2. Add your account to `owner.json`, then run `chmod 600 ~/.askforatime/owner.json`:

```json
"apple": [{ "account": "you@icloud.com", "password": "abcd-efgh-ijkl-mnop", "skip": ["Birthdays"] }]
```

`skip` names the calendars that should not block a time. Leave it out to check them all. Calendars
kept only on a Mac or phone ("On My Mac") are not in iCloud, so Tim can't see them.

Then send the updated secrets as in [Change your hours or reconnect a calendar](#change-your-hours-or-reconnect-a-calendar).
Changing your Apple password cancels every app-specific password, so make a new one when you do.

## Add a subscribed calendar

Tim can check any calendar published as a link that starts with `webcal://` or `https://`, such as
a team's fixtures or a calendar from a program he doesn't know. Add the links to `owner.json`:

```json
"feeds": [{ "url": "webcal://example.com/fixtures.ics" }]
```

Tim looks at each link at most every five minutes. An event marked free doesn't block a time. Any
other event does, so an all-day event closes the whole day.

Tim offers no times at all while any calendar can't be read, so remove one you no longer use.

## When something goes wrong

| You see                                           | Do this                                                                                                    |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| _Grant expired or revoked_                        | The app was left in **Testing**, or you removed its access. Publish it (step 3.5), then reconnect          |
| _Use an owner-only private file outside the site_ | `chmod 600` the file, and keep it out of the checkout                                                      |
| _Owner grant directory requires mode 0700_        | `chmod 700 ~/.askforatime/grants`                                                                          |
| _Incomplete booking calendar configuration_       | Exactly one Google account must list the `destination` among its `calendars`                               |
| Every page says _Page unavailable_                | `PUBLIC_ORIGIN` must match the address in your browser exactly                                             |
| No times on any day                               | A calendar in `owner.json` can't be read, or an all-day event covers the day. Reconnect or remove it       |
| Guests get no email                               | The `destination` account must have granted `gmail.send`: reconnect it with `BOOKING_EMAIL_PROVIDER=gmail` |

Still stuck? The [architecture notes](https://github.com/askforatime/askforatime/blob/main/ARCHITECTURE.md) explain how the pieces fit.

## Coming soon

A **Deploy to Cloudflare** button and a setup page where Tim walks you through connecting your
calendar in the browser, so that steps 2 to 9 become a few clicks. Your own Google app stays,
because it is what keeps your calendar yours alone.
