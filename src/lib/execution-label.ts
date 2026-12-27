/** 지출·저축 섹션 제목 옆 문구. 항목이 없으면 개수(0)만 */
export function executionLabel(total: number, done: number): string {
  if (total === 0) return "0";
  return done === total ? "모두 집행" : `${total}개 중 ${done}개 집행`;
}
