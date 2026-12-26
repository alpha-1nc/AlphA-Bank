"use server";

import { revalidatePath } from "next/cache";
import type { Prisma, Subscription } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { getCurrentUserId } from "@/lib/auth";
import { getOrCreateMonthlyBudget } from "./budget";
import { EXPENSE_CATEGORY } from "@/lib/cashflow-categories";
import { ActionError, guard } from "@/lib/action-guard";
import { getBudgetRule } from "./settings";
import { getCurrentBudgetMonth } from "@/lib/budget-period";
import { addAutoEntries, syncSubscriptionEntries } from "@/lib/auto-entries";

function assertBillingDay(day: number): number | null {
  if (!Number.isFinite(day)) return null;
  const d = Math.floor(day);
  if (d < 1 || d > 31) return null;
  return d;
}

const NOT_FOUND = "구독을 찾을 수 없어요. 새로고침해 주세요.";

/**
 * 구독을 바꾸거나 지운다. 지난 달은 바꾸기 전 값으로 먼저 채우고, 이후의 연결 항목을 맞춘다.
 * `change` 가 null 이면 삭제.
 */
async function changeSubscription(
  id: string,
  change: ((before: Subscription) => Prisma.SubscriptionUpdateInput) | null
) {
  const userId = await getCurrentUserId();
  const before = await prisma.subscription.findFirst({ where: { id, userId } });
  if (!before) throw new ActionError(NOT_FOUND);

  const rule = await getBudgetRule();
  const currentMonth = getCurrentBudgetMonth(rule);
  await addAutoEntries(userId, currentMonth, rule);

  let after: Subscription | null = null;
  if (change) {
    after = await prisma.subscription.update({
      where: { id },
      data: { ...change(before), autoFromMonth: currentMonth },
    });
  } else {
    await prisma.subscription.delete({ where: { id } });
  }
  await syncSubscriptionEntries(userId, before, after, rule);

  revalidatePath("/subscription", "page");
  revalidatePath("/budget", "page");
  revalidatePath("/", "page");
}

export interface AddSubscriptionData {
  name: string;
  amount: number;
  billingDay: number;
  category: string;
}

export async function addSubscription(data: AddSubscriptionData) {
  return guard("저장하지 못했어요. 잠시 후 다시 시도해 주세요.", async () => {
    const userId = await getCurrentUserId();
    if (!data.name.trim()) throw new ActionError("서비스명을 입력해 주세요.");
    if (!Number.isFinite(data.amount) || data.amount < 0) throw new ActionError("금액을 올바르게 입력해 주세요.");
    const billingDay = assertBillingDay(data.billingDay);
    if (billingDay === null) throw new ActionError("결제일은 1~31 사이로 입력해 주세요.");

    await prisma.subscription.create({
      data: {
        userId,
        name: data.name.trim(),
        amount: data.amount,
        billingDay,
        category: data.category,
      },
    });
    revalidatePath("/subscription", "page");
    revalidatePath("/", "page");
  });
}

export interface UpdateSubscriptionData {
  name?: string;
  amount?: number;
  billingDay?: number;
  category?: string;
}

export async function updateSubscription(id: string, data: UpdateSubscriptionData) {
  return guard("저장하지 못했어요. 잠시 후 다시 시도해 주세요.", async () => {
    const updateData: Record<string, unknown> = {};

    if (data.name !== undefined) {
      const trimmed = data.name.trim();
      if (!trimmed) throw new ActionError("서비스명을 입력해 주세요.");
      updateData.name = trimmed;
    }
    if (data.amount !== undefined) {
      if (isNaN(data.amount) || data.amount < 0) throw new ActionError("금액을 올바르게 입력해 주세요.");
      updateData.amount = data.amount;
    }
    if (data.billingDay !== undefined) {
      const d = assertBillingDay(data.billingDay);
      if (d === null) throw new ActionError("결제일은 1~31 사이로 입력해 주세요.");
      updateData.billingDay = d;
    }
    if (data.category !== undefined && data.category.trim()) {
      updateData.category = data.category;
    }

    await changeSubscription(id, () => updateData);
  });
}

export async function deleteSubscription(id: string) {
  return guard("삭제하지 못했어요. 잠시 후 다시 시도해 주세요.", async () => {
    await changeSubscription(id, null);
  });
}

export async function toggleSubscriptionActive(id: string) {
  return guard("저장하지 못했어요. 잠시 후 다시 시도해 주세요.", async () => {
    await changeSubscription(id, (before) => ({ isActive: !before.isActive }));
  });
}

/**
 * 구독 하나를 현재월 예산의 고정지출(EXPENSE / FIXED)로 추가합니다. 항목은 구독 ID로 연결합니다.
 */
export async function addSubscriptionToBudget(
  subscriptionId: string,
  month: string
) {
  return guard("예산에 반영하지 못했어요. 잠시 후 다시 시도해 주세요.", async () => {
    const userId = await getCurrentUserId();
    const sub = await prisma.subscription.findFirst({
      where: { id: subscriptionId, userId },
    });
    if (!sub) throw new ActionError(NOT_FOUND);

    // 자동 입력을 먼저 해야 같은 결제가 두 번 들어가지 않는다
    await addAutoEntries(userId, month, await getBudgetRule());
    const budget = await getOrCreateMonthlyBudget(month, userId);

    const existing = budget.transactions.find(
      (t) =>
        t.subscriptionId === sub.id ||
        (t.type === "EXPENSE" && t.category === EXPENSE_CATEGORY.FIXED && t.title === sub.name)
    );
    if (existing) return { alreadyExists: true };

    const entry = { sourceId: sub.id, budgetMonth: month };
    await prisma.$transaction([
      prisma.autoEntry.upsert({ where: { sourceId_budgetMonth: entry }, create: entry, update: {} }),
      prisma.cashFlow.create({
        data: {
          type: "EXPENSE",
          category: EXPENSE_CATEGORY.FIXED,
          title: sub.name,
          amount: sub.amount,
          isCompleted: false,
          monthlyBudgetId: budget.id,
          subscriptionId: sub.id,
        },
      }),
    ]);

    revalidatePath("/subscription", "page");
    revalidatePath("/budget", "page");
    return { alreadyExists: false };
  });
}
