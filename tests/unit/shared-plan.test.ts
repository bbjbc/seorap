// 날짜 계산. 시간대가 다른 PC 에서도 같은 날짜가 나와야 한다.
import { describe, expect, it } from 'vitest';
import {
  addDays,
  addMonths,
  eventAlarmAt,
  instant,
  isBar,
  isDay,
  isTime,
  lastDayOf,
  mondayOf,
  taskAlarmAt,
} from '../../src/shared/plan';
import { planEvent, planTask } from './plan-helpers';

describe('days', () => {
  it('crosses months, years and leap days', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addMonths('2026-12-19', 1)).toBe('2027-01-01');
    expect(addMonths('2027-01-31', -1)).toBe('2026-12-01');
  });

  it('starts the week on Monday', () => {
    expect(mondayOf('2026-12-14')).toBe('2026-12-14');
    expect(mondayOf('2026-12-20')).toBe('2026-12-14');
  });

  it('rejects dates and times that do not exist', () => {
    expect(isDay('2026-02-30')).toBe(false);
    expect(isDay('2026-2-3')).toBe(false);
    expect(isDay('')).toBe(false);
    expect(isTime('24:00')).toBe(false);
    expect(isTime('23:59')).toBe(true);
  });
});

describe('bars', () => {
  it('draws all-day and 24h+ events as bars, but not a short one past midnight', () => {
    expect(isBar(planEvent({ allDay: true }))).toBe(true);
    const trip = { start: '2026-12-18', end: '2026-12-20' };
    expect(isBar(planEvent(trip))).toBe(true);
    const night = { startTime: '22:00', end: '2026-12-20', endTime: '02:00' };
    expect(isBar(planEvent(night))).toBe(false);
  });

  it('does not count the day an event ends at midnight', () => {
    const e = { startTime: '00:00', end: '2026-12-21', endTime: '00:00' };
    expect(lastDayOf(planEvent(e))).toBe('2026-12-20');
    expect(lastDayOf(planEvent({ allDay: true, end: '2026-12-21' }))).toBe(
      '2026-12-21',
    );
  });
});

describe('alarms', () => {
  it('counts back from the start of an event', () => {
    expect(eventAlarmAt(planEvent({ alarm: 10 }))).toBe(
      instant('2026-12-19', '14:50'),
    );
    expect(eventAlarmAt(planEvent({ alarm: 1440 }))).toBe(
      instant('2026-12-18', '15:00'),
    );
    expect(eventAlarmAt(planEvent({ alarm: null }))).toBeNull();
  });

  it('counts from midnight for all-day events', () => {
    expect(eventAlarmAt(planEvent({ allDay: true, alarm: -540 }))).toBe(
      instant('2026-12-19', '09:00'),
    );
    expect(eventAlarmAt(planEvent({ allDay: true, alarm: 180 }))).toBe(
      instant('2026-12-18', '21:00'),
    );
  });

  it('stays quiet for finished and undated to-dos', () => {
    const t = { day: '2026-12-19', alarm: '09:00' };
    expect(taskAlarmAt(planTask(t))).toBe(instant('2026-12-19', '09:00'));
    expect(taskAlarmAt(planTask({ ...t, done: true }))).toBeNull();
    expect(taskAlarmAt(planTask({ ...t, day: null }))).toBeNull();
  });
});
