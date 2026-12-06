# NizekOS store release

The production store app is **NizekOS** (`com.nizek.chat`, scheme `nizek://`), pointing at `https://panel.nizek.com`. **Nizek Staging** (`com.nizek.chat.staging`, scheme `nizek-staging://`) is the development app and is never submitted to the stores.

## Distribution & store metadata

- **Apple team:** Pxlmind (`35S7HUEQGP`).
- **Audience:** employees and clients (with or without a `@nizek.com` email) on personal iOS and Android devices. Accounts must already exist in the Nizek panel allow-list; there is no in-app signup.
- **iOS distribution:** **Unlisted** on the App Store (direct link, not searchable). Sign-in is Google + panel allow-list.
- **Android distribution:** public **Google Play Store** (clients use personal Android devices, so private managed Play is not viable; the panel allow-list gates access after install).
- **Privacy policy:** `https://panel.nizek.com/privacy` (public, served from `src/app/privacy/` at the repo root; linked from mobile Settings).
- **Icons:** `mobile/assets/icon.png` (1024 wordmark) for the home screen; `mobile/assets/play-store-512.png` for the Play Console listing; Android status-bar notifications use the small "N" bubble.

## Automated releases (EAS Workflows + OTA)

Production releases run through `mobile/.eas/workflows/deploy-to-production.yml` (scoped to `paths: ['mobile/**']`):

1. Ensure the repo is on `main` (or the intended release commit) with a clean working tree, and verify:
   ```bash
   npm run mobile:typecheck && npm run mobile:lint && npm run mobile:test
   ```
2. Trigger the workflow from `mobile/`:
   ```bash
   cd mobile && npm run deploy:prod
   # or non-interactive with JSON output:
   cd mobile && npx eas-cli@latest workflow:run .eas/workflows/deploy-to-production.yml --non-interactive --wait --json
   ```

### How each platform is routed

The workflow computes each platform's native fingerprint (`APP_VARIANT=production`, `EXPO_PUBLIC_API_URL=https://panel.nizek.com`, `runtimeVersion.policy: "fingerprint"`):

- **Native fingerprint unchanged:** publishes a silent OTA update to the `production` channel (applies on next cold restart).
- **Native fingerprint changed:** runs a `production` EAS build with remote `autoIncrement` (`cli.appVersionSource: "remote"` in `mobile/eas.json`) and submits to App Store Connect and Google Play (`production` track).

### Versioning & credentials rules

- **Build numbers:** never add `ios.buildNumber` or `android.versionCode` to `mobile/app.json` — build numbers are managed remotely by EAS.
- **Store version:** only bump `expo.version` in `mobile/app.json` for a new user-facing store version.
- **Platforms pin:** keep `"platforms": ["ios", "android"]` in `mobile/app.json` so `expo/config` never auto-detects root `react-dom` as `"web"` and invalidates native fingerprints.
- **Credentials:** managed in the Expo Dashboard (`https://expo.dev/accounts/azizalessas-team/projects/nizekos/credentials`) — App Store Connect API key for iOS Submit, Google Service Account key for Android Submit, plus production APNs / FCM V1 push credentials for `com.nizek.chat`.
