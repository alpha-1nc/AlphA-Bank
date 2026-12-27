/** 새로 추가한 항목 중 화면에 그려진 것과, 스크롤 기준이 될 가장 위 항목 */
export function pickShineTargets(
  addedIds: readonly string[],
  rendered: readonly { id: string; top: number }[],
): { ids: string[]; scrollTo: string | null } {
  const added = new Set(addedIds);
  const targets = rendered.filter((r) => added.has(r.id));
  const first = targets.reduce<(typeof targets)[number] | null>((best, r) => (!best || r.top < best.top ? r : best), null);
  return { ids: targets.map((r) => r.id), scrollTo: first?.id ?? null };
}
