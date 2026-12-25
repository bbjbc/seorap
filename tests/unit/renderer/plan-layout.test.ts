// 캘린더 배치와 입력 창의 날짜 규칙.
import { describe, expect, it } from 'vitest';
import {
  alarmPassed,
  draftError,
  eventDraft,
  newDraft,
  setAllDay,
  setEnd,
  setStart,
  taskDraft,
  toTaskInput,
} from '../../../src/renderer/features/plan/draft';
import {
  dayBlocks,
  fitSegments,
  monthWeeks,
  otherMonthStyle,
  overdueTasks,
  weekSegments,
} from '../../../src/renderer/features/plan/layout';
import { addDays, fromMin, instant, toMin } from '../../../src/shared/plan';
import { planEvent, planTask } from '../plan-helpers';

const MONDAY = '2026-12-14';

describe('monthWeeks', () => {
  it('covers the month in weeks that start on Sunday', () => {
    expect(monthWeeks('2026-12-19')).toEqual([
      '2026-11-29',
      '2026-12-06',
      '2026-12-13',
      '2026-12-20',
      '2026-12-27',
    ]);
    expect(monthWeeks('2026-02-10')).toHaveLength(4);
    expect(monthWeeks('2026-08-01')).toHaveLength(6);
  });
});

describe('weekSegments', () => {
  it('cuts a long event at the week edges', () => {
    const trip = planEvent({
      allDay: true,
      start: '2026-12-19',
      end: '2026-12-22',
    });
    expect(weekSegments(MONDAY, [trip], [])[0]).toMatchObject({
      from: 5,
      days: 2,
      fromPrev: false,
      toNext: true,
    });
    expect(weekSegments('2026-12-21', [trip], [])[0]).toMatchObject({
      from: 0,
      days: 2,
      fromPrev: true,
      toNext: false,
    });
    expect(weekSegments('2026-12-28', [trip], [])).toEqual([]);
  });

  it('stacks what shares a day and reuses free rows', () => {
    const bar = planEvent({ allDay: true, start: MONDAY, end: '2026-12-16' });
    const same = planEvent({ start: '2026-12-15' });
    const free = planEvent({ start: '2026-12-18' });
    const lanes = weekSegments(
      MONDAY,
      [free, same, bar],
      [planTask({ day: '2026-12-15' })],
    ).map((s) => [s.event?.id ?? 'task', s.lane]);
    expect(lanes).toEqual([
      [bar.id, 0],
      [same.id, 1],
      [free.id, 0],
      ['task', 2],
    ]);
  });
});

describe('otherMonthStyle', () => {
  // 2026-12-27(일) ~ 2027-01-02(토)
  const style = (from: number, days: number, month: string): unknown =>
    otherMonthStyle({ from, days }, '2026-12-27', month);

  it('dims only what falls in another month', () => {
    expect(style(3, 1, '2027-01')).toEqual({ opacity: 0.4 });
    expect(style(3, 1, '2026-12')).toBeUndefined();
    expect(style(5, 2, '2027-01')).toBeUndefined();
  });

  it('dims just the far side of an event that crosses the month', () => {
    // 12/30 ~ 1/2
    expect(style(3, 4, '2027-01')).toEqual({
      maskImage: 'linear-gradient(to right, rgb(0 0 0 / 0.4) 50%, #000 50%)',
    });
    expect(style(3, 4, '2026-12')).toEqual({
      maskImage: 'linear-gradient(to left, rgb(0 0 0 / 0.4) 50%, #000 50%)',
    });
  });
});

describe('fitSegments', () => {
  const tasks = Array.from({ length: 4 }, () => planTask({ day: MONDAY }));

  it('shows everything when it fits exactly', () => {
    const r = fitSegments(weekSegments(MONDAY, [], tasks), 4);
    expect(r.shown).toHaveLength(4);
    expect(r.hidden.every((n) => n === 0)).toBe(true);
  });

  it('gives the last row to the "more" label when it does not', () => {
    const r = fitSegments(weekSegments(MONDAY, [], tasks), 3);
    expect(r.shown).toHaveLength(2);
    expect(r.hidden[0]).toBe(2);
  });
});

describe('dayBlocks', () => {
  it('puts overlapping events side by side and gives the rest full width', () => {
    const a = planEvent({ startTime: '10:00', endTime: '12:00' });
    const b = planEvent({ startTime: '11:00', endTime: '13:00' });
    const c = planEvent({ startTime: '12:00', endTime: '14:00' });
    const d = planEvent({ startTime: '16:00', endTime: '17:00' });
    expect(
      dayBlocks('2026-12-19', [d, c, b, a]).map((x) => [x.col, x.cols]),
    ).toEqual([
      [0, 2],
      [1, 2],
      [0, 2],
      [0, 1],
    ]);
  });

  it('splits an event that runs past midnight', () => {
    const e = planEvent({
      startTime: '23:00',
      end: '2026-12-20',
      endTime: '01:00',
    });
    expect(dayBlocks('2026-12-19', [e])[0]).toMatchObject({
      top: 1380,
      height: 60,
    });
    expect(dayBlocks('2026-12-20', [e])[0]).toMatchObject({
      top: 0,
      height: 60,
    });
    expect(dayBlocks('2026-12-21', [e])).toEqual([]);
  });

  it('keeps a very short late event inside the day', () => {
    const e = planEvent({ startTime: '23:55', endTime: '23:59' });
    expect(dayBlocks('2026-12-19', [e])[0]).toMatchObject({
      top: 1410,
      height: 30,
    });
  });
});

describe('random schedules', () => {
  // 씨앗을 고정한 난수라 실패하면 그대로 재현된다.
  let seed = 7;
  const rand = (n: number): number => {
    seed = (seed * 48271) % 2147483647;
    return seed % n;
  };
  const time = (min: number): string => fromMin(min).time;
  const randomEvents = (n: number): Seorap.PlanEvent[] =>
    Array.from({ length: n }, () => {
      const from = toMin(addDays('2026-12-05', rand(24))) + rand(96) * 15;
      const to = from + (rand(4) ? 15 + rand(240) : 1440 * (1 + rand(9)));
      return planEvent({
        start: fromMin(from).day,
        startTime: time(from),
        end: fromMin(to).day,
        endTime: time(to),
        allDay: rand(5) === 0,
      });
    });

  it('never draws two things on top of each other or loses one', () => {
    for (let round = 0; round < 60; round++) {
      const events = randomEvents(25);
      const tasks = Array.from({ length: 8 }, () =>
        planTask({ day: addDays(MONDAY, rand(7)) }),
      );
      const segments = weekSegments(MONDAY, events, tasks);
      const rows = 1 + rand(6);
      const { shown, hidden } = fitSegments(segments, rows);
      for (let col = 0; col < 7; col++) {
        const on = (s: (typeof segments)[number]): boolean =>
          s.from <= col && col < s.from + s.days;
        const lanes = shown.filter(on).map((s) => s.lane);
        // "+n개 더"도 마지막 줄 하나를 차지한다.
        if (hidden[col]) lanes.push(rows - 1);
        expect(new Set(lanes).size).toBe(lanes.length);
        expect(Math.max(0, ...lanes)).toBeLessThan(rows);
        expect(shown.filter(on).length + (hidden[col] ?? 0)).toBe(
          segments.filter(on).length,
        );
      }
      for (let i = 0; i < 7; i++) {
        const blocks = dayBlocks(addDays(MONDAY, i), events);
        for (const a of blocks) {
          expect(a.col).toBeLessThan(a.cols);
          expect(a.top + a.height).toBeLessThanOrEqual(1440);
          for (const b of blocks) {
            const overlap =
              a !== b && a.top < b.top + b.height && b.top < a.top + a.height;
            if (overlap) expect([a.col, a.cols]).not.toEqual([b.col, b.cols]);
            if (overlap) expect(a.cols).toBe(b.cols);
          }
        }
      }
    }
  });
});

it('overdueTasks lists unfinished past to-dos, oldest first', () => {
  const old = planTask({ day: '2026-12-10' });
  const recent = planTask({ day: '2026-12-18' });
  const list = [
    recent,
    old,
    planTask({ day: '2026-12-10', done: true }),
    planTask({ day: '2026-12-19' }),
    planTask({ day: null }),
  ];
  expect(overdueTasks(list, '2026-12-19')).toEqual([old, recent]);
});

describe('draft', () => {
  const night = new Date(2026, 11, 19, 23, 20);

  it('starts at the next full hour, also around midnight', () => {
    expect(newDraft('event', {}, new Date(2026, 11, 19, 14, 20))).toMatchObject(
      { start: '2026-12-19', startTime: '15:00', endTime: '16:00' },
    );
    expect(newDraft('event', {}, night)).toMatchObject({
      start: '2026-12-20',
      startTime: '00:00',
    });
    expect(newDraft('event', { day: '2026-12-25' }, night).start).toBe(
      '2026-12-25',
    );
    expect(newDraft('task', {}, night).start).toBe('2026-12-19');
  });

  it('moves the end along with the start, across midnight', () => {
    const d = eventDraft(planEvent());
    expect(setStart(d, { startTime: '23:30' })).toMatchObject({
      end: '2026-12-20',
      endTime: '00:30',
    });
    const trip = setEnd(d, { end: '2026-12-21' });
    expect(setStart(trip, { start: '2026-12-25' }).end).toBe('2026-12-27');
  });

  it('remembers the length while a date is half typed', () => {
    const d = setStart(eventDraft(planEvent()), { start: '' });
    expect(d.end).toBe('2026-12-19');
    expect(setStart(d, { start: '2026-12-22' }).end).toBe('2026-12-22');
  });

  it('fixes the end when all-day is turned off', () => {
    const d = eventDraft(
      planEvent({ allDay: true, startTime: '15:00', endTime: '09:00' }),
    );
    const off = setAllDay(d, false);
    expect(draftError(off)).toBeNull();
    expect(off).toMatchObject({ endTime: '16:00', alarm: null });
  });

  it('reports what is wrong', () => {
    const d = eventDraft(planEvent());
    expect(draftError({ ...d, title: ' ' })).toBe('title');
    expect(draftError({ ...d, start: '' })).toBe('date');
    expect(draftError({ ...d, end: '2026-12-18' })).toBe('order');
    expect(draftError({ ...d, end: '2026-12-18', allDay: true })).toBe('order');
    expect(draftError({ ...d, endTime: '', allDay: true })).toBeNull();
  });

  it('drops the alarm of an undated to-do', () => {
    const d = taskDraft(planTask({ alarm: '09:00' }));
    expect(toTaskInput(d).alarm).toBe('09:00');
    expect(toTaskInput({ ...d, undated: true })).toMatchObject({
      day: null,
      alarm: null,
    });
  });

  it('warns when the alarm time is already gone', () => {
    const d = eventDraft(planEvent({ alarm: 10 }));
    expect(alarmPassed(d, instant('2026-12-19', '14:49'))).toBe(false);
    expect(alarmPassed(d, instant('2026-12-19', '14:55'))).toBe(true);
    expect(
      alarmPassed({ ...d, alarm: null }, instant('2026-12-20', '00:00')),
    ).toBe(false);
  });
});
