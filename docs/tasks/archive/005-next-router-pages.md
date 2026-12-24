# 005 — Use Next.js App Router routes for signed-in screens

## Epic

### User Story

As a Second Memory user on the web, I want Self-talk, Ask, Search, Recent, Settings, and Integrations to each have their own URL so I can bookmark, reload, share, and use browser Back and Forward without losing my place.

### Why it matters

The signed-in web app currently switches screens with local React state in `AuthenticatedView`. The URL never changes between the four main tabs, and Settings is opened by state as well. Only Integrations has a real Next.js route.

As a result, browser navigation does not match app navigation, a reload always returns to Self-talk, and the app cannot open directly on Ask or Settings. Dedicated routes also give each screen a clear owner and match the existing `/integrations` route.

### Use Cases

- **Case 1: Open the app**
  - _User action:_ Opens `/` while signed in.
  - _App response:_ Shows Self-talk with the Self-talk tab active.
- **Case 2: Switch main tabs**
  - _User action:_ Selects Ask, Search, or Recent.
  - _App response:_ Navigates to `/ask`, `/search`, or `/recent` without a full page load. The header and tab bar stay in place and the selected tab is marked as current.
- **Case 3: Browser navigation and reload**
  - _User action:_ Uses browser Back or Forward, or reloads the page.
  - _App response:_ Opens the screen for the current URL. Self-talk is `/`, Ask is `/ask`, Search is `/search`, Recent is `/recent`, and Settings is `/settings`.
- **Case 4: Deep link while signed out**
  - _User action:_ Opens `/ask` or `/settings` without signing in.
  - _App response:_ Shows the sign-in screen at that URL. After sign-in, the requested screen opens.
- **Case 5: Open Settings**
  - _User action:_ Selects Settings.
  - _App response:_ Navigates to `/settings`. Back returns to the main app, and browser Back also works.
- **Case 6: Ask about these from Self-talk**
  - _User action:_ Saves a note with related memories and clicks **Ask about these**.
  - _App response:_ Navigates to `/ask` with the same pending context and focuses the Ask input.
- **Case 7: Switch tabs during a session**
  - _User action:_ Switches between Self-talk, Ask, Search, and Recent, or opens Settings and returns.
  - _App response:_ Keeps in-session screen state as it does today. Ask messages and pending context, Search results, and the Self-talk draft and Related Memories card are preserved. Reloading still clears this state.
- **Case 8: Integrations OAuth return**
  - _User action:_ Completes or cancels the Google OAuth flow.
  - _App response:_ Returns to `/integrations?result=...`, shows the notice, and removes the query parameter, unchanged from today.

### Out of scope

- Mobile navigation. `apps/mobile` keeps its existing in-memory tab state.
- Persisting Ask conversations, search results, or drafts across a full page reload.
- API, database, or AWS changes.
- Changing tab labels, tab order, page layouts, or visual styling.
- Header cleanup under a More menu. That remains task `004-13`.

### Acceptance Criteria

- [x] Signed-in screens are served at `/`, `/ask`, `/search`, `/recent`, `/settings`, and `/integrations`.
- [x] All signed-in routes share one authenticated layout with the auth gate, credit provider, header, and pending Ask context provider.
- [x] The main tabs and settings controls use Next.js links or router navigation. The tab matching the current URL is marked with `aria-current="page"` and active styling.
- [x] Browser Back and Forward move between screens without a full page load.
- [x] Reloading any signed-in route opens that screen.
- [x] Opening a signed-in route while signed out shows sign-in and then opens the requested screen after sign-in.
- [x] Switching screens during a session preserves pending Ask context, Ask messages and input, Search query and results, and the Self-talk draft and Related Memories card. Reloading clears them as today.
- [x] **Ask about these** navigates to `/ask` with pending context attached and the Ask input focused.
- [x] Settings Back opens the main app via navigation, not local state.
- [x] `/integrations` keeps its dedicated route and OAuth callback return behavior.
- [x] Local screen-switching state (`AuthenticatedScreen`, `mode`, `screen`) and hidden-screen rendering are removed from the main app shell.
- [x] `apps/web/README.md` documents the routes and navigation behavior.
- [x] `pnpm --filter @second-memory/web lint` and `pnpm build` pass.

## Design document

### Architecture and diagrams

- **`apps/web/app/layout.tsx`:** Stays the root layout. Keeps Firebase auth and API providers. No route UI.
- **`apps/web/app/(authenticated)/layout.tsx`:** New route group layout. Renders the shared authenticated shell for every signed-in route. The route group does not change URLs.
- **`apps/web/components/AuthenticatedLayout.tsx`:** Becomes a wrapper around `children` rather than a render-prop function. Keeps the auth gate, loading state, and `CreditsProvider`.
- **`apps/web/components/AuthenticatedShell.tsx`:** New client shell. Owns the signed-in header, main navigation, and shared in-session providers. Screens read the current user from auth context.
- **`apps/web/components/ModeSwitch.tsx`:** Becomes navigation. Renders Next.js links for Self-talk (`/`), Ask (`/ask`), Search (`/search`), and Recent (`/recent`) and marks the active route.
- **Route pages:** Each route owns one screen and no longer renders via `hidden` toggles.
- **`apps/web/components/AuthenticatedView.tsx` and `AppContent.tsx`:** Removed or reduced once their responsibilities move to the layout and shell.

| URL             | Page module                                 | Screen             |
| --------------- | ------------------------------------------- | ------------------ |
| `/`             | `app/(authenticated)/page.tsx`              | `SelfTalkScreen`   |
| `/ask`          | `app/(authenticated)/ask/page.tsx`          | `AskScreen`        |
| `/search`       | `app/(authenticated)/search/page.tsx`       | `SearchScreen`     |
| `/recent`       | `app/(authenticated)/recent/page.tsx`       | `RecentScreen`     |
| `/settings`     | `app/(authenticated)/settings/page.tsx`     | `SettingsScreen`   |
| `/integrations` | `app/(authenticated)/integrations/page.tsx` | `IntegrationsPage` |

```mermaid
flowchart TD
    Root[app/layout.tsx] --> Auth[Route group: (authenticated)/layout.tsx]
    Auth --> Gate[AuthenticatedLayout: auth gate + CreditsProvider]
    Gate --> Shell[AuthenticatedShell: header + nav + session providers]
    Shell --> Home["/ — SelfTalkScreen"]
    Shell --> Ask["/ask — AskScreen"]
    Shell --> Search["/search — SearchScreen"]
    Shell --> Recent["/recent — RecentScreen"]
    Shell --> Settings["/settings — SettingsScreen"]
    Shell --> Integrations["/integrations — IntegrationsPage"]
```

### State and navigation design

- **URL owns the active screen.** Remove `AuthenticatedScreen`, `mode`, and `screen` state from the main view. Derive active tab state from `usePathname()`.
- **Next.js links for navigation.** Use `Link` for the main tabs, Settings, Integrations, and Back links. Use `useRouter().push('/ask')` only for the programmatic **Ask about these** transition. Prefer `Link` for normal user navigation.
- **One shared layout.** Move the header and tab bar into the route group layout so they do not remount on navigation.
- **Keep existing in-session state.** App Router unmounts a page component when navigating to a sibling route. Move state that must survive tab switches into client providers rendered in `AuthenticatedShell`:
  - `PendingAskContextProvider` already lives at the shell level and stays there.
  - Ask chat state, including messages, input text, and pending context, moves into an Ask state provider that wraps `useAskChat`.
  - Search state from `useMemorySearch` moves into a Search state provider.
  - Self-talk draft text and the Related Memories card move into a Self-talk state provider.
  - Recent can keep loading on visit as it does today because it already refreshes when opened.
- **Auth gate stays route-agnostic.** Render `SignInScreen` at the requested URL when signed out. Keep the URL unchanged so the same route opens after sign-in without a redirect query parameter.
- **Settings user data.** Read the signed-in user from the shared auth context in the Settings page instead of passing it through a render prop.
- **Integrations compatibility.** Keep the `/integrations` path and the `result` query handling unchanged. The callback continues to redirect to `/integrations?result=...`.

### Technical decisions

- **Keep `/` as Self-talk.** Preserves existing links and bookmarks and avoids a redirect. The other screens get explicit paths.
- **Route group instead of per-page wrappers.** A single `(authenticated)` layout avoids repeating auth, credits, header, and provider setup in every page.
- **Navigation links, not tab buttons.** Each tab is a separate page, so links with `aria-current="page"` are the correct semantics. Do not use `role="tab"` without real tab-panel behavior.
- **Session providers instead of keeping hidden screens mounted.** Hidden-screen rendering behind routes would contradict the URL and keep every screen mounted. Layout-level state providers keep the documented session behavior with normal App Router pages.
- **No persistence added.** In-memory state still resets on reload. Persisting conversations or drafts needs a separate product decision.
- **Coordinate with task `004-6`.** That task adds the Integrations route in `app/integrations`. Move it under the new route group after the current Integrations work lands, or include the move in the same change, to avoid two competing authenticated layouts.
- **No conflicts with task `004-13`.** That task changes header actions into a More menu later. This task only converts destinations to routes.

### Verification and rollout

- **Manual route checks:**
  1. Sign in and open `/`. Confirm Self-talk is active.
  2. Select each main tab and confirm the URL, active styling, and heading match.
  3. Reload `/ask`, `/search`, `/recent`, `/settings`, and `/integrations` directly.
  4. Use browser Back and Forward across tab switches and Settings.
  5. Sign out, open `/search` directly, sign in, and confirm Search opens.
  6. Start a conversation in Ask, switch tabs, and return. Confirm messages and input remain.
  7. Search for a query, switch tabs, and return. Confirm results remain.
  8. Type a Self-talk draft and save with related memories, switch tabs, and return. Confirm the draft and Related Memories card remain.
  9. Click **Ask about these** and confirm `/ask` opens with pending context and input focus.
  10. Open Settings and click Back. Confirm it returns to the app.
  11. Run the Google link flow from `/integrations` and confirm callback notice behavior.
- **Automated checks:** Run `pnpm --filter @second-memory/web lint`, `pnpm build`, and `pnpm format:check`.
- **Rollout:** Web-only deploy. No service, database, or infrastructure changes. Roll back by redeploying the previous web build. No data migration is needed.
- **Monitoring:** No new endpoints or alarms. Existing web hosting and API error monitoring cover the change.

## Tasks

### 005-1 Add the authenticated route group and shared shell

- [x] Add `apps/web/app/(authenticated)/layout.tsx` wrapping the authenticated route group with the shared layout.
- [x] Refactor `AuthenticatedLayout` to accept `children` instead of a render-prop function and keep the auth gate and `CreditsProvider`.
- [x] Add `AuthenticatedShell` with the existing header actions, display name, sign-out action, and `PendingAskContextProvider`.
- [x] Make the signed-in user available to the Settings screen without passing it through a render prop.
- [x] Verify with `pnpm --filter @second-memory/web lint` and a local sign-in check.

### 005-2 Add route pages and convert tabs to navigation

- [x] Add pages for `/`, `/ask`, `/search`, `/recent`, and `/settings` under `app/(authenticated)` rendering the existing screens.
- [x] Replace `ModeSwitch` button callbacks with Next.js `Link` navigation for Self-talk, Ask, Search, and Recent.
- [x] Derive the active tab from `usePathname()` and set `aria-current="page"` and active styling.
- [x] Point the Self-talk **Ask about these** action at `/ask` while keeping pending context.
- [x] Replace Settings Back state handling with a link to `/`.
- [x] Remove `AuthenticatedView` screen and mode state, `AppContent`, hidden-screen wrappers, and unused code.
- [x] Verify each route with direct load, tab navigation, browser Back and Forward, and a signed-out deep link followed by sign-in.

### 005-3 Move Integrations into the shared authenticated layout

- [x] Move the existing `/integrations` page under `app/(authenticated)/integrations/page.tsx`.
- [x] Render `IntegrationsPage` through the shared layout instead of mounting a second `AuthenticatedLayout`.
- [x] Keep the OAuth callback `result` query handling and query cleanup unchanged.
- [x] Verify `/integrations` direct load, Back link, and callback return with a test result value.
- [x] Confirm no duplicate header, auth wrapper, or provider stack appears on `/integrations`.

### 005-4 Preserve in-session state across route changes

- [x] Move Ask chat state and input text into a shell-level provider so messages, summary phase, and input survive route changes.
- [x] Move Search state from `useMemorySearch` into a shell-level provider so query, results, and error state survive route changes.
- [x] Move Self-talk draft text and the Related Memories card into a shell-level provider so they survive route changes.
- [x] Confirm pending Ask context survives route changes and still focuses the Ask input after **Ask about these**.
- [x] Confirm Recent still refreshes when opened.
- [x] Verify the session-state checks in the manual checklist, including reload clearing the state as before.

### 005-5 Update documentation and run full verification

- [x] Update `apps/web/README.md` with the route table, active tab behavior, browser navigation, state preservation, and auth deep-link behavior.
- [x] Confirm root and task documentation still describe the signed-in web navigation accurately.
- [x] Run the full manual route checklist from the design document.
- [x] Run `pnpm check`, `pnpm build`, and `pnpm format:check`.
