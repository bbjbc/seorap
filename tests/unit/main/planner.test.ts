// 일정 저장소와 알림. 실제 임시 폴더에 쓰고, 시계만 가짜로 돌린다.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Planner } from '../../../src/main/planner';
import { type Pending, Reminders } from '../../../src/main/reminders';
import { instant } from '../../../src/shared/plan';

const MIN = 60_000;
let dir: string;
let file: string;
let planner: Planner;

const at = (time: string, day = '2026-12-19'): number => instant(day, time);

const input = (
  patch: Partial<Seorap.PlanEventInput> = {},
): Seorap.PlanEventInput => ({
  title: '회의',
  start: '2026-12-19',
  end: '2026-12-19',
  allDay: false,
  startTime: '15:00',
  endTime: '16:00',
  alarm: 10,
  color: 'blue',
  link: null,
  ...patch,
});

beforeEach(() => {
  vi.useFakeTimers({ now: at('12:00') });
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'seorap-planner-'));
  file = path.join(dir, 'planner.json');
  planner = new Planner(file);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  fs.rmSync(dir, { recursive: true, force: true });
});

const backups = (): string[] =>
  fs.readdirSync(dir).filter((n) => n.includes('.corrupt-'));

describe('storage', () => {
  it('keeps events and to-dos across restarts', () => {
    const e = planner.saveEvent(input({ end: '2026-12-21' }));
    const t = planner.saveTask({ title: '장보기', day: null });
    expect(new Planner(file).get()).toEqual({ events: [e], tasks: [t] });
  });

  it('changes only the fields it is given for a to-do', () => {
    const t = planner.saveTask({ title: '장보기', day: '2026-12-19' });
    const done = planner.saveTask({ id: t?.id, done: true });
    expect(done).toMatchObject({
      title: '장보기',
      day: '2026-12-19',
      done: true,
    });
  });

  it('puts a to-do moved to another day at the bottom, and drops its alarm when undated', () => {
    const a = planner.saveTask({
      title: 'a',
      day: '2026-12-19',
      alarm: '09:00',
    });
    planner.saveTask({ title: 'b', day: '2026-12-20' });
    planner.saveTask({ id: a?.id, day: '2026-12-20' });
    expect(planner.get().tasks.map((t) => t.title)).toEqual(['b', 'a']);
    expect(planner.saveTask({ id: a?.id, day: null })?.alarm).toBeNull();
  });

  it('refuses events that end before they start or have no title', () => {
    expect(() => planner.saveEvent(input({ endTime: '15:00' }))).toThrow();
    expect(() => planner.saveEvent(input({ end: '2026-12-18' }))).toThrow();
    expect(() => planner.saveEvent(input({ title: '  ' }))).toThrow();
    expect(planner.get().events).toEqual([]);
  });

  it('does not bring back an item that was deleted meanwhile', () => {
    const e = planner.saveEvent(input());
    planner.remove('event', e?.id ?? '');
    expect(planner.saveEvent(input({ id: e?.id }))).toBeNull();
    expect(planner.get().events).toEqual([]);
  });

  it('keeps the old state when the disk write fails', () => {
    planner.saveEvent(input());
    vi.spyOn(fs, 'writeFileSync').mockImplementation(() => {
      throw new Error('disk full');
    });
    expect(() => planner.saveEvent(input({ title: 'second' }))).toThrow();
    expect(planner.get().events).toHaveLength(1);
  });

  it('backs up a broken file, and one with entries it cannot read', () => {
    fs.writeFileSync(file, '{oops');
    expect(new Planner(file).get().events).toEqual([]);
    expect(backups()).toHaveLength(1);
    vi.setSystemTime(at('12:01'));
    fs.writeFileSync(
      file,
      JSON.stringify({ events: [{ id: 'x' }], tasks: [] }),
    );
    expect(new Planner(file).get().events).toEqual([]);
    expect(backups()).toHaveLength(2);
  });

  it('refuses to start when the file exists but cannot be read', () => {
    fs.mkdirSync(file);
    expect(() => new Planner(file)).toThrow();
  });
});

describe('reminders', () => {
  let shown: Pending[];
  const start = (p = planner): Reminders => {
    shown = [];
    const r = new Reminders(p, (list) => {
      shown = list;
    });
    r.check();
    return r;
  };
  const ids = (): string[] => shown.map((p) => p.id);

  it('fires at the alarm time, once', () => {
    const r = start();
    const e = r.change(() => planner.saveEvent(input()));
    vi.setSystemTime(at('12:00'));
    vi.advanceTimersByTime(169 * MIN);
    expect(shown).toEqual([]);
    vi.advanceTimersByTime(MIN);
    expect(ids()).toEqual([e?.id]);
    expect(shown[0]?.missed).toBe(false);
    r.dismiss([shown[0]?.key ?? '']);
    vi.advanceTimersByTime(60 * MIN);
    expect(shown).toEqual([]);
  });

  it('comes back ten minutes after a snooze, even across a restart', () => {
    const r = start();
    r.change(() => planner.saveEvent(input()));
    vi.advanceTimersByTime(170 * MIN);
    r.snooze([shown[0]?.key ?? '']);
    expect(shown).toEqual([]);
    r.stop();
    start(new Planner(file));
    vi.advanceTimersByTime(9 * MIN);
    expect(shown).toEqual([]);
    vi.advanceTimersByTime(MIN);
    expect(shown).toHaveLength(1);
  });

  it('shows what was missed while the app was off, but only once', () => {
    planner.saveEvent(input());
    planner.saveTask({ title: '약', day: '2026-12-19', alarm: '18:00' });
    vi.setSystemTime(at('08:00', '2026-12-20'));
    const r = start(new Planner(file));
    expect(shown.map((p) => p.missed)).toEqual([true, true]);
    r.dismiss(shown.map((p) => p.key));
    r.stop();
    start(new Planner(file));
    expect(shown).toEqual([]);
  });

  it('shows an unanswered alert again after a restart', () => {
    const r = start();
    r.change(() => planner.saveEvent(input()));
    vi.advanceTimersByTime(170 * MIN);
    r.stop();
    start(new Planner(file));
    expect(shown).toHaveLength(1);
  });

  it('stays quiet for an event saved after its alarm time', () => {
    vi.setSystemTime(at('14:55'));
    const r = start();
    r.change(() => planner.saveEvent(input()));
    vi.advanceTimersByTime(30 * MIN);
    expect(shown).toEqual([]);
  });

  it('follows an event that moves, and forgets one that is deleted or done', () => {
    const r = start();
    const e = r.change(() => planner.saveEvent(input()));
    r.change(() => planner.saveEvent(input({ id: e?.id, startTime: '15:30' })));
    vi.advanceTimersByTime(170 * MIN);
    expect(shown).toEqual([]);
    r.change(() => planner.remove('event', e?.id ?? ''));
    const t = r.change(() =>
      planner.saveTask({ title: 'x', day: '2026-12-19', alarm: '16:00' }),
    );
    r.change(() => planner.saveTask({ id: t?.id, done: true }));
    vi.advanceTimersByTime(300 * MIN);
    expect(shown).toEqual([]);
  });

  it('keeps a snooze when only the title or colour changes, but not when it moves', () => {
    const r = start();
    const e = r.change(() => planner.saveEvent(input()));
    const ring = (): void => {
      vi.advanceTimersByTime(10 * MIN);
    };
    vi.advanceTimersByTime(170 * MIN);
    r.snooze([shown[0]?.key ?? '']);
    r.change(() => planner.saveEvent(input({ id: e?.id, color: 'pink' })));
    ring();
    expect(shown).toHaveLength(1);
    r.snooze([shown[0]?.key ?? '']);
    r.change(() => planner.saveEvent(input({ id: e?.id, startTime: '10:00' })));
    ring();
    expect(shown).toEqual([]);
  });

  it('refreshes an open alert every minute so its wording stays true', () => {
    const show = vi.fn();
    const r = new Reminders(planner, show);
    r.change(() => planner.saveEvent(input()));
    vi.advanceTimersByTime(170 * MIN);
    show.mockClear();
    vi.advanceTimersByTime(5 * MIN);
    expect(show).toHaveBeenCalledTimes(5);
    r.dismiss([`event:${planner.get().events[0]?.id}`]);
    show.mockClear();
    vi.advanceTimersByTime(5 * MIN);
    expect(show).not.toHaveBeenCalled();
  });

  it('still rings after the clock is set back', () => {
    const r = start();
    r.change(() => planner.saveEvent(input()));
    vi.advanceTimersByTime(170 * MIN);
    r.dismiss([shown[0]?.key ?? '']);
    vi.setSystemTime(at('14:00'));
    r.check();
    vi.advanceTimersByTime(50 * MIN);
    expect(shown).toHaveLength(1);
  });
});
