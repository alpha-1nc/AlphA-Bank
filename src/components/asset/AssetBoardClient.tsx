"use client";

import { useEffect, useState, useTransition, type ReactNode } from "react";
import { Reorder, useDragControls } from "motion/react";
import {
  Landmark,
  Banknote,
  PiggyBank,
  TrendingUp,
  ShieldCheck,
  Vault,
  Copy,
  ChevronLeft,
  ChevronRight,
  GripVertical,
} from "lucide-react";
import {
  Badge,
  BottomSheet,
  Button,
  IconButton,
  ListRow,
  SegmentedControl,
  TextButton,
  TextField,
  Top,
  useDialog,
  useToast,
} from "@/components/ui";
import { useKeyboardOffset } from "@/components/ui/tds-bottom-sheet";
import { addAccount, updateAccount, deleteAccount, reorderAccounts } from "@/app/actions/asset";
import { ACCOUNT_TYPES, type AccountType } from "@/lib/asset-constants";
import { getBanksByType, getBankLogoPath } from "@/lib/bank-constants";
import BankLogo from "@/components/BankLogo";
import EmptyState from "@/components/EmptyState";
import { runAction } from "@/lib/run-action";
import { shineNewItems } from "@/components/shine-new-items";
import { DELETE_CONFIRM_BUTTONS } from "@/components/delete-confirm";

// ─── Types ───────────────────────────────────────────────────────────────────

interface Account {
  id: string;
  name: string;
  type: string;
  bankName: string | null;
  accountNumber: string | null;
  description: string | null;
}

interface GroupedAccounts {
  [type: string]: Account[];
}

interface Props {
  grouped: GroupedAccounts;
  /** 계좌 목록 위에 놓을 영역 */
  top?: ReactNode;
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

/** 분류별 아이콘 — 색 구분 없음(모두 fg-tertiary). 분류 구분은 제목 텍스트가 한다 */
const TYPE_ICONS: Record<string, React.ElementType> = {
  입출금: Banknote,
  목적자금: Vault,
  저축: PiggyBank,
  증권: TrendingUp,
  연금: ShieldCheck,
};

function getTypeIcon(type: string): React.ElementType {
  return TYPE_ICONS[type] ?? Landmark;
}

// ─── Account Form Sheet (추가 / 수정 공용) ────────────────────────────────────

/** 계좌 시트의 입력칸: 모바일은 44px 로 낮춘다. 입력 영역은 칸 높이 전체 */
const FIELD =
  "min-w-0 [&>div:first-child]:h-5 [&>div:last-child]:min-h-11 [&_input]:self-stretch md:[&>div:first-child]:h-[22px] md:[&>div:last-child]:min-h-[52px]";

function AccountFormSheet({
  account,
  open,
  onClose,
}: {
  /** 있으면 수정, 없으면 추가 */
  account?: Account;
  open: boolean;
  onClose: () => void;
}) {
  const isEdit = !!account;
  const [pending, startTransition] = useTransition();
  const [name, setName] = useState(account?.name ?? "");
  const [type, setType] = useState<AccountType>((account?.type as AccountType) ?? "입출금");
  const [bankName, setBankName] = useState(account?.bankName ?? "");
  const [accountNumber, setAccountNumber] = useState(account?.accountNumber ?? "");
  const [description, setDescription] = useState(account?.description ?? "");

  const { openToast } = useToast();
  const { openConfirm } = useDialog();
  const [deleting, startDelete] = useTransition();
  const bankOptions = getBanksByType(type);
  const [step, setStep] = useState<"form" | "bank">("form");
  const keyboard = useKeyboardOffset(open);

  function resetToInitial() {
    setStep("form");
    setName(account?.name ?? "");
    setType((account?.type as AccountType) ?? "입출금");
    setBankName(account?.bankName ?? "");
    setAccountNumber(account?.accountNumber ?? "");
    setDescription(account?.description ?? "");
  }

  function handleClose() {
    onClose();
    resetToInitial();
  }

  function handleTypeChange(v: string) {
    setType(v as AccountType);
    setBankName("");
  }

  function handleSubmit() {
    if (!name.trim() || !bankName.trim()) return;

    startTransition(async () => {
      const data = { name, type, bankName, accountNumber, description };
      let addedId: string | null = null;
      const ok = await runAction<unknown>(
        openToast,
        async () => {
          if (account) return updateAccount(account.id, data);
          const result = await addAccount(data);
          if (result.success) addedId = result.data.id;
          return result;
        },
        "저장했어요",
      );
      if (!ok) return;
      if (addedId) shineNewItems([addedId]);
      if (!account) resetToInitial();
      onClose();
    });
  }

  async function handleDelete() {
    if (!account) return;
    const ok = await openConfirm({ title: "이 계좌를 삭제할까요?", ...DELETE_CONFIRM_BUTTONS });
    if (!ok) return;
    startDelete(async () => {
      if (await runAction(openToast, () => deleteAccount(account.id), "삭제했어요")) onClose();
    });
  }

  return (
    <BottomSheet
      open={open}
      onClose={handleClose}
      hasTextField
      // 키보드가 올라오면 남은 높이 안에서 스크롤되게 줄인다. 스크롤바는 보이지 않는다
      maxHeight={keyboard > 0 ? window.innerHeight - 64 - keyboard : undefined}
      className="[&_*::-webkit-scrollbar]:hidden [&_*]:[scrollbar-width:none]"
      ctaContentGap={8}
      header={
        step === "bank" ? (
          <div className="flex items-center gap-1">
            <IconButton aria-label="뒤로가기" icon={ChevronLeft} variant="clear" iconSize={24} onClick={() => setStep("form")} />
            <BottomSheet.Header>은행 선택</BottomSheet.Header>
          </div>
        ) : (
          <BottomSheet.Header>{isEdit ? "계좌 수정" : "계좌 추가"}</BottomSheet.Header>
        )
      }
      cta={
        step === "form" ? (
          <div className="flex flex-col gap-1">
            <BottomSheet.CTA loading={pending} disabled={!name.trim() || !bankName.trim()} onClick={handleSubmit}>
              저장
            </BottomSheet.CTA>
            {isEdit && (
              <TextButton
                size="small"
                variant="clear"
                className="min-h-11 w-full justify-center"
                disabled={deleting}
                style={{ color: "var(--tk-negative)" }}
                onClick={handleDelete}
              >
                계좌 삭제
              </TextButton>
            )}
          </div>
        ) : undefined
      }
    >
      {step === "bank" ? (
        <div className="-mx-6 flex flex-col">
          {bankOptions.map((b) => (
            <ListRow
              key={b.value}
              withTouchEffect
              border="none"
              verticalPadding="medium"
              left={<BankLogo src={`/bank_logos/${b.logoFile}`} size="small" />}
              contents={<ListRow.Texts type="1RowTypeA" top={b.displayName} />}
              onClick={() => {
                setBankName(b.value);
                setStep("form");
              }}
            />
          ))}
        </div>
      ) : (
      <div className="grid grid-cols-1 gap-2 pb-px pt-1 md:grid-cols-2 md:gap-x-3 md:gap-y-4">
        <SegmentedControl
          size="large"
          alignment="fixed"
          value={type}
          onChange={handleTypeChange}
          aria-label="분류"
          // 보이는 모양은 그대로 두고 누르는 영역만 트랙 높이(44px)까지 넓힌다
          className="md:col-span-2 [&_button]:after:absolute [&_button]:after:inset-x-0 [&_button]:after:-inset-y-[3px]"
        >
          {ACCOUNT_TYPES.map((t) => (
            <SegmentedControl.Item key={t} value={t}>
              {t}
            </SegmentedControl.Item>
          ))}
        </SegmentedControl>
        <TextField
          variant="box"
          label="계좌명"
          labelOption="sustain"
          className={FIELD}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <TextField.Button
          variant="box"
          label="은행명"
          labelOption="sustain"
          // 화살표를 포함한 칸 전체를 누를 수 있게 한다
          className={`${FIELD} [&>div:last-child]:relative [&_button]:after:absolute [&_button]:after:inset-0`}
          value={bankName}
          placeholder="선택"
          aria-label={`은행명: ${bankName || "선택"}`}
          right={<ChevronRight className="h-5 w-5 text-fg-tertiary" aria-hidden />}
          onClick={() => setStep("bank")}
        />
        <TextField
          variant="box"
          label="계좌번호"
          labelOption="sustain"
          className={FIELD}
          value={accountNumber}
          onChange={(e) => setAccountNumber(e.target.value)}
        />
        <TextField
          variant="box"
          label="용도 설명"
          labelOption="sustain"
          className={FIELD}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </div>
      )}
    </BottomSheet>
  );
}

// ─── Account Row ──────────────────────────────────────────────────────────────

function accountLeft(account: Account) {
  const Icon = getTypeIcon(account.type);
  const logoPath = getBankLogoPath(account.bankName);
  return logoPath ? (
    <BankLogo src={logoPath} size="medium" />
  ) : (
    <span className="flex h-9 w-9 items-center justify-center rounded-[10px] bg-divider">
      <Icon className="h-5 w-5 text-fg-tertiary" aria-hidden />
    </span>
  );
}

function accountContents(account: Account) {
  const bankLine = [account.bankName, account.accountNumber].filter(Boolean).join(" · ");
  return account.description ? (
    <ListRow.Texts type="3RowTypeA" top={account.description} middle={account.name} bottom={bankLine} />
  ) : (
    <ListRow.Texts type="2RowTypeA" top={account.name} bottom={bankLine} />
  );
}

/** 편집 모드 행 — 핸들을 잡았을 때만 드래그, 핸들에서 ↑/↓ 키로도 이동 */
function ReorderableAccountRow({
  account,
  last,
  onMove,
}: {
  account: Account;
  last: boolean;
  onMove: (direction: -1 | 1) => void;
}) {
  const controls = useDragControls();

  return (
    <Reorder.Item
      as="div"
      value={account}
      dragListener={false}
      dragControls={controls}
      whileDrag={{ scale: 1.02 }}
      className="relative bg-card"
    >
      <ListRow
        border={last ? "none" : "indented"}
        verticalPadding="medium"
        left={accountLeft(account)}
        contents={accountContents(account)}
        right={
          <button
            type="button"
            aria-label="순서 변경 핸들"
            aria-description={`${account.name} 순서 변경. 위/아래 방향키로도 이동할 수 있어요`}
            className="flex h-9 w-9 cursor-grab items-center justify-center text-fg-tertiary active:cursor-grabbing"
            style={{ touchAction: "none" }}
            onPointerDown={(e) => controls.start(e)}
            onKeyDown={(e) => {
              if (e.key === "ArrowUp") {
                e.preventDefault();
                onMove(-1);
              } else if (e.key === "ArrowDown") {
                e.preventDefault();
                onMove(1);
              }
            }}
          >
            <GripVertical className="h-5 w-5" aria-hidden />
          </button>
        }
      />
    </Reorder.Item>
  );
}

function AccountRow({ account, last }: { account: Account; last: boolean }) {
  const [editing, setEditing] = useState(false);
  const { openToast } = useToast();

  async function handleCopy() {
    if (!account.accountNumber) return;
    try {
      await navigator.clipboard.writeText(account.accountNumber.replace(/\D/g, ""));
      openToast("계좌번호를 복사했어요", { type: "bottom" });
    } catch {
      /* 클립보드 접근이 막힌 환경에서는 무시 */
    }
  }

  return (
    <>
      <div data-item-id={account.id}>
        <ListRow
          withTouchEffect
          border={last ? "none" : "indented"}
          verticalPadding="medium"
          onClick={() => setEditing(true)}
          left={accountLeft(account)}
          contents={accountContents(account)}
          right={
            account.accountNumber ? (
              // 복사 버튼의 클릭·키 입력이 줄(수정 시트 열기)로 번지지 않게 한다
              <span className="flex" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                <IconButton aria-label="계좌번호 복사" icon={Copy} variant="clear" iconSize={20} onClick={handleCopy} />
              </span>
            ) : undefined
          }
        />
      </div>
      <AccountFormSheet account={account} open={editing} onClose={() => setEditing(false)} />
    </>
  );
}

// ─── Column ───────────────────────────────────────────────────────────────────

function BoardColumn({
  type,
  accounts,
  editing,
  onReorder,
}: {
  type: string;
  accounts: Account[];
  editing: boolean;
  onReorder: (type: string, next: Account[]) => void;
}) {
  const Icon = getTypeIcon(type);

  return (
    <div className="flex flex-col gap-3">
      {/* Column header */}
      <div className="flex items-center gap-2">
        <Icon className="h-5 w-5 shrink-0 text-fg-tertiary" />
        <span className="t5 font-bold text-foreground">{type}</span>
        <span className="t7 numeric text-fg-tertiary">
          {accounts.length}
        </span>
      </div>

      {accounts.length === 0 ? (
        <div className="rounded-card bg-card px-4 py-6 text-center">
          <p className="t7 text-fg-tertiary">등록된 계좌가 없습니다</p>
        </div>
      ) : editing ? (
        <Reorder.Group
          as="div"
          axis="y"
          values={accounts}
          onReorder={(next) => onReorder(type, next)}
          className="rounded-card bg-card"
        >
          {accounts.map((acc, i) => (
            <ReorderableAccountRow
              key={acc.id}
              account={acc}
              last={i === accounts.length - 1}
              onMove={(dir) => {
                const to = i + dir;
                if (to < 0 || to >= accounts.length) return;
                const next = [...accounts];
                [next[i], next[to]] = [next[to], next[i]];
                onReorder(type, next);
              }}
            />
          ))}
        </Reorder.Group>
      ) : (
        <div className="overflow-hidden rounded-card bg-card">
          {accounts.map((acc, i) => (
            <AccountRow key={acc.id} account={acc} last={i === accounts.length - 1} />
          ))}
        </div>
      )}
    </div>
  );
}

// ─── Main Export ──────────────────────────────────────────────────────────────

export default function AssetBoardClient({ grouped, top }: Props) {
  const allTypes = Array.from(ACCOUNT_TYPES);
  const totalAccounts = allTypes.reduce((sum, t) => sum + (grouped[t]?.length ?? 0), 0);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState(false);
  const [saving, startSaving] = useTransition();
  const { openToast } = useToast();
  /** 편집 중(또는 저장 직후 서버 갱신 전)에 보여줄 작업용 순서 */
  const [draft, setDraft] = useState<GroupedAccounts | null>(null);

  // 서버에서 새 목록이 내려오면 작업용 순서를 버리고 서버 값을 쓴다
  useEffect(() => {
    if (!editing) setDraft(null);
  }, [grouped, editing]);

  const view = draft ?? grouped;
  const empty = totalAccounts === 0;
  const addButton = (
    <Button size="medium" color="primary" variant="fill" disabled={editing} onClick={() => setAdding(true)}>
      새 계좌 추가
    </Button>
  );

  function startEditing() {
    setDraft(Object.fromEntries(allTypes.map((t) => [t, [...(grouped[t] ?? [])]])));
    setEditing(true);
  }

  function handleReorder(type: string, next: Account[]) {
    setDraft((prev) => (prev ? { ...prev, [type]: next } : prev));
  }

  function finishEditing() {
    if (!draft) {
      setEditing(false);
      return;
    }
    const changed = allTypes.filter((t) => {
      const before = (grouped[t] ?? []).map((a) => a.id).join(",");
      const after = (draft[t] ?? []).map((a) => a.id).join(",");
      return before !== after;
    });
    if (changed.length === 0) {
      setEditing(false);
      return;
    }
    startSaving(async () => {
      try {
        const results = await Promise.all(changed.map((t) => reorderAccounts(draft[t].map((a) => a.id))));
        if (results.some((ok) => !ok)) throw new Error("reorder rejected");
        openToast("순서를 저장했어요", { type: "bottom" });
        setEditing(false);
      } catch {
        openToast("순서를 저장하지 못했어요. 다시 시도해 주세요", { type: "bottom" });
      }
    });
  }

  const editButton = (
    <TextButton
      size="small"
      variant="clear"
      className="text-primary"
      disabled={saving}
      onClick={editing ? finishEditing : startEditing}
    >
      {editing ? (saving ? "저장 중…" : "완료") : "순서 편집"}
    </TextButton>
  );

  return (
    <div className="px-4 py-6 md:p-7 space-y-7 min-h-full max-w-[960px] mx-auto min-w-0 overflow-x-hidden">
      {/* Page Header — md 미만은 모바일 상단 바가 제목 */}
      <Top
        className="hidden px-0 md:block"
        upperGap={0}
        lowerGap={0}
        title={<Top.TitleParagraph size={22}>계좌 관리</Top.TitleParagraph>}
        subtitleBottom={<Top.SubtitleParagraph size={15}>월급날 보낼 돈과 계좌를 관리해요</Top.SubtitleParagraph>}
      />

      <div className="flex flex-col gap-12">
        {top}

        <section className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2">
              <h2 className="t4 font-bold text-foreground">계좌 목록</h2>
              {!empty && (
                <Badge color="grey" variant="weak" size="small" className="hidden sm:inline-flex">
                  {totalAccounts}개 계좌
                </Badge>
              )}
            </div>
            {!empty && (
              <div className="flex shrink-0 items-center gap-3">
                {editButton}
                {addButton}
              </div>
            )}
          </div>
          <AccountFormSheet open={adding} onClose={() => setAdding(false)} />

          {editing && (
            <p className="t7 text-fg-tertiary">
              같은 종류 안에서만 순서를 바꿀 수 있어요. 종류를 바꾸려면 계좌 수정에서 변경해 주세요.
            </p>
          )}

          {/* Board View */}
          {empty ? (
            <EmptyState message="아직 등록한 계좌가 없어요" action={addButton} />
          ) : (
            <div className="flex flex-col gap-7">
              {allTypes.map((type) => (
                <BoardColumn
                  key={type}
                  type={type}
                  accounts={view[type] ?? []}
                  editing={editing}
                  onReorder={handleReorder}
                />
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
