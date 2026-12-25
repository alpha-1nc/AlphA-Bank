"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { getCurrentUserId } from "@/lib/auth";
import type { ActionResult } from "@/actions/action-types";
import type { LeaveGrant, WorkSchedule } from "@/generated/prisma";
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
}): Promise<ActionResult<WorkSchedule>> {
  try {
    const { id, workplaceId, type, startDate, endDate } = input;
    const invalid = validateSchedule(input);
    if (invalid) return { success: false, error: invalid };
    if (!(await findMonthlyWorkplace(workplaceId))) {
      return { success: false, error: "근무지를 찾을 수 없어요." };
    }

    const list = await prisma.workSchedule.findMany({ where: { workplaceId } });
    if (id && !list.some((s) => s.id === id)) {
      return { success: false, error: "일정을 찾을 수 없어요." };
    }
    const overlap = findVacationOverlap({ id, type, startDate, endDate }, list);
    if (overlap) {
      return {
        success: false,
        error: `이미 있는 ${SCHEDULE_LABEL[overlap.type as ScheduleType]} 일정과 겹쳐요.`,
      };
    }

    const data = { type, startDate, endDate };
    const saved = id
      ? await prisma.workSchedule.update({ where: { id }, data })
      : await prisma.workSchedule.create({ data: { ...data, workplaceId } });
    revalidate();
    return { success: true, data: saved };
  } catch (error) {
    return { success: false, error: toErrorMessage(error) };
  }
}

export async function deleteWorkSchedule(id: string): Promise<ActionResult<void>> {
  try {
    const userId = await getCurrentUserId();
    const { count } = await prisma.workSchedule.deleteMany({
      where: { id, workplace: { userId } },
    });
    if (count === 0) return { success: false, error: "일정을 찾을 수 없어요." };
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
    const { count } = await prisma.leaveGrant.deleteMany({
      where: { id, workplace: { userId } },
    });
    if (count === 0) return { success: false, error: "받은 기록을 찾을 수 없어요." };
    revalidate();
    return { success: true, data: undefined };
  } catch (error) {
    return { success: false, error: toErrorMessage(error) };
  }
}
