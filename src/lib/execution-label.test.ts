import { describe, expect, it } from "vitest";
import { executionLabel } from "@/lib/execution-label";

describe("executionLabel", () => {
  it("일부만 집행하면 전체 개수와 집행한 개수를 보여준다", () => {
    expect(executionLabel(9, 3)).toBe("9개 중 3개 집행");
    expect(executionLabel(9, 8)).toBe("9개 중 8개 집행");
  });

  it("모두 끝나면 '모두 집행'", () => {
    expect(executionLabel(9, 9)).toBe("모두 집행");
    expect(executionLabel(1, 1)).toBe("모두 집행");
  });

  it("하나도 집행하지 않았으면 개수만", () => {
    expect(executionLabel(9, 0)).toBe("9");
    expect(executionLabel(1, 0)).toBe("1");
    expect(executionLabel(0, 0)).toBe("0");
  });
});
