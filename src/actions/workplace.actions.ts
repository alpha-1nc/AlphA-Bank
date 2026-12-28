"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { getCurrentUserId } from "@/lib/auth";
import type { ActionResult } from "@/actions/action-types";
import type { Workplace } from "@/generated/prisma";
import { normalizeWorkplaceForClient } from "@/lib/workplace-client";
import { syncWorkplaceIncomeBudgetLines } from "@/lib/work-budget-sync";
import { WORKPLACE_TYPE } from "@/lib/workplace-type";
import { isDateKey } from "@/lib/work-schedule";
import { allowancesToJsonValue } from "@/lib/workplace-fulltime-json";
import type { Prisma } from "@/generated/prisma";
import { computeOrdinaryHourlyWage } from "@/utils/fulltime-calculator";
import type { Allowance } from "@/types/allowance";
import { getBudgetRule } from "@/app/actions/settings";
import { syncOnCallAllowances } from "@/lib/oncall-allowance";
import { PAY_TIMING, payTimingOf } from "@/lib/oncall-rules";

function toErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function validateHourlyWage(n: number): string | null {
  if (Number.isNaN(n) || n < 0) {
    return "시급을 올바르게 입력해 주세요.";
  }
  return null;
}

function validatePayday(n: number): string | null {
  if (!Number.isInteger(n) || n < 1 || n > 31) {
    return "월급일은 1~31 사이로 설정해 주세요.";
  }
  return null;
}

const PAY_PERIOD_MODES = {
  CALENDAR_MONTH: "CALENDAR_MONTH",
  ROLLING_BEFORE_PAYDAY: "ROLLING_BEFORE_PAYDAY",
} as const;

function validatePayPeriodMode(
  mode: string
): (typeof PAY_PERIOD_MODES)[keyof typeof PAY_PERIOD_MODES] | null {
  if (
    mode === PAY_PERIOD_MODES.CALENDAR_MONTH ||
    mode === PAY_PERIOD_MODES.ROLLING_BEFORE_PAYDAY
  ) {
    return mode;
  }
  return null;
}

export async function getWorkplaces(): Promise<ActionResult<Workplace[]>> {
  try {
    const userId = await getCurrentUserId();
    const list = await prisma.workplace.findMany({
      where: { userId },
      orderBy: [{ isActive: "desc" }, { createdAt: "asc" }],
    });
    return { success: true, data: list.map(normalizeWorkplaceForClient) };
  } catch (error) {
    return { success: false, error: toErrorMessage(error) };
  }
}

function validateMonthly(netPay: number, startMonth: string): string | null {
  if (!Number.isInteger(netPay) || netPay <= 0) {
    return "월 실수령액을 올바르게 입력해 주세요.";
  }
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(startMonth)) {
    return "자동 입력 시작 월을 선택해 주세요.";
  }
  return null;
}

function validateOnCall(data: MonthlyWorkplaceInput): string | null {
  if (data.allowancePayTiming !== undefined && !(data.allowancePayTiming in PAY_TIMING)) {
    return "수당 지급 시기를 골라 주세요.";
  }
  return data.refreshFirstGrantDate && !isDateKey(data.refreshFirstGrantDate)
    ? "리프레시 첫 지급일을 올바르게 입력해 주세요."
    : null;
}

function validateHireDate(hireDate: string | null | undefined): string | null {
  return hireDate && !isDateKey(hireDate) ? "입사일을 올바르게 입력해 주세요." : null;
}

/** 월급제는 이름·월급일·월 실수령액·시작 월만 받는다 */
export type MonthlyWorkplaceInput = {
  name: string;
  type: typeof WORKPLACE_TYPE.MONTHLY;
  paydayOfMonth: number;
  monthlyNetPay: number;
  salaryStartMonth: string;
  /** 연차 자동 계산에 쓰는 입사일 (선택). 빼면 저장된 값을 유지 */
  hireDate?: string | null;
  /** 콜대기 수당 지급 시기. 빼면 저장된 값을 유지 */
  allowancePayTiming?: string;
  /** 리프레시 첫 지급일. null 이면 자동 계산, 빼면 저장된 값을 유지 */
  refreshFirstGrantDate?: string | null;
};

export type CreateWorkplaceInput = {
  name: string;
  type: typeof WORKPLACE_TYPE.PARTTIME | typeof WORKPLACE_TYPE.FULLTIME;
  hourlyWage: number;
  isWeeklyAllowanceActive: boolean;
  isTaxActive: boolean;
  paydayOfMonth: number;
  payPeriodMode: string;
  monthlyBaseSalary?: number | null;
  allowances?: Allowance[] | null;
  taxDependents?: number | null;
  hireDate?: string | null;
  annualLeaveTotal?: number | null;
};

export async function createWorkplace(
  data: CreateWorkplaceInput | MonthlyWorkplaceInput
): Promise<ActionResult<Workplace>> {
  try {
    const userId = await getCurrentUserId();
    const name = data.name.trim();
    if (!name) {
      return { success: false, error: "근무지 이름은 비울 수 없습니다." };
    }
    const pe = validatePayday(data.paydayOfMonth);
    if (pe) {
      return { success: false, error: pe };
    }
    if (data.type === WORKPLACE_TYPE.MONTHLY) {
      const me =
        validateMonthly(data.monthlyNetPay, data.salaryStartMonth) ??
        validateHireDate(data.hireDate) ??
        validateOnCall(data);
      if (me) {
        return { success: false, error: me };
      }
      const created = await prisma.workplace.create({
        data: {
          userId,
          name,
          type: WORKPLACE_TYPE.MONTHLY,
          hourlyWage: 0,
          isWeeklyAllowanceActive: false,
          isTaxActive: false,
          paydayOfMonth: data.paydayOfMonth,
          monthlyNetPay: data.monthlyNetPay,
          salaryStartMonth: data.salaryStartMonth,
          hireDate: data.hireDate || null,
          allowancePayTiming: data.allowancePayTiming ?? null,
          refreshFirstGrantDate: data.refreshFirstGrantDate || null,
        },
      });
      revalidatePath("/work");
      revalidatePath("/settings");
      revalidatePath("/budget");
      revalidatePath("/", "page");
      return { success: true, data: normalizeWorkplaceForClient(created) };
    }
    const mode = validatePayPeriodMode(data.payPeriodMode);
    if (!mode) {
      return { success: false, error: "급여 기간 방식이 올바르지 않습니다." };
    }

    const isFull = data.type === WORKPLACE_TYPE.FULLTIME;

    if (isFull) {
      const monthly = data.monthlyBaseSalary ?? 0;
      if (!Number.isFinite(monthly) || monthly <= 0) {
        return { success: false, error: "월 기본급을 올바르게 입력해 주세요." };
      }
      const td = data.taxDependents ?? 1;
      if (!Number.isInteger(td) || td < 1 || td > 11) {
        return {
          success: false,
          error: "부양가족 수는 1~11 사이로 설정해 주세요.",
        };
      }
      const hw = computeOrdinaryHourlyWage(monthly);
      const allowances = data.allowances ?? [];
      const created = await prisma.workplace.create({
        data: {
          userId,
          name,
          type: WORKPLACE_TYPE.FULLTIME,
          hourlyWage: hw,
          isWeeklyAllowanceActive: false,
          isTaxActive: false,
          paydayOfMonth: data.paydayOfMonth,
          payPeriodMode: mode,
          monthlyBaseSalary: Math.floor(monthly),
          allowances: allowancesToJsonValue(allowances) as Prisma.InputJsonValue,
          taxDependents: td,
          hireDate: data.hireDate?.trim() || null,
          annualLeaveTotal:
            data.annualLeaveTotal != null && Number.isFinite(data.annualLeaveTotal)
              ? data.annualLeaveTotal
              : null,
        },
      });
      revalidatePath("/work");
      revalidatePath("/settings");
      revalidatePath("/", "page");
      return { success: true, data: normalizeWorkplaceForClient(created) };
    }

    const err = validateHourlyWage(data.hourlyWage);
    if (err) {
      return { success: false, error: err };
    }

    const created = await prisma.workplace.create({
      data: {
        userId,
        name,
        type: WORKPLACE_TYPE.PARTTIME,
        hourlyWage: data.hourlyWage,
        isWeeklyAllowanceActive: data.isWeeklyAllowanceActive,
        isTaxActive: data.isTaxActive,
        paydayOfMonth: data.paydayOfMonth,
        payPeriodMode: mode,
      },
    });
    revalidatePath("/work");
    revalidatePath("/settings");
    revalidatePath("/", "page");
    return { success: true, data: normalizeWorkplaceForClient(created) };
  } catch (error) {
    return { success: false, error: toErrorMessage(error) };
  }
}

export type UpdateWorkplaceInput = {
  workplaceId: string;
  name: string;
  type: typeof WORKPLACE_TYPE.PARTTIME | typeof WORKPLACE_TYPE.FULLTIME;
  hourlyWage: number;
  isWeeklyAllowanceActive: boolean;
  isTaxActive: boolean;
  paydayOfMonth: number;
  payPeriodMode: string;
  monthlyBaseSalary?: number | null;
  allowances?: Allowance[] | null;
  taxDependents?: number | null;
  hireDate?: string | null;
  annualLeaveTotal?: number | null;
};

export async function updateWorkplace(
  data: UpdateWorkplaceInput | (MonthlyWorkplaceInput & { workplaceId: string })
): Promise<ActionResult<Workplace>> {
  try {
    const userId = await getCurrentUserId();
    const name = data.name.trim();
    if (!name) {
      return { success: false, error: "근무지 이름은 비울 수 없습니다." };
    }
    const pe = validatePayday(data.paydayOfMonth);
    if (pe) {
      return { success: false, error: pe };
    }

    // 소유권 확인
    const existing = await prisma.workplace.findFirst({
      where: { id: data.workplaceId, userId },
    });
    if (!existing) {
      return { success: false, error: "근무지를 찾을 수 없습니다." };
    }
    // 월급제와 다른 유형 사이의 전환은 지원하지 않는다
    if (
      (existing.type === WORKPLACE_TYPE.MONTHLY) !==
      (data.type === WORKPLACE_TYPE.MONTHLY)
    ) {
      return { success: false, error: "근무지 유형은 바꿀 수 없습니다." };
    }

    if (data.type === WORKPLACE_TYPE.MONTHLY) {
      const me =
        validateMonthly(data.monthlyNetPay, data.salaryStartMonth) ??
        validateHireDate(data.hireDate) ??
        validateOnCall(data);
      if (me) {
        return { success: false, error: me };
      }
      // 이미 만든 예산 항목은 건드리지 않는다
      const updated = await prisma.workplace.update({
        where: { id: data.workplaceId },
        data: {
          name,
          paydayOfMonth: data.paydayOfMonth,
          monthlyNetPay: data.monthlyNetPay,
          salaryStartMonth: data.salaryStartMonth,
          hireDate: data.hireDate === undefined ? undefined : data.hireDate || null,
          allowancePayTiming: data.allowancePayTiming,
          refreshFirstGrantDate:
            data.refreshFirstGrantDate === undefined ? undefined : data.refreshFirstGrantDate || null,
        },
      });
      // 지급 시기·월급일·입사일이 바뀌면 아직 손대지 않은 수당을 다시 맞춘다
      if (
        payTimingOf(existing.allowancePayTiming) !== payTimingOf(updated.allowancePayTiming) ||
        existing.paydayOfMonth !== updated.paydayOfMonth ||
        existing.hireDate !== updated.hireDate
      ) {
        await syncOnCallAllowances(userId, updated.id, await getBudgetRule());
      }
      revalidatePath("/work");
      revalidatePath("/settings");
      revalidatePath("/budget");
      revalidatePath("/", "page");
      return { success: true, data: normalizeWorkplaceForClient(updated) };
    }

    const mode = validatePayPeriodMode(data.payPeriodMode);
    if (!mode) {
      return { success: false, error: "급여 기간 방식이 올바르지 않습니다." };
    }
    // 재직 여부는 퇴사 처리·취소 액션에서만 바뀐다
    const isActive = existing.isActive;

    const isFull = data.type === WORKPLACE_TYPE.FULLTIME;

    // 퇴사한 정규직은 급여 정보를 비우지 않고 이름·월급일·급여 기간만 고친다
    if (isFull && !isActive) {
      const updated = await prisma.workplace.update({
        where: { id: data.workplaceId },
        data: { name, paydayOfMonth: data.paydayOfMonth, payPeriodMode: mode },
      });
      revalidatePath("/work");
      revalidatePath("/settings");
      revalidatePath("/", "page");
      return { success: true, data: normalizeWorkplaceForClient(updated) };
    }

    if (isFull) {
      const monthly = data.monthlyBaseSalary ?? 0;
      if (isActive && (!Number.isFinite(monthly) || monthly <= 0)) {
        return { success: false, error: "월 기본급을 올바르게 입력해 주세요." };
      }
      const td = data.taxDependents ?? 1;
      if (!Number.isInteger(td) || td < 1 || td > 11) {
        return {
          success: false,
          error: "부양가족 수는 1~11 사이로 설정해 주세요.",
        };
      }
      const monthlyInt =
        isActive && Number.isFinite(monthly) && monthly > 0
          ? Math.floor(monthly)
          : 0;
      const hw =
        isActive && monthlyInt > 0
          ? computeOrdinaryHourlyWage(monthlyInt)
          : 0;
      const allowances = data.allowances ?? [];

      const updated = await prisma.$transaction(async (tx) => {
        const w = await tx.workplace.update({
          where: { id: data.workplaceId },
          data: {
            name,
            type: WORKPLACE_TYPE.FULLTIME,
            hourlyWage: hw,
            isWeeklyAllowanceActive: false,
            isTaxActive: false,
            paydayOfMonth: data.paydayOfMonth,
            payPeriodMode: mode,
            monthlyBaseSalary: isActive ? monthlyInt : null,
            allowances: allowancesToJsonValue(allowances) as Prisma.InputJsonValue,
            taxDependents: td,
            hireDate: data.hireDate?.trim() || null,
            annualLeaveTotal:
              data.annualLeaveTotal != null &&
              Number.isFinite(data.annualLeaveTotal)
                ? data.annualLeaveTotal
                : null,
          },
        });
        if (isActive && monthlyInt > 0) {
          await tx.workRecord.updateMany({
            where: { workplaceId: data.workplaceId },
            data: {
              hourlyWage: hw,
              isWeeklyAllowanceActive: false,
              isTaxActive: false,
            },
          });
        }
        return w;
      });

      await syncWorkplaceIncomeBudgetLines(data.workplaceId);

      revalidatePath("/work");
      revalidatePath("/settings");
      revalidatePath("/", "page");
      return { success: true, data: normalizeWorkplaceForClient(updated) };
    }

    const parsed = data.hourlyWage;
    const validWage = !Number.isNaN(parsed) && parsed >= 0;
    if (isActive && !validWage) {
      return { success: false, error: "시급을 올바르게 입력해 주세요." };
    }
    const wageNum = validWage ? parsed : existing.hourlyWage;

    const updated = await prisma.$transaction(async (tx) => {
      const w = await tx.workplace.update({
        where: { id: data.workplaceId },
        data: {
          name,
          type: WORKPLACE_TYPE.PARTTIME,
          hourlyWage: wageNum,
          isWeeklyAllowanceActive: data.isWeeklyAllowanceActive,
          isTaxActive: data.isTaxActive,
          paydayOfMonth: data.paydayOfMonth,
          payPeriodMode: mode,
        },
      });
      if (isActive) {
        await tx.workRecord.updateMany({
          where: { workplaceId: data.workplaceId },
          data: {
            hourlyWage: wageNum,
            isWeeklyAllowanceActive: data.isWeeklyAllowanceActive,
            isTaxActive: data.isTaxActive,
          },
        });
      }
      return w;
    });

    await syncWorkplaceIncomeBudgetLines(data.workplaceId);

    revalidatePath("/work");
    revalidatePath("/settings");
    revalidatePath("/", "page");
    return { success: true, data: normalizeWorkplaceForClient(updated) };
  } catch (error) {
    return { success: false, error: toErrorMessage(error) };
  }
}

export async function updateWorkplaceStatus(
  workplaceId: string,
  isActive: boolean
): Promise<ActionResult<Workplace>> {
  try {
    const userId = await getCurrentUserId();
    await prisma.workplace.updateMany({
      where: { id: workplaceId, userId },
      data: { isActive },
    });
    const row = await prisma.workplace.findFirst({ where: { id: workplaceId, userId } });
    if (!row) {
      return { success: false, error: "근무지를 찾을 수 없습니다." };
    }
    revalidatePath("/work");
    revalidatePath("/settings");
    revalidatePath("/", "page");
    return { success: true, data: normalizeWorkplaceForClient(row) };
  } catch (error) {
    return { success: false, error: toErrorMessage(error) };
  }
}

export async function retireWorkplace(
  workplaceId: string,
  resignDate: string
): Promise<ActionResult<Workplace>> {
  const parsed = new Date(`${resignDate}T00:00:00Z`);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(resignDate) ||
    Number.isNaN(parsed.getTime()) ||
    parsed.toISOString().slice(0, 10) !== resignDate
  ) {
    return { success: false, error: "퇴사일을 올바르게 입력해 주세요." };
  }
  return setEmployment(workplaceId, { isActive: false, resignDate });
}

export async function cancelRetirement(
  workplaceId: string
): Promise<ActionResult<Workplace>> {
  return setEmployment(workplaceId, { isActive: true, resignDate: null });
}

/** 재직 상태만 바꾼다. 급여 정보·근무 기록·예산 항목은 그대로 */
async function setEmployment(
  workplaceId: string,
  data: { isActive: boolean; resignDate: string | null }
): Promise<ActionResult<Workplace>> {
  try {
    const userId = await getCurrentUserId();
    await prisma.workplace.updateMany({
      where: { id: workplaceId, userId },
      data,
    });
    const row = await prisma.workplace.findFirst({ where: { id: workplaceId, userId } });
    if (!row) {
      return { success: false, error: "근무지를 찾을 수 없습니다." };
    }
    revalidatePath("/work");
    revalidatePath("/settings");
    revalidatePath("/", "page");
    return { success: true, data: normalizeWorkplaceForClient(row) };
  } catch (error) {
    return { success: false, error: toErrorMessage(error) };
  }
}

export async function deleteWorkplace(
  workplaceId: string
): Promise<ActionResult<void>> {
  try {
    const userId = await getCurrentUserId();
    // 조건을 삭제문에 함께 걸어, 확인과 삭제 사이에 기록이 생겨도 지워지지 않게 한다
    const { count } = await prisma.workplace.deleteMany({
      where: {
        id: workplaceId,
        userId,
        workRecords: { none: {} },
        budgetIncomeLines: { none: {} },
        schedules: { none: {} },
        leaveGrants: { none: {} },
      },
    });
    if (count === 0 && (await prisma.workplace.findFirst({ where: { id: workplaceId, userId } }))) {
      return {
        success: false,
        error: "근무 기록·일정·휴가 기록·예산 항목이 있어 삭제할 수 없어요. 퇴사 처리를 해주세요.",
      };
    }
    revalidatePath("/work");
    revalidatePath("/settings");
    revalidatePath("/", "page");
    return { success: true, data: undefined };
  } catch (error) {
    return { success: false, error: toErrorMessage(error) };
  }
}
