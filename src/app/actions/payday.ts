"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUserId } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { ActionError, guard } from "@/lib/action-guard";
import { getAccountOptions, ownAccountId } from "@/lib/account-options";
import { getTransferPlan } from "@/lib/payday-transfer";
import { getBudgetRule } from "./settings";

export async function savePaydayAccounts(salaryAccountId: string, livingAccountId: string) {
  return guard("저장하지 못했어요. 잠시 후 다시 시도해 주세요.", async () => {
    const userId = await getCurrentUserId();
    const salary = await ownAccountId(userId, salaryAccountId);
    const living = await ownAccountId(userId, livingAccountId);
    if (!salary || !living) throw new ActionError("급여통장과 생활비 통장을 골라 주세요.");
    const data = { salaryAccountId: salary, livingAccountId: living };
    await prisma.paydaySetting.upsert({ where: { userId }, create: { userId, ...data }, update: data });
    revalidatePath("/asset");
  });
}

/** 이체 완료 체크. 금액은 서버에서 지금 값으로 저장한다. 예산의 집행 체크와는 무관하다 */
export async function setTransferDone(budgetMonth: string, accountId: string, done: boolean) {
  return guard("저장하지 못했어요. 잠시 후 다시 시도해 주세요.", async () => {
    const userId = await getCurrentUserId();
    const key = { userId, budgetMonth, accountId };
    if (!done) {
      await prisma.transferCheck.deleteMany({ where: key });
    } else {
      const ids = (await getAccountOptions(userId)).map((a) => a.id);
      const plan = await getTransferPlan(userId, budgetMonth, await getBudgetRule(), ids);
      const line = plan && [...plan.others, ...(plan.living ? [plan.living] : [])].find((l) => l.accountId === accountId);
      if (!line) throw new ActionError("보낼 금액이 바뀌었어요. 새로고침해 주세요.");
      await prisma.transferCheck.upsert({
        where: { userId_budgetMonth_accountId: key },
        create: { ...key, amount: line.amount },
        update: { amount: line.amount },
      });
    }
    revalidatePath("/asset");
  });
}
