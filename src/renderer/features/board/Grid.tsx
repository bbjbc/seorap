// 카드 격자 + 무한 스크롤 + 빈 상태.
import { useEffect, useMemo, useRef } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useTick } from '../../lib/hooks';
import { useBoardStore } from '../../stores/board';
import { useItemsStore } from '../../stores/items';
import { boardScrollHandle } from './actions';
import { Card } from './Card';
import { EmptyBoard } from './EmptyBoard';
import { boardItems, isBoardItem } from './selectors';

const TIME_REFRESH_MS = 60000;
const attachScroll = boardScrollHandle.attach;

export const Grid = ({ active }: { active: boolean }) => {
  const items = useItemsStore((s) => s.items);
  const filter = useBoardStore(
    useShallow((s) => ({
      query: s.query,
      type: s.type,
      pinnedOnly: s.pinnedOnly,
      tag: s.tag,
    })),
  );
  const { selected, renderLimit, copyFlash, growLimit, clearSelection } =
    useBoardStore(
      useShallow((s) => ({
        selected: s.selected,
        renderLimit: s.renderLimit,
        copyFlash: s.copyFlash,
        growLimit: s.growLimit,
        clearSelection: s.clearSelection,
      })),
    );
  const list = useMemo(() => boardItems(items, filter), [items, filter]);
  const total = useMemo(() => items.filter(isBoardItem).length, [items]);
  // 상대 시각("3분 전")이 굳지 않게 1분마다 다시 그린다.
  useTick(TIME_REFRESH_MS, active);

  const hasMore = list.length > renderLimit;

  return (
    <div
      className="scroll"
      id="boardScroll"
      tabIndex={-1}
      ref={attachScroll}
      onClick={(e) => {
        // 카드 바깥(배경)을 누르면 선택 해제
        if (
          e.target === e.currentTarget ||
          (e.target instanceof HTMLElement && e.target.id === 'grid')
        )
          clearSelection();
      }}
    >
      <div className="grid" id="grid">
        {list.slice(0, renderLimit).map((it) => (
          <Card
            key={it.id}
            item={it}
            selected={selected.has(it.id)}
            copySeq={copyFlash?.id === it.id ? copyFlash.seq : 0}
          />
        ))}
      </div>
      {hasMore && <Sentinel key={renderLimit} onReach={growLimit} />}
      <EmptyBoard visible={list.length === 0} total={total} />
    </div>
  );
};

/**
 * 목록 끝이 가까워지면 더 그리게 한다. 관찰자는 화면에 들고 날 때만 알려 주므로, 큰 화면에서 한 번 늘려도
 * 끝이 여전히 보이면 거기서 멈춘다. 부모가 key 로 늘릴 때마다 새로 만들어 다시 재게 한다.
 */
const Sentinel = ({ onReach }: { onReach: () => void }) => {
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((x) => x.isIntersecting)) onReach();
      },
      { root: boardScrollHandle.get(), rootMargin: '600px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [onReach]);
  return <div id="sentinel" className="sentinel" ref={ref} />;
};
