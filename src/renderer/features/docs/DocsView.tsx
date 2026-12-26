// 문서: 왼쪽에 폴더의 md 목록과 최근에 본 다른 폴더, 오른쪽에 내용. 읽기만 한다.
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { EmptyArt } from '../../components/EmptyArt';
import {
  IconChevronRight,
  IconClose,
  IconFolder,
  IconOpenDoc,
  IconSidebar,
} from '../../components/icons';
import { useT } from '../../lib/i18n';
import { type DocsView as DocsState, useDocsStore } from '../../stores/docs';
import { useSettings } from '../../stores/settings';
import { useMode } from '../../stores/ui';
import {
  editDoc,
  followLink,
  keepDoc,
  loadRemoteImages,
  openDoc,
  pickDoc,
  pickDocFolder,
  removeFromList,
  toggleDocFolder,
  toggleDocSidebar,
} from './actions';
import { renderMarkdown } from './render';

export const DocsView = () => {
  const mode = useMode();
  const open = useSettings()?.docs.sidebar ?? true;
  return (
    <section className="view split" id="viewDocs" hidden={mode !== 'docs'}>
      <DocSidebar collapsed={!open} />
      <DocPane sidebar={open} />
    </section>
  );
};

const stem = (name: string): string => name.replace(/\.(?:md|markdown)$/i, '');

/** 내가 넣은 파일과 폴더. 문서를 골라도 순서와 제목은 그대로고 선택 표시만 움직인다. */
const DocSidebar = ({ collapsed }: { collapsed: boolean }) => {
  const t = useT();
  const state = useDocsStore((s) => s.state);
  const { files = [], folders = [], file = null } = state ?? {};
  const list = useRef<HTMLDivElement | null>(null);
  // 탐색기나 링크로 연 문서도 목록에서 어디 있는지 보이게 한다.
  useEffect(() => {
    if (file)
      list.current
        ?.querySelector('[aria-current]')
        ?.scrollIntoView({ block: 'nearest' });
  }, [file]);
  return (
    <aside className={`side${collapsed ? ' collapsed' : ''}`}>
      <header className="viewbar drag">
        <span className="pane-title">{t('rail.docs')}</span>
      </header>
      <div className="doc-list" id="docList" ref={list}>
        {!files.length && !folders.length && (
          <p className="doc-none">{t('docs.none_yet')}</p>
        )}
        {files.length > 0 && <h4>{t('docs.files')}</h4>}
        {files.map((f) => (
          <div key={f.path} className="doc-row">
            <DocItem doc={f} current={file} hint={f.hint} />
            <RemoveButton target={f.path} />
          </div>
        ))}
        {folders.length > 0 && <h4>{t('docs.folders')}</h4>}
        {folders.map((d) => (
          <div key={d.path} className="doc-folder">
            <div className="doc-row">
              <button
                type="button"
                className="doc-item doc-fold"
                title={d.path}
                aria-expanded={!d.closed}
                onClick={() => toggleDocFolder(d.path)}
              >
                <IconChevronRight />
                <span>{d.name}</span>
                <small>{d.hint || d.files.length}</small>
              </button>
              <RemoveButton target={d.path} />
            </div>
            {!d.closed &&
              d.files.map((f) => (
                <div key={f.path} className="doc-row nested">
                  <DocItem doc={f} current={file} />
                </div>
              ))}
            {!d.closed && !d.files.length && (
              <p className="doc-none nested">{t('docs.none_here')}</p>
            )}
          </div>
        ))}
      </div>
      <footer className="side-foot">
        <button
          type="button"
          className="btn ghost small"
          id="btnDocOpen"
          title={t('docs.open_file_title')}
          onClick={pickDoc}
        >
          <IconOpenDoc />
          {t('docs.open_file')}
        </button>
        <button
          type="button"
          className="btn ghost small"
          id="btnDocFolder"
          onClick={pickDocFolder}
        >
          <IconFolder />
          {t('docs.open_folder')}
        </button>
      </footer>
    </aside>
  );
};

const DocItem = ({
  doc,
  current,
  hint,
}: {
  doc: { name: string; path: string };
  current: string | null;
  hint?: string;
}) => (
  <button
    type="button"
    className="doc-item"
    title={doc.path}
    aria-current={
      doc.path.toLowerCase() === current?.toLowerCase() ? 'page' : undefined
    }
    onClick={() => openDoc(doc.path)}
  >
    <span>{stem(doc.name)}</span>
    {hint && <small>{hint}</small>}
  </button>
);

const RemoveButton = ({ target }: { target: string }) => {
  const t = useT();
  return (
    <button
      type="button"
      className="doc-x"
      title={t('docs.remove')}
      aria-label={t('docs.remove')}
      onClick={() => void removeFromList(target)}
    >
      <IconClose />
    </button>
  );
};

const DocPane = ({ sidebar }: { sidebar: boolean }) => {
  const t = useT();
  const state = useDocsStore((s) => s.state);
  const has = state?.file != null;
  return (
    <div className="pane">
      <header className="viewbar drag">
        <button
          type="button"
          className={`icon-btn nodrag${sidebar ? '' : ' active'}`}
          id="btnDocSidebar"
          title={t(
            sidebar ? 'notes.sidebar_hide_title' : 'notes.sidebar_show_title',
          )}
          onClick={toggleDocSidebar}
        >
          <IconSidebar />
        </button>
        <div className="pane-title" id="docTitle">
          {has ? state.title : t('rail.docs')}
        </div>
        <span className="doc-dir" title={state?.dir}>
          {state?.dir}
        </span>
        {has && (
          <div className="pane-actions nodrag">
            {state.canKeep && (
              <button
                type="button"
                className="btn ghost small"
                id="btnDocKeep"
                onClick={() => void keepDoc()}
              >
                {t('docs.keep')}
              </button>
            )}
            <button
              type="button"
              className="btn ghost small"
              id="btnDocEdit"
              title="Ctrl+E"
              onClick={() => void editDoc()}
            >
              {t('docs.edit')}
            </button>
          </div>
        )}
      </header>
      {has ? <DocBody state={state} /> : <DocEmpty />}
    </div>
  );
};

const DocEmpty = () => {
  const t = useT();
  const listed = useDocsStore(
    (s) => !!s.state && s.state.files.length + s.state.folders.length > 0,
  );
  return (
    <div className="doc-empty">
      <EmptyArt small />
      <p>{t(listed ? 'docs.pick_desc' : 'docs.empty_desc')}</p>
      <div>
        <button type="button" className="btn primary" onClick={pickDoc}>
          {t('docs.open_file')}
        </button>
        <button type="button" className="btn ghost" onClick={pickDocFolder}>
          {t('docs.open_folder')}
        </button>
      </div>
    </div>
  );
};

const DocBody = ({ state }: { state: DocsState }) => {
  const t = useT();
  const scroller = useRef<HTMLDivElement | null>(null);
  const article = useRef<HTMLElement | null>(null);
  const shown = useRef<string | null>(null);
  const { file, rev, source, html, error, remote } = state;
  const doc = useMemo(
    () => (source === null ? null : renderMarkdown(source, html, rev, remote)),
    [source, html, rev, remote],
  );

  // 제목과 글이 같은 순간에 바뀌게 화면에 나오기 전에 붙인다.
  useLayoutEffect(() => {
    const box = scroller.current;
    if (!box) return;
    const top = shown.current === file ? box.scrollTop : 0;
    article.current?.replaceChildren(...(doc?.nodes ?? []));
    box.scrollTop = top; // 고친 글을 다시 그려도 읽던 자리에 있게
    if (shown.current !== file) box.focus(); // 바로 방향키, Space 로 넘길 수 있게
    shown.current = file;
  }, [doc, file]);

  const onClick = (e: React.MouseEvent): void => {
    const a = e.target instanceof Element ? e.target.closest('a') : null;
    if (!a || e.button > 1) return; // 우클릭도 auxclick 으로 온다
    e.preventDefault();
    const href = a.getAttribute('href');
    if (href) void followLink(e.currentTarget, href);
  };

  const note = error ?? (doc && !doc.nodes.length ? t('docs.empty') : null);
  return (
    <>
      {!!doc?.blocked && (
        <div className="doc-remote" id="docRemote">
          <span>{t('docs.remote', { n: doc.blocked })}</span>
          <button
            type="button"
            className="btn ghost small"
            id="btnDocRemote"
            onClick={loadRemoteImages}
          >
            {t('docs.load_remote')}
          </button>
        </div>
      )}
      <div className="doc-scroll" id="docScroll" ref={scroller} tabIndex={-1}>
        {note && <p className="doc-note">{note}</p>}
        <article
          className="md-editor doc-body"
          id="docBody"
          ref={article}
          hidden={!!note}
          onClick={onClick}
          onAuxClick={onClick}
        />
      </div>
    </>
  );
};
