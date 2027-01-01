---
title: Share your link
search_title: How to share your booking link and offer chosen times
description: Put your booking link in your email signature, on your website or in a text, offer a few chosen times, and decide whose assistant may book straight away.
mood: booked
---

# Share your link

Your link works the same for a person clicking it and for an assistant reading it, so put it
anywhere someone might ask for your time.

## Which address to share

| Share                             | When                                                       |
| --------------------------------- | ---------------------------------------------------------- |
| `https://book.yourname.com/`      | Tim lists all your meetings and the guest picks one        |
| `https://book.yourname.com/intro` | You know which meeting you want, such as a 30-minute intro |

On the hosted service the same holds for `you.askforatime.com` and `you.askforatime.com/30min`.

The guest picks a day, then a time, and only then fills in their details. Times show in their own
time zone.

## Offer a few chosen times

An **invite** is a link that offers only the times you choose, up to five. Ask your own assistant,
once it has [your owner key](connect-assistants.md#your-owner-key): _"Make Dana an invite for
Tuesday at 10 or Wednesday at 2."_ Or make one from the command line:

```sh
ASKFORATIME_OWNER_TOKEN=... node cli/askforatime.js https://book.yourname.com \
  invites.create --event_type intro --starts 2027-01-12T10:00:00-06:00,2027-01-13T14:00:00-06:00
```

Each time must be one your link offers now. Send the `url` from the answer. A time somebody else takes drops off the invite, and the invite
lasts seven days unless you say otherwise. Anyone who has the link can use it.

## In your email signature

```text
Need a time? Ask Tim: https://book.yourname.com/intro
```

People who use an AI assistant can hand it the email and say _"book me in with Sam"_. The
assistant finds the rest from the link. See [How assistants find all this](developers.md#how-assistants-find-all-this).

## On your website

A plain link is enough, and it works without any script:

```html
<a href="https://book.yourname.com/intro">Book a time with me</a>
```

The booking pages refuse to load inside another site's frame, so link to them rather than
embedding them. Guests then see the real address in their browser, which is part of what makes
the link trustworthy.

## When an assistant books, and when a person does

| Who books                | What happens by default                                                       |
| ------------------------ | ----------------------------------------------------------------------------- |
| A person on the page     | The meeting is booked at once and the invitation goes out                     |
| An assistant             | The time is held, the guest gets an email, and it is booked once they confirm |
| An assistant with a pass | Booked at once, like a person                                                 |

If you run Tim yourself, change these in your policy under `bookings`. See
[More control over hours and meetings](self-host.md#more-control-over-hours-and-meetings). Hosted links use these defaults.

## Give a trusted guest a pass

A pass lets one person's assistant book with you without the confirmation email, for example
a colleague or a client you meet every week.

```sh
ASKFORATIME_OWNER_TOKEN=... node cli/askforatime.js https://book.yourname.com \
  passes.issue --guest_email dana@example.com --days 90
```

Send Dana the `pass` from the answer. Her assistant includes it when it books, and the pass works
only for bookings made for her address. Your own assistant can issue passes too, once it has
your owner key. See [Connect your assistant](connect-assistants.md#your-owner-key).

## What your guests get

Every guest gets an email from Tim with the invitation, a Google Meet link and a **manage link**, and
Google Calendar sends its own invitation too. The
manage link is their whole account: it lets them, or their assistant, see, move or cancel the
meeting, with no sign-up. Tim sends a reminder the day before, or an hour
before when the meeting was booked at short notice.
