# 001 — Limit AI use in the public demo

## Summary

I would like visitors can try it. AI costs money, and lots of requests can add up. Daily credits give each visitor enough to try the main features while limiting how much AI they can use.

## Features

- Each account has two balances. Saving a note uses one **Note credit**. Sending an Ask message or saving a conversation summary uses one **Ask credit**.
- Each action uses one credit in total, including any AI work it needs.
- Both balances reset at midnight UTC. The daily amount for each balance can be changed without editing code.
- Web and mobile show how many Note and Ask credits visitors have left and when they reset, even when either balance is zero.
- When one Ask credit is left, the app reminds visitors that saving a summary also uses one Ask credit.
- If visitors don't have enough credits for an action, the app tells them why and when they can try again. They can still read their saved memories.

### Out-of-scope

- A shared limit on AI use or spending for the whole demo.
- Limits on the size of each request or reply.

## Acceptance Criteria

- With the default credits, a visitor can save a few notes, ask follow-up questions, and save a conversation summary.
- If either balance is zero, a visitor can still use actions covered by the other balance. The app shows both balances and the next reset time.
- If the relevant balance has too few credits, the app stops the action before it calls a paid service. Each account uses only its own credits.
- If two actions try to spend the same last credit at the same time, only one goes through.
- A failed action returns its credit to the same balance. Retrying a completed action uses no extra credit.
- Both balances reset to their configured amounts at midnight UTC.
