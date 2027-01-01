---
title: Questions, answered
search_title: 'What is Ask for a time? Questions, answered'
description: What Ask for a time is, what it costs, which calendars and AI assistants it works with, how it compares with other booking links, and what it doesn't do.
mood: asking
---

# Questions, answered

Short answers to what people ask us. If yours isn't here, write to
[hello@askforatime.com](mailto:hello@askforatime.com).

## What is Ask for a time?

Ask for a time is a booking link that works for people and for their AI assistants. You share one
link. Your guest picks an open time on a page, or their assistant finds one and asks for it. Tim, the
yellow clock, checks your calendars, holds the time and sends the invitation.

It is open source and made by Novak Web Solutions, LLC, in Texas.

## Is it an alternative to Calendly?

Yes. It does the same main job: you share a link, and people book a free time on your calendar
without writing back and forth. Three things set Ask for a time apart:

- **Assistants are guests too.** Anyone's assistant can ask for a time with you, without an account,
  and a person still confirms.
- **You can run it yourself, for free.** All the code is open, under the MIT license.
- **One flat price if we host it.** There are no tiers and no charge per seat.

It is also younger and smaller. See [what it doesn't do](#what-doesnt-it-do) before you switch.

There is more in [Coming from Calendly](from-calendly.md) and [Coming from Cal.com](from-cal-com.md).

## What does it cost?

Running it yourself is free. If we host it, it costs $0.99 for a 30-day trial, then $1.99 a month or
$19.99 a year, plus tax where it applies. Your guests never pay to book, and neither do their
assistants.

## Can I try it before I set anything up?

Yes. Book a time at [demo.askforatime.com](https://demo.askforatime.com/). It works like any other
link, so you get the real emails and a real invitation, but nobody will be at the meeting. Cancel it
from the email when you're done. Your assistant can try it too: ask it for a time with
`demo.askforatime.com`.

## Can I use it today?

You can [run it yourself](self-host.md) today. The hosted service is opening soon, and the
[early list](https://askforatime.com/early-list/) gets one email the day it does.

## Which AI assistants does it work with?

Any that speak MCP, the common way for assistants to use outside tools: Claude, ChatGPT, Claude Code,
Codex, Gemini CLI, Cursor and VS Code among them. [Connect your assistant](connect-assistants.md) has
the steps. Agents you build yourself can also use REST or A2A, from the [developer
reference](developers.md).

## Can an assistant book me without my say?

No, unless you decide to trust it. When an assistant asks for a time, Tim holds it and emails the
guest. The meeting reaches the calendar only once a person confirms on a web page. If nobody does
within two hours, the time opens up again. You can give a guest you trust a
[pass](share-your-link.md#give-a-trusted-guest-a-pass), and their assistant then books directly.

## Do my guests need an account?

No. They pick a time and enter their email address. The manage link in their email lets them move or
cancel the meeting, with no sign-up.

## Which calendars does it check?

Google, Microsoft (Outlook and Microsoft 365), Apple, and any calendar published as a link. Tim offers
a time only when you're free in all the ones you connect. Bookings themselves land on a Google
calendar, so you need a Google account.

## What can Tim see?

When you're busy. He never keeps or shares what your meetings are about. From Google and Microsoft
he asks only for busy times. Apple and linked calendars send whole events, so he works out the busy
times and keeps nothing else. The [privacy policy](../legal/privacy.md) has the details.

## What doesn't it do?

- It doesn't take payments for a meeting on a hosted link yet. On your own copy it does: see
  [Charge for a meeting](self-host.md#charge-for-a-meeting).
- It doesn't share meetings out among a team. Team plans are on the way.
- It doesn't load inside another website. You link to it instead.
- It doesn't put bookings on an Outlook or Apple calendar. It only checks those.
- It makes Google Meet links, and no other kind of video call.
