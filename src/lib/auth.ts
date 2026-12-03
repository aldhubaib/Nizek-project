import { headers, cookies } from "next/headers";
import { prisma } from "@/lib/prisma";
import { auth } from "@/lib/auth-server";
import { cache } from "react";
import { applyPendingInvite, logPendingInviteError } from "@/lib/pending-invite";
import { withEffectiveClientRole } from "@/lib/client-role";

export { acceptPendingInvitations, applyPendingInvite } from "@/lib/pending-invite";

export const IMPERSONATE_COOKIE = "impersonate_user_id";

/**
 * Get the current Better Auth session. Returns null if not authenticated.
 * Cached per-request via React cache().
 */
export const getSession = cache(async () => {
  const session = await auth.api.getSession({
    headers: await headers(),
  });
  return session;
});

const INVITE_CHECK_TTL_MS = 60_000;
const inviteCheckedAt = new Map<string, number>();

export const getRealUser = cache(async () => {
  const session = await getSession();
  if (!session?.user) return null;

  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
  });
  if (!user) return null;

  const now = Date.now();
  const lastCheck = inviteCheckedAt.get(user.id) ?? 0;
  if (now - lastCheck >= INVITE_CHECK_TTL_MS) {
    try {
      const { userMutated } = await applyPendingInvite(user.id, user.email);
      inviteCheckedAt.set(user.id, now);
      if (inviteCheckedAt.size > 500) {
        for (const [k, ts] of inviteCheckedAt) {
          if (now - ts >= INVITE_CHECK_TTL_MS) inviteCheckedAt.delete(k);
        }
      }
      if (userMutated) {
        return prisma.user.findUnique({ where: { id: user.id } });
      }
    } catch (error) {
      logPendingInviteError("Reconciliation on session failed; will retry next request", {
        userId: user.id,
        email: user.email,
        error,
      });
    }
  }

  return user;
});

export const getCurrentUser = cache(async () => {
  const real = await getRealUser();
  if (!real) return null;
  if (real.systemRole !== "ADMIN") return withEffectiveClientRole(real);

  const targetId = (await cookies()).get(IMPERSONATE_COOKIE)?.value;
  if (!targetId || targetId === real.id) return real;

  const target = await prisma.user.findUnique({ where: { id: targetId } });
  if (!target || target.blocked) return real;
  return withEffectiveClientRole(target);
});

export const getImpersonation = cache(async () => {
  const [real, effective] = await Promise.all([getRealUser(), getCurrentUser()]);
  if (!real || !effective || real.id === effective.id) return null;
  return {
    realName: real.name ?? real.email,
    targetId: effective.id,
    targetName: effective.name ?? effective.email,
  };
});

export async function requireUser() {
  const user = await getCurrentUser();
  if (!user) throw new Error("Unauthorized");
  if (user.blocked) throw new Error("ACCOUNT_BLOCKED");
  return user;
}

/**
 * True while an admin is using "view as". `requireUser()` resolves to the
 * person being viewed, so anything that WRITES on their behalf — read cursors,
 * notification read flags, push registrations — must check this first, or an
 * admin opening a chat silently clears that person's unread state everywhere.
 */
export async function isImpersonating(): Promise<boolean> {
  return (await getImpersonation()) !== null;
}

/**
 * A read that only staff may make.
 *
 * Server actions are callable by any signed-in user who knows the action id, so
 * "no client screen calls this" is not the same as "no client can call it".
 * Actions that hand back the team's roster or internal discussion use this, so
 * a client cannot read them by calling the action directly. `requireUser` has
 * already resolved the effective role, so a client seat counts as a client here.
 */
export async function requireStaffUser() {
  const user = await requireUser();
  if (user.systemRole === "CLIENT") throw new Error("Not authorized");
  return user;
}

/**
 * True when the user has no profile photo. We check our own DB field
 * instead of relying on Clerk's hasImage.
 */
export async function needsProfilePhoto(): Promise<boolean> {
  const impersonation = await getImpersonation();
  if (impersonation) return false;
  const user = await getRealUser();
  if (!user) return false;
  return !user.imageUrl;
}

export const requireProjectMember = cache(async (projectId: string) => {
  const user = await requireUser();

  const member = await prisma.projectMember.findUnique({
    where: { userId_projectId: { userId: user.id, projectId } },
    include: { projectRole: true },
  });

  if (user.systemRole === "ADMIN") {
    return {
      user,
      member: member ?? {
        id: "admin-virtual",
        role: "ADMIN" as const,
        roleId: null,
        userId: user.id,
        projectId,
        createdAt: new Date(),
        projectRole: null,
        canInviteMembers: true,
        canInviteClients: true,
      },
    };
  }

  if (!member) throw new Error("Not a member of this project");
  return { user, member };
});

export async function requireProjectRole(projectId: string, roles: string[]) {
  const { user, member } = await requireProjectMember(projectId);
  if (user.systemRole === "ADMIN") return { user, member };
  if (!roles.includes(member.role))
    throw new Error("Insufficient permissions");
  return { user, member };
}
