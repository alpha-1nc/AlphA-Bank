import { pickShineTargets } from "@/lib/new-item-shine";

/** 서버의 새 목록이 그려지고 시트가 닫히기를 기다리는 한도 */
const WAIT_MS = 4000;
/** 빛이 지나가는 시간(globals.css)보다 조금 길게 */
const SHINE_MS = 1200;
/** 부드러운 스크롤이 대략 끝난 뒤에 빛을 낸다 */
const SCROLL_MS = 400;

/**
 * 사용자가 방금 추가한 항목(`data-item-id`)에 빛을 한 번 지나가게 하고, 화면 밖이면 그 위치로 스크롤한다.
 * 추가·가져오기에 성공한 직후에만 부른다. 메모리에만 있어 새로고침하거나 다시 들어오면 재생하지 않는다.
 */
export function shineNewItems(ids: string[]) {
  if (ids.length === 0) return;
  const started = performance.now();

  function wait() {
    const found = Array.from(document.querySelectorAll<HTMLElement>("[data-item-id]")).filter((el) =>
      ids.includes(el.dataset.itemId!),
    );
    // 시트가 열려 있으면 body 가 고정돼 있고, 닫힐 때 스크롤 위치를 되돌린다
    const ready = found.length >= ids.length && document.body.style.position !== "fixed";
    if (!ready && performance.now() - started < WAIT_MS) requestAnimationFrame(wait);
    else play(ids, found);
  }
  requestAnimationFrame(wait);
}

function play(ids: string[], elements: HTMLElement[]) {
  const { scrollTo } = pickShineTargets(
    ids,
    elements.map((el) => ({ id: el.dataset.itemId!, top: el.getBoundingClientRect().top })),
  );
  const target = elements.find((el) => el.dataset.itemId === scrollTo);
  if (!target) return;

  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  // 모바일 상단 바·하단 탭바에 가린 곳도 화면 밖으로 본다
  const bar = window.innerWidth < 768 ? 64 : 0;
  const rect = target.getBoundingClientRect();
  const outside = rect.top < bar || rect.bottom > window.innerHeight - bar;
  if (outside) target.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "center" });
  if (reduce) return;

  setTimeout(
    () => {
      for (const el of elements) {
        el.setAttribute("data-shine", "");
        setTimeout(() => el.removeAttribute("data-shine"), SHINE_MS);
      }
    },
    outside ? SCROLL_MS : 0,
  );
}
