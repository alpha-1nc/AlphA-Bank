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
