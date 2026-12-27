import { describe, expect, it } from "vitest";
import { emptyBudgetButtons } from "@/lib/empty-budget";

describe("빈 예산의 버튼", () => {
  it("가져올 항목이 있으면 가져오기가 주 버튼, 새 내역 추가가 보조 버튼", () => {
    expect(emptyBudgetButtons(2)).toEqual(["import", "add"]);
  });

  it("가져올 항목이 없으면 새 내역 추가만", () => {
    expect(emptyBudgetButtons(0)).toEqual(["add"]);
  });
});
