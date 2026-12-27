/** 저축 항목과 머니버킷 목표의 적립 기록. 서버 전용, 항상 호출한 쪽의 트랜잭션 안에서 쓴다 */
import type { Prisma } from "@/generated/prisma";
import { ActionError } from "@/lib/action-guard";
import { prisma } from "@/lib/prisma";

type Tx = Prisma.TransactionClient;

/** 연결할 수 있는 목표(내 것이고 목표 금액이 있음)의 id. 비우면 null */
export async function ownBucketId(userId: string, id: string | null | undefined): Promise<string | null> {
  if (!id) return null;
  const bucket = await prisma.bucketList.findFirst({ where: { id, userId, targetAmount: { gt: 0 } } });
  if (!bucket) throw new ActionError("목표를 찾을 수 없어요. 새로고침해 주세요.");
  return bucket.id;
}

async function addToBucket(tx: Tx, bucketId: string, delta: number) {
  const bucket = await tx.bucketList.findUnique({ where: { id: bucketId } });
  if (!bucket) return false;
  const currentAmount = Math.max(0, bucket.currentAmount + delta);
  await tx.bucketList.update({
    where: { id: bucketId },
    data: { currentAmount, isAchieved: currentAmount >= bucket.targetAmount },
  });
  return true;
}

/** 적립한 금액을 목표에서 빼고 기록을 지운다 */
export async function releaseContribution(tx: Tx, cashFlowId: string) {
  const record = await tx.bucketContribution.findUnique({ where: { cashFlowId } });
  if (!record) return;
  await addToBucket(tx, record.bucketId, -record.amount);
  await tx.bucketContribution.delete({ where: { cashFlowId } });
}

/**
 * 항목의 지금 상태에 적립 기록과 목표 누적액을 맞춘다.
 * 기록이 없던 항목은 방금 집행 체크했을 때(`justChecked`)만 더한다.
 */
export async function syncContribution(tx: Tx, cashFlowId: string, justChecked = false) {
  const item = await tx.cashFlow.findUnique({ where: { id: cashFlowId } });
  const record = await tx.bucketContribution.findUnique({ where: { cashFlowId } });
  const bucketId = item?.isCompleted && item.type === "SAVING" ? item.bucketId : null;
  if (!item || !bucketId) return releaseContribution(tx, cashFlowId);

  if (record?.bucketId === bucketId) {
    if (record.amount === item.amount) return;
    await addToBucket(tx, bucketId, item.amount - record.amount);
    await tx.bucketContribution.update({ where: { cashFlowId }, data: { amount: item.amount } });
    return;
  }
  if (!record && !justChecked) return;
  await releaseContribution(tx, cashFlowId);
  if (await addToBucket(tx, bucketId, item.amount)) {
    await tx.bucketContribution.create({ data: { cashFlowId, bucketId, amount: item.amount } });
  }
}
