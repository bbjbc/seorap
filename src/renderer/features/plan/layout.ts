// 일정과 할 일을 캘린더 어디에 놓을지 정한다. DOM 을 모르는 순수 함수라 단위 테스트가 직접 훑는다.
import {
  addDays,
  DAY_MIN,
  daysBetween,
  isBar,
  lastDayOf,
  spanOf,
  sundayOf,
  toMin,
} from '../../../shared/plan';

/** 한 주 안에서 며칠을 차지하는 칸 하나. lane 은 위에서 몇 번째 줄인지. */
export interface Segment {
  key: string;
  event?: Seorap.PlanEvent;
  task?: Seorap.PlanTask;
  bar: boolean;
  /** 그 주의 첫날이 0, 마지막 날이 6 */
  from: number;
  days: number;
  lane: number;
  /** 앞 주에서 이어지거나 다음 주로 이어지는 막대 */
  fromPrev: boolean;
  toNext: boolean;
}

export const weekDays = (weekStart: string): string[] =>
  Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));

/** 그 달을 덮는 주들의 일요일 (4~6개) */
export function monthWeeks(day: string): string[] {
  const month = day.slice(0, 7);
  const out: string[] = [];
  let w = sundayOf(`${month}-01`);
  do {
    out.push(w);
    w = addDays(w, 7);
  } while (w.startsWith(month));
  return out;
}

/** 여러 날 막대 → 시간 순 일정 → 할 일 차례로, 비어 있는 가장 윗줄에 놓는다. */
export function weekSegments(
  weekStart: string,
  events: readonly Seorap.PlanEvent[],
  tasks: readonly Seorap.PlanTask[],
): Segment[] {
  const clip = (first: string, last: string) => {
    const a = daysBetween(weekStart, first);
    const b = daysBetween(weekStart, last);
    if (b < 0 || a > 6) return null;
    const from = Math.max(a, 0);
    return {
      from,
      days: Math.min(b, 6) - from + 1,
      fromPrev: a < 0,
      toNext: b > 6,
    };
  };
  const bars: Omit<Segment, 'lane'>[] = [];
  const timed: Omit<Segment, 'lane'>[] = [];
  // 날짜 문자열 비교로 이 주의 일정만 먼저 고른다. 전부 계산하면 일정이 수천 개일 때 화면이 버벅인다.
  const weekEnd = addDays(weekStart, 6);
  const sorted = events
    .filter((e) => e.start <= weekEnd && e.end >= weekStart)
    .map((e) => ({ e, ...spanOf(e) }))
    .sort((a, b) => a.from - b.from || b.to - a.to);
  for (const { e } of sorted) {
    const bar = isBar(e);
    const pos = clip(e.start, bar ? lastDayOf(e) : e.start);
    if (pos)
      (bar ? bars : timed).push({
        key: `event:${e.id}`,
        event: e,
        bar,
        ...pos,
      });
  }
  const todo: Omit<Segment, 'lane'>[] = [];
  for (const t of tasks) {
    if (!t.day || t.day < weekStart || t.day > weekEnd) continue;
    const pos = clip(t.day, t.day);
    if (pos) todo.push({ key: `task:${t.id}`, task: t, bar: false, ...pos });
  }
  const taken: boolean[][] = [];
  return [...bars, ...timed, ...todo].map((s) => {
    const cols = Array.from({ length: s.days }, (_, i) => s.from + i);
    let lane = 0;
    while (cols.some((c) => taken[lane]?.[c])) lane++;
    const row = taken[lane] ?? [];
    taken[lane] = row;
    for (const c of cols) row[c] = true;
    return { ...s, lane };
  });
}

/**
 * 칸 높이에 rows 줄만 들어갈 때 무엇을 보여 줄지. 넘치는 날은 마지막 줄을 "+n개 더"에 내준다.
 * hidden[요일] 이 그 n 이다.
 */
export function fitSegments(
  segments: readonly Segment[],
  rows: number,
): { shown: Segment[]; hidden: number[] } {
  const daysOf = (s: Segment): number[] =>
    Array.from({ length: s.days }, (_, i) => s.from + i);
  const overflow = new Set(
    segments.filter((s) => s.lane >= rows).flatMap(daysOf),
  );
  const hidden = Array.from({ length: 7 }, () => 0);
  const shown = segments.filter((s) => {
    const ok =
      s.lane < rows - 1 ||
      (s.lane === rows - 1 && !daysOf(s).some((d) => overflow.has(d)));
    if (!ok) for (const d of daysOf(s)) hidden[d] = (hidden[d] ?? 0) + 1;
    return ok;
  });
  return { shown, hidden };
}

/**
 * 월 보기에서 다른 달에 걸친 만큼을 흐리게 하는 스타일. 이 달 안의 것이면 undefined.
 * 한 주에 달은 한 번만 바뀌므로 다른 달은 늘 왼쪽이나 오른쪽 한쪽에 몰려 있다.
 */
export function otherMonthStyle(
  s: Pick<Segment, 'from' | 'days'>,
  weekStart: string,
  month: string,
): { opacity: number } | { maskImage: string } | undefined {
  const out = Array.from(
    { length: s.days },
    (_, i) => !addDays(weekStart, s.from + i).startsWith(month),
  );
  const n = out.filter(Boolean).length;
  if (!n) return undefined;
  if (n === s.days) return { opacity: OTHER_MONTH };
  const side = out[0] ? 'right' : 'left';
  const at = `${(n / s.days) * 100}%`;
  return {
    maskImage: `linear-gradient(to ${side}, rgb(0 0 0 / ${OTHER_MONTH}) ${at}, #000 ${at})`,
  };
}
const OTHER_MONTH = 0.4;

/** 하루 시간표의 칸. top·height 는 분, col/cols 는 겹친 일정끼리 나눠 쓰는 자리. */
export interface Block {
  event: Seorap.PlanEvent;
  top: number;
  height: number;
  col: number;
  cols: number;
}

/** 너무 짧은 일정도 제목 한 줄은 보이게 한다. 겹침도 이 길이로 따진다. */
const MIN_BLOCK = 30;

export function dayBlocks(
  day: string,
  events: readonly Seorap.PlanEvent[],
): Block[] {
  const base = toMin(day);
  const blocks: Block[] = [];
  for (const event of events) {
    if (event.start > day || event.end < day || isBar(event)) continue;
    const { from, to } = spanOf(event);
    const start = Math.max(from - base, 0);
    const end = Math.min(to - base, DAY_MIN);
    if (end <= start) continue;
    const height = Math.max(end - start, MIN_BLOCK);
    const top = Math.min(start, DAY_MIN - height);
    blocks.push({ event, top, height, col: 0, cols: 1 });
  }
  blocks.sort((a, b) => a.top - b.top || b.height - a.height);
  // 서로 이어서 겹치는 일정들을 한 묶음으로 보고, 묶음 안에서 칸을 나눈다.
  let group: Block[] = [];
  let groupEnd = -1;
  const close = (): void => {
    const cols = Math.max(0, ...group.map((b) => b.col)) + 1;
    for (const b of group) b.cols = cols;
    group = [];
  };
  for (const b of blocks) {
    if (b.top >= groupEnd) close();
    const busy = new Set(
      group.filter((g) => g.top + g.height > b.top).map((g) => g.col),
    );
    while (busy.has(b.col)) b.col++;
    group.push(b);
    groupEnd = Math.max(groupEnd, b.top + b.height);
  }
  close();
  return blocks;
}

/** 날짜 숫자의 색. 일요일과 공휴일은 빨강(off), 토요일은 파랑(sat). weekday 는 일요일이 0. */
export const dayTone = (weekday: number, holiday = false): string =>
  holiday || weekday === 0 ? 'off' : weekday === 6 ? 'sat' : '';

/** 지난 날짜에 못 끝낸 할 일. 오래된 것부터. */
export const overdueTasks = (
  tasks: readonly Seorap.PlanTask[],
  today: string,
): Seorap.PlanTask[] =>
  tasks
    .filter((t) => t.day !== null && t.day < today && !t.done)
    .sort((a, b) => (a.day ?? '').localeCompare(b.day ?? ''));
