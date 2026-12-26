// 셸: 레일 + 여섯 뷰(항상 마운트, hidden 으로 전환) + 오버레이 + 모달.
// 이벤트 구독·전역 단축키·부팅은 main.tsx 가 한 번 설치한다. 여기서는 문서 수준 속성만 설정에 맞춘다.
import { useEffect } from 'react';
import { lookup } from '../../shared/locales';
import { BoardView } from '../features/board/BoardView';
import { CalendarView } from '../features/calendar/CalendarView';
import { DetailModal } from '../features/detail/DetailModal';
import { DocsView } from '../features/docs/DocsView';
import { NotesView } from '../features/notes/NotesView';
import { StarNudge } from '../features/nudge/StarNudge';
import { DropOverlay } from '../features/overlays/DropOverlay';
import { Flash } from '../features/overlays/Flash';
import { UndoBar } from '../features/overlays/UndoBar';
import { PlanModal } from '../features/plan/PlanModal';
import { PlannerView } from '../features/planner/PlannerView';
import { PromptModal } from '../features/prompt/PromptModal';
import { SettingsModal } from '../features/settings/SettingsModal';
import { Rail } from '../features/shell/Rail';
import { SwitcherModal } from '../features/switcher/SwitcherModal';
import { VaultView } from '../features/vault/VaultView';
import { useLang } from '../lib/i18n';
import { useSettings } from '../stores/settings';
import { useMode } from '../stores/ui';

export const App = () => {
  const mode = useMode();
  const lang = useLang();
  const settings = useSettings();
  const mono = settings?.notes.mono ?? false;
  const fontSize = settings?.notes.fontSize || 15;

  useEffect(() => {
    document.documentElement.lang = lang;
    document.title = lookup(lang, 'app.name');
  }, [lang]);

  useEffect(() => {
    const root = document.documentElement.style;
    root.setProperty('--editor-font', mono ? 'var(--mono)' : 'var(--font)');
    root.setProperty('--editor-size', `${fontSize}px`);
  }, [mono, fontSize]);

  return (
    <>
      <div
        className="app"
        id="app"
        data-mode={mode}
        data-card={settings?.board.cardSize ?? 'medium'}
      >
        <Rail />
        <BoardView />
        <NotesView />
        <CalendarView />
        <PlannerView />
        <DocsView />
        <VaultView />
      </div>
      <DropOverlay />
      <Flash />
      <StarNudge />
      <UndoBar />
      <SwitcherModal />
      <DetailModal />
      <SettingsModal />
      <PlanModal />
      <PromptModal />
    </>
  );
};
