// 일정이나 할 일에 연결할 메모·보드 카드를 고른다.
import { useMemo, useState } from 'react';
import { focusOnMount } from '../../lib/dom';
import { itemTitle } from '../../lib/format';
import { useT } from '../../lib/i18n';
import { useItemsStore } from '../../stores/items';

const MAX_RESULTS = 20;

interface Props {
  link: string | null;
  onChange: (id: string | null) => void;
  /** 연결한 항목을 연다. 입력 창은 부모가 저장하고 닫는다. */
  onOpen: (id: string) => void;
}

export const LinkPicker = ({ link, onChange, onOpen }: Props) => {
  const t = useT();
  const items = useItemsStore((s) => s.items);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');

  const results = useMemo(() => {
    if (!open) return [];
    const q = query.trim().toLowerCase();
    return items
      .filter(
        (it) =>
          !q ||
          [it.title, it.text, it.url, it.linkTitle, it.tags.join(' ')]
            .join('\n')
            .toLowerCase()
            .includes(q),
      )
      .sort(
        (a, b) => (b.updatedAt ?? b.createdAt) - (a.updatedAt ?? a.createdAt),
      )
      .slice(0, MAX_RESULTS);
  }, [open, query, items]);

  if (link) {
    const item = items.find((i) => i.id === link);
    return (
      <div className="pf-row">
        <span className="pf-link">
          <button
            type="button"
            className="pf-link-open"
            disabled={!item}
            title={t('common.open')}
            onClick={() => onOpen(link)}
          >
            {item
              ? itemTitle(item) || t('common.untitled')
              : t('plan.link_gone')}
          </button>
          <button
            type="button"
            className="xbtn"
            title={t('plan.unlink')}
            onClick={() => onChange(null)}
          >
            ×
          </button>
        </span>
      </div>
    );
  }
  return (
    <>
      <div className="pf-row">
        <button
          type="button"
          className="pf-opt"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {t('plan.link_add')}
        </button>
      </div>
      {open && (
        <div className="pf-picker">
          <input
            ref={focusOnMount}
            value={query}
            placeholder={t('switcher.ph')}
            spellCheck={false}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
              // 검색칸의 Enter 가 폼을 저장하지 않게 하고, 맨 위 결과를 고른다.
              e.preventDefault();
              const first = results[0];
              if (first) onChange(first.id);
            }}
          />
          <div className="pf-results">
            {results.map((it) => (
              <button key={it.id} type="button" onClick={() => onChange(it.id)}>
                <small>
                  {it.note ? t('common.notes') : t(`type.${it.type}`)}
                </small>
                <span>{itemTitle(it) || t('common.untitled')}</span>
              </button>
            ))}
            {!results.length && (
              <p className="hint">{t('switcher.no_result')}</p>
            )}
          </div>
        </div>
      )}
    </>
  );
};
