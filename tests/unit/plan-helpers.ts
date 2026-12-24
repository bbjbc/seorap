// 일정·할 일 테스트용 기본값. 2026-12-19 는 토요일이다.
let seq = 0;

export function planEvent(
  patch: Partial<Seorap.PlanEvent> = {},
): Seorap.PlanEvent {
  const start = patch.start ?? '2026-12-19';
  return {
    id: `e${++seq}`,
    title: 'event',
    start,
    end: start,
    allDay: false,
    startTime: '15:00',
    endTime: '16:00',
    alarm: null,
    color: 'blue',
    link: null,
    createdAt: 0,
    updatedAt: 0,
    ...patch,
  };
}

export function planTask(
  patch: Partial<Seorap.PlanTask> = {},
): Seorap.PlanTask {
  return {
    id: `t${++seq}`,
    title: 'task',
    day: '2026-12-19',
    done: false,
    alarm: null,
    link: null,
    createdAt: 0,
    updatedAt: 0,
    ...patch,
  };
}
