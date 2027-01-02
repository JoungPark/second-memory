# @second-memory/mobile

Expo mobile client for Second Memory. Uses a development build (`expo-dev-client`) for native modules such as Google Sign-In.

## Prerequisites

- Node.js 22.13+ (required by Expo SDK 57)
- pnpm 12.21.0 (from the monorepo root)
- [Expo CLI](https://docs.expo.dev/get-started/installation/) (optional; scripts use `npx expo`)
- For device builds:
  - **iOS:** Xcode and CocoaPods
  - **Android:** Android Studio and an emulator or physical device

## Getting Started

From the repository root:

```bash
pnpm install
```

Copy environment variables and fill in Firebase / Google OAuth values:

```bash
cp apps/mobile/.env.example apps/mobile/.env
```

Download platform config files from the [Firebase console](https://console.firebase.google.com/) and place them in `apps/mobile/`:

- `GoogleService-Info.plist` (iOS)
- `google-services.json` (Android)

These paths are referenced in `app.config.ts`.

## Development

Run the Metro bundler with the dev client:

```bash
# from repo root
pnpm --filter @second-memory/mobile dev

# or from apps/mobile
pnpm dev
```

Build and run on a simulator or device (generates native projects under `ios/` and `android/`):

```bash
pnpm --filter @second-memory/mobile ios
pnpm --filter @second-memory/mobile android
```

Regenerate native projects from scratch when `app.config.ts`, plugins, or native dependencies change:

```bash
pnpm --filter @second-memory/mobile prebuild
```

`expo run:ios` and `expo run:android` prebuild automatically on first run, but `--clean` removes existing `ios/` and `android/` folders first — useful after config changes or when native builds behave unexpectedly.

Or start from the monorepo dev task runner:

```bash
pnpm dev
```

## Self-Talk, Ask, Search, and Recent flows

The mobile client mirrors the web flows using shared hooks from `@second-memory/ui`.

- The signed-in app has four tabs: **Self-talk**, **Ask**, **Search**, and **Recent**.
- **Self-Talk** keeps its capture flow: **Save** creates a `self_talk` memory with `includeContext: true` using one Note credit and shows the inline **Related Memories** card. **Ask about these** hands related memories to Ask with pending context.
- **Recent** shows recent memories with pagination and **Load older memories**. It refreshes when opened and uses no credits.
- **Ask** keeps pending context, **Summarize & Close** (`POST /v1/ask/end`), and **Discard** (`POST /v1/ask/close`). Ask turns and pending context remain in-memory only.
- **Search** submits explicitly with the keyboard search action or the **Search** button, disables and ignores blank submissions, and sends `{ query, topK: 20 }` through `useMemorySearch` to `POST /v1/memories/search`.
- Search charges one Note (`capture`) credit before embedding. Successful searches, including zero results, keep the charge. Insufficient Note credits show an error with the reset time and refresh balances. Embedding-unavailable searches fall back to keyword matching and refund the Note credit.
- Vector results below `MIN_SEARCH_SCORE` (default `0.35`) are excluded; keyword fallback scores are not filtered by the vector threshold. Results display content, date, entry type, and the raw match score (for example, `Score 0.82`) with no result actions.
- Empty or cleared search input shows neutral guidance, hides prior results, and makes no request or charge. A completed search keeps the query in the input and shows a distinct no-results message naming the query when nothing matches.
- Switching tabs or opening Settings keeps each tab's contents in memory for the session. Restarting the app clears them.

`AuthenticatedView` wraps the signed-in main screen with `PendingAskContextProvider`. Run shared hook tests with `pnpm --filter @second-memory/ui test`.

## Integrations screen

The **Integrations** screen mirrors the web screen: it lists linked Google accounts for Gmail and Google Calendar, connects or reconnects each service, disconnects one service at a time, and syncs each service with **Sync now**. The screen does not show Connected apps.

- Gmail and Google Calendar sections use the same capability scope rules as web. A single Google account can appear in both sections, and separate Google accounts can hold Gmail and Calendar independently.
- **Connect Gmail**, **Connect Google Calendar**, and **Reconnect** call `POST /v1/connections/google/start` with the matching `integration` and open the returned Google URL in the external browser via React Native `Linking`. Approve in the browser, then return to the app. The OAuth callback still lands on the web `/integrations` page; the app refreshes its connection list when it returns to the foreground.
- After returning from browser approval, the app shows a service-specific notice such as "Gmail connected.", "Google Calendar connected.", or the matching reconnected message. Canceling or denying in the browser shows no notice.
- Gmail **Sync now** uses the shared web rules (up to `GMAIL_SYNC_BATCH_LIMIT` labelled emails, one Ask credit each). Results and errors use `formatGmailSyncNotice` and show captured email memories with an **Open in Gmail** link. Applying the `second-memory` label in Gmail is still required; otherwise the app shows the missing-label notice.
- Calendar cards support **Choose calendars** and **Sync now**. The picker uses the same owned-calendar rules as web, preselects the primary calendar, and supports saving an empty selection. Calendar sync uses no credits and shows per-calendar results, notices, and captured calendar memories with an **Open in Google Calendar** link.
- **Disconnect** asks for confirmation and removes only that service from the Google account. Removing Calendar clears its calendar selection while Gmail stays connected; removing Gmail stops Gmail sync while Calendar stays connected. Removing the last service on a Google account revokes Second Memory's access and removes the connection. Captured memories are kept in every case.
- The confirmation names the service and account email. When another service remains, it says so and does not claim Google access was revoked. When the last service is removed, it states that access to the Google account will be revoked.
- On native platforms the confirmation uses `Alert`; on Expo web it uses `confirm`. While a disconnect, sync, or connect is pending, conflicting account actions are disabled.

## Release build: install on Android device (USB)

Use this when you want a release APK on a physical device (e.g. Galaxy) without going through the Play Store.

**Prerequisites:** USB debugging enabled on the device, `adb` on your PATH, Android SDK / Gradle set up.

From the repository root:

```bash
# 1. Generate native Android project (if ios/ and android/ are missing or stale)
pnpm --filter @second-memory/mobile prebuild

# 2. Build release APK
cd apps/mobile/android
./gradlew assembleRelease

# 3. Install on connected device
adb install app/build/outputs/apk/release/app-release.apk
```

Notes:

- `prebuild` in this repo runs `expo prebuild --clean` (wipes and regenerates `android/`).
- If install fails because the app is already installed, use `adb install -r app/build/outputs/apk/release/app-release.apk`.
- For day-to-day dev, prefer `pnpm --filter @second-memory/mobile android` (debug build + Metro).

## EAS Build (cloud)

Build and distribute the app with [Expo Application Services (EAS)](https://docs.expo.dev/eas/). Run all `eas` commands from `apps/mobile`.

### Prerequisites

- An [Expo account](https://expo.dev/signup)
- `eas-cli` (use via `pnpm exec eas` — no global install required)

This project is already linked to EAS (`extra.eas.projectId` in `app.config.ts`).

### One-time setup

1. **Log in to Expo**

   ```bash
   cd apps/mobile
   pnpm exec eas login
   ```

2. **Place Firebase config files locally** (for uploading to EAS — not committed to git):

   ```text
   apps/mobile/google-services.json
   apps/mobile/GoogleService-Info.plist
   ```

3. **Upload Firebase files as EAS file environment variables**

   EAS Build only uploads git-tracked files. Because these are gitignored, upload them as secrets instead. `app.config.ts` reads them via `GOOGLE_SERVICES_JSON` and `GOOGLE_SERVICES_PLIST` at build time.

   ```bash
   pnpm exec eas env:create --environment preview --name GOOGLE_SERVICES_JSON --type file --value ./google-services.json
   pnpm exec eas env:create --environment preview --name GOOGLE_SERVICES_PLIST --type file --value ./GoogleService-Info.plist
   pnpm exec eas env:create --environment production --name GOOGLE_SERVICES_JSON --type file --value ./google-services.json
   pnpm exec eas env:create --environment production --name GOOGLE_SERVICES_PLIST --type file --value ./GoogleService-Info.plist
   ```

4. **Set environment variables for each EAS environment**

   Cloud builds cannot reach `localhost`. Set your deployed API URLs and Firebase/OAuth values for `preview` and `production`:

   ```bash
   pnpm exec eas env:create --environment production --name EXPO_PUBLIC_MEMORY_API_URL --value https://your-memory-api.example.com
   pnpm exec eas env:create --environment production --name EXPO_PUBLIC_ASK_API_URL --value https://your-ask-api.example.com
   pnpm exec eas env:create --environment production --name EXPO_PUBLIC_USER_API_URL --value https://your-public-user-api.example.com
   # Repeat for all EXPO_PUBLIC_* vars listed in .env.example
   ```

   List configured variables: `pnpm exec eas env:list`

5. **Configure signing credentials** (prompted automatically on first build, or run manually):

   ```bash
   pnpm exec eas credentials
   ```

### Build profiles

Profiles are defined in `eas.json`:

| Profile       | Use case                                      | Distribution |
| ------------- | --------------------------------------------- | ------------ |
| `development` | Dev client for internal testing               | internal     |
| `preview`     | Install on physical devices (TestFlight-like) | internal     |
| `production`  | App Store / Play Store submission             | store        |

### Run a build

From `apps/mobile`:

```bash
# Internal test build — good first smoke test (APK on Android)
pnpm exec eas build --profile preview --platform android

# iOS internal build
pnpm exec eas build --profile preview --platform ios

# Store-ready build (AAB on Android, IPA on iOS)
pnpm exec eas build --profile production --platform all

# Dev client build
pnpm exec eas build --profile development --platform ios
pnpm exec eas build --profile development --platform android
```

From the repo root:

```bash
pnpm --filter @second-memory/mobile exec eas build --profile preview --platform android
```

Monitor builds at [expo.dev](https://expo.dev) or with:

```bash
pnpm exec eas build:list
```

When a build finishes, EAS provides a download link (or QR code for internal installs).

### Run a build from GitHub Actions (manual)

`.github/workflows/mobile-android-preview.yml` runs the same Android `preview` build on EAS, but only when someone starts it manually. It has no push or pull-request trigger, so unrelated commits never start a build.

One-time setup:

1. Create an Expo access token at [expo.dev/settings/access-tokens](https://expo.dev/settings/access-tokens) and add it as a repository Actions secret named `EXPO_TOKEN` (**Settings → Secrets and variables → Actions → New repository secret**).
2. Confirm the EAS `preview` environment has the API URLs and Firebase file variables from the setup above:

   ```bash
   cd apps/mobile
   pnpm exec eas env:list --environment preview
   ```

   The workflow does not upload your local `.env` or Firebase files. EAS uses its own environment variables and credentials.

To run a build:

1. On GitHub, open **Actions → Build mobile Android preview → Run workflow**.
2. Select the branch to build (usually `main`) and click **Run workflow**.
3. The workflow waits for the EAS build to finish. A green run means the APK was built; a failed or canceled EAS build fails the workflow. Build details, logs, the QR code, and the APK download are on the Expo project's **Builds** page, and the EAS build link is printed in the workflow log.

### Submit to stores

After a successful `production` build:

```bash
pnpm exec eas submit --profile production --platform ios
pnpm exec eas submit --profile production --platform android
```

### Monorepo notes

- `eas.json` lives in `apps/mobile/` — always run EAS commands from that directory.
- Keep `pnpm-lock.yaml` and `pnpm-workspace.yaml` committed at the repo root; EAS uses them to detect the pnpm monorepo and install workspace dependencies (`@second-memory/ui`, etc.).
- Local `.env` is not uploaded to EAS. Use `eas env:create` or `eas env:pull` for cloud build variables.

## Scripts

| Script     | Description                                       |
| ---------- | ------------------------------------------------- |
| `dev`      | Start Expo with dev client                        |
| `ios`      | Build and run on iOS                              |
| `android`  | Build and run on Android                          |
| `prebuild` | Regenerate `ios/` and `android/` from Expo config |
| `web`      | Start Expo web preview                            |
| `build`    | Export production bundles for all platforms       |
| `lint`     | Run ESLint                                        |
| `test`     | Placeholder (Expo test setup not yet added)       |

EAS commands (run from `apps/mobile`):

| Command                                                    | Description            |
| ---------------------------------------------------------- | ---------------------- |
| `pnpm exec eas build --profile preview --platform android` | Internal Android build |
| `pnpm exec eas build --profile production --platform all`  | Store-ready build      |
| `pnpm exec eas submit --profile production --platform ios` | Submit to App Store    |
| `pnpm exec eas build:list`                                 | List recent builds     |

## Environment Variables

All public config uses the `EXPO_PUBLIC_` prefix (see `.env.example`):

| Variable                             | Purpose                                                  |
| ------------------------------------ | -------------------------------------------------------- |
| `EXPO_PUBLIC_FIREBASE_*`             | Firebase client config                                   |
| `EXPO_PUBLIC_FIREBASE_WEB_CLIENT_ID` | Google OAuth web client ID for Firebase Auth             |
| `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID`   | Google OAuth iOS client ID                               |
| `EXPO_PUBLIC_GOOGLE_IOS_URL_SCHEME`  | Reversed iOS URL scheme for Google Sign-In               |
| `EXPO_PUBLIC_MEMORY_API_URL`         | Memory service base URL                                  |
| `EXPO_PUBLIC_ASK_API_URL`            | Ask service base URL                                     |
| `EXPO_PUBLIC_USER_API_URL`           | External User Service base URL for daily credit balances |
| `EXPO_PUBLIC_INTEGRATIONS_API_URL`   | Integrations Service base URL for Gmail and Calendar     |

For EAS cloud builds, set these via `eas env:create` (see [EAS Build](#eas-build-cloud)). For local dev, use `apps/mobile/.env`.

`EXPO_PUBLIC_USER_API_URL` defaults to `http://localhost:3003`. The Android emulator uses `10.0.2.2` to reach the host. For preview and production builds, use the `UserServiceUrl` stack output. The Settings screen shows both balances and the next reset in your local time. [User Service setup](../../services/user-service/README.md)

`EXPO_PUBLIC_INTEGRATIONS_API_URL` defaults to `http://localhost:3004`. For preview and production builds, use the deployed Integrations API URL. The OAuth callback itself is configured on the Integrations Service (`WEB_CONNECTIONS_RETURN_URL`); the phone must be able to load that web page when the browser redirects after Google approval.

Do not commit `.env` or Firebase service files with real credentials.

## Project Structure

```text
apps/mobile/
  App.tsx                 # Root screen
  app.config.ts           # Expo config (bundle IDs, plugins)
  components/             # Mobile-specific UI (auth wrapper, screens)
  components/integrations/ # Gmail and Calendar connections, connect, sync, results
  components/settings/    # Settings screen sections
  lib/firebase/           # Firebase init and Google Sign-In
  assets/                 # App icons and splash images
```

Shared auth UI and providers live in `@second-memory/ui`. Mobile wires platform-specific Firebase and Google Sign-In through `MobileAuthProvider`.

## Learn More

- [Expo documentation](https://docs.expo.dev/)
- [EAS Build](https://docs.expo.dev/build/introduction/)
- [EAS environment variables](https://docs.expo.dev/eas/environment-variables/)
- [Expo dev client](https://docs.expo.dev/develop/development-builds/introduction/)
- [React Native Google Sign-In](https://react-native-google-signin.github.io/docs/)
- Monorepo layout: [`docs/architecture/v1-monorepo-structure.md`](../../docs/architecture/v1-monorepo-structure.md)
