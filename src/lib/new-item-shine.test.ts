import { describe, expect, it } from "vitest";
import { pickShineTargets } from "@/lib/new-item-shine";

const rendered = [
  { id: "old", top: 0 },
  { id: "b", top: 300 },
  { id: "a", top: 120 },
];

describe("반짝임 대상", () => {
  it("새로 추가한 항목만 고른다", () => {
    expect(pickShineTargets(["a"], rendered)).toEqual({ ids: ["a"], scrollTo: "a" });
  });

  it("여러 개면 화면에서 가장 위 항목으로 스크롤한다", () => {
    expect(pickShineTargets(["a", "b"], rendered)).toEqual({ ids: ["b", "a"], scrollTo: "a" });
  });

  it("추가한 것이 없거나 화면에 없으면 아무것도 하지 않는다", () => {
    expect(pickShineTargets([], rendered)).toEqual({ ids: [], scrollTo: null });
    expect(pickShineTargets(["missing"], rendered)).toEqual({ ids: [], scrollTo: null });
  });
});
