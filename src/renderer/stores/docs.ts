// 마크다운 화면 상태. 메인이 정본이고, 바뀔 때마다 통째로 받는다 (features/docs/actions.ts 의 receiveDocs).
import { create } from 'zustand';

export interface DocsView extends Omit<Seorap.DocsState, 'data'> {
  /** 원문. 읽지 못했으면 null */
  source: string | null;
  /** 해석한 HTML. 거르기 전이라 화면에 바로 쓰지 않는다. null 이면 원문을 보여 준다. */
  html: string | null;
}

interface DocsStore {
  /** null 이면 아직 메인에 묻지 않았다. */
  state: DocsView | null;
  setState: (state: DocsView) => void;
}

export const useDocsStore = create<DocsStore>()((set) => ({
  state: null,
  setState: (state) => set({ state }),
}));
