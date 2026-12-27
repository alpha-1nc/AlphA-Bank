/** 매달 반복 저축이 연결된 목표의 달성 예상 월. 서버 전용 */
import { shiftMonth } from "@/lib/budget-period";
import { prisma } from "@/lib/prisma";

export interface GoalRepeat {
  id: string;
  startMonth: string;
  versions: { fromMonth: string; type: string; amount: number; bucketId: string | null }[];
}

/** 예산에 이미 넣은 달의 상태. 키는 `${Recurring.id}|${월}`, 값 null 은 그 달 항목을 지운 것 */
export type GoalEntries = Map<string, { isCompleted: boolean; bucketId: string | null } | null>;

export interface GoalPlan {
  monthly: number;
  /** 달성 예상 예산 월 "YYYY-MM" */
  month: string;
}

/**
 * 남은 금액을 매달 반복 금액으로 나눠 올림하고, 아직 집행하지 않은 가장 빠른 현재 이후 예산 월부터 센다.
 * 이미 집행했거나 지운 달의 몫은 세지 않는다.
 */
export function estimateGoal(
  bucketId: string,
  remaining: number,
  currentMonth: string,
  repeats: GoalRepeat[],
  entries: GoalEntries
): GoalPlan | null {
  if (remaining <= 0) return null;

  const linked = (r: GoalRepeat, month: string) => {
    if (month < r.startMonth) return 0;
    const v = r.versions
      .filter((x) => x.fromMonth <= month)
      .sort((a, b) => b.fromMonth.localeCompare(a.fromMonth))[0];
    return v && v.type === "SAVING" && v.bucketId === bucketId ? v.amount : 0;
  };
  const pending = (r: GoalRepeat, month: string) => {
    const entry = entries.get(`${r.id}|${month}`);
    if (entry === undefined) return linked(r, month);
    return entry && !entry.isCompleted && entry.bucketId === bucketId ? linked(r, month) : 0;
  };
  const sum = (month: string, of: typeof linked) => repeats.reduce((total, r) => total + of(r, month), 0);

  // 이 달 뒤로는 넣어 둔 항목도 바뀌는 내용도 없다
  const last = [
    currentMonth,
    ...Array.from(entries.keys(), (key) => key.split("|")[1]),
    ...repeats.flatMap((r) => [r.startMonth, ...r.versions.map((v) => v.fromMonth)]),
  ].reduce((a, b) => (a > b ? a : b));

  let left = remaining;
  let monthly = 0;
  for (let m = currentMonth; m <= last; m = shiftMonth(m, 1)) {
    const amount = sum(m, pending);
    if (amount <= 0) continue;
    monthly ||= sum(m, linked);
    left -= amount;
    if (left <= 0) return { monthly, month: m };
  }
  const rest = sum(shiftMonth(last, 1), linked);
  if (rest <= 0) return null;
  return { monthly: monthly || rest, month: shiftMonth(last, Math.ceil(left / rest)) };
}

/** 목표 id 별 달성 예상. 달성·완료했거나 연결된 반복 저축이 없는 목표는 빠진다 */
export async function getGoalPlans(
  userId: string,
  buckets: { id: string; targetAmount: number; currentAmount: number; isCompleted: boolean }[],
  currentMonth: string
): Promise<Map<string, GoalPlan>> {
  const repeats = await prisma.recurring.findMany({
    where: { userId, endMonth: null },
    include: { versions: true },
  });
  const ids = repeats.map((r) => r.id);
  const [done, items] = await Promise.all([
    prisma.autoEntry.findMany({ where: { sourceId: { in: ids }, budgetMonth: { gte: currentMonth } } }),
    prisma.cashFlow.findMany({
      where: { recurringId: { in: ids }, monthlyBudget: { userId, month: { gte: currentMonth } } },
      include: { monthlyBudget: { select: { month: true } } },
    }),
  ]);
  const entries: GoalEntries = new Map(done.map((e) => [`${e.sourceId}|${e.budgetMonth}`, null]));
  for (const item of items) entries.set(`${item.recurringId}|${item.monthlyBudget.month}`, item);

  const plans = new Map<string, GoalPlan>();
  for (const b of buckets) {
    if (b.isCompleted || b.targetAmount <= 0) continue;
    const plan = estimateGoal(b.id, b.targetAmount - b.currentAmount, currentMonth, repeats, entries);
    if (plan) plans.set(b.id, plan);
  }
  return plans;
}
