import { budgetMonthName, budgetPeriodText, type BudgetRule } from "@/lib/budget-period";

/** "2월 예산 · 1.25 ~ 2.24". 좁은 화면에서는 기간을 월 이름 아래 작은 글씨로 내린다 */
export default function BudgetMonthLabel({ month, budgetRule }: { month: string; budgetRule: BudgetRule }) {
  return (
    <span className="inline-flex min-w-0 flex-col sm:flex-row sm:items-baseline sm:gap-1">
      <span>{budgetMonthName(month)}</span>
      <span className="t7 numeric whitespace-nowrap font-medium text-fg-tertiary">
        <span className="hidden sm:inline">· </span>
        {budgetPeriodText(month, budgetRule)}
      </span>
    </span>
  );
}
