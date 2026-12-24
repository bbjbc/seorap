// 일정·할 일을 고치고 입력 창을 여닫는 동작. 캘린더와 플래너가 함께 쓴다.
import { api } from '../../lib/api';
import { t } from '../../lib/i18n';
import { usePlannerStore } from '../../stores/planner';
import { useUiStore } from '../../stores/ui';
import { flash } from '../overlays/actions';
import { confirmDialog } from '../prompt/actions';
import { setMode } from '../shell/actions';
import {
  type Draft,
  eventDraft,
  newDraft,
  type Preset,
  taskDraft,
  toEventInput,
  toTaskInput,
} from './draft';

let seq = 0;

const openForm = (draft: Draft): void =>
  useUiStore.getState().setPlanForm({ seq: ++seq, draft });

export const openNew = (kind: Seorap.PlanKind, preset?: Preset): void =>
  openForm(newDraft(kind, preset));
export const openEvent = (e: Seorap.PlanEvent): void => openForm(eventDraft(e));
export const openTask = (x: Seorap.PlanTask): void => openForm(taskDraft(x));
export const closeForm = (): void => useUiStore.getState().setPlanForm(null);

/** 디스크에 못 쓰면 알려 주고 false. 화면은 메인이 돌려주는 목록만 그리므로 옛 상태로 남는다. */
async function save(run: () => Promise<unknown>): Promise<boolean> {
  try {
    await run();
    return true;
  } catch (err) {
    console.error(err);
    flash(t('flash.save_failed'));
    return false;
  }
}

export const saveDraft = (d: Draft): Promise<boolean> =>
  save(() =>
    d.kind === 'event'
      ? api.planner.saveEvent(toEventInput(d))
      : api.planner.saveTask(toTaskInput(d)),
  );

export const addTask = (title: string, day: string | null): Promise<boolean> =>
  save(() => api.planner.saveTask({ title, day }));
export const toggleTask = (x: Seorap.PlanTask): Promise<boolean> =>
  save(() => api.planner.saveTask({ id: x.id, done: !x.done }));
export const moveTask = (id: string, day: string | null): Promise<boolean> =>
  save(() => api.planner.saveTask({ id, day }));

export async function confirmRemove(d: Draft): Promise<void> {
  const { id, kind } = d;
  if (!id) return;
  const ok = await confirmDialog(
    t('plan.delete_title', { name: d.title.trim() || t('common.untitled') }),
    t('plan.delete_desc'),
  );
  if (ok && (await save(() => api.planner.remove(kind, id)))) closeForm();
}

/** 알림 창의 '열기'. 이미 입력 창이 열려 있으면 쓰던 내용을 덮지 않고 화면만 옮긴다. */
export function openRef(ref: Seorap.PlanRef): void {
  const s = usePlannerStore.getState();
  const free = useUiStore.getState().planForm === null;
  if (ref.kind === 'task') {
    setMode('planner');
    const task = s.tasks.find((x) => x.id === ref.id);
    if (task?.day) s.setPlannerDay(task.day);
    if (task && free) openTask(task);
    return;
  }
  setMode('calendar');
  const event = s.events.find((x) => x.id === ref.id);
  if (event) s.setCalendarDay(event.start);
  if (event && free) openEvent(event);
}
