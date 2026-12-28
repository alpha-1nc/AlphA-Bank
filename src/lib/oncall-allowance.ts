/** 콜대기 수당·야간 보상·리프레시 정기 지급을 DB 에 반영한다. 서버 전용 */
import type { Workplace } from "@/generated/prisma";
import { getBudgetPeriodRange, getCurrentBudgetMonth, type BudgetRule } from "@/lib/budget-period";
import { formatKstDateKey } from "@/lib/kst-date-key";
import { localDateToKey } from "@/lib/kst-now";
import { ensureBudgetId } from "@/lib/monthly-salary";
import {
  allowanceBudgetMonth,
  allowanceTitle,
  autoRefreshFirstDate,
  countedNights,
  dueRefreshGrants,
  monthAllowance,
  ONCALL_RULES,
  resolveNight,
  type NightValue,
} from "@/lib/oncall-rules";
import { prisma } from "@/lib/prisma";
import { WORKPLACE_TYPE } from "@/lib/workplace-type";

async function loadRecords(w: Workplace) {
  const [schedules, nights] = await Promise.all([
    prisma.workSchedule.findMany({ where: { workplaceId: w.id, type: "ONCALL" } }),
    prisma.onCallNight.findMany({ where: { workplaceId: w.id } }),
  ]);
  // 입사일 전 콜대기의 밤을 먼저 빼고, 콜대기는 monthAllowance 에 입사일을 넘겨 거른다
  return {
    schedules: schedules.filter((s) => !w.resignDate || s.startDate <= w.resignDate),
    nights: countedNights(nights, schedules, w.hireDate),
  };
}

/**
 * 월급 자동 입력과 같은 시점에 호출. 자동 입력 시작 월 ~ `until` 예산 월 중 넣은 이력이 없는 수당을 넣는다.
 * 지난 예산 월에는 그 기간 안에 이미 적혀 있던 기록만 센다 (나중에 적은 기록은 지난 달을 바꾸지 않는다).
 */
export async function addOnCallAllowances(
  userId: string,
  workplaces: Workplace[],
  until: string,
  rule: BudgetRule,
  now: Date = new Date()
) {
  const current = getCurrentBudgetMonth(rule, now);
  for (const w of workplaces) {
    // 입사일 전 콜대기를 빼기 전에 만든 수당도 맞춘다. 달은 옮기지 않는다
    if (w.hireDate) await syncOnCallAllowances(userId, w.id, rule, now, false);
    if (!w.salaryStartMonth) continue;
    const { schedules, nights } = await loadRecords(w);
    const workMonths = new Set([...schedules.map((s) => s.startDate), ...nights.map((n) => n.nightDate)].map((d) => d.slice(0, 7)));
    if (workMonths.size === 0) continue;
    const done = new Set(
      (await prisma.allowanceEntry.findMany({ where: { workplaceId: w.id } })).map((e) => e.workMonth)
    );

    for (const workMonth of Array.from(workMonths).sort()) {
      if (done.has(workMonth)) continue;
      const budgetMonth = allowanceBudgetMonth(workMonth, w.paydayOfMonth, w.allowancePayTiming, rule);
      if (budgetMonth > until || budgetMonth < w.salaryStartMonth) continue;
      let amount: number;
      if (budgetMonth < current) {
        const closed = new Date(`${localDateToKey(getBudgetPeriodRange(budgetMonth, rule).end)}T23:59:59+09:00`);
        amount = monthAllowance(
          workMonth,
          schedules.filter((s) => s.createdAt <= closed),
          nights.filter((n) => n.createdAt <= closed),
          w.hireDate
        );
      } else {
        amount = monthAllowance(workMonth, schedules, nights, w.hireDate);
      }
      if (amount <= 0) continue;

      const monthlyBudgetId = await ensureBudgetId(userId, budgetMonth);
      try {
        await prisma.$transaction([
          prisma.allowanceEntry.create({ data: { workplaceId: w.id, workMonth } }),
          prisma.cashFlow.create({
            data: {
              type: "INCOME",
              title: allowanceTitle(w.name),
              amount,
              monthlyBudgetId,
              allowanceWorkplaceId: w.id,
              allowanceMonth: workMonth,
            },
          }),
        ]);
      } catch (e) {
        const where = { workplaceId_workMonth: { workplaceId: w.id, workMonth } };
        if (!(await prisma.allowanceEntry.findUnique({ where }))) throw e;
      }
    }
  }
}

/**
 * 콜대기·지원 기록이나 지급 시기를 바꾼 뒤 호출. 현재와 이후 예산 월의 수당 중
 * 집행 전이고 직접 고치지 않은 것만 다시 계산한다. 0원이거나 들어갈 달이 바뀌면 지우고 이력도 지운다
 * (바뀐 달에는 월급처럼 그 예산을 열 때 다시 들어간다).
 */
export async function syncOnCallAllowances(
  userId: string,
  workplaceId: string,
  rule: BudgetRule,
  now: Date = new Date(),
  allowMove = true
) {
  const w = await prisma.workplace.findFirst({
    where: { id: workplaceId, userId, type: WORKPLACE_TYPE.MONTHLY },
  });
  if (!w) return;
  const current = getCurrentBudgetMonth(rule, now);
  const lines = await prisma.cashFlow.findMany({
    where: {
      allowanceWorkplaceId: w.id,
      isCompleted: false,
      isEdited: null,
      monthlyBudget: { userId, month: { gte: current } },
    },
    include: { monthlyBudget: true },
  });
  const { schedules, nights } = await loadRecords(w);
  for (const line of lines) {
    const workMonth = line.allowanceMonth!;
    const amount = monthAllowance(workMonth, schedules, nights, w.hireDate);
    const target = allowanceBudgetMonth(workMonth, w.paydayOfMonth, w.allowancePayTiming, rule);
    // 지난 예산 월로는 옮기지 않는다
    const move = allowMove && target !== line.monthlyBudget.month && target >= current;
    if (amount <= 0 || move) {
      await prisma.$transaction([
        prisma.cashFlow.delete({ where: { id: line.id } }),
        prisma.allowanceEntry.deleteMany({ where: { workplaceId: w.id, workMonth } }),
      ]);
    } else if (amount !== line.amount) {
      await prisma.cashFlow.update({ where: { id: line.id }, data: { amount } });
    }
  }
}

/** 그 밤들의 보상을 지원 기록에 맞춘다. 직접 고친 값은 유지하고, 지원 시간이 없으면 지운다 */
export async function refreshNights(
  workplaceId: string,
  nightDates: string[],
  overrides: Record<string, Partial<NightValue>> = {}
) {
  if (nightDates.length === 0) return;
  const supports = await prisma.onCallSupport.findMany({ where: { schedule: { workplaceId } } });
  for (const nightDate of Array.from(new Set(nightDates))) {
    const where = { workplaceId_nightDate: { workplaceId, nightDate } };
    const stored = await prisma.onCallNight.findUnique({ where });
    const next = resolveNight(nightDate, supports, stored, overrides[nightDate]);
    if (!next) await prisma.onCallNight.deleteMany({ where: { workplaceId, nightDate } });
    else await prisma.onCallNight.upsert({ where, create: { workplaceId, ...next }, update: next });
  }
}

/** 지급일이 된 리프레시 휴가를 회차마다 한 번만 추가한다 */
export async function addRefreshGrants(userId: string, now: Date = new Date()) {
  const workplaces = await prisma.workplace.findMany({ where: { userId, type: WORKPLACE_TYPE.MONTHLY } });
  const today = formatKstDateKey(now);
  for (const w of workplaces) {
    // 퇴사일 없이 비활성인 근무지는 언제까지 줄지 알 수 없어 주지 않는다
    if (!w.isActive && !w.resignDate) continue;
    const first =
      w.refreshFirstGrantDate ??
      autoRefreshFirstDate(
        await prisma.workSchedule.findMany({ where: { workplaceId: w.id, type: "ONCALL" } }),
        w.hireDate
      );
    if (!first) continue;
    const done = new Set(
      (await prisma.refreshGrantEntry.findMany({ where: { workplaceId: w.id } })).map((e) => e.seq)
    );
    for (const { seq, date } of dueRefreshGrants(first, today, w.resignDate)) {
      if (done.has(seq)) continue;
      try {
        await prisma.$transaction([
          prisma.refreshGrantEntry.create({ data: { workplaceId: w.id, seq } }),
          prisma.leaveGrant.create({
            data: {
              workplaceId: w.id,
              kind: "REFRESH",
              days: ONCALL_RULES.refreshDays,
              grantedDate: date,
              source: "PERIODIC",
            },
          }),
        ]);
      } catch (e) {
        const where = { workplaceId_seq: { workplaceId: w.id, seq } };
        if (!(await prisma.refreshGrantEntry.findUnique({ where }))) throw e;
      }
    }
  }
}
