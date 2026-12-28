"use server";

import { revalidatePath } from "next/cache";
import type { ActionResult } from "@/actions/action-types";
import { getBudgetRule } from "@/app/actions/settings";
import { getCurrentUserId } from "@/lib/auth";
import { refreshNights, syncOnCallAllowances } from "@/lib/oncall-allowance";
import { nightsOf, validateSupport, type NightValue, type Support } from "@/lib/oncall-rules";
import { prisma } from "@/lib/prisma";
import { WORKPLACE_TYPE } from "@/lib/workplace-type";

const toErrorMessage = (e: unknown) => (e instanceof Error ? e.message : String(e));

function revalidate() {
  for (const path of ["/work", "/budget", "/asset", "/"]) revalidatePath(path);
}

const validValue = (v: Partial<NightValue>) =>
  (v.amount === undefined || (Number.isInteger(v.amount) && v.amount >= 0 && v.amount <= 100_000_000)) &&
  (v.leaveDays === undefined ||
    (v.leaveDays >= 0 && v.leaveDays <= 31 && Number.isInteger(v.leaveDays * 2)));

/** `overrides` 는 직접 고친 값만 밤 날짜별로 넘긴다 */
export async function addOnCallSupport(
  input: Support & { scheduleId: string; overrides?: Record<string, Partial<NightValue>> }
): Promise<ActionResult<void>> {
  try {
    const userId = await getCurrentUserId();
    const { scheduleId, date, startTime, endTime, overrides = {} } = input;
    const onCall = await prisma.workSchedule.findFirst({
      where: { id: scheduleId, type: "ONCALL", workplace: { userId, type: WORKPLACE_TYPE.MONTHLY } },
    });
    if (!onCall) return { success: false, error: "콜대기를 찾을 수 없어요." };
    const support = { date, startTime, endTime };
    const invalid = validateSupport(onCall, support);
    if (invalid) return { success: false, error: invalid };
    if (!Object.values(overrides).every(validValue)) {
      return { success: false, error: "금액과 휴가 일수(0.5일 단위)를 확인해 주세요." };
    }

    await prisma.onCallSupport.create({ data: { scheduleId, ...support } });
    await refreshNights(onCall.workplaceId, nightsOf(support), overrides);
    await syncOnCallAllowances(userId, onCall.workplaceId, await getBudgetRule());
    revalidate();
    return { success: true, data: undefined };
  } catch (error) {
    return { success: false, error: toErrorMessage(error) };
  }
}

export async function deleteOnCallSupport(id: string): Promise<ActionResult<void>> {
  try {
    const userId = await getCurrentUserId();
    const support = await prisma.onCallSupport.findFirst({
      where: { id, schedule: { workplace: { userId } } },
      include: { schedule: true },
    });
    if (!support) return { success: false, error: "지원 기록을 찾을 수 없어요." };
    await prisma.onCallSupport.delete({ where: { id } });
    await refreshNights(support.schedule.workplaceId, nightsOf(support));
    await syncOnCallAllowances(userId, support.schedule.workplaceId, await getBudgetRule());
    revalidate();
    return { success: true, data: undefined };
  } catch (error) {
    return { success: false, error: toErrorMessage(error) };
  }
}
