# Retiring book.ivannovak.com

ivan.askforatime.com replaces book.ivannovak.com. No guest should lose a meeting or meet a dead
link on the way, so the old site goes in two steps.

## Step 1: send new guests to the new link

`MOVED_TO` in `deploy/ivannovak/wrangler.jsonc` redirects `/`, `/30min` and `/60min` to
ivan.askforatime.com. What stays as it was:

- **Manage links.** Guests can still see, move and cancel the meetings they booked here, and the
  reminder still goes out. That needs the Worker, its Durable Object, `BOOKING_KEY` and the
  calendar sign-ins, so none of them is removed yet.
- **A form that was open during the deploy.** It can be sent until its offer expires, 15 minutes.

Before deploying, check that ivan.askforatime.com reads the Google calendar these meetings are
written to (`OWNER_CONFIG_JSON`), or it could offer a time that is already booked here.

The redirect is temporary (303, never cached), so removing `MOVED_TO` brings the pages back.

Deploy with `npx wrangler deploy -c deploy/ivannovak/wrangler.jsonc`, then check that `/30min` and
`/60min` lead to the new link and that an existing manage link still opens.

## Step 2: switch it off

The old pages offered times up to 30 days ahead, and a guest can move a meeting up to 30 days
ahead again. So wait at least 31 days after step 1, then check the owner's calendar for meetings
that were booked here and are still to come. With none left:

1. Replace the Worker's route with a plain redirect from book.ivannovak.com to
   ivan.askforatime.com, so old links in emails and signatures still lead somewhere.
2. Delete the Worker, which deletes its ledger and sign-ins with it. This can't be undone.
3. Remove access for its Google and Microsoft apps in each connected account. Check first that
   ivan.askforatime.com doesn't use the same app.
4. Take out `deploy/ivannovak/`, its test, and the rules about it in DESIGN.md and ARCHITECTURE.md.
   Keep the key derivation label in `src/core/crypto.js`: every other deployment uses it.
