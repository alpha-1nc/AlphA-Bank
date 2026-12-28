/** 월급제(MONTHLY) 급여를 예산에 한 번만 넣는다. 서버 전용 */
import { ensureUserRowExists } from "@/lib/ensure-user";
import { getCurrentBudgetMonth, shiftMonth, type BudgetRule } from "@/lib/budget-period";
import { addOnCallAllowances } from "@/lib/oncall-allowance";
import { prisma } from "@/lib/prisma";
import { getLastPaydayKey } from "@/lib/retirement";
import { WORKPLACE_TYPE } from "@/lib/workplace-type";

/** 예산 월의 전달 이름: 2월 예산 → "1월 급여" */
export function salaryLabel(budgetMonth: string): string {
  return `${Number(shiftMonth(budgetMonth, -1).slice(5))}월 급여`;
}

export async function ensureBudgetId(userId: string, month: string): Promise<string> {
  await ensureUserRowExists(userId);
  const where = { userId_month: { userId, month } };
  const found = await prisma.monthlyBudget.findUnique({ where });
  if (found) return found.id;
  try {
    return (await prisma.monthlyBudget.create({ data: { userId, month } })).id;
  } catch (e) {
    // 동시에 열린 다른 요청이 먼저 만든 경우
    const made = await prisma.monthlyBudget.findUnique({ where });
    if (made) return made.id;
    throw e;
  }
}

/**
 * 대시보드나 예산 월 `month` 를 열 때 호출. 시작 월 ~ 현재 예산 월 중 넣은 이력이 없는 달을 모두 채운다.
 * 다음 예산 월은 `month` 가 그 달일 때만 만든다. 퇴사했으면 마지막 급여가 속한 예산 월까지만.
 * 월급제 근무지 id 를 돌려준다.
 */
export async function addMonthlySalaries(
  userId: string,
  month: string,
  rule: BudgetRule,
  now: Date = new Date()
): Promise<Set<string>> {
  const list = await prisma.workplace.findMany({
    where: { userId, type: WORKPLACE_TYPE.MONTHLY },
  });
  const currentMonth = getCurrentBudgetMonth(rule, now);
  const openedNext = month === shiftMonth(currentMonth, 1);

  for (const w of list) {
    if (!w.monthlyNetPay || !w.salaryStartMonth) continue;
    let until = openedNext ? month : currentMonth;
    if (!w.isActive) {
      const last = getLastPaydayKey(w);
      if (!last) continue;
      // KST 날짜 키의 정오 = 시간대와 무관하게 같은 날
      const lastMonth = getCurrentBudgetMonth(rule, new Date(`${last}T12:00:00+09:00`));
      if (lastMonth < until) until = lastMonth;
    }

    const entries = await prisma.salaryEntry.findMany({
      where: { workplaceId: w.id },
      select: { budgetMonth: true },
    });
    const done = new Set(entries.map((e) => e.budgetMonth));

    for (let m = w.salaryStartMonth; m <= until; m = shiftMonth(m, 1)) {
      if (done.has(m)) continue;
      const monthlyBudgetId = await ensureBudgetId(userId, m);
      try {
        // 이력의 unique 가 중복 생성을 막는다. 둘 중 하나라도 실패하면 함께 취소
        await prisma.$transaction([
          prisma.salaryEntry.create({ data: { workplaceId: w.id, budgetMonth: m } }),
          prisma.cashFlow.create({
            data: {
              type: "INCOME",
              title: w.name,
              amount: w.monthlyNetPay,
              monthlyBudgetId,
              workplaceId: w.id,
            },
          }),
        ]);
      } catch (e) {
        const where = { workplaceId_budgetMonth: { workplaceId: w.id, budgetMonth: m } };
        if (!(await prisma.salaryEntry.findUnique({ where }))) throw e;
      }
    }
  }
  // 콜대기 수당도 월급과 같은 시점에 넣는다
  await addOnCallAllowances(userId, list, openedNext ? month : currentMonth, rule, now);
  return new Set(list.map((w) => w.id));
}
