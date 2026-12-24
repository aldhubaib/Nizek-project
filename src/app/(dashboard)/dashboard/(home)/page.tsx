import { requireUser } from "@/lib/auth";
import { isClientUser } from "@/lib/client-chat";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { activeProjectFilter } from "@/lib/project-filters";
import { projectIdleDays } from "@/lib/project-attention";
import { countUnreadInboxChats } from "@/lib/inbox-unread";
import { PageHeader, PageName } from "@/components/page-header";
import { PageBody } from "@/components/page-body";
import { getManagerOverview } from "@/actions/overview";
import { DeliverySection } from "../overview/overview-client";
import { DashboardClient } from "../dashboard-client";

/**
 * The dashboard, in two halves.
 *
 * Everyone gets the personal half — their tasks, their sprints, their
 * deadlines. System admins get the delivery half underneath it: the portfolio
 * view of every project. They are one page rather than two because a manager
 * was otherwise reading their own tasks in one place and everyone else's work
 * in another.
 */
export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ project?: string }>;
}) {
  const user = await requireUser();
  if (isClientUser(user)) redirect("/dashboard/messages");

  const userId = user.id;
  const now = new Date();

  const { project } = await searchParams;
  const seesOverview = user.systemRole === "ADMIN";

  const [
    myTasks,
    unreadCount,
    myProjects,
    activeSprints,
    idleProjectRows,
    upcomingDeadlines,
    overview,
  ] = await Promise.all([
    prisma.task.findMany({
      where: {
        assigneeId: userId,
        archivedAt: null,
        stage: { in: ["TODO", "IN_DEVELOPMENT", "INTERNAL_REVIEW"] },
      },
      select: {
        id: true,
        title: true,
        taskNumber: true,
        taskType: true,
        stage: true,
        estimatedMinutes: true,
        updatedAt: true,
        projectId: true,
        project: { select: { name: true } },
      },
      orderBy: { updatedAt: "desc" },
      take: 20,
    }),

    countUnreadInboxChats(userId),

    prisma.projectMember.findMany({
      where: { userId },
      select: {
        project: {
          select: {
            id: true,
            name: true,
            logoUrl: true,
            _count: {
              select: {
                tasks: { where: { archivedAt: null, stage: { not: "DONE" } } },
              },
            },
            sprints: {
              where: { status: "ACTIVE" },
              select: {
                id: true,
                name: true,
                endDate: true,
                _count: { select: { tasks: true } },
              },
              take: 1,
            },
          },
        },
      },
    }),

    prisma.sprint.findMany({
      where: {
        status: "ACTIVE",
        project: {
          AND: [
            { members: { some: { userId } } },
            activeProjectFilter(),
          ],
        },
      },
      select: {
        id: true,
        name: true,
        startDate: true,
        endDate: true,
        status: true,
        project: { select: { id: true, name: true } },
        _count: { select: { tasks: true } },
      },
      orderBy: { endDate: "asc" },
    }),

    prisma.project.findMany({
      where: {
        AND: [
          { members: { some: { userId } } },
          activeProjectFilter(),
          { sprints: { none: { status: "ACTIVE" } } },
        ],
      },
      select: {
        id: true,
        name: true,
        createdAt: true,
        _count: {
          select: {
            tasks: { where: { archivedAt: null, stage: { not: "DONE" } } },
          },
        },
        sprints: {
          where: { completedAt: { not: null } },
          orderBy: { completedAt: "desc" },
          take: 1,
          select: { completedAt: true },
        },
      },
    }),

    prisma.meetingNote.findMany({
      where: {
        noteType: "DEADLINE",
        completedAt: null,
        dueDate: { gte: now },
        project: { members: { some: { userId } } },
      },
      select: {
        id: true,
        title: true,
        dueDate: true,
        projectId: true,
        project: { select: { name: true } },
      },
      orderBy: { dueDate: "asc" },
      take: 5,
    }),

    seesOverview ? getManagerOverview(project) : Promise.resolve(null),
  ]);

  const stageBreakdown: Record<string, number> = {};
  for (const t of myTasks) {
    stageBreakdown[t.stage] = (stageBreakdown[t.stage] ?? 0) + 1;
  }

  const projects = myProjects.map((pm) => ({
    id: pm.project.id,
    name: pm.project.name,
    logoUrl: pm.project.logoUrl,
    openTasks: pm.project._count.tasks,
    activeSprint: pm.project.sprints[0]
      ? {
          name: pm.project.sprints[0].name,
          endDate: pm.project.sprints[0].endDate.toISOString(),
          taskCount: pm.project.sprints[0]._count.tasks,
        }
      : null,
  }));

  const idleProjects = idleProjectRows
    .map((p) => {
      const lastEnded = p.sprints[0]?.completedAt ?? null;
      return {
        id: p.id,
        name: p.name,
        openTasks: p._count.tasks,
        hasClosedSprint: lastEnded !== null,
        daysIdle: projectIdleDays(
          { lastSprintEndedAt: lastEnded, createdAt: p.createdAt },
          now.getTime(),
        ),
      };
    })
    .sort((a, b) => b.daysIdle - a.daysIdle || a.name.localeCompare(b.name));

  return (
    <div>
      <PageHeader>
        <PageName>Dashboard</PageName>
      </PageHeader>

      <PageBody className="flex flex-col gap-6 py-6 pb-16">
        <DashboardClient
          userName={user.name || "there"}
          unreadCount={unreadCount}
          nowIso={now.toISOString()}
          myTasks={myTasks.map((t) => ({
            ...t,
            taskType: t.taskType as string,
            updatedAt: t.updatedAt.toISOString(),
            projectName: t.project.name,
          }))}
          stageBreakdown={stageBreakdown}
          projects={projects}
          activeSprints={activeSprints.map((s) => ({
            ...s,
            startDate: s.startDate.toISOString(),
            endDate: s.endDate.toISOString(),
            projectName: s.project.name,
            projectId: s.project.id,
            taskCount: s._count.tasks,
          }))}
          idleProjects={idleProjects}
          upcomingDeadlines={upcomingDeadlines.map((d) => ({
            ...d,
            dueDate: d.dueDate!.toISOString(),
            projectName: d.project.name,
          }))}
        />

        {overview && <DeliverySection overview={overview} />}
      </PageBody>
    </div>
  );
}
