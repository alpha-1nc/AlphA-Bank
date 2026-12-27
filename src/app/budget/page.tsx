import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getCurrentUserId } from "@/lib/auth";
import { getOrCreateMonthlyBudget } from "@/app/actions/budget";
import { getBudgetRule } from "@/app/actions/settings";
import { linkableGoals } from "@/lib/bucket-form";
import { computeBudgetTotals } from "@/lib/budget-totals";
import { getCurrentBudgetMonth, isValidMonth } from "@/lib/budget-period";
import { BudgetSummary } from "./BudgetSummary";
import { CashFlowBoard } from "./CashFlowBoard";
import { ImportPreviousMonthButton } from "./ImportPreviousMonthButton";
import { BudgetHeader } from "./BudgetHeader";
import { addMonthlySalaries, salaryLabel } from "@/lib/monthly-salary";
import { addAutoEntries, getImportCandidates, repeatingIds } from "@/lib/auto-entries";
import { getAccountOptions } from "@/lib/account-options";

export const dynamic = "force-dynamic";

export default async function BudgetPage({
  searchParams,
}: {
  searchParams?: { month?: string | string[] };
}) {
  const userId = await getCurrentUserId();
  const budgetRule = await getBudgetRule();
  const defaultMonth = getCurrentBudgetMonth(budgetRule);
  const raw = searchParams?.month;
  const rawMonth = typeof raw === "string" ? raw : raw?.[0];
  // 잘못된 주소로 빈 예산이 생기지 않게 현재 예산 월 주소로 보낸다
  if (rawMonth !== undefined && !isValidMonth(rawMonth)) redirect("/budget");
  const month = rawMonth ?? defaultMonth;

  const salaryWorkplaceIds = await addMonthlySalaries(userId, month, budgetRule);
  await addAutoEntries(userId, month, budgetRule);
  const budget = await getOrCreateMonthlyBudget(month, userId);
  const [repeating, importCandidates, accounts, buckets] = await Promise.all([
    repeatingIds(userId, month),
    getImportCandidates(userId, month),
    getAccountOptions(userId),
    prisma.bucketList.findMany({
      where: { userId },
      select: { id: true, title: true, targetAmount: true, isAchieved: true, isCompleted: true },
      orderBy: { createdAt: "desc" },
    }),
  ]);
  const transactions = budget.transactions.map((t) => ({
    ...t,
    repeating: !!t.recurringId && repeating.has(t.recurringId),
    fromSubscription: !!t.subscriptionId,
    bucketName: buckets.find((b) => b.id === t.bucketId)?.title ?? null,
    salaryLabel: t.workplaceId && salaryWorkplaceIds.has(t.workplaceId) ? salaryLabel(month) : null,
  }));

  const { totalIncome, totalExpense, totalSaving, livingBalance } = computeBudgetTotals(budget.transactions);

  return (
    <div className="px-4 py-6 md:p-7 space-y-7 min-h-full max-w-[960px] mx-auto min-w-0 overflow-x-hidden">
      <BudgetHeader month={month} budgetRule={budgetRule} />

      <BudgetSummary
        totalIncome={totalIncome}
        totalExpense={totalExpense}
        totalSaving={totalSaving}
        livingBalance={livingBalance}
      />

      <CashFlowBoard
        monthlyBudgetId={budget.id}
        transactions={transactions}
        canRepeat={month >= defaultMonth}
        accounts={accounts}
        goals={linkableGoals(buckets)}
        toolbarLeft={<ImportPreviousMonthButton currentMonth={month} candidates={importCandidates} />}
      />
    </div>
  );
}
