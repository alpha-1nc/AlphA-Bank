/** 예산 항목 아이콘: 고를 수 있는 목록, 이름으로 자동 결정하는 규칙, emoji 필드 저장 형식 */
import {
  ArrowRight, Briefcase, Bus, Car, Cloud, Coffee, CreditCard, Dumbbell, Gamepad2, Gift, GraduationCap,
  HeartPulse, House, Landmark, Music, PawPrint, PiggyBank, Plane, Receipt, Scissors, Shield, ShoppingBag,
  ShoppingCart, Smartphone, Sparkles, TrendingUp, Tv, Users, Utensils, Wallet, Wifi, Zap,
  type LucideIcon,
} from "lucide-react";

export const CASHFLOW_ICONS = {
  briefcase: { icon: Briefcase, label: "서류가방" },
  wallet: { icon: Wallet, label: "지갑" },
  piggy: { icon: PiggyBank, label: "돼지저금통" },
  invest: { icon: TrendingUp, label: "투자" },
  bank: { icon: Landmark, label: "은행" },
  forward: { icon: ArrowRight, label: "화살표" },
  home: { icon: House, label: "집" },
  utility: { icon: Zap, label: "공과금" },
  phone: { icon: Smartphone, label: "휴대폰" },
  internet: { icon: Wifi, label: "인터넷" },
  bus: { icon: Bus, label: "버스" },
  car: { icon: Car, label: "자동차" },
  shield: { icon: Shield, label: "방패" },
  card: { icon: CreditCard, label: "카드" },
  receipt: { icon: Receipt, label: "영수증" },
  food: { icon: Utensils, label: "식사" },
  cafe: { icon: Coffee, label: "커피" },
  cart: { icon: ShoppingCart, label: "장보기" },
  shopping: { icon: ShoppingBag, label: "쇼핑" },
  scissors: { icon: Scissors, label: "가위" },
  health: { icon: HeartPulse, label: "건강" },
  fitness: { icon: Dumbbell, label: "운동" },
  education: { icon: GraduationCap, label: "교육" },
  users: { icon: Users, label: "두 사람" },
  gift: { icon: Gift, label: "선물" },
  travel: { icon: Plane, label: "여행" },
  pet: { icon: PawPrint, label: "반려동물" },
  music: { icon: Music, label: "음표" },
  tv: { icon: Tv, label: "영상" },
  game: { icon: Gamepad2, label: "게임" },
  cloud: { icon: Cloud, label: "구름" },
  ai: { icon: Sparkles, label: "AI" },
} as const satisfies Record<string, { icon: LucideIcon; label: string }>;

export type CashFlowIconKey = keyof typeof CASHFLOW_ICONS;

/** 띄어쓰기를 없애고 소문자로 바꾼 이름에 위에서부터 대 본다. 앞의 규칙이 이긴다 */
const RULES: [RegExp, CashFlowIconKey][] = [
  [/커플|데이트|부부/, "users"],
  [/이월/, "forward"],
  [/청약|월세|전세|관리비|주거/, "home"],
  [/통신|휴대폰|핸드폰|스마트폰|알뜰폰|폰요금/, "phone"],
  [/인터넷|와이파이|wifi/, "internet"],
  [/보험/, "shield"],
  [/교통|버스|지하철|택시|ktx/, "bus"],
  [/자동차|차량|주유|주차|하이패스/, "car"],
  [/미용|헤어|커트|이발/, "scissors"],
  [/음악|뮤직|멜론|스포티파이|spotify/, "music"],
  [/클라우드|cloud|구글원|googleone|구글드라이브/, "cloud"],
  [/chatgpt|gpt|claude|클로드/, "ai"],
  [/넷플릭스|netflix|유튜브|youtube|티빙|디즈니|왓챠|웨이브|ott/, "tv"],
  [/게임|steam|스팀/, "game"],
  [/카페|커피|스타벅스/, "cafe"],
  [/식비|식대|점심|저녁|외식|배달|밥/, "food"],
  [/장보기|(?<!스)마트|식료품|생필품/, "cart"],
  [/쇼핑|의류|옷|쿠팡/, "shopping"],
  [/병원|약국|의료|치과|검진/, "health"],
  [/헬스|운동|필라테스|요가/, "fitness"],
  [/학원|교육|등록금|학자금|강의/, "education"],
  [/여행|항공/, "travel"],
  [/선물|경조|축의|부조/, "gift"],
  [/전기|가스|수도|공과금/, "utility"],
  [/카드/, "card"],
  [/반려|강아지|고양이|펫/, "pet"],
  [/월급|급여|회사|상여/, "briefcase"],
  [/투자|주식|etf|펀드|코인|연금/, "invest"],
  [/저축|적금|예금|비상금/, "piggy"],
  [/용돈/, "wallet"],
];

/** 맞는 규칙이 없을 때 (CashFlow.type 별) */
const DEFAULTS: Record<string, CashFlowIconKey> = { INCOME: "wallet", EXPENSE: "receipt", SAVING: "piggy" };

export function autoIconKey(title: string, type: string): CashFlowIconKey {
  const name = title.replace(/\s+/g, "").toLowerCase();
  return RULES.find(([pattern]) => pattern.test(name))?.[1] ?? DEFAULTS[type] ?? "receipt";
}

/** emoji 필드에서 이모지와 구분하는 접두어 */
const PREFIX = "icon:";

export const toStoredIcon = (key: CashFlowIconKey) => `${PREFIX}${key}`;

/** 저장값에서 직접 고른 아이콘 키. 예전에 저장한 이모지·빈 값은 null(자동) */
export function chosenIconKey(stored: string | null | undefined): CashFlowIconKey | null {
  if (!stored?.startsWith(PREFIX)) return null;
  const key = stored.slice(PREFIX.length);
  return Object.prototype.hasOwnProperty.call(CASHFLOW_ICONS, key) ? (key as CashFlowIconKey) : null;
}

/**
 * 화면에서 고른 값을 반영한 저장값. 아이콘 키면 그 값, "자동"(null)이면 골랐던 아이콘만 지운다.
 * 저장돼 있던 이모지는 "자동"으로 저장해도 남는다.
 */
export function nextStoredIcon(current: string | null, choice: string | null): string | null {
  if (chosenIconKey(choice)) return choice;
  return current?.startsWith(PREFIX) ? null : current;
}
