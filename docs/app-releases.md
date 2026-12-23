# Test releases of the phone apps

Merging the release pull request also sends both apps to their owner's own testers: Android to
Google Play's internal testing, iPhone to TestFlight. Nothing here can reach the public. The Android
script knows only the internal track, and each iPhone build is marked for internal testing only.

Both apps carry the release's version. The build number is the run number of
`.github/workflows/release.yml`, so don't rename or replace that file: a new one starts again at 1,
and both stores refuse a number they have seen. If an upload fails, re-run the failed job. To send
the current `main` without a release, run the workflow by hand.

Each app stays off until its variable is `on`, under Settings > Secrets and variables > Actions. Put
the secrets in the environment named below and let only `main` use it.

## Android

1. In Play Console, create the app **Ask for a time** and accept Play App Signing. Google then
   holds the key that signs what people install, and the key below only proves an upload is yours.
2. Make the upload key and keep it, with its password, in a password manager:

   ```sh
   keytool -genkeypair -storetype PKCS12 -keystore upload.p12 -alias upload \
     -keyalg RSA -keysize 4096 -validity 10000
   ```

3. In the environment `google-play`, add the secrets `UPLOAD_KEYSTORE` (`base64 -i upload.p12`) and
   `UPLOAD_KEYSTORE_PASSWORD`.
4. In Google Cloud, turn on the Google Play Android Developer API, make a service account without
   any roles, and let this repository's `google-play` environment act as it through workload
   identity federation. No key is downloaded. Add the variables `GOOGLE_SERVICE_ACCOUNT` (its email)
   and `GOOGLE_IDENTITY_PROVIDER` (`projects/…/locations/global/workloadIdentityPools/…/providers/…`).
5. In Play Console, under Users and permissions, invite the service account's email to this app only,
   with "Release apps to testing tracks".
6. Set the variable `GOOGLE_PLAY` to `on` and run the workflow by hand. Google Play takes an app's
   first bundle only by hand, so this first upload fails. Download the bundle from the run and upload
   it to internal testing yourself. Later ones go up on their own.

Until the store listing is finished, a build waits in Play Console as a draft for you to roll out.

## iPhone

1. Once NWS's Apple Developer membership is active, register `com.askforatime.app` and create the app
   in App Store Connect, under NWS and never under a personal team.
2. In App Store Connect, under Users and Access > Integrations, make a team API key with the Admin
   role, which Apple needs to sign in the cloud. It downloads once.
3. In the environment `testflight`, add the secret `APP_STORE_CONNECT_KEY` (the text of the `.p8`
   file). Add the variables `APP_STORE_CONNECT_KEY_ID`, `APP_STORE_CONNECT_ISSUER_ID` and
   `APPLE_TEAM_ID`.
4. Set the variable `TESTFLIGHT` to `on`.
