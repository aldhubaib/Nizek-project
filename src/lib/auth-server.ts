import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { nextCookies } from "better-auth/next-js";
import { APIError } from "better-auth/api";
import { expo } from "@better-auth/expo";
import { prisma } from "@/lib/prisma";
import { applyPendingInvite, logPendingInviteError } from "@/lib/pending-invite";
import { joinDisplayName } from "@/lib/display-name";
import { localDevLoginPlugin } from "@/lib/local-dev-login-plugin";
import { panelHandoffPlugin } from "@/lib/panel-handoff-plugin";
import { trustedMobileSchemes } from "@/lib/mobile/scheme";

// The React Native app (./mobile) signs in through the same Google OAuth
// client. After Google, Better Auth deep-links back into the app, so the app's
// URL scheme must be a trusted origin (the staging build has its own scheme;
// see trustedMobileSchemes). `exp://` is Expo's development scheme (Expo Go /
// dev client on a LAN IP) and is only trusted outside production.
const mobileTrustedOrigins = [
  ...trustedMobileSchemes().flatMap((scheme) => [`${scheme}://`, `${scheme}://*`]),
  ...(process.env.NODE_ENV === "production"
    ? []
    : ["exp://", "exp://**", "exp://*:*/**"]),
];

export const auth = betterAuth({
  baseURL: process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000",
  secret: process.env.BETTER_AUTH_SECRET,
  trustedOrigins: mobileTrustedOrigins,

  database: prismaAdapter(prisma, {
    provider: "postgresql",
  }),

  session: {
    modelName: "AuthSession",
    expiresIn: 60 * 60 * 24 * 365, // 1 year
    updateAge: 60 * 60 * 24, // refresh daily
    cookieCache: {
      enabled: true,
      maxAge: 5 * 60, // 5 min signed cookie cache avoids DB session lookup on every request
    },
  },

  socialProviders: {
    google: {
      clientId: process.env.GOOGLE_CLIENT_ID!,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
      prompt: "select_account",
    },
  },

  user: {
    modelName: "User",
    fields: {
      image: "imageUrl",
    },
    additionalFields: {
      systemRole: {
        type: "string",
        required: false,
        defaultValue: "DEVELOPER",
        input: false,
        returned: true,
      },
      blocked: {
        type: "boolean",
        required: false,
        defaultValue: false,
        input: false,
        returned: true,
      },
      clerkId: {
        type: "string",
        required: false,
        input: false,
        returned: false,
      },
      gender: {
        type: "string",
        required: false,
        input: false,
        returned: true,
      },
    },
  },

  account: {
    modelName: "Account",
    // Pre-provisioned invitees (admin "view as" before first Google login)
    // share the same User row. Google must be trusted so the later real
    // sign-in links instead of failing on the unique email.
    accountLinking: {
      enabled: true,
      trustedProviders: ["google"],
    },
  },

  databaseHooks: {
    user: {
      create: {
        before: async (user) => {
          const email = user.email.toLowerCase().trim();
          const allowed = await prisma.allowedEmail.findUnique({ where: { email } });
          if (!allowed) {
            throw new APIError("FORBIDDEN", {
              message: "Access is restricted to approved accounts only.",
            });
          }

          const pending = await prisma.pendingTeamInvite.findFirst({
            where: { email: { equals: email, mode: "insensitive" } },
          });
          let inviteName = joinDisplayName(pending?.firstName, pending?.lastName);
          if (!inviteName) {
            const projectInvite = await prisma.invitation.findFirst({
              where: {
                email: { equals: email, mode: "insensitive" },
                status: "PENDING",
                name: { not: null },
              },
              select: { name: true },
              orderBy: { createdAt: "desc" },
            });
            inviteName = projectInvite?.name?.trim() ?? "";
          }

          return {
            data: {
              ...user,
              email,
              ...(inviteName ? { name: inviteName } : {}),
              ...(pending ? { systemRole: pending.systemRole } : {}),
              ...(pending?.gender ? { gender: pending.gender } : {}),
            },
          };
        },
        after: async (user) => {
          try {
            await applyPendingInvite(user.id, user.email.toLowerCase().trim());
          } catch (error) {
            logPendingInviteError(
              "Post-create assignment failed; will retry on next signed-in request",
              { userId: user.id, email: user.email, error },
            );
          }
        },
      },
    },
    session: {
      create: {
        before: async (session) => {
          const user = await prisma.user.findUnique({
            where: { id: session.userId },
            select: { blocked: true },
          });
          if (user?.blocked) return false;
          return { data: session };
        },
      },
    },
  },

  // `expo()` must come before `nextCookies()`: it rewrites the OAuth callback
  // into an app deep link and hands the session cookie to the app.
  plugins: [localDevLoginPlugin(), panelHandoffPlugin(), expo(), nextCookies()],
});

export type Session = typeof auth.$Infer.Session;
