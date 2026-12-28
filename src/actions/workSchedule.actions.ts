"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { getCurrentUserId } from "@/lib/auth";
import type { ActionResult } from "@/actions/action-types";
import type { LeaveGrant, WorkSchedule } from "@/generated/prisma";
import { getBudgetRule } from "@/app/actions/settings";
import { refreshNights, syncOnCallAllowances } from "@/lib/oncall-allowance";
import {
  findOnCallOverlap,
  nightsOf,
  onCallDates,
  refreshRestriction,
  validateSupport,
} from "@/lib/oncall-rules";
import { WORKPLACE_TYPE } from "@/lib/workplace-type";
import {
  findVacationOverlap,
  isDateKey,
  SCHEDULE_LABEL,
  validateSchedule,
  type LeaveKind,
  type ScheduleType,
} from "@/lib/work-schedule";

function toErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function revalidate() {
  revalidatePath("/work");
  revalidatePath("/settings");
  revalidatePath("/budget");
  revalidatePath("/asset");
  revalidatePath("/");
}

/** 일정·휴가는 내 월급제 근무지에만 둔다 */
async function findMonthlyWorkplace(workplaceId: string) {
  const userId = await getCurrentUserId();
  return prisma.workplace.findFirst({
    where: { id: workplaceId, userId, type: WORKPLACE_TYPE.MONTHLY },
  });
}

export async function saveWorkSchedule(input: {
  id?: string;
  workplaceId: string;
  type: ScheduleType;
  startDate: string;
  endDate: string;
  isHalf?: boolean;
}): Promise<ActionResult<WorkSchedule>> {
  try {
    const { id, workplaceId, type } = input;
    let { startDate, endDate } = input;
    const isHalf = type === "REFRESH" && !!input.isHalf;
    const invalid = validateSchedule(input);
    if (invalid) return { success: false, error: invalid };
    if (!(await findMonthlyWorkplace(workplaceId))) {
      return { success: false, error: "근무지를 찾을 수 없어요." };
    }

    const list = await prisma.workSchedule.findMany({ where: { workplaceId }, include: { supports: true } });
    const existing = id ? list.find((s) => s.id === id) : undefined;
    if (id && !existing) {
      return { success: false, error: "일정을 찾을 수 없어요." };
    }
    if (type === "ONCALL") {
      // 날짜를 바꾸지 않은 기존 콜대기는 그대로 둔다
      const unchanged = existing?.type === "ONCALL" && existing.startDate === startDate && existing.endDate === endDate;
      if (!unchanged) ({ startDate, endDate } = onCallDates(startDate));
      if (findOnCallOverlap({ id, startDate, endDate }, list)) {
        return { success: false, error: "이미 있는 콜대기와 겹쳐요." };
      }
    }
    if (type === "REFRESH") {
      const blocked = refreshRestriction(startDate, endDate);
      if (blocked) return { success: false, error: blocked };
    }
    if (existing?.supports.some((s) => type !== "ONCALL" || validateSupport({ startDate, endDate }, s))) {
      return { success: false, error: "현장 지원 기록이 콜대기 밖이 돼요. 지원 기록을 먼저 지워 주세요." };
    }
    const overlap = findVacationOverlap({ id, type, startDate, endDate }, list);
    if (overlap) {
      return {
        success: false,
        error: `이미 있는 ${SCHEDULE_LABEL[overlap.type as ScheduleType]} 일정과 겹쳐요.`,
      };
    }

    const data = { type, startDate, endDate, isHalf: isHalf || null };
    const saved = id
      ? await prisma.workSchedule.update({ where: { id }, data })
      : await prisma.workSchedule.create({ data: { ...data, workplaceId } });
    if (type === "ONCALL" || existing?.type === "ONCALL") {
      await syncOnCallAllowances(await getCurrentUserId(), workplaceId, await getBudgetRule());
    }
    revalidate();
    return { success: true, data: saved };
  } catch (error) {
    return { success: false, error: toErrorMessage(error) };
  }
}

export async function deleteWorkSchedule(id: string): Promise<ActionResult<void>> {
  try {
    const userId = await getCurrentUserId();
    const found = await prisma.workSchedule.findFirst({
      where: { id, workplace: { userId } },
      include: { supports: true },
    });
    if (!found) return { success: false, error: "일정을 찾을 수 없어요." };
    await prisma.$transaction([
      prisma.onCallSupport.deleteMany({ where: { scheduleId: id } }),
      prisma.workSchedule.delete({ where: { id } }),
    ]);
    if (found.type === "ONCALL") {
      await refreshNights(found.workplaceId, found.supports.flatMap(nightsOf));
      await syncOnCallAllowances(userId, found.workplaceId, await getBudgetRule());
    }
    revalidate();
    return { success: true, data: undefined };
  } catch (error) {
    return { success: false, error: toErrorMessage(error) };
  }
}

export async function addLeaveGrant(input: {
  workplaceId: string;
  kind: LeaveKind;
  days: number;
  grantedDate: string;
}): Promise<ActionResult<LeaveGrant>> {
  try {
    const { workplaceId, kind, days, grantedDate } = input;
    if (kind !== "ANNUAL" && kind !== "REFRESH") {
      return { success: false, error: "휴가 종류를 골라주세요." };
    }
    if (!Number.isFinite(days) || days === 0 || Math.abs(days) > 365 || !Number.isInteger(days * 2)) {
      return { success: false, error: "일수는 0.5일 단위로 입력해 주세요." };
    }
    if (!isDateKey(grantedDate)) {
      return { success: false, error: "받은 날짜를 올바르게 입력해 주세요." };
    }
    if (!(await findMonthlyWorkplace(workplaceId))) {
      return { success: false, error: "근무지를 찾을 수 없어요." };
    }
    const created = await prisma.leaveGrant.create({
      data: { workplaceId, kind, days, grantedDate },
    });
    revalidate();
    return { success: true, data: created };
  } catch (error) {
    return { success: false, error: toErrorMessage(error) };
  }
}

export async function deleteLeaveGrant(id: string): Promise<ActionResult<void>> {
  try {
    const userId = await getCurrentUserId();
    // 자동으로 지급한 휴가는 지우지 않는다 (정정은 차감 기록으로)
    const { count } = await prisma.leaveGrant.deleteMany({
      where: { id, source: null, workplace: { userId } },
    });
    if (count === 0) return { success: false, error: "받은 기록을 찾을 수 없어요." };
    revalidate();
    return { success: true, data: undefined };
  } catch (error) {
    return { success: false, error: toErrorMessage(error) };
  }
}
