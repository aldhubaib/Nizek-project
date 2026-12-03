import type { NextRequest } from "next/server";
import { requireUser } from "@/lib/auth";
import { mobileRoute, readJson } from "@/lib/mobile/route";
import { issueHandoff, safePanelPath } from "@/lib/panel-handoff";
import { redisHandoffStore } from "@/lib/panel-handoff-store";

export const runtime = "nodejs";

/**
 * The native app holds the session in the keychain. The in-app browser does
 * not. This mints a one-time URL that route can open; /api/auth/panel-handoff
 * turns it into the normal web session cookie.
 */
export const POST = mobileRoute(async (req: NextRequest) => {
  const user = await requireUser();
  const body = await readJson<{ path?: unknown }>(req);
  const path = safePanelPath(body.path);
  if (!path) throw new Error("Invalid path");
  const token = await issueHandoff(redisHandoffStore(), { userId: user.id, path });
  const origin = (process.env.NEXT_PUBLIC_APP_URL ?? new URL(req.url).origin).replace(/\/+$/, "");
  return { url: `${origin}/api/auth/panel-handoff?token=${encodeURIComponent(token)}` };
});
