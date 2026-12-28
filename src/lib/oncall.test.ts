import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createClient } from "@libsql/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/** 실제 prisma/dev.db 대신 임시 DB 를 쓴다 */
const tmp = vi.hoisted(() => ({ dir: "", url: "" }));
const push = vi.hoisted(() => vi.fn(async () => ({ ok: true as const, sent: 1, failed: 0, removed: 0 })));

vi.mock("@/lib/prisma", async () => {
  const fs = await import("node:fs");
  const os = await import("node:os");
  const p = await import("node:path");
  const { PrismaClient } = await import("@/generated/prisma");
  const { PrismaLibSql } = await import("@prisma/adapter-libsql");
  tmp.dir = fs.mkdtempSync(p.join(os.tmpdir(), "alpha-bank-oncall-"));
  tmp.url = `file:${p.join(tmp.dir, "test.db")}`;
  return { prisma: new PrismaClient({ adapter: new PrismaLibSql({ url: tmp.url }) }) };
});
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/send-push", () => ({ sendPushToUser: push }));

import { prisma } from "@/lib/prisma";
import { addMonthlySalaries } from "@/lib/monthly-salary";
import { addRefreshGrants } from "@/lib/oncall-allowance";
import {
  allowanceBudgetMonth,
  autoRefreshFirstDate,
  countedNights,
  dueRefreshGrants,
  monthAllowance,
  nightMinutes,
  nightReward,
  onCallDates,
  onCallPushBody,
  onCallWindowLabel,
  refreshRestriction,
  validateSupport,
} from "@/lib/oncall-rules";
import { leaveBalance } from "@/lib/work-schedule";
import { getTransferPlan } from "@/lib/payday-transfer";
import { addOnCallSupport, deleteOnCallSupport } from "@/actions/onCall.actions";
import { deleteLeaveGrant, deleteWorkSchedule, saveWorkSchedule } from "@/actions/workSchedule.actions";
import { createWorkplace, updateWorkplace } from "@/actions/workplace.actions";
import { deleteCashFlow, toggleCashFlow, updateCashFlow } from "@/app/actions/budget";
import { POST as runPush } from "@/app/api/push/run/route";
import { JK_USER_ID } from "@/lib/user-profiles";

/** 예산 기준일 25일 */
const rule = { defaultStartDay: 25, history: [] };
const at = (iso: string) => vi.setSystemTime(new Date(iso));
const open = (month: string) => addMonthlySalaries(JK_USER_ID, month, rule, new Date());
const allowances = () =>
  prisma.cashFlow.findMany({
    where: { allowanceWorkplaceId: { not: null } },
    include: { monthlyBudget: true },
    orderBy: { allowanceMonth: "asc" },
  });
const summary = async () => (await allowances()).map((l) => [l.allowanceMonth, l.monthlyBudget.month, l.amount]);

let wid = "";
const base = {
  name: "시큐어원",
  type: "MONTHLY" as const,
  paydayOfMonth: 25,
  monthlyNetPay: 5_000_000,
  salaryStartMonth: "2027-01",
};

async function onCall(date: string) {
  const res = await saveWorkSchedule({ workplaceId: wid, type: "ONCALL", startDate: date, endDate: date });
  if (!res.success) throw new Error(res.error);
  return res.data;
}

async function support(
  scheduleId: string,
  date: string,
  startTime: string,
  endTime: string,
  overrides?: Record<string, { amount?: number; leaveDays?: number }>
) {
  const res = await addOnCallSupport({ scheduleId, date, startTime, endTime, overrides });
  if (!res.success) throw new Error(res.error);
}

const nights = () => prisma.onCallNight.findMany({ orderBy: { nightDate: "asc" } });

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  process.env.CRON_SECRET = "test-secret";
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
  at("2027-03-02T03:00:00Z"); // 현재 예산 월 2027-03
  push.mockClear();
  await prisma.cashFlow.deleteMany();
  await prisma.monthlyBudget.deleteMany();
  await prisma.onCallSupport.deleteMany();
  await prisma.workplace.deleteMany();
  await prisma.notificationLog.deleteMany();
  await prisma.systemSettings.deleteMany();
  await prisma.budgetStartHistory.deleteMany();
  await prisma.systemSettings.create({ data: { id: "global", budgetStartDate: 25 } });
  await prisma.user.upsert({ where: { id: JK_USER_ID }, create: { id: JK_USER_ID, name: "JK" }, update: {} });
  const res = await createWorkplace(base);
  if (!res.success) throw new Error(res.error);
  wid = res.data.id;
});

afterAll(async () => {
  vi.useRealTimers();
  await prisma.$disconnect();
  rmSync(tmp.dir, { recursive: true, force: true });
});

describe("콜대기 기간", () => {
  it("평일은 다음 날 9시까지, 금·토·일은 금요일~월요일 9시 한 건", () => {
    expect(onCallDates("2027-03-03")).toEqual({ startDate: "2027-03-03", endDate: "2027-03-03" });
    expect(onCallWindowLabel(onCallDates("2027-03-03"))).toBe("3월 3일(수) 18:00 ~ 3월 4일(목) 09:00");
    for (const d of ["2027-03-05", "2027-03-06", "2027-03-07"]) {
      expect(onCallDates(d)).toEqual({ startDate: "2027-03-05", endDate: "2027-03-07" });
    }
    expect(onCallWindowLabel(onCallDates("2027-03-07"))).toBe("3월 5일(금) 18:00 ~ 3월 8일(월) 09:00");
  });

  it("월과 연도를 넘는 주말대기", () => {
    expect(onCallDates("2027-05-01")).toEqual({ startDate: "2027-04-30", endDate: "2027-05-02" });
    expect(onCallDates("2028-01-01")).toEqual({ startDate: "2027-12-31", endDate: "2028-01-02" });
    expect(onCallWindowLabel(onCallDates("2028-01-02"))).toBe("12월 31일(금) 18:00 ~ 1월 3일(월) 09:00");
  });

  it("같은 기간은 다시 등록할 수 없고, 손대지 않은 예전 기록은 그대로 저장된다", async () => {
    await onCall("2027-03-06");
    const again = await saveWorkSchedule({ workplaceId: wid, type: "ONCALL", startDate: "2027-03-07", endDate: "2027-03-07" });
    expect(again).toEqual({ success: false, error: "이미 있는 콜대기와 겹쳐요." });
    const old = await prisma.workSchedule.create({
      data: { workplaceId: wid, type: "ONCALL", startDate: "2027-03-09", endDate: "2027-03-10" },
    });
    const kept = await saveWorkSchedule({ id: old.id, workplaceId: wid, type: "ONCALL", startDate: "2027-03-09", endDate: "2027-03-10" });
    expect(kept.success && kept.data).toMatchObject({ startDate: "2027-03-09", endDate: "2027-03-10" });
  });
});

describe("야간 지원", () => {
  const s = (date: string, startTime: string, endTime: string) => ({ date, startTime, endTime });

  it("20시·6시 경계 밖은 세지 않고, 같은 밤의 시간은 합친다", () => {
    expect(nightMinutes("2027-03-03", [s("2027-03-03", "18:00", "20:00")])).toBe(0);
    expect(nightMinutes("2027-03-03", [s("2027-03-04", "06:00", "09:00")])).toBe(0);
    expect(nightMinutes("2027-03-03", [s("2027-03-03", "19:00", "20:01")])).toBe(1);
    expect(nightMinutes("2027-03-03", [s("2027-03-04", "05:59", "07:00")])).toBe(1);
    const two = [s("2027-03-03", "23:00", "01:00"), s("2027-03-04", "02:00", "04:00"), s("2027-03-03", "23:00", "00:00")];
    expect(nightMinutes("2027-03-03", two)).toBe(240);
  });

  it("4시간 이하와 초과, 다음 날이 출근일이 아니면 휴가 없이 돈만", () => {
    expect(nightReward("2027-03-03", 0)).toBeNull();
    expect(nightReward("2027-03-03", 1)).toEqual({ amount: 50_000, leaveDays: 0.5 });
    expect(nightReward("2027-03-03", 240)).toEqual({ amount: 50_000, leaveDays: 0.5 });
    expect(nightReward("2027-03-03", 241)).toEqual({ amount: 100_000, leaveDays: 1 });
    expect(nightReward("2027-03-05", 300)).toEqual({ amount: 100_000, leaveDays: 0 }); // 다음 날 토요일
    expect(nightReward("2027-05-04", 60)).toEqual({ amount: 50_000, leaveDays: 0 }); // 다음 날 어린이날
    expect(nightReward("2027-03-07", 60)).toEqual({ amount: 50_000, leaveDays: 0.5 }); // 다음 날 월요일
  });

  it("콜대기 시간 밖은 받지 않는다", () => {
    const range = onCallDates("2027-03-03");
    expect(validateSupport(range, s("2027-03-03", "18:00", "09:00"))).toBeNull();
    expect(validateSupport(range, s("2027-03-03", "17:59", "20:00"))).not.toBeNull();
    expect(validateSupport(range, s("2027-03-04", "08:00", "09:01"))).not.toBeNull();
    expect(validateSupport(range, s("2027-03-03", "22:00", "22:00"))).not.toBeNull();
  });

  it("고친 값은 덮어쓰지 않고, 기록을 모두 지우면 보상도 없어진다", async () => {
    const c = await onCall("2027-03-03");
    await support(c.id, "2027-03-03", "20:00", "22:00", { "2027-03-03": { amount: 70_000 } });
    expect(await nights()).toMatchObject([{ amount: 70_000, leaveDays: 0.5 }]);
    await support(c.id, "2027-03-04", "00:00", "03:00");
    expect(await nights()).toMatchObject([{ amount: 70_000, leaveDays: 1 }]); // 고치지 않은 휴가만 다시 계산
    for (const x of await prisma.onCallSupport.findMany()) await deleteOnCallSupport(x.id);
    expect(await nights()).toEqual([]);
  });

  it("콜대기를 지우면 지원 기록·보상·수당이 함께 없어진다", async () => {
    const c = await onCall("2027-03-03");
    await support(c.id, "2027-03-03", "20:00", "22:00");
    at("2027-03-26T03:00:00Z"); // 현재 2027-04, 다음 2027-05
    await open("2027-05");
    expect(await summary()).toEqual([["2027-03", "2027-05", 150_000]]);
    await deleteWorkSchedule(c.id);
    expect(await nights()).toEqual([]);
    expect(await prisma.onCallSupport.count()).toBe(0);
    expect(await summary()).toEqual([]);
  });
});

describe("수당과 예산", () => {
  it("한 달 10만 원 한 번, 야간 금액은 밤이 시작된 달", () => {
    const schedules = [
      { type: "ONCALL", startDate: "2027-03-03", endDate: "2027-03-03" },
      { type: "ONCALL", startDate: "2027-03-31", endDate: "2027-03-31" },
    ];
    const list = [{ nightDate: "2027-03-31", amount: 50_000 }, { nightDate: "2027-04-01", amount: 100_000 }];
    expect(monthAllowance("2027-03", schedules, list)).toBe(150_000);
    expect(monthAllowance("2027-04", schedules, list)).toBe(100_000);
  });

  it("지급 시기에 따른 예산 월", () => {
    expect(allowanceBudgetMonth("2027-03", 25, null, rule)).toBe("2027-05");
    expect(allowanceBudgetMonth("2027-03", 25, "SAME_MONTH", rule)).toBe("2027-04");
    expect(allowanceBudgetMonth("2027-12", 25, "NEXT_MONTH", rule)).toBe("2028-02");
  });

  it("월급과 같은 시점에 한 번만 넣고, 지운 것은 다시 만들지 않는다", async () => {
    at("2027-03-26T03:00:00Z"); // 현재 2027-04, 다음 2027-05
    await onCall("2027-03-03");
    await onCall("2027-03-10");
    await open("2027-04");
    expect(await summary()).toEqual([]); // 5월 예산은 열어야 만든다
    await Promise.all([open("2027-05"), open("2027-05")]);
    const [line] = await allowances();
    expect(await summary()).toEqual([["2027-03", "2027-05", 100_000]]);
    expect(line).toMatchObject({ type: "INCOME", title: "시큐어원 수당", workplaceId: null });
    await deleteCashFlow(line.id);
    await onCall("2027-03-17");
    await open("2027-05");
    expect(await summary()).toEqual([]);
  });

  it("고친 항목과 집행한 항목은 다시 계산하지 않는다", async () => {
    const c = await onCall("2027-03-03");
    at("2027-03-26T03:00:00Z");
    await open("2027-05");
    const [first] = await allowances();
    await updateCashFlow(first.id, { amount: 130_000, title: "바꾼 이름" });
    await support(c.id, "2027-03-03", "20:00", "22:00");
    expect((await allowances())[0]).toMatchObject({ amount: 130_000, title: "시큐어원 수당", isEdited: true });

    await prisma.cashFlow.deleteMany();
    await prisma.allowanceEntry.deleteMany();
    await open("2027-05");
    await toggleCashFlow((await allowances())[0].id, false);
    await support(c.id, "2027-03-04", "00:00", "03:00");
    expect((await allowances())[0]).toMatchObject({ amount: 150_000, isCompleted: true });
  });

  it("지난 예산 월은 바꾸지 않고, 나중에 적은 기록으로 지난 달을 만들지 않는다", async () => {
    at("2027-01-27T03:00:00Z");
    const c = await onCall("2027-02-03"); // 4월 예산
    at("2027-03-26T03:00:00Z"); // 현재 2027-04
    await open("2027-04");
    expect(await summary()).toEqual([["2027-02", "2027-04", 100_000]]);
    at("2027-04-26T03:00:00Z"); // 4월 예산은 지난 달
    await support(c.id, "2027-02-03", "20:00", "22:00");
    await onCall("2027-01-06"); // 3월 예산 (지난 달)
    await open("2027-05");
    expect(await summary()).toEqual([["2027-02", "2027-04", 100_000]]);
  });

  it("못 열고 지나간 달은 그때 적혀 있던 기록으로 채운다", async () => {
    await onCall("2027-03-03");
    at("2027-07-01T03:00:00Z");
    await open("2027-07");
    expect(await summary()).toEqual([["2027-03", "2027-05", 100_000]]);
  });

  it("지급 시기를 바꾸면 손대지 않은 수당을 옮긴다", async () => {
    await onCall("2027-03-03");
    await open("2027-03");
    at("2027-03-26T03:00:00Z");
    await open("2027-05");
    await updateWorkplace({ ...base, workplaceId: wid, allowancePayTiming: "SAME_MONTH" });
    expect(await summary()).toEqual([]);
    await open("2027-04");
    expect(await summary()).toEqual([["2027-03", "2027-04", 100_000]]);
  });

  it("월급날 이체는 월급과 수당을 합치고 나눠 알려준다", async () => {
    await onCall("2027-03-03");
    await open("2027-03");
    at("2027-03-26T03:00:00Z");
    await open("2027-05");
    await prisma.paydaySetting.upsert({
      where: { userId: JK_USER_ID },
      create: { userId: JK_USER_ID, salaryAccountId: "a", livingAccountId: "b" },
      update: { salaryAccountId: "a", livingAccountId: "b" },
    });
    const plan = await getTransferPlan(JK_USER_ID, "2027-05", rule, ["a", "b"]);
    expect(plan).toMatchObject({ salary: 5_100_000, salaryParts: { salary: 5_000_000, allowance: 100_000 } });
  });
});

describe("리프레시 휴가", () => {
  it("첫 콜대기 달부터 4개월을 채운 다음 달 1일, 이후 4개월마다", () => {
    expect(autoRefreshFirstDate([{ type: "ONCALL", startDate: "2027-03-31" }])).toBe("2027-07-01");
    expect(dueRefreshGrants("2027-07-01", "2028-03-01").map((g) => g.date)).toEqual([
      "2027-07-01",
      "2027-11-01",
      "2028-03-01",
    ]);
    expect(dueRefreshGrants("2027-07-01", "2028-03-01", "2027-10-31").map((g) => g.date)).toEqual(["2027-07-01"]);
  });

  it("날짜가 되면 한 번만 주고, 첫 지급일을 바꿔도 준 것은 다시 주지 않는다", async () => {
    await onCall("2027-03-03");
    await addRefreshGrants(JK_USER_ID, new Date("2027-06-30T12:00:00+09:00"));
    expect(await prisma.leaveGrant.count()).toBe(0);
    const july = new Date("2027-07-01T00:00:00+09:00");
    await Promise.all([addRefreshGrants(JK_USER_ID, july), addRefreshGrants(JK_USER_ID, july)]);
    await updateWorkplace({ ...base, workplaceId: wid, refreshFirstGrantDate: "2027-06-01" });
    await addRefreshGrants(JK_USER_ID, july);
    const grants = await prisma.leaveGrant.findMany();
    expect(grants).toMatchObject([{ days: 3, grantedDate: "2027-07-01", source: "PERIODIC" }]);
    expect((await deleteLeaveGrant(grants[0].id)).success).toBe(false);
    await addRefreshGrants(JK_USER_ID, new Date("2027-10-01T12:00:00+09:00"));
    expect((await prisma.leaveGrant.findMany({ orderBy: { grantedDate: "asc" } })).map((g) => g.grantedDate)).toEqual([
      "2027-07-01",
      "2027-10-01",
    ]);
  });

  it("금요일과 12월은 서버에서도 막고, 연차·반차는 그대로", async () => {
    expect(refreshRestriction("2027-03-04", "2027-03-04")).toBeNull();
    expect(refreshRestriction("2027-03-04", "2027-03-08")).toContain("금요일");
    expect(refreshRestriction("2027-12-01", "2027-12-01")).toContain("12월");
    const save = (type: "REFRESH" | "ANNUAL" | "HALF", day: string) =>
      saveWorkSchedule({ workplaceId: wid, type, startDate: day, endDate: day });
    expect((await save("REFRESH", "2027-03-05")).success).toBe(false);
    expect((await save("REFRESH", "2027-12-01")).success).toBe(false);
    expect((await save("ANNUAL", "2027-03-05")).success).toBe(true);
    expect((await save("HALF", "2027-12-01")).success).toBe(true);
  });

  it("반일은 0.5일을 쓴다", async () => {
    const res = await saveWorkSchedule({ workplaceId: wid, type: "REFRESH", startDate: "2027-03-03", endDate: "2027-03-03", isHalf: true });
    expect(res.success).toBe(true);
    const schedules = await prisma.workSchedule.findMany();
    const balance = leaveBalance("REFRESH", { hireDate: null, today: "2027-03-02", schedules, grants: [{ kind: "REFRESH", days: 3 }] });
    expect(balance.remaining).toBe(2.5);
  });
});

describe("입사일 전 콜대기", () => {
  const hire = (hireDate: string | null) => updateWorkplace({ ...base, workplaceId: wid, hireDate });

  it("수당·야간 보상·리프레시 첫 지급일에서 빼고 기록은 남긴다", async () => {
    await hire("2027-03-06");
    const before = await onCall("2027-03-05"); // 금~일, 입사일 전에 시작
    await support(before.id, "2027-03-07", "20:00", "22:00");
    const schedules = await prisma.workSchedule.findMany();
    expect(monthAllowance("2027-03", schedules, await nights(), "2027-03-06")).toBe(0);
    expect(countedNights(await nights(), schedules, "2027-03-06")).toEqual([]);
    expect(autoRefreshFirstDate(schedules, "2027-03-06")).toBeNull();
    at("2027-03-26T03:00:00Z");
    await open("2027-05");
    expect(await summary()).toEqual([]);
    expect(await prisma.onCallSupport.count()).toBe(1);
    expect(await prisma.workSchedule.count()).toBe(1);
  });

  it("입사일 당일 시작은 세고, 입사일이 없으면 모두 센다", () => {
    const schedules = [{ type: "ONCALL", startDate: "2027-03-03", endDate: "2027-03-03" }];
    for (const hireDate of ["2027-03-03", null]) {
      expect(monthAllowance("2027-03", schedules, [], hireDate)).toBe(100_000);
      expect(autoRefreshFirstDate(schedules, hireDate)).toBe("2027-07-01");
    }
  });

  it("입사일을 바꾸면 손대지 않은 현재·이후 수당만 다시 계산한다", async () => {
    const c = await onCall("2027-03-03");
    await support(c.id, "2027-03-03", "20:00", "22:00");
    await onCall("2027-03-17");
    at("2027-03-26T03:00:00Z");
    await open("2027-05");
    expect(await summary()).toEqual([["2027-03", "2027-05", 150_000]]);
    await hire("2027-03-10");
    expect(await summary()).toEqual([["2027-03", "2027-05", 100_000]]);
    await hire("2027-04-01");
    expect(await summary()).toEqual([]);
    await hire(null);
    await open("2027-05");
    expect(await summary()).toEqual([["2027-03", "2027-05", 150_000]]);
    await updateCashFlow((await allowances())[0].id, { amount: 120_000 });
    await hire("2027-04-01");
    expect(await summary()).toEqual([["2027-03", "2027-05", 120_000]]);
  });

  it("이미 만들어진 수당은 열 때 다시 계산하고, 지난 달은 그대로 둔다", async () => {
    await onCall("2027-03-03");
    at("2027-03-26T03:00:00Z");
    await open("2027-05");
    await prisma.workplace.update({ where: { id: wid }, data: { hireDate: "2027-03-10" } });
    at("2027-05-26T03:00:00Z"); // 5월 예산은 지난 달
    await open("2027-06");
    expect(await summary()).toEqual([["2027-03", "2027-05", 100_000]]);
    at("2027-03-26T03:00:00Z");
    await open("2027-05");
    expect(await summary()).toEqual([]);
  });
});

describe("콜대기 알림", () => {
  const run = async () => {
    const res = await runPush(new Request("http://test/api/push/run", { method: "POST", headers: { "x-cron-secret": "test-secret" } }));
    return res.json();
  };

  it("평일·주말 문구", () => {
    expect(onCallPushBody(onCallDates("2027-03-03"))).toBe("오늘 콜대기예요. 18시까지 집에 도착하세요");
    expect(onCallPushBody(onCallDates("2027-03-06"))).toBe("오늘부터 월요일 9시까지 주말대기예요. 18시까지 집에 도착하세요");
  });

  it("알림 시각 설정과 상관없이 시작일 10시에 한 번만 보낸다", async () => {
    await onCall("2027-03-03");
    await prisma.systemSettings.update({ where: { id: "global" }, data: { notifyHour: 21 } });
    at("2027-03-03T10:05:00+09:00");
    await run();
    await run();
    expect(push).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledWith(JK_USER_ID, expect.objectContaining({ url: "/work", tag: "oncall" }));
  });

  it("끄면 보내지 않는다", async () => {
    await onCall("2027-03-03");
    await prisma.systemSettings.update({ where: { id: "global" }, data: { notifyOnCall: false } });
    at("2027-03-03T10:05:00+09:00");
    await run();
    expect(push).not.toHaveBeenCalled();
  });
});
