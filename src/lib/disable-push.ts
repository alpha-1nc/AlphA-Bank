/**
 * 이 기기의 푸시 알림 끄기.
 * 기기 구독 해지에 실패하면 예외를 던진다. 해지한 뒤에는 서버 삭제가 실패해도 꺼진 것으로 본다.
 * 서버에 남은 등록은 다음 발송 때 만료(404·410)로 지워진다 (send-push.ts).
 */
export async function disablePush(
  subscription: Pick<PushSubscription, "endpoint" | "unsubscribe"> | null,
  removeFromServer: (endpoint: string) => Promise<unknown>,
): Promise<void> {
  if (!subscription) return;
  if (!(await subscription.unsubscribe())) throw new Error("기기의 구독을 해지하지 못했어요");
  try {
    await removeFromServer(subscription.endpoint);
  } catch {
    // 기기에는 이미 알림이 오지 않는다
  }
}
