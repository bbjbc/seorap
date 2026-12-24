/** 할 일을 다른 요일로 끌 때 쓰는 MIME. 파일 드롭 덮개는 이 타입이 있으면 반응하지 않는다. */
export const TASK_DRAG_MIME = 'application/x-seorap-task';

export const isTaskDrag = (dt: DataTransfer | null): boolean =>
  !!dt && Array.from(dt.types).includes(TASK_DRAG_MIME);
