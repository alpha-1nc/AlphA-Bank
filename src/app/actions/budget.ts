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

export interface AddCashFlowData {
  /** 섹션: INCOME | EXPENSE | SAVING */
  type: CashFlowSection;
  /** 섹션 내 카테고리 키 (INCOME은 생략/null) */
  category?: string | null;
  emoji?: string | null;
  title: string;
  amount: number;
  monthlyBudgetId: string;
}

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

export interface ImportPreviousMonthResult {
  added: number;
  skipped: number;
  /** 이전 달에 복사 대상(지출·저축·투자)이 하나도 없음 */
  noSource: boolean;
}

/**
 * 이전 달의 지출·저축·투자 항목을 현재 월로 불러옵니다 (수입·근무지 자동 수입 제외).
 * 금액·카테고리·이모지를 복사하고 isCompleted는 false로 생성합니다.
 * 이번 달 기존 항목은 삭제하지 않으며, 같은 type + title이 이미 있으면 건너뜁니다.
 */
export async function importPreviousMonthItems(currentMonth: string): Promise<ImportPreviousMonthResult> {
  const userId = await getCurrentUserId();
  const [yearStr, monthStr] = currentMonth.split("-");
  let year = parseInt(yearStr, 10);
  let month = parseInt(monthStr, 10);
  if (month === 1) {
    month = 12;
    year -= 1;
  } else {
    month -= 1;
  }
  const prevMonthStr = `${year}-${String(month).padStart(2, "0")}`;

  const [prevBudget, currentBudget] = await Promise.all([
    prisma.monthlyBudget.findFirst({
      where: { userId, month: prevMonthStr },
      include: {
        transactions: {
          where: { type: { in: ["EXPENSE", "SAVING"] }, workplaceId: null },
          orderBy: { createdAt: "asc" },
        },
      },
    }),
    getOrCreateMonthlyBudget(currentMonth, userId),
  ]);

  const source = prevBudget?.transactions ?? [];
  if (source.length === 0) return { added: 0, skipped: 0, noSource: true };

  const existingKeys = new Set(currentBudget.transactions.map((t) => `${t.type}|${t.title}`));
  const toCreate: typeof source = [];
  for (const t of source) {
    const key = `${t.type}|${t.title}`;
    if (existingKeys.has(key)) continue;
    existingKeys.add(key);
    toCreate.push(t);
  }

  if (toCreate.length > 0) {
    await prisma.cashFlow.createMany({
      data: toCreate.map((t) => ({
        type: t.type,
        category: t.category,
        emoji: t.emoji,
        title: t.title,
        amount: t.amount,
        isCompleted: false,
        monthlyBudgetId: currentBudget.id,
      })),
    });
  }

  revalidatePath("/budget");
  revalidatePath("/");
  return { added: toCreate.length, skipped: source.length - toCreate.length, noSource: false };
}

export interface UpdateCashFlowData {
  title?: string;
  amount?: string | number;
  /** 섹션 변경 시 category와 함께 전달 */
  type?: CashFlowSection;
  category?: string | null;
  /** 아이콘 저장값. null 이면 자동 */
  emoji?: string | null;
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
    include: { workplace: { select: { type: true } } },
  });
  if (!row) throw new ActionError(NOT_FOUND);
  return row;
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

    await prisma.cashFlow.update({ where: { id }, data: updateData });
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

    await prisma.cashFlow.create({
      data: {
        type: normalized.type,
        category: normalized.category,
        emoji: nextStoredIcon(null, data.emoji ?? null),
        title: data.title.trim(),
        amount: data.amount,
        monthlyBudgetId: data.monthlyBudgetId,
      },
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

export async function deleteCashFlow(id: string) {
  return guard("삭제하지 못했어요. 잠시 후 다시 시도해 주세요.", async () => {
    const row = await findMine(id);
    if (row.workplace && !isMonthlyWorkplace(row.workplace)) throw new ActionError(LINKED);
    await prisma.cashFlow.delete({ where: { id } });
    revalidateBudget();
  });
}
