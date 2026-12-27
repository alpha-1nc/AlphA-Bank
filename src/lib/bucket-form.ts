interface BucketFormSource {
  title: string;
  importance: number;
  targetAmount: number;
  currentAmount: number;
  imageUrl: string | null;
}

/** 목표 시트의 입력 초기값. 시트를 열 때마다 그때의 목표로 다시 만든다 */
export function bucketFormValues(bucket?: BucketFormSource) {
  return {
    title: bucket?.title ?? "",
    importance: bucket ? String(bucket.importance) : "3",
    targetAmount: bucket ? String(bucket.targetAmount) : "",
    currentAmount: bucket ? String(bucket.currentAmount) : "",
    imageUrl: bucket?.imageUrl ?? "",
  };
}

/** 누적액을 직접 바꿨을 때만 그 값, 아니면 undefined. 시트를 연 사이의 적립·납입을 덮어쓰지 않는다 */
export function editedCurrentAmount(initial: string, input: string): number | undefined {
  const parse = (v: string) => parseInt(v.replace(/,/g, ""), 10);
  return parse(input) === parse(initial) ? undefined : parse(input);
}

/** 예산 항목에 새로 연결할 수 있는 목표. 목표 금액이 있고 달성·완료 전인 것 */
export function linkableGoals(
  buckets: { id: string; title: string; targetAmount: number; isAchieved: boolean; isCompleted: boolean }[]
) {
  return buckets
    .filter((b) => b.targetAmount > 0 && !b.isAchieved && !b.isCompleted)
    .map(({ id, title }) => ({ id, title }));
}
