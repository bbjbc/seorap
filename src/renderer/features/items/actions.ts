// 항목 하나에 대한 공통 동작: 고정, 태그, 복사, 삭제(실행 취소 포함), 열기. 보드·메모·상세 모달이 함께 쓴다.
import { api } from '../../lib/api';
import { t } from '../../lib/i18n';
import { useBoardStore } from '../../stores/board';
import { findItem, type Item, useItemsStore } from '../../stores/items';
import { useNotesStore } from '../../stores/notes';
import { useUiStore } from '../../stores/ui';
import { isDocName } from '../docs/actions';
import { flushNoteSave, openNote } from '../notes/actions';
import { noteRefIds } from '../notes/selectors';
import { flash } from '../overlays/actions';
import { setMode } from '../shell/actions';

export async function togglePin(ids: readonly string[]): Promise<void> {
  const items = ids.map(findItem).filter((i): i is Item => i !== undefined);
  const all = items.every((i) => i.pinned);
  for (const it of items) await api.updateItem(it.id, { pinned: !all });
}

export async function addTag(id: string | null, raw: string): Promise<void> {
  const it = findItem(id);
  const tag = raw.trim().replace(/^#/, '').slice(0, 30);
  if (!it || !tag || it.tags.includes(tag)) return;
  await api.updateItem(it.id, { tags: [...it.tags, tag] });
}

export async function removeTag(id: string | null, tag: string): Promise<void> {
  const it = findItem(id);
  if (!it) return;
  await api.updateItem(it.id, { tags: it.tags.filter((x) => x !== tag) });
}

/** 클립보드로 복사. 실패하면 안내만 하고 false. */
export async function copyItem(id: string): Promise<boolean> {
  const ok = await api.copyItem(id);
  if (!ok) flash(t('flash.copy_failed'));
  return ok;
}

/** 글은 메모 편집기로, 마크다운 파일은 문서 화면으로, 나머지는 상세 모달로. */
export function openAny(id: string): void {
  const it = findItem(id);
  if (!it) return;
  if (it.type === 'text') {
    setMode('notes');
    openNote(id);
  } else if (it.type === 'file' && isDocName(`.${it.ext ?? ''}`))
    void api.viewItem(id);
  else useUiStore.getState().openDetail(id);
}

/** 메뉴의 "자세히 보기". 마크다운 파일도 문서 화면 대신 상세 모달을 연다. */
export function openDetail(id: string): void {
  if (findItem(id)?.type === 'text') openAny(id);
  else useUiStore.getState().openDetail(id);
}

// ---------- 삭제 (6초 안에 실행 취소 가능) ----------
let undoTimer: number | null = null;

export function softDelete(rawIds: readonly string[]): void {
  const items = useItemsStore.getState();
  const ids = rawIds.filter((id) => items.items.some((i) => i.id === id));
  if (!ids.length) return;
  if (useUiStore.getState().pendingDelete) commitDelete();
  // 되돌렸을 때 마지막에 친 글까지 돌아오도록, 저장을 미뤄 둔 것이 있으면 먼저 저장한다.
  const open = useNotesStore.getState().noteId;
  if (open && ids.includes(open)) flushNoteSave();
  const removed = items.items.filter((i) => ids.includes(i.id));
  items.remove(ids);
  useBoardStore.getState().deselect(ids);
  const notes = useNotesStore.getState();
  if (notes.noteId && ids.includes(notes.noteId)) notes.setNoteId(null);
  useUiStore.getState().setPendingDelete({ ids, removed });
  // 메모가 쓰고 있는 이미지를 지우면 그 메모에 깨진 그림이 남는다. 6초 안에 되돌릴 수 있다.
  const refs = noteRefIds(items.items);
  const used = removed.filter((i) => refs.has(i.id)).length;
  if (used) flash(t('flash.image_in_use', { n: used }));
  if (undoTimer !== null) clearTimeout(undoTimer);
  undoTimer = window.setTimeout(commitDelete, 6000);
}

export function commitDelete(): void {
  const ui = useUiStore.getState();
  const pending = ui.pendingDelete;
  if (!pending) return;
  if (undoTimer !== null) clearTimeout(undoTimer);
  undoTimer = null;
  ui.setPendingDelete(null);
  void api.deleteItems(pending.ids);
}

/** 지우려던 항목 하나를 도로 살린다. 지울 목록에 없으면 아무 일도 하지 않는다. */
export function cancelDelete(id: string): void {
  const ui = useUiStore.getState();
  const pending = ui.pendingDelete;
  if (!pending?.ids.includes(id)) return;
  useItemsStore.getState().restore(pending.removed.filter((i) => i.id === id));
  const ids = pending.ids.filter((x) => x !== id);
  if (ids.length) {
    const removed = pending.removed.filter((i) => i.id !== id);
    ui.setPendingDelete({ ids, removed });
    return;
  }
  if (undoTimer !== null) clearTimeout(undoTimer);
  undoTimer = null;
  ui.setPendingDelete(null);
}

export function undoDelete(): void {
  const ui = useUiStore.getState();
  const pending = ui.pendingDelete;
  if (!pending) return;
  if (undoTimer !== null) clearTimeout(undoTimer);
  undoTimer = null;
  useItemsStore.getState().restore(pending.removed);
  ui.setPendingDelete(null);
}
