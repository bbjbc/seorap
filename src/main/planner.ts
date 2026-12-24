// 일정과 할 일 저장소. 데이터 폴더의 planner.json 한 파일에 담는다.
// 보드(index.json)와 파일을 나눠서 '오래된 항목 자동 정리'가 건드릴 수 없다.
import crypto from 'node:crypto';
import fs from 'node:fs';
import {
  COLORS,
  eventAlarmAt,
  isDay,
  isTime,
  spanOf,
  taskAlarmAt,
} from '../shared/plan';

const TITLE_MAX = 200;

/** 울릴 알림 하나. */
export interface Due {
  kind: Seorap.PlanKind;
  id: string;
  at: number;
}

interface PlannerFile {
  events: Seorap.PlanEvent[];
  tasks: Seorap.PlanTask[];
  /** 이 시각까지의 알림은 이미 처리했다. 꺼져 있는 동안 놓친 알림을 여기서부터 센다. */
  alertedUntil: number;
  /** "10분 뒤 다시"로 미룬 알림과, 확인하지 않은 채 종료한 알림. */
  snoozed: Due[];
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}
const num = (v: unknown, or: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? v : or;
const strOrNull = (v: unknown): string | null =>
  typeof v === 'string' && v ? v : null;
const titleOf = (v: unknown): string =>
  typeof v === 'string'
    ? v.replace(/\s+/g, ' ').trim().slice(0, TITLE_MAX)
    : '';

function toEvent(raw: unknown): Seorap.PlanEvent | null {
  if (!isRecord(raw)) return null;
  const { id, start, end, startTime, endTime, color } = raw;
  const title = titleOf(raw['title']);
  if (typeof id !== 'string' || !id || !title) return null;
  if (!isDay(start) || !isDay(end) || !isTime(startTime) || !isTime(endTime))
    return null;
  const alarm = raw['alarm'];
  const e: Seorap.PlanEvent = {
    id,
    title,
    start,
    end,
    allDay: raw['allDay'] === true,
    startTime,
    endTime,
    alarm: typeof alarm === 'number' && Number.isInteger(alarm) ? alarm : null,
    color: COLORS.find((c) => c === color) ?? 'blue',
    link: strOrNull(raw['link']),
    createdAt: num(raw['createdAt'], Date.now()),
    updatedAt: num(raw['updatedAt'], Date.now()),
  };
  const { from, to } = spanOf(e);
  return to > from ? e : null;
}

function toTask(raw: unknown): Seorap.PlanTask | null {
  if (!isRecord(raw)) return null;
  const { id, day, alarm } = raw;
  const title = titleOf(raw['title']);
  if (typeof id !== 'string' || !id || !title) return null;
  if (day !== null && !isDay(day)) return null;
  return {
    id,
    title,
    day,
    done: raw['done'] === true,
    alarm: day !== null && isTime(alarm) ? alarm : null,
    link: strOrNull(raw['link']),
    createdAt: num(raw['createdAt'], Date.now()),
    updatedAt: num(raw['updatedAt'], Date.now()),
  };
}

function toDue(raw: unknown): Due | null {
  if (!isRecord(raw)) return null;
  const { kind, id, at } = raw;
  if ((kind !== 'event' && kind !== 'task') || typeof id !== 'string')
    return null;
  return typeof at === 'number' && Number.isFinite(at)
    ? { kind, id, at }
    : null;
}

function parseList<T>(
  raw: unknown,
  parse: (v: unknown) => T | null,
): { list: T[]; dropped: boolean } {
  if (!Array.isArray(raw)) return { list: [], dropped: raw !== undefined };
  const list = (raw as unknown[])
    .map(parse)
    .filter((v): v is T & {} => v !== null);
  return { list, dropped: list.length !== raw.length };
}

const newId = (): string =>
  Date.now().toString(36) + crypto.randomBytes(3).toString('hex');

export class Planner {
  private data: PlannerFile;

  constructor(private file: string) {
    this.data = this.load();
  }

  /** 저장 폴더를 옮긴 뒤 새 위치의 파일을 다시 읽는다. */
  setFile(file: string): void {
    this.file = file;
    this.data = this.load();
  }

  private load(): PlannerFile {
    const empty: PlannerFile = {
      events: [],
      tasks: [],
      alertedUntil: Date.now(),
      snoozed: [],
    };
    let text: string;
    try {
      text = fs.readFileSync(this.file, 'utf8');
    } catch (err) {
      // 잠김이나 권한 문제를 첫 실행으로 보면 다음 저장 때 일정을 통째로 날린다.
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
      return empty;
    }
    let raw: unknown = null;
    try {
      raw = JSON.parse(text);
    } catch {
      /* 아래에서 백업 */
    }
    if (!isRecord(raw)) {
      this.backup();
      return empty;
    }
    const events = parseList(raw['events'], toEvent);
    const tasks = parseList(raw['tasks'], toTask);
    // 읽지 못한 항목은 다음 저장 때 사라진다. 그 전에 원본을 남겨 둔다.
    if (events.dropped || tasks.dropped) this.backup();
    return {
      events: events.list,
      tasks: tasks.list,
      alertedUntil: num(raw['alertedUntil'], empty.alertedUntil),
      snoozed: parseList(raw['snoozed'], toDue).list,
    };
  }

  private backup(): void {
    try {
      fs.copyFileSync(this.file, `${this.file}.corrupt-${Date.now()}`);
    } catch {
      /* 백업을 못 해도 앱은 뜨게 한다 */
    }
  }

  /** 파일에 쓴 다음에 메모리를 바꾼다. 쓰기에 실패하면 화면과 파일이 같은 옛 상태로 남는다. */
  private commit(patch: Partial<PlannerFile>): void {
    const next = { ...this.data, ...patch };
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ version: 1, ...next }));
    fs.renameSync(tmp, this.file);
    this.data = next;
  }

  // ---------- 조회 ----------
  get(): Seorap.PlannerData {
    return { events: this.data.events, tasks: this.data.tasks };
  }

  event(id: string): Seorap.PlanEvent | undefined {
    return this.data.events.find((e) => e.id === id);
  }
  task(id: string): Seorap.PlanTask | undefined {
    return this.data.tasks.find((t) => t.id === id);
  }

  /** 일정이나 할 일이 연결한 보드·메모 항목. 자동 정리가 지우지 않도록 넘겨준다. */
  linkedIds(): Set<string> {
    return new Set(
      [...this.data.events, ...this.data.tasks]
        .map((x) => x.link)
        .filter((id): id is string => id !== null),
    );
  }

  // ---------- 수정 ----------
  /** id 가 없으면 새로 만들고, 있으면 고친다. 그 사이 지워진 항목이면 null. */
  saveEvent(input: Seorap.PlanEventInput): Seorap.PlanEvent | null {
    const old = input.id ? this.event(input.id) : undefined;
    if (input.id && !old) return null;
    const now = Date.now();
    const next = toEvent({
      createdAt: now,
      ...old,
      ...input,
      id: old?.id ?? newId(),
      updatedAt: now,
    });
    if (!next) throw new Error('invalid event');
    const { events } = this.data;
    this.commit({
      events: old
        ? events.map((e) => (e.id === next.id ? next : e))
        : [...events, next],
      // 알림 시각이 그대로면 "10분 뒤 다시"로 미뤄 둔 알림도 그대로 둔다.
      snoozed:
        old && eventAlarmAt(old) === eventAlarmAt(next)
          ? this.data.snoozed
          : this.withoutSnooze('event', next.id),
    });
    return next;
  }

  saveTask(input: Seorap.PlanTaskInput): Seorap.PlanTask | null {
    const old = input.id ? this.task(input.id) : undefined;
    if (input.id && !old) return null;
    const now = Date.now();
    const next = toTask({
      day: null,
      createdAt: now,
      ...old,
      ...input,
      id: old?.id ?? newId(),
      updatedAt: now,
    });
    if (!next) throw new Error('invalid task');
    const { tasks } = this.data;
    // 목록 순서가 곧 화면 순서다. 다른 날로 옮긴 할 일은 그날의 맨 아래로 간다.
    const stays = old && old.day === next.day;
    this.commit({
      tasks: stays
        ? tasks.map((t) => (t.id === next.id ? next : t))
        : [...tasks.filter((t) => t.id !== next.id), next],
      snoozed:
        old && taskAlarmAt(old) === taskAlarmAt(next)
          ? this.data.snoozed
          : this.withoutSnooze('task', next.id),
    });
    return next;
  }

  remove(kind: Seorap.PlanKind, id: string): void {
    this.commit({
      events:
        kind === 'event'
          ? this.data.events.filter((e) => e.id !== id)
          : this.data.events,
      tasks:
        kind === 'task'
          ? this.data.tasks.filter((t) => t.id !== id)
          : this.data.tasks,
      snoozed: this.withoutSnooze(kind, id),
    });
  }

  // ---------- 알림 ----------
  private withoutSnooze(kind: Seorap.PlanKind, id: string): Due[] {
    return this.data.snoozed.filter((s) => s.kind !== kind || s.id !== id);
  }

  private alarms(): Due[] {
    const out: Due[] = [];
    for (const e of this.data.events) {
      const at = eventAlarmAt(e);
      if (at !== null) out.push({ kind: 'event', id: e.id, at });
    }
    for (const t of this.data.tasks) {
      const at = taskAlarmAt(t);
      if (at !== null) out.push({ kind: 'task', id: t.id, at });
    }
    return out;
  }

  /** now 다음으로 울릴 시각. 없으면 null. */
  nextAt(now: number): number | null {
    const later = [...this.alarms(), ...this.data.snoozed]
      .map((d) => d.at)
      .filter((at) => at > now);
    return later.length ? later.reduce((a, b) => Math.min(a, b)) : null;
  }

  /** 지난번에 본 뒤로 울렸어야 할 알림을 꺼낸다. 한 번 꺼낸 알림은 다시 나오지 않는다. */
  takeDue(now: number): Due[] {
    const { alertedUntil, snoozed } = this.data;
    const late = snoozed.filter((s) => s.at <= now);
    const due = [
      ...this.alarms().filter((d) => d.at > alertedUntil && d.at <= now),
      ...late,
    ].sort((a, b) => a.at - b.at);
    const patch = {
      // PC 시계를 뒤로 돌렸으면 기준점도 같이 돌린다. 안 그러면 그 시각이 다시 올 때까지 울리지 않는다.
      alertedUntil:
        now < alertedUntil - 60_000 ? now : Math.max(now, alertedUntil),
      snoozed: snoozed.filter((s) => s.at > now),
    };
    if (due.length) {
      try {
        this.commit(patch);
      } catch (err) {
        // 기록을 못 남겨도 알림은 띄운다.
        console.error('planner save failed', err);
        this.data = { ...this.data, ...patch };
      }
    } else this.data = { ...this.data, ...patch };
    // 같은 항목이 겹치면 가장 늦은 것 하나만 남긴다.
    return [...new Map(due.map((d) => [`${d.kind}:${d.id}`, d])).values()];
  }

  snooze(list: Due[]): void {
    if (!list.length) return;
    const ids = new Set(list.map((d) => `${d.kind}:${d.id}`));
    this.commit({
      snoozed: [
        ...this.data.snoozed.filter((s) => !ids.has(`${s.kind}:${s.id}`)),
        ...list,
      ],
    });
  }
}
