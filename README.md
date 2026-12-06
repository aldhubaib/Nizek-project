# Nizek

Monorepo containing the **Nizek web panel** (Next.js app at the root for projects, notes, sprints, and chat) and the **Nizek mobile app** (Expo / React Native app in [`mobile/`](mobile/README.md)).

Staging is [https://nizek-staging.up.railway.app](https://nizek-staging.up.railway.app). Production is [https://panel.nizek.com](https://panel.nizek.com). How those deploy is in [docs/staging.md](docs/staging.md).

## Local development

Full local stack (Postgres, Redis, Centrifugo, the web panel on port 3001, push worker, collab server, and mobile Metro on port 8082):

```bash
npm run local
```

## Mobile app (`mobile/`)

`mobile/` is a self-contained Expo app with its own `package.json`, `package-lock.json`, and EAS config. Convenience scripts from the repo root:

```bash
npm run mobile:start:staging   # Metro on port 8082 for Nizek Staging
npm run mobile:lint
npm run mobile:typecheck
npm run mobile:test
```

See [mobile/README.md](mobile/README.md) for setup, device builds, and [mobile/docs/store-release.md](mobile/docs/store-release.md) for production releases (`cd mobile && npm run deploy:prod`).
