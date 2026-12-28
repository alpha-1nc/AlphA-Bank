import SettingsClient from "@/components/settings/SettingsClient";
import { getBudgetRule, getSystemSettings } from "@/app/actions/settings";
import { prisma } from "@/lib/prisma";
import { getCurrentUserId } from "@/lib/auth";
import { normalizeWorkplacesForClient } from "@/lib/workplace-client";
import { getCurrentBudgetMonth, shiftMonth } from "@/lib/budget-period";
import { autoRefreshFirstDate } from "@/lib/oncall-rules";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const systemSettings = await getSystemSettings();
  const budgetRule = await getBudgetRule();
  const userId = await getCurrentUserId();
  const rows = await prisma.workplace.findMany({
    where: { userId },
    orderBy: [{ isActive: "desc" }, { createdAt: "asc" }],
    include: {
      _count: {
        select: { workRecords: true, budgetIncomeLines: true, schedules: true, leaveGrants: true },
      },
    },
  });
  const lockedWorkplaceIds = rows
    .filter((w) => Object.values(w._count).some((n) => n > 0))
    .map((w) => w.id);
  const workplaces = normalizeWorkplacesForClient(rows);
  const onCalls = await prisma.workSchedule.findMany({
    where: { type: "ONCALL", workplace: { userId } },
    select: { workplaceId: true, type: true, startDate: true },
  });
  const refreshAutoDates = Object.fromEntries(
    rows.map((w) => [w.id, autoRefreshFirstDate(onCalls.filter((s) => s.workplaceId === w.id), w.hireDate)])
  );

  return (
    <SettingsClient
      budgetRule={budgetRule}
      initialNotificationSettings={{
        notifyBudgetStart: systemSettings.notifyBudgetStart,
        notifyUncompleted: systemSettings.notifyUncompleted,
        notifyPaydayEve: systemSettings.notifyPaydayEve,
        notifyMidCycle: systemSettings.notifyMidCycle,
        notifyHour: systemSettings.notifyHour,
        notifyOnCall: systemSettings.notifyOnCall,
      }}
      refreshAutoDates={refreshAutoDates}
      initialWorkplaces={JSON.parse(JSON.stringify(workplaces))}
      lockedWorkplaceIds={lockedWorkplaceIds}
      nextBudgetMonth={shiftMonth(getCurrentBudgetMonth(budgetRule), 1)}
    />
  );
}
