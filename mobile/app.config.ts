import type { ConfigContext, ExpoConfig } from "expo/config";

/**
 * Dynamic part of the app config. app.json holds everything static; this file
 * only changes what differs per variant, selected with APP_VARIANT:
 *
 *   (unset)   the real app: "Nizek", com.nizek.chat, scheme nizek://
 *             local Metro may still fall back to the panel on this Mac
 *   staging   "Nizek Staging", com.nizek.chat.staging, scheme nizek-staging://,
 *             talks to the staging panel by default
 *   production EAS production profile. Requires EXPO_PUBLIC_API_URL (never
 *             localhost) and EAS_PROJECT_ID / extra.eas.projectId
 *
 * Both staging and production install side by side on one phone. The panel must
 * trust the variant's scheme for Google sign-in (Nizek-project →
 * src/lib/mobile/scheme.ts); staging does, production trusts only nizek://.
 *
 * Use the npm scripts (`npm run start:staging`) or the eas.json profiles so
 * APP_VARIANT is set consistently. Never run `--clean` prebuild locally on iOS
 * unless you plan to re-apply the Pxlmind team signing in Xcode.
 */

export const STAGING_PANEL_URL = "https://nizek-staging.up.railway.app";
export const PRODUCTION_PANEL_URL = "https://panel.nizek.com";
/** Pxlmind Apple Development Team used for local staging installs. */
const STAGING_APPLE_TEAM_ID = process.env.EXPO_APPLE_TEAM_ID ?? "35S7HUEQGP";

const rawVariant = process.env.APP_VARIANT?.trim();
const isStaging = rawVariant === "staging";
const isProductionProfile = rawVariant === "production";
const variant: "staging" | "production" = isStaging ? "staging" : "production";

function requireProductionApiUrl(): string {
  const api = process.env.EXPO_PUBLIC_API_URL?.trim() ?? "";
  if (!api) {
    throw new Error(
      "Production builds require EXPO_PUBLIC_API_URL (never fall back to localhost). Set it in eas.json / EAS secrets.",
    );
  }
  let host = "";
  try {
    host = new URL(api).hostname;
  } catch {
    throw new Error(`Production EXPO_PUBLIC_API_URL is not a valid URL: ${api}`);
  }
  if (host === "localhost" || host === "127.0.0.1") {
    throw new Error("Production EXPO_PUBLIC_API_URL must not point at localhost.");
  }
  return api;
}

function resolveEasProjectId(config: Partial<ExpoConfig>): string | undefined {
  const fromEnv = process.env.EAS_PROJECT_ID?.trim();
  if (fromEnv) return fromEnv;
  const fromExtra = (config.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId;
  if (typeof fromExtra === "string" && fromExtra.trim()) return fromExtra.trim();
  return undefined;
}

export default ({ config }: ConfigContext): ExpoConfig => {
  if (isProductionProfile) {
    requireProductionApiUrl();
  }

  const easProjectId = resolveEasProjectId(config);
  // EAS cloud builds need a real Expo project id for push tokens and updates.
  if (isProductionProfile && process.env.EAS_BUILD === "true" && !easProjectId) {
    throw new Error(
      "Production EAS builds require extra.eas.projectId (or EAS_PROJECT_ID). Run `eas init` and commit the project id.",
    );
  }

  const appName = isStaging ? "Nizek Staging" : (config.name ?? "Nizek");
  const appVersion = process.env.EXPO_APP_VERSION?.trim() || config.version;
  const iosBundleId = isStaging ? "com.nizek.chat.staging" : (config.ios?.bundleIdentifier ?? "com.nizek.chat");
  const androidPackage = isStaging ? "com.nizek.chat.staging" : (config.android?.package ?? "com.nizek.chat");

  return {
    ...config,
    name: appName,
    version: appVersion,
    slug: config.slug ?? "nizek-mobile",
    scheme: isStaging ? "nizek-staging" : (config.scheme ?? "nizek"),
    ios: {
      ...config.ios,
      bundleIdentifier: iosBundleId,
    },
    android: {
      ...config.android,
      package: androidPackage,
      ...(process.env.GOOGLE_SERVICES_JSON
        ? { googleServicesFile: process.env.GOOGLE_SERVICES_JSON }
        : {}),
    },
    plugins: [
      ...(config.plugins ?? []),
      [
        "@sentry/react-native/expo",
        {
          // Org/project filled when SENTRY_ORG / SENTRY_PROJECT are set in EAS.
          organization: process.env.SENTRY_ORG || undefined,
          project: process.env.SENTRY_PROJECT || undefined,
        },
      ],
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
      ...(easProjectId ? { eas: { ...(config.extra as { eas?: object } | undefined)?.eas, projectId: easProjectId } } : {}),
      // Default server of each variant. EXPO_PUBLIC_API_URL still wins when set.
      ...(isStaging
        ? { apiUrl: STAGING_PANEL_URL }
        : isProductionProfile
          ? { apiUrl: PRODUCTION_PANEL_URL }
          : {}),
      ...(() => {
        const dsn = process.env.EXPO_PUBLIC_SENTRY_DSN?.trim() || process.env.SENTRY_DSN?.trim();
        return dsn ? { sentryDsn: dsn } : {};
      })(),
    },
  };
};
