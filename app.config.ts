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
 * Use the npm scripts (`npm run start:staging`) or the eas.json profiles so
 * APP_VARIANT is set consistently. Never run `--clean` prebuild locally on iOS
 * unless you plan to re-apply the Pxlmind team signing in Xcode.
 */

export const STAGING_PANEL_URL = "https://nizek-staging.up.railway.app";
/** Pxlmind Apple Development Team used for local staging installs. */
const STAGING_APPLE_TEAM_ID = process.env.EXPO_APPLE_TEAM_ID ?? "35S7HUEQGP";

const variant = process.env.APP_VARIANT === "staging" ? "staging" : "production";
const isStaging = variant === "staging";

export default ({ config }: ConfigContext): ExpoConfig => {
  const appName = isStaging ? "Nizek Staging" : (config.name ?? "Nizek");
  const iosBundleId = isStaging ? "com.nizek.chat.staging" : (config.ios?.bundleIdentifier ?? "com.nizek.chat");
  const androidPackage = isStaging ? "com.nizek.chat.staging" : (config.android?.package ?? "com.nizek.chat");

  return {
    ...config,
    name: appName,
    slug: config.slug ?? "nizek-mobile",
    scheme: isStaging ? "nizek-staging" : (config.scheme ?? "nizek"),
    ios: {
      ...config.ios,
      bundleIdentifier: iosBundleId,
    },
    android: {
      ...config.android,
      package: androidPackage,
    },
    plugins: [
      ...(config.plugins ?? []),
      // Listed before `expo-sharing` so its mod callbacks run after it (Expo mods compose LIFO).
      [
        "./plugins/withShareExtensionPolish",
        {
          displayName: appName,
          teamId: isStaging ? STAGING_APPLE_TEAM_ID : process.env.EXPO_APPLE_TEAM_ID,
        },
      ],
      [
        "expo-sharing",
        {
          ios: {
            enabled: true,
            extensionBundleIdentifier: `${iosBundleId}.ShareExtension`,
            appGroupId: `group.${iosBundleId}`,
            activationRule: {
              supportsText: true,
              supportsWebUrlWithMaxCount: 1,
              supportsWebPageWithMaxCount: 1,
              supportsImageWithMaxCount: 6,
              supportsMovieWithMaxCount: 6,
              supportsFileWithMaxCount: 6,
              supportsAttachmentsWithMaxCount: 6,
            },
          },
          android: {
            enabled: true,
            singleShareMimeTypes: ["text/plain", "image/*", "video/*", "audio/*", "*/*"],
            multipleShareMimeTypes: ["image/*", "video/*", "audio/*", "*/*"],
          },
        },
      ],
    ],
    extra: {
      ...config.extra,
      variant,
      // Default server of the staging variant. EXPO_PUBLIC_API_URL still wins when set.
      ...(isStaging ? { apiUrl: STAGING_PANEL_URL } : {}),
    },
  };
};
