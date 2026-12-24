// 위지위그 편집기에 이미지를 붙여넣거나 떨어뜨렸을 때. 이미지를 본문에 base64 로 박아 넣으면
// index.json 이 순식간에 불어나므로, 보드 항목으로 저장하고 본문에는 scrap:// 링크만 남긴다.
// 이미 보드에 있는 이미지를 붙여넣으면 store 의 해시 중복 판정이 같은 항목을 돌려주므로
// 두 번 저장되지 않는다.
import { type EditorState, NodeSelection } from '@tiptap/pm/state';
import { api } from '../../lib/api';
import { t } from '../../lib/i18n';
import { copyItem } from '../items/actions';
import { flash } from '../overlays/actions';
import { mdEditorHandle } from './handles';
import { itemIdOf } from './selectors';

const isImage = (f: File): boolean => f.type.startsWith('image/');

/** 본문의 그림을 오른쪽 클릭하면 복사·열기 메뉴를 띄운다. 띄웠으면 true. */
export function imageMenu(event: MouseEvent): boolean {
  const el = event.target;
  const id =
    el instanceof HTMLImageElement ? itemIdOf(el.getAttribute('src')) : null;
  if (!id) return false;
  event.preventDefault();
  void api.contextMenu([id], true);
  return true;
}

/**
 * 그림 하나만 골라 둔 채 Ctrl+C 를 누르면 그림 자체를 복사한다. 편집기의 기본 동작은 앱 안에서만
 * 열리는 scrap:// 주소를 HTML 로 복사해서, 다른 앱에 붙이면 아무것도 안 나온다. 복사했으면 true.
 */
export function copySelectedImage(state: EditorState, event: Event): boolean {
  const { selection } = state;
  if (
    !(selection instanceof NodeSelection) ||
    selection.node.type.name !== 'image'
  )
    return false;
  const src: unknown = selection.node.attrs['src'];
  const id = itemIdOf(typeof src === 'string' ? src : null);
  if (!id) return false;
  event.preventDefault();
  void copyItem(id).then((ok) => ok && flash(t('flash.copied')));
  return true;
}

/** DataTransfer 안의 이미지를 저장해 커서 자리에 넣는다. 넣을 게 있었으면 true. */
export function insertPastedFiles(dt: DataTransfer | null): boolean {
  const files = Array.from(dt?.files ?? []).filter(isImage);
  if (!files.length) return false;
  void storeAndInsert(files);
  // 기본 동작(브라우저가 base64 로 박아 넣는 것)을 막는다.
  return true;
}

/** 파일 고르기 창을 열어 이미지를 넣는다 (슬래시 메뉴의 '이미지'). */
export function pickAndInsertImages(): void {
  const editor = mdEditorHandle.get();
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/*';
  input.multiple = true;
  input.addEventListener('change', () => {
    const files = Array.from(input.files ?? []).filter(isImage);
    if (files.length) void storeAndInsert(files, editor);
  });
  input.click();
}

/**
 * 디스크에 있는 파일은 경로로 넘겨 그대로 복사하게 하고, 클립보드에서 온 것처럼 경로가
 * 없을 때만 바이트로 넘긴다. 바이트 경로는 안에서 PNG 로 다시 인코딩하기 때문에, 사진
 * JPEG 를 끌어다 놓으면 용량이 몇 배로 불어난다. 보드에 떨어뜨릴 때와 같은 규칙이다.
 */
async function storeAndInsert(
  files: File[],
  // 저장이 끝난 뒤에 찾으면 그 사이 옮겨 간 다른 메모의 편집기가 잡힌다.
  editor = mdEditorHandle.get(),
): Promise<void> {
  const paths: string[] = [];
  const blobs: Seorap.DroppedBlob[] = [];
  for (const f of files) {
    const p = api.getPathForFile(f);
    if (p) paths.push(p);
    else
      blobs.push({ name: f.name, mime: f.type, data: await f.arrayBuffer() });
  }
  const results = [
    ...(paths.length ? await api.addFiles(paths) : []),
    ...(blobs.length ? await api.addBuffers(blobs) : []),
  ];

  // 저장하는 사이에 다른 메모로 옮겨 갔으면 넣지 않는다. 이미지는 보드에 남는다.
  if (!editor || editor.isDestroyed) return;
  for (const r of results) {
    if ('error' in r || !r.item.fileUrl) continue;
    editor
      .chain()
      .focus()
      .setImage({ src: r.item.fileUrl, alt: r.item.title || '' })
      .run();
  }
}
