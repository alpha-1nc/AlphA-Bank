/** 통장 선택 목록. 서버 전용 */
import { ActionError } from "@/lib/action-guard";
import { ACCOUNT_TYPES, type AccountType } from "@/lib/asset-constants";
import { prisma } from "@/lib/prisma";

export interface AccountOption {
  id: string;
  name: string;
  type: string;
  bankName: string | null;
}

/** 계좌 관리 화면과 같은 순서 */
export async function getAccountOptions(userId: string): Promise<AccountOption[]> {
  const list = await prisma.account.findMany({
    where: { userId },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    select: { id: true, name: true, type: true, bankName: true },
  });
  const rank = (t: string) => ACCOUNT_TYPES.indexOf(t as AccountType);
  return list.sort((a, b) => rank(a.type) - rank(b.type));
}

/** 빈 값이면 null(미지정), 내 계좌가 아니면 실패 */
export async function ownAccountId(userId: string, accountId: string | null | undefined): Promise<string | null> {
  if (!accountId) return null;
  if (!(await prisma.account.count({ where: { id: accountId, userId } }))) {
    throw new ActionError("계좌를 찾을 수 없어요. 새로고침해 주세요.");
  }
  return accountId;
}
