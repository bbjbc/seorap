// 서식 메모를 복사해 다른 앱에 붙였을 때 화면과 같은 줄로 나오는가.
import { getSchema } from '@tiptap/core';
import { MarkdownManager } from '@tiptap/markdown';
import StarterKit from '@tiptap/starter-kit';
import { describe, expect, it } from 'vitest';
import { copyText } from '../../../src/renderer/features/notes/copy-text';
import { ListItem } from '../../../src/renderer/features/notes/list-indent';
import { createMarked } from '../../../src/renderer/features/notes/markdown-text';
import { tightenMarkdown } from '../../../src/shared/tight-markdown';

type Json = Record<string, unknown>;
const extensions = [StarterKit.configure({ listItem: false }), ListItem];
const schema = getSchema(extensions);
const md = new MarkdownManager({
  extensions,
  marked: createMarked(),
});
const p = (text = ''): Json => ({
  type: 'paragraph',
  ...(text ? { content: [{ type: 'text', text }] } : {}),
});
const li = (...content: Json[]): Json => ({ type: 'listItem', content });
const ul = (...content: Json[]): Json => ({ type: 'bulletList', content });
const ol = (start: number, ...content: Json[]): Json => ({
  type: 'orderedList',
  attrs: { start },
  content,
});
const code = (text: string): Json => ({
  type: 'codeBlock',
  content: [{ type: 'text', text }],
});
const docOf = (...content: Json[]) =>
  schema.nodeFromJSON({ type: 'doc', content });
const copyAll = (...content: Json[]): string => {
  const doc = docOf(...content);
  return copyText(doc, 0, doc.content.size);
};
const button = (...content: Json[]): string =>
  tightenMarkdown(md.serialize({ type: 'doc', content }));

describe('copying from the rich editor', () => {
  // 전체를 골라 복사한 것과 전체 복사 버튼은 이런 글에서 같아야 한다.
  it.each<[string, Json[], string]>([
    ['lines', [p('a'), p('b'), p('c')], 'a\nb\nc'],
    ['one empty line', [p('a'), p(), p('b')], 'a\n\nb'],
    ['three empty lines', [p('a'), p(), p(), p(), p('b')], 'a\n\n\n\nb'],
    ['the trailing empty line', [p('a'), p()], 'a'],
    [
      'lists',
      [p('t'), ul(li(p('x')), li(p('y'), ul(li(p('z'))))), p('u')],
      't\n- x\n- y\n  - z\nu',
    ],
    [
      'a list without a parent',
      [p('t'), ul(li(ul(li(ul(li(p('x')))), li(p('y')))), li(p('z')))],
      't\n    - x\n  - y\n- z',
    ],
    ['numbers', [ol(3, li(p('x')), li(p('y'))), p('u')], '3. x\n4. y\nu'],
    [
      'a line before a rule',
      [p('a'), p(), { type: 'horizontalRule' }, p('b')],
      'a\n\n---\nb',
    ],
  ])('keeps %s as shown', (_name, content, expected) => {
    expect(copyAll(...content)).toBe(expected);
    expect(button(...content)).toBe(expected);
  });

  it('leaves blank lines inside code alone', () => {
    const content = [p('a'), code('x\n\n\ny'), p('b')];
    expect(copyAll(...content)).toBe('a\nx\n\n\ny\nb');
    expect(button(...content)).toBe('a\n```\nx\n\n\ny\n```\nb');
  });

  it('keeps a line break inside a paragraph', () => {
    const br = {
      type: 'paragraph',
      content: [
        { type: 'text', text: 'a' },
        { type: 'hardBreak' },
        { type: 'text', text: 'b' },
      ],
    };
    expect(copyAll(br, p('c'))).toBe('a\nb\nc');
    expect(copyAll(ul(li(br), li(p('c'))))).toBe('- a\n  b\n- c');
  });

  it('gives only the letters when part of a line is selected', () => {
    const doc = docOf(ul(li(p('hello')), li(p('world'))));
    // 목록 > 항목 > 문단: 첫 글자는 3번 자리다.
    expect(copyText(doc, 4, 6)).toBe('el');
    expect(copyText(doc, 3, 8)).toBe('hello');
    expect(copyText(doc, 5, 15)).toBe('llo\n- wor');
  });

  it('does not turn a line above a rule into a heading', () => {
    expect(button(p('a'), { type: 'horizontalRule' }, p('b'))).toBe(
      'a\n\n---\nb',
    );
  });

  it('closes quote gaps', () => {
    const quote = { type: 'blockquote', content: [p('q1'), p('q2')] };
    expect(copyAll(quote, p('u'))).toBe('q1\nq2\nu');
    expect(button(quote, p('u'))).toBe('> q1\n> q2\nu');
  });
});
