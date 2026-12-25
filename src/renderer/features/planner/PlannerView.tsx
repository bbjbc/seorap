// 주간 플래너: 일~토 일곱 칸과 '날짜 미정', 그리고 지난 날짜에 못 끝낸 할 일.
import { addDays, dayOf, sundayOf } from '../../../shared/plan';
import { IconChevronLeft, IconChevronRight } from '../../components/icons';
import { fmtWeek, weekdayName } from '../../lib/format';
import { useNow } from '../../lib/hooks';
import { useLang, useT } from '../../lib/i18n';
import { usePlannerStore } from '../../stores/planner';
import { useMode } from '../../stores/ui';
import { dayTone, overdueTasks, weekDays } from '../plan/layout';
import { useDayLabels } from '../plan/useDayLabels';
import { TaskCard } from './TaskCard';
import { TaskList } from './TaskList';

export const PlannerView = () => {
  const mode = useMode();
  return (
    <section className="view" id="viewPlanner" hidden={mode !== 'planner'}>
      {mode === 'planner' && <Planner />}
    </section>
  );
};

/** 좁은 창에서 가로로 스크롤될 때 오늘 칸이 처음부터 보이게 한다. */
const reveal = (el: HTMLElement | null): void =>
  el?.scrollIntoView({ inline: 'nearest', block: 'nearest' });

const Planner = () => {
  const t = useT();
  const lang = useLang();
  const tasks = usePlannerStore((s) => s.tasks);
  const setDay = usePlannerStore((s) => s.setPlannerDay);
  const today = dayOf(new Date(useNow(30_000)));
  const day = usePlannerStore((s) => s.plannerDay) ?? today;
  const labelOf = useDayLabels();
  const sunday = sundayOf(day);
  const days = weekDays(sunday);
  const undated = tasks.filter((x) => x.day === null);
  const overdue = overdueTasks(tasks, today);
  const week = tasks.filter((x) => x.day !== null && days.includes(x.day));

  return (
    <>
      <header className="viewbar drag">
        <button
          type="button"
          className="icon-btn"
          title={t('plan.prev_week')}
          onClick={() => setDay(addDays(sunday, -7))}
        >
          <IconChevronLeft />
        </button>
        <button
          type="button"
          className="icon-btn"
          title={t('plan.next_week')}
          onClick={() => setDay(addDays(sunday, 7))}
        >
          <IconChevronRight />
        </button>
        <span className="pane-title">{fmtWeek(sunday, lang)}</span>
        <button
          type="button"
          className="btn ghost small"
          onClick={() => setDay(null)}
        >
          {t('time.this_week')}
        </button>
        {week.length > 0 && (
          <span className="muted" id="weekStat">
            {t('plan.week_done', {
              n: week.filter((x) => x.done).length,
              total: week.length,
            })}
          </span>
        )}
      </header>
      <div className="pl">
        <aside className="pl-side">
          {overdue.length > 0 && (
            <div className="pl-overdue" id="overdue">
              <h4>
                {t('plan.overdue')} <span>{overdue.length}</span>
              </h4>
              <div className="pl-cards">
                {overdue.map((x) => (
                  <TaskCard key={x.id} task={x} showDay />
                ))}
              </div>
            </div>
          )}
          <h4>
            {t('plan.undated')} <span>{undated.length}</span>
          </h4>
          <TaskList day={null} tasks={undated} />
        </aside>
        <div className="pl-days">
          {days.map((d, i) => {
            const list = week.filter((x) => x.day === d);
            const label = labelOf(d);
            const done = list.filter((x) => x.done).length;
            return (
              <section
                key={d}
                ref={d === today ? reveal : undefined}
                className={`pl-day${d === today ? ' today' : ''}`}
              >
                <header
                  className={dayTone(i, label?.holiday)}
                  title={label?.title}
                >
                  {weekdayName(d, lang)}
                  {d === today && ` · ${t('common.today')}`}
                  <b>
                    {Number(d.slice(8))}
                    {label && (
                      <em className={label.holiday ? 'off' : ''}>
                        {label.text}
                      </em>
                    )}
                  </b>
                  <div className="pl-progress">
                    <i
                      style={{
                        width: `${list.length ? (done / list.length) * 100 : 0}%`,
                      }}
                    />
                  </div>
                </header>
                <TaskList day={d} tasks={list} />
              </section>
            );
          })}
        </div>
      </div>
    </>
  );
};
