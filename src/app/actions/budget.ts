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
import { applyForward, getImportCandidates, startRepeat, stopRepeat, type RepeatFields } from "@/lib/auto-entries";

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
    if (picked.length > 0) {
      await prisma.cashFlow.createMany({
        data: picked.map(({ id: _source, ...item }) => ({ ...item, monthlyBudgetId: budget.id })),
      });
    }
    revalidateBudget();
    return { added: picked.length };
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
}

const NOT_FOUND = "내역을 찾을 수 없어요. 새로고침해 주세요.";
const LINKED = "근무 기록에서 만든 항목이라 여기서는 바꿀 수 없어요.";

function revalidateBudget() {
  revalidatePath("/budget");
  revalidatePath("/");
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
    const turnOff = data.repeat === false && !!repeatId;
    const changed = Object.keys(changes).length > 0;
    // 수입으로 바꾸면 그 항목만 반복에서 뺀다
    const detach = !!repeatId && !turnOff && next.type === "INCOME";
    const forward = !!repeatId && !turnOff && !detach && changed && data.scope === "forward";
    const edited = changed && !forward && !!(repeatId || row.subscriptionId);

    await prisma.$transaction(async (tx) => {
      await tx.cashFlow.update({
        where: { id },
        data: { ...changes, ...(edited ? { isEdited: true } : {}), ...(detach ? { recurringId: null } : {}) },
      });
      if (forward) await applyForward(tx, repeatId, month, changes);
      if (turnOff) await stopRepeat(tx, repeatId, month);
      if (turnOn) await startRepeat(tx, row.monthlyBudget.userId, month, next);
    });
    revalidateBudget();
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
    await prisma.$transaction(async (tx) => {
      const item = await tx.cashFlow.create({
        data: {
          type: normalized.type,
          category: normalized.category,
          emoji: nextStoredIcon(null, data.emoji ?? null),
          title: data.title.trim(),
          amount: data.amount,
          monthlyBudgetId: data.monthlyBudgetId,
        },
      });
      if (data.repeat) await startRepeat(tx, userId, budget.month, item);
    });
    revalidateBudget();
  });
}

export async function toggleCashFlow(id: string, currentStatus: boolean) {
  return guard("저장하지 못했어요. 잠시 후 다시 시도해 주세요.", async () => {
    await findMine(id);
    await prisma.cashFlow.update({ where: { id }, data: { isCompleted: !currentStatus } });
    revalidateBudget();
  });
}

export async function deleteCashFlow(id: string, scope: RepeatScope = "this") {
  return guard("삭제하지 못했어요. 잠시 후 다시 시도해 주세요.", async () => {
    const row = await findMine(id);
    if (row.workplace && !isMonthlyWorkplace(row.workplace)) throw new ActionError(LINKED);
    const month = row.monthlyBudget.month;
    const repeatId = scope === "forward" ? await activeRepeatId(row, month) : null;
    await prisma.$transaction(async (tx) => {
      if (repeatId) await stopRepeat(tx, repeatId, month);
      await tx.cashFlow.delete({ where: { id } });
    });
    revalidateBudget();
  });
}
