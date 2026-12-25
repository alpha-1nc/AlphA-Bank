import { describe, expect, it } from "vitest";
import { getBudgetPeriodRange, getCurrentBudgetMonth, type BudgetRule } from "@/lib/budget-period";

const ymd = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const range = (month: string, rule: BudgetRule) => {
  const r = getBudgetPeriodRange(month, rule);
  return `${ymd(r.start)} ~ ${ymd(r.end)}`;
};
const fixed = (day: number): BudgetRule => ({ defaultStartDay: day, history: [] });
/** 2026-12까지 10일, 2027-01부터 25일 */
const changed: BudgetRule = { defaultStartDay: 10, history: [{ effectiveMonth: "2027-01", startDay: 25 }] };
const current = (kst: string) => getCurrentBudgetMonth(changed, new Date(`${kst}+09:00`));

describe("기준일 변경 이력 (10일 → 2027-01부터 25일)", () => {
  it.each([
    ["2026-11", "2026-11-10 ~ 2026-12-09"],
    ["2026-12", "2026-12-10 ~ 2026-12-24"],
    ["2027-01", "2026-12-25 ~ 2027-01-24"],
    ["2027-02", "2027-01-25 ~ 2027-02-24"],
  ])("%s → %s", (month, expected) => {
    expect(range(month, changed)).toBe(expected);
  });

  it("현재 예산 월은 KST 오늘이 포함된 기간의 월", () => {
    expect(current("2026-12-24T23:59:00")).toBe("2026-12");
    expect(current("2026-12-25T00:00:00")).toBe("2027-01");
  });

  it("이력이 여러 개면 M 이하 중 가장 최근 것 (입력 순서 무관)", () => {
    const rule: BudgetRule = {
      defaultStartDay: 1,
      history: [
        { effectiveMonth: "2027-01", startDay: 25 },
        { effectiveMonth: "2026-06", startDay: 10 },
      ],
    };
    expect(range("2026-05", rule)).toBe("2026-05-01 ~ 2026-06-09");
    expect(range("2026-11", rule)).toBe("2026-11-10 ~ 2026-12-09");
    expect(range("2027-02", rule)).toBe("2027-01-25 ~ 2027-02-24");
  });
});

describe("고정 기준일", () => {
  it.each([
    [1, "2026-10", "2026-10-01 ~ 2026-10-31"],
    [10, "2026-12", "2026-12-10 ~ 2027-01-09"],
    [15, "2026-10", "2026-10-15 ~ 2026-11-14"],
    [16, "2026-10", "2026-09-16 ~ 2026-10-15"],
    [25, "2027-01", "2026-12-25 ~ 2027-01-24"],
    [31, "2026-02", "2026-01-31 ~ 2026-02-27"],
    [31, "2026-03", "2026-02-28 ~ 2026-03-30"],
  ])("기준일 %i, %s → %s", (day, month, expected) => {
    expect(range(month, fixed(day))).toBe(expected);
  });
});
