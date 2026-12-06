# Chat sprint

Bring the installed **Nizek Staging** app from its current chat to the feel of WhatsApp and Telegram: speed, clarity, polish, and behavior that does not break. The work arrives as outcomes. Each outcome is one slice.

This is the staging app (`com.nizek.chat.staging`) talking to `https://nizek-staging.up.railway.app`. The same `src/` is the iOS app and the Android app. It is not a new app and not the production bundle.

iOS is what we run today: Nizek Staging on Aziz’s iPhone. Android is the same screens. This Mac has `adb` and Java 21, and does not have Android Studio, an SDK, or an `android/` project. The first Android install is `npm run android:staging` after Studio and a device exist. That command generates `android/` only.

## What already exists

| Area | Code |
|---|---|
| Inbox (search, filters, rows) | `src/features/inbox/`, `src/app/(app)/(tabs)/index.tsx` |
| Thread, bubbles, reply, actions | `src/features/thread/`, `src/app/(app)/chat/[threadId].tsx` |
| Composer | `src/features/thread/Composer.tsx` |
| Voice | `src/features/voice/` |
| Push | `src/features/push/` |
| Live updates | `src/realtime/centrifugo.tsx` |
| API and types | `src/lib/api.ts`, `src/lib/types.ts` |
| Visual tokens | `src/theme/` |

Server routes, auth, and the database live in `Nizek-project`. Feature branches and pull requests target `staging`. Production is a later `staging` → `main` pull request.

## How a slice runs

1. The outcome is the scope. Name the screen and the current behavior before changing it.
2. Prefer the files above. Screens in `src/app/` stay thin.
3. A behavior the API does not support gets a small panel change, then the app. Do not invent a client-only version of server state.
4. Performance is part of the slice: virtualized lists, no full-list re-render for one message, optimistic send with a visible failure.
5. Check it on the phone with Metro (`npm run start:staging`). Rebuild with `APP_VARIANT=staging npx expo run:ios --port 8082 --device 00008110-00126C812188401E` only when native code changes. Never `npm run ios:staging`.
6. On iOS, use system Liquid Glass where that control already is glass. Do not paint a solid bar or a fake blur over it. Android keeps the platform control. Content behind the glass stays black.
7. The brand is blue. Actions, badges, outgoing bubbles, and positive states come from `src/theme/colors.ts`. Do not introduce green.

## Later

Work we already described and chose to do after the open chat feels right. The peek should reuse that screen, not grow a second set of bubbles.

- **Peek, after the thread.** Press-and-hold already opens a card and does not mark the chat read. Restyle it once `MessageBubble`, voice, and the "N unread messages" line in the thread are the ones we want to keep. No dropdown.
  - Top bar is neutral. The chat name is white and centered.
  - Everything already read: the card opens on the latest messages, the same way the first WhatsApp shot sits at the bottom.
  - Something unread: the "N unread messages" line sits in the middle of the card, so the last thing you saw is above it and what you have not opened is below.
- **Row slide.** When a new message arrives, that chat moves to the top of the list. Do this only after rows are a fixed height, and only for that one move. Not on filter changes or pull-to-refresh.

## Out of this sprint until asked

EAS/TestFlight, local Google OAuth, and push-credential setup. They do not block chat slices on the iPhone that is already installed. Android verification starts when the SDK and a device are here. Slices are still written for both platforms.
