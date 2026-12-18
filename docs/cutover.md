# Moving book.ivannovak.com to this repository

The aim is that no guest notices. `deploy/ivannovak/wrangler.jsonc` keeps the Worker name
(`ivannovak-booking`), the Durable Object binding and class (`BOOKINGS`, `BookingCalendar`), the
migration tag (`v1`) and the custom domain, so a deploy from here replaces the code of the
running Worker and keeps its ledger and secrets.

## What stays the same

| Thing                                      | How it is kept                                                                                | Checked by                                                         |
| ------------------------------------------ | --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `/30min`, `/60min`, `/manage/<token>`      | The legacy `POLICY_JSON` shape (`{"30": ..., "60": ...}`) still loads and yields those routes | `test/legacy.test.js`, the original tests                          |
| Manage links already in guests' inboxes    | Same `BOOKING_KEY`, same key derivation label, same token format                              | `test/cutover.test.js`, with a token produced by the original code |
| The ledger                                 | Schema changes are additive; old rows resolve their event type from `minutes`                 | `test/cutover.test.js`                                             |
| Offers open in a browser during the deploy | The offer format is unchanged                                                                 | `test/legacy.test.js`                                              |
| Wording of pages, invitations and mail     | `OWNER_NAME`, `MEETING_TITLE` and `PRIVACY_URL` are set to the current text                   | Read `deploy/ivannovak/wrangler.jsonc`                             |
| Secrets                                    | None is added, removed or changed for step 1                                                  |                                                                    |

## What differs

- A booking form posted with both a bad email address and a stale offer is now told about the
  address (400) before the offer (409). Field checks run before the offer is read.
- An Outlook mailbox is no longer required in `OWNER_CONFIG_JSON`. Yours has them, so nothing changes.
- With `SURFACES` empty, nothing else is reachable: `/api`, `/mcp`, `/a2a` and the discovery
  documents answer 404 as any unknown path does today.

## Before you start

The Worker source is not on `main` of `ivannovak-web`. It is at commit `c752073` on
`design/editorial-preview` (and merged into `seo/structured-data`). Confirm that the deployed
Worker was built from that commit, for example with `wrangler deployments list`, and tell me if
it was not: this extraction is of `c752073`.

## Steps

1. **Create the repository and push this tree.** Run `node --test test/*.test.js`.
2. **Dry run.** `npx wrangler deploy --dry-run -c deploy/ivannovak/wrangler.jsonc`. It must list
   the `BOOKINGS` binding. The migration tag `v1` is already applied, so the deploy adds none.
3. **Deploy the pages alone.** `npx wrangler deploy -c deploy/ivannovak/wrangler.jsonc` with
   `SURFACES` empty, as committed. If anything looks wrong, `wrangler rollback` returns to the
   previous version: the old code ignores the four new columns.
4. **Check production.** Open `/30min` and `/60min`. Open a manage link from an existing
   booking. Then the original acceptance run: one real 30-minute and one real 60-minute
   booking, the invitations arriving, a reschedule, a cancellation, both events gone.
5. **Switch on the machine surfaces** when you want them: set `SURFACES` to `api,mcp,a2a,poppy`, add
   an `OWNER_TOKEN` secret, deploy. Agent bookings are held for the guest's confirmation by
   default, so this step cannot put anything on your calendar that a person did not approve.
6. **Remove `booking/cloudflare/` from `ivannovak-web`** once step 4 passed. Keep the
   `booking-info/privacy` page there; `PRIVACY_URL` points at it.

## After step 5

- A rollback to the original Worker is no longer clean: it does not know the `held` and
  `expired` states and would treat those rows as active bookings. Cancel or wait out any holds
  first (`bookings.list` shows them), or roll back only to a version from this repository.
- The privacy page should say that a booking made by an agent stores the name the agent gave
  for itself and the surface it used.
- Moving to named event types later is a `POLICY_JSON` change. Name them `30min` and `60min`
  to keep the public links, or the old links stop resolving.
