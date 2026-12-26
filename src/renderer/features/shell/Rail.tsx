// 왼쪽 레일: 모드 전환, 새 버전, 클립보드 저장, 설정.
import iconUrl from '../../../../assets/icon.png';
import {
  IconBoard,
  IconCalendar,
  IconClipboard,
  IconDocs,
  IconDownload,
  IconNotes,
  IconPlanner,
  IconSettings,
  IconVault,
} from '../../components/icons';
import { useT } from '../../lib/i18n';
import { useMode, useUiStore } from '../../stores/ui';
import { useVaultUnlocked } from '../../stores/vault';
import { openSettings } from '../settings/actions';
import { advanceUpdate, updateLabel, updateTitle } from '../update/actions';
import { grabClipboard, setMode } from './actions';

const MODES = [
  {
    mode: 'board',
    Icon: IconBoard,
    label: 'rail.board',
    title: 'rail.board_title',
  },
  {
    mode: 'notes',
    Icon: IconNotes,
    label: 'rail.notes',
    title: 'rail.notes_title',
  },
  {
    mode: 'calendar',
    Icon: IconCalendar,
    label: 'rail.calendar',
    title: 'rail.calendar_title',
  },
  {
    mode: 'planner',
    Icon: IconPlanner,
    label: 'rail.planner',
    title: 'rail.planner_title',
  },
  {
    mode: 'docs',
    Icon: IconDocs,
    label: 'rail.docs',
    title: 'rail.docs_title',
  },
  {
    mode: 'vault',
    Icon: IconVault,
    label: 'rail.vault',
    title: 'rail.vault_title',
  },
] as const;

export const Rail = () => {
  const t = useT();
  const mode = useMode();
  const unlocked = useVaultUnlocked();
  const update = useUiStore((s) => s.update);

  return (
    <nav className="rail drag">
      <div className="rail-logo">
        <img src={iconUrl} alt="" />
      </div>
      {MODES.map((m) => (
        <button
          key={m.mode}
          type="button"
          className={`rail-btn nodrag${mode === m.mode ? ' active' : ''}`}
          data-mode={m.mode}
          title={t(m.title)}
          onClick={() => setMode(m.mode)}
        >
          <m.Icon />
          <span>{t(m.label)}</span>
          {m.mode === 'vault' && (
            <i className="rail-dot" id="vaultDot" hidden={!unlocked} />
          )}
        </button>
      ))}
      <div className="rail-spacer" />
      <button
        type="button"
        className="rail-btn nodrag update"
        id="railUpdate"
        hidden={!update}
        disabled={update?.phase === 'downloading'}
        title={update ? updateTitle(update, t) : ''}
        onClick={advanceUpdate}
      >
        <IconDownload />
        <span id="railUpdateLabel">
          {update ? updateLabel(update, t) : t('rail.update')}
        </span>
        <i className="rail-dot accent" />
      </button>
      <button
        type="button"
        className="rail-btn nodrag"
        id="railGrab"
        title={t('rail.clipboard_title')}
        onClick={() => void grabClipboard()}
      >
        <IconClipboard />
        <span>{t('rail.clipboard')}</span>
      </button>
      <button
        type="button"
        className="rail-btn nodrag"
        id="railSettings"
        title={t('rail.settings_title')}
        onClick={() => void openSettings()}
      >
        <IconSettings />
        <span>{t('rail.settings')}</span>
      </button>
    </nav>
  );
};
