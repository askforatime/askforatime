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

## Connect

The app asks for a link and an owner key. A hosted owner copies the key from
my.askforatime.com, under **Show my owner key**. A self-hoster uses their Worker's address and the
`OWNER_TOKEN` they set. The key is sealed with a key held in the phone's keystore and is left out
of backups.

## Where things are

| Path                         | Holds                                                             |
| ---------------------------- | ----------------------------------------------------------------- |
| `AppModel.kt`, `AppState.kt` | What the screens show, and what each tap does                     |
| `api/`                       | `BookingService`, one function per operation, and its REST client |
| `account/`                   | The link and owner key, and how they are kept                     |
| `ask/`                       | Which open times Tim suggests, and the messages an owner sends    |
| `ui/`                        | The screens, the brand (`Theme.kt`, `Tim.kt`) and Tim's words     |
| `MainActivity.kt`            | Hands over to other apps: the share sheet, mail, the browser      |

`apps/contract/` holds real answers from the service, which the tests here decode.
`test/apps-contract.test.js` fails if the service stops answering in that shape.
