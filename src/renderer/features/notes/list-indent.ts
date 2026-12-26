// 목록 들여쓰기. 원래는 바로 위에 같은 단계의 항목이 있어야만 들여쓸 수 있고, 없으면 Tab 이 편집기를 빠져나가
// 태그 칸으로 간다. 여기서는 부모가 없어도 들여쓴다. 글 없이 하위 목록만 든 항목을 한 겹 씌우고, 그 항목의
// 기호는 notes.css 가 숨긴다. 저장은 다른 편집기도 읽는 "- - 내용" 꼴로 한다.
import { Extension, type JSONContent } from '@tiptap/core';
import { ListItem as BaseListItem } from '@tiptap/extension-list';
import type { NodeType } from '@tiptap/pm/model';
import { liftListItem, sinkListItem } from '@tiptap/pm/schema-list';
import type { Command } from '@tiptap/pm/state';

const isList = (type: string | undefined): boolean =>
  type === 'bulletList' || type === 'orderedList';
const base = BaseListItem.config;

/** 글 없이 하위 목록으로 시작하는 항목을 허용한다. 나머지는 원래 확장 그대로다. */
export const ListItem = BaseListItem.extend({
  content: '(paragraph | bulletList | orderedList) block*',

  // 원래 확장은 "- 1. 내용" 의 "1. 내용" 을 글자로 읽는다. 우리가 저장한 글자라면 "1\." 이므로 목록이 맞다.
  parseMarkdown: (token, helpers) => {
    // 아래 renderMarkdown 이 빈 줄 대신 적어 둔 것
    if (token.text === '&nbsp;')
      return { type: 'listItem', content: [{ type: 'paragraph' }] };
    const nested = token.tokens?.[0]?.type === 'list';
    return (
      base.parseMarkdown?.(nested ? { ...token, text: '' } : token, helpers) ??
      []
    );
  },

  renderMarkdown: (node, helpers, ctx) => {
    const render = (n: JSONContent): string =>
      base.renderMarkdown?.(n, helpers, ctx) ?? '';
    const content = node.content ?? [];
    if (!isList(content[0]?.type)) return render(node);
    // 빈 문단을 앞에 두면 "- \n  - 내용" 처럼 하위 목록이 기호 너비만큼 들어간 다음 줄에 온다.
    const text = render({
      ...node,
      content: [{ type: 'paragraph' }, ...content],
    });
    // 번호는 이대로 둔다. "1. 1. 내용" 은 확장이 글자로 읽는다. "- " 만 있는 줄은 윗줄을 제목으로
    // 만들 수 있어 "- - 내용" 으로 올려 붙인다.
    if (!text.startsWith('- \n  ')) return text;
    const joined = `- ${text.slice(5)}`;
    // 아직 글이 없는 "- - - " 는 구분선이 된다.
    return joined.replace(/^(?:- ){3,}(?=\n|$)/, '$&&nbsp;');
  },
});

/** 고른 항목을 한 단계 들여쓴다. 위에 형제가 있으면 그 아래로, 없으면 부모 없는 단계를 하나 만든다. */
export const indentListItem =
  (itemType: NodeType): Command =>
  (state, dispatch) => {
    if (sinkListItem(itemType)(state, dispatch)) return true;
    const { $from, $to } = state.selection;
    const range = $from.blockRange(
      $to,
      (node) => node.childCount > 0 && node.firstChild?.type === itemType,
    );
    if (!range) return false;
    dispatch?.(
      state.tr
        .wrap(range, [{ type: itemType }, { type: range.parent.type }])
        .scrollIntoView(),
    );
    return true;
  };

export const ListIndent = Extension.create({
  name: 'listIndent',
  // 원래 확장들의 Tab 보다 먼저 받는다.
  priority: 200,
  addKeyboardShortcuts() {
    const run = (make: (item: NodeType) => Command) => (): boolean => {
      const item = this.editor.schema.nodes['listItem'];
      if (!item || !this.editor.isActive('listItem')) return false;
      const { state, view } = this.editor;
      make(item)(state, (tr) => view.dispatch(tr));
      return true; // 더 할 것이 없어도 포커스를 태그 칸으로 보내지 않는다
    };
    return { Tab: run(indentListItem), 'Shift-Tab': run(liftListItem) };
  },
});
