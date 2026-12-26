// 창 어디에나 파일·글·링크를 떨어뜨리면 저장한다. 메모 정렬과 할 일 이동 드래그는 무시한다.

import { boardScrollHandle } from '../features/board/actions';
import { isNoteDrag } from '../features/notes/drag';
import { flash } from '../features/overlays/actions';
import { isTaskDrag } from '../features/plan/drag';
import { api } from '../lib/api';
import { t } from '../lib/i18n';
import { useUiStore } from '../stores/ui';

let dragDepth = 0;
/** 이 창 안에서 시작한 드래그 (편집기에서 글을 끌어 옮기는 것 등). 새로 저장할 것이 아니다. */
let internal = false;

const isInnerDrag = (dt: DataTransfer): boolean =>
  internal || isNoteDrag(dt) || isTaskDrag(dt);

function onDragStart(e: DragEvent): void {
  // 보드 카드는 브라우저 드래그를 막고 OS 드래그로 넘긴다. 그건 밖에서 온 것과 같다.
  if (e.defaultPrevented) return;
  internal = true;
  // 끌던 요소가 사라지면 dragend 가 오지 않는다. 드래그 중에는 포인터 이벤트가 없으니 이것으로 끝을 안다.
  window.addEventListener('pointermove', onDragEnd, { once: true });
}

function onDragEnd(): void {
  internal = false;
}

function onDragEnter(e: DragEvent): void {
  if (!e.dataTransfer?.types.length || isInnerDrag(e.dataTransfer)) return;
  dragDepth++;
  const ui = useUiStore.getState();
  ui.setDropText(
    ui.mode === 'notes'
      ? t('board.drop_as_note')
      : ui.mode === 'docs'
        ? t('docs.drop')
        : t('board.drop_here'),
  );
}

function onDragLeave(): void {
  if (--dragDepth <= 0) {
    dragDepth = 0;
    useUiStore.getState().setDropText(null);
  }
}

function onDragOver(e: DragEvent): void {
  if (!internal) e.preventDefault();
}

function onDrop(e: DragEvent): void {
  if (!internal) e.preventDefault();
  dragDepth = 0;
  useUiStore.getState().setDropText(null);
  if (e.dataTransfer && !isInnerDrag(e.dataTransfer))
    void handleDrop(e.dataTransfer);
}

const TEXT_FILE_RE = /\.(txt|md|markdown|log|csv|json)$/i;
const IMAGE_URL_RE = /\.(png|jpe?g|gif|webp|bmp|svg|avif)(\?|$)/i;

async function handleDrop(dt: DataTransfer): Promise<void> {
  const mode = useUiStore.getState().mode;
  const files = Array.from(dt.files);
  // 마크다운 화면에서는 저장하지 않고 연다. 문서도 폴더도 아니면 다른 화면처럼 서랍에 넣는다.
  if (mode === 'docs' && files.length) {
    const paths = files.map((f) => api.getPathForFile(f)).filter(Boolean);
    if (paths.length && (await api.docs.add(paths))) return;
  }
  let added = 0;
  let dup = 0;
  const bump = (r: Seorap.AddOutcome | null): void => {
    if (!r || 'error' in r) return;
    if (r.duplicate) dup++;
    else added++;
  };

  if (files.length) {
    const paths: string[] = [];
    const blobs: Seorap.DroppedBlob[] = [];
    for (const f of files) {
      const p = api.getPathForFile(f);
      // 메모 모드에 떨어진 텍스트 파일은 내용을 읽어 메모로 만든다. 보드에서는 파일 그대로 보관.
      const isTextFile = TEXT_FILE_RE.test(f.name) && f.size < 2 * 1024 * 1024;
      if (isTextFile && mode === 'notes')
        bump(await api.addText(await f.text(), { note: true }));
      else if (p) paths.push(p);
      else
        blobs.push({ name: f.name, mime: f.type, data: await f.arrayBuffer() });
    }
    if (paths.length) (await api.addFiles(paths)).forEach(bump);
    if (blobs.length) (await api.addBuffers(blobs)).forEach(bump);
  } else {
    const uri = dt
      .getData('text/uri-list')
      .split('\n')
      .find((l) => l && !l.startsWith('#'));
    const html = dt.getData('text/html');
    const text = dt.getData('text/plain');
    const imgSrc = /<img[^>]+src=["']([^"']+)["']/i.exec(html)?.[1];
    if (imgSrc && /^https?:/i.test(imgSrc)) bump(await api.addUrl(imgSrc));
    else if (uri && /^https?:/i.test(uri) && IMAGE_URL_RE.test(uri))
      bump(await api.addUrl(uri));
    else if (uri && /^https?:/i.test(uri))
      bump(await api.addText(uri, { note: false }));
    else if (text) bump(await api.addText(text, { note: mode === 'notes' }));
  }
  if (added || dup) {
    flash(
      added
        ? dup
          ? t('board.saved_n_dup', { n: added, d: dup })
          : t('board.saved_n', { n: added })
        : t('flash.already_saved'),
    );
    if (mode === 'board') {
      const scroll = boardScrollHandle.get();
      if (scroll) scroll.scrollTop = 0;
    }
  }
}

export function installDropHandlers(): () => void {
  window.addEventListener('dragstart', onDragStart);
  window.addEventListener('dragend', onDragEnd);
  window.addEventListener('dragenter', onDragEnter);
  window.addEventListener('dragleave', onDragLeave);
  window.addEventListener('dragover', onDragOver);
  window.addEventListener('drop', onDrop);
  return () => {
    window.removeEventListener('dragstart', onDragStart);
    window.removeEventListener('dragend', onDragEnd);
    window.removeEventListener('dragenter', onDragEnter);
    window.removeEventListener('dragleave', onDragLeave);
    window.removeEventListener('dragover', onDragOver);
    window.removeEventListener('drop', onDrop);
  };
}
