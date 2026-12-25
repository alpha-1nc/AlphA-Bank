import SettingsClient from "@/components/settings/SettingsClient";
import { getBudgetRule, getSystemSettings } from "@/app/actions/settings";
import { prisma } from "@/lib/prisma";
import { getCurrentUserId } from "@/lib/auth";
import { normalizeWorkplacesForClient } from "@/lib/workplace-client";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const systemSettings = await getSystemSettings();
  const budgetRule = await getBudgetRule();
  const userId = await getCurrentUserId();
  const workplaces = normalizeWorkplacesForClient(
    await prisma.workplace.findMany({
      where: { userId },
      orderBy: [{ isActive: "desc" }, { createdAt: "asc" }],
    })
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
      }}
      initialWorkplaces={JSON.parse(JSON.stringify(workplaces))}
    />
  );
}
