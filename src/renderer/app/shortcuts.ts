// 전역 키보드·붙이기·창 생명주기 처리. 모달이 열려 있으면 Esc 만 받는다.

import {
  boardSearchHandle,
  copyCard,
  selectAllVisible,
} from '../features/board/actions';
import { editDoc, pickDoc, toggleDocSidebar } from '../features/docs/actions';
import { commitDelete, openAny, softDelete } from '../features/items/actions';
import {
  flushNoteSave,
  leaveNote,
  newNote,
  showNoteSidebar,
  toggleNoteSidebar,
} from '../features/notes/actions';
import { closeFind, findStep, openFind } from '../features/notes/find';
import { editorHandle, noteSearchHandle } from '../features/notes/handles';
import { closeForm, openNew } from '../features/plan/actions';
import { cancelPrompt } from '../features/prompt/actions';
import { openSettings } from '../features/settings/actions';
import { grabClipboard, setMode } from '../features/shell/actions';
import {
  flushVaultSave,
  newEntry,
  vaultSearchHandle,
} from '../features/vault/actions';
import { api } from '../lib/api';
import { blurActive, isTyping } from '../lib/dom';
import { useBoardStore } from '../stores/board';
import { useNotesStore } from '../stores/notes';
import { topModal, useUiStore } from '../stores/ui';
import { useVaultStore } from '../stores/vault';

// 숫자는 왼쪽 레일(Rail.tsx)의 위아래 순서와 같다.
const MODE_KEYS: Partial<Record<string, Seorap.Mode>> = {
  '1': 'board',
  '2': 'notes',
  '3': 'calendar',
  '4': 'planner',
  '5': 'docs',
  '6': 'vault',
};

function closeTopModal(): void {
  const ui = useUiStore.getState();
  switch (topModal(ui)) {
    case 'prompt':
      cancelPrompt();
      break;
    case 'detail':
      ui.closeDetail();
      break;
    case 'switcher':
      ui.setSwitcherOpen(false);
      break;
    case 'plan':
      closeForm();
      break;
    case 'settings':
      ui.setSettingsOpen(false);
      break;
    case null:
      break;
  }
}

function onKeyDown(e: KeyboardEvent): void {
  const ui = useUiStore.getState();
  const notes = useNotesStore.getState();
  const open = topModal(ui);

  if (e.key === 'Escape') {
    if (open) {
      closeTopModal();
      return;
    }
    if (isTyping() && document.activeElement !== editorHandle.get()) {
      blurActive();
      return;
    }
    if (notes.find.open) {
      closeFind();
      return;
    }
    void api.hideWindow();
    return;
  }
  if (open) return;

  const mod = e.ctrlKey || e.metaKey;
  // CapsLock 이 켜져 있으면 e.key 가 대문자로 온다.
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  const plain = mod && !e.shiftKey;
  if (plain && key === 'k') {
    e.preventDefault();
    ui.setSwitcherOpen(true);
    return;
  }
  const target = mod ? MODE_KEYS[e.key] : undefined;
  if (target) {
    e.preventDefault();
    setMode(target);
    return;
  }
  if (plain && key === 'n' && ui.mode === 'notes') {
    e.preventDefault();
    showNoteSidebar();
    void newNote();
    return;
  }
  if (
    plain &&
    key === 'n' &&
    (ui.mode === 'calendar' || ui.mode === 'planner')
  ) {
    e.preventDefault();
    openNew(ui.mode === 'calendar' ? 'event' : 'task');
    return;
  }
  if (plain && key === 'n' && ui.mode === 'vault') {
    e.preventDefault();
    // 누르고 있는 동안 빈 항목이 줄줄이 생기지 않게 한다.
    if (!e.repeat && useVaultStore.getState().status?.unlocked) void newEntry();
    return;
  }
  if (mod && e.key === '\\' && ui.mode === 'notes') {
    e.preventDefault();
    toggleNoteSidebar();
    return;
  }
  if (mod && ui.mode === 'docs') {
    const run = { '\\': toggleDocSidebar, o: pickDoc, e: () => void editDoc() }[
      key
    ];
    if (run) {
      e.preventDefault();
      if (!e.repeat) run();
      return;
    }
  }
  if (mod && key === 'f') {
    e.preventDefault();
    if (ui.mode === 'board') boardSearchHandle.get()?.focus();
    else if (ui.mode === 'notes') {
      // 메모가 열려 있으면 그 메모 안에서 찾고, 리스트 검색은 Shift 를 더한다.
      if (notes.noteId && !e.shiftKey) openFind();
      else {
        // 목록 검색은 목록이 보여야 쓸모가 있다.
        showNoteSidebar();
        noteSearchHandle.get()?.focus();
      }
    } else if (ui.mode === 'vault') vaultSearchHandle.get()?.focus();
    return;
  }
  if (
    (e.key === 'F3' || (mod && key === 'g')) &&
    ui.mode === 'notes' &&
    notes.find.open
  ) {
    e.preventDefault();
    findStep(e.shiftKey ? -1 : 1);
    return;
  }
  if (mod && e.key === ',') {
    e.preventDefault();
    void openSettings();
    return;
  }
  if (ui.mode !== 'board' || isTyping()) return;

  const board = useBoardStore.getState();
  if (plain && key === 'v') {
    e.preventDefault();
    void grabClipboard();
    return;
  }
  if (plain && key === 'a') {
    e.preventDefault();
    selectAllVisible();
    return;
  }
  const only = board.selected.size === 1 ? [...board.selected][0] : undefined;
  if (plain && key === 'c' && only) {
    e.preventDefault();
    void copyCard(only);
    return;
  }
  if (e.key === 'Delete' && board.selected.size) {
    e.preventDefault();
    softDelete([...board.selected]);
    return;
  }
  if (e.key === 'Enter' && only) {
    e.preventDefault();
    openAny(only);
  }
}

function onPaste(e: ClipboardEvent): void {
  if (isTyping() || topModal() || useUiStore.getState().mode !== 'board')
    return;
  e.preventDefault();
  void grabClipboard();
}

function onBeforeUnload(): void {
  leaveNote();
  commitDelete();
}

/** 창이 숨겨지면 대기 중인 저장을 바로 반영한다. */
function onVisibilityChange(): void {
  if (!document.hidden) return;
  flushNoteSave();
  void flushVaultSave();
}

export function installGlobalHandlers(): () => void {
  document.addEventListener('keydown', onKeyDown);
  window.addEventListener('paste', onPaste);
  window.addEventListener('beforeunload', onBeforeUnload);
  document.addEventListener('visibilitychange', onVisibilityChange);
  return () => {
    document.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('paste', onPaste);
    window.removeEventListener('beforeunload', onBeforeUnload);
    document.removeEventListener('visibilitychange', onVisibilityChange);
  };
}
