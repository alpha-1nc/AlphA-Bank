"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { getCurrentUserId } from "@/lib/auth";
import { getOrCreateMonthlyBudget } from "./budget";
import { EXPENSE_CATEGORY } from "@/lib/cashflow-categories";
import { ActionError, guard } from "@/lib/action-guard";

function assertBillingDay(day: number): number | null {
  if (!Number.isFinite(day)) return null;
  const d = Math.floor(day);
  if (d < 1 || d > 31) return null;
  return d;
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

const NOT_FOUND = "구독을 찾을 수 없어요. 새로고침해 주세요.";

export async function updateSubscription(id: string, data: UpdateSubscriptionData) {
  return guard("저장하지 못했어요. 잠시 후 다시 시도해 주세요.", async () => {
    const userId = await getCurrentUserId();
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

    const { count } = await prisma.subscription.updateMany({ where: { id, userId }, data: updateData });
    if (count === 0) throw new ActionError(NOT_FOUND);
    revalidatePath("/subscription", "page");
    revalidatePath("/", "page");
  });
}

export async function deleteSubscription(id: string) {
  return guard("삭제하지 못했어요. 잠시 후 다시 시도해 주세요.", async () => {
    const userId = await getCurrentUserId();
    const { count } = await prisma.subscription.deleteMany({ where: { id, userId } });
    if (count === 0) throw new ActionError(NOT_FOUND);
    revalidatePath("/subscription", "page");
    revalidatePath("/", "page");
  });
}

export async function toggleSubscriptionActive(id: string) {
  return guard("저장하지 못했어요. 잠시 후 다시 시도해 주세요.", async () => {
    const userId = await getCurrentUserId();
    const sub = await prisma.subscription.findFirst({
      where: { id, userId },
      select: { isActive: true },
    });
    if (!sub) throw new ActionError(NOT_FOUND);
    await prisma.subscription.updateMany({
      where: { id, userId },
      data: { isActive: !sub.isActive },
    });
    revalidatePath("/subscription", "page");
    revalidatePath("/", "page");
  });
}

/**
 * 구독 하나를 현재월 예산의 고정지출(EXPENSE / FIXED)로 추가합니다.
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

    const budget = await getOrCreateMonthlyBudget(month, userId);

    const existing = budget.transactions.find(
      (t) => t.type === "EXPENSE" && t.category === EXPENSE_CATEGORY.FIXED && t.title === sub.name
    );
    if (existing) return { alreadyExists: true };

    await prisma.cashFlow.create({
      data: {
        type: "EXPENSE",
        category: EXPENSE_CATEGORY.FIXED,
        title: sub.name,
        amount: sub.amount,
        isCompleted: false,
        monthlyBudgetId: budget.id,
      },
    });

    revalidatePath("/subscription", "page");
    revalidatePath("/budget", "page");
    return { alreadyExists: false };
  });
}

/**
 * 활성 구독 전체를 현재월 예산에 일괄 반영합니다.
 */
export async function addAllSubscriptionsToBudget(
  month: string
) {
  return guard("예산에 반영하지 못했어요. 잠시 후 다시 시도해 주세요.", async () => {
    const userId = await getCurrentUserId();
    const [activeSubs, budget] = await Promise.all([
      prisma.subscription.findMany({ where: { userId, isActive: true } }),
      getOrCreateMonthlyBudget(month, userId),
    ]);

    const existingTitles = new Set(
      budget.transactions
        .filter((t) => t.type === "EXPENSE" && t.category === EXPENSE_CATEGORY.FIXED)
        .map((t) => t.title)
    );

    const toAdd = activeSubs.filter((s) => !existingTitles.has(s.name));
    const skipped = activeSubs.length - toAdd.length;

    if (toAdd.length > 0) {
      await prisma.$transaction(
        toAdd.map((s) =>
          prisma.cashFlow.create({
            data: {
              type: "EXPENSE",
              category: EXPENSE_CATEGORY.FIXED,
              title: s.name,
              amount: s.amount,
              isCompleted: false,
              monthlyBudgetId: budget.id,
            },
          })
        )
      );
    }

    revalidatePath("/subscription", "page");
    revalidatePath("/budget", "page");
    return { added: toAdd.length, skipped };
  });
}
