"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { getCurrentUserId } from "@/lib/auth";
import type { ActionResult } from "@/actions/action-types";
import {
  getKstMonthRangeUtc,
  getKstYearRangeUtc,
  normalizeKstCalendarDateUtc,
} from "@/lib/kst-month-range";
import type { WorkRecord } from "@/generated/prisma";
import { syncWorkplaceIncomeBudgetLines } from "@/lib/work-budget-sync";

function toErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Prisma `WorkRecord` 스칼라만 — 생성 시 id·타임스탬프 제외 */
export type CreateWorkRecordInput = Omit<
  WorkRecord,
  "id" | "createdAt" | "updatedAt"
>;

export async function getWorkRecordsByMonth(
  workplaceId: string,
  year: number,
  month: number
): Promise<ActionResult<WorkRecord[]>> {
  try {
    const userId = await getCurrentUserId();
    const { startInclusive, endInclusive } = getKstMonthRangeUtc(year, month);

    const rows = await prisma.workRecord.findMany({
      where: {
        workplaceId,
        workplace: { userId },
        date: {
          gte: startInclusive,
          lte: endInclusive,
        },
      },
      orderBy: [{ date: "asc" }, { startTime: "asc" }],
    });

    return { success: true, data: rows };
  } catch (error) {
    return { success: false, error: toErrorMessage(error) };
  }
}

/** 주차·기간 계산용: 클라이언트가 계산한 UTC 구간(월 경계 포함 주) 조회 */
export async function getWorkRecordsByDateRange(
  workplaceId: string,
  startInclusive: Date,
  endInclusive: Date
): Promise<ActionResult<WorkRecord[]>> {
  try {
    const userId = await getCurrentUserId();
    const rows = await prisma.workRecord.findMany({
      where: {
        workplaceId,
        workplace: { userId },
        date: {
          gte: startInclusive,
          lte: endInclusive,
        },
      },
      orderBy: [{ date: "asc" }, { startTime: "asc" }],
    });
    return { success: true, data: rows };
  } catch (error) {
    return { success: false, error: toErrorMessage(error) };
  }
}

const BATCH_MAX = 62;

/** 내 근무지가 아니거나 퇴사한 곳이면 이유를 돌려준다. 퇴사한 근무지의 기록은 보기만 한다 */
async function writeBlockReason(workplaceId: string, userId: string): Promise<string | null> {
  const wp = await prisma.workplace.findFirst({ where: { id: workplaceId, userId } });
  if (!wp) return "근무지를 찾을 수 없습니다.";
  return wp.isActive ? null : "퇴사한 근무지는 보기만 할 수 있어요.";
}

export async function createWorkRecordsBatch(
  records: CreateWorkRecordInput[]
): Promise<ActionResult<{ count: number }>> {
  if (records.length === 0) {
    return { success: false, error: "등록할 근무가 없습니다." };
  }
  if (records.length > BATCH_MAX) {
    return {
      success: false,
      error: `한 번에 최대 ${BATCH_MAX}건까지 등록할 수 있습니다.`,
    };
  }
  const workplaceId = records[0].workplaceId;
  if (records.some((r) => r.workplaceId !== workplaceId)) {
    return { success: false, error: "근무지가 일치하지 않습니다." };
  }

  try {
    const userId = await getCurrentUserId();
    const blocked = await writeBlockReason(workplaceId, userId);
    if (blocked) return { success: false, error: blocked };

    await prisma.workRecord.createMany({
      data: records.map((data) => ({
        workplaceId: data.workplaceId,
        date: normalizeKstCalendarDateUtc(new Date(data.date)),
        startTime:
          data.startTime != null ? new Date(data.startTime) : null,
        endTime: data.endTime != null ? new Date(data.endTime) : null,
        breakTimeMinutes: data.breakTimeMinutes ?? null,
        hourlyWage: data.hourlyWage,
        isWeeklyAllowanceActive: data.isWeeklyAllowanceActive,
        isTaxActive: data.isTaxActive,
        overtimeMinutes: data.overtimeMinutes ?? null,
        nightMinutes: data.nightMinutes ?? null,
        holidayMinutes: data.holidayMinutes ?? null,
        bonusAmount: data.bonusAmount ?? null,
        isBonusTaxable: data.isBonusTaxable ?? null,
        leaveUsed: data.leaveUsed ?? null,
      })),
    });
    await syncWorkplaceIncomeBudgetLines(workplaceId);
    revalidatePath("/work");
    revalidatePath("/", "page");
    return { success: true, data: { count: records.length } };
  } catch (error) {
    return { success: false, error: toErrorMessage(error) };
  }
}

export async function createWorkRecord(
  data: CreateWorkRecordInput
): Promise<ActionResult<WorkRecord>> {
  try {
    const userId = await getCurrentUserId();
    const blocked = await writeBlockReason(data.workplaceId, userId);
    if (blocked) return { success: false, error: blocked };

    const dateNorm = normalizeKstCalendarDateUtc(new Date(data.date));

    const created = await prisma.workRecord.create({
      data: {
        workplaceId: data.workplaceId,
        date: dateNorm,
        startTime:
          data.startTime != null ? new Date(data.startTime) : null,
        endTime: data.endTime != null ? new Date(data.endTime) : null,
        breakTimeMinutes: data.breakTimeMinutes ?? null,
        hourlyWage: data.hourlyWage,
        isWeeklyAllowanceActive: data.isWeeklyAllowanceActive,
        isTaxActive: data.isTaxActive,
        overtimeMinutes: data.overtimeMinutes ?? null,
        nightMinutes: data.nightMinutes ?? null,
        holidayMinutes: data.holidayMinutes ?? null,
        bonusAmount: data.bonusAmount ?? null,
        isBonusTaxable: data.isBonusTaxable ?? null,
        leaveUsed: data.leaveUsed ?? null,
      },
    });
    await syncWorkplaceIncomeBudgetLines(data.workplaceId);
    revalidatePath("/work");
    revalidatePath("/", "page");
    return { success: true, data: created };
  } catch (error) {
    return { success: false, error: toErrorMessage(error) };
  }
}

export async function updateWorkRecord(
  id: string,
  data: Partial<WorkRecord>
): Promise<ActionResult<WorkRecord>> {
  try {
    const userId = await getCurrentUserId();
    const before = await prisma.workRecord.findFirst({
      where: { id, workplace: { userId } },
    });
    if (!before) {
      return { success: false, error: "근무 기록을 찾을 수 없습니다." };
    }

    // 옮기는 경우까지 원래 근무지와 새 근무지를 모두 확인한다
    for (const wid of [before.workplaceId, data.workplaceId ?? before.workplaceId]) {
      const blocked = await writeBlockReason(wid, userId);
      if (blocked) return { success: false, error: blocked };
    }

    const {
      id: _ignoredId,
      createdAt: _c,
      updatedAt: _u,
      ...rest
    } = data;

    const payload: Partial<Omit<WorkRecord, "id" | "createdAt" | "updatedAt">> =
      { ...rest };

    if (rest.date !== undefined) {
      payload.date = normalizeKstCalendarDateUtc(new Date(rest.date));
    }
    if (rest.startTime !== undefined) {
      payload.startTime =
        rest.startTime != null ? new Date(rest.startTime) : null;
    }
    if (rest.endTime !== undefined) {
      payload.endTime =
        rest.endTime != null ? new Date(rest.endTime) : null;
    }
    if (rest.breakTimeMinutes !== undefined) {
      payload.breakTimeMinutes = rest.breakTimeMinutes ?? null;
    }

    const updated = await prisma.workRecord.update({
      where: { id },
      data: payload,
    });
    await syncWorkplaceIncomeBudgetLines(updated.workplaceId);
    if (before.workplaceId !== updated.workplaceId) {
      await syncWorkplaceIncomeBudgetLines(before.workplaceId);
    }
    revalidatePath("/work");
    revalidatePath("/", "page");
    return { success: true, data: updated };
  } catch (error) {
    return { success: false, error: toErrorMessage(error) };
  }
}

export async function sumLeaveUsedForYear(
  workplaceId: string,
  year: number
): Promise<ActionResult<number>> {
  try {
    const userId = await getCurrentUserId();
    const { startInclusive, endInclusive } = getKstYearRangeUtc(year);
    const agg = await prisma.workRecord.aggregate({
      where: {
        workplaceId,
        workplace: { userId },
        date: { gte: startInclusive, lte: endInclusive },
      },
      _sum: { leaveUsed: true },
    });
    const v = agg._sum.leaveUsed;
    return { success: true, data: v != null ? Number(v) : 0 };
  } catch (error) {
    return { success: false, error: toErrorMessage(error) };
  }
}

export async function deleteWorkRecord(
  id: string
): Promise<ActionResult<void>> {
  try {
    const userId = await getCurrentUserId();
    const row = await prisma.workRecord.findFirst({
      where: { id, workplace: { userId } },
    });
    if (!row) {
      return { success: false, error: "근무 기록을 찾을 수 없습니다." };
    }
    const blocked = await writeBlockReason(row.workplaceId, userId);
    if (blocked) return { success: false, error: blocked };
    await prisma.workRecord.delete({ where: { id } });
    await syncWorkplaceIncomeBudgetLines(row.workplaceId);
    revalidatePath("/work");
    revalidatePath("/", "page");
    return { success: true, data: undefined };
  } catch (error) {
    return { success: false, error: toErrorMessage(error) };
  }
}
