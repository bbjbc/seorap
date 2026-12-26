// 문서 화면의 동작: 열기, 목록 접기, 링크, 바깥 그림.
import { api } from '../../lib/api';
import { t } from '../../lib/i18n';
import { useDocsStore } from '../../stores/docs';
import { saveSettings, useSettingsStore } from '../../stores/settings';
import { flash } from '../overlays/actions';
import { parseMarkdown } from './parse';
import { decodeText, splitFront } from './render';

export const isDocName = (name: string): boolean =>
  /\.(?:md|markdown)$/i.test(name);

let latest: Seorap.DocsState | null = null;
let parsed: { rev: number; source: string | null; html: string | null } = {
  rev: -1,
  source: null,
  html: null,
};

/** 메인이 보낸 상태를 받는다. 글이 바뀌었으면 해석을 마친 뒤에 제목, 목록, 글을 한꺼번에 바꾼다. */
export async function receiveDocs(state: Seorap.DocsState): Promise<void> {
  latest = state;
  const { rev, data } = state;
  if (rev !== parsed.rev) {
    const source = data && decodeText(data);
    const html = source ? await parseMarkdown(splitFront(source).body) : null;
    if (latest.rev !== rev) return; // 해석하는 사이에 다른 문서가 왔다
    parsed = { rev, source, html };
  }
  const { data: _, ...rest } = latest;
  useDocsStore
    .getState()
    .setState({ ...rest, source: parsed.source, html: parsed.html });
}

/** 화면에 들어올 때마다. 처음이면 지난번 문서를 열고, 그 뒤로는 놓친 변경이 없는지만 본다. */
export async function loadDocs(): Promise<void> {
  if (latest) {
    await api.docs.refresh();
    return;
  }
  const state = await api.docs.get();
  // 묻는 사이에 탐색기에서 문서를 열었으면 그쪽이 최신이다.
  if (state && !latest) await receiveDocs(state);
}

export const openDoc = (path: string): void => void api.docs.open(path);
export const toggleDocFolder = (dir: string): void => void api.docs.toggle(dir);

export async function removeFromList(target: string): Promise<void> {
  await api.docs.remove(target);
  flash(t('docs.removed'));
}

export const pickDoc = (): void => void api.docs.pickFile();
export const pickDocFolder = (): void => void api.docs.pickFolder();

export async function editDoc(): Promise<void> {
  const text = await api.docs.edit();
  if (text) flash(text);
}

export async function pickEditor(): Promise<void> {
  const text = await api.docs.pickEditor();
  if (text) flash(text);
}

export async function keepDoc(): Promise<void> {
  const text = await api.docs.keep();
  if (text) flash(text);
}

export const loadRemoteImages = (): void => void api.docs.allowRemote();

/** 다음 문서가 화면에 붙을 때까지. 이미 보던 문서면 오지 않으므로 오래 기다리지는 않는다. */
const nextDoc = (): Promise<void> =>
  new Promise((resolve) => {
    const rev = useDocsStore.getState().state?.rev;
    const done = (): void => {
      clearTimeout(timer);
      off();
      requestAnimationFrame(() => resolve());
    };
    const timer = setTimeout(done, 3000);
    const off = useDocsStore.subscribe((s) => {
      if (s.state?.rev !== rev) done();
    });
  });

/** 문서 안의 링크. "other.md#제목" 이면 문서를 연 뒤 그 제목으로 간다. */
export async function followLink(root: Element, href: string): Promise<void> {
  const hash = href.indexOf('#');
  const anchor = hash < 0 ? '' : href.slice(hash + 1);
  if (hash !== 0) {
    const shown = nextDoc();
    const text = await api.docs.link(href);
    if (text) {
      flash(text);
      return;
    }
    if (!anchor || !isDocName(href.slice(0, hash))) return;
    // 새 글이 화면에 붙은 다음에 찾는다.
    await shown;
  }
  scrollToAnchor(root, anchor);
}

function scrollToAnchor(root: Element, raw: string): void {
  let name = raw;
  try {
    name = decodeURIComponent(raw);
  } catch {
    /* 적힌 그대로 찾는다 */
  }
  const target =
    root.querySelector(`[data-anchor="${CSS.escape(name.toLowerCase())}"]`) ??
    root.querySelector(`#${CSS.escape(`user-content-${name}`)}`);
  target?.scrollIntoView({ block: 'start' });
}

export function toggleDocSidebar(): void {
  const open = useSettingsStore.getState().settings?.docs.sidebar ?? true;
  void saveSettings({ docs: { sidebar: !open } });
}
