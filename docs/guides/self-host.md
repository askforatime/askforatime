---
title: Run Tim yourself
search_title: Self-host a free, open-source booking page with Docker or on Cloudflare
description: Run Ask for a time, an open-source booking page, on your own server with Docker or on your own Cloudflare account. Free, and you set it up in the browser.
mood: found
---

# Run Tim yourself

Ask for a time is free and open source. Put it on your own server or your own Cloudflare account,
then open your link and Tim walks you through the rest. Your bookings stay with you.

> Rather not do the setup? [Let us host it](hosted.md) for $1.99 a month or $19.99 a year, after a $0.99 trial, plus tax.

## Where should Tim live?

|                  | Your own server                                     | Cloudflare                                      |
| ---------------- | --------------------------------------------------- | ----------------------------------------------- |
| You need         | A Linux server with Docker, and a domain            | A free Cloudflare account. A domain is optional |
| To start it      | Two commands                                        | One button                                      |
| Looking after    | You keep the server running and backed up           | Nothing to look after                           |
| Your data        | One folder on your server                           | In your Cloudflare account                      |
| **Choose it if** | You already have a server, or want everything on it | You want the easiest way                        |

Either way you also need a Google account, Gmail or Workspace. Bookings land on its calendar.

## On your own server

Any small VPS will do. Point your link's domain at it first, such as `book.yourname.com`, and open
ports 80 and 443. Then, with [Docker](https://docs.docker.com/engine/install/) and git installed:

```sh
git clone https://github.com/askforatime/askforatime.git && cd askforatime
echo DOMAIN=book.yourname.com > .env
docker compose up -d
docker compose logs tim
```

The last line shows the address of your setup page, with a code that works until you've finished. The
HTTPS certificate is fetched and renewed for you. Now [set up your link](#set-up-your-link).

**Already running a web server, or at home behind a tunnel?** Start Tim alone with
`docker compose up -d tim` and point your proxy or tunnel at `127.0.0.1:8787`. It has to pass on the
`Host` header, and nginx also needs `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;`.

**No Docker?** Tim needs only Node.js 22.13 or later. Run this under systemd or whatever keeps
your services up, behind a proxy that does HTTPS:

```sh
PUBLIC_ORIGIN=https://book.yourname.com DATA_DIR=/var/lib/askforatime node src/server/main.js
```

## On Cloudflare

[Deploy to Cloudflare](https://deploy.workers.cloudflare.com/?url=https://github.com/askforatime/askforatime)
makes your own copy of the code and starts it. It asks for one thing, a `SETUP_CODE`: choose a long
password of at least 12 characters, and keep it. Then open `/setup` on the address Cloudflare gives you.

Prefer a terminal? With Node.js 22.13 or later:

```sh
git clone https://github.com/askforatime/askforatime.git && cd askforatime
npx wrangler deploy
npx wrangler secret put SETUP_CODE
```

**Want your own domain?** Add it before you set up your link: in Cloudflare, open your Worker, then
**Settings > Domains & Routes > Add > Custom domain**. Then use that address for everything below.

## Set up your link

Open `/setup` on your link and enter the setup code. There are three steps:

1. **Make a Google app.** Google lets a program reach a calendar only through an app, and this one is
   yours alone. It's the longest step. Tim links to each page in Google's console and shows
   the one address to paste there. Don't skip **Publish app**: until Google says the app is **In
   production**, it blocks every sign-in.
2. **Sign in with Google.** Use the account your meetings go to. Google warns that it hasn't verified
   the app, which is expected, because you just made it. Tick every box.
3. **Check your hours.** Your link is open. Choose your days, times and meeting lengths.

Tim then checks that he can read your calendar and use your Gmail, and tells you if something at
Google is still switched off.

What he asks for, and why:

| Scope                      | Tim uses it to                                                           |
| -------------------------- | ------------------------------------------------------------------------ |
| `calendar.events.freebusy` | See when you're busy. He never reads what your meetings are about        |
| `calendar.events.owned`    | Add, move and cancel the meetings he booked, with a Google Meet link     |
| `gmail.send`               | Send guests their invitation, reminder and manage link from your address |

Next, [connect your AI assistant](connect-assistants.md) and [share your link](share-your-link.md).

## Change something later

Open `/setup` and sign in with the same Google account. You can change your hours, pause your link,
see your owner key, and add more calendars: another Google account, Apple, or any calendar link.
A time is offered only when it's free in all of them.

**Microsoft calendars** need an app of their own, as Google's do. In the
[Microsoft Entra admin center](https://entra.microsoft.com/), register an app for accounts in any
organization and personal accounts. Add the **Web** redirect URI
`https://book.yourname.com/setup/auth/microsoft` and the delegated permissions `User.Read`,
`Calendars.ReadBasic` and `offline_access`. Then add its ID and secret as the
[settings](#settings) `MICROSOFT_CLIENT_ID` and `MICROSOFT_CLIENT_SECRET`, and Microsoft appears
under **Add a calendar**.

**Moving to another address?** On Cloudflare, add the new domain, open `/setup` there and enter your
setup code. On a server, change `DOMAIN` and run `docker compose up -d`. Then add the new address to
your Google app. Links to the old address keep working for as long as it still leads to Tim.

## Update and back up

On a server:

```sh
git pull && docker compose up -d --build
```

On Cloudflare, deploy the newest code over your Worker. Use the name it has in your dashboard:

```sh
git clone https://github.com/askforatime/askforatime.git && cd askforatime
npx wrangler deploy --name askforatime
```

Your settings and bookings stay as they are.

A server's bookings, settings and sign-ins are in one SQLite file. To copy it, stop Tim for a moment:

```sh
docker compose stop tim
docker compose cp tim:/data ./backup
docker compose start tim
```

Keep the copy private. It can read your calendar, and it holds the key that every manage link depends on.

## Settings

None of these is required. On a server they go in `.env`, one per line, and `docker compose up -d`
applies them. On Cloudflare, add them under your Worker's **Settings > Variables and Secrets**.

| Setting                                          | What it does                                                                                                                       |
| ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| `SETUP_CODE`                                     | Opens the setup page. Cloudflare needs it. A server makes one for you and retires it after setup                                   |
| `SURFACES`                                       | How assistants reach you: `api,mcp,a2a,poppy` unless set. Add `slack` for [Tim in Slack](../slack.md). Empty leaves only the pages |
| `MEETING_TITLE`                                  | The invitation's title. `Meeting with` your name unless set                                                                        |
| `PRIVACY_URL`                                    | A page that says what you keep about guests                                                                                        |
| `JOIN_URL`                                       | Where "Get your own link" at the foot of your pages leads. Nothing is shown without it                                             |
| `THEME`                                          | `plain` leaves Tim and his colours off the pages and emails                                                                        |
| `MOVED_TO`                                       | Another booking link. Your pages send guests there, and manage links keep working                                                  |
| `STRIPE_SECRET_KEY`                              | Your Stripe key, to [charge for a meeting](#charge-for-a-meeting)                                                                  |
| `POLICY_JSON`                                    | Replaces the hours on the setup page. See below                                                                                    |
| `PUBLIC_ORIGIN`                                  | Your link, with no trailing slash. Needed only on a server without Docker                                                          |
| `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET` | Your Microsoft app, to check Outlook calendars                                                                                     |

## More control over hours and meetings

The setup page offers one set of hours and four meeting lengths. For buffers, daily limits, named
meetings or different hours per meeting, put a policy in `POLICY_JSON`. Start from
[policy.example.json](https://github.com/askforatime/askforatime/blob/main/policy.example.json), and
in `.env` wrap it in single quotes. Each event type becomes a page: `intro` is served at `/intro`.

| Setting                                         | Means                                                                                             | Example                                             |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| `owner_zone`                                    | Your time zone                                                                                    | `"Europe/Madrid"`                                   |
| `weekly_hours`                                  | When you take meetings, per weekday                                                               | `"mon": [["09:00", "12:00"], ["14:00", "17:00"]]`   |
| `horizon_days`                                  | How far ahead guests can book                                                                     | `30`                                                |
| `notice_minutes`                                | The least notice you need                                                                         | `1440` (one day)                                    |
| `buffer_before_minutes`, `buffer_after_minutes` | Free time kept around each meeting                                                                | `10`                                                |
| `daily_limit`                                   | The most meetings of a type in one day                                                            | `4`                                                 |
| `step_minutes`                                  | How far apart the offered start times are                                                         | `30`                                                |
| `reminder_minutes`                              | When the reminder email goes out. Short-notice bookings get it an hour before                     | `1440`                                              |
| `price`                                         | What a guest pays to book it. See [Charge for a meeting](#charge-for-a-meeting)                   | `"150 USD"`                                         |
| `refund_notice_minutes`                         | How long before a paid meeting a guest can still cancel for a full refund                         | `1440`                                              |
| `event_types`                                   | Your meetings, by page name: `minutes`, `title`, an optional `description`, and any setting above | `"intro": { "minutes": 30, "title": "Intro call" }` |
| `bookings.web`                                  | `direct` books at once. `confirm` asks people to confirm by email first                           | `"direct"`                                          |
| `bookings.agents`                               | The same for AI assistants, plus `off` to turn them away                                          | `"confirm"`                                         |
| `bookings.slack`                                | The same for clicks in Slack. It follows `bookings.web` unless set                                | `"direct"`                                          |
| `bookings.hold_minutes`, `bookings.max_holds`   | How long an unconfirmed booking holds its time, and how many may wait at once                     | `120`, `6`                                          |

Settings under `defaults` apply to every event type unless the event type sets its own.

## Charge for a meeting

Put a price on a meeting and the guest pays before it reaches your calendar. The money goes straight
to your own Stripe account. Ask for a time takes no part of it and never sees a card.

1. In Stripe, open **Developers > API keys** and create a **restricted key** that can write
   **Checkout Sessions** and **Refunds**. Leave everything else at **None**. Start with a key from a
   Stripe sandbox, so you can pay with the test card `4242 4242 4242 4242`.
2. Add the key as the [setting](#settings) `STRIPE_SECRET_KEY`. On Cloudflare, make it a secret.
3. Add a `price` to an event type in your [policy](#more-control-over-hours-and-meetings). The setup
   page can't set prices yet, so this needs `POLICY_JSON`:

   ```json
   "advice": { "minutes": 60, "title": "Advice call", "price": "150 USD" }
   ```

Add the key first: a price without one stops your booking pages, rather than giving the meeting away. You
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
what you charge is yours to work out: Tim adds none. Deleting the meeting in Google Calendar doesn't
refund anyone, so cancel it through your assistant instead. There is no webhook to set up, because
Tim asks Stripe whether the guest has paid.

## When something goes wrong

| You see                                           | Do this                                                                                                                                                                                                                                                                                        |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| _Setup code needed_                               | Add the `SETUP_CODE` secret to your Worker, at least 12 characters                                                                                                                                                                                                                             |
| `redirect_uri_mismatch` at Google                 | Your Google app doesn't list the address the setup page shows, or you added it a minute ago. Google can take a few to notice                                                                                                                                                                   |
| _Access blocked_ or `access_denied` at Google     | The Google app is still in **Testing**. Under **Audience** in Google's console, press **Publish app**, then sign in again                                                                                                                                                                      |
| **Publish app** is greyed out                     | Something is missing under **Branding** in Google's console, often a privacy policy address. Or use Google's [Personal mode](https://console.cloud.google.com/auth/overview/personal) in a new project: there is nothing to publish, but only the Google account that made the app can sign in |
| _Google's Calendar API is off_                    | Use the link beside it, wait a minute, then press **Check again**                                                                                                                                                                                                                              |
| No times on any day                               | Open `/setup`. A calendar Tim can't read is named there, with the way to fix it                                                                                                                                                                                                                |
| Access stops after seven days                     | The Google app was left in **Testing**. Press **Publish app**, then sign in again at `/setup`                                                                                                                                                                                                  |
| _Another copy is already running_                 | Two servers share one data folder. Stop one                                                                                                                                                                                                                                                    |
| The browser can't reach your server over `https`  | The domain must point at the server, and ports 80 and 443 must be open. `docker compose logs https` says what failed                                                                                                                                                                           |
| Google sign-in doesn't work and you're locked out | Set a new `SETUP_CODE`, and open `/setup` with it                                                                                                                                                                                                                                              |

Still stuck? The [architecture notes](https://github.com/askforatime/askforatime/blob/main/ARCHITECTURE.md) explain how the pieces fit.

## Set up before there was a setup page?

Nothing changes for you. A link set up with `owner.json` and the Python scripts keeps running from
its files, and [Run Tim from files](../self-host-files.md) has those steps.
