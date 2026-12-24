// 하루치(또는 날짜 미정) 할 일 목록. 다른 날의 할 일을 끌어다 놓을 수 있고, 아래에서 바로 추가한다.
import { type DragEvent, useEffect, useRef, useState } from 'react';
import { focusOnMount } from '../../lib/dom';
import { useT } from '../../lib/i18n';
import { addTask, moveTask } from '../plan/actions';
import { isTaskDrag, TASK_DRAG_MIME } from '../plan/drag';
import { TaskCard } from './TaskCard';

interface Props {
  day: string | null;
  tasks: readonly Seorap.PlanTask[];
}

export const TaskList = ({ day, tasks }: Props) => {
  const [over, setOver] = useState(false);
  const onDragOver = (e: DragEvent<HTMLDivElement>): void => {
    if (!isTaskDrag(e.dataTransfer)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    setOver(true);
  };
  const onDragLeave = (e: DragEvent<HTMLDivElement>): void => {
    // 목록 안의 카드 위로 옮겨 간 것은 나간 것이 아니다.
    const to = e.relatedTarget;
    if (!(to instanceof Node && e.currentTarget.contains(to))) setOver(false);
  };
  const onDrop = (e: DragEvent<HTMLDivElement>): void => {
    setOver(false);
    const id = e.dataTransfer.getData(TASK_DRAG_MIME);
    if (!id) return;
    e.preventDefault();
    if (!tasks.some((x) => x.id === id)) void moveTask(id, day);
  };
  return (
    <div
      className={`pl-list${over ? ' over' : ''}`}
      data-day={day ?? 'undated'}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      <div className="pl-cards">
        {tasks.map((x) => (
          <TaskCard key={x.id} task={x} />
        ))}
      </div>
      <AddTask day={day} />
    </div>
  );
};

const AddTask = ({ day }: { day: string | null }) => {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  // 아직 저장하지 않은 글. 화면이 사라질 때도 읽어야 해서 ref 로도 들고 있는다.
  const unsaved = useRef('');
  const edit = (text: string): void => {
    unsaved.current = text;
    setTitle(text);
  };

  // 단축키로 다른 화면에 가면 blur 없이 입력칸이 사라진다. 쓰던 글은 그때 저장한다.
  useEffect(
    () => () => {
      const text = unsaved.current.trim();
      unsaved.current = '';
      if (text) void addTask(text, day);
    },
    [day],
  );

  const add = async (): Promise<void> => {
    const text = unsaved.current.trim();
    edit('');
    // 저장하지 못했으면 쓴 글을 되돌려 놓는다.
    if (text && !(await addTask(text, day))) {
      edit(text);
      setOpen(true);
    }
  };
  if (!open)
    return (
      <button type="button" className="pl-add" onClick={() => setOpen(true)}>
        {t(day ? 'plan.add' : 'plan.add_task')}
      </button>
    );
  return (
    <input
      ref={focusOnMount}
      className="pl-add"
      value={title}
      maxLength={200}
      placeholder={t('plan.task_ph')}
      spellCheck={false}
      onChange={(e) => edit(e.target.value)}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === 'Enter') {
          e.preventDefault();
          void add(); // 입력칸은 열어 둔다. 이어서 여러 개를 적을 수 있다.
        } else if (e.key === 'Escape') {
          e.stopPropagation(); // 창까지 숨기지 않는다
          edit('');
          setOpen(false);
        }
      }}
      onBlur={() => {
        setOpen(false);
        void add();
      }}
    />
  );
};
