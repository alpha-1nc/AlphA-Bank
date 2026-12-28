"use client";

import { useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Check, ChevronLeft, ChevronRight } from "lucide-react";
import { AccountList, AccountLogo } from "@/components/AccountPicker";
import CashFlowIcon from "@/app/budget/CashFlowIcon";
import { BottomSheet, IconButton, ListRow, TextButton, useToast } from "@/components/ui";
import { CircleCheck } from "@/components/CircleCheck";
import { assignAccounts } from "@/app/actions/budget";
import { savePaydayAccounts, setTransferDone } from "@/app/actions/payday";
import type { AccountOption } from "@/lib/account-options";
import { formatWon } from "@/lib/format-money";
import { isTransferChecked, isTransferComplete, transferChange, type TransferItem, type TransferLine, type TransferPlan } from "@/lib/payday-transfer";
import { runAction } from "@/lib/run-action";
import { cn } from "@/lib/utils";

interface Props {
  month: string;
  /** 고를 수 있는 예산 월 (오름차순) */
  months: string[];
  monthName: string;
  period: string;
  accounts: AccountOption[];
  salaryAccountId: string | null;
  livingAccountId: string | null;
  plan: TransferPlan | null;
}

const md = (key: string) => `${Number(key.slice(5, 7))}.${Number(key.slice(8))}`;

/** 한 줄 요약: 왼쪽 이름·설명, 오른쪽 금액 */
function Line({
  account,
  top,
  bottom,
  value,
  onClick,
  check,
  last,
}: {
  account?: AccountOption;
  top: string;
  bottom?: ReactNode;
  value: string;
  onClick?: () => void;
  check?: ReactNode;
  last?: boolean;
}) {
  return (
    <ListRow
      withTouchEffect={!!onClick}
      border={last ? "none" : "indented"}
      verticalPadding="medium"
      onClick={onClick}
      left={account ? <AccountLogo account={account} /> : undefined}
      contents={
        <div className="flex min-w-0 items-center gap-3">
          <ListRow.Texts type={bottom ? "2RowTypeA" : "1RowTypeA"} className="min-w-0 flex-1" top={top} bottom={bottom} />
          <span className="t5 numeric shrink-0 font-bold text-foreground">{value}</span>
        </div>
      }
      right={check}
    />
  );
}

export default function PaydayTransfer(props: Props) {
  const { month, accounts, salaryAccountId, livingAccountId, plan } = props;
  const router = useRouter();
  const { openToast } = useToast();
  const [pending, startTransition] = useTransition();
  const [settingOpen, setSettingOpen] = useState(false);
  const [detail, setDetail] = useState<{ title: string; items: TransferItem[] } | null>(null);
  const [assigning, setAssigning] = useState(false);
  /** 이 화면에서 방금 마지막 체크를 했을 수 있는 달. 다시 들어오면 비어 있어 등장 효과가 없다 */
  const [justChecked, setJustChecked] = useState<string | null>(null);
  const configured = !!salaryAccountId && !!livingAccountId;
  const complete = !!plan && isTransferComplete(plan);
  const find = (id: string | null) => accounts.find((a) => a.id === id);

  function toggle(line: TransferLine, done: boolean) {
    setJustChecked(done && !complete ? month : null);
    startTransition(async () => {
      if (!(await runAction(openToast, () => setTransferDone(month, line.accountId, done)))) setJustChecked(null);
    });
  }

  function goTo(target: string) {
    setJustChecked(null);
    startTransition(() => router.replace(`/asset?month=${target}`, { scroll: false }));
  }

  const showStays = !!plan && plan.stays.amount > 0;
  const hasUnassigned = !!plan && plan.unassigned.items.length > 0;
  const livingIsLast = !showStays && !hasUnassigned;
  const hasSalary = plan?.salary != null;
  const monthIndex = props.months.indexOf(month);

  function transferRow(line: TransferLine, label: string | null) {
    const count = line.items.length;
    // 월급이 없는 달의 생활비 통장은 다른 통장처럼 항목 합계만 보인다
    const summary = label && hasSalary
      ? `나머지 전부${count > 0 ? ` · ${count}개 항목 포함` : ""}`
      : `${count}개 항목`;
    const account = find(line.accountId);
    const change = transferChange(line);
    const done = isTransferChecked(line);
    const name = account?.name ?? "계좌";
    return (
      <Line
        key={line.accountId}
        account={account}
        top={label ? `${label} · ${name}` : name}
        bottom={change ? <span className="text-negative">{change}</span> : done ? "이체 완료" : summary}
        last={!!label && livingIsLast}
        value={formatWon(line.amount)}
        onClick={() => setDetail({ title: name, items: line.items })}
        check={
          <CircleCheck
            checked={done}
            disabled={pending}
            onCheckedChange={(checked) => toggle(line, checked)}
            aria-label={`이체 완료: ${name}`}
          />
        }
      />
    );
  }

  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <h2 className="t4 font-bold text-foreground">월급날 이체</h2>
        {configured && (
          <TextButton
            size="small"
            variant="clear"
            className="shrink-0 text-primary"
            onClick={() => {
              setJustChecked(null);
              setSettingOpen(true);
            }}
          >
            통장 설정
          </TextButton>
        )}
      </div>

      <div className="overflow-hidden rounded-card bg-card">
        <div className="flex flex-col items-center px-4 pb-1 pt-3">
          <div className="flex items-center gap-2">
            <IconButton
              aria-label="이전 달"
              icon={ChevronLeft}
              variant="clear"
              iconSize={20}
              disabled={pending || monthIndex <= 0}
              onClick={() => goTo(props.months[monthIndex - 1])}
            />
            <p className="t6 numeric min-w-[72px] text-center font-bold text-foreground" aria-live="polite">
              {props.monthName}
            </p>
            <IconButton
              aria-label="다음 달"
              icon={ChevronRight}
              variant="clear"
              iconSize={20}
              disabled={pending || monthIndex >= props.months.length - 1}
              onClick={() => goTo(props.months[monthIndex + 1])}
            />
          </div>
          <p className="t7 numeric text-fg-tertiary">{props.period}</p>
        </div>

        {!configured ? (
          <div className="flex flex-col items-center gap-3 px-4 py-6 text-center">
            <p className="t7 text-fg-tertiary">급여통장과 생활비 통장을 고르면 보낼 금액을 알려드려요.</p>
            <TextButton size="medium" variant="clear" className="text-primary" onClick={() => setSettingOpen(true)}>
              통장 고르기
            </TextButton>
          </div>
        ) : !plan ? null : (
          <div>
            {plan.salary !== null && (
              <Line
                top="월급"
                bottom={
                  plan.salaryParts
                    ? `월급 ${formatWon(plan.salaryParts.salary)} + 수당 ${formatWon(plan.salaryParts.allowance)}`
                    : undefined
                }
                value={formatWon(plan.salary)}
              />
            )}
            {plan.others.map((l) => transferRow(l, null))}
            {plan.living &&
              (plan.remainder !== null && plan.remainder < 0 ? (
                <Line
                  last={livingIsLast}
                  account={find(plan.living.accountId)}
                  top={`생활비 · ${find(plan.living.accountId)?.name ?? "계좌"}`}
                  bottom={
                    <span className="text-negative">
                      {[`월급보다 ${formatWon(-plan.remainder)} 많아요`, transferChange(plan.living)]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  }
                  value=""
                  onClick={() =>
                    setDetail({ title: find(plan.living!.accountId)?.name ?? "생활비 통장", items: plan.living!.items })
                  }
                />
              ) : (
                transferRow(plan.living, "생활비")
              ))}
            {showStays && (
              <Line
                account={find(salaryAccountId)}
                top="급여통장에 남길 돈"
                bottom={find(salaryAccountId)?.name}
                value={formatWon(plan.stays.amount)}
                onClick={() => setDetail({ title: "급여통장에 남길 돈", items: plan.stays.items })}
                last={!!plan.living && !hasUnassigned}
              />
            )}
            {!plan.living && plan.remainder !== null && (
              <Line
                top="남는 금액"
                bottom={
                  plan.remainder < 0 ? (
                    <span className="text-negative">월급보다 {formatWon(-plan.remainder)} 많아요</span>
                  ) : undefined
                }
                value={plan.remainder < 0 ? "" : formatWon(plan.remainder)}
                last={plan.unassigned.items.length === 0}
              />
            )}
            {plan.unassigned.items.length > 0 && (
              <Line
                top={`통장 미지정 ${plan.unassigned.items.length}개`}
                bottom="눌러서 통장 정하기"
                value={formatWon(plan.unassigned.amount)}
                onClick={() => {
                  setJustChecked(null);
                  setAssigning(true);
                }}
                last
              />
            )}
            {plan.salary === null && (
              <p className="st12 px-4 py-3 text-center text-fg-tertiary">월급 항목이 없어 생활비 금액은 계산하지 않았어요</p>
            )}
            {complete && (
              <div
                role="status"
                className={cn("flex flex-col items-center gap-2 px-4 py-5 text-center", justChecked === month && "done-enter")}
              >
                <span className="flex h-10 w-10 items-center justify-center rounded-full bg-primary text-white">
                  <Check className="h-6 w-6" strokeWidth={3} aria-hidden />
                </span>
                <p className="t6 font-bold text-foreground">{Number(month.slice(5))}월 이체를 모두 끝냈어요</p>
              </div>
            )}
          </div>
        )}
      </div>

      {settingOpen && (
        <SettingSheet
          accounts={accounts}
          salaryAccountId={salaryAccountId}
          livingAccountId={livingAccountId}
          onClose={() => setSettingOpen(false)}
        />
      )}

      <BottomSheet
        open={!!detail}
        onClose={() => setDetail(null)}
        header={<BottomSheet.Header>{detail?.title ?? ""}</BottomSheet.Header>}
      >
        {detail && detail.items.length === 0 ? (
          <p className="t6 py-6 text-center text-fg-tertiary">연결된 항목이 없어요.</p>
        ) : (
          <div className="-mx-6">
            {detail?.items.map((item) => (
              <ListRow
                key={item.id}
                border="none"
                verticalPadding="medium"
                left={<CashFlowIcon stored={item.emoji} title={item.title} type={item.type} />}
                contents={
                  <div className="flex min-w-0 items-center gap-3">
                    <ListRow.Texts
                      type={item.billingDate ? "2RowTypeA" : "1RowTypeA"}
                      className="min-w-0 flex-1"
                      top={item.title}
                      bottom={item.billingDate ? `${md(item.billingDate)} 결제` : undefined}
                    />
                    <span className="t5 numeric shrink-0 text-foreground">{formatWon(item.amount)}</span>
                  </div>
                }
              />
            ))}
          </div>
        )}
      </BottomSheet>

      {assigning && plan && (
        <AssignSheet accounts={accounts} items={plan.unassigned.items} onClose={() => setAssigning(false)} />
      )}
    </section>
  );
}

/** 급여통장·생활비 통장 고르기 */
function SettingSheet({
  accounts,
  salaryAccountId,
  livingAccountId,
  onClose,
}: {
  accounts: AccountOption[];
  salaryAccountId: string | null;
  livingAccountId: string | null;
  onClose: () => void;
}) {
  const [picked, setPicked] = useState({ salary: salaryAccountId, living: livingAccountId });
  const [step, setStep] = useState<"form" | "salary" | "living">("form");
  const [pending, startTransition] = useTransition();
  const { openToast } = useToast();
  const LABELS = { salary: "급여통장", living: "생활비 통장" } as const;

  function save() {
    startTransition(async () => {
      const ok = await runAction(openToast, () => savePaydayAccounts(picked.salary!, picked.living!), "저장했어요");
      if (ok) onClose();
    });
  }

  return (
    <BottomSheet
      open
      onClose={onClose}
      header={
        step === "form" ? (
          <BottomSheet.Header>통장 설정</BottomSheet.Header>
        ) : (
          <div className="flex items-center gap-1">
            <IconButton aria-label="뒤로가기" icon={ChevronLeft} variant="clear" iconSize={24} onClick={() => setStep("form")} />
            <BottomSheet.Header>{LABELS[step]}</BottomSheet.Header>
          </div>
        )
      }
      cta={
        step === "form" ? (
          <BottomSheet.CTA loading={pending} disabled={!picked.salary || !picked.living} onClick={save}>
            저장
          </BottomSheet.CTA>
        ) : undefined
      }
    >
      {step === "form" ? (
        <div className="flex flex-col gap-4 pb-1 pt-2">
          {(["salary", "living"] as const).map((key) => (
            <ListRow
              key={key}
              withTouchEffect
              withArrow
              border="none"
              horizontalPadding="small"
              className="rounded-control bg-divider"
              onClick={() => setStep(key)}
              contents={<span className="t5 font-medium text-fg-tertiary">{LABELS[key]}</span>}
              right={
                <span className="t5 font-medium text-foreground">
                  {accounts.find((a) => a.id === picked[key])?.name ?? "선택"}
                </span>
              }
            />
          ))}
        </div>
      ) : (
        <AccountList
          accounts={accounts}
          value={picked[step]}
          allowNone={false}
          onSelect={(id) => {
            setPicked((prev) => ({ ...prev, [step]: id }));
            setStep("form");
          }}
        />
      )}
    </BottomSheet>
  );
}

/** 통장 미지정 항목에 통장을 한 번에 정한다 */
function AssignSheet({
  accounts,
  items,
  onClose,
}: {
  accounts: AccountOption[];
  items: TransferItem[];
  onClose: () => void;
}) {
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [target, setTarget] = useState<TransferItem | null>(null);
  const [pending, startTransition] = useTransition();
  const { openToast } = useToast();
  const list = Object.entries(picked).map(([id, accountId]) => ({ id, accountId }));

  function save() {
    startTransition(async () => {
      if (await runAction(openToast, () => assignAccounts(list), "저장했어요")) onClose();
    });
  }

  return (
    <BottomSheet
      open
      onClose={onClose}
      header={
        target ? (
          <div className="flex items-center gap-1">
            <IconButton aria-label="뒤로가기" icon={ChevronLeft} variant="clear" iconSize={24} onClick={() => setTarget(null)} />
            <BottomSheet.Header>{target.title}</BottomSheet.Header>
          </div>
        ) : (
          <BottomSheet.Header>통장 정하기</BottomSheet.Header>
        )
      }
      cta={
        target ? undefined : (
          <BottomSheet.CTA loading={pending} disabled={list.length === 0} onClick={save}>
            저장
          </BottomSheet.CTA>
        )
      }
    >
      {target ? (
        <AccountList
          accounts={accounts}
          value={picked[target.id] ?? null}
          onSelect={(id) => {
            setPicked((prev) => {
              const next = { ...prev };
              if (id) next[target.id] = id;
              else delete next[target.id];
              return next;
            });
            setTarget(null);
          }}
        />
      ) : (
        <div className="-mx-6">
          {items.map((item) => (
            <ListRow
              key={item.id}
              withTouchEffect
              withArrow
              border="none"
              verticalPadding="medium"
              onClick={() => setTarget(item)}
              left={<CashFlowIcon stored={item.emoji} title={item.title} type={item.type} />}
              contents={<ListRow.Texts type="2RowTypeA" top={item.title} bottom={formatWon(item.amount)} />}
              right={
                <span className={picked[item.id] ? "t6 text-foreground" : "t6 text-fg-tertiary"}>
                  {accounts.find((a) => a.id === picked[item.id])?.name ?? "선택"}
                </span>
              }
            />
          ))}
        </div>
      )}
    </BottomSheet>
  );
}
