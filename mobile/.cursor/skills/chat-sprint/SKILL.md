---
name: chat-sprint
description: Turns a described chat outcome into one implemented slice of the Nizek mobile app (inbox, thread, composer, media, voice, push, performance, UX). Use when the user describes how chat should look, feel, or behave, or mentions WhatsApp, Telegram, polish, robustness, the inbox, a thread, or the composer.
---

# Chat sprint slice

Read [docs/chat-sprint.md](../../../docs/chat-sprint.md) before editing. The outcome the user just stated is the whole slice.

## Steps

1. Restate the outcome in one sentence and name the screen it lands on (inbox, thread, composer, or system).
2. Read the current feature code before writing. Inbox is `src/features/inbox/`. Thread is `src/features/thread/` plus `src/app/(app)/chat/[threadId].tsx`. Voice is `src/features/voice/`. Push is `src/features/push/`. Data is `src/lib/api.ts`, `src/lib/types.ts`, `src/realtime/centrifugo.tsx`.
3. If the server cannot do it yet, say so and make the smallest panel change in `Nizek-project` on a branch off `staging`. Do not fake the behavior only on the client.
4. Implement only that outcome. Leave neighboring chat behaviors alone.
5. Run `npx expo lint` and `npx tsc --noEmit` in this repo. For a panel change, run that repo’s typecheck and the unit test you touched.
6. Verify on the running Nizek Staging app (Metro on 8082). Reload JS for JavaScript. Rebuild only when a native module changed, using the command in the chat-sprint rule, never `npm run ios:staging`.

## Done

Report what the user can now do on the phone, which files changed, and anything that still depends on a panel deploy to staging.
