import SettingsClient from "@/components/settings/SettingsClient";
import { getBudgetRule, getSystemSettings } from "@/app/actions/settings";
import { prisma } from "@/lib/prisma";
import { getCurrentUserId } from "@/lib/auth";
import { normalizeWorkplacesForClient } from "@/lib/workplace-client";
import { getCurrentBudgetMonth, shiftMonth } from "@/lib/budget-period";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const systemSettings = await getSystemSettings();
  const budgetRule = await getBudgetRule();
  const userId = await getCurrentUserId();
  const rows = await prisma.workplace.findMany({
    where: { userId },
    orderBy: [{ isActive: "desc" }, { createdAt: "asc" }],
    include: { _count: { select: { workRecords: true, budgetIncomeLines: true } } },
  });
  const lockedWorkplaceIds = rows
    .filter((w) => w._count.workRecords > 0 || w._count.budgetIncomeLines > 0)
    .map((w) => w.id);
  const workplaces = normalizeWorkplacesForClient(rows.map(({ _count, ...w }) => w));

  return (
    <SettingsClient
      budgetRule={budgetRule}
      initialNotificationSettings={{
        notifyBudgetStart: systemSettings.notifyBudgetStart,
        notifyUncompleted: systemSettings.notifyUncompleted,
        notifyPaydayEve: systemSettings.notifyPaydayEve,
        notifyMidCycle: systemSettings.notifyMidCycle,
        notifyHour: systemSettings.notifyHour,
      }}
      initialWorkplaces={JSON.parse(JSON.stringify(workplaces))}
      lockedWorkplaceIds={lockedWorkplaceIds}
      nextBudgetMonth={shiftMonth(getCurrentBudgetMonth(budgetRule), 1)}
    />
  );
}
