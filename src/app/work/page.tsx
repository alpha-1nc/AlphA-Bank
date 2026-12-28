import { prisma } from "@/lib/prisma";
import { getCurrentUserId } from "@/lib/auth";
import { normalizeWorkplacesForClient } from "@/lib/workplace-client";
import { isMonthlyWorkplace } from "@/lib/workplace-type";
import { addRefreshGrants } from "@/lib/oncall-allowance";
import WorkHome, { PastWork } from "@/components/work/WorkHome";

export const dynamic = "force-dynamic";

export default async function WorkPage({
  searchParams,
}: {
  searchParams?: { past?: string | string[] };
}) {
  const userId = await getCurrentUserId();

  const workplaces = normalizeWorkplacesForClient(
    await prisma.workplace.findMany({ where: { userId }, orderBy: { createdAt: "asc" } })
  );

  const past = workplaces.find(
    (w) => w.id === searchParams?.past && !w.isActive && !isMonthlyWorkplace(w)
  );
  if (past) {
    return <PastWork key={past.id} workplace={JSON.parse(JSON.stringify(past))} />;
  }

  await addRefreshGrants(userId);
  const where = { workplace: { userId } };
  const [schedules, grants, supports, nights] = await Promise.all([
    prisma.workSchedule.findMany({ where, orderBy: { startDate: "asc" } }),
    prisma.leaveGrant.findMany({ where, orderBy: { grantedDate: "asc" } }),
    prisma.onCallSupport.findMany({ where: { schedule: where }, orderBy: [{ date: "asc" }, { startTime: "asc" }] }),
    prisma.onCallNight.findMany({ where }),
  ]);

  return (
    <WorkHome
      workplaces={JSON.parse(JSON.stringify(workplaces))}
      schedules={JSON.parse(JSON.stringify(schedules))}
      grants={JSON.parse(JSON.stringify(grants))}
      supports={JSON.parse(JSON.stringify(supports))}
      nights={JSON.parse(JSON.stringify(nights))}
    />
  );
}
