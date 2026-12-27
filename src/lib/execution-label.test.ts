import { describe, expect, it } from "vitest";
import { executionLabel } from "@/lib/execution-label";

describe("executionLabel", () => {
  it("전체 개수와 집행한 개수를 보여준다", () => {
    expect(executionLabel(9, 3)).toBe("9개 중 3개 집행");
    expect(executionLabel(1, 0)).toBe("1개 중 0개 집행");
    expect(executionLabel(9, 8)).toBe("9개 중 8개 집행");
  });

  it("모두 끝나면 '모두 집행'", () => {
    expect(executionLabel(9, 9)).toBe("모두 집행");
    expect(executionLabel(1, 1)).toBe("모두 집행");
  });

  it("항목이 없으면 0", () => {
    expect(executionLabel(0, 0)).toBe("0");
  });
});
