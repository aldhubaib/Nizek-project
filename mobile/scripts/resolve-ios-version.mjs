#!/usr/bin/env node
// Resolves whether an iOS native build is needed and what CFBundleShortVersionString
// (expo.version) to use so App Store Connect never rejects a submission with
// "Invalid Pre-Release Train (90186)" / "must contain a higher version (90062)".
//
// Env vars (EAS production secrets):
//   ASC_KEY_ID, ASC_ISSUER_ID, ASC_PRIVATE_KEY_B64
// Optional env vars (from get_ios_build job outputs):
//   EXISTING_BUILD_ID          - build_id found for current fingerprint (empty if none)
//   EXISTING_APP_VERSION       - app_version of that build (e.g. "1.0.1")
//   EXISTING_APP_BUILD_VERSION - app_build_version of that build (e.g. "4")
//
// Prints JSON to stdout: { "needs_build": "true" | "false", "version": "1.0.2" }

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const appJson = JSON.parse(fs.readFileSync(path.join(root, "app.json"), "utf8"));
const easJson = JSON.parse(fs.readFileSync(path.join(root, "eas.json"), "utf8"));

const BASE_VERSION = appJson.expo.version || "1.0.0";
const APP_ID = process.env.ASC_APP_ID?.trim() || easJson.submit?.production?.ios?.ascAppId;
const KEY_ID = process.env.ASC_KEY_ID?.trim();
const ISSUER_ID = process.env.ASC_ISSUER_ID?.trim();
const PRIVATE_KEY_B64 = process.env.ASC_PRIVATE_KEY_B64?.trim();

function cleanEnv(val) {
  const s = val?.trim() || "";
  return s.includes("${{") ? "" : s;
}

const EXISTING_BUILD_ID = cleanEnv(process.env.EXISTING_BUILD_ID);
const EXISTING_APP_VERSION = cleanEnv(process.env.EXISTING_APP_VERSION);
const EXISTING_APP_BUILD_VERSION = cleanEnv(process.env.EXISTING_APP_BUILD_VERSION);

const BASE_URL = "https://api.appstoreconnect.apple.com/v1";

// Version states where Apple has permanently closed the train for new uploads.
const CLOSED_STATES = new Set([
  "READY_FOR_SALE",
  "READY_FOR_DISTRIBUTION",
  "PROCESSING_FOR_APP_STORE",
  "PENDING_APPLE_RELEASE",
  "PENDING_DEVELOPER_RELEASE",
  "REPLACED_WITH_NEW_VERSION",
  "REMOVED_FROM_SALE",
  "DEVELOPER_REMOVED_FROM_SALE",
]);

function parseSemver(v) {
  const parts = String(v)
    .trim()
    .split(".")
    .map((n) => Number.parseInt(n, 10));
  return [parts[0] || 0, parts[1] || 0, parts[2] || 0];
}

function compareSemver(a, b) {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  for (let i = 0; i < 3; i += 1) {
    if (pa[i] !== pb[i]) return pa[i] - pb[i];
  }
  return 0;
}

function bumpPatch(v) {
  const [maj, min, pat] = parseSemver(v);
  return `${maj}.${min}.${pat + 1}`;
}

function b64url(input) {
  return Buffer.from(input)
    .toString("base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

function makeJwt(privateKey) {
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: "ES256", kid: KEY_ID, typ: "JWT" }));
  const payload = b64url(
    JSON.stringify({ iss: ISSUER_ID, iat: now, exp: now + 900, aud: "appstoreconnect-v1" }),
  );
  const sig = crypto.sign("sha256", Buffer.from(`${header}.${payload}`), {
    key: privateKey,
    dsaEncoding: "ieee-p1363",
  });
  return `${header}.${payload}.${b64url(sig)}`;
}

async function asc(privateKey, urlPath) {
  const res = await fetch(`${BASE_URL}${urlPath}`, {
    headers: {
      Authorization: `Bearer ${makeJwt(privateKey)}`,
      "Content-Type": "application/json",
    },
  });
  const text = await res.text();
  const json = text ? JSON.parse(text) : null;
  if (!res.ok) {
    const detail = json?.errors?.map((e) => `${e.code}: ${e.detail || e.title}`).join("; ") || text;
    throw new Error(`ASC GET ${urlPath} failed (${res.status}): ${detail}`);
  }
  return json;
}

async function main() {
  if (!APP_ID || !KEY_ID || !ISSUER_ID || !PRIVATE_KEY_B64) {
    console.error("[resolve-ios-version] ASC credentials not set; falling back to app.json version.");
    process.stdout.write(
      JSON.stringify({ needs_build: EXISTING_BUILD_ID ? "false" : "true", version: BASE_VERSION }),
    );
    return;
  }

  const privateKey = Buffer.from(PRIVATE_KEY_B64, "base64").toString("utf8");

  // If EAS found a build matching the fingerprint, verify it actually reached App Store Connect.
  // If a previous submission failed (e.g. closed train 90186), it won't exist in ASC and we must rebuild.
  let needsBuild = !EXISTING_BUILD_ID;
  if (EXISTING_BUILD_ID && EXISTING_APP_VERSION && EXISTING_APP_BUILD_VERSION) {
    const buildsRes = await asc(
      privateKey,
      `/builds?filter[app]=${APP_ID}&filter[preReleaseVersion.version]=${encodeURIComponent(
        EXISTING_APP_VERSION,
      )}&filter[version]=${encodeURIComponent(EXISTING_APP_BUILD_VERSION)}&limit=1`,
    );
    const existsOnAsc = (buildsRes.data?.length ?? 0) > 0;
    if (!existsOnAsc) {
      console.error(
        `[resolve-ios-version] EAS build ${EXISTING_BUILD_ID} (${EXISTING_APP_VERSION} #${EXISTING_APP_BUILD_VERSION}) is not on App Store Connect; forcing rebuild.`,
      );
      needsBuild = true;
    } else {
      console.error(
        `[resolve-ios-version] EAS build ${EXISTING_BUILD_ID} (${EXISTING_APP_VERSION} #${EXISTING_APP_BUILD_VERSION}) exists on App Store Connect; OTA update is safe.`,
      );
    }
  }

  let resolvedVersion = BASE_VERSION;
  if (needsBuild) {
    const versionsRes = await asc(
      privateKey,
      `/apps/${APP_ID}/appStoreVersions?filter[platform]=IOS&limit=50`,
    );
    let highestClosed = null;
    for (const v of versionsRes.data ?? []) {
      const state = v.attributes?.appStoreState;
      const ver = v.attributes?.versionString;
      if (!ver || !CLOSED_STATES.has(state)) continue;
      if (!highestClosed || compareSemver(ver, highestClosed) > 0) {
        highestClosed = ver;
      }
    }
    if (highestClosed && compareSemver(resolvedVersion, highestClosed) <= 0) {
      resolvedVersion = bumpPatch(highestClosed);
      console.error(
        `[resolve-ios-version] app.json version ${BASE_VERSION} <= highest closed ASC train ${highestClosed}; bumped to ${resolvedVersion}.`,
      );
    } else {
      console.error(
        `[resolve-ios-version] Using version ${resolvedVersion} (highest closed ASC train: ${highestClosed ?? "none"}).`,
      );
    }
  }

  process.stdout.write(
    JSON.stringify({ needs_build: needsBuild ? "true" : "false", version: resolvedVersion }),
  );
}

main().catch((err) => {
  console.error(`[resolve-ios-version] ${err.message}`);
  process.exit(1);
});
