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
import { addBucketFund, completeBucket, deleteBucket, updateBucket } from "@/app/actions/bucket";
import { addCashFlow, deleteCashFlow, importPreviousMonthItems, toggleCashFlow, updateCashFlow } from "@/app/actions/budget";
import { addAutoEntries } from "@/lib/auto-entries";
import { bucketFormValues, editedCurrentAmount, linkableGoals } from "@/lib/bucket-form";
import { estimateGoal, getGoalPlans, type GoalRepeat } from "@/lib/goal-eta";
import { JK_USER_ID } from "@/lib/user-profiles";

const rule = { defaultStartDay: 1, history: [] };
/** 그 달 10일 정오(KST)로 시간을 옮긴다. 기준일 1이라 현재 예산 월 = 그 달 */
const today = (month: string) => vi.setSystemTime(new Date(`${month}-10T12:00:00+09:00`));
const open = (month: string) => addAutoEntries(JK_USER_ID, month, rule);

async function budgetId(month: string) {
  const where = { userId_month: { userId: JK_USER_ID, month } };
  return (await prisma.monthlyBudget.upsert({ where, create: { userId: JK_USER_ID, month }, update: {} })).id;
}

const goal = async (title = "여행", currentAmount = 0, targetAmount = 10_000) =>
  (await prisma.bucketList.create({ data: { userId: JK_USER_ID, title, targetAmount, currentAmount } })).id;

async function add(over: { month?: string; bucketId?: string | null; repeat?: boolean; amount?: number; title?: string } = {}) {
  const month = over.month ?? "2027-02";
  const res = await addCashFlow({
    monthlyBudgetId: await budgetId(month),
    type: "SAVING",
    category: "SAVE",
    title: over.title ?? "적금",
    amount: over.amount ?? 1000,
    bucketId: over.bucketId,
    repeat: over.repeat,
  });
  if (!res.success) throw new Error(res.error);
  return (await at(month, over.title ?? "적금")).id;
}

const at = async (month: string, title = "적금") =>
  prisma.cashFlow.findFirstOrThrow({ where: { title, monthlyBudget: { month } } });
const row = (id: string) => prisma.cashFlow.findUniqueOrThrow({ where: { id } });
const bucket = (id: string) => prisma.bucketList.findUniqueOrThrow({ where: { id } });
const saved = async (id: string) => (await bucket(id)).currentAmount;
const records = () => prisma.bucketContribution.findMany();
const check = async (id: string) => toggleCashFlow(id, (await row(id)).isCompleted);
const update = async (id: string, data: Parameters<typeof updateCashFlow>[1]) => {
  const res = await updateCashFlow(id, data);
  if (!res.success) throw new Error(res.error);
  return res.data;
};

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
  await prisma.bucketList.deleteMany();
  await prisma.bucketContribution.deleteMany();
  await prisma.user.upsert({ where: { id: JK_USER_ID }, create: { id: JK_USER_ID, name: "JK" }, update: {} });
});
afterEach(() => vi.useRealTimers());

afterAll(async () => {
  await prisma.$disconnect();
  rmSync(tmp.dir, { recursive: true, force: true });
});

describe("집행 체크와 적립", () => {
  it("체크하면 더하고 풀면 뺀다. 달성 처리도 따라간다", async () => {
    const g = await goal("여행", 500, 1500);
    const id = await add({ bucketId: g });
    await check(id);
    expect(await bucket(g)).toMatchObject({ currentAmount: 1500, isAchieved: true });
    expect(await records()).toMatchObject([{ cashFlowId: id, bucketId: g, amount: 1000 }]);
    await check(id);
    expect(await bucket(g)).toMatchObject({ currentAmount: 500, isAchieved: false });
    expect(await records()).toEqual([]);
  });

  it("겹친 요청은 한 번만 반영한다", async () => {
    const g = await goal();
    const id = await add({ bucketId: g });
    await Promise.all(Array.from({ length: 5 }, () => toggleCashFlow(id, false)));
    expect(await saved(g)).toBe(1000);
    expect(await records()).toHaveLength(1);
    await Promise.all(Array.from({ length: 5 }, () => toggleCashFlow(id, true)));
    expect(await saved(g)).toBe(0);
  });

  it("금액을 바꾸면 차액만 반영하고, 0 아래로 내려가지 않는다", async () => {
    const g = await goal("여행", 500);
    const id = await add({ bucketId: g });
    await check(id);
    await update(id, { amount: 1300 });
    expect(await saved(g)).toBe(1800);
    await addBucketFund(g, -1700);
    await update(id, { amount: 300 });
    expect(await saved(g)).toBe(0);
    expect((await records())[0].amount).toBe(300);
    await check(id);
    expect(await saved(g)).toBe(0);
  });

  it("목표를 바꾸면 옮기고, 끊으면 뺀다", async () => {
    const a = await goal("a", 100);
    const b = await goal("b", 200);
    const id = await add({ bucketId: a });
    await check(id);
    expect(await update(id, { bucketId: b })).toEqual({ goalSkipped: false });
    expect([await saved(a), await saved(b)]).toEqual([100, 1200]);
    await update(id, { bucketId: null });
    expect(await saved(b)).toBe(200);
    expect(await records()).toEqual([]);
  });

  it("저축이 아니게 바꾸거나 삭제하면 뺀다", async () => {
    const g = await goal();
    const id = await add({ bucketId: g });
    await check(id);
    await update(id, { type: "EXPENSE", category: "FIXED" });
    expect(await saved(g)).toBe(0);
    expect((await row(id)).bucketId).toBeNull();

    const other = await add({ bucketId: g, title: "청약" });
    await check(other);
    await deleteCashFlow(other);
    expect(await saved(g)).toBe(0);
    expect(await records()).toEqual([]);
  });

  it("이미 집행한 항목에 처음 연결하면 더하지 않고, 다시 체크할 때 더한다", async () => {
    const g = await goal("여행", 5000);
    const id = await add();
    await check(id);
    expect(await update(id, { bucketId: g })).toEqual({ goalSkipped: true });
    await update(id, { amount: 2000 });
    expect(await saved(g)).toBe(5000);
    await check(id);
    expect(await saved(g)).toBe(5000);
    await check(id);
    expect(await saved(g)).toBe(7000);

    const other = await add({ title: "청약" });
    await check(other);
    await update(other, { bucketId: g });
    await deleteCashFlow(other);
    expect(await saved(g)).toBe(7000);
  });

  it("목표 금액이 없는 목표와 수입·지출에는 연결하지 않는다", async () => {
    await expect(add({ bucketId: await goal("없음", 0, 0) })).rejects.toThrow("목표를 찾을 수 없어요");
    const res = await addCashFlow({
      monthlyBudgetId: await budgetId("2027-02"),
      type: "EXPENSE",
      category: "FIXED",
      title: "월세",
      amount: 1,
      bucketId: await goal(),
    });
    expect(res.success).toBe(true);
    expect((await at("2027-02", "월세")).bucketId).toBeNull();
  });

  it("목표를 지우면 기록과 연결만 지우고 항목은 둔다", async () => {
    const g = await goal();
    const id = await add({ bucketId: g, repeat: true });
    await check(id);
    await deleteBucket(g);
    expect(await row(id)).toMatchObject({ bucketId: null, amount: 1000, isCompleted: true });
    expect(await records()).toEqual([]);
    await open("2027-03");
    expect((await at("2027-03")).bucketId).toBeNull();
  });
});

describe("반복과 가져오기", () => {
  it("목표가 다음 달로 이어진다", async () => {
    const g = await goal();
    await add({ bucketId: g, repeat: true });
    await open("2027-03");
    expect((await at("2027-03")).bucketId).toBe(g);
  });

  it("목표만 바꾸면 이후 달에도 적용하고, 지난 달의 다른 항목은 둔다", async () => {
    const a = await goal("a");
    const b = await goal("b");
    await add({ bucketId: a, repeat: true });
    today("2027-04");
    await open("2027-05");
    await check((await at("2027-02")).id);
    await check((await at("2027-05")).id);
    await update((await at("2027-04")).id, { bucketId: b });
    expect([(await at("2027-02")).bucketId, (await at("2027-03")).bucketId]).toEqual([a, a]);
    expect((await at("2027-05")).bucketId).toBe(b);
    expect([await saved(a), await saved(b)]).toEqual([1000, 1000]);

    today("2027-06");
    await open("2027-06");
    expect((await at("2027-06")).bucketId).toBe(b);
  });

  it("지난 달 항목은 그 항목만 바꾼다", async () => {
    const g = await goal();
    await add({ repeat: true });
    today("2027-04");
    await open("2027-04");
    await update((await at("2027-03")).id, { bucketId: g });
    expect((await at("2027-04")).bucketId).toBeNull();
    today("2027-05");
    await open("2027-05");
    expect((await at("2027-05")).bucketId).toBeNull();
  });

  it("지난달에서 가져오면 연결을 이어받는다", async () => {
    const g = await goal();
    const id = await add({ bucketId: g });
    await importPreviousMonthItems("2027-03", [id]);
    expect(await at("2027-03")).toMatchObject({ bucketId: g, isCompleted: false });
    expect(await saved(g)).toBe(0);
  });
});

describe("달성 예상 월", () => {
  const repeat = (id: string, amount: number): GoalRepeat => ({
    id,
    startMonth: "2027-01",
    versions: [{ fromMonth: "2027-01", type: "SAVING", amount, bucketId: "g" }],
  });
  const done = { isCompleted: true, bucketId: "g" };

  it("남은 금액을 올림해 이번 달부터 센다", () => {
    expect(estimateGoal("g", 2500, "2027-11", [repeat("r", 1000)], new Map())).toEqual({ monthly: 1000, month: "2028-01" });
  });

  it("집행한 달은 건너뛰고 다음 달부터 센다", () => {
    const entries = new Map([["r|2027-02", done]]);
    expect(estimateGoal("g", 2000, "2027-02", [repeat("r", 1000)], entries)?.month).toBe("2027-04");
  });

  it("여러 개는 합산하고, 일부만 집행한 달은 남은 몫만 센다", () => {
    const repeats = [repeat("a", 1000), repeat("b", 1000)];
    expect(estimateGoal("g", 4000, "2027-02", repeats, new Map())).toEqual({ monthly: 2000, month: "2027-03" });
    const entries = new Map([["a|2027-02", done]]);
    expect(estimateGoal("g", 4000, "2027-02", repeats, entries)).toEqual({ monthly: 2000, month: "2027-04" });
  });

  it("달성했거나 연결된 반복이 없으면 없다", () => {
    expect(estimateGoal("g", 0, "2027-02", [repeat("r", 1000)], new Map())).toBeNull();
    expect(estimateGoal("x", 1000, "2027-02", [repeat("r", 1000)], new Map())).toBeNull();
  });

  it("저장된 반복에서 계산하고, 멈춘 반복과 완료한 목표는 뺀다", async () => {
    const g = await goal();
    const id = await add({ bucketId: g, repeat: true });
    const plans = async () => getGoalPlans(JK_USER_ID, [await bucket(g)], "2027-02");
    expect((await plans()).get(g)).toEqual({ monthly: 1000, month: "2027-11" });
    await check(id);
    expect((await plans()).get(g)).toEqual({ monthly: 1000, month: "2027-11" });
    expect(getGoalPlans(JK_USER_ID, [{ ...(await bucket(g)), isCompleted: true }], "2027-02")).resolves.toEqual(new Map());
    await update(id, { repeat: false });
    expect((await plans()).size).toBe(0);
  });
});

describe("목표 수정 시트의 누적액", () => {
  it("직접 바꾸지 않았으면 그 사이의 적립과 납입을 남긴다", async () => {
    const g = await goal("여행", 500);
    const initial = bucketFormValues(await bucket(g));
    await check(await add({ bucketId: g }));
    await addBucketFund(g, 200);
    await updateBucket(g, { title: "새 이름", currentAmount: editedCurrentAmount(initial.currentAmount, "500") });
    expect(await bucket(g)).toMatchObject({ title: "새 이름", currentAmount: 1700 });
  });

  it("직접 바꿨으면 그 값을 저장한다", async () => {
    const g = await goal("여행", 500);
    await updateBucket(g, { currentAmount: editedCurrentAmount("500", "0") });
    expect(await saved(g)).toBe(0);
  });
});

describe("연결할 목표 목록", () => {
  it("달성·완료한 목표는 빼고, 이미 연결한 항목은 연결을 유지한다", async () => {
    const open = await goal("진행");
    const achieved = await goal("달성", 0, 1000);
    const completed = await goal("완료");
    const id = await add({ bucketId: achieved });
    const other = await add({ bucketId: completed, title: "청약" });
    await check(id);
    await completeBucket(completed, "2027-02-01");
    const all = await prisma.bucketList.findMany();
    expect(linkableGoals(all).map((g) => g.id)).toEqual([open]);

    await update(id, { title: "새 적금", bucketId: achieved });
    await update(other, { amount: 2000, bucketId: completed });
    expect([(await row(id)).bucketId, (await row(other)).bucketId]).toEqual([achieved, completed]);
    expect(await saved(achieved)).toBe(1000);
  });
});
