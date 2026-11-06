import type { ConfigContext, ExpoConfig } from "expo/config";

/**
 * Dynamic part of the app config. app.json holds everything static; this file
 * only changes what differs per variant, selected with APP_VARIANT:
 *
 *   (unset)   the real app: "Nizek", com.nizek.chat, scheme nizek://
 *   staging   "Nizek Staging", com.nizek.chat.staging, scheme nizek-staging://,
 *             talks to the staging panel by default
 *
 * Both variants install side by side on one phone. The panel must trust the
 * variant's scheme for Google sign-in (system/nizek-project →
 * src/lib/mobile/scheme.ts); staging does, production trusts only nizek://.
 *
 * Use the npm scripts (`npm run ios:staging`, `npm run start:staging`) or the
 * eas.json profiles so APP_VARIANT is set consistently.
 */

export const STAGING_PANEL_URL = "https://nizek-staging.up.railway.app";

const variant = process.env.APP_VARIANT === "staging" ? "staging" : "production";
const isStaging = variant === "staging";

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: isStaging ? "Nizek Staging" : (config.name ?? "Nizek"),
  slug: config.slug ?? "nizek-mobile",
  scheme: isStaging ? "nizek-staging" : (config.scheme ?? "nizek"),
  ios: {
    ...config.ios,
    bundleIdentifier: isStaging ? "com.nizek.chat.staging" : config.ios?.bundleIdentifier,
  },
  android: {
    ...config.android,
    package: isStaging ? "com.nizek.chat.staging" : config.android?.package,
  },
  extra: {
    ...config.extra,
    variant,
    // Default server of the staging variant. EXPO_PUBLIC_API_URL still wins when set.
    ...(isStaging ? { apiUrl: STAGING_PANEL_URL } : {}),
  },
});
