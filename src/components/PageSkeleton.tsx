"use client";

import type { ReactNode } from "react";
import { Top } from "@/components/ui";
import { cn } from "@/lib/utils";

/**
 * 페이지별 로딩 윤곽 (각 route 의 loading.tsx).
 * 내용이 나올 때 튀지 않게 실제 화면의 여백·줄 높이를 따른다. 실제 배치를 바꾸면 여기도 맞춘다.
 * loading.tsx 는 페이지를 옮길 때만 보이고, 저장·체크 뒤의 갱신에는 보이지 않는다.
 */

const PAGE = "px-4 py-6 md:p-7 min-h-full max-w-[960px] mx-auto min-w-0 overflow-x-hidden";

/** 회색 조각 하나 */
function Bone({ className }: { className: string }) {
  return <span className={cn("block shrink-0 rounded-[6px] bg-border", className)} />;
}

/** 글 한 줄: 바깥 높이는 실제 글의 줄 높이 */
function Text({ line, width, className }: { line: string; width: string; className?: string }) {
  return (
    <span className={cn("flex items-center", line, className)}>
      <Bone className={cn("h-[70%]", width)} />
    </span>
  );
}

function Page({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div role="status" aria-label="불러오는 중" className={cn(PAGE, "motion-safe:animate-pulse", className ?? "space-y-7")}>
      {children}
    </div>
  );
}

/** md 이상의 제목. 고정 문구는 실제 Top 그대로 보여준다 */
function Title({ title, subtitle, right }: { title?: string; subtitle: string; right?: ReactNode }) {
  return (
    <Top
      className="hidden px-0 md:block"
      upperGap={0}
      lowerGap={0}
      title={
        title ? <Top.TitleParagraph size={22}>{title}</Top.TitleParagraph> : <Text line="h-[31px]" width="w-56" />
      }
      subtitleBottom={<Top.SubtitleParagraph size={15}>{subtitle}</Top.SubtitleParagraph>}
      right={right}
    />
  );
}

/** ListRow(medium) 모양의 줄: 아이콘 36 + 두 줄 + 오른쪽 */
function Row({ icon = true, right = <Bone className="h-4 w-20" /> }: { icon?: boolean; right?: ReactNode }) {
  return (
    <div className="flex items-center gap-3 px-6 py-3">
      {icon && <Bone className="h-9 w-9 rounded-[10px]" />}
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <Text line="h-[25.5px]" width="w-28" />
        <Text line="h-[19.5px]" width="w-20" />
      </div>
      {right}
    </div>
  );
}

function Rows({ count, ...row }: { count: number } & Parameters<typeof Row>[0]) {
  return (
    <div className="overflow-hidden rounded-card bg-card">
      {Array.from({ length: count }, (_, i) => (
        <Row key={i} {...row} />
      ))}
    </div>
  );
}

const Check = () => (
  <div className="flex items-center gap-3">
    <Bone className="h-4 w-20" />
    <Bone className="h-6 w-6 rounded-full" />
  </div>
);

export function DashboardSkeleton() {
  const column = "contents md:flex md:min-w-0 md:flex-col md:gap-3 md:[&>*:last-child]:grow";
  const card = "rounded-card bg-card px-6 py-5";
  return (
    <Page className="">
      <div className="flex w-full flex-col gap-3">
        <Title subtitle="이번 달 월급과 예산을 한눈에 봐요" />
        <div className="flex flex-col gap-3 md:grid md:grid-cols-2">
          <div className={column}>
            {/* 할 일 */}
            <div className="order-1 rounded-card bg-card px-3 pb-2 pt-5">
              <Text line="h-[25.5px] mb-1 px-3" width="w-12" />
              {[0, 1].map((i) => (
                <Text key={i} line="h-[46.5px] px-3" width="w-44" />
              ))}
            </div>
            {/* 월급 */}
            <div className={cn(card, "order-3")}>
              <Text line="h-[19.5px]" width="w-32" />
              <Text line="h-[31px] mt-1" width="w-52" />
              <div className="mt-3 flex items-center justify-between md:pt-3">
                <Bone className="h-4 w-20" />
                <Text line="h-[29px]" width="w-28" />
              </div>
            </div>
            {/* 구독·목표 */}
            <div className={cn(card, "order-4")}>
              <Text line="h-[25.5px]" width="w-24" />
              <div className="mt-3 flex flex-col gap-3">
                {[0, 1].map((i) => (
                  <div key={i} className="flex items-center gap-3">
                    <Bone className="h-9 w-9 rounded-[10px]" />
                    <div className="flex-1">
                      <Text line="h-[22.5px]" width="w-24" />
                      <Text line="h-[19.5px]" width="w-14" />
                    </div>
                    <Bone className="h-4 w-16" />
                  </div>
                ))}
              </div>
            </div>
          </div>
          <div className={column}>
            {/* 이번 달 예산 */}
            <div className={cn(card, "order-2")}>
              <Text line="h-[25.5px]" width="w-28" />
              <Text line="h-[19.5px] mt-2" width="w-36" />
              <Text line="h-[35px]" width="w-40" />
              <Bone className="mt-2 h-2 w-full" />
              <Text line="h-[18px] mt-1 justify-end" width="w-16" />
              <div className="mt-1 divide-y divide-divider">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="flex items-center justify-between py-2">
                    <Text line="h-[22.5px]" width="w-20" />
                    <Text line={i === 2 ? "h-[40.5px]" : "h-[22.5px]"} width="w-24" />
                  </div>
                ))}
              </div>
            </div>
            {/* 최근 6개월 */}
            <div className="order-6 rounded-card bg-card px-6 py-6">
              <Text line="h-[25.5px] mb-4" width="w-24" />
              <div className="flex h-[180px] items-end justify-between gap-[14px]">
                {["h-1/2", "h-2/3", "h-3/5", "h-4/5", "h-3/4", "h-full"].map((h, i) => (
                  <Bone key={i} className={cn("flex-1", h)} />
                ))}
              </div>
              <Bone className="mt-[10px] h-[19.5px] w-full" />
            </div>
          </div>
        </div>
      </div>
    </Page>
  );
}

export function AssetSkeleton() {
  return (
    <Page>
      <Title title="계좌 관리" subtitle="월급날 보낼 돈과 계좌를 관리해요" />
      <div className="flex flex-col gap-12">
        {/* 월급날 이체 */}
        <section className="flex flex-col gap-3">
          <Text line="h-[29px]" width="w-28" />
          <div className="overflow-hidden rounded-card bg-card">
            <div className="flex flex-col items-center px-4 pb-1 pt-3">
              <Text line="h-10" width="w-20" />
              <Text line="h-[19.5px]" width="w-24" />
            </div>
            <div className="flex items-center justify-between px-6 py-3">
              <Text line="h-[25.5px]" width="w-12" />
              <Bone className="h-4 w-24" />
            </div>
            {[0, 1, 2].map((i) => (
              <Row key={i} right={<Check />} />
            ))}
          </div>
        </section>
        {/* 계좌 목록 */}
        <section className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-3">
            <Text line="h-[38px]" width="w-24" />
            <Bone className="h-[38px] w-24 rounded-[10px]" />
          </div>
          <div className="flex flex-col gap-7">
            {[2, 1].map((count, i) => (
              <div key={i} className="flex flex-col gap-3">
                <Text line="h-[25.5px]" width="w-20" />
                <Rows count={count} right={<Bone className="h-5 w-5" />} />
              </div>
            ))}
          </div>
        </section>
      </div>
    </Page>
  );
}

export function BudgetSkeleton() {
  const monthNav = (
    <div className="flex h-[61px] items-center gap-1">
      <Bone className="h-10 w-10 rounded-full" />
      <Bone className="h-9 w-[140px]" />
      <Bone className="h-10 w-10 rounded-full" />
    </div>
  );
  return (
    <Page>
      <div className="md:hidden [&>div]:w-full [&>div]:justify-between">{monthNav}</div>
      <Title title="월별 예산" subtitle="월간 예산을 세우고 집행을 확인해요" right={<div className="-mr-4">{monthNav}</div>} />
      <div className="grid grid-cols-2 gap-3 md:gap-4 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="rounded-card bg-card p-5">
            <Text line="h-[19.5px]" width="w-20" />
            <Text line="h-[29px] mt-2" width="w-24" />
          </div>
        ))}
      </div>
      <div className="space-y-7">
        <div className="grid grid-cols-2 gap-x-2 gap-y-3 min-[480px]:flex min-[480px]:items-center">
          <Bone className="h-[38px] w-full rounded-[10px] min-[480px]:w-28" />
          <Bone className="h-[38px] w-full rounded-[10px] min-[480px]:w-40" />
          <Text line="h-8 col-span-2 justify-self-end min-[480px]:ml-auto" width="w-20" />
        </div>
        <div className="space-y-7">
          {[1, 3, 2].map((count, i) => (
            <div key={i} className="flex flex-col gap-3">
              <Text line="h-[25.5px]" width="w-20" />
              <Rows count={count} right={<Check />} />
            </div>
          ))}
        </div>
      </div>
    </Page>
  );
}

/** 구독·머니버킷의 모바일 추가 버튼과 md 이상 제목 */
function BoardHeader({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <>
      <div className="flex justify-end md:hidden">
        <Bone className="h-[38px] w-24 rounded-[10px]" />
      </div>
      <Title title={title} subtitle={subtitle} right={<Bone className="h-[38px] w-24 rounded-[10px]" />} />
    </>
  );
}

export function SubscriptionSkeleton() {
  return (
    <Page>
      <BoardHeader title="구독 관리" subtitle="정기 구독을 관리하고 예산에 반영해요" />
      <div className="rounded-card bg-card p-5 sm:p-6">
        <Text line="h-[19.5px]" width="w-20" />
        <Text line="mt-1 h-[35px] sm:h-10" width="w-40" />
        <Text line="h-[19.5px] mt-1" width="w-20" />
      </div>
      <Text line="h-8 justify-end" width="w-20" />
      <Rows count={4} right={<Check />} />
    </Page>
  );
}

export function BucketSkeleton() {
  return (
    <Page>
      <BoardHeader title="머니 버킷리스트" subtitle="목표를 모으고 달성을 관리해요" />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {[0, 1].map((i) => (
          <div key={i} className="overflow-hidden rounded-card bg-card">
            <Bone className="aspect-video w-full rounded-none" />
            <div className="p-5">
              <Text line="h-[29px]" width="w-32" />
              <Text line="h-[27px] mt-4" width="w-48" />
              <Bone className="mt-2 h-2 w-full" />
              <Bone className="mt-4 h-[52px] w-full rounded-[14px]" />
              <Bone className="mt-2 h-[48px] w-full rounded-[14px]" />
            </div>
          </div>
        ))}
      </div>
    </Page>
  );
}

export function SettingsSkeleton() {
  // 순서: 예산 기준일, 알림, 근무지, 데이터 관리. 지난 근무지는 있을 때만 나와 그리지 않는다
  const sections = [
    { key: "budget", note: true },
    { key: "notification", right: <Bone className="h-[30px] w-[50px] rounded-full" /> },
    { key: "workplace", action: <Text line="h-[19.5px]" width="w-20" />, right: <Bone className="h-5 w-5" /> },
    { key: "data", right: <Bone className="h-8 w-16 rounded-[8px]" /> },
  ];
  return (
    <Page>
      <Title title="설정" subtitle="예산, 알림, 근무지를 관리해요" />
      {sections.map(({ key, note, action, right }) => (
        <section key={key} className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-3">
            <Text line="h-[25.5px]" width="w-24" />
            {action}
          </div>
          <Rows count={1} right={right} />
          {note && <Text line="h-[19.5px]" width="w-64" />}
        </section>
      ))}
    </Page>
  );
}

/** 월급제 근무지의 배치(휴가·콜대기, 달력, 일정)를 따른다 */
export function WorkSkeleton() {
  return (
    <Page>
      <Title title="근무 관리" subtitle="휴가와 콜대기 일정을 관리해요" />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className={cn("rounded-card bg-card p-5", i === 2 && "col-span-2 sm:col-span-1")}>
            <Text line="h-[19.5px] mb-1" width="w-16" />
            <Text line="h-[31px]" width="w-20" />
          </div>
        ))}
      </div>
      <div className="h-[29rem] rounded-card bg-card sm:h-[42rem]" />
      <div className="rounded-card bg-card py-2">
        <Text line="h-[25.5px] px-6 pb-1 pt-4 box-content" width="w-24" />
        <Row icon={false} />
      </div>
    </Page>
  );
}
