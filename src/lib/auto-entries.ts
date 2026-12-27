/** 매달 반복과 구독을 예산에 넣고 맞춘다. 서버 전용 */
import type { Prisma, Subscription } from "@/generated/prisma";
import { getBudgetPeriodRange, getCurrentBudgetMonth, shiftMonth, type BudgetRule } from "@/lib/budget-period";
import { EXPENSE_CATEGORY } from "@/lib/cashflow-categories";
import { formatKstDateKey } from "@/lib/kst-date-key";
import { localDateToKey } from "@/lib/kst-now";
import { ensureBudgetId } from "@/lib/monthly-salary";
import { prisma } from "@/lib/prisma";

/** 구독을 자동으로 넣기 시작하는 예산 월 */
export const SUBSCRIPTION_START_MONTH = "2027-02";

type Tx = Prisma.TransactionClient;

export interface RepeatFields {
  type: string;
  category: string | null;
  emoji: string | null;
  title: string;
  amount: number;
  accountId: string | null;
  bucketId: string | null;
}

const pickFields = (v: RepeatFields): RepeatFields => ({
  type: v.type,
  category: v.category,
  emoji: v.emoji,
  title: v.title,
  amount: v.amount,
  accountId: v.accountId,
  bucketId: v.bucketId,
});

/** 예산 월 기간 안의 결제일 "YYYY-MM-DD". 없는 날짜는 말일. 등록일 전 결제는 뺀다 */
export function subscriptionBillingDate(
  sub: { billingDay: number; createdAt: Date },
  month: string,
  rule: BudgetRule
): string | null {
  const { start, end } = getBudgetPeriodRange(month, rule);
  const registered = formatKstDateKey(sub.createdAt);
  for (let y = start.getFullYear(), m = start.getMonth(); new Date(y, m, 1) <= end; m++) {
    const lastDay = new Date(y, m + 1, 0).getDate();
    const date = new Date(y, m, Math.min(sub.billingDay, lastDay));
    const key = localDateToKey(date);
    if (date >= start && date <= end && key >= registered) return key;
  }
  return null;
}

/** 이력과 항목을 함께 만든다. 이력의 unique 가 중복 생성을 막는다 */
async function createOnce(
  userId: string,
  sourceId: string,
  budgetMonth: string,
  data: Omit<Prisma.CashFlowUncheckedCreateInput, "monthlyBudgetId">
) {
  const monthlyBudgetId = await ensureBudgetId(userId, budgetMonth);
  try {
    await prisma.$transaction([
      prisma.autoEntry.create({ data: { sourceId, budgetMonth } }),
      prisma.cashFlow.create({ data: { ...data, monthlyBudgetId } }),
    ]);
  } catch (e) {
    const where = { sourceId_budgetMonth: { sourceId, budgetMonth } };
    if (!(await prisma.autoEntry.findUnique({ where }))) throw e;
  }
}

async function doneMonths(sourceId: string): Promise<Set<string>> {
  const entries = await prisma.autoEntry.findMany({ where: { sourceId }, select: { budgetMonth: true } });
  return new Set(entries.map((e) => e.budgetMonth));
}

/**
 * 대시보드나 예산 월 `month` 를 열 때 호출. 현재 예산 월까지 빠진 달을 모두 채우고,
 * 다음 예산 월은 `month` 가 그 달일 때만 만든다 (월급 자동 입력과 같은 시점).
 */
export async function addAutoEntries(userId: string, month: string, rule: BudgetRule, now: Date = new Date()) {
  const currentMonth = getCurrentBudgetMonth(rule, now);
  const until = month === shiftMonth(currentMonth, 1) ? month : currentMonth;

  const repeats = await prisma.recurring.findMany({
    where: { userId },
    include: { versions: { orderBy: { fromMonth: "desc" } } },
  });
  for (const r of repeats) {
    const done = await doneMonths(r.id);
    for (let m = shiftMonth(r.startMonth, 1); m <= until && (!r.endMonth || m < r.endMonth); m = shiftMonth(m, 1)) {
      const version = r.versions.find((v) => v.fromMonth <= m);
      if (done.has(m) || !version) continue;
      await createOnce(userId, r.id, m, { ...pickFields(version), recurringId: r.id });
    }
  }

  const subs = await prisma.subscription.findMany({ where: { userId, isActive: true } });
  for (const s of subs) {
    const done = await doneMonths(s.id);
    const from =
      s.autoFromMonth && s.autoFromMonth > SUBSCRIPTION_START_MONTH ? s.autoFromMonth : SUBSCRIPTION_START_MONTH;
    for (let m = from; m <= until; m = shiftMonth(m, 1)) {
      if (done.has(m) || !subscriptionBillingDate(s, m, rule)) continue;
      await createOnce(userId, s.id, m, {
        type: "EXPENSE",
        category: EXPENSE_CATEGORY.FIXED,
        title: s.name,
        amount: s.amount,
        accountId: s.accountId,
        subscriptionId: s.id,
      });
    }
  }
}

/**
 * 구독을 바꾼 뒤(삭제면 after = null) 현재와 이후 예산 월의 연결 항목을 맞춘다.
 * 집행했거나 따로 고친 항목은 건드리지 않는다. 시스템이 뺀 항목은 이력도 지워 다시 들어올 수 있게 한다.
 */
export async function syncSubscriptionEntries(
  userId: string,
  before: Subscription,
  after: Subscription | null,
  rule: BudgetRule,
  now: Date = new Date()
) {
  // 통장은 금액과 달리 집행했거나 고친 항목도 구독을 따른다
  if (after && after.accountId !== before.accountId) {
    await prisma.cashFlow.updateMany({
      where: {
        subscriptionId: before.id,
        monthlyBudget: { userId, month: { gte: getCurrentBudgetMonth(rule, now) } },
      },
      data: { accountId: after.accountId },
    });
  }
  const items = await prisma.cashFlow.findMany({
    where: {
      subscriptionId: before.id,
      isCompleted: false,
      isEdited: null,
      monthlyBudget: { userId, month: { gte: getCurrentBudgetMonth(rule, now) } },
    },
    include: { monthlyBudget: true },
  });
  for (const item of items) {
    const { month } = item.monthlyBudget;
    const dropped =
      !after?.isActive ||
      (!!subscriptionBillingDate(before, month, rule) && !subscriptionBillingDate(after, month, rule));
    if (dropped) {
      await prisma.$transaction([
        prisma.cashFlow.delete({ where: { id: item.id } }),
        prisma.autoEntry.deleteMany({ where: { sourceId: before.id, budgetMonth: month } }),
      ]);
    } else {
      await prisma.cashFlow.update({ where: { id: item.id }, data: { title: after.name, amount: after.amount } });
    }
  }
}

/** 그 예산 월에 반복 중인 것으로 보이는 Recurring.id */
export async function repeatingIds(userId: string, month: string): Promise<Set<string>> {
  const list = await prisma.recurring.findMany({
    where: { userId, OR: [{ endMonth: null }, { endMonth: { gt: month } }] },
    select: { id: true },
  });
  return new Set(list.map((r) => r.id));
}

/** `month` 의 항목 `cashFlowId` 부터 반복한다. 전에 멈춘 반복이면 이어서 쓴다 */
export async function startRepeat(
  tx: Tx,
  userId: string,
  month: string,
  item: RepeatFields & { id: string; recurringId: string | null }
) {
  const old = item.recurringId ? await tx.recurring.findUnique({ where: { id: item.recurringId } }) : null;
  const id = old?.id ?? (await tx.recurring.create({ data: { userId, startMonth: month } })).id;
  const entry = (budgetMonth: string) =>
    tx.autoEntry.upsert({
      where: { sourceId_budgetMonth: { sourceId: id, budgetMonth } },
      create: { sourceId: id, budgetMonth },
      update: {},
    });

  // 멈춰 있던 동안의 달은 채우지 않는다
  if (old?.endMonth) for (let m = old.endMonth; m < month; m = shiftMonth(m, 1)) await entry(m);
  await entry(month);
  await tx.recurring.update({ where: { id }, data: { endMonth: null } });
  await tx.recurringVersion.deleteMany({ where: { recurringId: id, fromMonth: { gte: month } } });
  await tx.recurringVersion.create({ data: { ...pickFields(item), recurringId: id, fromMonth: month } });
  await tx.cashFlow.update({ where: { id: item.id }, data: { recurringId: id } });
}

/** 반복을 `month` 에서 멈추고 이후 달의 집행 전 항목을 지운다. `month` 의 항목은 건드리지 않는다 */
export async function stopRepeat(tx: Tx, recurringId: string, month: string) {
  await tx.recurring.update({ where: { id: recurringId }, data: { endMonth: month } });
  const later = await tx.cashFlow.findMany({
    where: { recurringId, isCompleted: false, monthlyBudget: { month: { gt: month } } },
    include: { monthlyBudget: true },
  });
  await tx.cashFlow.deleteMany({ where: { id: { in: later.map((l) => l.id) } } });
  await tx.autoEntry.deleteMany({
    where: { sourceId: recurringId, budgetMonth: { in: later.map((l) => l.monthlyBudget.month) } },
  });
}

/** 바뀐 값 `changes` 를 `month` 부터의 반복에 적용한다. 이후 달은 집행 전이고 따로 고치지 않은 항목만 */
export async function applyForward(tx: Tx, recurringId: string, month: string, changes: Partial<RepeatFields>) {
  const rule = await tx.recurring.findUniqueOrThrow({
    where: { id: recurringId },
    include: { versions: { orderBy: { fromMonth: "desc" } } },
  });
  const base = rule.versions.find((v) => v.fromMonth <= month);
  if (!base) return;
  const data = { ...pickFields(base), ...changes };
  await tx.recurringVersion.upsert({
    where: { recurringId_fromMonth: { recurringId, fromMonth: month } },
    create: { ...data, recurringId, fromMonth: month },
    update: data,
  });
  await tx.recurringVersion.updateMany({ where: { recurringId, fromMonth: { gt: month } }, data: changes });
  await tx.cashFlow.updateMany({
    where: {
      recurringId,
      isCompleted: false,
      isEdited: null,
      monthlyBudget: { month: { gt: month, ...(rule.endMonth ? { lt: rule.endMonth } : {}) } },
    },
    data: changes,
  });
}

/** 반복 항목의 통장을 `month` 와 그 이후에 적용한다. `month` 는 현재 예산 월 이후여야 한다 */
export async function applyAccountForward(tx: Tx, recurringId: string, month: string, accountId: string | null) {
  const rule = await tx.recurring.findUniqueOrThrow({
    where: { id: recurringId },
    include: { versions: { orderBy: { fromMonth: "desc" } } },
  });
  const base = rule.versions.find((v) => v.fromMonth <= month);
  if (!base) return;
  const data = { ...pickFields(base), accountId };
  await tx.recurringVersion.upsert({
    where: { recurringId_fromMonth: { recurringId, fromMonth: month } },
    create: { ...data, recurringId, fromMonth: month },
    update: data,
  });
  await tx.recurringVersion.updateMany({ where: { recurringId, fromMonth: { gt: month } }, data: { accountId } });
  await tx.cashFlow.updateMany({
    where: {
      recurringId,
      monthlyBudget: { month: { gt: month, ...(rule.endMonth ? { lt: rule.endMonth } : {}) } },
    },
    data: { accountId },
  });
}

/**
 * 반복 저축의 연결 목표를 `month` 와 그 이후에 적용한다. 범위는 통장과 같다.
 * 연결이 바뀐 이후 달 항목(바뀌기 전 상태)을 돌려준다. 적립 기록은 호출한 쪽이 맞춘다
 */
export async function applyGoalForward(tx: Tx, recurringId: string, month: string, bucketId: string | null) {
  const rule = await tx.recurring.findUniqueOrThrow({
    where: { id: recurringId },
    include: { versions: { orderBy: { fromMonth: "desc" } } },
  });
  const base = rule.versions.find((v) => v.fromMonth <= month);
  if (base?.type === "SAVING") {
    const data = { ...pickFields(base), bucketId };
    await tx.recurringVersion.upsert({
      where: { recurringId_fromMonth: { recurringId, fromMonth: month } },
      create: { ...data, recurringId, fromMonth: month },
      update: data,
    });
  }
  await tx.recurringVersion.updateMany({
    where: { recurringId, type: "SAVING", fromMonth: { gt: month } },
    data: { bucketId },
  });
  const later = await tx.cashFlow.findMany({
    where: {
      recurringId,
      type: "SAVING",
      monthlyBudget: { month: { gt: month, ...(rule.endMonth ? { lt: rule.endMonth } : {}) } },
    },
  });
  await tx.cashFlow.updateMany({ where: { id: { in: later.map((l) => l.id) } }, data: { bucketId } });
  return later;
}

/** 구독의 통장을 바꾸고 현재와 이후 예산 월의 연결 항목에 적용한다. 지워진 구독이면 아무것도 안 한다 */
export async function setSubscriptionAccount(
  userId: string,
  subscriptionId: string,
  accountId: string | null,
  rule: BudgetRule,
  now: Date = new Date()
) {
  const before = await prisma.subscription.findFirst({ where: { id: subscriptionId, userId } });
  if (!before || before.accountId === accountId) return;
  const currentMonth = getCurrentBudgetMonth(rule, now);
  await addAutoEntries(userId, currentMonth, rule, now); // 지난 달은 바꾸기 전 통장으로 먼저 채운다
  const after = await prisma.subscription.update({ where: { id: subscriptionId }, data: { accountId } });
  await syncSubscriptionEntries(userId, before, after, rule, now);
}

export interface ImportCandidate extends RepeatFields {
  id: string;
}

/** `month` 로 가져올 수 있는 지난 예산 월의 지출·저축. 반복·구독 항목과 이번 달에 같은 유형·이름이 있는 것은 뺀다 */
export async function getImportCandidates(userId: string, month: string): Promise<ImportCandidate[]> {
  const prevMonth = shiftMonth(month, -1);
  const [source, current, repeating] = await Promise.all([
    prisma.cashFlow.findMany({
      where: {
        type: { in: ["EXPENSE", "SAVING"] },
        workplaceId: null,
        subscriptionId: null,
        monthlyBudget: { userId, month: prevMonth },
      },
      orderBy: { createdAt: "asc" },
    }),
    prisma.cashFlow.findMany({ where: { monthlyBudget: { userId, month } }, select: { type: true, title: true } }),
    repeatingIds(userId, prevMonth),
  ]);
  const taken = new Set(current.map((c) => `${c.type}|${c.title}`));
  return source
    .filter((s) => !(s.recurringId && repeating.has(s.recurringId)) && !taken.has(`${s.type}|${s.title}`))
    .map((s) => ({ id: s.id, ...pickFields(s) }));
}
