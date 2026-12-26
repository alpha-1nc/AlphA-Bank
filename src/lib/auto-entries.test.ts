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
import { addAccount, updateAccount } from "@/app/actions/asset";
import { addCashFlow, deleteCashFlow, importPreviousMonthItems, toggleCashFlow, updateCashFlow } from "@/app/actions/budget";
import {
  addSubscriptionToBudget,
  deleteSubscription,
  toggleSubscriptionActive,
  updateSubscription,
} from "@/app/actions/subscription";
import { addAutoEntries, getImportCandidates, repeatingIds, subscriptionBillingDate } from "@/lib/auto-entries";
import { JK_USER_ID } from "@/lib/user-profiles";

const rule = { defaultStartDay: 1, history: [] };
/** 그 달 10일 정오(KST)로 시간을 옮긴다. 기준일 1이라 현재 예산 월 = 그 달 */
const today = (month: string) => vi.setSystemTime(new Date(`${month}-10T12:00:00+09:00`));
const open = (month: string) => addAutoEntries(JK_USER_ID, month, rule);

const lines = async () =>
  (
    await prisma.cashFlow.findMany({
      include: { monthlyBudget: true },
      orderBy: [{ monthlyBudget: { month: "asc" } }, { createdAt: "asc" }],
    })
  ).map((l) => ({ ...l, month: l.monthlyBudget.month }));
const at = async (month: string) => (await lines()).find((l) => l.month === month)!;
const summary = async () => (await lines()).map((l) => `${l.month} ${l.title} ${l.amount}`);

async function budgetId(month: string) {
  const where = { userId_month: { userId: JK_USER_ID, month } };
  return (await prisma.monthlyBudget.upsert({ where, create: { userId: JK_USER_ID, month }, update: {} })).id;
}

async function add(month: string, over: { title?: string; repeat?: boolean; type?: "EXPENSE" | "SAVING" } = {}) {
  const type = over.type ?? "EXPENSE";
  const res = await addCashFlow({
    monthlyBudgetId: await budgetId(month),
    type,
    category: type === "EXPENSE" ? "FIXED" : "SAVE",
    title: over.title ?? "월세",
    amount: 1000,
    repeat: over.repeat ?? true,
  });
  if (!res.success) throw new Error(res.error);
}

const sub = (over: { billingDay?: number; createdAt?: Date } = {}) =>
  prisma.subscription.create({
    data: {
      userId: JK_USER_ID,
      name: "넷플릭스",
      amount: 500,
      billingDay: 15,
      category: "스트리밍",
      createdAt: new Date("2026-01-01T03:00:00Z"),
      ...over,
    },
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
  vi.useFakeTimers({ toFake: ["Date"] });
  today("2027-02");
  await prisma.cashFlow.deleteMany();
  await prisma.monthlyBudget.deleteMany();
  await prisma.recurring.deleteMany();
  await prisma.autoEntry.deleteMany();
  await prisma.subscription.deleteMany();
  await prisma.account.deleteMany();
  await prisma.user.upsert({ where: { id: JK_USER_ID }, create: { id: JK_USER_ID, name: "JK" }, update: {} });
});
afterEach(() => vi.useRealTimers());

afterAll(async () => {
  await prisma.$disconnect();
  rmSync(tmp.dir, { recursive: true, force: true });
});

describe("매달 반복 생성", () => {
  it("다음 달은 그 달을 열 때 만들고, 내용은 이어받되 집행 체크는 끈다", async () => {
    await add("2027-02");
    await toggleCashFlow((await at("2027-02")).id, false);
    await open("2027-02");
    expect(await lines()).toHaveLength(1);
    await open("2027-03");
    expect(await at("2027-03")).toMatchObject({
      type: "EXPENSE",
      category: "FIXED",
      title: "월세",
      amount: 1000,
      isCompleted: false,
    });
    await open("2027-04"); // 다음 달보다 뒤는 만들지 않는다
    expect(await lines()).toHaveLength(2);
  });

  it("빠진 달을 모두 채우고, 여러 번·동시에 열어도 한 번만 만든다", async () => {
    await add("2027-02");
    today("2027-05");
    await Promise.all(Array.from({ length: 5 }, () => open("2027-05")));
    await open("2027-05");
    expect((await lines()).map((l) => l.month)).toEqual(["2027-02", "2027-03", "2027-04", "2027-05"]);
  });

  it("지운 항목은 다시 만들지 않는다", async () => {
    await add("2027-02");
    await open("2027-03");
    await deleteCashFlow((await at("2027-03")).id);
    await open("2027-03");
    today("2027-04");
    await open("2027-04");
    expect((await lines()).map((l) => l.month)).toEqual(["2027-02", "2027-04"]);
  });

  it("지난 달과 수입에는 켤 수 없다", async () => {
    await expect(add("2027-01")).rejects.toThrow("반복할 수 없어요");
    const res = await addCashFlow({
      monthlyBudgetId: await budgetId("2027-02"),
      type: "INCOME",
      title: "용돈",
      amount: 1,
      repeat: true,
    });
    expect(res.success).toBe(false);
    expect(await lines()).toHaveLength(0);
  });
});

describe("이번 달만 / 앞으로 계속", () => {
  /** 2027-02 에 시작해 05 까지 만들어진 상태 */
  async function fourMonths() {
    await add("2027-02");
    today("2027-05");
    await open("2027-05");
  }

  it("기본은 이번 달만: 다른 달은 그대로", async () => {
    await fourMonths();
    await updateCashFlow((await at("2027-03")).id, { amount: 7 });
    today("2027-06");
    await open("2027-06");
    expect((await lines()).map((l) => l.amount)).toEqual([1000, 7, 1000, 1000, 1000]);
    expect((await at("2027-03")).isEdited).toBe(true);
  });

  it("앞으로 계속: 이전 달·집행한 항목·따로 고친 항목은 그대로", async () => {
    await fourMonths();
    await toggleCashFlow((await at("2027-04")).id, false);
    await updateCashFlow((await at("2027-05")).id, { amount: 7 });
    await updateCashFlow((await at("2027-03")).id, { amount: 2000, title: "새 월세", scope: "forward" });
    today("2027-06");
    await open("2027-06");
    expect(await summary()).toEqual([
      "2027-02 월세 1000",
      "2027-03 새 월세 2000",
      "2027-04 월세 1000",
      "2027-05 월세 7",
      "2027-06 새 월세 2000",
    ]);
  });

  it("수입으로 바꾸면 그 항목만 반복에서 빠진다", async () => {
    await fourMonths();
    await updateCashFlow((await at("2027-03")).id, { type: "INCOME", category: null, scope: "forward" });
    today("2027-06");
    await open("2027-06");
    expect((await lines()).map((l) => l.type)).toEqual(["EXPENSE", "INCOME", "EXPENSE", "EXPENSE", "EXPENSE"]);
    expect((await at("2027-03")).recurringId).toBeNull();
  });

  it("삭제 이번 달만은 반복을 이어가고, 앞으로 계속은 이후 집행 전 항목을 지우고 멈춘다", async () => {
    await fourMonths();
    await toggleCashFlow((await at("2027-05")).id, false);
    await deleteCashFlow((await at("2027-03")).id, "forward");
    today("2027-07");
    await open("2027-07");
    expect((await lines()).map((l) => l.month)).toEqual(["2027-02", "2027-05"]);
  });

  it("스위치를 끄면 그 달은 남고 이후는 멈추며, 다시 켜면 멈췄던 달은 안 채운다", async () => {
    await fourMonths();
    await updateCashFlow((await at("2027-03")).id, { repeat: false });
    expect((await lines()).map((l) => l.month)).toEqual(["2027-02", "2027-03"]);
    const item = await at("2027-03");
    expect((await repeatingIds(JK_USER_ID, "2027-03")).size).toBe(0);

    today("2027-03");
    await updateCashFlow(item.id, { repeat: true });
    today("2027-04");
    await open("2027-04");
    expect((await lines()).map((l) => l.month)).toEqual(["2027-02", "2027-03", "2027-04"]);
    expect(await prisma.recurring.count()).toBe(1);
  });

  it("기존 항목에서 켜면 그 달이 첫 달", async () => {
    await add("2027-02", { repeat: false });
    await updateCashFlow((await at("2027-02")).id, { repeat: true });
    await open("2027-03");
    expect(await lines()).toHaveLength(2);
  });
});

describe("구독 결제일", () => {
  const start25 = { defaultStartDay: 25, history: [] };
  const date = (billingDay: number, month: string, createdAt = new Date("2026-01-01T03:00:00Z")) =>
    subscriptionBillingDate({ billingDay, createdAt }, month, start25);

  it("예산 기간의 양 끝과 말일 보정", () => {
    // 2027-02 = 1.25 ~ 2.24, 2027-03 = 2.25 ~ 3.24
    expect(date(25, "2027-02")).toBe("2027-01-25");
    expect(date(24, "2027-02")).toBe("2027-02-24");
    expect(date(31, "2027-02")).toBe("2027-01-31");
    expect(date(30, "2027-03")).toBe("2027-02-28");
  });

  it("등록일부터의 결제만", () => {
    const registered = new Date("2027-02-01T03:00:00Z");
    expect(date(31, "2027-02", registered)).toBeNull();
    expect(date(1, "2027-02", registered)).toBe("2027-02-01");
  });
});

describe("구독 자동 입력", () => {
  it("2027-02 부터, 고정지출로, 구독 ID 로 연결해 한 번만", async () => {
    const s = await sub();
    today("2027-01");
    await open("2027-01");
    expect(await lines()).toHaveLength(0);
    await Promise.all(Array.from({ length: 5 }, () => open("2027-02")));
    today("2027-03");
    await open("2027-03");
    expect((await lines()).map((l) => l.month)).toEqual(["2027-02", "2027-03"]);
    expect(await at("2027-02")).toMatchObject({
      type: "EXPENSE",
      category: "FIXED",
      title: "넷플릭스",
      amount: 500,
      isCompleted: false,
      subscriptionId: s.id,
    });
    await deleteCashFlow((await at("2027-03")).id);
    await open("2027-03");
    expect(await lines()).toHaveLength(1);
  });

  it("바꾸면 현재 이후의 집행 전·안 고친 항목만 바뀐다", async () => {
    const s = await sub();
    today("2027-05");
    await open("2027-06");
    await toggleCashFlow((await at("2027-05")).id, false);
    await updateCashFlow((await at("2027-06")).id, { amount: 7 });
    today("2027-03");
    await updateSubscription(s.id, { name: "새 이름", amount: 900 });
    expect(await summary()).toEqual([
      "2027-02 넷플릭스 500",
      "2027-03 새 이름 900",
      "2027-04 새 이름 900",
      "2027-05 넷플릭스 500",
      "2027-06 넷플릭스 7",
    ]);
  });

  it("해지하면 빼고, 다시 켜면 현재 달부터만 넣는다", async () => {
    const s = await sub();
    await open("2027-02");
    today("2027-03");
    await toggleSubscriptionActive(s.id);
    expect((await lines()).map((l) => l.month)).toEqual(["2027-02"]);
    today("2027-06");
    await toggleSubscriptionActive(s.id);
    await open("2027-06");
    expect((await lines()).map((l) => l.month)).toEqual(["2027-02", "2027-06"]);
  });

  it("삭제 전에 안 열었던 지난 달은 채우고 현재 달은 뺀다", async () => {
    const s = await sub();
    today("2027-04");
    await deleteSubscription(s.id);
    expect((await lines()).map((l) => l.month)).toEqual(["2027-02", "2027-03"]);
  });

  it("결제일을 바꿔 등록일 전 결제가 되면 그 항목을 뺀다", async () => {
    const s = await sub({ createdAt: new Date("2027-02-10T03:00:00Z") });
    await open("2027-02");
    await updateSubscription(s.id, { billingDay: 5 });
    expect(await lines()).toHaveLength(0);
    await updateSubscription(s.id, { billingDay: 20 });
    await open("2027-02");
    expect(await lines()).toHaveLength(1);
  });

  it("'이 구독만 예산 반영'은 자동 입력과 겹치지 않는다", async () => {
    const s = await sub();
    await addSubscriptionToBudget(s.id, "2027-02");
    await open("2027-02");
    expect(await lines()).toHaveLength(1);
  });
});

describe("지난달에서 가져오기", () => {
  it("반복·구독·같은 이름과 유형·수입은 빼고, 고른 것만 집행 체크를 끄고 가져온다", async () => {
    await sub();
    await open("2027-02");
    await add("2027-02", { title: "반복" });
    await add("2027-02", { title: "식비", repeat: false });
    await add("2027-02", { title: "적금", repeat: false, type: "SAVING" });
    await add("2027-02", { title: "있음", repeat: false });
    await addCashFlow({ monthlyBudgetId: await budgetId("2027-02"), type: "INCOME", title: "용돈", amount: 1 });
    await add("2027-03", { title: "있음", repeat: false });
    for (const l of await lines()) if (l.title === "식비") await toggleCashFlow(l.id, false);

    const candidates = await getImportCandidates(JK_USER_ID, "2027-03");
    expect(candidates.map((c) => c.title)).toEqual(["식비", "적금"]);

    const res = await importPreviousMonthItems("2027-03", [candidates[0].id, "없는 id"]);
    expect(res).toEqual({ success: true, data: { added: 1 } });
    const march = (await lines()).filter((l) => l.month === "2027-03");
    expect(march.map((l) => l.title)).toEqual(["있음", "식비"]);
    expect(march[1].isCompleted).toBe(false);
  });
});

describe("계좌 종류 변경", () => {
  it("새 종류의 맨 아래로 보내고, 종류가 같으면 순서를 둔다", async () => {
    const data = { bankName: "", accountNumber: "", description: "" };
    for (const name of ["a", "b"]) await addAccount({ ...data, name, type: "저축" });
    await addAccount({ ...data, name: "c", type: "입출금" });
    const find = (name: string) => prisma.account.findFirstOrThrow({ where: { name } });
    await updateAccount((await find("c")).id, { ...data, name: "c", type: "저축" });
    expect((await find("c")).sortOrder).toBe(2);
    await updateAccount((await find("a")).id, { ...data, name: "a", type: "저축" });
    expect((await find("a")).sortOrder).toBe(0);
  });
});
