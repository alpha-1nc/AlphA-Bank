import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createClient } from "@libsql/client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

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
import { addAccount, deleteAccount } from "@/app/actions/asset";
import { addCashFlow, assignAccounts, deleteCashFlow, updateCashFlow } from "@/app/actions/budget";
import { savePaydayAccounts, setTransferDone } from "@/app/actions/payday";
import { addSubscription, updateSubscription } from "@/app/actions/subscription";
import { addAutoEntries } from "@/lib/auto-entries";
import {
  buildTransferPlan,
  countTransfersToSend,
  getPaidSalaryMonth,
  getTransferMonths,
  getTransferPlan,
  getTransferTodo,
  isTransferComplete,
  transferChange,
  type TransferItem,
} from "@/lib/payday-transfer";
import { getDueNotifications } from "@/lib/notification-rules";
import { salaryPaydayKey } from "@/lib/payday";
import { JK_USER_ID } from "@/lib/user-profiles";

const rule = { defaultStartDay: 1, history: [] };
const today = (month: string, day = 10) =>
  vi.setSystemTime(new Date(`${month}-${String(day).padStart(2, "0")}T12:00:00+09:00`));
const open = (month: string) => addAutoEntries(JK_USER_ID, month, rule);
const lines = async () =>
  (
    await prisma.cashFlow.findMany({
      include: { monthlyBudget: true },
      orderBy: [{ monthlyBudget: { month: "asc" } }, { createdAt: "asc" }],
    })
  ).map((l) => ({ ...l, month: l.monthlyBudget.month }));
const at = async (month: string) => (await lines()).find((l) => l.month === month)!;
const accountsBy = async () => (await lines()).map((l) => l.accountId);

async function budgetId(month: string) {
  const where = { userId_month: { userId: JK_USER_ID, month } };
  return (await prisma.monthlyBudget.upsert({ where, create: { userId: JK_USER_ID, month }, update: {} })).id;
}

async function account(name: string) {
  await addAccount({ name, type: "입출금", bankName: "", accountNumber: "", description: "" });
  return (await prisma.account.findFirstOrThrow({ where: { name } })).id;
}

async function add(month: string, over: { amount?: number; accountId?: string; repeat?: boolean; title?: string } = {}) {
  const res = await addCashFlow({
    monthlyBudgetId: await budgetId(month),
    type: "EXPENSE",
    category: "FIXED",
    title: "월세",
    amount: 100,
    ...over,
  });
  if (!res.success) throw new Error(res.error);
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
  vi.useFakeTimers({ toFake: ["Date"] });
  today("2027-02");
  await prisma.cashFlow.deleteMany();
  await prisma.monthlyBudget.deleteMany();
  await prisma.recurring.deleteMany();
  await prisma.autoEntry.deleteMany();
  await prisma.subscription.deleteMany();
  await prisma.account.deleteMany();
  await prisma.workplace.deleteMany();
  await prisma.paydaySetting.deleteMany();
  await prisma.transferCheck.deleteMany();
  await prisma.user.upsert({ where: { id: JK_USER_ID }, create: { id: JK_USER_ID, name: "JK" }, update: {} });
});
afterEach(() => vi.useRealTimers());

afterAll(async () => {
  await prisma.$disconnect();
  rmSync(tmp.dir, { recursive: true, force: true });
});

describe("지난 달 보호", () => {
  /** 02 에 시작해 04 까지 만들고, 현재는 04 */
  async function threeMonths() {
    await add("2027-02", { repeat: true });
    today("2027-04");
    await open("2027-04");
  }
  const snapshot = async () => (await lines()).map((l) => `${l.month} ${l.amount}`);

  it("지난 달에서 앞으로 계속을 보내도 그 항목만 바꾼다", async () => {
    await threeMonths();
    await updateCashFlow((await at("2027-02")).id, { amount: 1, scope: "forward" });
    today("2027-05");
    await open("2027-05");
    expect(await snapshot()).toEqual(["2027-02 1", "2027-03 100", "2027-04 100", "2027-05 100"]);
  });

  it("지난 달의 앞으로 계속 삭제·스위치 끄기는 이후 달을 지우지 않고 반복도 멈추지 않는다", async () => {
    await threeMonths();
    await updateCashFlow((await at("2027-02")).id, { repeat: false });
    await deleteCashFlow((await at("2027-03")).id, "forward");
    today("2027-05");
    await open("2027-05");
    expect(await snapshot()).toEqual(["2027-02 100", "2027-04 100", "2027-05 100"]);
  });

  it("지난 달 항목의 통장은 그 항목만", async () => {
    const a = await account("a");
    await threeMonths();
    await updateCashFlow((await at("2027-02")).id, { accountId: a });
    expect(await accountsBy()).toEqual([a, null, null]);
  });
});

describe("통장 이어받기", () => {
  it("반복 항목은 통장도 이어지고, 통장만 바꾸면 그 달과 이후에 적용한다. 금액 수정으로 치지 않는다", async () => {
    const [a, b] = [await account("a"), await account("b")];
    await add("2027-02", { repeat: true, accountId: a });
    await open("2027-03");
    await updateCashFlow((await at("2027-03")).id, { amount: 7 }); // 03 은 따로 고친 항목
    await updateCashFlow((await at("2027-02")).id, { accountId: b });
    today("2027-04");
    await open("2027-04");
    expect(await accountsBy()).toEqual([b, b, b]);
    expect((await at("2027-02")).isEdited).toBeNull();
    expect((await lines()).map((l) => l.amount)).toEqual([100, 7, 100]);
  });

  it("금액과 함께 이번 달만 바꾸면 통장도 이번 달만", async () => {
    const a = await account("a");
    await add("2027-02", { repeat: true });
    await updateCashFlow((await at("2027-02")).id, { amount: 1, accountId: a });
    await open("2027-03");
    expect(await accountsBy()).toEqual([a, null]);
  });

  it("구독 항목은 구독의 통장을 따르고, 항목에서 바꾸면 구독도 바뀐다. 지난 달은 그대로", async () => {
    const [a, b, c] = [await account("a"), await account("b"), await account("c")];
    await addSubscription({ name: "넷플릭스", amount: 500, billingDay: 15, category: "스트리밍", accountId: a });
    const s = await prisma.subscription.findFirstOrThrow();
    await prisma.subscription.update({ where: { id: s.id }, data: { createdAt: new Date("2026-01-01T03:00:00Z") } });
    today("2027-03");
    await open("2027-04");
    expect(await accountsBy()).toEqual([a, a, a]);

    await updateCashFlow((await at("2027-03")).id, { accountId: b });
    expect((await prisma.subscription.findFirstOrThrow()).accountId).toBe(b);
    expect(await accountsBy()).toEqual([a, b, b]);
    expect((await at("2027-03")).isEdited).toBeNull();

    await updateSubscription(s.id, { accountId: c });
    expect(await accountsBy()).toEqual([a, c, c]);
  });

  it("계좌를 지우면 미지정이 되고 금액은 그대로", async () => {
    const a = await account("a");
    await add("2027-02", { repeat: true, accountId: a });
    await savePaydayAccounts(a, a);
    await deleteAccount(a);
    await open("2027-03");
    expect((await lines()).map((l) => [l.accountId, l.amount])).toEqual([
      [null, 100],
      [null, 100],
    ]);
    expect(await prisma.paydaySetting.findFirst()).toMatchObject({ salaryAccountId: null, livingAccountId: null });
  });
});

describe("이체 금액 계산", () => {
  const item = (accountId: string | null, amount: number, id = `${accountId}${amount}`): TransferItem => ({
    id,
    type: "EXPENSE",
    emoji: null,
    title: id,
    amount,
    accountId,
    billingDate: null,
  });
  const base = {
    salary: 1000,
    accountIds: ["pay", "live", "save"],
    salaryAccountId: "pay",
    livingAccountId: "live",
    checks: [],
    items: [item("save", 300), item("pay", 100), item("live", 50), item(null, 70), item("gone", 30)],
  };

  it("생활비 = 월급 - 다른 통장 - 남길 돈 - 미지정. 생활비 통장 항목은 빼지 않는다", () => {
    const plan = buildTransferPlan(base);
    expect(plan.others.map((l) => [l.accountId, l.amount])).toEqual([["save", 300]]);
    expect(plan.stays.amount).toBe(100);
    expect(plan.unassigned).toMatchObject({ amount: 100 });
    expect(plan.unassigned.items).toHaveLength(2);
    expect(plan.living).toMatchObject({ accountId: "live", amount: 500 });
  });

  it("급여통장과 생활비 통장이 같으면 이체 줄 없이 남는 금액", () => {
    const plan = buildTransferPlan({ ...base, livingAccountId: "pay" });
    expect(plan.living).toBeNull();
    expect(plan.stays.amount).toBe(100);
    expect(plan.remainder).toBe(1000 - 350 - 100 - 100);
  });

  it("모자라면 보낼 금액은 0이고 부족분이 남는다", () => {
    const plan = buildTransferPlan({ ...base, salary: 400 });
    expect(plan.remainder).toBe(-100);
    expect(plan.living!.amount).toBe(0);
  });

  it("체크 뒤 금액이 바뀌면 안내", () => {
    expect(transferChange({ amount: 1500, checkedAmount: 1000 })).toBe("500원 더 보내야 해요");
    expect(transferChange({ amount: 0, checkedAmount: 1000 })).toBe("1,000원 더 보냈어요");
    expect(transferChange({ amount: 1000, checkedAmount: 1000 })).toBeNull();
    expect(transferChange({ amount: 1000, checkedAmount: null })).toBeNull();
    const emptied = buildTransferPlan({ ...base, items: [], checks: [{ accountId: "save", amount: 300 }] });
    expect(emptied.others).toMatchObject([{ accountId: "save", amount: 0, checkedAmount: 300 }]);
  });
});

describe("이체 완료 판단", () => {
  const item = (accountId: string | null, amount: number): TransferItem => ({
    id: `${accountId}${amount}`,
    type: "EXPENSE",
    emoji: null,
    title: "항목",
    amount,
    accountId,
    billingDate: null,
  });
  /** 저축 300, 생활비 700 을 보낸다 */
  const plan = (checks: [string, number][], items = [item("save", 300)], salary: number | null = 1000) =>
    isTransferComplete(
      buildTransferPlan({
        salary,
        items,
        accountIds: ["pay", "live", "save"],
        salaryAccountId: "pay",
        livingAccountId: "live",
        checks: checks.map(([accountId, amount]) => ({ accountId, amount })),
      }),
    );
  const all: [string, number][] = [["save", 300], ["live", 700]];

  it("마지막 통장까지 체크하면 끝, 하나라도 안 했거나 풀면 아니다", () => {
    expect(plan(all)).toBe(true);
    expect(plan([["save", 300]])).toBe(false);
    expect(plan([])).toBe(false);
  });

  it("금액이 늘거나 줄면 아니고, 지금 금액으로 다시 체크하면 끝", () => {
    expect(plan(all, [item("save", 400)])).toBe(false);
    const less = [item("save", 200), item("pay", 100)];
    expect(plan(all, less)).toBe(false);
    expect(plan([["save", 200], ["live", 700]], less)).toBe(true);
  });

  it("항목이 다 빠진 통장도 0원으로 다시 체크해야 끝", () => {
    expect(plan([["save", 300], ["live", 1000]], [])).toBe(false);
    expect(plan([["save", 0], ["live", 1000]], [])).toBe(true);
  });

  it("월급보다 많은 달의 생활비 줄은 체크가 없어 세지 않는다", () => {
    expect(plan([["save", 300]], [item("save", 300)], 200)).toBe(true);
  });

  it("통장 미지정 항목이 남으면 아니다", () => {
    expect(plan([["save", 300], ["live", 600]], [item("save", 300), item(null, 100)])).toBe(false);
  });

  it("보낼 통장이 없으면 아니다", () => {
    expect(plan([], [], null)).toBe(false);
    expect(plan([], [item("pay", 1000)])).toBe(false);
  });
});

async function salary(month: string, amount = 1000, paydayOfMonth = 10) {
  const w = await prisma.workplace.create({
    data: { userId: JK_USER_ID, name: "회사", type: "MONTHLY", paydayOfMonth },
  });
  await prisma.cashFlow.create({
    data: { type: "INCOME", title: "회사", amount, workplaceId: w.id, monthlyBudgetId: await budgetId(month) },
  });
  return w;
}

describe("이체 체크와 미지정", () => {
  it("월급은 월급제 급여만, 체크 당시 금액을 저장하고 다시 체크하면 갱신한다", async () => {
    const [pay, live, save] = [await account("급여"), await account("생활"), await account("저축")];
    const ids = [pay, live, save];
    await savePaydayAccounts(pay, live);
    const plan = () => getTransferPlan(JK_USER_ID, "2027-02", rule, ids);
    await addCashFlow({ monthlyBudgetId: await budgetId("2027-02"), type: "INCOME", title: "이월", amount: 9 });
    expect(await plan()).toMatchObject({ salary: null, remainder: null }); // 월급제 급여가 아니면 월급이 아니다

    await salary("2027-02");
    await add("2027-02", { accountId: save, amount: 300 });
    await setTransferDone("2027-02", save, true);
    expect((await plan())!.others[0]).toMatchObject({ amount: 300, checkedAmount: 300 });
    expect((await plan())!.living!.amount).toBe(700);

    await add("2027-02", { accountId: save, amount: 50, title: "추가" });
    expect(transferChange((await plan())!.others[0])).toBe("50원 더 보내야 해요");
    await setTransferDone("2027-02", save, true);
    expect((await plan())!.others[0].checkedAmount).toBe(350);
    expect((await lines()).every((l) => !l.isCompleted)).toBe(true);

    await setTransferDone("2027-02", save, false);
    expect((await plan())!.others[0].checkedAmount).toBeNull();
  });

  it("미지정 항목에 한 번에 통장을 정한다", async () => {
    const [a, b] = [await account("a"), await account("b")];
    await add("2027-02");
    await add("2027-02", { title: "통신비" });
    const [x, y] = await lines();
    expect((await assignAccounts([{ id: x.id, accountId: a }, { id: y.id, accountId: b }])).success).toBe(true);
    expect(await accountsBy()).toEqual([a, b]);
  });
});

describe("지급된 월급의 예산 월", () => {
  it("지급일이 지난 가장 최근 월급의 예산 월, 당일 포함. 없으면 null", async () => {
    today("2027-03", 9); // 3/10 지급 전
    expect(await getPaidSalaryMonth(JK_USER_ID, rule)).toBeNull();
    await salary("2027-02");
    await salary("2027-03");
    expect(await getPaidSalaryMonth(JK_USER_ID, rule)).toBe("2027-02");
    today("2027-03", 10);
    expect(await getPaidSalaryMonth(JK_USER_ID, rule)).toBe("2027-03");
  });

  it("기준일이 25일이면 그 기간 안의 월급일", () => {
    const start25 = { defaultStartDay: 25, history: [] };
    expect(salaryPaydayKey("2027-02", 10, start25)).toBe("2027-02-10");
    expect(salaryPaydayKey("2027-02", 25, start25)).toBe("2027-01-25");
    expect(salaryPaydayKey("2027-02", 10, rule)).toBe("2027-02-10");
  });
});

describe("처음 보여줄 달", () => {
  const months = (requested?: string) => getTransferMonths(JK_USER_ID, rule, requested);
  const current = { months: ["2027-02", "2027-03"], month: "2027-02" };

  it("월급이 없어도, 다음 달 월급이 일찍 들어와 있어도 현재 예산 월", async () => {
    expect(await months()).toEqual(current);
    await salary("2027-03");
    expect(await months()).toEqual(current);
    expect((await months("2027-03")).month).toBe("2027-03");
    expect((await months("2027-09")).month).toBe("2027-02");
  });

  it("최근 지급된 월급이 지난 예산 월이면 요청했을 때만 그 달을 연다", async () => {
    await salary("2027-02");
    today("2027-03", 5); // 3월 월급 지급 전
    expect(await months()).toEqual({ months: ["2027-02", "2027-03", "2027-04"], month: "2027-03" });
    expect((await months("2027-02")).month).toBe("2027-02");
  });
});

describe("월급 항목이 없는 달", () => {
  async function setup() {
    const [pay, live, save] = [await account("급여"), await account("생활"), await account("저축")];
    await savePaydayAccounts(pay, live);
    return { pay, live, save, plan: () => getTransferPlan(JK_USER_ID, "2027-02", rule, [pay, live, save]) };
  }

  it("통장별 합계·남길 돈·미지정을 계산하고 생활비 금액은 계산하지 않는다", async () => {
    const { pay, live, save, plan } = await setup();
    await add("2027-02", { accountId: save, amount: 300 });
    await add("2027-02", { accountId: save, amount: 20, title: "적금" });
    await add("2027-02", { accountId: pay, amount: 100 });
    await add("2027-02", { amount: 70 });
    expect(await plan()).toMatchObject({
      salary: null,
      remainder: null,
      living: null,
      others: [{ accountId: save, amount: 320 }],
      stays: { amount: 100 },
      unassigned: { amount: 70 },
    });

    await add("2027-02", { accountId: live, amount: 50 });
    expect((await plan())!.living).toMatchObject({ accountId: live, amount: 50 });
  });

  it("통장별 완료 체크를 할 수 있고, 월급이 생기면 더 보낼 금액을 알려준다", async () => {
    const { live, save, plan } = await setup();
    await add("2027-02", { accountId: save, amount: 300 });
    await add("2027-02", { accountId: live, amount: 50 });
    expect((await setTransferDone("2027-02", save, true)).success).toBe(true);
    expect((await setTransferDone("2027-02", live, true)).success).toBe(true);
    expect((await plan())!.others[0].checkedAmount).toBe(300);
    await salary("2027-02");
    expect(transferChange((await plan())!.living!)).toBe("650원 더 보내야 해요");
  });
});

describe("대시보드의 보낼 통장", () => {
  it("보낼 돈이 남은 통장만 센다. 체크 뒤 늘어난 통장은 세고 더 보낸 통장은 뺀다", () => {
    const line = (amount: number, checkedAmount: number | null) => ({ accountId: "a", items: [], amount, checkedAmount });
    const plan = buildTransferPlan({
      salary: 0,
      items: [],
      accountIds: [],
      salaryAccountId: "pay",
      livingAccountId: "pay",
      checks: [],
    });
    const others = [line(100, null), line(100, 100), line(150, 100), line(50, 100), line(0, null)];
    expect(countTransfersToSend({ ...plan, others })).toBe(2);
    expect(countTransfersToSend({ ...plan, others, living: line(10, null) })).toBe(3);
  });

  it("최근 지급된 월급의 예산 월 기준이고, 통장을 안 정했거나 다 보냈으면 없다", async () => {
    const [pay, live, save] = [await account("급여"), await account("생활"), await account("저축")];
    const todo = () => getTransferTodo(JK_USER_ID, rule, [pay, live, save]);
    await salary("2027-02");
    await add("2027-02", { accountId: save, amount: 300 });
    expect(await todo()).toBeNull(); // 통장 미설정
    await savePaydayAccounts(pay, live);
    expect(await todo()).toEqual({ month: "2027-02", count: 2 });

    today("2027-03", 5); // 다음 월급 전까지는 2월
    expect((await todo())!.month).toBe("2027-02");
    await setTransferDone("2027-02", save, true);
    await setTransferDone("2027-02", live, true);
    expect(await todo()).toBeNull();
  });
});

describe("월급날 전날 알림의 이동 화면", () => {
  const settings = { notifyBudgetStart: false, notifyUncompleted: false, notifyPaydayEve: true, notifyMidCycle: false };
  const url = (iso: string, types: string[], budgetRule = rule, paydayOfMonth = 10) =>
    getDueNotifications({
      now: new Date(iso),
      settings,
      budgetRule,
      currentItems: [],
      workplaces: types.map((type) => ({ name: type, type, isActive: true, paydayOfMonth })),
    })[0]?.url;

  it("월급제는 곧 받을 월급의 예산 월, 시급만이면 근무 화면", () => {
    // 2027-03-10(수) 지급 전날
    expect(url("2027-03-09T01:00:00Z", ["MONTHLY"])).toBe("/asset?month=2027-03");
    expect(url("2027-03-09T01:00:00Z", ["PARTTIME", "MONTHLY"])).toBe("/asset?month=2027-03");
    expect(url("2027-03-09T01:00:00Z", ["PARTTIME"])).toBe("/work");
    expect(url("2027-03-09T01:00:00Z", ["FULLTIME"])).toBe("/work");
  });

  it("기준일이 25일이면 주말로 앞당겨진 월급도 그 기간의 예산 월", () => {
    // 4/25(일) → 4/23(금) 지급. 5월 예산(4.25~5.24)의 월급
    expect(url("2027-04-22T01:00:00Z", ["MONTHLY"], { defaultStartDay: 25, history: [] }, 25)).toBe(
      "/asset?month=2027-05"
    );
  });
});
