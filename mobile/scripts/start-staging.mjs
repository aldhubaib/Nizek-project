// Metro for the installed Nizek Staging app, then open that app on the phone.
//
// A device build stores a packager address in ip.txt. React Native writes the
// Mac's numeric address there, so the phone keeps calling that number after the
// Mac moves networks. This replaces it with the Mac's Bonjour name
// (`LocalHostName.local`), which follows the current address on the same Wi-Fi.
// That refresh re-signs and reinstalls. It does not rebuild. A native change
// still needs `expo run:ios` against the device, never `npm run ios:staging`.

import { spawn, execFile, spawnSync } from "node:child_process";
import { createConnection } from "node:net";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const port = 8082;
const bundleId = "com.nizek.chat.staging";
// Aziz's iPhone. `devicectl` only launches a device that is plugged in or paired.
const deviceId = "00008110-00126C812188401E";

function packagerHost() {
  const name = spawnSync("scutil", ["--get", "LocalHostName"], { encoding: "utf8" }).stdout.trim();
  return name ? `${name}.local` : null;
}

function builtApp() {
  const derived = join(homedir(), "Library/Developer/Xcode/DerivedData");
  if (!existsSync(derived)) return null;
  for (const dir of readdirSync(derived)) {
    if (!dir.startsWith("NizekStaging-")) continue;
    const app = join(derived, dir, "Build/Products/Debug-iphoneos/NizekStaging.app");
    if (existsSync(join(app, "ip.txt"))) return app;
  }
  return null;
}

function commandText(result) {
  return `${result.stdout ?? ""}\n${result.stderr ?? ""}`;
}

function signingIdentity(app) {
  const result = spawnSync("codesign", ["-dvvv", app], { encoding: "utf8" });
  const line = commandText(result)
    .split("\n")
    .find((entry) => entry.startsWith("Authority="));
  return line ? line.slice("Authority=".length) : null;
}

function entitlements(target) {
  const result = spawnSync("codesign", ["-d", "--entitlements", ":-", target], { encoding: "utf8" });
  if (result.status !== 0 || !result.stdout.includes("plist")) {
    throw new Error(`could not read entitlements for ${target}`);
  }
  return result.stdout;
}

function installPackagerHost() {
  const host = packagerHost();
  const app = builtApp();
  if (!host || !app) return;
  const baked = readFileSync(join(app, "ip.txt"), "utf8").trim();
  if (baked === host) return;

  console.log(
    `[start:staging] The installed app looks for Metro at ${baked}. Updating it to ${host}, which follows this Mac when the address changes.`,
  );
  const stage = join(tmpdir(), "NizekStaging-repoint");
  rmSync(stage, { recursive: true, force: true });
  mkdirSync(stage);
  const copy = join(stage, "NizekStaging.app");
  cpSync(app, copy, { recursive: true });
  writeFileSync(join(copy, "ip.txt"), host);

  const identity = signingIdentity(app);
  if (!identity) throw new Error("the staging app has no signing identity");
  const shareEntitlements = join(stage, "share.entitlements");
  const appEntitlements = join(stage, "app.entitlements");
  writeFileSync(shareEntitlements, entitlements(join(app, "PlugIns/expo-sharing-extension.appex")));
  writeFileSync(appEntitlements, entitlements(app));

  const signShare = spawnSync(
    "codesign",
    ["--force", "--sign", identity, "--entitlements", shareEntitlements, join(copy, "PlugIns/expo-sharing-extension.appex")],
    { encoding: "utf8" },
  );
  if (signShare.status !== 0) throw new Error(commandText(signShare).trim() || "could not sign the share extension");
  const signApp = spawnSync(
    "codesign",
    ["--force", "--sign", identity, "--entitlements", appEntitlements, copy],
    { encoding: "utf8" },
  );
  if (signApp.status !== 0) throw new Error(commandText(signApp).trim() || "could not sign the app");

  const installed = spawnSync(
    "xcrun",
    ["devicectl", "device", "install", "app", "--device", deviceId, copy],
    { encoding: "utf8" },
  );
  if (installed.status !== 0) throw new Error(commandText(installed).trim() || "could not install on the phone");

  writeFileSync(join(app, "ip.txt"), host);
  console.log(`[start:staging] The phone will look for Metro at ${host}:${port}.`);
}

function openPhone() {
  console.log("[start:staging] Opening Nizek Staging on the phone.");
  execFile(
    "xcrun",
    ["devicectl", "device", "process", "launch", "--terminate-existing", "--device", deviceId, bundleId],
    (error, _stdout, stderr) => {
      if (!error) return;
      const detail = (stderr || error.message).trim().split("\n")[0];
      console.error(
        `[start:staging] Metro is on port ${port}. The phone did not open (${detail}). Open Nizek Staging by hand.`,
      );
    },
  );
}

if (process.argv.includes("--repoint-only")) {
  try {
    installPackagerHost();
    openPhone();
  } catch (error) {
    console.error(`[start:staging] ${error.message}`);
    process.exit(1);
  }
} else {
  const metro = spawn(
    process.execPath,
    [join(root, "node_modules/expo/bin/cli"), "start", "--port", String(port)],
    {
      cwd: root,
      stdio: "inherit",
      env: { ...process.env, APP_VARIANT: "staging" },
    },
  );

  function stop(signal) {
    if (!metro.killed) metro.kill(signal);
  }

  process.on("SIGINT", () => stop("SIGINT"));
  process.on("SIGTERM", () => stop("SIGTERM"));
  metro.on("exit", (code, signal) => {
    process.exit(code ?? (signal ? 1 : 0));
  });

  function portOpen() {
    return new Promise((resolve) => {
      const socket = createConnection({ port, host: "127.0.0.1" });
      const done = (open) => {
        socket.destroy();
        resolve(open);
      };
      socket.once("connect", () => done(true));
      socket.once("error", () => done(false));
    });
  }

  async function whenMetroListens() {
    const deadline = Date.now() + 60_000;
    while (Date.now() < deadline) {
      if (metro.exitCode != null) return false;
      if (await portOpen()) return true;
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
    return false;
  }

  whenMetroListens().then((ready) => {
    if (!ready) return;
    try {
      installPackagerHost();
    } catch (error) {
      console.error(`[start:staging] Left the installed address in place (${error.message}).`);
    }
    openPhone();
  });
}
