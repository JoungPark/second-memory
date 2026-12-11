# 001 — Limit AI use in the public demo

## Epic

### Summary

I would like visitors can try it. AI costs money, and lots of requests can add up. Daily credits give each visitor enough to try the main features while limiting how much AI they can use.

### Features

- Each account has two balances. Saving a note uses one **Note credit**. Sending an Ask message or saving a conversation summary uses one **Ask credit**.
- Each action uses one credit in total, including any AI work it needs.
- Both balances reset at midnight UTC. The daily amount for each balance can be changed without editing code.
- Web and mobile show how many Note and Ask credits visitors have left and when they reset, even when either balance is zero.
- When one Ask credit is left, the app reminds visitors that saving a summary also uses one Ask credit.
- If visitors don't have enough credits for an action, the app tells them why and when they can try again. They can still read their saved memories.

### Out-of-scope

- A shared limit on AI use or spending for the whole demo.
- Limits on the size of each request or reply.
- Client IDs for retrying note saves or Ask messages after a lost response.

### Acceptance Criteria

- With the default credits, a visitor can save a few notes, ask follow-up questions, and save a conversation summary.
- If either balance is zero, a visitor can still use actions covered by the other balance. The app shows both balances and the next reset time.
- If the relevant balance has too few credits, the app stops the action before it calls a paid service. Each account uses only its own credits.
- If two actions try to spend the same last credit at the same time, only one goes through.
- A failed action returns its credit to the same balance. Repeating an internal charge or refund call applies the change only once.
- Both balances reset to their configured amounts at midnight UTC.

## Design document

### Architecture and diagrams

- Web and mobile read the two balances from User Service.
- User Service owns daily balances and the audit records. Deploy a public Web Function with the same build, table, and settings as the internal function. Export `PublicUserServiceUrl`.
- Memory and Ask charge credits over the existing IAM-only endpoint. Memory owns saved notes and summaries. Ask owns session turns and reply details.

```mermaid
sequenceDiagram
    participant App as Web or mobile
    participant Backend as Memory or Ask
    participant User as User Service
    App->>User: GET /v1/credits
    User-->>App: Note credits, Ask credits, reset time
    App->>Backend: Save a note, send an Ask message, or save a summary
    Backend->>User: Charge one credit with a new charge ID
    alt Credit charged
        Backend->>Backend: Run the action and save the result
        opt Confirmed failure
            Backend->>User: Refund the credit
        end
        Backend-->>App: Return result or error
    else Balance is empty
        Backend-->>App: 429 with both balances and reset time
    end
```

### Database design

Use two item types in the existing DynamoDB `UserData` table. The primary key identifies one daily balance per account and day, and one audit row per account and charge ID. Both items carry `tenantId` for account checks. The primary key supports all credit lookups.

| Partition key | Sort key                                             | Example fields after an Ask charge                                                           |
| ------------- | ---------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `USER#u123`   | `CREDIT_DAY#2026-12-09`                              | `tenantId: t456`, `noteRemaining: 7`, `askRemaining: 1`                                      |
| `USER#u123`   | `CREDIT_CHARGE#3533a1f3-bf50-4d65-8bdc-ea56146fc961` | `tenantId: t456`, `kind: ask_message`, `creditDay: 2026-12-09`, `netCredits: 1`, `chargedAt` |

- Read the row for today's UTC date. Use the configured amounts before the first charge creates the row. This initializes new and existing accounts without a migration or backfill.
- Proposed settings are `NOTE_DAILY_CREDIT_LIMIT=10` and `ASK_DAILY_CREDIT_LIMIT=6`. A changed default applies when the next daily row is created.
- In the example, the charge changes `askRemaining` from **2 to 1** and writes the audit row in one transaction. The transaction requires a positive balance and a new charge ID.
- A refund finds the charge by ID, records `refundedAt`, and sets `netCredits` to `0`. The same transaction credits the original UTC day and balance.

### API specifications

#### Common rules

- Public User Service requests use `Authorization: Bearer <Firebase ID token>`. User Service resolves the account from the token.
- Internal requests use IAM signing in AWS. Send `x-tenant-id` and `x-user-id` from the verified request context. Scope all reads and writes to that account.
- Internal endpoints return `400` for invalid input, `403` for denied IAM access or an invalid account context, and `503` when storage is unavailable. Expected credit outcomes use `200` with an `outcome` field.
- Balances are non-negative integers. `resetsAt` is the next midnight UTC in ISO 8601 format.

#### GET /v1/credits

- **Owner** — Public User Service
- **Caller** — Web or mobile, on sign-in, app focus, after a charge or refund, or at reset.

**Request** — Firebase bearer token. No body or query parameters.

**Response** — `200` with `Cache-Control: no-store`.

```json
{
  "noteRemaining": 7,
  "askRemaining": 2,
  "resetsAt": "2026-12-10T00:00:00.000Z"
}
```

- Read the account's current UTC day. Use the configured defaults if the day's row is missing.
- Return `401` for a missing or invalid token. Return `503` if the account or balance cannot be read.

#### POST /internal/v1/credits/charge

- **Owner** — Internal User Service
- **Caller** — Memory or Ask, before the first paid call for an action.

**Request**

```json
{
  "chargeId": "3533a1f3-bf50-4d65-8bdc-ea56146fc961",
  "kind": "ask_message"
}
```

- `chargeId` is a UUID generated in Memory or Ask for this credit charge. Use it again if the service retries the internal call.
- `kind` is `capture`, `ask_message`, or `ask_summary`. Capture uses one Note credit. Both Ask actions use one Ask credit.

**Response** — `200` for these outcomes.

| `outcome`              | Other fields                                | Caller behavior                                                    |
| ---------------------- | ------------------------------------------- | ------------------------------------------------------------------ |
| `charged`              | `noteRemaining`, `askRemaining`, `resetsAt` | The credit is charged. Start paid work.                            |
| `insufficient_credits` | `noteRemaining`, `askRemaining`, `resetsAt` | Return `429` before paid work.                                     |
| `already_refunded`     | None                                        | This charge was refunded. Stop before paid work.                   |
| `charge_conflict`      | None                                        | This ID belongs to a different action kind. Stop before paid work. |

User Service checks the audit row before the daily balance. A repeated charge with an existing debit returns `charged` and the current balances. A refunded charge ID stays closed.

#### POST /internal/v1/credits/refund

- **Owner** — Internal User Service
- **Caller** — Memory or Ask, after confirming a charged action failed without saving a result.

**Request** — `{ "chargeId": "3533a1f3-bf50-4d65-8bdc-ea56146fc961" }`

**Response** — `200` with one `outcome`.

| `outcome`          | Meaning                                                                |
| ------------------ | ---------------------------------------------------------------------- |
| `refunded`         | One credit was returned to the day and balance recorded on the charge. |
| `already_refunded` | The credit was already returned.                                       |
| `not_found`        | The account has no matching charge.                                    |

Only the first matching refund changes the balance.

#### POST /internal/v1/memories/summary-by-session

- **Owner** — Internal Memory Service
- **Caller** — Ask, when a summary save is pending or the session has closed.

**Request** — `{ "sessionId": "<UUID>" }`

**Response** — `200`.

```json
{
  "summary": {
    "summaryId": "c8094a3a-43b4-42be-ae1a-1c3b6bf2bae7",
    "summaryText": "Summary of the conversation.",
    "references": []
  }
}
```

Find a `conversation_summary` with the supplied session ID as its idempotency key. Match both account IDs. Return `{ "summary": null }` if the account has no matching summary.

#### Changes to existing app APIs

- Capture, Ask message, and summary save return `429` with the following body when the required balance is empty.

```json
{
  "code": "INSUFFICIENT_CREDITS",
  "creditType": "ask",
  "noteRemaining": 7,
  "askRemaining": 0,
  "resetsAt": "2026-12-10T00:00:00.000Z"
}
```

- `creditType` is `note` or `ask`. Use the response to update both balances and tell the visitor when they can try again.
- Return `503` if the credit check is unavailable.

### Technical decisions

- **Commit before AI work.** A successful action makes one internal credit call. Call `refund` only for a confirmed failure. This keeps the successful path short and stops two requests from using the last credit.
- **Give each charge one ID.** Memory or Ask generates a `chargeId` for each incoming action that needs a debit. Reuse it only for the internal charge and refund calls for that debit.
- **Charge each new note or Ask message.** After a confirmed failure and refund, a new submission gets a new `chargeId`. If a successful response is lost, resending the same text can create a second save and charge.
- **Reuse the charge for a pending summary.** Keep its charge ID in the Ask session. On retry, check for a summary saved under that session ID. If the summary is still pending, reuse its debit or obtain a new one once the previous debit has been refunded.
- **Refund confirmed failures.** Use the same `chargeId`. Keep the debit while it is unclear whether the result was saved.

### Verification and rollout

- **Verify** — Run the checks under each task. Build shared packages, run `pnpm check`, and verify all three paid actions before sharing the demo.
- **Deploy** — User Service → Memory and Ask → web and mobile. Update the affected READMEs and `.env.example` files.
- **Monitor** — Watch endpoint 5xx and throttling alarms. Check service logs for failed charge and refund calls.
- **Roll back** — Restore compatible app and backend releases. Keep the credit records. If enforcement is rolled back, pause the public demo until it is restored. [AWS rollback steps](../../infra/aws/README.md#roll-back-a-revision-or-rotate-credentials)

## Tasks

### 001-1

**Build User Service balances and credit APIs**

- Add the daily balance and audit items. Implement the balance, charge, and refund routes from the [API specifications](#api-specifications).
- Add the public User Service Web Function. Verify Firebase tokens there, allow configured web origins, and use the signed client for internal calls. Put API contracts in `packages/shared-types`.
- **Verify** — Check account isolation, `401` for invalid tokens, and `404` for internal routes on the public endpoint. Use DynamoDB Local to check the last-credit race, duplicate refunds, and refunds after midnight.

### 001-2

**Charge credits in Memory and Ask**

- Depends on 001-1. Verify the caller through `POST /internal/v1/auth/resolve` and check ownership before charging.

| App request             | Backend method                 | Charge point                                                                                                           |
| ----------------------- | ------------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| `POST /v1/memories`     | `MemoriesService.createMemory` | Note credit after entry lookup, before `create`                                                                        |
| `POST /v1/ask/messages` | `AskService.sendMessage`       | Ask credit before opening a new session. For an existing session, charge inside `withSession` before `searchMemories`. |
| `POST /v1/ask/end`      | `AskService.endSession`        | Ask credit inside `withSession`, after the empty-session check and before summary work                                 |

- Generate `chargeId` in the backend before the charge. Pass it to `refund` if the action fails. The existing app requests carry no new credit fields.
- Replay notes by entry key. Add the internal Memory summary lookup to replay summaries by session ID and owner, even after the session closes.
- Map credit errors to the existing app routes using the API specifications.
- **Verify** — Check zero credits, one internal credit call on success, and a refund on confirmed failure. Retry the internal calls with the same charge ID and verify that each balance change applies once. Confirm Ask's internal Memory calls use the original charge.

### 001-3

**Show credits on web and mobile**

- Depends on 001-1 and 001-2. Add `UserApiClient.getCredits()` with Firebase auth. Share balance fetching in `packages/ui`. Set `NEXT_PUBLIC_USER_API_URL` on web and `EXPO_PUBLIC_USER_API_URL` on mobile.
- Show both balances and the reset time in the signed-in header. Refresh at the times listed in the balance API spec. Clear both balances on account change.
- At one Ask credit, show **Saving a summary also uses 1 Ask credit**. On a typed `INSUFFICIENT_CREDITS` error, show the balances and reset time. Keep the draft or chat open.
- **Verify** — Use the same account on both apps. Check zero credits, the last-Ask-credit message, refunds, and the midnight reset.
