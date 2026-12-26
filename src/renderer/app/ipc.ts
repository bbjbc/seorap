// 메인 → 렌더러 이벤트 구독. 한 번만 설치하고, 스토어와 액션으로 흘려보낸다.

import { loadDocs, receiveDocs } from '../features/docs/actions';
import {
  cancelDelete,
  openDetail,
  softDelete,
} from '../features/items/actions';
import {
  confirmDeleteNote,
  flushNoteSave,
  newNote,
  openNote,
} from '../features/notes/actions';
import { editorHandle } from '../features/notes/handles';
import { evaluateStarNudge } from '../features/nudge/actions';
import { flash } from '../features/overlays/actions';
import { openRef } from '../features/plan/actions';
import { promptRename, promptTags } from '../features/prompt/item-prompts';
import { openSettings } from '../features/settings/actions';
import { setMode } from '../features/shell/actions';
import { showUpdate } from '../features/update/actions';
import {
  flushVaultSave,
  onVaultLocked,
  refreshVault,
} from '../features/vault/actions';
import { api } from '../lib/api';
import { useBoardStore } from '../stores/board';
import { findItem, useItemsStore } from '../stores/items';
import { useNotesStore } from '../stores/notes';
import { usePlannerStore } from '../stores/planner';
import { useSettingsStore } from '../stores/settings';
import { useUiStore } from '../stores/ui';

export async function loadAllItems(): Promise<void> {
  const items = await api.listItems();
  // 열려 있는 긴 메모가 잘린 글로 바뀌면 그대로 저장될 수 있다. 전체를 읽어 함께 넣는다.
  const { noteId } = useNotesStore.getState();
  const open = items.find((i) => i.id === noteId && i.truncated);
  if (open) {
    open.text = await api.fullText(open.id);
    open.truncated = false;
  }
  useItemsStore.getState().setAll(items);
  evaluateStarNudge();
}

function onItemsChanged(evt: Seorap.ItemsChangedEvent): void {
  const items = useItemsStore.getState();
  switch (evt.type) {
    case 'reload':
      void loadAllItems();
      return;
    case 'add':
      // 방금 지운 것과 같은 내용을 다시 저장하면 메인은 "이미 있다"고 답한다. 삭제를 취소해 준다.
      cancelDelete(evt.item.id);
      items.add(evt.item);
      evaluateStarNudge();
      return;
    case 'update': {
      const prev = findItem(evt.item.id);
      if (!prev) return;
      // 열린 메모의 본문은 여기가 정본이다. 메인이 보낸 것으로 덮으면 타이핑 중 저장 응답이 돌아오며
      // 글자가 되돌아가고, 긴 메모는 앞부분만 남는다.
      const keepText = useNotesStore.getState().noteId === evt.item.id;
      items.replace(
        keepText
          ? { ...evt.item, text: prev.text, truncated: prev.truncated }
          : evt.item,
      );
      return;
    }
    case 'remove': {
      items.remove(evt.ids);
      useBoardStore.getState().deselect(evt.ids);
      const notes = useNotesStore.getState();
      if (notes.noteId && evt.ids.includes(notes.noteId)) notes.setNoteId(null);
      const ui = useUiStore.getState();
      if (ui.detailId && evt.ids.includes(ui.detailId)) ui.closeDetail();
      return;
    }
  }
}

function onUiAction(msg: Seorap.UiAction): void {
  const ids = msg.ids ?? [];
  const first = ids[0];
  switch (msg.action) {
    case 'settings':
      void openSettings();
      break;
    case 'newNote':
      setMode('notes');
      void newNote();
      break;
    case 'openNote':
      setMode('notes');
      if (first) openNote(first);
      break;
    case 'detail':
      if (first) openDetail(first);
      break;
    case 'tags':
      void promptTags(ids);
      break;
    case 'rename':
      if (first) void promptRename(first);
      break;
    case 'delete':
      // 메모는 편집기의 휴지통 버튼과 똑같이 한 번 묻는다. 보드 항목은 되돌리기 막대가 있어 바로 지운다.
      if (first && ids.length === 1 && findItem(first)?.note)
        void confirmDeleteNote(first);
      else softDelete(ids);
      break;
  }
}

function onWindowShown(): void {
  const { mode } = useUiStore.getState();
  if (mode === 'notes' && useNotesStore.getState().noteId)
    editorHandle.get()?.focus();
  if (mode === 'vault') void refreshVault();
  if (mode === 'docs') void loadDocs();
}

export function subscribeIpc(): () => void {
  const offs: Seorap.Unsubscribe[] = [
    api.onItemsChanged(onItemsChanged),
    api.onUiAction(onUiAction),
    api.onFlash((m) => flash(m.text)),
    api.onWindowShown(onWindowShown),
    api.onFlush(() => {
      flushNoteSave();
      void flushVaultSave();
    }),
    api.onSettingsChanged((s) => useSettingsStore.getState().apply(s)),
    api.vault.onLocked(({ reason }) => onVaultLocked(reason)),
    api.onUpdateChanged(showUpdate),
    api.planner.onChanged((d) => usePlannerStore.getState().setData(d)),
    api.planner.onOpen(openRef),
    api.docs.onChanged((s) => void receiveDocs(s)),
    api.docs.onShow(() => {
      // 쓰던 것이 있는 입력 창은 그대로 두고, 보기만 하는 창은 닫는다.
      const ui = useUiStore.getState();
      ui.closeDetail();
      ui.setSettingsOpen(false);
      ui.setSwitcherOpen(false);
      setMode('docs');
    }),
  ];
  return () => {
    for (const off of offs) off();
  };
}
