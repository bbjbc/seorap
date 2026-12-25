// 캘린더에 놓이는 일정·할 일 한 줄. 월 보기의 칸과 주 보기의 '종일' 줄이 함께 쓴다.
import type { CSSProperties } from 'react';
import { openEvent, openTask } from '../plan/actions';
import type { Segment } from '../plan/layout';

/** row 는 격자에서 첫 줄이 몇 번째 행인지 (월 보기는 날짜 숫자가 1행이다). */
export const Chip = ({
  seg,
  row,
  dim,
}: {
  seg: Segment;
  row: number;
  /** 다른 달의 일정을 흐리게 하는 스타일 */
  dim?: CSSProperties;
}) => {
  const style: CSSProperties = {
    ...dim,
    gridColumn: `${seg.from + 1} / span ${seg.days}`,
    gridRow: seg.lane + row,
  };
  const { event, task } = seg;
  if (event) {
    const cls = [
      'cal-chip',
      `c-${event.color}`,
      seg.bar ? 'bar' : '',
      seg.fromPrev ? 'from-prev' : '',
      seg.toNext ? 'to-next' : '',
    ];
    return (
      <button
        type="button"
        className={cls.filter(Boolean).join(' ')}
        style={style}
        title={event.title}
        data-event={event.id}
        onClick={() => openEvent(event)}
      >
        {!event.allDay && !seg.fromPrev && <time>{event.startTime}</time>}
        {event.title}
      </button>
    );
  }
  if (!task) return null;
  return (
    <button
      type="button"
      className={`cal-chip task${task.done ? ' done' : ''}`}
      style={style}
      title={task.title}
      data-task={task.id}
      onClick={() => openTask(task)}
    >
      <i />
      {task.title}
    </button>
  );
};
