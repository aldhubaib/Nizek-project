# NizekOS store release

The store app is **NizekOS** (`com.nizek.chat`, scheme `nizek://`). It talks to `https://panel.nizek.com`. **Nizek Staging** (`com.nizek.chat.staging`) stays the dev app and is not submitted.

Decisions:

- Panel: full `staging` → `main` merge. Approved. That deploy is production.
- Apple team: Pxlmind (`35S7HUEQGP`).
- Audience: employees and clients, with or without a @nizek.com email, on their own iPhones and Androids. Hundreds of people. An account still has to exist in the panel.
- Apple distribution: **Unlisted**. Not searchable. People install from a direct link. The link is not a lock. Sign-in stays Google plus the panel allow-list. Unlisted fits a limited audience of employees, clients, and partners.
- Android distribution: the **public Play Store**. A private managed-Play app only reaches company-managed phones, so clients on their own Androids would be left out. Play has no unlisted link. The allow-list is what keeps strangers out after they install.
- Privacy: `https://panel.nizek.com/privacy`, public, no sign-in. The page is in the panel repo. `https://nizek.com` can link to it later.
- Icon: the 1024 wordmark is the home-screen icon. The 512 is the Play listing icon (`assets/play-store-512.png`), uploaded in Play Console. Android's status-bar notification stays the small "N" bubble so it reads at that size.

## 1. Merge the panel to production

Open `staging` → `main` on `Nizek-project` and merge it. Railway deploys `main` to `panel.nizek.com` and runs the 11 migrations before traffic switches.

Leave untracked: `.worktrees/`, `.cursor/skills/verify-nizek/`, `src/lib/dm-access.ts`.

After it is up, sign in on the website and send one chat message.

## 2. Name, icon, privacy page

Done locally. Not on the remote until the next push.

- Production display name is **NizekOS**, version `1.0.0`. Staging stays **Nizek Staging**. Bundle id and scheme stay as they are.
- `assets/icon.png` is the 1024 wordmark. `assets/play-store-512.png` is the Play listing icon.
- `/privacy` is public on the panel. Settings opens `{panel}/privacy`.

## 3. You: consoles, login, push keys

- [ ] Apple Developer agreement active on the Pxlmind team. Create the App Store Connect app **NizekOS**, bundle `com.nizek.chat`.
- [ ] Create the Play app `com.nizek.chat` on the company Play Console and enroll Play App Signing. This listing is the normal Play Store, not a private work app.
- [ ] One Google account that already exists on **production**, with the password for the review notes.
- [ ] APNs key and a Firebase service account for `com.nizek.chat` (staging keys do not carry over).
- [ ] Send the App Store Connect app id and the Play service-account JSON path.

## 4. Store config in the app repo

- [ ] iOS encryption exemption in `app.json`.
- [x] Store version `1.0.0` in `app.json`.
- [ ] `eas.json` submit profile: Pxlmind team, App Store Connect id, Play service account.
- [ ] Android photo permissions use the system picker.
- [x] Privacy link in Settings.
- [ ] Sentry org, project, and DSN on the production profile.
- [ ] Listing copy, age rating, data-safety answers, and the review note: NizekOS is for people Nizek has added (employees and clients, any email), request unlisted distribution on Apple, demo Google login, no in-app signup, sign-out is in Settings.

Sign in with Apple usually has an exception for a business app that only accepts an existing work account. That goes in the review note. In-app account deletion is the same: accounts are created in the panel. If a reviewer still requires either, that is a later slice.

## 5. Build, test, submit

- [ ] `eas build --profile production` for iOS and an Android AAB.
- [ ] Install on your iPhone. Sign in with a production account. Send a message. Background the app and confirm a push.
- [ ] Same pass on Android.
- [ ] Submit iOS to TestFlight, then to App Review with the unlisted note. After the binary is in review, submit Apple's unlisted request: https://developer.apple.com/contact/request/unlisted-app/
- [ ] Submit Android to Play production after an internal test install looks right. Upload `assets/play-store-512.png` as the store icon.

Do not submit Nizek Staging.

## 6. Automated releases (EAS Workflows + OTA)

Production releases run through `.eas/workflows/deploy-to-production.yml`:

- **Trigger from terminal (or Cursor CD step):** `npm run deploy:prod` (or `npx eas-cli@latest workflow:run .eas/workflows/deploy-to-production.yml --non-interactive --wait --json`).
- **Trigger on GitHub push to `main`:** works automatically once the Expo GitHub App is connected on `aldhubaib/Nizek-mobile`.
- **Routing per platform:** Computes the native fingerprint (`APP_VARIANT=production`, `EXPO_PUBLIC_API_URL=https://panel.nizek.com`). If a `production` build exists for that fingerprint, publishes a silent OTA update to `production`. Otherwise, builds with remote `autoIncrement` (`cli.appVersionSource: "remote"`) and submits to App Store Connect and Google Play (`production` track).
- **Versioning:** Do not add `ios.buildNumber` or `android.versionCode` back to `app.json`. Only bump `expo.version` for a new user-facing release.
- **Credentials:** Managed in Expo Dashboard (`https://expo.dev/accounts/azizalessas-team/projects/nizekos/credentials`) — App Store Connect API key for iOS Submit, Google Service Account key for Android Submit.
