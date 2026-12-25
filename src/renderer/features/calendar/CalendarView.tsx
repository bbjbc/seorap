// 캘린더: 월 보기와 주 보기. 일정과, 날짜가 있는 할 일을 같이 보여 준다.
import { addDays, addMonths, dayOf, sundayOf } from '../../../shared/plan';
import { IconChevronLeft, IconChevronRight } from '../../components/icons';
import { SegControl } from '../../components/SegControl';
import { fmtMonth, fmtWeek } from '../../lib/format';
import { useNow } from '../../lib/hooks';
import { useLang, useT } from '../../lib/i18n';
import { usePlannerStore } from '../../stores/planner';
import { useMode } from '../../stores/ui';
import { openNew } from '../plan/actions';
import { MonthGrid } from './MonthGrid';
import { WeekGrid } from './WeekGrid';

export const CalendarView = () => {
  const mode = useMode();
  return (
    <section className="view" id="viewCalendar" hidden={mode !== 'calendar'}>
      {mode === 'calendar' && <Calendar />}
    </section>
  );
};

const Calendar = () => {
  const t = useT();
  const lang = useLang();
  const view = usePlannerStore((s) => s.view);
  const setView = usePlannerStore((s) => s.setView);
  const setDay = usePlannerStore((s) => s.setCalendarDay);
  const now = useNow(30_000);
  const today = dayOf(new Date(now));
  const day = usePlannerStore((s) => s.calendarDay) ?? today;
  const step = (n: number): void =>
    setDay(view === 'month' ? addMonths(day, n) : addDays(day, n * 7));

  return (
    <>
      <header className="viewbar drag">
        <button
          type="button"
          className="icon-btn"
          id="calPrev"
          title={t(view === 'month' ? 'plan.prev_month' : 'plan.prev_week')}
          onClick={() => step(-1)}
        >
          <IconChevronLeft />
        </button>
        <button
          type="button"
          className="icon-btn"
          id="calNext"
          title={t(view === 'month' ? 'plan.next_month' : 'plan.next_week')}
          onClick={() => step(1)}
        >
          <IconChevronRight />
        </button>
        <span className="pane-title" id="calTitle">
          {view === 'month'
            ? fmtMonth(day, lang)
            : fmtWeek(sundayOf(day), lang)}
        </span>
        <button
          type="button"
          className="btn ghost small"
          onClick={() => setDay(null)}
        >
          {t('common.today')}
        </button>
        <SegControl
          id="calView"
          value={view}
          options={[
            { value: 'month', label: t('plan.month') },
            { value: 'week', label: t('plan.week') },
          ]}
          onChange={setView}
        />
        <div className="spacer" />
        <button
          type="button"
          className="btn primary small"
          id="calNew"
          title={t('plan.new_event_title')}
          onClick={() => openNew('event')}
        >
          {t('plan.add_event')}
        </button>
      </header>
      {view === 'month' ? (
        <MonthGrid day={day} today={today} />
      ) : (
        <WeekGrid sunday={sundayOf(day)} now={now} />
      )}
    </>
  );
};
