export type EmptyBudgetButton = "import" | "add";

/** 빈 예산에 보일 버튼. 첫 번째가 주 버튼 */
export function emptyBudgetButtons(candidateCount: number): EmptyBudgetButton[] {
  return candidateCount > 0 ? ["import", "add"] : ["add"];
}
