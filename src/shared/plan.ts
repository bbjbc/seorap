// 캘린더·플래너가 쓰는 날짜 계산. 메인(알림 시각)과 렌더러(화면)가 같이 쓴다.
// 날짜는 'YYYY-MM-DD', 시각은 'HH:MM' 문자열로 저장한다. PC 의 시간대가 바뀌어도 "19일 오후 3시"는 그대로여야 하기 때문이다.
// 날짜끼리의 계산은 UTC 로 한다. 서머타임이 있는 곳에서도 하루가 항상 1440분이 된다.

export const DAY_MIN = 1440;
const MIN_MS = 60_000;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export const COLORS: readonly Seorap.PlanColor[] = [
  'blue',
  'pink',
  'green',
  'yellow',
];

const pad = (n: number): string => String(n).padStart(2, '0');

/** 이 PC 의 시간대로 본 오늘 날짜 */
export const dayOf = (d: Date): string =>
  `${String(d.getFullYear()).padStart(4, '0')}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const timeOf = (d: Date): string =>
  `${pad(d.getHours())}:${pad(d.getMinutes())}`;

/** 날짜+시각을 비교하고 더할 수 있는 분 단위 숫자로 바꾼다. */
export const toMin = (day: string, time = '00:00'): number =>
  Date.parse(`${day}T${time}Z`) / MIN_MS;

export function fromMin(min: number): { day: string; time: string } {
  const iso = new Date(min * MIN_MS).toISOString();
  return { day: iso.slice(0, 10), time: iso.slice(11, 16) };
}

/** 2월 30일처럼 달력에 없는 날짜는 거른다. */
export function isDay(v: unknown): v is string {
  if (typeof v !== 'string' || !DAY_RE.test(v)) return false;
  const min = toMin(v);
  return Number.isFinite(min) && fromMin(min).day === v;
}
export const isTime = (v: unknown): v is string =>
  typeof v === 'string' && TIME_RE.test(v);

export const addDays = (day: string, n: number): string =>
  fromMin(toMin(day) + n * DAY_MIN).day;
export const daysBetween = (from: string, to: string): number =>
  (toMin(to) - toMin(from)) / DAY_MIN;

/** 월요일 0 … 일요일 6 */
export const weekdayOf = (day: string): number =>
  (new Date(toMin(day) * MIN_MS).getUTCDay() + 6) % 7;
/** 캘린더와 플래너의 한 주는 일요일에 시작한다. */
export const sundayOf = (day: string): string =>
  addDays(day, -((weekdayOf(day) + 1) % 7));

/** 달을 옮긴다. 결과는 그 달 1일. */
export function addMonths(day: string, n: number): string {
  const d = new Date(toMin(`${day.slice(0, 7)}-01`) * MIN_MS);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 10);
}

type Span = Pick<
  Seorap.PlanEvent,
  'start' | 'end' | 'allDay' | 'startTime' | 'endTime'
>;

/** 일정의 시작과 끝(분). 하루 종일이면 마지막 날의 자정까지. */
export function spanOf(e: Span): { from: number; to: number } {
  return e.allDay
    ? { from: toMin(e.start), to: toMin(e.end) + DAY_MIN }
    : { from: toMin(e.start, e.startTime), to: toMin(e.end, e.endTime) };
}

/** 일정이 걸쳐 있는 마지막 날. 자정에 끝나면 그 전날까지로 본다. */
export const lastDayOf = (e: Span): string => fromMin(spanOf(e).to - 1).day;

/** 시간표의 칸이 아니라 날짜를 가로지르는 막대로 그릴 일정인가. 밤을 넘기는 짧은 일정은 칸에 그린다. */
export function isBar(e: Span): boolean {
  const { from, to } = spanOf(e);
  return e.allDay || to - from >= DAY_MIN;
}

/** 이 PC 의 시간대에서 그 날짜·시각이 가리키는 순간. minutes 만큼 벽시계 기준으로 옮긴다. */
export function instant(day: string, time: string, minutes = 0): number {
  const at = fromMin(toMin(day, time) + minutes);
  return new Date(`${at.day}T${at.time}:00`).getTime();
}

export const eventStart = (e: Seorap.PlanEvent): number =>
  instant(e.start, e.allDay ? '00:00' : e.startTime);

/** alarm 은 "시작 몇 분 전". 하루 종일 일정은 자정이 시작이라 당일 오전 9시가 -540 이다. */
export const eventAlarmAt = (e: Seorap.PlanEvent): number | null =>
  e.alarm === null
    ? null
    : instant(e.start, e.allDay ? '00:00' : e.startTime, -e.alarm);

/** 날짜가 없거나 끝낸 할 일은 울리지 않는다. */
export const taskAlarmAt = (t: Seorap.PlanTask): number | null =>
  t.alarm === null || t.day === null || t.done ? null : instant(t.day, t.alarm);
