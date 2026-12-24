// 플래너의 할 일 한 장. 체크로 완료, 클릭으로 수정, 끌어서 날짜 이동.
import { useState } from 'react';
import { fmtDay, itemTitle } from '../../lib/format';
import { useLang, useT } from '../../lib/i18n';
import { useItemsStore } from '../../stores/items';
import { openAny } from '../items/actions';
import { openTask, toggleTask } from '../plan/actions';
import { TASK_DRAG_MIME } from '../plan/drag';

interface Props {
  task: Seorap.PlanTask;
  /** 밀린 할 일에는 원래 날짜를 붙인다. */
  showDay?: boolean;
}

export const TaskCard = ({ task, showDay = false }: Props) => {
  const t = useT();
  const lang = useLang();
  const [dragging, setDragging] = useState(false);
  const link = useItemsStore((s) =>
    task.link ? s.items.find((i) => i.id === task.link) : undefined,
  );
  return (
    <div
      className={`pl-task${task.done ? ' done' : ''}${dragging ? ' dragging' : ''}`}
      data-task={task.id}
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData(TASK_DRAG_MIME, task.id);
        e.dataTransfer.effectAllowed = 'move';
        setDragging(true);
      }}
      onDragEnd={() => setDragging(false)}
      onClick={() => openTask(task)}
    >
      <input
        type="checkbox"
        checked={task.done}
        aria-label={task.title}
        onClick={(e) => e.stopPropagation()}
        onChange={() => void toggleTask(task)}
      />
      <div className="pl-text">
        <button type="button" className="pl-title">
          {task.title}
        </button>
        {(showDay || task.alarm || link) && (
          <div className="pl-tags">
            {showDay && task.day && (
              <span className="late">{fmtDay(task.day, lang)}</span>
            )}
            {task.alarm && <span className="alarm">⏰ {task.alarm}</span>}
            {link && (
              <button
                type="button"
                className="link"
                title={itemTitle(link)}
                onClick={(e) => {
                  e.stopPropagation();
                  openAny(link.id);
                }}
              >
                🔗 {itemTitle(link) || t('common.untitled')}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
