This is an Expo / React Native mobile application living in `mobile/` of the Nizek monorepo. Prioritize mobile-first patterns, performance, and cross-platform compatibility.

## Expo has changed — do not trust your training data

Expo ships breaking changes every SDK release. APIs you remember are likely renamed, moved, or removed. Before writing any code that touches an Expo, EAS, or React Native API:

1. Read the major version of the `expo` package in `mobile/package.json`.
2. Fetch the matching versioned docs: `https://docs.expo.dev/versions/v<major>.0.0/`
3. For anything else, fetch `https://docs.expo.dev/llms.txt` — an index of all Expo docs with corrections to common LLM misconceptions. Follow its links to the specific page you need; never answer from memory.

## Commands

Run from `mobile/` (uses npm with its own `mobile/package-lock.json` — never hoist into root `node_modules`):

```bash
npx expo install <package>  # ALWAYS use instead of npm install — resolves SDK-compatible versions
npm run start:staging       # start Metro on port 8082 for the installed staging app
npm run lint                # expo lint
npm run typecheck           # tsc --noEmit
npm test                    # vitest run
npm run doctor              # expo-doctor
npx expo install --fix      # fix incompatible package versions
```

From the repo root, shortcuts are available: `npm run mobile:start:staging`, `npm run mobile:lint`, `npm run mobile:typecheck`, `npm run mobile:test`.

Run lint, typecheck, and tests before declaring any task done.

## Navigation & Routing

- Use **Expo Router** for all navigation. Routes live in `mobile/src/app/` — every file there is a screen, `_layout.tsx` files define navigators. Keep non-route code (components, hooks, utils) outside `mobile/src/app/`.
- Import `Link`, `router`, and `useLocalSearchParams` from `expo-router`.
- Docs: https://docs.expo.dev/router/introduction.md

## Building with EAS

Use EAS to build, sign, and submit the app in the cloud (`eas build`, `eas submit`), run production workflows (`npm run deploy:prod`), and ship over-the-air updates (`eas update`). Run EAS CLI as `npx eas-cli@latest <command>`.
Docs: https://docs.expo.dev/eas/index.md

## Rules

- Never hand-edit `mobile/ios/` or `mobile/android/` — configure native behavior in `mobile/app.json`, `mobile/app.config.ts`, and config plugins.
- Keep `"platforms": ["ios", "android"]` pinned in `mobile/app.json` so `expo/config` does not auto-detect root `node_modules/react-dom` as `"web"` and break native OTA fingerprints.
- Expo Go only includes its bundled native modules. After adding a library with native code, rebuild the staging development build (`APP_VARIANT=staging npx expo run:ios --port 8082 --device <udid>`) — never `npm run ios:staging`.
- Prefer recommended Expo modules over third-party libraries. Docs: https://docs.expo.dev/versions/latest/index.md
