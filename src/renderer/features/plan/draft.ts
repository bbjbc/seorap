// 입력 창의 값과 검증. 화면(PlanModal)에서 떼어 내 단위 테스트가 직접 훑는다.
import {
  DAY_MIN,
  dayOf,
  eventAlarmAt,
  fromMin,
  isDay,
  isTime,
  spanOf,
  taskAlarmAt,
  toMin,
} from '../../../shared/plan';

export interface Draft {
  kind: Seorap.PlanKind;
  id: string | null;
  title: string;
  start: string;
  startTime: string;
  end: string;
  endTime: string;
  allDay: boolean;
  /** 시작을 옮길 때 유지할 길이(분). 하루 종일이면 날짜 차이만 쓴다. */
  length: number;
  alarm: number | null;
  color: Seorap.PlanColor;
  /** 할 일: 날짜 미정 */
  undated: boolean;
  taskAlarmOn: boolean;
  taskAlarm: string;
  link: string | null;
}

export interface Preset {
  day?: string;
  time?: string;
}

const HOUR = 60;
/** 알림 선택지(분). 하루 종일은 자정이 기준이다. */
export const ALARMS = [0, 10, 60, DAY_MIN] as const;
export const ALL_DAY_ALARMS = [-9 * HOUR, 3 * HOUR] as const;
const DEFAULT_ALARM = 10;

/** 새 일정은 다음 정시부터 한 시간. 밤 11시가 넘었으면 내일 0시가 된다. */
export function newDraft(
  kind: Seorap.PlanKind,
  preset: Preset = {},
  now = new Date(),
): Draft {
  const next = toMin(dayOf(now)) + (now.getHours() + 1) * HOUR;
  const start =
    preset.day === undefined
      ? next
      : toMin(preset.day, preset.time ?? fromMin(next).time);
  const s = fromMin(start);
  const e = fromMin(start + HOUR);
  return {
    kind,
    id: null,
    title: '',
    start: kind === 'task' ? (preset.day ?? dayOf(now)) : s.day,
    startTime: s.time,
    end: e.day,
    endTime: e.time,
    allDay: false,
    length: HOUR,
    alarm: DEFAULT_ALARM,
    color: 'blue',
    undated: false,
    taskAlarmOn: false,
    taskAlarm: '09:00',
    link: null,
  };
}

export function eventDraft(e: Seorap.PlanEvent): Draft {
  return {
    ...newDraft('event'),
    id: e.id,
    title: e.title,
    start: e.start,
    startTime: e.startTime,
    end: e.end,
    endTime: e.endTime,
    allDay: e.allDay,
    length: Math.max(toMin(e.end, e.endTime) - toMin(e.start, e.startTime), 0),
    alarm: e.alarm,
    color: e.color,
    link: e.link,
  };
}

export function taskDraft(t: Seorap.PlanTask): Draft {
  const base = newDraft('task');
  return {
    ...base,
    id: t.id,
    title: t.title,
    start: t.day ?? base.start,
    undated: t.day === null,
    taskAlarmOn: t.alarm !== null,
    taskAlarm: t.alarm ?? base.taskAlarm,
    link: t.link,
  };
}

/** 시작을 바꾸면 길이를 유지한 채 끝도 따라간다. 날짜를 치는 도중의 빈 값에는 손대지 않는다. */
export function setStart(
  d: Draft,
  patch: { start?: string; startTime?: string },
): Draft {
  const next = { ...d, ...patch };
  if (!isDay(next.start) || !isTime(next.startTime)) return next;
  const end = toMin(next.start, next.startTime) + d.length;
  if (end >= toMin('9999-12-31')) return next;
  const e = fromMin(end);
  return { ...next, end: e.day, endTime: e.time };
}

export function setEnd(
  d: Draft,
  patch: { end?: string; endTime?: string },
): Draft {
  const next = { ...d, ...patch };
  if (![next.start, next.end].every(isDay)) return next;
  if (![next.startTime, next.endTime].every(isTime)) return next;
  const length =
    toMin(next.end, next.endTime) - toMin(next.start, next.startTime);
  return length > 0 ? { ...next, length } : next;
}

/** 하루 종일을 켜고 끄면 알림 선택지가 달라져서 기본값으로 되돌린다. '없음'은 그대로 둔다. */
export function setAllDay(d: Draft, allDay: boolean): Draft {
  const alarm =
    d.alarm === null ? null : allDay ? ALL_DAY_ALARMS[0] : DEFAULT_ALARM;
  const next = { ...d, allDay, alarm };
  // 종일일 때 같은 날로 줄여 놓았으면 시각만으로는 끝이 시작보다 빠를 수 있다.
  if (!allDay && isDay(d.start) && isDay(d.end)) {
    const { from, to } = spanOf(next);
    if (to <= from) {
      const e = fromMin(from + HOUR);
      return { ...next, end: e.day, endTime: e.time, length: HOUR };
    }
  }
  return next;
}

export type DraftError = 'title' | 'date' | 'order';

export function draftError(d: Draft): DraftError | null {
  if (!d.title.trim()) return 'title';
  if (d.kind === 'task') {
    if (d.undated) return null;
    return isDay(d.start) && (!d.taskAlarmOn || isTime(d.taskAlarm))
      ? null
      : 'date';
  }
  if (!isDay(d.start) || !isDay(d.end)) return 'date';
  if (!d.allDay && (!isTime(d.startTime) || !isTime(d.endTime))) return 'date';
  const { from, to } = spanOf(d);
  return to > from ? null : 'order';
}

/** 하루 종일로 저장할 때 시각 칸이 비어 있으면 기본 시각을 채운다. */
export const toEventInput = (d: Draft): Seorap.PlanEventInput => ({
  ...(d.id ? { id: d.id } : {}),
  title: d.title.trim(),
  start: d.start,
  end: d.end,
  allDay: d.allDay,
  startTime: isTime(d.startTime) ? d.startTime : '09:00',
  endTime: isTime(d.endTime) ? d.endTime : '10:00',
  alarm: d.alarm,
  color: d.color,
  link: d.link,
});

export const toTaskInput = (d: Draft): Seorap.PlanTaskInput => ({
  ...(d.id ? { id: d.id } : {}),
  title: d.title.trim(),
  day: d.undated ? null : d.start,
  alarm: !d.undated && d.taskAlarmOn ? d.taskAlarm : null,
  link: d.link,
});

/** 알림을 골랐는데 그 시각이 이미 지났는가. 이대로 저장하면 울리지 않는다. */
export function alarmPassed(d: Draft, now: number): boolean {
  if (draftError({ ...d, title: 'x' })) return false;
  const meta = { id: '', createdAt: 0, updatedAt: 0, done: false };
  const at =
    d.kind === 'event'
      ? eventAlarmAt({ ...toEventInput(d), ...meta })
      : taskAlarmAt({
          ...meta,
          title: '',
          day: d.undated ? null : d.start,
          alarm: d.taskAlarmOn ? d.taskAlarm : null,
          link: null,
        });
  return at !== null && at <= now;
}

/** 길이 표시용. 하루 종일은 날짜 수로 센다. */
export function lengthOf(
  d: Draft,
): { days: number; hours: number; minutes: number } | null {
  if (draftError({ ...d, title: 'x' })) return null;
  const { from, to } = spanOf(d);
  const min = to - from;
  return {
    days: Math.floor(min / DAY_MIN),
    hours: Math.floor((min % DAY_MIN) / HOUR),
    minutes: min % HOUR,
  };
}
