import { prisma } from "@/lib/prisma";
import { getCurrentUserId } from "@/lib/auth";
import { getBudgetRule } from "@/app/actions/settings";
import { getOrCreateMonthlyBudget } from "@/app/actions/budget";
import CashFlowBarChart, { CashFlowLegend } from "@/components/dashboard/CashFlowBarChart";
import PaydayHero from "@/components/dashboard/PaydayHero";
import MonthSummary from "@/components/dashboard/MonthSummary";
import DashboardCard from "@/components/dashboard/DashboardCard";
import TodoCard from "@/components/dashboard/TodoCard";
import UpcomingSubscriptions from "@/components/dashboard/UpcomingSubscriptions";
import GoalsCard from "@/components/dashboard/GoalsCard";
import { openGoals, pendingSummary, pickGoals, upcomingSubscriptions } from "@/lib/dashboard";
import { getTransferTodo } from "@/lib/payday-transfer";
import { getAccountOptions } from "@/lib/account-options";
import { getGoalPlans } from "@/lib/goal-eta";
import { cn } from "@/lib/utils";
import DashboardHeader from "@/components/dashboard/DashboardHeader";
import { getDashboardWorkNet } from "@/lib/dashboard-work-net";
import { computeBudgetTotals } from "@/lib/budget-totals";
import { isExpenseType } from "@/lib/cashflow-categories";
import { formatKstDateKey } from "@/lib/kst-date-key";
import { getNextPayday } from "@/lib/payday";
import { getCurrentBudgetMonth, shiftMonth } from "@/lib/budget-period";
import BudgetMonthLabel from "@/components/BudgetMonthLabel";
import { addMonthlySalaries } from "@/lib/monthly-salary";
import { addAutoEntries } from "@/lib/auto-entries";
import { isMonthlyWorkplace } from "@/lib/workplace-type";
import { paydayCardWorkplaces } from "@/lib/payday-card";

export const dynamic = "force-dynamic";

const WEEKDAYS = ["일요일", "월요일", "화요일", "수요일", "목요일", "금요일", "토요일"];

/** 마지막 달이 현재 예산 월인 최근 6개월 */
function getPast6Months(lastMonth: string): string[] {
  return Array.from({ length: 6 }, (_, i) => shiftMonth(lastMonth, i - 5));
}

function monthLabel(ym: string): string {
  const [, m] = ym.split("-");
  return `${parseInt(m)}월`;
}

/** KST 날짜 키 → { month, day, weekday } */
function kstParts(date: Date) {
  const [y, m, d] = formatKstDateKey(date).split("-").map(Number);
  return { month: m, day: d, weekday: WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()] };
}

export default async function DashboardPage() {
  const userId = await getCurrentUserId();
  // ── 설정 기준일 기준 현재 예산 월 (/budget 기본 월과 동일) ───────────────────
  const budgetRule = await getBudgetRule();
  const currentBudgetMonth = getCurrentBudgetMonth(budgetRule);
  const past6Months = getPast6Months(currentBudgetMonth);
  // 아래 조회에 포함되도록 자동 입력부터 한다
  await addMonthlySalaries(userId, currentBudgetMonth, budgetRule);
  await addAutoEntries(userId, currentBudgetMonth, budgetRule);

  const [monthlyBudgets, workNet, currentBudget, accounts, subscriptions, buckets] = await Promise.all([
    // 최근 6개월 예산 (막대그래프)
    prisma.monthlyBudget.findMany({
      where: { userId, month: { in: past6Months } },
      include: { transactions: true },
    }),
    getDashboardWorkNet(userId),
    getOrCreateMonthlyBudget(currentBudgetMonth, userId),
    getAccountOptions(userId),
    prisma.subscription.findMany({ where: { userId, isActive: true } }),
    // 머니버킷 화면과 같은 순서
    prisma.bucketList.findMany({ where: { userId }, orderBy: { createdAt: "desc" } }),
  ]);

  // ── 헤더 ────────────────────────────────────────────────────────────────────
  const displayName = "중경";

  // ── 월급 카드: 가장 가까운 지급일 ───────────────────────────────────────────
  const cardWorkplaces = paydayCardWorkplaces(workNet.workplaces);
  const nextPaydays = cardWorkplaces.map((w) => ({
    workplace: w,
    ...getNextPayday(w.paydayOfMonth),
  }));
  const nearest = nextPaydays.reduce<(typeof nextPaydays)[number] | null>(
    (best, cur) => (best === null || cur.daysUntil < best.daysUntil ? cur : best),
    null
  );
  const payday = nearest ? { ...kstParts(nearest.date), daysUntil: nearest.daysUntil } : null;
  const monthlyPay = nearest && isMonthlyWorkplace(nearest.workplace) ? nearest.workplace.monthlyNetPay : null;
  const hourlyCount = cardWorkplaces.filter((w) => !isMonthlyWorkplace(w)).length;
  const workplaceLabel =
    nearest && workNet.workplaces.filter((w) => w.isActive).length > 1
      ? monthlyPay === null && hourlyCount > 1
        ? `${nearest.workplace.name} 외 ${hourlyCount - 1}곳`
        : nearest.workplace.name
      : null;

  // ── 할 일·구독·목표 ─────────────────────────────────────────────────────────
  const transfer = await getTransferTodo(userId, budgetRule, accounts.map((a) => a.id));
  const pending = pendingSummary(currentBudget.transactions);
  const upcoming = upcomingSubscriptions(subscriptions);
  const candidates = openGoals(buckets);
  const plans = await getGoalPlans(userId, candidates, currentBudgetMonth);
  const goals = pickGoals(candidates, plans).map((g) => ({ ...g, etaMonth: plans.get(g.id)?.month ?? null }));
  const hasTodo = !!transfer || !!pending;
  const hasLeft = hasTodo || !!payday || upcoming.length > 0 || goals.length > 0;

  // ── 이번 달 예산 (/budget과 같은 공용 계산) ─────────────────────────────────
  const totals = computeBudgetTotals(currentBudget.transactions);

  // ── 최근 6개월 막대그래프 데이터 ────────────────────────────────────────────
  const budgetByMonth = Object.fromEntries(
    monthlyBudgets.map((b) => [b.month, b.transactions])
  );

  const barData = past6Months.map((ym) => {
    const txs = budgetByMonth[ym] ?? [];
    const income = txs
      .filter((t) => t.type === "INCOME")
      .reduce((s, t) => s + t.amount, 0);
    const expense = txs
      .filter((t) => isExpenseType(t.type))
      .reduce((s, t) => s + t.amount, 0);
    const saving = txs
      .filter((t) => t.type === "SAVING")
      .reduce((s, t) => s + t.amount, 0);
    return { month: monthLabel(ym), income, expense, saving };
  });

  // 모바일은 한 줄(order 순), md 이상은 왼쪽·오른쪽 두 열.
  // 두 열의 높이는 긴 쪽에 맞추고, 각 열의 마지막 카드가 늘어나 끝선을 맞춘다
  const column = "contents md:flex md:min-w-0 md:flex-col md:gap-3 md:[&>*:last-child]:grow";

  return (
    <div className="px-4 py-6 md:p-7 min-h-full max-w-[960px] mx-auto min-w-0 overflow-x-hidden">
      <div className="flex w-full flex-col gap-3">
        {/* 헤더 (md 이상) */}
        <DashboardHeader
          title={
            <>
              {displayName ? `${displayName}님의 ` : ""}
              <BudgetMonthLabel month={currentBudgetMonth} budgetRule={budgetRule} />
            </>
          }
        />

        <div className={cn("flex flex-col gap-3", hasLeft && "md:grid md:grid-cols-2")}>
          {hasLeft && (
            <div className={column}>
              {hasTodo && <TodoCard transfer={transfer} pending={pending} className="order-1" />}
              {payday && (
                <PaydayHero
                  payday={payday}
                  netPay={monthlyPay ?? workNet.netPay}
                  workplaceLabel={workplaceLabel}
                  noRecords={monthlyPay === null && workNet.recordCount === 0 && workNet.netPay === 0}
                  href={monthlyPay !== null ? "/asset" : undefined}
                  className="order-3"
                />
              )}
              {upcoming.length > 0 && <UpcomingSubscriptions items={upcoming} className="order-4" />}
              {goals.length > 0 && <GoalsCard goals={goals} className="order-5" />}
            </div>
          )}

          <div className={column}>
            <MonthSummary
              totalIncome={totals.totalIncome}
              totalExpense={totals.totalExpense}
              totalSaving={totals.totalSaving}
              livingBalance={totals.livingBalance}
              savingRate={totals.savingRate}
              month={currentBudgetMonth}
              budgetRule={budgetRule}
              className="order-2"
            />
            <DashboardCard className="order-6 py-6">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <p className="t5 font-bold text-foreground">최근 6개월</p>
                <CashFlowLegend />
              </div>
              <div className={cn("w-full min-w-0", hasLeft && "md:flex md:grow md:flex-col")}>
                <CashFlowBarChart data={barData} fill={hasLeft} />
              </div>
            </DashboardCard>
          </div>
        </div>
      </div>
    </div>
  );
}
