// 캘린더·플래너 상태. 일정과 할 일은 메인이 정본이고, 바뀔 때마다 전체 목록을 받아 통째로 갈아 끼운다.
import { create } from 'zustand';

export type CalendarView = 'month' | 'week';

interface PlannerState {
  events: Seorap.PlanEvent[];
  tasks: Seorap.PlanTask[];
  view: CalendarView;
  /**
   * 캘린더가 보여 주는 달이나 주에 들어 있는 날짜. null 이면 오늘을 따라간다.
   * 며칠씩 켜 두는 앱이라 처음 켠 날짜를 담아 두면 지난주에 멈춘다.
   */
  calendarDay: string | null;
  /** 플래너가 보여 주는 주에 들어 있는 날짜. null 이면 오늘을 따라간다. */
  plannerDay: string | null;

  setData: (d: Seorap.PlannerData) => void;
  setView: (view: CalendarView) => void;
  setCalendarDay: (day: string | null) => void;
  setPlannerDay: (day: string | null) => void;
}

export const usePlannerStore = create<PlannerState>()((set) => ({
  events: [],
  tasks: [],
  view: 'month',
  calendarDay: null,
  plannerDay: null,

  setData: ({ events, tasks }) => set({ events, tasks }),
  setView: (view) => set({ view }),
  setCalendarDay: (calendarDay) => set({ calendarDay }),
  setPlannerDay: (plannerDay) => set({ plannerDay }),
}));
