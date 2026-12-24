import { type DayLabel, dayLabel } from '../../lib/holidays';
import { useLang } from '../../lib/i18n';
import { useSettings } from '../../stores/settings';

/** 한국 달력이라, 직접 고르기 전에는 한국어로 쓸 때만 켠다. */
export function useCalendarMarks(): {
  holidays: boolean;
  observances: boolean;
} {
  const lang = useLang();
  const s = useSettings()?.calendar;
  return {
    holidays: s?.holidays ?? lang === 'ko',
    observances: s?.observances ?? lang === 'ko',
  };
}

/** 날짜 옆에 붙일 공휴일·기념일 이름을 찾는 함수 */
export function useDayLabels(): (day: string) => DayLabel | null {
  const lang = useLang();
  const marks = useCalendarMarks();
  return (day) => dayLabel(day, lang, marks);
}
