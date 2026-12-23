# Ask for a time on Android

The owner's app: ask for a time, see what's coming up, and hand the rest to Tim. Native Kotlin and
Jetpack Compose. It is a client of the same REST operations the CLI uses and decides nothing about
bookings itself.

## Build and test

Android Studio opens this folder as it is. From a terminal, with the Android SDK installed and
`ANDROID_HOME` set:

```sh
./gradlew testDebugUnitTest   # unit and screen tests; pictures land in app/build/screens
./gradlew lintDebug
./gradlew installDebug        # onto a connected phone or emulator
```

The screen tests run on the JVM with Robolectric, so no emulator is needed.

## Sign in

**Continue with Google** opens my.askforatime.com in the browser, which comes back to
`askforatime://signed-in` with a one-time code. The app trades the code, and a secret only it knows
(PKCE), for a key of this phone's own. The owner can sign out any of their phones from Settings.

Chrome shares the phone's Google accounts with that page. When one of them needs its password again,
Android asks for it before Google can list any other. So after a first try the screen also offers
**Use another Google account**, in a private tab that knows none of the phone's accounts.

A self-hoster picks **I run my own Tim** and enters their Worker's address and the `OWNER_TOKEN`
they set. Hours and lengths then come from the deployment, so Settings only shows them.

Either key is sealed with a key held in the phone's keystore and is left out of backups.

## Design

The screens follow the approved boards at https://claude.ai/artifact/MLKfhjRFXYsz2Y3ff2bE12. Compare
the pictures in `app/build/screens` with them after changing a screen.

## Where things are

| Path                         | Holds                                                                           |
| ---------------------------- | ------------------------------------------------------------------------------- |
| `AppModel.kt`, `AppState.kt` | What the screens show, and what each tap does                                   |
| `api/`                       | `BookingService` (operations), `HostedService` (the account), and their clients |
| `account/`                   | Google sign-in, the link and its key, and how they are kept                     |
| `ask/`                       | Which open times Tim suggests, and the messages an owner sends                  |
| `ui/`                        | The screens, the brand (`Theme.kt`, `Tim.kt`) and Tim's words                   |
| `MainActivity.kt`            | Hands over to other apps: the share sheet, mail, the browser                    |

`apps/contract/` holds real answers from the service, which the tests here decode.
`test/apps-contract.test.js` fails if the service stops answering in that shape.
