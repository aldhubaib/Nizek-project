import { createAuthEndpoint } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import type { BetterAuthPlugin } from "better-auth";
import { consumeHandoff } from "@/lib/panel-handoff";
import { redisHandoffStore } from "@/lib/panel-handoff-store";
import * as z from "zod";

/**
 * GET /api/auth/panel-handoff?token=… turns a single-use handoff into the
 * same session cookie a Google sign-in sets, then redirects to the path the
 * phone asked for. The sheet that opens this URL has no keychain cookie.
 */
export function panelHandoffPlugin(): BetterAuthPlugin {
  return {
    id: "panel-handoff",
    endpoints: {
      redeemPanelHandoff: createAuthEndpoint(
        "/panel-handoff",
        {
          method: "GET",
          query: z.object({
            token: z.string().optional(),
          }),
        },
        async (ctx) => {
          const grant = ctx.query.token
            ? await consumeHandoff(redisHandoffStore(), ctx.query.token)
            : null;
          if (!grant) throw ctx.redirect("/sign-in");
          const user = await ctx.context.internalAdapter.findUserById(grant.userId);
          if (!user) throw ctx.redirect("/sign-in");
          const session = await ctx.context.internalAdapter.createSession(user.id);
          if (!session) throw ctx.redirect("/sign-in");
          await setSessionCookie(ctx, { session, user });
          throw ctx.redirect(grant.path);
        },
      ),
    },
  };
}
