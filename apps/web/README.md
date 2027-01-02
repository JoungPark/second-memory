This is a [Next.js](https://nextjs.org) client for Second Memory.

## Routes and navigation

- Signed-in screens live under `app/(authenticated)` and share one authenticated layout with the auth gate, credit provider, header, and session providers.
- Each screen has its own URL: `/` (Self-talk), `/ask` (Ask), `/search` (Search), `/recent` (Recent), `/settings` (Settings), and `/integrations` (Integrations).
- `/oauth/consent` is a public route outside `app/(authenticated)` that handles its own Firebase sign-in before showing an app authorization request.
- The main tabs use Next.js links and appear on Self-talk, Ask, Search, and Recent screens. Settings and Integrations do not show the main tabs. The tab matching the current URL is marked with `aria-current="page"` and active styling.
- Browser Back and Forward move between screens without a full page load. Reloading any signed-in route opens that screen directly.
- Opening a signed-in route while signed out shows the sign-in screen at the same URL. After sign-in, the requested screen opens.
- **Settings** Back returns to `/` through navigation. **Ask about these** navigates to `/ask` with the same pending context and focuses the Ask input.
- Switching routes during a session preserves Ask messages and input, Search query and results, and the Self-talk draft and Related Memories card. Reloading clears this in-memory state.

Shared hooks and providers live in `@second-memory/ui`; run their tests with `pnpm --filter @second-memory/ui test`.

## Self-Talk, Ask, Search, and Recent flows

- The signed-in app has four tabs: **Self-talk**, **Ask**, **Search**, and **Recent**.
- **Self-Talk** keeps its capture flow: **Save** creates a `self_talk` memory with `includeContext: true` using one Note credit and shows the inline **Related Memories** card. **Ask about these** hands related memories to Ask with pending context.
- **Recent** shows recent memories with pagination and **Load older memories**. It refreshes when opened and uses no credits.
- **Ask** keeps pending context, **Summarize & Close** (`POST /v1/ask/end`), and **Discard** (`POST /v1/ask/close`). Ask turns and pending context remain in-memory only.
- **Search** submits explicitly with Enter or the **Search** button, disables and ignores blank submissions, and sends `{ query, topK: 20 }` through `useMemorySearch` to `POST /v1/memories/search`.
- Search charges one Note (`capture`) credit before embedding. Successful searches, including zero results, keep the charge. Insufficient Note credits show an error with the reset time and refresh balances. Embedding-unavailable searches fall back to keyword matching and refund the Note credit.
- Vector results below `MIN_SEARCH_SCORE` (default `0.35`) are excluded; keyword fallback scores are not filtered by the vector threshold. Results display content, date, entry type, and the raw match score (for example, `Score 0.82`) with no result actions.
- Empty or cleared search input shows neutral guidance, hides prior results, and makes no request or charge. A completed search keeps the query in the input and shows a distinct no-results message naming the query when nothing matches.

## Integrations

- The main signed-in header keeps the user display name visible and places **Integrations**, **Settings**, and **Sign out** under a **More** menu. **Integrations** and **Settings** are Next.js links. **Integrations** opens `/integrations` in the shared authenticated layout and keeps the main memory tabs focused on Self-talk, Ask, Search, and Recent.
- The Integrations screen lists linked Google accounts with their status: **Connected**, **Reconnect needed**, or **Revoked**. Gmail and Google Calendar sections show only connections with the scopes required for that service. A single Google account can appear in both sections.
- **Connect Gmail** and **Connect Google Calendar** start Google OAuth linking for that service. Linking Calendar on an account already linked for Gmail adds Calendar access without removing Gmail. The user can link multiple Google accounts.
- **Reconnect** starts the flow again for an existing connection and requests all previously granted scopes. **Disconnect** in the Gmail or Google Calendar section removes only that service from the Google account. Removing Calendar stops Calendar sync and clears its calendar selection; Calendar is no longer connected while Gmail stays connected. Removing Gmail stops Gmail sync while Calendar stays connected. Removing the last connected service on a Google account revokes Second Memory's access to that account and removes the connection. Captured memories are kept in every case.
- Disconnect asks for confirmation first. The confirmation names the service and account. When another service stays connected, it says so and does not claim Google access was revoked. When the last service is removed, it states that access to the Google account will be revoked.
- Active Gmail accounts have **Sync now**. The button shows a busy state while syncing and disables other account actions during the request. After sync, credit balances refresh.
- Gmail sync results show guidance for completed, label missing, insufficient Ask credits with the reset time, and reconnect required. Newly captured email memories appear under **New memories** with subject or sender, date, excerpt, and an **Open in Gmail** source link.
- Active Calendar accounts have **Choose calendars** and **Sync now**. The picker lists calendars with owner access only, preselects the primary calendar, excludes shared calendars, and supports saving an empty selection. While calendars are loading or saving, calendar actions are disabled.
- Calendar sync uses no credits. It shows a summary notice, per-calendar results with counts and status, remaining-work guidance when another sync is needed, reconnect guidance, and newly captured calendar memories with date, title, preview, and an **Open in Google Calendar** link.
- The OAuth callback returns to `/integrations?result=<result>&integration=<gmail|calendar>`. The app shows a Gmail- or Calendar-specific success or error notice and removes both query parameters from the URL.
- Set `NEXT_PUBLIC_INTEGRATIONS_API_URL` to the external integrations endpoint. The local default is `http://localhost:3004`. Configure the integrations service and Google OAuth values as described in [Integrations Service](../../services/integrations-service/README.md).

## Connected apps and OAuth consent

- **Settings → Connected apps** lists active AI client grants with the client name, granted scopes, connection date, and **Revoke**. Revoking a grant invalidates its access and refresh tokens immediately.
- `/oauth/consent?request_id=<id>` shows the client name, redirect host, and scope descriptions. Signed-out visitors sign in with Google before the request loads. **Allow** or **Deny** returns the browser to the AI client. Missing, invalid, or expired requests show an unavailable message with a retry option.
- Set `NEXT_PUBLIC_OAUTH_API_URL` to the external OAuth Service endpoint. The local default is `http://localhost:3005`. Set the OAuth Service `OAUTH_CONSENT_URL` to `https://localhost:3000/oauth/consent` locally or the deployed `/oauth/consent` URL in production, and include the web origin in `CORS_ORIGINS`. See [OAuth Service](../../services/oauth-service/README.md).

## Getting Started

Start the development server from the repository root or from `apps/web`:

```bash
pnpm web:dev
# or from apps/web
pnpm dev
```

The dev script runs `next dev --experimental-https`. Open [https://localhost:3000](https://localhost:3000) in your browser. Local development uses HTTPS because deployed AWS Lambda endpoints only allow HTTPS origins in `CORS_ORIGINS`; plain `http://localhost:3000` is rejected. Accept or trust the local development certificate when the browser prompts you.

Copy `.env.example` to `.env.local` and configure Firebase and the backend URLs. `NEXT_PUBLIC_USER_API_URL` serves the daily Note and Ask balances and defaults to `http://localhost:3003`. For a deployed build, set it to the `UserServiceUrl` stack output and include the deployed web origin in User Service's `CORS_ORIGINS`. When testing against deployed AWS services from localhost, allow `https://localhost:3000` in `CORS_ORIGINS`. [User Service setup](../../services/user-service/README.md)

The Settings screen shows both credit balances and the next reset in your local time, plus Connected apps for AI clients. You can retry an action directly after credits become available.

You can start editing the home page by modifying `app/(authenticated)/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
