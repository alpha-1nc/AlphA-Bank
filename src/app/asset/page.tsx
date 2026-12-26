import { prisma } from "@/lib/prisma";
import { getCurrentUserId } from "@/lib/auth";
import AssetBoardClient from "@/components/asset/AssetBoardClient";
import PaydayTransfer from "@/components/asset/PaydayTransfer";
import { getBudgetRule } from "@/app/actions/settings";
import { getAccountOptions } from "@/lib/account-options";
import { addAutoEntries } from "@/lib/auto-entries";
import { budgetMonthName, budgetPeriodText, getCurrentBudgetMonth, shiftMonth } from "@/lib/budget-period";
import { addMonthlySalaries } from "@/lib/monthly-salary";
import { getPaydayMonth, getTransferPlan, getTransferSource } from "@/lib/payday-transfer";

export const dynamic = "force-dynamic";

export default async function AssetStatusPage({
  searchParams,
}: {
  searchParams?: { payday?: string | string[] };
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

  // 월급날 이체: 지급일이 지난 월급의 예산 월, 또는 그 다음 달 미리보기
  const rule = await getBudgetRule();
  await addMonthlySalaries(userId, getCurrentBudgetMonth(rule), rule);
  const paydayMonth = await getPaydayMonth(userId, rule);
  const preview = searchParams?.payday === "next";
  const month = preview ? shiftMonth(paydayMonth, 1) : paydayMonth;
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
          title={`${budgetMonthName(month)} · ${budgetPeriodText(month, rule)}`}
          monthTabs={[budgetMonthName(paydayMonth), `${budgetMonthName(shiftMonth(paydayMonth, 1))} 미리보기`]}
          preview={preview}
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
