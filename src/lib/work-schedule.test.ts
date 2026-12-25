import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createClient } from "@libsql/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/** 실제 prisma/dev.db 대신 임시 DB 를 쓴다 */
const tmp = vi.hoisted(() => ({ dir: "", url: "" }));

vi.mock("@/lib/prisma", async () => {
  const fs = await import("node:fs");
  const os = await import("node:os");
  const p = await import("node:path");
  const { PrismaClient } = await import("@/generated/prisma");
  const { PrismaLibSql } = await import("@prisma/adapter-libsql");
  tmp.dir = fs.mkdtempSync(p.join(os.tmpdir(), "alpha-bank-test-"));
  tmp.url = `file:${p.join(tmp.dir, "test.db")}`;
  return { prisma: new PrismaClient({ adapter: new PrismaLibSql({ url: tmp.url }) }) };
});
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

import { prisma } from "@/lib/prisma";
import {
  accrualDate,
  autoAnnualDays,
  findVacationOverlap,
  leaveBalance,
  nextOnCall,
  usedDays,
  validateSchedule,
} from "@/lib/work-schedule";
import { addLeaveGrant, deleteLeaveGrant, deleteWorkSchedule, saveWorkSchedule } from "@/actions/workSchedule.actions";
import { createWorkplace, deleteWorkplace, updateWorkplace } from "@/actions/workplace.actions";
import {
  createWorkRecord,
  createWorkRecordsBatch,
  deleteWorkRecord,
  updateWorkRecord,
} from "@/actions/workRecord.actions";
import { JK_USER_ID } from "@/lib/user-profiles";

const range = (type: string, startDate: string, endDate = startDate, id = `${type}${startDate}`) => ({
  id,
  type,
  startDate,
  endDate,
});

describe("연차 자동 발생", () => {
  it("한 달을 채울 때마다 1일", () => {
    expect(autoAnnualDays("2026-12-16", "2026-12-26")).toBe(0);
    expect(autoAnnualDays("2026-12-16", "2027-01-15")).toBe(0);
    expect(autoAnnualDays("2026-12-16", "2027-01-16")).toBe(1);
    expect(autoAnnualDays("2026-12-16", "2027-02-16")).toBe(2);
    expect(autoAnnualDays(null, "2027-01-16")).toBe(0);
  });

  it("말일 입사는 같은 날이 없는 달이면 다음 달 1일", () => {
    expect(accrualDate("2027-01-31", 1)).toBe("2027-03-01");
    expect(accrualDate("2027-01-31", 2)).toBe("2027-03-31");
    expect(accrualDate("2027-01-31", 3)).toBe("2027-05-01");
    expect(accrualDate("2027-02-28", 1)).toBe("2027-03-28");
    expect(accrualDate("2028-01-29", 1)).toBe("2028-02-29"); // 윤년
    expect(autoAnnualDays("2027-01-31", "2027-02-28")).toBe(0);
    expect(autoAnnualDays("2027-01-31", "2027-03-01")).toBe(1);
  });

  it("최대 11일이고 1년이 지나도 늘지 않는다", () => {
    expect(autoAnnualDays("2026-12-16", "2027-11-16")).toBe(11);
    expect(autoAnnualDays("2026-12-16", "2027-12-16")).toBe(11);
    expect(autoAnnualDays("2026-12-16", "2030-01-01")).toBe(11);
  });
});

describe("사용 일수", () => {
  it("주말과 공휴일을 뺀다", () => {
    // 2026-12-24(목) ~ 12-28(월): 25일 크리스마스, 26·27일 주말
    expect(usedDays(range("ANNUAL", "2026-12-24", "2026-12-28"))).toBe(2);
    // 2027-02-05(금) ~ 02-10(수): 설 연휴·주말·대체공휴일
    expect(usedDays(range("REFRESH", "2027-02-05", "2027-02-10"))).toBe(2);
  });

  it("반차는 연차에서 0.5일, 콜대기는 차감하지 않고 미래 휴가도 뺀다", () => {
    const input = {
      hireDate: null,
      today: "2026-12-26",
      schedules: [
        range("HALF", "2026-12-28"),
        range("ANNUAL", "2027-03-02"),
        range("ONCALL", "2027-01-04", "2027-01-10"),
      ],
      grants: [
        { kind: "ANNUAL", days: 3 },
        { kind: "ANNUAL", days: -0.5 },
        { kind: "REFRESH", days: 2 },
      ],
    };
    expect(leaveBalance("ANNUAL", input)).toMatchObject({ granted: 2.5, used: 1.5, remaining: 1 });
    expect(leaveBalance("REFRESH", input)).toMatchObject({ granted: 2, used: 0, remaining: 2 });
  });
});

describe("겹침과 입력", () => {
  const list = [range("ANNUAL", "2027-01-04", "2027-01-06"), range("ONCALL", "2027-01-11", "2027-01-17")];

  it("휴가끼리만 겹침을 막는다", () => {
    expect(findVacationOverlap(range("HALF", "2027-01-06"), list)).not.toBeNull();
    expect(findVacationOverlap(range("REFRESH", "2027-01-01", "2027-01-04"), list)).not.toBeNull();
    expect(findVacationOverlap(range("ANNUAL", "2027-01-07"), list)).toBeNull();
    expect(findVacationOverlap(range("ANNUAL", "2027-01-12"), list)).toBeNull();
    expect(findVacationOverlap(range("ONCALL", "2027-01-05"), list)).toBeNull();
    // 자기 자신 수정은 겹침이 아니다
    expect(findVacationOverlap({ ...list[0], endDate: "2027-01-07" }, list)).toBeNull();
  });

  it("반차는 하루, 종료일은 시작일 이후", () => {
    expect(validateSchedule(range("HALF", "2027-01-04", "2027-01-05"))).not.toBeNull();
    expect(validateSchedule(range("ANNUAL", "2027-01-05", "2027-01-04"))).not.toBeNull();
    expect(validateSchedule(range("ANNUAL", "2027-02-30"))).not.toBeNull();
    expect(validateSchedule(range("ANNUAL", "2027-01-04"))).toBeNull();
  });

  it("다음 콜대기와 콜대기 중", () => {
    expect(nextOnCall(list, "2027-01-01")).toMatchObject({ active: false, startDate: "2027-01-11" });
    expect(nextOnCall(list, "2027-01-17")).toMatchObject({ active: true, endDate: "2027-01-17" });
    expect(nextOnCall(list, "2027-01-18")).toBeNull();
  });
});

beforeAll(async () => {
  await prisma.$disconnect();
  const out = mkdtempSync(path.join(tmpdir(), "alpha-bank-sql-"));
  const sql = path.join(out, "schema.sql");
  execFileSync("npx", ["prisma", "migrate", "diff", "--from-empty", "--to-schema", "prisma/schema.prisma", "--script", "-o", sql]);
  const db = createClient({ url: tmp.url });
  await db.executeMultiple(readFileSync(sql, "utf8"));
  db.close();
  rmSync(out, { recursive: true });
}, 60_000);

beforeEach(async () => {
  await prisma.cashFlow.deleteMany();
  await prisma.monthlyBudget.deleteMany();
  await prisma.workplace.deleteMany();
  await prisma.user.upsert({ where: { id: JK_USER_ID }, create: { id: JK_USER_ID, name: "JK" }, update: {} });
});

afterAll(async () => {
  await prisma.$disconnect();
  rmSync(tmp.dir, { recursive: true, force: true });
});

const monthlyInput = {
  name: "회사",
  type: "MONTHLY" as const,
  paydayOfMonth: 10,
  monthlyNetPay: 3_000_000,
  salaryStartMonth: "2027-01",
};

async function monthly(hireDate?: string) {
  const res = await createWorkplace({ ...monthlyInput, hireDate });
  if (!res.success) throw new Error(res.error);
  return res.data;
}

describe("일정·휴가 액션", () => {
  it("겹치는 휴가는 저장하지 않고, 콜대기는 겹쳐도 된다. WorkRecord 는 만들지 않는다", async () => {
    const w = await monthly();
    const save = (type: "ANNUAL" | "HALF" | "ONCALL", startDate: string) =>
      saveWorkSchedule({ workplaceId: w.id, type, startDate, endDate: startDate });
    const first = await save("ANNUAL", "2027-01-04");
    expect(first.success).toBe(true);
    expect((await save("HALF", "2027-01-04")).success).toBe(false);
    expect((await save("ONCALL", "2027-01-04")).success).toBe(true);
    expect(await prisma.workSchedule.count()).toBe(2);
    expect(await prisma.workRecord.count()).toBe(0);
    if (first.success) expect((await deleteWorkSchedule(first.data.id)).success).toBe(true);
  });

  it("남은 일수가 음수여도 저장하고, 0.5 단위가 아닌 기록은 막는다", async () => {
    const w = await monthly();
    const add = (days: number) =>
      addLeaveGrant({ workplaceId: w.id, kind: "REFRESH", days, grantedDate: "2027-01-02" });
    expect((await add(-1)).success).toBe(true);
    expect((await add(0.3)).success).toBe(false);
    expect((await add(0)).success).toBe(false);
    const res = await saveWorkSchedule({
      workplaceId: w.id,
      type: "REFRESH",
      startDate: "2027-01-04",
      endDate: "2027-01-05",
    });
    expect(res.success).toBe(true);
  });

  it("일정이나 휴가 기록이 있으면 근무지를 삭제할 수 없다", async () => {
    const w = await monthly();
    const grant = await addLeaveGrant({ workplaceId: w.id, kind: "ANNUAL", days: 1, grantedDate: "2027-01-02" });
    expect((await deleteWorkplace(w.id)).success).toBe(false);
    if (grant.success) await deleteLeaveGrant(grant.data.id);
    const s = await saveWorkSchedule({ workplaceId: w.id, type: "ONCALL", startDate: "2027-01-04", endDate: "2027-01-04" });
    expect((await deleteWorkplace(w.id)).success).toBe(false);
    if (s.success) await deleteWorkSchedule(s.data.id);
    expect((await deleteWorkplace(w.id)).success).toBe(true);
  });

  it("입사일을 저장하고, 빼고 수정하면 유지하고, 비우면 지운다", async () => {
    const w = await monthly("2026-12-16");
    const hireDate = async () => (await prisma.workplace.findUnique({ where: { id: w.id } }))?.hireDate;
    expect(await hireDate()).toBe("2026-12-16");
    await updateWorkplace({ ...monthlyInput, workplaceId: w.id });
    expect(await hireDate()).toBe("2026-12-16");
    await updateWorkplace({ ...monthlyInput, workplaceId: w.id, hireDate: null });
    expect(await hireDate()).toBeNull();
  });
});

describe("퇴사한 시급 근무지", () => {
  it("근무 기록 등록·수정·삭제를 막는다", async () => {
    const make = (name: string, isActive: boolean) =>
      prisma.workplace.create({ data: { userId: JK_USER_ID, name, isActive } });
    const old = await make("예전 카페", false);
    const open = await make("카페", true);
    const record = (workplaceId: string) => ({
      workplaceId,
      date: new Date("2026-11-02T03:00:00Z"),
      startTime: new Date("2026-11-02T00:00:00Z"),
      endTime: new Date("2026-11-02T05:00:00Z"),
      breakTimeMinutes: 0,
      hourlyWage: 10_030,
      isWeeklyAllowanceActive: true,
      isTaxActive: true,
      overtimeMinutes: null,
      nightMinutes: null,
      holidayMinutes: null,
      bonusAmount: null,
      isBonusTaxable: null,
      leaveUsed: null,
    });
    const kept = await prisma.workRecord.create({ data: record(old.id) });
    const moving = await prisma.workRecord.create({ data: record(open.id) });

    expect((await createWorkRecord(record(old.id))).success).toBe(false);
    expect((await createWorkRecordsBatch([record(old.id), record(old.id)])).success).toBe(false);
    expect((await updateWorkRecord(kept.id, { breakTimeMinutes: 60 })).success).toBe(false);
    expect((await updateWorkRecord(kept.id, { workplaceId: open.id })).success).toBe(false);
    expect((await updateWorkRecord(moving.id, { workplaceId: old.id })).success).toBe(false);
    expect((await deleteWorkRecord(kept.id)).success).toBe(false);

    expect(await prisma.workRecord.findMany({ where: { workplaceId: old.id } })).toEqual([kept]);
    expect(await prisma.workRecord.count()).toBe(2);
    expect((await deleteWorkRecord(moving.id)).success).toBe(true);
  });
});
