---
title: Coming from Cal.com
search_title: 'A simple open-source alternative to Cal.com and Cal.diy you can self-host'
description: How Ask for a time compares with Cal.com and Cal.diy since Cal.com closed its main code, who each one suits, and what running your own booking link takes.
mood: asking
---

# Coming from Cal.com

Ask for a time is a small, open-source booking link you can run yourself. It suits one person who
wants a link that checks all their calendars, without a database to look after.

In April 2026 Cal.com
[moved its main code to closed source](https://alternativeto.net/news/2026/4/cal-com-is-going-closed-source-with-a-major-shift-in-its-license-strategy/)
and released the open part as Cal.diy, under the MIT license. Cal.com's hosted service carries on.

## How they compare

|                         | Cal.com                         | Cal.diy                                                                   | Ask for a time                                                                                 |
| ----------------------- | ------------------------------- | ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Source code             | Closed                          | Open, MIT                                                                 | Open, MIT                                                                                      |
| Who runs it             | Cal.com                         | You                                                                       | You, or us soon                                                                                |
| What it runs on         | Their service                   | [Node.js and PostgreSQL](https://github.com/calcom/cal.diy#prerequisites) | Your server with Docker, or Cloudflare. Storage is built in                                    |
| Price for one person    | [Free](https://cal.com/pricing) | Free, plus your server                                                    | Free, run by you, or $19.99 a year hosted                                                      |
| Teams                   | Paid plans                      | [Removed](https://github.com/calcom/cal.diy#whats-different-from-calcom)  | Not yet                                                                                        |
| Payments and other apps | [Yes](https://cal.com/pricing)  | Some, each with its own setup                                             | [Stripe payments](self-host.md#charge-for-a-meeting) when you run it yourself, and Google Meet |

Ask for a time also takes requests from your guests' AI assistants. The time is held, and nothing
reaches your calendar until a person confirms.

Details are from each project's own pages, read in November and December 2026. Check them before you decide.

## Which one suits you

- **Cal.com** if you want the most features and don't mind closed code. Its free plan for one person
  is generous.
- **Cal.diy** if you want many of those features on your own server. Its README
  [recommends it for personal, non-production use](https://github.com/calcom/cal.diy#readme), and says it
  takes advanced knowledge of servers and databases.
- **Ask for a time** if you want one dependable link and little to look after. It has fewer features on
  purpose. [What doesn't it do?](questions.md#what-doesnt-it-do)

## What running it takes

You need a Google account, and somewhere to run it: your own server with Docker and a domain, or a free
Cloudflare account. On a server it's one small container with its data in one file, and HTTPS comes
with it. Setup happens in your browser, most of it in Google's console. The
[setup guide](self-host.md) has every step.

## Moving over

There's no import. Meetings already on your calendar count as busy time, so connect the calendar
Cal.com writes to and nobody can book over them. Keep your old service running until its last
meeting is over, because those guests use its links to move or cancel.
