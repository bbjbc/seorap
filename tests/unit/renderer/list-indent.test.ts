// 부모 없이 들여쓴 목록: 키를 눌렀을 때의 구조와, 저장했다가 다시 열었을 때의 구조.
import { getSchema, type JSONContent } from '@tiptap/core';
import { MarkdownManager } from '@tiptap/markdown';
import type { Node } from '@tiptap/pm/model';
import { liftListItem, splitListItem } from '@tiptap/pm/schema-list';
import { type Command, EditorState, TextSelection } from '@tiptap/pm/state';
import StarterKit from '@tiptap/starter-kit';
import { describe, expect, it } from 'vitest';
import {
  indentListItem,
  ListItem,
} from '../../../src/renderer/features/notes/list-indent';
import { createMarked } from '../../../src/renderer/features/notes/markdown-text';

const extensions = [StarterKit.configure({ listItem: false }), ListItem];
const schema = getSchema(extensions);
const md = new MarkdownManager({ extensions, marked: createMarked() });
const item = schema.nodes['listItem'];
if (!item) throw new Error('no listItem');

const read = (text: string): Node => {
  const doc = schema.nodeFromJSON(md.parse(text));
  doc.check();
  return doc;
};
const write = (doc: Node): string => md.serialize(doc.toJSON() as JSONContent);

/** text 가 든 줄의 끝에 커서를 두고 명령을 차례로 실행한다. */
function press(start: string, at: string, ...commands: Command[]): string {
  let state = EditorState.create({ doc: read(start) });
  let pos = -1;
  state.doc.descendants((n, p) => {
    if (n.isText && n.text === at) pos = p + n.nodeSize;
  });
  state = state.apply(
    state.tr.setSelection(TextSelection.create(state.doc, pos)),
  );
  for (const c of commands) {
    expect(c(state, (tr) => (state = state.apply(tr)))).toBe(true);
    state.doc.check();
  }
  // 저장하고 다시 열어도 같은 구조여야 한다.
  const saved = write(state.doc);
  expect(read(saved).toJSON()).toEqual(state.doc.toJSON());
  return saved;
}
const tab = indentListItem(item);
const back = liftListItem(item);
const enter = splitListItem(item);

describe('indenting without a parent', () => {
  it('goes one level deeper every time', () => {
    expect(press('- a', 'a', tab)).toBe('- - a');
    expect(press('- a', 'a', tab, tab)).toBe('- - - a');
  });

  it('skips a level under a parent', () => {
    expect(press('- a\n- b', 'b', tab)).toBe('- a\n  - b');
    expect(press('- a\n- b', 'b', tab, tab)).toBe('- a\n  - - b');
  });

  it('comes all the way back', () => {
    expect(press('- a', 'a', tab, tab, back, back)).toBe('- a');
    expect(press('- a\n- b', 'b', tab, tab, back, back)).toBe('- a\n- b');
  });

  it('leaves the items below where they are', () => {
    expect(press('- a\n- b', 'a', tab)).toBe('- - a\n- b');
    expect(press('- - a\n- b', 'b', tab)).toBe('- - a\n  - b');
  });

  it('works for numbers and for mixed lists', () => {
    expect(press('1. a', 'a', tab)).toBe('1. \n   1. a');
    expect(press('1. a', 'a', tab, tab)).toBe('1. \n   1. \n      1. a');
    for (const s of ['- 1. a\n  2. b', '- x\n  - 1. a', '1. \n   - a\n   - b'])
      expect(write(read(s))).toBe(s);
  });

  it('keeps the level when a new item is added', () => {
    let doc = '';
    const typed: Command = (state, dispatch) => {
      dispatch?.(state.tr.insertText('b'));
      return true;
    };
    doc = press('- a', 'a', tab, tab, enter, typed);
    expect(doc).toBe('- - - a\n    - b');
  });

  it('survives while the item is still empty', () => {
    const li = (...content: object[]) => ({ type: 'listItem', content });
    const ul = (...content: object[]) => ({ type: 'bulletList', content });
    const p = { type: 'paragraph' };
    for (const list of [
      ul(li(ul(li(p)))),
      ul(li(ul(li(ul(li(p)))))),
      ul(li(ul(li(ul(li(ul(li(p)))))))),
    ]) {
      const doc = schema.nodeFromJSON({ type: 'doc', content: [list] });
      expect(read(write(doc)).toJSON()).toEqual(doc.toJSON());
    }
  });

  it('still reads ordinary lists as before', () => {
    for (const s of [
      '- a\n  - b\n- c',
      '1. a\n2. b\n   - c',
      '- a\n\n  second\n- b',
    ])
      expect(write(read(s))).toBe(s);
  });
});
