import type { ReactNode } from "react";
import { Suspense } from "react";
import { requireUser } from "@/lib/auth";
import { getInboxThreads } from "@/actions/messages";
import { isClientUser } from "@/lib/client-chat";
import { ThreadSidebar, MessagesMain } from "./messages-client";
import { InboxSkeleton } from "@/components/route-skeletons";

export default function MessagesLayout({
  children,
}: {
  children: ReactNode;
}) {
  // Sync wrapper so the inbox skeleton paints immediately while threads load.
  return (
    <Suspense fallback={<InboxSkeleton />}>
      <MessagesLayoutInner>{children}</MessagesLayoutInner>
    </Suspense>
  );
}

async function MessagesLayoutInner({
  children,
}: {
  children: ReactNode;
}) {
  const [user, threads] = await Promise.all([requireUser(), getInboxThreads()]);
  const isClient = isClientUser(user);
  const isSystemAdmin = user.systemRole === "ADMIN";

  // Normal page inside the dashboard shell (app sidebar stays visible). The
  // shell hides its mobile header on inbox routes, so full height everywhere.
  return (
    <div className="flex h-full min-h-0 flex-1 overflow-hidden text-foreground">
      <ThreadSidebar
        threads={threads}
        isClient={isClient}
        isSystemAdmin={isSystemAdmin}
      />
      <MessagesMain>{children}</MessagesMain>
    </div>
  );
}
