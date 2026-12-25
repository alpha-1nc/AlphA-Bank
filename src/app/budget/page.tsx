import { prisma } from "@/lib/prisma";
import { getCurrentUserId } from "@/lib/auth";
import { getOrCreateMonthlyBudget } from "@/app/actions/budget";
import { getBudgetRule } from "@/app/actions/settings";
import { computeBudgetTotals } from "@/lib/budget-totals";
import { getCurrentBudgetMonth } from "@/lib/budget-period";
import { BudgetSummary } from "./BudgetSummary";
import { CashFlowBoard } from "./CashFlowBoard";
import { ImportPreviousMonthButton } from "./ImportPreviousMonthButton";
import { BudgetHeader } from "./BudgetHeader";
import { addMonthlySalaries, salaryLabel } from "@/lib/monthly-salary";

export const dynamic = "force-dynamic";

function isValidMonth(s: string): boolean {
  return /^\d{4}-\d{2}$/.test(s);
}

export default async function BudgetPage({
  searchParams,
}: {
  searchParams?: { month?: string | string[] };
}) {
  const userId = await getCurrentUserId();
  const budgetRule = await getBudgetRule();
  const defaultMonth = getCurrentBudgetMonth(budgetRule);
  const raw = searchParams?.month;
  const rawMonth = (typeof raw === "string" ? raw : raw?.[0]) ?? defaultMonth;
  const month = isValidMonth(rawMonth) ? rawMonth : defaultMonth;

  const salaryWorkplaceIds = await addMonthlySalaries(userId, month, budgetRule);
  const budget = await getOrCreateMonthlyBudget(month, userId);
  const transactions = budget.transactions.map((t) => ({
    ...t,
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
        toolbarLeft={<ImportPreviousMonthButton currentMonth={month} />}
      />
    </div>
  );
}
