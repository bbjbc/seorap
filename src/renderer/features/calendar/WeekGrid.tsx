// 주 보기. 위에는 하루 종일·여러 날 일정과 할 일, 아래에는 24시간 시간표.
import { type MouseEvent, useEffect, useRef } from 'react';
import { DAY_MIN, dayOf, fromMin, isBar } from '../../../shared/plan';
import { weekdayName } from '../../lib/format';
import { useLang, useT } from '../../lib/i18n';
import { usePlannerStore } from '../../stores/planner';
import { openEvent, openNew } from '../plan/actions';
import { dayBlocks, dayTone, weekDays, weekSegments } from '../plan/layout';
import { useDayLabels } from '../plan/useDayLabels';
import { Chip } from './Chip';

const HOUR_PX = 44;
const px = (min: number): number => (min / 60) * HOUR_PX;
/** 처음 열었을 때 맨 위에 보일 시각 */
const FIRST_HOUR = 8;
const SNAP_MIN = 30;
const HOURS = Array.from({ length: 24 }, (_, i) => i);

export const WeekGrid = ({ sunday, now }: { sunday: string; now: number }) => {
  const t = useT();
  const lang = useLang();
  const events = usePlannerStore((s) => s.events);
  const tasks = usePlannerStore((s) => s.tasks);
  const ref = useRef<HTMLDivElement | null>(null);
  const labelOf = useDayLabels();
  const days = weekDays(sunday);
  const date = new Date(now);
  const today = dayOf(date);
  // 시간이 정해진 일정은 아래 시간표에 있으니 위에는 막대와 할 일만 둔다.
  const top = weekSegments(sunday, events.filter(isBar), tasks);

  useEffect(() => {
    if (ref.current) ref.current.scrollTop = px(FIRST_HOUR * 60) - 8;
  }, []);

  const addAt = (day: string, e: MouseEvent<HTMLDivElement>): void => {
    const y = e.clientY - e.currentTarget.getBoundingClientRect().top;
    const min = Math.floor(((y / HOUR_PX) * 60) / SNAP_MIN) * SNAP_MIN;
    openNew('event', {
      day,
      time: fromMin(Math.min(Math.max(min, 0), DAY_MIN - SNAP_MIN)).time,
    });
  };

  return (
    <div className="wk" ref={ref}>
      <div className="wk-top">
        <div className="wk-row wk-head">
          <span />
          {days.map((d, i) => {
            const label = labelOf(d);
            return (
              <div
                key={d}
                className={`${d === today ? 'today ' : ''}${dayTone(i, label?.holiday)}`}
                title={label?.title}
              >
                {weekdayName(d, lang)}
                <b>{Number(d.slice(8))}</b>
                {label && (
                  <em className={label.holiday ? 'off' : ''}>{label.text}</em>
                )}
              </div>
            );
          })}
        </div>
        <div className="wk-row wk-allday">
          <span>{t('plan.all_day_short')}</span>
          <div className="wk-lanes">
            {top.map((s) => (
              <Chip key={s.key} seg={s} row={1} />
            ))}
          </div>
        </div>
      </div>
      <div className="wk-row wk-grid" style={{ height: 24 * HOUR_PX }}>
        <div className="wk-hours">
          {HOURS.slice(1).map((h) => (
            <span key={h} style={{ top: h * HOUR_PX }}>
              {String(h).padStart(2, '0')}:00
            </span>
          ))}
        </div>
        {days.map((d) => (
          <div
            key={d}
            className="wk-day"
            data-day={d}
            onClick={(e) => addAt(d, e)}
          >
            {dayBlocks(d, events).map((b) => (
              <button
                key={b.event.id}
                type="button"
                className={`wk-block c-${b.event.color}`}
                data-event={b.event.id}
                title={b.event.title}
                style={{
                  top: px(b.top),
                  height: px(b.height) - 2,
                  left: `calc(${(b.col / b.cols) * 100}% + 2px)`,
                  width: `calc(${100 / b.cols}% - 4px)`,
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  openEvent(b.event);
                }}
              >
                {b.event.title}
                {b.height >= 45 && (
                  <small>
                    {b.event.startTime} – {b.event.endTime}
                  </small>
                )}
              </button>
            ))}
            {d === today && (
              <div
                className="wk-now"
                style={{ top: px(date.getHours() * 60 + date.getMinutes()) }}
              />
            )}
          </div>
        ))}
      </div>
    </div>
  );
};
