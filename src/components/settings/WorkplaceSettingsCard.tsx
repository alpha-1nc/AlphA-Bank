"use client";

import { Fragment, useEffect, useState, useTransition } from "react";
import { AMOUNT_INPUT_FORMAT } from "@/lib/number-input";
import { useRouter } from "next/navigation";
import { Briefcase, Check, ChevronDown, ChevronLeft } from "lucide-react";
import {
  BottomSheet,
  IconButton,
  ListRow,
  SegmentedControl,
  Switch,
  TextButton,
  TextField,
  useDialog,
  useToast,
} from "@/components/ui";
import type { Workplace } from "@/generated/prisma";
import { WORKPLACE_DEFAULTS } from "@/lib/workplace-client";
import {
  cancelRetirement,
  createWorkplace,
  deleteWorkplace,
  retireWorkplace,
  updateWorkplace,
} from "@/actions/workplace.actions";
import { shiftMonth } from "@/lib/budget-period";
import { formatKstDateKey } from "@/lib/kst-date-key";
import { WORKPLACE_TYPE } from "@/lib/workplace-type";
import { PAY_TIMING, PAY_TIMING_LABEL, payTimingOf, type PayTiming } from "@/lib/oncall-rules";
import {
  PAY_PERIOD_MODE,
  SALARY_PERIOD_MODE,
  payPeriodModeLabel,
} from "@/lib/work-pay-schedule";
import SettingsSection, { SettingsIconBox } from "@/components/settings/SettingsSection";
import { DELETE_CONFIRM_BUTTONS } from "@/components/delete-confirm";

const PAYDAY_OPTIONS = Array.from({ length: 31 }, (_, i) => i + 1);

const PAYDAY_SELECT_OPTIONS = PAYDAY_OPTIONS.map((d) => ({
  value: String(d),
  label: `매월 ${d}일`,
}));

const PAY_PERIOD_SELECT_OPTIONS = [
  {
    value: SALARY_PERIOD_MODE.CURRENT_MONTH,
    label: payPeriodModeLabel(SALARY_PERIOD_MODE.CURRENT_MONTH),
  },
  {
    value: PAY_PERIOD_MODE.ROLLING_BEFORE_PAYDAY,
    label: payPeriodModeLabel(PAY_PERIOD_MODE.ROLLING_BEFORE_PAYDAY),
  },
];

type Props = {
  initialWorkplaces: Workplace[];
  /** 근무 기록·일정·휴가 기록·예산 항목이 있어 삭제할 수 없는 근무지 */
  lockedWorkplaceIds: string[];
  /** 월급제 자동 입력 시작 월 기본값 */
  nextBudgetMonth: string;
  /** 근무지별 첫 콜대기로 계산한 리프레시 첫 지급일 */
  refreshAutoDates: Record<string, string | null>;
};

type Step = "form" | "payday" | "payMode" | "startMonth" | "payTiming" | "resign";

const yearMonth = (month: string) => `${month.split("-")[0]}년 ${Number(month.split("-")[1])}월`;

function workplaceSummary(w: Workplace): string {
  const pay =
    w.type === WORKPLACE_TYPE.MONTHLY
      ? `실수령 ${(w.monthlyNetPay ?? 0).toLocaleString()}원`
      : `시급 ${(w.hourlyWage ?? WORKPLACE_DEFAULTS.hourlyWage).toLocaleString()}원`;
  const state = w.isActive
    ? ""
    : w.resignDate
      ? ` · ${w.resignDate.replaceAll("-", ".")} 퇴사`
      : " · 퇴사";
  return `${pay} · 매월 ${w.paydayOfMonth ?? WORKPLACE_DEFAULTS.paydayOfMonth}일${state}`;
}

/** Switch 를 누를 때 행의 onClick 이 같이 실행되지 않도록 */
const stopProps = {
  onClick: (e: React.MouseEvent) => e.stopPropagation(),
  onKeyDown: (e: React.KeyboardEvent) => e.stopPropagation(),
};

export default function WorkplaceSettingsCard({
  initialWorkplaces,
  lockedWorkplaceIds,
  nextBudgetMonth,
  refreshAutoDates,
}: Props) {
  const router = useRouter();
  const { openAlert, openConfirm } = useDialog();
  const { openToast } = useToast();
  const [workplaces, setWorkplaces] = useState(initialWorkplaces);
  const [editing, setEditing] = useState<Workplace | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [step, setStep] = useState<Step>("form");
  const [name, setName] = useState("");
  const [hourly, setHourly] = useState(String(WORKPLACE_DEFAULTS.hourlyWage));
  const [weeklyOn, setWeeklyOn] = useState(true);
  const [taxOn, setTaxOn] = useState(true);
  const [kind, setKind] = useState<"hourly" | "monthly">("hourly");
  const [netPay, setNetPay] = useState("");
  const [startMonth, setStartMonth] = useState(nextBudgetMonth);
  const [hireDate, setHireDate] = useState("");
  const [resignDate, setResignDate] = useState("");
  const [pastOpen, setPastOpen] = useState(false);
  const [payday, setPayday] = useState("10");
  const [payMode, setPayMode] = useState<string>(PAY_PERIOD_MODE.CALENDAR_MONTH);
  const [error, setError] = useState<string | null>(null);
  const [payTiming, setPayTiming] = useState<PayTiming>(PAY_TIMING.NEXT_MONTH);
  /** 직접 정한 리프레시 첫 지급일. 빈 값이면 자동 */
  const [refreshDate, setRefreshDate] = useState("");
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    setWorkplaces(initialWorkplaces);
  }, [initialWorkplaces]);

  /** editing 이 null 이면 추가 모드 */
  function openCreate() {
    setEditing(null);
    setName("");
    setHourly(String(WORKPLACE_DEFAULTS.hourlyWage));
    setWeeklyOn(WORKPLACE_DEFAULTS.isWeeklyAllowanceActive);
    setTaxOn(WORKPLACE_DEFAULTS.isTaxActive);
    setKind("hourly");
    setNetPay("");
    setStartMonth(nextBudgetMonth);
    setHireDate("");
    setPayTiming(PAY_TIMING.NEXT_MONTH);
    setRefreshDate("");
    setPayday(String(WORKPLACE_DEFAULTS.paydayOfMonth));
    setPayMode(PAY_PERIOD_MODE.CALENDAR_MONTH);
    setError(null);
    setStep("form");
    setSheetOpen(true);
  }

  function openEdit(w: Workplace) {
    setEditing(w);
    setName(w.name);
    setHourly(String(w.hourlyWage ?? WORKPLACE_DEFAULTS.hourlyWage));
    setWeeklyOn(w.isWeeklyAllowanceActive ?? WORKPLACE_DEFAULTS.isWeeklyAllowanceActive);
    setTaxOn(w.isTaxActive ?? WORKPLACE_DEFAULTS.isTaxActive);
    setKind(w.type === WORKPLACE_TYPE.MONTHLY ? "monthly" : "hourly");
    setNetPay(w.monthlyNetPay != null ? String(w.monthlyNetPay) : "");
    setStartMonth(w.salaryStartMonth ?? nextBudgetMonth);
    setHireDate(w.hireDate ?? "");
    setPayTiming(payTimingOf(w.allowancePayTiming));
    setRefreshDate(w.refreshFirstGrantDate ?? "");
    setPayday(String(w.paydayOfMonth ?? WORKPLACE_DEFAULTS.paydayOfMonth));
    setPayMode(
      (w.payPeriodMode ?? WORKPLACE_DEFAULTS.payPeriodMode) ===
        PAY_PERIOD_MODE.ROLLING_BEFORE_PAYDAY
        ? PAY_PERIOD_MODE.ROLLING_BEFORE_PAYDAY
        : PAY_PERIOD_MODE.CALENDAR_MONTH
    );
    setError(null);
    setStep("form");
    setSheetOpen(true);
  }

  function closeEdit() {
    setSheetOpen(false);
    setError(null);
  }

  /** 저장·추가 공통 처리 */
  function submit(action: () => ReturnType<typeof createWorkplace>, toast?: string) {
    startTransition(async () => {
      const res = await action();
      if (res.success) {
        setWorkplaces((prev) =>
          prev.some((x) => x.id === res.data.id)
            ? prev.map((x) => (x.id === res.data.id ? res.data : x))
            : [...prev, res.data]
        );
        router.refresh();
        closeEdit();
        if (toast) openToast(toast, { type: "bottom" });
      } else {
        setError(res.error);
      }
    });
  }

  function handleSave() {
    setError(null);
    const paydayOfMonth = parseInt(payday, 10);
    const addedToast = editing ? undefined : "근무지를 추가했어요";

    if (kind === "monthly") {
      const monthlyNetPay = parseInt(netPay, 10);
      if (Number.isNaN(monthlyNetPay) || monthlyNetPay <= 0) {
        setError("월 실수령액을 올바르게 입력해 주세요.");
        return;
      }
      const input = {
        name: name.trim(),
        type: WORKPLACE_TYPE.MONTHLY,
        paydayOfMonth,
        monthlyNetPay,
        salaryStartMonth: startMonth,
        hireDate: hireDate || null,
        allowancePayTiming: payTiming,
        // 자동 계산한 날짜 그대로면 저장하지 않아 콜대기를 따라간다
        refreshFirstGrantDate: refreshDate && refreshDate !== autoRefresh ? refreshDate : null,
      };
      submit(
        () => (editing ? updateWorkplace({ ...input, workplaceId: editing.id }) : createWorkplace(input)),
        addedToast
      );
      return;
    }

    let wageNum = parseInt(hourly, 10);
    if (Number.isNaN(wageNum) || wageNum < 0) {
      if (!editing || editing.isActive) {
        setError("시급을 올바르게 입력해 주세요.");
        return;
      }
      wageNum = editing.hourlyWage;
    }
    const input = {
      name: name.trim(),
      hourlyWage: wageNum,
      isWeeklyAllowanceActive: weeklyOn,
      isTaxActive: taxOn,
      paydayOfMonth,
      payPeriodMode: payMode,
    };
    submit(
      () =>
        editing
          ? updateWorkplace({
              ...input,
              workplaceId: editing.id,
              type: (editing.type ?? "PARTTIME") as "PARTTIME" | "FULLTIME",
            })
          : createWorkplace({ ...input, type: WORKPLACE_TYPE.PARTTIME }),
      addedToast
    );
  }

  function openResign() {
    setResignDate(formatKstDateKey(new Date()));
    setError(null);
    setStep("resign");
  }

  function handleResign() {
    if (!editing) return;
    setError(null);
    submit(() => retireWorkplace(editing.id, resignDate), "퇴사 처리했어요");
  }

  async function handleCancelResign(w: Workplace) {
    const ok = await openConfirm({
      title: "퇴사를 취소할까요?",
      description: "다시 재직 중인 근무지가 돼요.",
      confirmButton: "퇴사 취소",
      cancelButton: "닫기",
    });
    if (!ok) return;
    setError(null);
    submit(() => cancelRetirement(w.id), "퇴사를 취소했어요");
  }

  async function handleDeleteWorkplace(w: Workplace) {
    if (lockedWorkplaceIds.includes(w.id)) {
      const title = "삭제할 수 없어요";
      // 지난 근무지는 할 수 있는 일이 없어 알려주기만 한다
      if (!w.isActive) {
        await openAlert({
          title,
          description: "기록이나 일정, 예산 항목이 있는 근무지라 지난 근무지에 남겨둬요.",
          alertButton: "닫기",
        });
        return;
      }
      const retire = await openConfirm({
        title,
        description: "기록이나 일정, 예산 항목이 있는 근무지예요. 대신 퇴사 처리를 해주세요.",
        confirmButton: "퇴사 처리",
        cancelButton: "닫기",
      });
      if (retire) openResign();
      return;
    }
    const ok = await openConfirm({
      title: `「${w.name}」 근무지를 삭제할까요?`,
      description: "되돌릴 수 없어요.",
      ...DELETE_CONFIRM_BUTTONS,
    });
    if (!ok) return;
    setError(null);
    startTransition(async () => {
      const res = await deleteWorkplace(w.id);
      if (res.success) {
        setWorkplaces((prev) => prev.filter((x) => x.id !== w.id));
        if (editing?.id === w.id) closeEdit();
        setError(null);
        router.refresh();
      } else {
        setError(res.error);
      }
    });
  }

  const backHeader = (title: string) => (
    <div className="flex items-center gap-1">
      <IconButton aria-label="뒤로가기" icon={ChevronLeft} variant="clear" iconSize={24} onClick={() => setStep("form")} />
      <BottomSheet.Header>{title}</BottomSheet.Header>
    </div>
  );

  function pickRow(key: string, label: string, selected: boolean, onPick: () => void) {
    return (
      <ListRow
        key={key}
        withTouchEffect
        border="none"
        verticalPadding="medium"
        contents={<ListRow.Texts type="1RowTypeA" top={label} />}
        right={selected ? <Check className="h-5 w-5 text-primary" aria-hidden /> : undefined}
        onClick={onPick}
      />
    );
  }

  const autoRefresh = (editing && refreshAutoDates[editing.id]) || "";
  const current = workplaces.filter((w) => w.isActive);
  const past = workplaces.filter((w) => !w.isActive);

  /** 다음 예산 월 앞뒤 1년 + 지금 고른 달 */
  const monthOptions = Array.from(
    new Set([...Array.from({ length: 25 }, (_, i) => shiftMonth(nextBudgetMonth, i - 12)), startMonth])
  ).sort();

  function workplaceRow(w: Workplace, last: boolean) {
    return (
      <ListRow
        key={w.id}
        withTouchEffect
        withArrow
        border={last ? "none" : "indented"}
        verticalPadding="medium"
        onClick={() => openEdit(w)}
        left={
          <SettingsIconBox>
            <Briefcase className="h-5 w-5 text-fg-tertiary" aria-hidden />
          </SettingsIconBox>
        }
        contents={
          <ListRow.Texts
            type="2RowTypeA"
            top={w.name}
            bottom={<span className="numeric">{workplaceSummary(w)}</span>}
          />
        }
      />
    );
  }

  return (
    <>
      <SettingsSection
        title="근무지"
        action={
          <TextButton size="small" variant="clear" className="text-primary" onClick={openCreate}>
            새 근무지 추가
          </TextButton>
        }
        note={
          current.some((w) => w.type !== WORKPLACE_TYPE.MONTHLY)
            ? "시급·세금·주휴·월급일·급여 기간·재직 여부를 관리해요. 시급·세금·주휴를 저장하면 해당 근무지의 모든 근무 기록에도 똑같이 반영돼요."
            : undefined
        }
      >
        {current.length === 0 ? (
          <p className="t7 px-6 py-6 text-center text-fg-tertiary">
            {past.length === 0
              ? "등록된 근무지가 없습니다. 위의 새 근무지 추가 버튼으로 추가해 주세요."
              : "재직 중인 근무지가 없어요."}
          </p>
        ) : (
          current.map((w, i) => workplaceRow(w, i === current.length - 1))
        )}
      </SettingsSection>
      {past.length > 0 && (
        <SettingsSection>
          <ListRow
            withTouchEffect
            border={pastOpen ? "indented" : "none"}
            verticalPadding="medium"
            aria-expanded={pastOpen}
            onClick={() => setPastOpen((v) => !v)}
            contents={
              <ListRow.Texts
                type="1RowTypeA"
                top={
                  <>
                    지난 근무지
                    <span className="t7 numeric ml-2 font-normal text-fg-tertiary">{past.length}</span>
                  </>
                }
              />
            }
            right={
              <ChevronDown
                className={`h-5 w-5 text-fg-tertiary transition-transform ${pastOpen ? "rotate-180" : ""}`}
                aria-hidden
              />
            }
          />
          {pastOpen &&
            past.map((w, i) => {
              const last = i === past.length - 1;
              if (w.type === WORKPLACE_TYPE.MONTHLY) return workplaceRow(w, last);
              return (
                <Fragment key={w.id}>
                  {workplaceRow(w, true)}
                  <ListRow
                    withTouchEffect
                    withArrow
                    border={last ? "none" : "indented"}
                    verticalPadding="small"
                    onClick={() => router.push(`/work?past=${w.id}`)}
                    left={<span className="block w-9" aria-hidden />}
                    contents={<span className="t6 font-medium text-primary">근무 기록 보기</span>}
                  />
                </Fragment>
              );
            })}
        </SettingsSection>
      )}
      {error && !sheetOpen && (
        <p className="t7 -mt-4 px-1 text-negative" role="alert">
          {error}
        </p>
      )}

      <BottomSheet
        open={sheetOpen}
        onClose={closeEdit}
        hasTextField
        header={
          step === "payday" ? (
            backHeader("월급일")
          ) : step === "payMode" ? (
            backHeader("급여 기간")
          ) : step === "startMonth" ? (
            backHeader("자동 입력 시작 월")
          ) : step === "payTiming" ? (
            backHeader("수당 지급 시기")
          ) : step === "resign" ? (
            backHeader("퇴사 처리")
          ) : (
            <BottomSheet.Header>{editing ? "근무지 수정" : "근무지 추가"}</BottomSheet.Header>
          )
        }
        cta={
          step === "resign" ? (
            <BottomSheet.CTA loading={pending} disabled={!resignDate} onClick={handleResign}>
              퇴사 처리
            </BottomSheet.CTA>
          ) : step === "form" ? (
            <div className="flex flex-col gap-3">
              <BottomSheet.CTA
                loading={pending}
                disabled={!name.trim() || (!editing && !(kind === "monthly" ? netPay : hourly).trim())}
                onClick={handleSave}
              >
                {editing ? "저장" : "추가"}
              </BottomSheet.CTA>
              {editing && (
                <div className="flex justify-center gap-6">
                  <TextButton
                    size="small"
                    variant="clear"
                    disabled={pending}
                    onClick={() => (editing.isActive ? openResign() : handleCancelResign(editing))}
                  >
                    {editing.isActive ? "퇴사 처리" : "퇴사 취소"}
                  </TextButton>
                  <TextButton
                    size="small"
                    variant="clear"
                    disabled={pending}
                    style={{ color: "var(--tk-negative)" }}
                    onClick={() => handleDeleteWorkplace(editing)}
                  >
                    근무지 삭제
                  </TextButton>
                </div>
              )}
            </div>
          ) : undefined
        }
      >
        {step === "payday" ? (
          <div className="-mx-6 flex flex-col">
            {PAYDAY_SELECT_OPTIONS.map((o) =>
              pickRow(o.value, o.label, o.value === payday, () => {
                setPayday(o.value);
                setStep("form");
              })
            )}
          </div>
        ) : step === "payMode" ? (
          <div className="-mx-6 flex flex-col">
            {PAY_PERIOD_SELECT_OPTIONS.map((o) =>
              pickRow(o.value, o.label, o.value === payMode, () => {
                setPayMode(o.value);
                setStep("form");
              })
            )}
          </div>
        ) : step === "startMonth" ? (
          <div className="-mx-6 flex flex-col">
            {monthOptions.map((m) =>
              pickRow(m, `${yearMonth(m)} 예산부터`, m === startMonth, () => {
                setStartMonth(m);
                setStep("form");
              })
            )}
          </div>
        ) : step === "payTiming" ? (
          <div className="-mx-6 flex flex-col">
            {Object.values(PAY_TIMING).map((t) =>
              pickRow(t, PAY_TIMING_LABEL[t], t === payTiming, () => {
                setPayTiming(t);
                setStep("form");
              })
            )}
          </div>
        ) : step === "resign" ? (
          <div className="flex flex-col gap-4 pb-1 pt-2">
            <TextField
              variant="box"
              label="퇴사일"
              labelOption="sustain"
              type="date"
              value={resignDate}
              onChange={(e) => setResignDate(e.target.value)}
            />
            <p className="t7 text-fg-tertiary">근무 기록과 예산 항목은 그대로 남아요.</p>
            {error && (
              <p className="t7 text-negative" role="alert">
                {error}
              </p>
            )}
          </div>
        ) : (
          <div className="flex flex-col gap-4 pb-1 pt-2">
            {!editing && (
              <SegmentedControl
                size="large"
                alignment="fixed"
                value={kind}
                onChange={(v) => {
                  setKind(v as "hourly" | "monthly");
                  setError(null);
                }}
                aria-label="급여 유형"
              >
                <SegmentedControl.Item value="hourly">시급</SegmentedControl.Item>
                <SegmentedControl.Item value="monthly">월급</SegmentedControl.Item>
              </SegmentedControl>
            )}
            <TextField variant="box" label="이름" labelOption="sustain" value={name} onChange={(e) => setName(e.target.value)} />
            <TextField
              key={kind}
              variant="box"
              label={kind === "monthly" ? "월 실수령액" : "시급"}
              labelOption="sustain"
              type="text"
              inputMode="numeric"
              format={AMOUNT_INPUT_FORMAT}
              suffix="원"
              value={kind === "monthly" ? netPay : hourly}
              onChange={(e) => (kind === "monthly" ? setNetPay : setHourly)(e.target.value)}
            />
            {kind === "monthly" && (
              <TextField
                variant="box"
                label="입사일 (선택)"
                labelOption="sustain"
                type="date"
                value={hireDate}
                onChange={(e) => setHireDate(e.target.value)}
              />
            )}
            <div className="-mx-6 flex flex-col">
              {kind === "hourly" && (
                <>
                  <ListRow
                    border="none"
                    verticalPadding="medium"
                    contents={<ListRow.Texts type="1RowTypeA" top="주휴수당 적용" />}
                    right={<Switch aria-label="주휴수당 적용" checked={weeklyOn} onCheckedChange={setWeeklyOn} {...stopProps} />}
                  />
                  <ListRow
                    border="none"
                    verticalPadding="medium"
                    contents={<ListRow.Texts type="1RowTypeA" top="3.3% 세금 공제" />}
                    right={<Switch aria-label="3.3% 세금 공제" checked={taxOn} onCheckedChange={setTaxOn} {...stopProps} />}
                  />
                </>
              )}
              <ListRow
                withTouchEffect
                withArrow
                border="none"
                verticalPadding="medium"
                onClick={() => setStep("payday")}
                contents={<ListRow.Texts type="1RowTypeA" top="월급일" />}
                right={<span className="t5 numeric font-medium text-fg-secondary">매월 {payday}일</span>}
              />
              {kind === "hourly" ? (
                <ListRow
                  withTouchEffect
                  withArrow
                  border="none"
                  verticalPadding="medium"
                  onClick={() => setStep("payMode")}
                  contents={<ListRow.Texts type="1RowTypeA" top="급여 기간" />}
                  right={<span className="t5 font-medium text-fg-secondary">{payPeriodModeLabel(payMode)}</span>}
                />
              ) : (
                <ListRow
                  withTouchEffect
                  withArrow
                  border="none"
                  verticalPadding="medium"
                  onClick={() => setStep("startMonth")}
                  contents={<ListRow.Texts type="1RowTypeA" top="자동 입력 시작 월" />}
                  right={<span className="t5 numeric font-medium text-fg-secondary">{yearMonth(startMonth)}</span>}
                />
              )}
              {kind === "monthly" && (
                <ListRow
                  withTouchEffect
                  withArrow
                  border="none"
                  verticalPadding="medium"
                  onClick={() => setStep("payTiming")}
                  contents={<ListRow.Texts type="1RowTypeA" top="수당 지급 시기" />}
                  right={<span className="t5 font-medium text-fg-secondary">{PAY_TIMING_LABEL[payTiming]}</span>}
                />
              )}
            </div>
            {kind === "monthly" && (
              <TextField
                variant="box"
                label="리프레시 첫 지급일"
                labelOption="sustain"
                type="date"
                value={refreshDate || autoRefresh}
                help={
                  refreshDate && refreshDate !== autoRefresh
                    ? "직접 정한 날짜예요. 지우면 자동으로 계산해요."
                    : autoRefresh
                      ? "첫 콜대기를 기준으로 계산한 날짜예요."
                      : "첫 콜대기를 넣으면 자동으로 정해져요."
                }
                onChange={(e) => setRefreshDate(e.target.value)}
              />
            )}
            {editing && kind === "monthly" && (
              <p className="t7 text-fg-tertiary">다음에 만들어지는 예산부터 적용돼요. 한 달만 다르면 월별 예산에서 고쳐주세요.</p>
            )}
            {error && (
              <p className="t7 text-negative" role="alert">
                {error}
              </p>
            )}
          </div>
        )}
      </BottomSheet>
    </>
  );
}
