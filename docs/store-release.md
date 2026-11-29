# App Store and Play Store

Checklist for shipping **Nizek** (`com.nizek.chat`) to the App Store and Play Store. The store app talks to `https://panel.nizek.com`. **Nizek Staging** stays an internal dev app and is not what we submit.

Two repos:

| Repo | Branch the owner should look at | What it is |
|---|---|---|
| `Nizek-project` | `staging` | The server. Production deploys only from `main`. |
| `Nizek-mobile` | `staging` | The phone app. `main` there is the first commit only. |

Today `staging` on the panel is 34 commits ahead of `main` and is the only place the mobile API exists. `origin/main` has no `src/app/api/mobile`. A store build pointed at production would install and then fail sign-in.

That panel diff is the mobile API plus other work already on `staging`: chat behavior the app uses, 11 Prisma migrations, push worker changes, and the `/next` preview. Merging `staging` → `main` deploys all of that to the live panel.

## 1. Land local work on `staging`, then ask the owner

The owner can only review what is on the remote.

**Panel (`Nizek-project`).** `staging` matches `origin/staging`. Nothing to push. Leave these untracked; they are not part of the release:

- `.worktrees/`
- `.cursor/skills/verify-nizek/`
- `src/lib/dm-access.ts` and `tests/unit/dm-access.test.ts` (not wired into the app)

**App (`Nizek-mobile`).** Committed history matches `origin/staging`. These five files are still only on this machine. Commit them and push to `staging` before the ask, so the branch matches the app you have been running:

- `src/app/(app)/(tabs)/_layout.tsx` — Android tab bar colors and icons
- `src/features/push/PushProvider.tsx` and `notifications.ts` — permission vs. a real push token
- `src/features/thread/ChatHeader.tsx` — Android header fade
- `src/features/thread/Composer.tsx` — Android mentions and paste

**You send this to the repo owner** (panel `staging` → `main` is the production deploy):

> The phone app cannot ship against `panel.nizek.com` until the mobile server on `staging` is on `main`. `staging` also has panel work and database migrations, not only the mobile routes. Which do you want?
>
> 1. Merge `staging` → `main` (mobile API, migrations, chat changes, and the `/next` preview).
> 2. A smaller PR onto `main`: mobile routes, the migrations those routes need, and the push worker, leaving `/next` off production.

Do not merge to `main` until he picks one. Store config in the app repo can proceed in parallel. It does not touch production.

## 2. You: store accounts and a reviewer login

Only you can do these. They block submission even after the code is ready.

- [ ] Confirm which Apple Developer team will own `com.nizek.chat`. Local staging builds use the Pxlmind team (`35S7HUEQGP`). The public app uses whichever team you name here.
- [ ] Apple Developer agreement is active. Create the App Store Connect app for `com.nizek.chat`.
- [ ] Google Play Console app for `com.nizek.chat`, under the company account if you have one. Enroll in Play App Signing. A new personal Play account often must run a closed test (12 testers, 14 days) before production. An organization account usually skips that.
- [ ] Public privacy-policy URL (HTTPS). The panel or the company site both work. Send me the URL.
- [ ] One Google account that is already allowed on **production**, plus the password you will paste into App Review and Play review notes. Reviewers cannot use their own Gmail. The allow-list rejects anyone else.
- [ ] APNs key and a Firebase service-account key for **`com.nizek.chat`**. Staging push credentials do not apply to this bundle id. Upload them with `eas credentials`.
- [ ] Send me the Apple team id, the App Store Connect app id, and the Play service-account JSON path once they exist.

## 3. Me: store config in the app repo

After you say go. This stays on `staging` until you want it committed.

- [ ] Declare the iOS encryption exemption in `app.json` (standard HTTPS).
- [ ] Set the store version to `1.0.0` in `app.json`. The stores read that file. `package.json` is already `1.0.0`.
- [ ] Fill `eas.json` `submit.production` with the Apple and Play ids from step 2.
- [ ] Audit Android photo and video permissions so sending a picture uses the system picker. Broad gallery access is a common Play rejection.
- [ ] Link the privacy policy from Settings.
- [ ] Put Sentry org, project, and DSN on the production EAS profile so store crashes are visible.
- [ ] Draft the listing: description, age rating, data-safety answers, and the review note (company Google accounts only, demo login, no in-app signup, sign-out is in Settings).

Sign in with Apple: a business app that only accepts an existing work Google account usually qualifies for Apple’s exception. That goes in the review note. If Apple still requires it, that is a later slice.

In-app account deletion: people cannot create an account in the app. If a reviewer still requires deletion, that is a later slice.

## 4. After the owner puts the mobile server on production

- [ ] I run `eas build --profile production` for iOS and for Android (AAB, not the staging APK).
- [ ] You install that iOS build on your iPhone and sign in with a real production account. Send a message. Background the app and confirm a push arrives.
- [ ] You install the Android build on a device or emulator and do the same. This repo has only been exercised as Nizek Staging on iPhone. Play needs this pass.
- [ ] I run `eas submit` to TestFlight and to a Play internal track.
- [ ] You submit for App Review and Play production after those tracks look right.

Do not submit Nizek Staging. That binary talks to the staging database and uses `nizek-staging://`.
