// 월 보기. 한 주가 한 줄이고, 여러 날 일정은 그 줄을 가로지르는 막대가 된다.
import { useEffect, useRef, useState } from 'react';
import { weekdayName } from '../../lib/format';
import { useLang, useT } from '../../lib/i18n';
import { usePlannerStore } from '../../stores/planner';
import { openNew } from '../plan/actions';
import {
  fitSegments,
  monthWeeks,
  otherMonthStyle,
  weekDays,
  weekSegments,
} from '../plan/layout';
import { useDayLabels } from '../plan/useDayLabels';
import { Chip } from './Chip';

// calendar.css 의 .mo-week 행 높이와 같아야 한다.
const HEAD_PX = 26;
const ROW_PX = 20;

export const MonthGrid = ({ day, today }: { day: string; today: string }) => {
  const lang = useLang();
  const weeks = monthWeeks(day);
  const ref = useRef<HTMLDivElement | null>(null);
  const [height, setHeight] = useState(0);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setHeight(el.clientHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const rows = Math.max(
    1,
    Math.floor((height / weeks.length - HEAD_PX) / ROW_PX),
  );

  return (
    <div className="mo">
      <div className="mo-head">
        {weekDays(weeks[0] ?? day).map((d, i) => (
          <span key={d} className={i === 0 ? 'sun' : i === 6 ? 'sat' : ''}>
            {weekdayName(d, lang)}
          </span>
        ))}
      </div>
      <div className="mo-body" ref={ref}>
        {height > 0 &&
          weeks.map((w) => (
            <MonthWeek
              key={w}
              sunday={w}
              month={day.slice(0, 7)}
              today={today}
              rows={rows}
            />
          ))}
      </div>
    </div>
  );
};

const MonthWeek = ({
  sunday,
  month,
  today,
  rows,
}: {
  sunday: string;
  month: string;
  today: string;
  rows: number;
}) => {
  const t = useT();
  const events = usePlannerStore((s) => s.events);
  const tasks = usePlannerStore((s) => s.tasks);
  const { shown, hidden } = fitSegments(
    weekSegments(sunday, events, tasks),
    rows,
  );
  const labelOf = useDayLabels();
  const showWeek = (d: string): void => {
    const s = usePlannerStore.getState();
    s.setCalendarDay(d);
    s.setView('week');
  };

  return (
    <div className="mo-week">
      {weekDays(sunday).map((d, i) => {
        const label = labelOf(d);
        const cls = [
          'mo-day',
          d.startsWith(month) ? '' : 'out',
          d === today ? 'today' : '',
          label?.holiday || i === 0 ? 'off' : i === 6 ? 'sat' : '',
        ];
        return (
          <div
            key={d}
            className={cls.filter(Boolean).join(' ')}
            style={{ gridColumn: i + 1 }}
            data-day={d}
            title={label?.title}
            onClick={() => openNew('event', { day: d })}
          >
            <span>{Number(d.slice(8))}</span>
            {label && (
              <em className={label.holiday ? 'off' : ''}>{label.text}</em>
            )}
          </div>
        );
      })}
      {shown.map((s) => (
        <Chip
          key={s.key}
          seg={s}
          row={2}
          dim={otherMonthStyle(s, sunday, month)}
        />
      ))}
      {weekDays(sunday).map((d, i) =>
        hidden[i] ? (
          <button
            key={d}
            type="button"
            className="mo-more"
            style={{
              gridColumn: i + 1,
              gridRow: rows + 1,
              ...otherMonthStyle({ from: i, days: 1 }, sunday, month),
            }}
            onClick={() => showWeek(d)}
          >
            {t('plan.more', { n: hidden[i] })}
          </button>
        ) : null,
      )}
    </div>
  );
};
