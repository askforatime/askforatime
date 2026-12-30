# Ask for a time for iPhone

A native SwiftUI app for owners. Guests never need it: every ask is a link.

Three screens, as [DESIGN.md](../../DESIGN.md) allows for owners. Where the space is wide, as on
iPhone Duo opened, Home stays on one half and what you pick opens on the other:

- **Home**: three open times as chips (the first open time of each day, then the second, read
  from the next three weeks), "Other times", and "Make my link", which calls `invites.create`
  and opens the share sheet. Below it, what's coming up.
- **A booking**: when and who, the meeting link, "Move it" (shares the guest's own manage link so
  they pick the new time) and "Cancel the meeting".
- **Settings**: the same hours the account page at my.askforatime.com edits, the pause switch,
  signed-in devices and sign-out.

## How it reaches the service

- Hosted owners sign in with Google through `ASWebAuthenticationSession` at
  `my.askforatime.com/app/signin` (PKCE). The app gets a one-time code at
  `askforatime://signed-in` and trades it at `/app/token` for this phone's own device key, kept in
  the Keychain. See "The hosted service" in [ARCHITECTURE.md](../../ARCHITECTURE.md).
- Self-hosters connect with their link and owner key, as an assistant would.
- Bookings go through the link's REST operations (`/api/v1/`), the same ones every surface runs.
- `apps/contract/*.json` holds real answers; `test/apps-contract.test.js` checks their shape
  against the service, and `ContractTests` checks the app reads them.

## Build

```sh
brew install xcodegen
cd apps/ios
xcodegen
xcodebuild -scheme AskForATime -destination 'platform=iOS Simulator,name=iPhone 16' test
```

Open `AskForATime.xcodeproj` to run it. Set your team under Signing to run on a phone.

Not built yet: the Messages extension, App Clip, widgets, Live Activity and Siri, in-app purchase
and push.
