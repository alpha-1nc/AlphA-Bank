"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { getCurrentUserId } from "@/lib/auth";
import { ensureUserRowExists } from "@/lib/ensure-user";
import {
  normalizeSectionCategory,
  type CashFlowSection,
} from "@/lib/cashflow-categories";
import { isMonthlyWorkplace } from "@/lib/workplace-type";
import { nextStoredIcon } from "@/lib/cashflow-icons";
import { ActionError, guard } from "@/lib/action-guard";
import { getBudgetRule } from "./settings";
import { getCurrentBudgetMonth, isValidMonth } from "@/lib/budget-period";
import {
  applyAccountForward,
  applyForward,
  applyGoalForward,
  getImportCandidates,
  setSubscriptionAccount,
  startRepeat,
  stopRepeat,
  type RepeatFields,
} from "@/lib/auto-entries";
import { ownAccountId } from "@/lib/account-options";
import { ownBucketId, releaseContribution, syncContribution } from "@/lib/bucket-contributions";

export interface AddCashFlowData {
  /** 섹션: INCOME | EXPENSE | SAVING */
  type: CashFlowSection;
  /** 섹션 내 카테고리 키 (INCOME은 생략/null) */
  category?: string | null;
  emoji?: string | null;
  title: string;
  amount: number;
  monthlyBudgetId: string;
  /** 매달 반복 */
  repeat?: boolean;
  /** 월급날 보내둘 통장 */
  accountId?: string | null;
  /** 연결할 목표. 저축만 */
  bucketId?: string | null;
}

/** 반복 항목을 고치거나 지울 때의 범위 */
export type RepeatScope = "this" | "forward";

/**
 * 월별 예산을 조회하거나 없으면 빈 예산안만 새로 생성해 반환합니다.
 */
export async function getOrCreateMonthlyBudget(month: string, userId?: string) {
  const uid = userId ?? (await getCurrentUserId());
  await ensureUserRowExists(uid);
  const existing = await prisma.monthlyBudget.findFirst({
    where: { userId: uid, month },
    include: {
      transactions: { orderBy: { createdAt: "asc" } },
    },
  });
  if (existing) return existing;

  const budget = await prisma.monthlyBudget.create({
    data: { userId: uid, month },
  });
  return prisma.monthlyBudget.findFirstOrThrow({
    where: { id: budget.id },
    include: { transactions: { orderBy: { createdAt: "asc" } } },
  });
}

/**
 * 지난 예산 월에서 고른 지출·저축 항목을 `currentMonth` 로 복사합니다. 집행 체크는 끈 상태입니다.
 * 가져올 수 없는 id 는 건너뜁니다.
 */
export async function importPreviousMonthItems(currentMonth: string, ids: string[]) {
  return guard("가져오지 못했어요. 잠시 후 다시 시도해 주세요.", async () => {
    const userId = await getCurrentUserId();
    if (!isValidMonth(currentMonth)) throw new ActionError("예산을 찾을 수 없어요. 새로고침해 주세요.");
    const budget = await getOrCreateMonthlyBudget(currentMonth, userId);
    const picked = (await getImportCandidates(userId, currentMonth)).filter((c) => ids.includes(c.id));
    const created = picked.length
      ? await prisma.cashFlow.createManyAndReturn({
          data: picked.map(({ id: _source, ...item }) => ({ ...item, monthlyBudgetId: budget.id })),
          select: { id: true },
        })
      : [];
    revalidateBudget();
    return { added: created.length, ids: created.map((c) => c.id) };
  });
}

export interface UpdateCashFlowData {
  title?: string;
  amount?: string | number;
  /** 섹션 변경 시 category와 함께 전달 */
  type?: CashFlowSection;
  category?: string | null;
  /** 아이콘 저장값. null 이면 자동 */
  emoji?: string | null;
  /** 매달 반복 스위치. 스위치를 안 보여준 화면은 생략 */
  repeat?: boolean;
  /** 반복 항목의 적용 범위. 기본은 이번 달만 */
  scope?: RepeatScope;
  /** 월급날 보내둘 통장. null 이면 미지정, 생략하면 그대로 */
  accountId?: string | null;
  /** 연결할 목표. 저축만. null 이면 끊고, 생략하면 그대로 */
  bucketId?: string | null;
}

const NOT_FOUND = "내역을 찾을 수 없어요. 새로고침해 주세요.";
const LINKED = "근무 기록에서 만든 항목이라 여기서는 바꿀 수 없어요.";

function revalidateBudget() {
  revalidatePath("/budget");
  revalidatePath("/asset");
  revalidatePath("/bucket");
  revalidatePath("/");
}

/** 지난 예산 월의 반복 항목은 그 항목만 바꾼다 */
async function isPastMonth(month: string): Promise<boolean> {
  return month < getCurrentBudgetMonth(await getBudgetRule());
}

async function findMine(id: string) {
  const userId = await getCurrentUserId();
  const row = await prisma.cashFlow.findFirst({
    where: { id, monthlyBudget: { userId } },
    include: { workplace: { select: { type: true } }, monthlyBudget: { select: { month: true, userId: true } } },
  });
  if (!row) throw new ActionError(NOT_FOUND);
  return row;
}

/** 그 예산 월에 반복 중인 항목이면 Recurring.id */
async function activeRepeatId(row: { recurringId: string | null }, month: string): Promise<string | null> {
  if (!row.recurringId) return null;
  const rule = await prisma.recurring.findUnique({ where: { id: row.recurringId } });
  return rule && (!rule.endMonth || month < rule.endMonth) ? rule.id : null;
}

/** 반복은 현재 예산 월부터의 지출·저축에만 켤 수 있다 */
async function assertCanRepeat(type: string, month: string) {
  if (type === "INCOME" || month < getCurrentBudgetMonth(await getBudgetRule())) {
    throw new ActionError("이 항목은 매달 반복할 수 없어요.");
  }
}

/**
 * 개별 CashFlow(현금흐름)의 이름, 금액, 섹션·카테고리, 아이콘을 수정합니다.
 * 알바 근무지에서 동기화된 수입(workplaceId 있음)은 근무 기록에서만 갱신됩니다.
 * 월급제 급여는 금액·아이콘만 고칠 수 있습니다.
 */
export async function updateCashFlow(id: string, data: UpdateCashFlowData) {
  return guard("저장하지 못했어요. 잠시 후 다시 시도해 주세요.", async () => {
    const row = await findMine(id);
    if (row.workplace) {
      if (!isMonthlyWorkplace(row.workplace)) throw new ActionError(LINKED);
      data = { amount: data.amount, emoji: data.emoji };
    }
    // 콜대기 수당은 금액·아이콘만 고친다
    if (row.allowanceWorkplaceId) data = { amount: data.amount, emoji: data.emoji };

    const updateData: {
      title?: string;
      amount?: number;
      type?: string;
      category?: string | null;
      emoji?: string | null;
    } = {};

    if (data.title !== undefined) {
      const trimmed = data.title.trim();
      if (!trimmed) throw new ActionError("내역을 입력해 주세요.");
      updateData.title = trimmed;
    }
    if (data.amount !== undefined) {
      const num = typeof data.amount === "string" ? parseInt(data.amount, 10) : data.amount;
      if (isNaN(num) || num < 0) throw new ActionError("금액을 올바르게 입력해 주세요.");
      updateData.amount = num;
    }
    if (data.type !== undefined) {
      const normalized = normalizeSectionCategory(data.type, data.category);
      if (!normalized) throw new ActionError("구분과 카테고리를 골라 주세요.");
      updateData.type = normalized.type;
      updateData.category = normalized.category;
    }
    if (data.emoji !== undefined) {
      updateData.emoji = nextStoredIcon(row.emoji, data.emoji);
    }

    const month = row.monthlyBudget.month;
    const changes = Object.fromEntries(
      Object.entries(updateData).filter(([key, value]) => row[key as keyof RepeatFields] !== value),
    ) as Partial<RepeatFields>;
    const next = { ...row, ...changes };
    const repeatId = await activeRepeatId(row, month);
    const turnOn = data.repeat === true && !repeatId;
    if (turnOn) {
      if (row.workplaceId || row.subscriptionId) throw new ActionError("이 항목은 매달 반복할 수 없어요.");
      await assertCanRepeat(next.type, month);
    }
    const past = await isPastMonth(month);
    const turnOff = !past && data.repeat === false && !!repeatId;
    const changed = Object.keys(changes).length > 0;
    // 수입으로 바꾸면 그 항목만 반복에서 뺀다
    const detach = !!repeatId && !turnOff && next.type === "INCOME";
    const forward = !past && !!repeatId && !turnOff && !detach && changed && data.scope === "forward";
    // 통장은 금액 수정이 아니다. 통장만 바꾸면 묻지 않고 이후에도 적용한다
    let accountId = row.accountId;
    if (next.type === "INCOME") accountId = null;
    else if (data.accountId !== undefined) accountId = await ownAccountId(row.monthlyBudget.userId, data.accountId);
    const accountChanged = accountId !== row.accountId;
    const accountForward =
      !past && !!repeatId && !turnOff && !detach && accountChanged && (forward || !changed);
    // 목표도 통장과 같은 규칙으로 이후에 적용한다
    let bucketId = row.bucketId;
    if (next.type !== "SAVING") bucketId = null;
    else if (data.bucketId !== undefined && data.bucketId !== row.bucketId) {
      bucketId = await ownBucketId(row.monthlyBudget.userId, data.bucketId);
    }
    const bucketChanged = bucketId !== row.bucketId;
    const goalForward =
      !past && !!repeatId && !turnOff && !detach && next.type === "SAVING" && bucketChanged && (forward || !changed);
    const edited =
      (changed && !forward && !!(repeatId || row.subscriptionId)) ||
      // 직접 고친 수당은 다시 계산하지 않는다
      (!!row.allowanceWorkplaceId && changes.amount !== undefined);

    const goalSkipped = await prisma.$transaction(async (tx) => {
      const saved = await tx.cashFlow.update({
        where: { id },
        data: { ...changes, accountId, bucketId, ...(edited ? { isEdited: true } : {}), ...(detach ? { recurringId: null } : {}) },
      });
      // 저축이 아니게 바꾸면 이후 달의 연결도 끊는다
      if (forward) {
        await applyForward(tx, repeatId, month, changes.type && next.type !== "SAVING" ? { ...changes, bucketId: null } : changes);
      }
      if (accountForward) await applyAccountForward(tx, repeatId, month, accountId);
      if (turnOff) await stopRepeat(tx, repeatId, month);
      const later = goalForward ? await applyGoalForward(tx, repeatId, month, bucketId) : [];
      if (turnOn) await startRepeat(tx, row.monthlyBudget.userId, month, { ...next, accountId, bucketId });
      for (const item of [saved, ...later]) await syncContribution(tx, item.id);
      // 이미 집행한 항목에 처음 연결하면 더하지 않는다
      return !!bucketId && [{ ...saved, bucketId: row.bucketId }, ...later].some((i) => i.isCompleted && !i.bucketId);
    });
    // 구독 항목의 통장을 바꾸면 구독의 통장도 바뀐다
    if (row.subscriptionId && accountChanged && next.type !== "INCOME") {
      await setSubscriptionAccount(row.monthlyBudget.userId, row.subscriptionId, accountId, await getBudgetRule());
    }
    revalidateBudget();
    return { goalSkipped };
  });
}

/**
 * 아이콘만 갱신합니다. 알바 동기화 항목(workplaceId 있음)도 허용 — 아이콘은 표시용이며
 * 금액·제목·구분·카테고리는 이 경로로 바뀌지 않습니다.
 */
export async function updateCashFlowIcon(id: string, choice: string | null) {
  return guard("저장하지 못했어요. 잠시 후 다시 시도해 주세요.", async () => {
    const row = await findMine(id);
    await prisma.cashFlow.update({ where: { id }, data: { emoji: nextStoredIcon(row.emoji, choice) } });
    revalidateBudget();
  });
}

export async function addCashFlow(data: AddCashFlowData) {
  return guard("저장하지 못했어요. 잠시 후 다시 시도해 주세요.", async () => {
    const userId = await getCurrentUserId();
    const budget = await prisma.monthlyBudget.findFirst({
      where: { id: data.monthlyBudgetId, userId },
    });
    if (!budget) throw new ActionError("예산을 찾을 수 없어요. 새로고침해 주세요.");

    const normalized = normalizeSectionCategory(data.type, data.category);
    if (!normalized) throw new ActionError("구분과 카테고리를 골라 주세요.");

    if (data.repeat) await assertCanRepeat(normalized.type, budget.month);
    const accountId = normalized.type === "INCOME" ? null : await ownAccountId(userId, data.accountId);
    const bucketId = normalized.type === "SAVING" ? await ownBucketId(userId, data.bucketId) : null;
    const id = await prisma.$transaction(async (tx) => {
      const item = await tx.cashFlow.create({
        data: {
          type: normalized.type,
          category: normalized.category,
          emoji: nextStoredIcon(null, data.emoji ?? null),
          title: data.title.trim(),
          amount: data.amount,
          monthlyBudgetId: data.monthlyBudgetId,
          accountId,
          bucketId,
        },
      });
      if (data.repeat) await startRepeat(tx, userId, budget.month, item);
      return item.id;
    });
    revalidateBudget();
    return { id };
  });
}

export async function toggleCashFlow(id: string, currentStatus: boolean) {
  return guard("저장하지 못했어요. 잠시 후 다시 시도해 주세요.", async () => {
    await findMine(id);
    await prisma.$transaction(async (tx) => {
      // 이미 바뀐 상태면 아무것도 하지 않아 겹친 요청은 한 번만 반영된다
      const { count } = await tx.cashFlow.updateMany({
        where: { id, isCompleted: currentStatus },
        data: { isCompleted: !currentStatus },
      });
      if (count === 1) await syncContribution(tx, id, !currentStatus);
    });
    revalidateBudget();
  });
}

export async function deleteCashFlow(id: string, scope: RepeatScope = "this") {
  return guard("삭제하지 못했어요. 잠시 후 다시 시도해 주세요.", async () => {
    const row = await findMine(id);
    if (row.workplace && !isMonthlyWorkplace(row.workplace)) throw new ActionError(LINKED);
    const month = row.monthlyBudget.month;
    const repeatId = scope === "forward" && !(await isPastMonth(month)) ? await activeRepeatId(row, month) : null;
    await prisma.$transaction(async (tx) => {
      if (repeatId) await stopRepeat(tx, repeatId, month);
      await releaseContribution(tx, id);
      await tx.cashFlow.delete({ where: { id } });
    });
    revalidateBudget();
  });
}

/** 통장 미지정 항목의 통장을 한 번에 정합니다. 적용 범위는 항목을 하나씩 바꿀 때와 같습니다 */
export async function assignAccounts(list: { id: string; accountId: string }[]) {
  for (const { id, accountId } of list) {
    const result = await updateCashFlow(id, { accountId });
    if (!result.success) return result;
  }
  return guard("저장하지 못했어요. 잠시 후 다시 시도해 주세요.", async () => undefined);
}
