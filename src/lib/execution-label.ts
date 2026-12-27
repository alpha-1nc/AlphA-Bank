/** 지출·저축 섹션 제목 옆 문구. 집행한 것이 없으면 개수만 */
export function executionLabel(total: number, done: number): string {
  if (done === 0) return String(total);
  return done === total ? "모두 집행" : `${total}개 중 ${done}개 집행`;
}
