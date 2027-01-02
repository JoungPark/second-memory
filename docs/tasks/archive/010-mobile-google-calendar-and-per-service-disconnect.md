# 010 — Mobile Google Calendar sync and per-service Google disconnect

## Epic

### User Story

As a mobile Second Memory user, I want to connect Gmail and Google Calendar independently, sync each service, and disconnect one service without removing the other, so the mobile app matches the web experience.

### Why it matters

The mobile Integrations screen only supports Gmail. The web app supports Gmail and Google Calendar, with each service requesting only its own Google scopes.

Disconnect is the remaining mismatch. Today every Disconnect button removes the whole Google account connection and revokes its token. Users who granted Gmail and Calendar separately expect each Disconnect button to remove only that service.

### Use Cases

- **Case 1: Connect Gmail only**
  - _User action:_ Connects Gmail on the mobile Integrations screen.
  - _App response:_ Requests only Gmail scopes. Gmail can sync. Calendar is not connected.
- **Case 2: Connect Calendar only**
  - _User action:_ Connects Google Calendar.
  - _App response:_ Requests only Calendar scopes. Calendar can be configured and synced. Gmail is not connected.
- **Case 3: Both services on one Google account**
  - _User action:_ Connects Gmail, then connects Calendar and approves the same Google account.
  - _App response:_ One Google account connection holds both capabilities. Gmail and Calendar cards both work.
- **Case 4: Different Google accounts**
  - _User action:_ Connects Gmail to account A and Calendar to account B.
  - _App response:_ Two independent connections. Each card belongs to its account and service.
- **Case 5: Disconnect from a shared account**
  - _User action:_ Clicks **Disconnect** on the Calendar card of an account that also has Gmail.
  - _App response:_ Only Calendar is removed. The account, token, and Gmail stay active. Calendar settings are cleared. Existing memories remain.
- **Case 6: Disconnect the last service**
  - _User action:_ Clicks **Disconnect** on the only remaining service of a Google account.
  - _App response:_ Stops that service, revokes the Google token, and removes the connection. Existing memories remain.
- **Case 7: Mobile Calendar sync**
  - _User action:_ Connects Google Calendar on mobile, chooses calendars, and taps **Sync now**.
  - _App response:_ Uses the same owned-calendar picker, sync rules, notices, and results as web. Sync uses no credits.
- **Case 8: Expired grant**
  - _User action:_ Taps **Reconnect** on an account that needs authorization.
  - _App response:_ Requests all scopes stored for that Google account and restores the account for every granted service.

### Out of scope

- Connected apps in mobile Settings.
- A catalog or permission-selection redesign for future integrations.
- Choosing individual Google scopes inside one capability.
- True Google-side revocation of a single scope without disconnecting the account. Removing one capability stops app use. Google keeps the grant until the account is fully disconnected or the user changes access at Google.
- Background or automatic sync, Calendar writes, and shared calendars.

### Acceptance Criteria

- [ ] Mobile Integrations lists Gmail and Google Calendar connections using the same scope rules as web.
- [ ] Mobile starts Gmail and Calendar OAuth with the matching `integration` value. Each consent requests only that capability's scopes.
- [ ] Mobile supports Calendar connect, reconnect, owned-calendar selection, sync, notices, results, and **Open in Google Calendar**.
- [ ] Mobile does not show Connected apps.
- [ ] Disconnecting one integration on an account with another integration removes only the requested integration. The other service keeps working.
- [ ] Disconnecting the last integration revokes Google access and removes the connection.
- [ ] A service whose integration was removed returns `INTEGRATION_NOT_CONNECTED`, not `NEEDS_REAUTH`, from its sync routes.
- [ ] Disconnect confirmation names the service and account, states whether another service remains, and says memories are kept.
- [ ] Gmail on account A and Calendar on account B stay independent. Disconnect on one does not affect the other.
- [ ] Re-adding Calendar after disconnect does not re-capture unchanged events because event mappings are preserved.
- [ ] Returning to mobile after browser approval shows a service-specific notice for connect or reconnect.

## Design document

### Architecture

- **`services/integrations-service`:** Owns the per-service disconnect route, scope pruning, sync-lease guard, Calendar selection cleanup, and capability-specific sync errors.
- **`packages/shared-types`:** Owns the remove-integration response contract.
- **`packages/client-sdk`:** Adds the per-service disconnect client method.
- **`packages/ui`:** Adds `disconnectIntegration` to `useConnections`, with busy state per connection and integration.
- **`apps/web`:** Wires Gmail and Calendar card Disconnect buttons to the per-service method. Adds confirmation copy.
- **`apps/mobile`:** Adds Calendar UI and uses the same shared hook and per-service disconnect behavior. Adds service-specific browser-return notices.

### API specifications

All routes use the Firebase bearer token and ownership checks.

| Route                                                            | Behavior                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DELETE /v1/connections/:connectionId/integrations/:integration` | `integration` is `gmail` or `calendar`. Returns `{ connection }` with the remaining `ConnectionSummary`, or `{ connection: null }` when the last integration was removed. Invalid integration returns `400`. Unknown or unowned connection returns `404`. Removing an integration that is not currently granted is an idempotent no-op. Returns `409 SYNC_IN_PROGRESS` while a Gmail or Calendar sync holds the account's sync lease. |
| `DELETE /v1/connections/:connectionId`                           | Existing whole-account disconnect. Clears calendar selection, revokes Google access, deletes the connection and Google link. Returns `409 SYNC_IN_PROGRESS` while a sync holds the lease.                                                                                                                                                                                                                                             |
| Gmail and Calendar sync routes                                   | Return `409 INTEGRATION_NOT_CONNECTED` when the connection no longer grants that capability. Return `409 NEEDS_REAUTH` only when the capability is granted but the connection is inactive or the token is invalid.                                                                                                                                                                                                                    |

### Technical decisions

- **Capability scopes are separate.** Gmail requires `gmail.readonly`. Calendar requires both read-only Calendar scopes. Identity scopes (`openid`, `userinfo.email`) remain on every active connection.
- **Remaining scopes come from the catalog.** Removal recomputes scopes from remaining granted capabilities and identity scopes. It does not subtract raw scope strings. This protects scopes shared by future integrations.
- **Last capability revokes.** If no capability remains, the service revokes the refresh token and deletes the connection. Otherwise it updates only `scopes` and `updatedAt`.
- **Google permission caveat.** When another capability remains, the stored token is kept. The app no longer uses or accepts the removed capability. Google still lists the grant until the account is fully disconnected. Disconnect copy must not claim Google access was revoked in that case.
- **Disconnect uses sync leases.** The operation takes both the Gmail and Calendar sync leases before reading the connection. This prevents an in-flight sync or token refresh from restoring stale scopes. Leases are released in `finally`.
- **Calendar state cleanup.** Removing Calendar clears `CALSTATE#<sub>` and selected calendar records. Event mappings stay so later syncs do not recreate unchanged memories. Removing Gmail keeps processed-message records so messages are not charged or captured twice.
- **OAuth flow is unchanged.** Connect still requests one capability's scopes. Reconnect still requests every scope stored on the connection.
- **Clients patch from the response.** The per-service delete returns the remaining connection, so clients can update local state without a full reload.

### Verification and rollout

- Backend verification is complete. See task `010-1`.
- Shared hook, web, and mobile verification is listed under their tasks.
- Deploy order: shared types and client SDK, integrations service, web, then mobile. The new route is additive. Existing whole-account delete remains available.
- Manual matrix: Gmail-only account, Calendar-only account, both services on one account, Gmail on A plus Calendar on B, reconnect, per-service disconnect, last-service disconnect, and Calendar re-add.

## Tasks

### 010-1 — Integrations service per-service disconnect (done)

Implemented:

- `DELETE /v1/connections/:connectionId/integrations/:integration` in `connections.controller.ts`.
- `removeIntegration` in `connections.service.ts`: capability filtering, scope pruning, last-capability revoke and delete, Calendar selection cleanup, idempotent missing-integration behavior.
- Sync-lease guard for per-service and whole-account disconnect.
- `ConnectionsStore.updateConnectionScopes` for atomic scope and `updatedAt` updates.
- `CalendarSelectionStore.clearSelection`.
- Sync stores exported from `ConnectionsModule` and shared with Gmail and Calendar modules.
- `INTEGRATION_NOT_CONNECTED` handling in Gmail sync and Calendar access routes.
- `RemoveConnectionIntegrationResponse` in `packages/shared-types`.
- Unit tests and integrations-service README updates.

Verify:

```bash
pnpm build:packages
pnpm --filter @second-memory/integrations-service test
pnpm --filter @second-memory/integrations-service lint
pnpm --filter @second-memory/integrations-service build
```

### 010-2 — Client SDK and shared connections hook (done)

Implemented:

- `IntegrationsApiClient.removeConnectionIntegration(connectionId, integration)` calls the new route and returns `RemoveConnectionIntegrationResponse`.
- `RemoveConnectionIntegrationResponse` is exported from the client SDK.
- `useConnections.disconnectIntegration(connectionId, integration)` patches the remaining connection from the response. It removes the connection when the response is `null`.
- Busy state is tracked per connection and integration through `disconnecting` and `isDisconnecting(connectionId, integration)`.
- The existing account-level `disconnectConnection` method remains in the hook for the backend account-level API. No client screen calls it after tasks `010-3` and `010-5`.
- Client SDK tests cover both response shapes, path encoding, the unauthenticated case, and errors. Hook tests cover remaining and last-integration responses, per-integration busy state, and failures.

Verify:

```bash
pnpm build:packages
pnpm --filter @second-memory/client-sdk test
pnpm --filter @second-memory/ui test
pnpm --filter @second-memory/client-sdk lint
pnpm --filter @second-memory/ui lint
```

### 010-3 — Web per-service disconnect (done)

Implemented:

- Gmail and Calendar card **Disconnect** buttons open a confirmation dialog and call `disconnectIntegration(connectionId, 'gmail' | 'calendar')`.
- Confirmation text lives in the shared `disconnectIntegrationConfirmation` helper in `packages/ui` with unit tests.
- When another service remains, the confirmation names the service, account email, and remaining service, and says memories are kept.
- When the last service is removed, the confirmation states that Google access for the account will be revoked.
- The dialog disables its buttons while a disconnect is pending.
- The page subtitle and `apps/web/README.md` describe per-service disconnect and last-service revocation.
- Web specs cover confirmation copy, cancel, confirmation, pending state, and the last-service case.

Verify:

```bash
pnpm build:packages
pnpm --filter @second-memory/ui test
pnpm --filter @second-memory/web test
pnpm --filter @second-memory/web lint
pnpm --filter @second-memory/ui lint
```

### 010-4 — Mobile Google Calendar capability UI and browser-return notices (done)

Implemented:

- `IntegrationsScreen.tsx` uses one `useConnections` instance and filters Gmail and Calendar connections with `connectionsForIntegration`.
- Connect and reconnect pass `'gmail'` or `'calendar'` to `startConnection`.
- Added `CalendarSection`, `CalendarConnectionCard`, `CalendarPicker`, and `CalendarSyncResults` with loading, error, empty, retry, picker, sync, saved, notice, and results states.
- Shared status badges and notice tone styles live in `presentation.ts` and are used by Gmail and Calendar cards.
- Browser-return notices now track the pending integration and reconnect connection id. They show service-specific notices and detect adding Calendar to an existing Gmail account.
- Cancel or denial in the browser still produces no notice.

Verify:

```bash
pnpm build:packages
pnpm --filter @second-memory/ui test
pnpm --filter @second-memory/mobile lint
```

Manual device check remains for connect, choose, sync, and browser-return notices.

### 010-5 — Mobile per-service disconnect (done)

Implemented:

- Gmail and Calendar card **Disconnect** buttons call `disconnectIntegration` with the matching integration.
- Confirmation uses the shared `disconnectIntegrationConfirmation` helper and platform confirmation: `Alert` on native platforms and `confirm` on web.
- Busy state is tracked per connection and integration. Other actions are disabled while a disconnect is pending.
- Calendar cards now have a **Disconnect** button. The account-level disconnect is no longer called from mobile.
- Mobile button labels include the service and account email.
- The Integrations subtitle describes per-service disconnect and last-service revocation.

Verify:

```bash
pnpm build:packages
pnpm --filter @second-memory/ui test
pnpm --filter @second-memory/mobile lint
```

Manual device check remains for shared-account disconnect, last-service disconnect, and reconnect.

### 010-6 — Documentation and final verification (done)

Implemented:

- Updated `apps/mobile/README.md` with Gmail and Google Calendar support, per-service disconnect semantics, browser-return notices, and the current project structure.
- Updated the mobile client and Integrations environment descriptions in root `README.md`.
- Verified `apps/web/README.md` already describes per-service disconnect and last-service revocation.
- Automated verification passed: `pnpm build:packages`, `pnpm --filter @second-memory/ui test`, `pnpm --filter @second-memory/mobile lint`, and `pnpm check`. Modified README files pass Prettier.

Manual device check remains for the full matrix from the design section on web and mobile: Gmail-only account, Calendar-only account, both services on one account, Gmail on A plus Calendar on B, reconnect, per-service disconnect, last-service disconnect, and Calendar re-add.
