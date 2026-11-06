# Nizek Mobile

The Nizek chat system on a phone, with the look and feel of WhatsApp for iOS (dark mode only).
Built with Expo (React Native) and Expo Router. It talks to the same server as the web panel
(`system/nizek-project`), so the people, chats and messages are the same everywhere.

## What it does

- **Sign in with Google only.** The account must already exist in the Nizek panel. Anyone else
  is refused by the server with a clear message.
- **Chats tab** – every project, direct, client and announcements chat, newest first, with the
  last message, time, green unread badge, "typing…" and live updates. Search, filter chips
  (All / Unread / Projects / Direct / Clients), pull to refresh. Chats are created on the
  panel only; the app has no "new chat" button or API.
- **Chat screen** – WhatsApp-style bubbles (green for you), day chips, "N unread messages"
  marker, sender names and colours in group rooms, reply quotes (tap to jump), reactions
  (👍 ❤️ 😂 🎉 ✅ 👀), ticks (sent / seen by some / seen by all), "Seen by…" in groups,
  photos and files (gallery, camera, documents), @mentions with suggestions, edit (own
  messages, 24 h), delete (own), star, copy, pending/failed states with retry, older messages
  on scroll, typing indicator in the header, read-only / closed states.
- **Media, same rules as the panel** – one photo shows large, several show as a 2-column grid
  (tap for full screen); one video shows as a wide play tile, several as a grid (tap to play
  full screen with the native controls); voice notes play inline; other files open in the
  browser. Links in text are tappable and the first link gets a title/picture preview from the
  panel's `/api/link-preview`. Messages that belong to a task show a "Task · T-001 title" chip
  (hidden inside that task's own chat) that opens the task on the panel.
- **System cards** – everything the panel renders as a card, with the panel's own wording,
  colours and status pills: deadline reminders (overdue / due today / due in N days, @all),
  document activity for every note type (Meeting Note, Decision, Clarification, RoadMap, Sprint
  Planning, Sprint Review, Added to / Removed from Sprint with the task line, Business Case,
  Enhancement, Bug, Reported Bug, Design — "Created", "Created edited" with the changed fields,
  excerpt where the panel shows one), note comments and task comments (quoted highlight +
  comment), client issues (type pill, task code; clients see "Logged as…" instead of a link),
  proof-bypass requests (video request / uploaded / declined, who asked, who decided), task
  rejections (reason + pictures/videos/files) and proof-of-work videos on a task. Tapping a card
  opens the matching panel page (task, note or sprint document) in an in-app browser sheet;
  decisions (approve a sprint review, decline / upload a proof video) are taken there too.
  Long-press a card for reply / react / copy / star — cards cannot be edited or deleted, as on
  the panel. A card kind the app doesn't know yet falls back to a plain bubble.
- **Voice messages** – hold the mic to record, let go to send, slide left to cancel (10-minute
  cap, same as the panel). Voice notes play inside the bubble with a progress bar you can tap to
  seek; only one plays at a time. Notes recorded in a desktop browser (WebM) cannot be decoded
  by iOS, so those open in the browser instead.
- **Swipe to reply** – drag any message to the right; a short buzz marks the point where letting
  go starts a reply.
- **Push notifications** – banners with sound for new messages and panel notifications when the
  app is in the background or closed; tapping one opens the right chat (also from a cold start).
  The phone that is *reading* a chat never buzzes for it (other devices still do); your own
  messages never notify you. The app-icon number is the Chats tab unread total and updates even
  when something is read on the web. Banners disappear once the chat is read anywhere.
- **Starred tab** – all starred messages; tap to open the chat.
- **Settings tab** – profile, role, live-connection status, notification status (with a shortcut
  to the phone's settings when blocked), log out.

## Run it

Requirements: Node 20+, Xcode (iOS) or Android Studio, and the panel running locally or
deployed.

```bash
cd mobile
npm install
cp .env.example .env          # optional, see below
npm run ios                   # or: npm run android
```

`npm run ios` makes a development build and installs it on the iOS Simulator. Google
sign-in opens in a browser sheet and comes back to the app through the `nizek://` link.
It needs CocoaPods (`brew install cocoapods`) the first time.

Day to day, when the app is already installed on the Simulator, you only need the
JavaScript server: run `npm start`, then tap the Nizek icon on the Simulator. Rebuild with
`npm run ios` after adding a native package or changing `app.json`.

The scripts pin Metro to port 8082 so this app never fights with another Expo project
running on the default port 8081. Keep using the `npm` scripts (not bare `npx expo start`),
because the installed build looks for Metro on 8082.

### Pointing the app at a server

| Situation | What to set |
| --- | --- |
| iOS Simulator + panel on `localhost:3000` | Nothing. The app finds the panel on the machine running `expo start`. |
| Staging panel (copy of live data, safe to break) | Nothing either: use the staging variant, `npm run ios:staging` (see below). |
| Real phone on the same Wi-Fi | Google will not redirect to a LAN address, so set `EXPO_PUBLIC_API_URL` to a tunnel URL (e.g. ngrok) or to the deployed panel. The panel's `NEXT_PUBLIC_APP_URL` must match. |
| Deployed panel | `EXPO_PUBLIC_API_URL=https://your-panel.example.com` |

### Staging

The panel has a staging environment at `https://nizek-staging.up.railway.app` (its own
database with a copy of live data, its own Centrifugo; see the panel's `docs/staging.md`).
The app has a matching **staging variant**, a second app that installs next to the real one:

| | real app | staging variant |
| --- | --- | --- |
| name on the phone | Nizek | Nizek Staging |
| bundle id / package | `com.nizek.chat` | `com.nizek.chat.staging` |
| scheme (sign-in deep link) | `nizek://` | `nizek-staging://` |
| server | whatever `EXPO_PUBLIC_API_URL` says, else the dev machine | the staging panel |

The variant is selected with `APP_VARIANT=staging`, read by `app.config.ts`. Use the scripts:

```bash
npm run ios:staging        # build + install "Nizek Staging" on the Simulator (regenerates ios/)
npm run android:staging    # same for Android
npm run start:staging      # day to day: only Metro, for an installed staging build
```

`ios:staging` / `android:staging` regenerate the native project (`expo prebuild --clean`)
because the bundle id differs from the real app's; to go back to the real app afterwards run
`npx expo prebuild --clean` once, then `npm run ios` as usual. `EXPO_PUBLIC_API_URL` still wins
when set, so a staging build can be pointed elsewhere for a test.

The staging panel trusts `nizek-staging://` for Google sign-in (`MOBILE_APP_SCHEMES` in the
panel's `.railway/railway.ts`); production trusts only `nizek://`, so a staging build cannot
sign in against live. Push notifications for the staging variant need their own Apple / Google
credentials under the same Expo project (one per bundle id), see the next section.

With EAS (`eas.json`): `npx eas-cli build --profile staging` makes an internal-distribution
staging build (APK on Android, ad hoc on iOS); `production` is the store build.

Live updates use the Centrifugo address the server reports. If that address is `localhost`
and the API is reached through another host, the app swaps the host automatically; or set
`EXPO_PUBLIC_CENTRIFUGO_WS` to override. Locally, Centrifugo must be running or the app
logs `[realtime] client error: transport closed`: in the panel folder run
`npm run centrifugo` (see the panel's `.env.example`). The app identifies itself to
Centrifugo with the panel's origin, so no `allowed_origins` change is needed for phones.

Expo Go also works for a quick look (`npm run start:go`), but Google sign-in and the keychain
need a development build, so use `expo run:ios` / `expo run:android` for real testing.

### Push notifications setup (one time)

Pushes go through Expo's push service, so the app needs an Expo project and Apple/Google
credentials. Everything else (server routes, worker, database) is already in place.

1. **Create the Expo project** (adds `extra.eas.projectId` to `app.json`):
   ```bash
   cd mobile && npx eas init
   ```
   Without it the Settings tab shows "Notifications: Not set up" and nothing is sent.
2. **iOS credentials** – build with EAS at least once (`npx eas build -p ios`) and let it create
   the APNs key, or upload your own under *Credentials*. A local `expo run:ios` build on a real
   phone also works once the Apple team is set in Xcode (push entitlement is already in the
   config). The Simulator cannot receive pushes.
3. **Android credentials** – add the Firebase project's service account key to EAS
   (`npx eas credentials -p android` → FCM V1). The notification icon and the "messages" channel
   are already configured.
4. **Server (optional)** – if "Enhanced Security for Push Notifications" is turned on for the
   Expo project, set `EXPO_ACCESS_TOKEN` on the worker service. Not needed otherwise.

To test: install on a phone, sign in, allow notifications, then send yourself a message from
the panel while the app is in the background.

### Scripts

```bash
npm run typecheck   # tsc --noEmit
npm run lint        # eslint
npm run doctor      # expo-doctor
```

## How it fits with the panel

The server side of this app lives in `system/nizek-project`:

- `src/lib/auth-server.ts` – Better Auth gained the Expo plugin and trusts `nizek://` (and
  `exp://` in development) as a callback origin. Sign-in rules are unchanged: Google only, and
  the `AllowedEmail` check still refuses accounts not added in the panel.
- `src/app/api/mobile/*` – small JSON routes the app calls. Each one just calls the same
  server action the web panel uses (`src/actions/messages.ts`), so permissions and behaviour
  are identical. Routes: `me`, `inbox`, `threads/[id]` (+ `messages`, `changes`, `read`,
  `typing`), `messages/[id]` (edit, delete, `reactions`, `important`), `important`,
  `push/token`, `active-thread`. There is deliberately no route to create a chat.
- `src/lib/mobile/thread-meta.ts` – resolves a thread id to its title, members, channel and
  read-only rules, mirroring the web chat page.
- Uploads go through the existing `POST /api/upload`; realtime through the existing
  Centrifugo setup and `POST /api/centrifugo/token`.
- **Push:** `POST/DELETE /api/mobile/push/token` stores a phone's Expo token
  (`MobilePushToken` table); `POST /api/mobile/active-thread` is the "I'm reading this chat"
  heartbeat (same Redis keys the web uses). The push worker (`worker.ts`) sends to phones from
  the same outbox/queue as web push via `expo-server-sdk` (`src/lib/push/expo-delivery.ts`,
  `src/lib/mobile-push-core.ts`): Expo tickets and receipts drop uninstalled devices, failures
  are logged in `PushDeliveryLog`, and `markThreadRead` / mark-all-read enqueue a badge-only
  push so iPhones in a pocket show the right number after a read on the web.

## Project layout

```
mobile/
  app.json                 Expo config (dark only, scheme nizek, permissions)
  app.config.ts            Staging variant (APP_VARIANT=staging): name, ids, scheme, server
  eas.json                 EAS build profiles: development, staging, production
  src/app/                 Screens (Expo Router)
    _layout.tsx            Query client + root stack
    sign-in.tsx            Google sign-in
    (app)/_layout.tsx      Session gate, /api/mobile/me, realtime provider
    (app)/(tabs)/          Chats · Starred · Settings
    (app)/chat/[threadId]  The chat screen
  src/features/            Screen logic (inbox rows, thread state, bubbles, composer)
    thread/cards.ts        Panel card rules as data (kinds, note types, pills, links)
    thread/SystemCard.tsx  The card itself (tap → panel page, long-press → actions)
    thread/Attachments.tsx Photo / video / voice / file rendering + full-screen viewers
    push/                  Token registration, tap routing, badge, banner cleanup, heartbeat
    voice/                 Hold-to-record mic, shared player, voice bubble
  src/components/          Small shared pieces (Avatar, Badge, Sheet, Ticks, …)
  src/realtime/            Centrifugo client and hooks
  src/lib/                 API client, auth client, types, formatting, mention/receipt helpers
    panel-links.ts         Panel URLs (task, note) + in-app browser + link detection
  src/theme/               WhatsApp iOS dark palette, spacing, type scale
```
