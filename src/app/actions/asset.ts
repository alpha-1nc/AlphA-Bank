"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { getCurrentUserId } from "@/lib/auth";
import { type AccountType } from "@/lib/asset-constants";
import { ActionError, guard } from "@/lib/action-guard";

export interface AddAccountData {
  name: string;
  type: AccountType;
  bankName: string;
  accountNumber: string;
  description: string;
}

function accountData(data: AddAccountData) {
  const name = data.name.trim();
  if (!name) throw new ActionError("계좌명을 입력해 주세요.");
  return {
    name,
    type: data.type,
    bankName: data.bankName.trim() || null,
    accountNumber: data.accountNumber.trim() || null,
    description: data.description.trim() || null,
  };
}

/** 새 계좌는 같은 종류의 맨 아래에 둔다 */
export async function addAccount(data: AddAccountData) {
  return guard("저장하지 못했어요. 잠시 후 다시 시도해 주세요.", async () => {
    const userId = await getCurrentUserId();
    const fields = accountData(data);
    const last = await prisma.account.aggregate({ where: { userId, type: fields.type }, _max: { sortOrder: true } });
    const { id } = await prisma.account.create({
      data: { userId, ...fields, sortOrder: (last._max.sortOrder ?? -1) + 1 },
    });
    revalidatePath("/asset");
    revalidatePath("/");
    return { id };
  });
}

export async function updateAccount(id: string, data: AddAccountData) {
  return guard("저장하지 못했어요. 잠시 후 다시 시도해 주세요.", async () => {
    const userId = await getCurrentUserId();
    const fields = accountData(data);
    const account = await prisma.account.findFirst({ where: { id, userId } });
    if (!account) throw new ActionError("계좌를 찾을 수 없어요. 새로고침해 주세요.");
    // 종류를 바꾸면 새 종류의 맨 아래로 보낸다
    let sortOrder = account.sortOrder;
    if (account.type !== fields.type) {
      const last = await prisma.account.aggregate({ where: { userId, type: fields.type }, _max: { sortOrder: true } });
      sortOrder = (last._max.sortOrder ?? -1) + 1;
    }
    await prisma.account.update({ where: { id }, data: { ...fields, sortOrder } });
    revalidatePath("/asset");
    revalidatePath("/");
  });
}

export async function deleteAccount(id: string) {
  return guard("삭제하지 못했어요. 잠시 후 다시 시도해 주세요.", async () => {
    const userId = await getCurrentUserId();
    if (!(await prisma.account.count({ where: { id, userId } }))) {
      throw new ActionError("계좌를 찾을 수 없어요. 새로고침해 주세요.");
    }
    // 연결된 항목은 통장 미지정이 된다
    const unlink = { where: { accountId: id }, data: { accountId: null } };
    await prisma.$transaction([
      prisma.cashFlow.updateMany(unlink),
      prisma.subscription.updateMany(unlink),
      prisma.recurringVersion.updateMany(unlink),
      prisma.paydaySetting.updateMany({ where: { salaryAccountId: id }, data: { salaryAccountId: null } }),
      prisma.paydaySetting.updateMany({ where: { livingAccountId: id }, data: { livingAccountId: null } }),
      prisma.transferCheck.deleteMany({ where: { accountId: id } }),
      prisma.account.delete({ where: { id } }),
    ]);
    revalidatePath("/asset");
    revalidatePath("/");
  });
}

/**
 * 한 섹션(계좌 종류)의 표시 순서를 저장합니다. 배열 순서가 곧 화면 순서입니다.
 * 하나라도 현재 사용자 소유가 아니거나 중복이면 아무것도 바꾸지 않고 false 를 돌려줍니다.
 */
export async function reorderAccounts(ids: string[]): Promise<boolean> {
  const userId = await getCurrentUserId();
  if (ids.length === 0 || new Set(ids).size !== ids.length) return false;
  const owned = await prisma.account.count({ where: { id: { in: ids }, userId } });
  if (owned !== ids.length) return false;

  await prisma.$transaction(
    ids.map((id, index) => prisma.account.updateMany({ where: { id, userId }, data: { sortOrder: index } })),
  );
  revalidatePath("/asset");
  return true;
}
