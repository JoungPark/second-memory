# 006 — Google Calendar sync: manually import selected calendars

## Epic

### User Story

As a Second Memory user, I want to connect my Google Calendar, choose calendars, and manually import their events, so meetings, plans, and past commitments become searchable memories.

### Why it matters

Calendar events hold plans and history that users rarely capture by hand. Importing them lets Search and Ask use that context without extra writing.

The user selects calendars and triggers sync. Only calendars with owner access are available. Sync is read-only, manual, and free of summarization charges.

### Use Cases

- **Case 1: Connect Google Calendar**
  - _User action:_ Opens **Integrations** and clicks **Connect Google Calendar**.
  - _App response:_ Requests read-only Calendar access. If the chosen Google account is already linked for Gmail, Calendar access is added without removing Gmail. A calendar-only connection is also allowed.
- **Case 2: Choose calendars**
  - _User action:_ Opens the calendar picker for an active Calendar connection.
  - _App response:_ Lists calendars with owner access only, including hidden owned calendars. Shared read-only and writer calendars are not listed. The primary calendar is selected initially. The user saves a selection.
- **Case 3: Manual sync**
  - _User action:_ Clicks **Sync now**.
  - _App response:_ Scans each selected calendar and creates, updates, or removes event memories. New and changed events are embedded; unchanged events are skipped. No summarization runs and no credits are charged.
- **Case 4: Repeat sync**
  - _User action:_ Clicks **Sync now** again without calendar changes.
  - _App response:_ Creates no memories, makes no memory writes, and embeds nothing.
- **Case 5: Large sync**
  - _User action:_ Sync has more changes than one run can process.
  - _App response:_ Processes a bounded batch and reports the remaining work for each calendar. Clicking **Sync now** again continues the work.
- **Case 6: Deselect a calendar or disconnect**
  - _User action:_ Removes a calendar from the selection, or disconnects the Google connection.
  - _App response:_ Stops syncing that calendar or connection. Existing memories remain, including future events. Disconnecting affects every integration on that Google account.
- **Case 7: Reconnect an expired grant**
  - _User action:_ Clicks **Reconnect** on a connection that needs authorization.
  - _App response:_ Requests all scopes previously granted on that connection. Reconnecting preserves Gmail and Calendar access, selections, sync records, and memories.
- **Case 8: User deleted a memory**
  - _User action:_ Deletes an imported calendar memory in Second Memory, then syncs again.
  - _App response:_ Does not recreate that memory.

### Out of scope

- Automatic or background sync, scheduling, push notifications, and incremental sync tokens.
- Two-way sync or any write to Google Calendar.
- Importing shared calendars, meaning calendars shared with the user as reader or writer.
- Event types other than regular events: birthdays, focus time, out-of-hours, working location, and events from Gmail.
- Removing future events when a calendar is deselected or disconnected.
- Disconnecting Gmail and Calendar separately on one Google connection.
- Summarizing events, charging credits, and capturing attachments.
- Mobile linking UI.

### Acceptance Criteria

- [ ] Users can connect Google Calendar from **Integrations**. Adding Calendar to a Gmail-linked account keeps Gmail working, and a failed or declined Calendar grant leaves the existing connection unchanged.
- [ ] The picker lists only calendars where the user has `owner` access, includes hidden calendars, preselects the primary calendar, and persists the selection.
- [ ] Deselecting a calendar or disconnecting a connection stops sync for it and keeps all existing memories.
- [ ] **Sync now** fully scans the configured window for each selected calendar. It creates memories for new events, updates changed events, and removes memories for events no longer present while connected.
- [ ] Events are formatted deterministically without a summarization call or credit charge. All-day events, multi-day events, recurring instances, exceptions, and time zones are handled.
- [ ] Cancelled events and events the user declined are skipped. Events outside the window are ignored.
- [ ] A sync with no changes creates no memories and makes no embedding calls. Only new or changed events are embedded.
- [ ] Sync runs in bounded batches, reports remaining work, resumes on the next manual sync, and prevents overlapping syncs on the same Google account. One failed calendar does not fail the others.
- [ ] Calendar memories use the `calendar_event` entry type, link to the event, appear in Search and Ask, and display cleanly in web and mobile.
- [ ] Calendar memories deleted by the user are not recreated by later syncs.

## Design document

### Architecture

- **`services/integrations-service`:** Owns Calendar OAuth scopes, the Calendar API client, the picker, selection state, sync orchestration, and event-to-memory records. Reuses Google token refresh and internal Memory calls.
- **`services/memory-service`:** Accepts `calendar_event` internal memories and adds internal update and delete operations. Updates replace the content and embedding before saving.
- **`packages/shared-types` and `packages/client-sdk`:** Add Calendar contracts and client methods.
- **`packages/ui` and `apps/web`:** Add a Calendar section, picker, sync results, and entry type labels. `apps/mobile` only updates the `calendar_event` label.
- **AWS:** No new service or table. Add Calendar sync configuration to the existing integrations stack.

Flow: the user saves a selection, then clicks **Sync now**. Integrations refreshes the access token, lists events in the window for each selected calendar, compares them with stored event records, and applies a bounded batch of Memory creates, updates, and deletes.

### Google authorization

- Add an optional `integration: "gmail" | "calendar"` to `POST /v1/connections/google/start`. Default is `"gmail"` for existing clients.
- Capability scopes:
  - Gmail: `https://www.googleapis.com/auth/gmail.readonly`.
  - Calendar: `https://www.googleapis.com/auth/calendar.calendarlist.readonly` and `https://www.googleapis.com/auth/calendar.events.owned.readonly`.
- For a link request, request the capability scopes. For reconnect, request every scope already stored on the connection. Store the requested scopes and integration in the OAuth state.
- On callback, identify or load the target connection. Require the grant to contain the requested scopes plus any scopes already granted on that connection. Only then save the union of granted scopes and replace the refresh token. A missing scope redirects with `missing_scope` and leaves the existing connection untouched.
- Keep `include_granted_scopes=true`. Redirect results include the integration so the UI can say whether Gmail or Calendar was connected.
- UI capability checks use `connection.scopes`. Gmail and Calendar sections show only connections with their required scopes. Disconnect still removes the whole Google connection and revokes its token.

### Data design

No Prisma migration is needed. `entries.entry_type` is a string.

DynamoDB `IntegrationData` records are partitioned by user and keyed by Google account `sub`, like Gmail records. This keeps state isolated per user and preserved across reconnect after disconnect.

| Record                                         | Fields and purpose                                                                                                                                              |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `CALSTATE#<sub>`                               | `selectionInitialized`, `updatedAt`. Distinguishes “never initialized” from “user deselected every calendar.”                                                   |
| `CAL#<sub>#<calendarKey>`                      | Selected calendar: `calendarId`, `summary`, `timeZone`, `primary`, `updatedAt`. Presence means selected.                                                        |
| `CALE#<sub>#<calendarKey>#<eventKey>`          | Event mapping: `calendarId`, `eventKey`, `memoryId`, `contentHash`, `startAt`, `endAt`, `status` (`synced` or `suppressed`), `title`, `sourceUrl`, `updatedAt`. |
| `SYNC#calendar#<sub>`                          | Manual sync lease: `leaseId`, `expiresAt`.                                                                                                                      |
| `USER#<userId>` / `ITEM#gmail#...`, `SYNC#...` | Existing Gmail records remain unchanged.                                                                                                                        |

- `calendarKey` encodes or hashes `calendarId` for use in sort keys. The raw ID is stored as an attribute.
- `eventKey` is derived from `event.id` for single events, and from `recurringEventId` plus `originalStartTime` for recurring instances. It remains stable when an instance moves.
- Deselecting deletes only the selected-calendar record. Sync records remain for re-selection. Disconnect keeps selections, sync records, and memories.
- Memory idempotency key: `calendar:` plus a SHA-256 digest of the Google account, calendar ID, and event key. The digest fits the 128-character limit.
- `sourceReferences` contains the event `htmlLink`. `occurredAt` is the event start instant.
- Memory Service accepts `calendar_event` on internal create, update, list, and search filters. Public create remains limited to `note` and `self_talk`.

### API specifications

All public routes use the Firebase bearer token and ownership checks.

| Route                                                       | Request and behavior                                                                                                                                                                                                                                                                                   |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /v1/integrations/calendar/calendars?connectionId=<id>` | Returns `{ connectionId, calendars: [{ id, summary, timeZone, primary, selected }] }`. Fetches the live list with hidden calendars included, then keeps only `accessRole: "owner"`. If selection was never initialized, selects the primary calendar. Requires active connection with Calendar scopes. |
| `PUT /v1/integrations/calendar/selection`                   | Body `{ connectionId, calendarIds: string[] }`. Validates IDs against the live list of owner-access calendars, replaces the selection, and marks selection initialized. Returns the updated calendar list. Deselected calendars stop syncing.                                                          |
| `POST /v1/integrations/calendar/sync`                       | Body `{ connectionId }`. Runs a bounded sync across selected calendars and returns per-calendar results (below). Empty selection returns no calendar results.                                                                                                                                          |
| `PUT /internal/v1/memories/:memoryId`                       | Body `{ content, occurredAt?, sourceReferences? }`. Scoped update. Re-embeds before saving. Returns `{ id }`. `404` when unknown or not owned by the request context. Entry type and idempotency key do not change.                                                                                    |
| `DELETE /internal/v1/memories/:memoryId`                    | Scoped delete with embedding cascade. Returns `204` when deleted and `404` when absent.                                                                                                                                                                                                                |

`POST /v1/integrations/calendar/sync` returns `200`:

```json
{
  "connectionId": "uuid",
  "calendars": [
    {
      "calendarId": "user@example.com",
      "summary": "user@example.com",
      "status": "completed",
      "created": 2,
      "updated": 1,
      "removed": 1,
      "unchanged": 14,
      "remaining": 0,
      "captured": [
        {
          "memoryId": "uuid",
          "title": "Project review",
          "startAt": "2026-12-29T10:00:00.000Z",
          "preview": "Short excerpt",
          "sourceUrl": "https://www.google.com/calendar/event?eid=..."
        }
      ]
    }
  ]
}
```

- Calendar `status` values: `completed`, `remaining`, `failed`. `captured` lists newly created memories only.
- `remaining` counts unprocessed creates, updates, and deletes.
- Connection-level errors: `400` invalid input, `409` `NEEDS_REAUTH`, `409` `SYNC_IN_PROGRESS`, `503` when Google or Memory is unavailable before any calendar can run. A calendar that fails during listing is reported as `failed` while other calendars continue.

### Sync behavior

- **Selection setup:** On first calendar list or sync for a connection, initialize selection to the primary calendar. Persist that initialization even when the user later saves an empty selection.
- **Window:** Each full scan covers the configured window, default past 90 days and future 180 days. `timeMin` and `timeMax` are sent to Google with `singleEvents=true`, `eventTypes=default`, and `orderBy=startTime`. Pagination follows `nextPageToken`; no sync token is stored.
- **Comparison:** Active events in the window are compared with stored mappings for the same calendar whose start and end overlap the window. New events are created, changed events updated, and previously present events no longer returned are removed. Events that have aged out of the window are no longer compared and remain as memories.
- **Filters:** Skip cancelled events and events where the user’s attendee entry has `responseStatus: "declined"`. Events with no usable start or end are skipped.
- **Deterministic content:** Render the title, local start and end in the event or calendar time zone, location, organizer, capped attendees, and capped description. Use dates only for all-day events and show inclusive dates for multi-day events. Output must not depend on the server’s local time zone and must fit the 10,000-character memory limit.
- **Embedding and cost:** A new memory is created through internal Memory, and a changed event updates its memory, both of which embed the text. Unchanged events cause no Memory call. Deletes cause no embedding. The sync never calls the credits client or the summarization provider.
- **Content hash:** Hash rendered content, `occurredAt`, and source link. Skip events whose hash matches the stored `synced` mapping.
- **Bounded work:** Process at most a configured number of creates, updates, and deletes per request across all selected calendars, default 25. Each completed item saves its mapping immediately. Re-scanning on the next sync recomputes remaining work, so no queue is needed.
- **User deletions:** If updating a `synced` memory returns `404`, mark the mapping `suppressed` and skip the event on later syncs. Suppressed events are never recreated, even after the event changes. Deleting their mapping during calendar removal needs no Memory call.
- **Failures and concurrency:** Use a per-Google-account lease like Gmail sync. A transient Memory failure stops applying further work but keeps completed items. A Google error for one calendar marks only that calendar `failed`. Expired or revoked access marks the connection `needs_reauth`.
- **Configuration:** Add `CALENDAR_SYNC_PAST_DAYS` (default `90`), `CALENDAR_SYNC_FUTURE_DAYS` (default `180`), and `CALENDAR_SYNC_BATCH_LIMIT` (default `25`) to integrations config, `.env.example`, and the stack environment.

### Verification and rollout

- **Unit coverage:** Scope union and failed-scope preservation; calendar-only and Gmail-only connections; reconnect retaining both capabilities; owner-access filtering and hidden calendars; primary seeding and empty selection; timed, all-day, multi-day, recurring, moved, and declined events; deterministic output across time zones and DST; create/update/no-op/remove; aged-out retention; batch continuation; lease conflicts; partial calendar failure; suppressed memories; scoped Memory updates and deletes with cascade.
- **Manual check:** Connect Calendar on a Gmail-linked account and confirm Gmail still syncs. Connect a calendar-only account. Confirm shared calendars are absent and the primary calendar is preselected. Sync known events and verify content, links, and credit balances unchanged. Edit, move, cancel, and decline an event, then sync again. Delete an imported memory and confirm sync does not restore it. Deselect and disconnect, and confirm memories remain. Revoke access and reconnect.
- **Rollout order:** Shared packages and SDK, Memory Service, Integrations Service with stack environment, then web. Enable the Google Calendar API and add the two scopes to the OAuth consent configuration.
- **Rollback:** Hide Calendar controls in the web app. Memory and integration changes are additive and can remain deployed. Existing Gmail behavior stays unchanged when `integration` is omitted.
- **Operations and docs:** Reuse existing alarms. Log sync counts and error codes only; never log event titles, descriptions, attendees, or tokens. Update the root, integrations, memory, and web READMEs plus the AWS architecture doc.

## Tasks

### 006-1 Add `calendar_event` and Memory update/delete support

- [x] Extend shared types and Memory validators with `calendar_event` for internal create, update, list, and search filters. Keep public create limited to `note` and `self_talk`.
- [x] Add scoped internal update and delete routes. Updates re-embed before saving. Deletes cascade to embeddings.
- [x] Verify with tests for validators, tenant isolation, re-embedding, and cascade deletion.

### 006-2 Extend Google OAuth for Calendar

- [x] Add the optional `integration` field to Google connection starts, capability scopes, requested scopes in OAuth state, and integration in redirect results.
- [x] Require requested and existing scopes on callback before replacing a refresh token. Leave an existing connection unchanged when a scope is missing.
- [x] Verify Gmail-only, Calendar-only, adding Calendar to Gmail, adding Gmail to Calendar, and reconnecting a connection with both scopes.

### 006-3 Add the Calendar API client and selection storage

- [x] Add Calendar API methods for listing calendars and paginated events in the sync window.
- [x] Keep only owner-access calendars and include hidden owned calendars.
- [x] Add DynamoDB records for selection initialization and selected calendars, keyed by Google account.
- [x] Verify shared read/write calendars are excluded, primary seeding works, empty selection stays empty, and pagination and time windows are handled.

### 006-4 Add deterministic event formatting

- [x] Build the memory text and stable event identity. Cover timed, all-day, multi-day, recurring, and moved events. Skip cancelled and declined events.
- [x] Add the content hash over rendered content, start time, and source link.
- [x] Verify output is fixed across server time zones and DST, recurring instances keep their identity, caps are enforced, and unchanged events keep the same hash.

### 006-5 Add picker and selection APIs

- [ ] Add `GET /v1/integrations/calendar/calendars` and `PUT /v1/integrations/calendar/selection`, shared contracts, and client SDK methods.
- [ ] Validate selected IDs against live owner-access calendars and persist selection changes.
- [ ] Verify ownership checks, rejection of unknown or shared calendar IDs, primary preselection, and an empty saved selection.

### 006-6 Implement manual Calendar sync

- [ ] Add event mapping and lease records, the sync endpoint, diffing, and bounded batch processing with remaining-work reporting.
- [ ] Handle creates, updates, no-op events, removals, aged-out events, per-calendar failures, and Memory `404` as a user-deleted memory.
- [ ] Add internal Memory update and delete client methods, Calendar configuration, and stack environment settings.
- [ ] Verify repeated syncs do not duplicate or re-embed unchanged events, remaining work resumes, no credit calls occur, and user-deleted memories stay suppressed.

### 006-7 Build the Calendar UI

- [ ] Add a Calendar section filtered by connection scopes with connect, reconnect, and disconnect actions.
- [ ] Add the calendar picker, selection saving, **Sync now**, per-calendar results, remaining-work guidance, and links to new memories.
- [ ] Update callback notices for Calendar results and clarify that disconnect affects the whole Google account.
- [ ] Verify UI tests for notices, selection, disabled states, sync results, and reconnect.

### 006-8 Show calendar memories across clients

- [ ] Add the **Calendar event** label and entry rendering in web and mobile, including Search, Recent, and Ask.
- [ ] Verify `calendar_event` renders correctly and can be found and used in Ask like other entries.

### 006-9 Verify, document, and prepare rollout

- [ ] Run unit tests, the manual Google Calendar checklist, `pnpm check`, `pnpm build`, and `pnpm format:check`.
- [ ] Update affected READMEs and the AWS architecture doc with the shipped behavior and Google Cloud scope setup.
- [ ] Document deployment order and rollback, and confirm logs contain no event content, attendee details, or tokens.
