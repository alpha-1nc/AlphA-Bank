import { describe, expect, it } from "vitest";
import { openGoals, pendingSummary, pickGoals, upcomingSubscriptions } from "@/lib/dashboard";

describe("할 일: 집행 안 한 항목", () => {
  const item = (type: string, amount: number, isCompleted = false) => ({ type, amount, isCompleted });

  it("지출·저축만 세고 합친다. 수입과 집행한 항목은 뺀다", () => {
    const items = [item("EXPENSE", 100), item("SAVING", 50), item("INCOME", 999), item("EXPENSE", 7, true)];
    expect(pendingSummary(items)).toEqual({ count: 2, amount: 150 });
  });

  it("없으면 null", () => {
    expect(pendingSummary([item("INCOME", 1), item("SAVING", 2, true)])).toBeNull();
  });
});

describe("곧 나갈 구독", () => {
  const sub = (billingDay: number, name = `${billingDay}일`, isActive = true) => ({ name, billingDay, isActive });
  const at = (date: string, subs: ReturnType<typeof sub>[]) =>
    upcomingSubscriptions(subs, new Date(`${date}T12:00:00+09:00`)).map((s) => [s.name, s.daysLeft]);

  it("오늘부터 7일 뒤까지, 날짜순. 이용 중인 것만", () => {
    const subs = [sub(18), sub(17), sub(10, "b"), sub(10, "a"), sub(9), sub(11, "정지", false)];
    expect(at("2027-03-10", subs)).toEqual([
      ["a", 0],
      ["b", 0],
      ["17일", 7],
    ]);
  });

  it("결제일이 없는 달은 말일", () => {
    expect(at("2027-02-28", [sub(31)])).toEqual([["31일", 0]]);
    expect(at("2027-04-23", [sub(31)])).toEqual([["31일", 7]]);
    expect(at("2028-02-28", [sub(30)])).toEqual([["30일", 1]]);
  });

  it("월말과 연말을 넘긴다", () => {
    expect(at("2027-01-28", [sub(1), sub(4), sub(5)])).toEqual([
      ["1일", 4],
      ["4일", 7],
    ]);
    expect(at("2027-12-28", [sub(3), sub(31)])).toEqual([
      ["31일", 3],
      ["3일", 6],
    ]);
  });

  it("오늘은 한국 날짜", () => {
    expect(upcomingSubscriptions([sub(1)], new Date("2027-12-31T15:00:00Z"))[0].daysLeft).toBe(0);
  });
});

describe("목표 선택", () => {
  const goal = (id: string, over = {}) => ({ id, targetAmount: 100, isAchieved: false, isCompleted: false, ...over });

  it("목표 금액이 있고 달성·완료 전인 것만", () => {
    const list = [goal("a"), goal("b", { targetAmount: 0 }), goal("c", { isAchieved: true }), goal("d", { isCompleted: true })];
    expect(openGoals(list).map((g) => g.id)).toEqual(["a"]);
  });

  it("반복 저축이 연결된 목표를 먼저, 그다음 기존 순서로 3개", () => {
    const goals = ["a", "b", "c", "d", "e"].map((id) => goal(id));
    const ids = (linked: string[]) => pickGoals(goals, new Map(linked.map((id) => [id, {}]))).map((g) => g.id);
    expect(ids([])).toEqual(["a", "b", "c"]);
    expect(ids(["d"])).toEqual(["d", "a", "b"]);
    expect(ids(["e", "b", "d", "c"])).toEqual(["b", "c", "d"]);
  });
});
