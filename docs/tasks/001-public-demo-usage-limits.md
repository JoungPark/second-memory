# 001 — Limit AI use in the public demo

## Summary

I would like visitors can try it. AI costs money, and lots of requests can add up. Daily credits give each visitor enough to try the main features while limiting how much AI they can use.

## Features

- Each account's credits reset every day to the configured default amount.
- Saving notes, sending messages in Ask, and saving conversation summaries all use credits from the same balance.
- The app shows how many credits visitors have left and when they reset. For example, `7 credits left · Resets in 3 hours`.
- If visitors don't have enough credits for an action, the app tells them why and when they can try again. They can still read their saved memories.

### Out-of-scope

- A shared limit on AI use or spending for the whole demo.
- Limits on the size of each request or reply.

## Acceptance Criteria

- With the default number of credits, a visitor can save a few notes, ask follow-up questions, and save a conversation summary.
- The app shows the credits left and the next reset time, even when there are 0 credits left.
- If an account doesn't have enough credits, the app stops the action before it calls a paid service. Each account uses only its own credits.
- If an account has 1 credit left and starts two actions that each cost 1 credit at the same time, only one goes through.
- If the app already finished an action and used credits, trying the same request again uses no extra credits.
- The default number of daily credits can be changed without editing the code.
