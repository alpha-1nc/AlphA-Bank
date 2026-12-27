"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { getCurrentUserId } from "@/lib/auth";
import { ActionError, guard } from "@/lib/action-guard";

export interface AddBucketData {
  title: string;
  importance: number;
  targetAmount: number;
  imageUrl?: string | null;
}

export async function addBucket(data: AddBucketData) {
  return guard("저장하지 못했어요. 잠시 후 다시 시도해 주세요.", async () => {
    const userId = await getCurrentUserId();
    if (!data.title.trim()) throw new ActionError("제목을 입력해 주세요.");
    const { id } = await prisma.bucketList.create({
      data: {
        userId,
        title: data.title.trim(),
        importance: data.importance,
        targetAmount: data.targetAmount,
        imageUrl: data.imageUrl?.trim() || null,
      },
    });
    revalidatePath("/bucket");
    revalidatePath("/");
    return { id };
  });
}

/** amount > 0 납입, amount < 0 출금. 누적 금액이 0 미만이 되는 요청은 거부한다. */
export async function addBucketFund(id: string, amount: number) {
  return guard("저장하지 못했어요. 잠시 후 다시 시도해 주세요.", async () => {
    if (!Number.isInteger(amount) || amount === 0) throw new ActionError("금액이 올바르지 않아요.");

    const userId = await getCurrentUserId();
    const bucket = await prisma.bucketList.findFirst({
      where: { id, userId },
    });
    if (!bucket) throw new ActionError("목표를 찾을 수 없어요. 새로고침해 주세요.");

    const newAmount = bucket.currentAmount + amount;
    if (newAmount < 0) throw new ActionError("출금액이 현재 누적 금액을 넘어요.");
    const isAchieved = newAmount >= bucket.targetAmount;

    // 읽은 시점의 누적 금액이 그대로일 때만 반영 (동시 요청으로 0 미만이 되는 것을 방지)
    const result = await prisma.bucketList.updateMany({
      where: { id, userId, currentAmount: bucket.currentAmount },
      data: { currentAmount: newAmount, isAchieved },
    });
    if (result.count !== 1) throw new ActionError("금액이 이미 바뀌었어요. 다시 시도해 주세요.");
    revalidatePath("/bucket");
    revalidatePath("/");
  });
}

export async function deleteBucket(id: string) {
  return guard("삭제하지 못했어요. 잠시 후 다시 시도해 주세요.", async () => {
    const userId = await getCurrentUserId();
    await prisma.$transaction(async (tx) => {
      const { count } = await tx.bucketList.deleteMany({ where: { id, userId } });
      if (count === 0) throw new ActionError("목표를 찾을 수 없어요. 새로고침해 주세요.");
      // 예산 항목과 금액은 두고 연결만 끊는다
      const unlink = { where: { bucketId: id }, data: { bucketId: null } };
      await tx.bucketContribution.deleteMany({ where: { bucketId: id } });
      await tx.cashFlow.updateMany(unlink);
      await tx.recurringVersion.updateMany(unlink);
    });
    revalidatePath("/budget");
    revalidatePath("/bucket");
    revalidatePath("/");
  });
}

export interface UpdateBucketData {
  title?: string;
  importance?: number;
  targetAmount?: number;
  currentAmount?: number;
  imageUrl?: string | null;
}

export async function updateBucket(id: string, data: UpdateBucketData) {
  return guard("저장하지 못했어요. 잠시 후 다시 시도해 주세요.", async () => {
    const userId = await getCurrentUserId();
    const existing = await prisma.bucketList.findFirst({ where: { id, userId } });
    if (!existing) throw new ActionError("목표를 찾을 수 없어요. 새로고침해 주세요.");

    const nextTarget =
      data.targetAmount !== undefined ? data.targetAmount : existing.targetAmount;
    const nextCurrent =
      data.currentAmount !== undefined
        ? Math.max(0, data.currentAmount)
        : existing.currentAmount;
    const isAchieved = nextCurrent >= nextTarget;

    await prisma.bucketList.updateMany({
      where: { id, userId },
      data: {
        ...(data.title !== undefined && { title: data.title.trim() }),
        ...(data.importance !== undefined && { importance: data.importance }),
        ...(data.targetAmount !== undefined && { targetAmount: data.targetAmount }),
        ...(data.currentAmount !== undefined && {
          currentAmount: Math.max(0, data.currentAmount),
        }),
        ...(data.imageUrl !== undefined && { imageUrl: data.imageUrl?.trim() || null }),
        isAchieved,
      },
    });
    revalidatePath("/bucket");
    revalidatePath("/");
  });
}

/** YYYY-MM-DD — 달성일 저장 후 완료 처리 */
export async function completeBucket(id: string, completedAtDate: string) {
  return guard("저장하지 못했어요. 잠시 후 다시 시도해 주세요.", async () => {
    const userId = await getCurrentUserId();
    const bucket = await prisma.bucketList.findFirst({ where: { id, userId } });
    if (!bucket) throw new ActionError("목표를 찾을 수 없어요. 새로고침해 주세요.");
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(completedAtDate.trim());
    if (!m) throw new ActionError("날짜 형식이 올바르지 않아요.");
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    const completedAt = new Date(Date.UTC(y, mo - 1, d, 0, 0, 0, 0));
    if (Number.isNaN(completedAt.getTime())) throw new ActionError("날짜가 올바르지 않아요.");

    await prisma.bucketList.updateMany({
      where: { id, userId },
      data: { isCompleted: true, completedAt },
    });
    revalidatePath("/bucket");
    revalidatePath("/");
  });
}

export async function uncompleteBucket(id: string) {
  return guard("저장하지 못했어요. 잠시 후 다시 시도해 주세요.", async () => {
    const userId = await getCurrentUserId();
    const bucket = await prisma.bucketList.findFirst({ where: { id, userId } });
    if (!bucket) throw new ActionError("목표를 찾을 수 없어요. 새로고침해 주세요.");
    await prisma.bucketList.updateMany({
      where: { id, userId },
      data: { isCompleted: false, completedAt: null },
    });
    revalidatePath("/bucket");
    revalidatePath("/");
  });
}
