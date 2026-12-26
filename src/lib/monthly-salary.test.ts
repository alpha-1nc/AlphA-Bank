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
import { addMonthlySalaries, salaryLabel } from "@/lib/monthly-salary";
import { getCurrentBudgetMonth } from "@/lib/budget-period";
import { getLastPaydayKey, isPaydayTracked } from "@/lib/retirement";
import { getDueNotifications } from "@/lib/notification-rules";
import { syncAllWorkplacesIncomeBudgetForUser } from "@/lib/work-budget-sync";
import { createWorkplace, deleteWorkplace, retireWorkplace, updateWorkplace } from "@/actions/workplace.actions";
import { deleteCashFlow, toggleCashFlow, updateCashFlow, updateCashFlowIcon } from "@/app/actions/budget";
import BudgetPage from "@/app/budget/page";
import { JK_USER_ID } from "@/lib/user-profiles";

const rule = { defaultStartDay: 1, history: [] };
const now = new Date("2026-12-26T03:00:00Z"); // 현재 예산 월 2026-12, 다음 2027-01
const open = (month: string) => addMonthlySalaries(JK_USER_ID, month, rule, now);
const lines = () =>
  prisma.cashFlow.findMany({ include: { monthlyBudget: true }, orderBy: { monthlyBudget: { month: "asc" } } });

async function monthly(over: { salaryStartMonth?: string; paydayOfMonth?: number } = {}) {
  const res = await createWorkplace({
    name: "회사",
    type: "MONTHLY",
    paydayOfMonth: 10,
    monthlyNetPay: 3_000_000,
    salaryStartMonth: "2026-11",
    ...over,
  });
  if (!res.success) throw new Error(res.error);
  return res.data;
}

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

describe("월급 자동 입력", () => {
  it("동시에 여러 번 열어도 한 번만 만든다", async () => {
    await monthly();
    await Promise.all(Array.from({ length: 5 }, () => open("2026-12")));
    await open("2026-12");
    const got = await lines();
    expect(got.map((l) => l.monthlyBudget.month)).toEqual(["2026-11", "2026-12"]);
    expect(got[0]).toMatchObject({ type: "INCOME", title: "회사", amount: 3_000_000 });
    expect(salaryLabel("2027-01")).toBe("12월 급여");
    expect(salaryLabel("2027-02")).toBe("1월 급여");
  });

  const months = async () => (await lines()).map((l) => l.monthlyBudget.month);

  it("다음 예산 월은 그 달을 열 때만, 그 뒤와 시작 월 전은 만들지 않는다", async () => {
    await monthly();
    for (const m of ["2026-10", "2027-02", "2026-12"]) await open(m);
    expect(await months()).toEqual(["2026-11", "2026-12"]);
    await open("2027-01");
    expect(await months()).toEqual(["2026-11", "2026-12", "2027-01"]);
  });

  it("두 달 넘게 안 열었다가 열면 빠진 달을 모두 채우고, 지운 달은 다시 안 만든다", async () => {
    await monthly({ salaryStartMonth: "2026-09" });
    const openAt = (iso: string) => {
      const at = new Date(iso);
      return addMonthlySalaries(JK_USER_ID, getCurrentBudgetMonth(rule, at), rule, at);
    };
    await openAt("2026-09-15T03:00:00Z");
    expect(await months()).toEqual(["2026-09"]);
    await deleteCashFlow((await lines())[0].id);

    await openAt("2026-12-26T03:00:00Z");
    expect(await months()).toEqual(["2026-10", "2026-11", "2026-12"]);

    await deleteCashFlow((await lines())[1].id); // 11월
    await openAt("2027-03-02T03:00:00Z");
    expect(await months()).toEqual(["2026-10", "2026-12", "2027-01", "2027-02", "2027-03"]);
  });

  it("지운 뒤에는 다시 만들지 않는다", async () => {
    await monthly();
    await open("2026-12");
    for (const l of await lines()) await deleteCashFlow(l.id);
    await open("2026-12");
    expect(await lines()).toHaveLength(0);
  });

  it("금액을 바꿔도 만든 항목은 그대로, 안 만든 달에만 적용하고 직접 고친 값도 유지한다", async () => {
    const w = await monthly();
    await open("2026-11");
    await open("2026-12");
    const [first] = await lines();
    await updateCashFlow(first.id, { amount: 123, emoji: "icon:piggy", title: "바꿈", type: "EXPENSE" });
    const res = await updateWorkplace({
      workplaceId: w.id,
      name: "회사",
      type: "MONTHLY",
      paydayOfMonth: 10,
      monthlyNetPay: 4_000_000,
      salaryStartMonth: "2026-11",
    });
    expect(res.success).toBe(true);
    for (const m of ["2026-11", "2026-12", "2027-01"]) await open(m);
    const got = await lines();
    expect(got.map((l) => l.amount)).toEqual([123, 3_000_000, 4_000_000]);
    expect(got[0]).toMatchObject({ emoji: "icon:piggy", title: "회사", type: "INCOME" });
  });

  it("시급 예산 동기화는 월급 항목을 지우거나 덮어쓰지 않는다", async () => {
    await monthly();
    await open("2026-12");
    const before = await lines();
    await syncAllWorkplacesIncomeBudgetForUser(JK_USER_ID);
    expect(await lines()).toEqual(before);
  });

  it("퇴사하면 빠진 달을 채워도 마지막 급여가 속한 예산 월을 넘기지 않는다", async () => {
    const w = await monthly({ salaryStartMonth: "2026-09" });
    await retireWorkplace(w.id, "2026-10-20"); // 마지막 급여 11/10
    for (const m of ["2026-12", "2027-01"]) await open(m);
    expect((await lines()).map((l) => l.monthlyBudget.month)).toEqual(["2026-09", "2026-10", "2026-11"]);
  });
});

/** 예산 화면이 목록 컴포넌트에 넘기는 항목 */
async function screenItems(month: string) {
  type El = { props?: { transactions?: unknown; children?: unknown } };
  const find = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(find).find(Boolean);
    const props = (node as El | null)?.props;
    return props?.transactions ?? (props ? find(props.children) : undefined);
  };
  return find(await BudgetPage({ searchParams: { month } })) as {
    id: string;
    amount: number;
    emoji: string | null;
    isCompleted: boolean;
    salaryLabel: string | null;
  }[];
}

describe("예산에서 급여 수정", () => {
  const thisMonth = () => getCurrentBudgetMonth(rule);

  it("월급 항목은 금액·아이콘·집행 체크를 고치면 다시 열어도 유지되고, 지우면 다시 안 생긴다", async () => {
    await monthly({ salaryStartMonth: thisMonth() });
    const [made] = await screenItems(thisMonth());
    expect(made.salaryLabel).toBe(salaryLabel(thisMonth())); // 이 값이 있어야 화면이 수정 시트를 연다

    await updateCashFlow(made.id, { amount: 2_950_000, emoji: "icon:piggy", title: "회사", type: "INCOME", category: null });
    await toggleCashFlow(made.id, false);
    expect(await screenItems(thisMonth())).toMatchObject([{ amount: 2_950_000, emoji: "icon:piggy", isCompleted: true }]);

    await updateCashFlowIcon(made.id, "icon:bank");
    expect(await screenItems(thisMonth())).toMatchObject([{ amount: 2_950_000, emoji: "icon:bank" }]);

    await deleteCashFlow(made.id);
    expect(await screenItems(thisMonth())).toEqual([]);
  });

  it("시급 자동 급여는 금액 수정과 삭제가 막혀 있다", async () => {
    const hourly = await prisma.workplace.create({ data: { userId: JK_USER_ID, name: "카페" } });
    const budget = await prisma.monthlyBudget.create({ data: { userId: JK_USER_ID, month: thisMonth() } });
    const line = await prisma.cashFlow.create({
      data: { type: "INCOME", title: "카페", amount: 500_000, monthlyBudgetId: budget.id, workplaceId: hourly.id },
    });
    await updateCashFlow(line.id, { amount: 1 });
    await deleteCashFlow(line.id);
    expect(await screenItems(thisMonth())).toMatchObject([{ amount: 500_000, salaryLabel: null }]);
  });
});

describe("마지막 급여일", () => {
  const base = { isActive: false, paydayOfMonth: 10 };
  it("시급은 퇴사한 달의 다음 달 월급일", () => {
    expect(getLastPaydayKey({ ...base, type: "PARTTIME", resignDate: "2026-11-02" })).toBe("2026-12-10");
    expect(getLastPaydayKey({ ...base, type: "PARTTIME", resignDate: "2026-12-31" })).toBe("2027-01-08"); // 1/10 일요일
  });
  it("월급은 퇴사일 이후 처음 오는 월급일", () => {
    expect(getLastPaydayKey({ ...base, type: "MONTHLY", resignDate: "2026-11-02" })).toBe("2026-11-10");
    expect(getLastPaydayKey({ ...base, type: "MONTHLY", resignDate: "2026-11-10" })).toBe("2026-11-10");
    expect(getLastPaydayKey({ ...base, type: "MONTHLY", resignDate: "2026-11-11" })).toBe("2026-12-10");
  });
  it("카운트다운은 마지막 급여일까지, 퇴사일 없는 예전 비활성은 제외", () => {
    const w = { ...base, type: "PARTTIME", resignDate: "2026-11-02" };
    expect(isPaydayTracked(w, new Date("2026-12-10T01:00:00Z"))).toBe(true);
    expect(isPaydayTracked(w, new Date("2026-12-11T01:00:00Z"))).toBe(false);
    expect(isPaydayTracked({ ...base, resignDate: null })).toBe(false);
  });
  it("월급 +15일 알림은 마지막 급여까지만", () => {
    const types = (iso: string) =>
      getDueNotifications({
        now: new Date(iso),
        settings: { notifyBudgetStart: false, notifyUncompleted: false, notifyPaydayEve: true, notifyMidCycle: true },
        budgetRule: rule,
        currentItems: [],
        workplaces: [{ name: "회사", type: "MONTHLY", ...base, resignDate: "2026-11-02" }],
      }).map((d) => d.type);
    expect(types("2026-11-09T01:00:00Z")).toEqual(["payday_eve"]);
    expect(types("2026-11-25T01:00:00Z")).toEqual(["mid_cycle"]);
    expect(types("2026-12-09T01:00:00Z")).toEqual([]);
    expect(types("2026-12-25T01:00:00Z")).toEqual([]);
  });
});

describe("삭제와 퇴사 처리", () => {
  it("근무 기록이나 예산 항목이 있으면 삭제를 막는다", async () => {
    const paid = await monthly();
    await open("2026-12");
    expect((await deleteWorkplace(paid.id)).success).toBe(false);

    const hourly = await prisma.workplace.create({ data: { userId: JK_USER_ID, name: "카페" } });
    await prisma.workRecord.create({ data: { workplaceId: hourly.id, date: now, hourlyWage: 10_030 } });
    expect((await deleteWorkplace(hourly.id)).success).toBe(false);
    expect(await prisma.workplace.count()).toBe(2);
    expect(await prisma.workRecord.count()).toBe(1);
    expect(await lines()).toHaveLength(2);

    const empty = await monthly();
    expect((await deleteWorkplace(empty.id)).success).toBe(true);
    expect(await prisma.workplace.count()).toBe(2);
  });

  it("정규직은 퇴사 처리하고 저장해도 급여 정보가 남는다", async () => {
    const w = await prisma.workplace.create({
      data: { userId: JK_USER_ID, name: "정규", type: "FULLTIME", hourlyWage: 14_354, monthlyBaseSalary: 3_000_000, taxDependents: 3 },
    });
    await retireWorkplace(w.id, "2026-12-01");
    const res = await updateWorkplace({
      workplaceId: w.id,
      name: "정규",
      type: "FULLTIME",
      hourlyWage: 14_354,
      isWeeklyAllowanceActive: false,
      isTaxActive: false,
      paydayOfMonth: 25,
      payPeriodMode: "CALENDAR_MONTH",
    });
    expect(res.success).toBe(true);
    expect(await prisma.workplace.findUnique({ where: { id: w.id } })).toMatchObject({
      isActive: false,
      resignDate: "2026-12-01",
      monthlyBaseSalary: 3_000_000,
      hourlyWage: 14_354,
      taxDependents: 3,
    });
  });
});
