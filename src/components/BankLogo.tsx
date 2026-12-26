import { ListRow } from "@/components/ui";
import { needsLightBackground } from "@/lib/bank-constants";

/** 은행 로고. 자체 배경이 없는 로고는 다크 모드에서 묻히지 않게 흰 바탕 위에 둔다 */
export default function BankLogo({ src, size }: { src: string; size: "small" | "medium" }) {
  if (!needsLightBackground(src)) return <ListRow.AssetIcon src={src} shape="squircle" size={size} />;
  return (
    <span
      className={`flex shrink-0 items-center justify-center bg-white ${
        size === "small" ? "h-[30px] w-[30px] rounded-[8px] p-1" : "h-9 w-9 rounded-[10px] p-[5px]"
      }`}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt="" className="h-full w-full object-contain" />
    </span>
  );
}
