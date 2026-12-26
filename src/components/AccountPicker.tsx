"use client";

import { Check, Landmark } from "lucide-react";
import BankLogo from "@/components/BankLogo";
import { ListRow } from "@/components/ui";
import type { AccountOption } from "@/lib/account-options";
import { getBankLogoPath } from "@/lib/bank-constants";

export function AccountLogo({ account }: { account?: AccountOption }) {
  const logo = getBankLogoPath(account?.bankName ?? null);
  return logo ? (
    <BankLogo src={logo} size="medium" />
  ) : (
    <span className="flex h-9 w-9 items-center justify-center rounded-[10px] bg-divider">
      <Landmark className="h-5 w-5 text-fg-tertiary" aria-hidden />
    </span>
  );
}

/** 시트 안에서 통장 선택 step 을 여는 줄 */
export function AccountField({
  accounts,
  value,
  onClick,
}: {
  accounts: AccountOption[];
  value: string | null;
  onClick: () => void;
}) {
  const picked = accounts.find((a) => a.id === value);
  return (
    <ListRow
      withTouchEffect
      withArrow
      border="none"
      horizontalPadding="small"
      className="rounded-control bg-divider"
      onClick={onClick}
      contents={<span className="t5 font-medium text-fg-tertiary">월급날 보내둘 통장</span>}
      right={
        <span className="t5 font-medium text-foreground">{picked ? picked.name : "선택 안 함"}</span>
      }
    />
  );
}

/** 통장 목록. 시트 본문에서 쓴다 */
export function AccountList({
  accounts,
  value,
  onSelect,
  allowNone = true,
}: {
  accounts: AccountOption[];
  value: string | null;
  onSelect: (id: string | null) => void;
  allowNone?: boolean;
}) {
  return (
    <div className="-mx-6 flex flex-col">
      {allowNone && (
        <ListRow
          withTouchEffect
          border="none"
          verticalPadding="medium"
          contents={<ListRow.Texts type="1RowTypeA" top="선택 안 함" />}
          right={value === null ? <Check className="h-5 w-5 text-primary" aria-hidden /> : undefined}
          onClick={() => onSelect(null)}
        />
      )}
      {accounts.length === 0 && (
        <p className="t6 px-6 py-6 text-center text-fg-tertiary">계좌 관리에서 계좌를 먼저 추가해 주세요.</p>
      )}
      {accounts.map((a) => (
        <ListRow
          key={a.id}
          withTouchEffect
          border="none"
          verticalPadding="medium"
          left={<AccountLogo account={a} />}
          contents={<ListRow.Texts type="2RowTypeA" top={a.name} bottom={[a.type, a.bankName].filter(Boolean).join(" · ")} />}
          right={a.id === value ? <Check className="h-5 w-5 text-primary" aria-hidden /> : undefined}
          onClick={() => onSelect(a.id)}
        />
      ))}
    </div>
  );
}
