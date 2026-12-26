import { prisma } from "@/lib/prisma";
import { getCurrentUserId } from "@/lib/auth";
import AssetBoardClient from "@/components/asset/AssetBoardClient";
import PaydayTransfer from "@/components/asset/PaydayTransfer";
import { getBudgetRule } from "@/app/actions/settings";
import { getAccountOptions } from "@/lib/account-options";
import { addAutoEntries } from "@/lib/auto-entries";
import { budgetMonthName, budgetPeriodText } from "@/lib/budget-period";
import { addMonthlySalaries } from "@/lib/monthly-salary";
import { getTransferMonths, getTransferPlan, getTransferSource } from "@/lib/payday-transfer";

export const dynamic = "force-dynamic";

export default async function AssetStatusPage({
  searchParams,
}: {
  searchParams?: { month?: string | string[] };
}) {
  const userId = await getCurrentUserId();
  let accounts: Awaited<ReturnType<typeof prisma.account.findMany>> = [];
  try {
    accounts = await prisma.account.findMany({
      where: { userId },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    });
  } catch (err) {
    console.error("Asset: DB 조회 실패", err);
  }

  // Group by type
  const grouped: Record<string, typeof accounts> = {};
  for (const acc of accounts) {
    if (!grouped[acc.type]) grouped[acc.type] = [];
    grouped[acc.type].push(acc);
  }

  // 월급날 이체: 지급일이 지난 달과 그 다음 달 중 하나
  const rule = await getBudgetRule();
  const requested = typeof searchParams?.month === "string" ? searchParams.month : undefined;
  const { months, month } = await getTransferMonths(userId, rule, requested);
  await addMonthlySalaries(userId, month, rule);
  await addAutoEntries(userId, month, rule);

  const options = await getAccountOptions(userId);
  const [setting, source, plan] = await Promise.all([
    prisma.paydaySetting.findUnique({ where: { userId } }),
    getTransferSource(userId, month, rule),
    getTransferPlan(userId, month, rule, options.map((a) => a.id)),
  ]);

  return (
    <AssetBoardClient
      grouped={grouped}
      top={
        <PaydayTransfer
          month={month}
          months={months}
          monthName={budgetMonthName(month)}
          period={budgetPeriodText(month, rule)}
          accounts={options}
          salaryAccountId={setting?.salaryAccountId ?? null}
          livingAccountId={setting?.livingAccountId ?? null}
          hasSalary={source.salary !== null}
          plan={plan}
        />
      }
    />
  );
}
