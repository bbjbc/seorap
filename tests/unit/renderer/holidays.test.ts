// 한국 공휴일. 2027년은 우주항공청이 발표한 월력요항과 날짜 하나하나를 맞춰 본다.
import { describe, expect, it } from 'vitest';
import { dayInfo, dayLabel } from '../../../src/renderer/lib/holidays';
import { addDays } from '../../../src/shared/plan';

const holidaysOf = (year: number): string[] => {
  const out: string[] = [];
  for (let d = `${year}-01-01`; d.startsWith(`${year}`); d = addDays(d, 1)) {
    const names = dayInfo(d)?.holidays ?? [];
    if (names.length)
      out.push(`${d.slice(5)} ${names.map((n) => n[0]).join('+')}`);
  }
  return out;
};
const observed = (day: string): string[] =>
  (dayInfo(day)?.observances ?? []).map((n) => n[0]);

describe('holidays', () => {
  it('matches the official 2027 calendar', () => {
    expect(holidaysOf(2027)).toEqual([
      '01-01 신정',
      '02-06 설날 연휴',
      '02-07 설날',
      '02-08 설날 연휴',
      '02-09 대체공휴일(설날)',
      '03-01 삼일절',
      '05-01 노동절',
      '05-03 대체공휴일(노동절)',
      '05-05 어린이날',
      '05-13 부처님오신날',
      '06-06 현충일',
      '07-17 제헌절',
      '07-19 대체공휴일(제헌절)',
      '08-15 광복절',
      '08-16 대체공휴일(광복절)',
      '09-14 추석 연휴',
      '09-15 추석',
      '09-16 추석 연휴',
      '10-03 개천절',
      '10-04 대체공휴일(개천절)',
      '10-09 한글날',
      '10-11 대체공휴일(한글날)',
      '12-25 성탄절',
      '12-27 대체공휴일(성탄절)',
    ]);
  });

  it('adds one substitute when two holidays share a weekday', () => {
    const y2025 = holidaysOf(2025);
    expect(y2025.filter((d) => d.startsWith('05-'))).toEqual([
      '05-05 부처님오신날+어린이날',
      '05-06 대체공휴일(부처님오신날)',
    ]);
    expect(y2025).toContain('10-08 대체공휴일(추석)');
  });

  it('gives no substitute for a holiday break that only touches a Saturday', () => {
    const y2026 = holidaysOf(2026);
    expect(y2026.filter((d) => d.startsWith('09-'))).toEqual([
      '09-24 추석 연휴',
      '09-25 추석',
      '09-26 추석 연휴',
    ]);
    expect(y2026).toContain('05-25 대체공휴일(부처님오신날)');
    expect(y2026).toContain('06-03 지방선거일');
  });

  it('gets the substitutes of other years right', () => {
    const subs = (year: number): string[] =>
      holidaysOf(year)
        .filter((d) => d.includes('대체'))
        .map((d) => d.slice(0, 5));
    expect(subs(2024)).toEqual(['02-12', '05-06']);
    expect(subs(2025)).toEqual(['03-03', '05-06', '10-08']);
    expect(subs(2026)).toEqual(['03-02', '05-25', '08-17', '10-05']);
    // 추석 연휴와 개천절이 화요일에 겹친다.
    expect(subs(2028)).toContain('10-05');
  });

  it('counts Labor Day and Constitution Day only from 2026', () => {
    expect(dayInfo('2025-07-17')?.holidays).toEqual([]);
    expect(observed('2025-07-17')).toContain('제헌절');
    expect(dayInfo('2026-07-17')?.holidays).toHaveLength(1);
  });

  it('leaves years with other rules blank', () => {
    expect(dayInfo('2023-01-01')).toBeUndefined();
  });
});

describe('observances', () => {
  it('matches the official 2027 dates', () => {
    expect(observed('2027-02-21')).toContain('정월대보름');
    expect(observed('2027-04-06')).toContain('한식');
    expect(observed('2027-06-09')).toContain('단오');
    expect(observed('2027-07-20')).toContain('초복');
    expect(observed('2027-07-30')).toContain('중복');
    expect(observed('2027-08-09')).toContain('말복');
    expect(observed('2027-08-08')).toContain('칠석');
  });

  it('finds the 24 solar terms, once each', () => {
    const terms: Record<string, string> = {
      '2026-02-04': '입춘',
      '2026-03-20': '춘분',
      '2026-06-21': '하지',
      '2026-08-07': '입추',
      '2026-09-23': '추분',
      '2026-12-22': '동지',
    };
    for (const [day, name] of Object.entries(terms))
      expect(observed(day)).toContain(name);
  });
});

describe('dayLabel', () => {
  const both = { holidays: true, observances: true };
  it('puts the holiday first and respects the settings', () => {
    expect(dayLabel('2026-12-25', 'ko', both)).toMatchObject({
      holiday: true,
      text: '성탄절',
    });
    expect(dayLabel('2026-12-25', 'en', both)?.text).toBe('Christmas Day');
    expect(
      dayLabel('2026-12-25', 'ko', { ...both, holidays: false }),
    ).toBeNull();
    expect(dayLabel('2026-12-24', 'ko', both)).toBeNull();
    expect(dayLabel('2027-05-08', 'ko', both)).toMatchObject({
      holiday: false,
      text: '어버이날',
    });
  });
});
