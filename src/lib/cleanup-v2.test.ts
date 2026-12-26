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
import { addAccount } from "@/app/actions/asset";
import { addBucket, addBucketFund, updateBucket } from "@/app/actions/bucket";
import { addCashFlow, updateCashFlow, updateCashFlowIcon } from "@/app/actions/budget";
import BudgetPage from "@/app/budget/page";
import { isValidMonth } from "@/lib/budget-period";
import { bucketFormValues } from "@/lib/bucket-form";
import { autoIconKey, chosenIconKey, nextStoredIcon } from "@/lib/cashflow-icons";
import { paydayCardWorkplaces } from "@/lib/payday-card";
import { JK_USER_ID } from "@/lib/user-profiles";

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
  await prisma.account.deleteMany();
  await prisma.bucketList.deleteMany();
  await prisma.user.upsert({ where: { id: JK_USER_ID }, create: { id: JK_USER_ID, name: "JK" }, update: {} });
});

afterAll(async () => {
  await prisma.$disconnect();
  rmSync(tmp.dir, { recursive: true, force: true });
});

describe("버킷 수정 시트", () => {
  it("납입한 뒤에 연 시트는 최신 누적액으로 시작하고, 저장해도 덮어쓰지 않는다", async () => {
    await addBucket({ title: "여행", importance: 3, targetAmount: 1000 });
    const before = await prisma.bucketList.findFirstOrThrow();
    await addBucketFund(before.id, 300);
    const latest = await prisma.bucketList.findFirstOrThrow();
    const form = bucketFormValues(latest);
    expect(form.currentAmount).toBe("300");
    await updateBucket(before.id, { title: "새 제목", currentAmount: Number(form.currentAmount) });
    expect((await prisma.bucketList.findFirstOrThrow()).currentAmount).toBe(300);
  });

  it("실패하면 이유를 돌려준다", async () => {
    await addBucket({ title: "여행", importance: 3, targetAmount: 1000 });
    const { id } = await prisma.bucketList.findFirstOrThrow();
    expect(await addBucketFund(id, -1)).toEqual({ success: false, error: "출금액이 현재 누적 금액을 넘어요." });
  });
});

describe("새 계좌 순서", () => {
  const add = (name: string, type: "저축" | "입출금") =>
    addAccount({ name, type: type, bankName: "", accountNumber: "", description: "" });

  it("같은 종류의 맨 아래에 추가한다", async () => {
    await prisma.account.createMany({
      data: [
        { userId: JK_USER_ID, name: "a", type: "저축", sortOrder: 0 },
        { userId: JK_USER_ID, name: "b", type: "저축", sortOrder: 4 },
        { userId: JK_USER_ID, name: "c", type: "입출금", sortOrder: 9 },
      ],
    });
    expect((await add("d", "저축")).success).toBe(true);
    expect((await prisma.account.findFirstOrThrow({ where: { name: "d" } })).sortOrder).toBe(5);
  });
});

describe("예산 주소의 month", () => {
  it.each(["2026-13", "2026-00", "2026-99", "26-01", "abc", "", "1999-12", "2101-01"])("%s 는 잘못된 값", (m) => {
    expect(isValidMonth(m)).toBe(false);
  });

  it("잘못된 값이면 /budget 으로 보내고 예산을 만들지 않는다", async () => {
    await expect(BudgetPage({ searchParams: { month: "2026-99" } })).rejects.toMatchObject({
      digest: expect.stringContaining("NEXT_REDIRECT;replace;/budget;"),
    });
    expect(await prisma.monthlyBudget.count()).toBe(0);
  });
});

describe("대시보드 월급 카드 대상", () => {
  const retired = { type: "PART_TIME", isActive: false, netPay: 0 };
  const active = { type: "PART_TIME", isActive: true, netPay: 0 };

  it("금액 없는 퇴사 시급 근무지는 재직 중인 곳이 있으면 뺀다", () => {
    expect(paydayCardWorkplaces([retired, active])).toEqual([active]);
  });

  it("마지막 급여에 금액이 있거나 재직 중인 곳이 없으면 그대로 둔다", () => {
    const paid = { ...retired, netPay: 100 };
    expect(paydayCardWorkplaces([paid, active])).toEqual([paid, active]);
    expect(paydayCardWorkplaces([retired])).toEqual([retired]);
  });
});

describe("예산 아이콘 자동 결정", () => {
  it.each([
    ["통신비", "phone"], ["휴대폰 요금", "phone"], ["교통비", "bus"], ["버스", "bus"], ["실비 보험", "shield"],
    ["미용실", "scissors"], ["헤어", "scissors"], ["커플 통장", "users"], ["음악", "music"], ["iCloud", "cloud"],
    ["클라우드", "cloud"], ["월급", "briefcase"], ["회사", "briefcase"], ["청약", "home"], ["주택 청약", "home"],
    ["저축", "piggy"], ["이월", "forward"], ["Chat GPT", "ai"], ["YouTube Premium", "tv"], ["이마트", "cart"],
    ["스마트폰", "phone"],
  ])("%s → %s", (title, key) => {
    expect(autoIconKey(title, "EXPENSE")).toBe(key);
  });

  it("맞는 게 없으면 유형별 기본", () => {
    expect(autoIconKey("기타", "INCOME")).toBe("wallet");
    expect(autoIconKey("기타", "EXPENSE")).toBe("receipt");
    expect(autoIconKey("기타", "SAVING")).toBe("piggy");
  });
});

describe("아이콘 저장", () => {
  it("저장값을 해석한다", () => {
    expect(chosenIconKey("icon:bus")).toBe("bus");
    for (const v of ["💰", "", null, "icon:none", "icon:toString"]) expect(chosenIconKey(v)).toBeNull();
    expect(nextStoredIcon("💰", null)).toBe("💰");
    expect(nextStoredIcon("icon:bus", null)).toBeNull();
    expect(nextStoredIcon("💰", "icon:bus")).toBe("icon:bus");
  });

  it("예전 이모지는 자동으로 저장해도 남고, 고른 아이콘은 키로 저장한다", async () => {
    const budget = await prisma.monthlyBudget.create({ data: { userId: JK_USER_ID, month: "2026-12" } });
    const row = await prisma.cashFlow.create({
      data: { monthlyBudgetId: budget.id, type: "EXPENSE", category: "FIXED", title: "통신비", amount: 1, emoji: "📱" },
    });
    const emoji = async () => (await prisma.cashFlow.findUniqueOrThrow({ where: { id: row.id } })).emoji;

    await updateCashFlow(row.id, { amount: 2, emoji: null });
    expect(await emoji()).toBe("📱");
    await updateCashFlowIcon(row.id, null);
    expect(await emoji()).toBe("📱");
    await updateCashFlowIcon(row.id, "icon:bus");
    expect(await emoji()).toBe("icon:bus");
    await updateCashFlowIcon(row.id, null);
    expect(await emoji()).toBeNull();

    await addCashFlow({ monthlyBudgetId: budget.id, type: "EXPENSE", category: "FIXED", title: "적금", amount: 1, emoji: "icon:piggy" });
    expect((await prisma.cashFlow.findFirstOrThrow({ where: { title: "적금" } })).emoji).toBe("icon:piggy");
  });
});
