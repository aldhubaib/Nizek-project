const fs = require("fs");
const path = require("path");
const { withDangerousMod, withPodfileProperties, withXcodeProject } = require("expo/config-plugins");

const SHARE_EXTENSION_TARGET = "expo-sharing-extension";
const DEFAULT_IOS_DEPLOYMENT_TARGET = "17.0";

/**
 * Polishes iOS signing, deployment target, and Share Extension display name
 * after `expo-sharing` generates the extension target. Registered BEFORE
 * `expo-sharing` in `plugins` so its mod callbacks execute AFTER `expo-sharing`
 * (Expo mods compose LIFO).
 *
 * - Applies `CODE_SIGN_STYLE = Automatic` and `DEVELOPMENT_TEAM` to both the
 *   main app target and the Share Extension target (preserving Pxlmind signing).
 * - Aligns `IPHONEOS_DEPLOYMENT_TARGET` and `Podfile.properties.json` to iOS 17.0
 *   so the app and extension match Xcode's `RECOMMENDED_IPHONEOS_DEPLOYMENT_TARGET`
 *   used by CocoaPods (e.g. `Expo.swiftmodule`).
 * - Sets `CFBundleDisplayName` on the extension to the app's display name
 *   ("Nizek Staging" / "Nizek") instead of "expo-sharing-extension".
 */
function withShareExtensionPolish(config, { displayName, teamId, deploymentTarget = DEFAULT_IOS_DEPLOYMENT_TARGET } = {}) {
  const name = displayName || config.name || "Nizek";
  const iosBundleId = config.ios?.bundleIdentifier;
  const extBundleId = iosBundleId ? `${iosBundleId}.ShareExtension` : null;

  config = withPodfileProperties(config, (mod) => {
    mod.modResults["ios.deploymentTarget"] = deploymentTarget;
    return mod;
  });

  config = withXcodeProject(config, (mod) => {
    const project = mod.modResults;
    const configs = project.pbxXCBuildConfigurationSection();

    let resolvedTeam = teamId || null;
    if (!resolvedTeam && iosBundleId) {
      for (const entry of Object.values(configs)) {
        if (!entry || typeof entry !== "object" || !entry.buildSettings) continue;
        const bid = String(entry.buildSettings.PRODUCT_BUNDLE_IDENTIFIER ?? "").replaceAll('"', "");
        if (bid === iosBundleId && entry.buildSettings.DEVELOPMENT_TEAM) {
          resolvedTeam = String(entry.buildSettings.DEVELOPMENT_TEAM);
          break;
        }
      }
    }

    for (const entry of Object.values(configs)) {
      if (!entry || typeof entry !== "object" || !entry.buildSettings) continue;
      const settings = entry.buildSettings;
      if (settings.IPHONEOS_DEPLOYMENT_TARGET) {
        settings.IPHONEOS_DEPLOYMENT_TARGET = deploymentTarget;
      }
      const bid = String(settings.PRODUCT_BUNDLE_IDENTIFIER ?? "").replaceAll('"', "");
      const infoPlist = String(settings.INFOPLIST_FILE ?? "").replaceAll('"', "");
      const isMain = Boolean(iosBundleId && bid === iosBundleId);
      const isExt =
        infoPlist.startsWith(`${SHARE_EXTENSION_TARGET}/`) || Boolean(extBundleId && bid === extBundleId);

      if (isMain || isExt) {
        settings.CODE_SIGN_STYLE = "Automatic";
        if (resolvedTeam) {
          settings.DEVELOPMENT_TEAM = resolvedTeam;
        }
      }
      if (isExt) {
        settings.INFOPLIST_KEY_CFBundleDisplayName = `"${name}"`;
      }
    }
    return mod;
  });

  config = withDangerousMod(config, [
    "ios",
    async (mod) => {
      const plistPath = path.join(mod.modRequest.platformProjectRoot, SHARE_EXTENSION_TARGET, "Info.plist");
      if (fs.existsSync(plistPath)) {
        const xml = fs.readFileSync(plistPath, "utf8");
        const updated = xml.replace(
          /<key>CFBundleDisplayName<\/key>\s*<string>[^<]*<\/string>/,
          `<key>CFBundleDisplayName</key>\n\t<string>${name}</string>`,
        );
        if (updated !== xml) {
          fs.writeFileSync(plistPath, updated, "utf8");
        }
      }
      return mod;
    },
  ]);

  return config;
}

module.exports = withShareExtensionPolish;
