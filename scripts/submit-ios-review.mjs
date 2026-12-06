#!/usr/bin/env node
// Headlessly attaches the latest processed iOS build to the matching App Store
// version (creating it with releaseType=AFTER_APPROVAL if needed) and submits
// it for Apple App Review via the App Store Connect REST API.
//
// Required env vars (configured as EAS production secrets):
//   ASC_KEY_ID          - App Store Connect API Key ID
//   ASC_ISSUER_ID       - App Store Connect Issuer ID
//   ASC_PRIVATE_KEY_B64 - Base64-encoded contents of AuthKey_<KEY_ID>.p8
// Optional env vars:
//   ASC_APP_ID          - Defaults to eas.json submit.production.ios.ascAppId
//   ASC_WHATS_NEW       - Release notes if en-US whatsNew is empty

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const appJson = JSON.parse(fs.readFileSync(path.join(root, "app.json"), "utf8"));
const easJson = JSON.parse(fs.readFileSync(path.join(root, "eas.json"), "utf8"));

const VERSION = process.env.ASC_VERSION?.trim() || appJson.expo.version;
const APP_ID = process.env.ASC_APP_ID?.trim() || easJson.submit?.production?.ios?.ascAppId;
const KEY_ID = process.env.ASC_KEY_ID?.trim();
const ISSUER_ID = process.env.ASC_ISSUER_ID?.trim();
const PRIVATE_KEY_B64 = process.env.ASC_PRIVATE_KEY_B64?.trim();
const DEFAULT_WHATS_NEW =
  process.env.ASC_WHATS_NEW?.trim() || "Bug fixes and performance improvements.";

if (!APP_ID || !KEY_ID || !ISSUER_ID || !PRIVATE_KEY_B64) {
  console.error(
    "[submit-ios-review] Missing required env vars (ASC_KEY_ID, ASC_ISSUER_ID, ASC_PRIVATE_KEY_B64).",
  );
  process.exit(1);
}

const PRIVATE_KEY = Buffer.from(PRIVATE_KEY_B64, "base64").toString("utf8");
const BASE_URL = "https://api.appstoreconnect.apple.com/v1";

function b64url(input) {
  return Buffer.from(input)
    .toString("base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

function makeJwt() {
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: "ES256", kid: KEY_ID, typ: "JWT" }));
  const payload = b64url(
    JSON.stringify({ iss: ISSUER_ID, iat: now, exp: now + 900, aud: "appstoreconnect-v1" }),
  );
  const sig = crypto.sign("sha256", Buffer.from(`${header}.${payload}`), {
    key: PRIVATE_KEY,
    dsaEncoding: "ieee-p1363",
  });
  return `${header}.${payload}.${b64url(sig)}`;
}

async function asc(method, urlPath, body) {
  const res = await fetch(`${BASE_URL}${urlPath}`, {
    method,
    headers: {
      Authorization: `Bearer ${makeJwt()}`,
      "Content-Type": "application/json",
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  const json = text ? JSON.parse(text) : null;
  if (!res.ok) {
    const detail = json?.errors?.map((e) => `${e.code}: ${e.detail || e.title}`).join("; ") || text;
    throw new Error(`ASC ${method} ${urlPath} failed (${res.status}): ${detail}`);
  }
  return json;
}

const EDITABLE_STATES = new Set([
  "PREPARE_FOR_SUBMISSION",
  "DEVELOPER_REJECTED",
  "REJECTED",
  "METADATA_REJECTED",
]);
const ALREADY_SUBMITTED_STATES = new Set([
  "WAITING_FOR_REVIEW",
  "IN_REVIEW",
  "PENDING_APPLE_RELEASE",
  "PENDING_DEVELOPER_RELEASE",
  "READY_FOR_DISTRIBUTION",
  "READY_FOR_SALE",
]);

async function ensureVersion() {
  const res = await asc(
    "GET",
    `/apps/${APP_ID}/appStoreVersions?filter[platform]=IOS&filter[versionString]=${encodeURIComponent(VERSION)}&limit=5`,
  );
  const existing = res.data?.[0];
  if (existing) {
    const state = existing.attributes?.appStoreState;
    console.log(`[submit-ios-review] Found existing iOS version ${VERSION} (${existing.id}, state=${state})`);
    if (ALREADY_SUBMITTED_STATES.has(state)) {
      console.log(`[submit-ios-review] Version ${VERSION} is already in state ${state}. Nothing to submit.`);
      return { version: existing, alreadySubmitted: true };
    }
    if (!EDITABLE_STATES.has(state)) {
      throw new Error(`Version ${VERSION} is in non-editable state: ${state}`);
    }
    if (existing.attributes?.releaseType !== "AFTER_APPROVAL") {
      await asc("PATCH", `/appStoreVersions/${existing.id}`, {
        data: {
          type: "appStoreVersions",
          id: existing.id,
          attributes: { releaseType: "AFTER_APPROVAL" },
        },
      });
    }
    return { version: existing, alreadySubmitted: false };
  }

  console.log(`[submit-ios-review] Creating iOS version ${VERSION} (releaseType=AFTER_APPROVAL)...`);
  const created = await asc("POST", "/appStoreVersions", {
    data: {
      type: "appStoreVersions",
      attributes: {
        platform: "IOS",
        versionString: VERSION,
        releaseType: "AFTER_APPROVAL",
      },
      relationships: {
        app: { data: { type: "apps", id: APP_ID } },
      },
    },
  });
  return { version: created.data, alreadySubmitted: false };
}

async function waitForProcessedBuild() {
  const deadline = Date.now() + 18 * 60 * 1000;
  let attempt = 0;
  while (Date.now() < deadline) {
    attempt += 1;
    const res = await asc(
      "GET",
      `/builds?filter[app]=${APP_ID}&filter[preReleaseVersion.version]=${encodeURIComponent(VERSION)}&sort=-uploadedDate&limit=5`,
    );
    const builds = res.data ?? [];
    const valid = builds.find((b) => b.attributes?.processingState === "VALID");
    if (valid) {
      console.log(
        `[submit-ios-review] Found VALID build #${valid.attributes.version} (${valid.id}) for ${VERSION}.`,
      );
      return valid;
    }
    const latest = builds[0];
    const state = latest ? `#${latest.attributes?.version} (${latest.attributes?.processingState})` : "none yet";
    console.log(`[submit-ios-review] Waiting for Apple to process ${VERSION} build (attempt ${attempt}, latest=${state})...`);
    await new Promise((r) => setTimeout(r, 20_000));
  }
  throw new Error(`Timed out waiting for a VALID App Store Connect build for ${VERSION}.`);
}

async function ensureWhatsNew(versionId) {
  const locs = await asc("GET", `/appStoreVersions/${versionId}/appStoreVersionLocalizations?limit=20`);
  for (const loc of locs.data ?? []) {
    if (!loc.attributes?.whatsNew?.trim()) {
      console.log(`[submit-ios-review] Setting default whatsNew on localization ${loc.attributes?.locale}...`);
      await asc("PATCH", `/appStoreVersionLocalizations/${loc.id}`, {
        data: {
          type: "appStoreVersionLocalizations",
          id: loc.id,
          attributes: { whatsNew: DEFAULT_WHATS_NEW },
        },
      });
    }
  }
}

async function submitVersionForReview(versionId) {
  // Reuse an open UNRESOLVED_ISSUES / READY_FOR_REVIEW submission if one exists, else create one.
  const existing = await asc(
    "GET",
    `/apps/${APP_ID}/reviewSubmissions?filter[platform]=IOS&filter[state]=READY_FOR_REVIEW,UNRESOLVED_ISSUES&limit=5`,
  );
  let submissionId = existing.data?.[0]?.id;

  if (!submissionId) {
    const created = await asc("POST", "/reviewSubmissions", {
      data: {
        type: "reviewSubmissions",
        attributes: { platform: "IOS" },
        relationships: {
          app: { data: { type: "apps", id: APP_ID } },
        },
      },
    });
    submissionId = created.data.id;
  }

  // Ensure the version is attached to the review submission.
  const items = await asc("GET", `/reviewSubmissions/${submissionId}/items?limit=20`);
  const alreadyLinked = (items.data ?? []).some(
    (item) => item.relationships?.appStoreVersion?.data?.id === versionId,
  );
  if (!alreadyLinked) {
    await asc("POST", "/reviewSubmissionItems", {
      data: {
        type: "reviewSubmissionItems",
        relationships: {
          reviewSubmission: { data: { type: "reviewSubmissions", id: submissionId } },
          appStoreVersion: { data: { type: "appStoreVersions", id: versionId } },
        },
      },
    });
  }

  // Confirm submission to Apple App Review.
  await asc("PATCH", `/reviewSubmissions/${submissionId}`, {
    data: {
      type: "reviewSubmissions",
      id: submissionId,
      attributes: { submitted: true },
    },
  });
  console.log(`[submit-ios-review] Submitted iOS ${VERSION} (${versionId}) to Apple App Review (submission=${submissionId}).`);
}

async function main() {
  console.log(`[submit-ios-review] Preparing App Store Review submission for app ${APP_ID}, version ${VERSION}...`);
  const { version, alreadySubmitted } = await ensureVersion();
  if (alreadySubmitted) return;

  const build = await waitForProcessedBuild();

  await asc("PATCH", `/appStoreVersions/${version.id}/relationships/build`, {
    data: { type: "builds", id: build.id },
  });
  console.log(`[submit-ios-review] Attached build #${build.attributes.version} to version ${VERSION}.`);

  await ensureWhatsNew(version.id);
  await submitVersionForReview(version.id);
}

main().catch((err) => {
  console.error(`[submit-ios-review] ${err.message}`);
  process.exit(1);
});
