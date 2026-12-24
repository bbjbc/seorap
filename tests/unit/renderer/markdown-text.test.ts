// 서식 편집기에서 친 글이 저장됐다가 다시 열려도 그대로인가. 여기서 어긋나면 사용자의 글이 조용히 사라진다.
import { MarkdownManager } from '@tiptap/markdown';
import StarterKit from '@tiptap/starter-kit';
import { describe, expect, it } from 'vitest';
import { createMarked } from '../../../src/renderer/features/notes/markdown-text';

interface Json {
  type?: string;
  text?: string;
  content?: Json[];
}
const manager = (): MarkdownManager =>
  new MarkdownManager({
    extensions: [StarterKit],
    marked: createMarked(),
  });
const md = manager();
const textOf = (n: Json): string =>
  n.type === 'hardBreak'
    ? '\n'
    : (n.text ?? (n.content ?? []).map(textOf).join(''));
const para = (text: string): Json => ({
  type: 'paragraph',
  content: [{ type: 'text', text }],
});
const save = (...content: Json[]): string =>
  md.serialize({ type: 'doc', content });
const open = (text: string): Json => md.parse(text);

describe('text survives save and reopen', () => {
  it.each([
    'List<String> x',
    'a <b> c',
    '<div>hi</div>',
    '<!-- todo -->',
    'if (a<b && c>d) <3',
    'a & b &lt; c &amp;',
    '&nbsp;',
    'C:\\dev\\*new*',
    '\\\\server\\share',
    '# not a heading',
    '1. not a list',
    '2) nor this',
    '- dash',
    '+ plus',
    '> quote',
    '---',
    '- - -',
    '===',
    'http://a.com/x_y_z?q=a*b',
    'see www.a.com/_x_ now_ok',
    'me_too@a.com',
    'http://a.com/?a=1&lt;=2',
    'C++ 와 C++',
    'A. 답변',
    'iv) four',
    'e.g. this',
    '<https://a.com/b_c>',
    '__init__ *a* ~~b~~ `c` [d](e)',
  ])('%s', (line) => {
    const saved = save(para('before'), para(line), para('after'));
    const back = open(saved);
    expect((back.content ?? []).map(textOf)).toEqual(['before', line, 'after']);
    expect((back.content ?? []).every((n) => n.type === 'paragraph')).toBe(
      true,
    );
    // 열고 닫기를 되풀이해도 파일이 더 바뀌지 않는다.
    expect(md.serialize(back as never)).toBe(
      md.serialize(open(md.serialize(back as never)) as never),
    );
  });

  it('holds for random lines of awkward characters', () => {
    const bits = [
      'a',
      'b ',
      ' c',
      '<',
      '>',
      '&',
      '*',
      '_',
      '~',
      '`',
      '\\',
      '[',
      ']',
      '(',
      ')',
      '#',
      '-',
      '+',
      '=',
      '1.',
      '!',
      '|',
      '한글',
      '</b>',
      '<b>',
      '&lt;',
      '/',
    ];
    let seed = 11;
    const pick = (): string => {
      seed = (seed * 48271) % 2147483647;
      return bits[seed % bits.length] ?? '';
    };
    for (let i = 0; i < 1000; i++) {
      const line = Array.from({ length: 1 + (i % 9) }, pick)
        .join('')
        .trim();
      if (!line) continue;
      const back = open(save(para(line)));
      expect(textOf(back), JSON.stringify(line)).toBe(line);
    }
  });

  it('keeps a marker after a line break as text', () => {
    const content = [
      { type: 'text', text: 'a' },
      { type: 'hardBreak' },
      { type: 'text', text: '# b' },
    ];
    expect(textOf(open(save({ type: 'paragraph', content })))).toBe('a\n# b');
  });
});

describe('what is written to the file', () => {
  it('stays readable: no entities, no needless backslashes', () => {
    expect(save(para('a -> b & c, 3 < 4, 5-6, #1'))).toBe(
      'a -> b & c, 3 < 4, 5-6, #1',
    );
    expect(save(para('http://a.com/x_y'))).toBe('http://a.com/x_y');
    expect(save(para('C++ 만 한 번'))).toBe('C++ 만 한 번');
  });

  it('leaves code alone', () => {
    const code = {
      type: 'codeBlock',
      content: [{ type: 'text', text: '<b> &lt; *x* # y' }],
    };
    expect(save(code)).toContain('<b> &lt; *x* # y');
  });

  it('still reads real formatting', () => {
    expect(open('# t').content?.[0]?.type).toBe('heading');
    expect(open('- a').content?.[0]?.type).toBe('bulletList');
    expect(JSON.stringify(open('**x**'))).toContain('bold');
  });
});

describe('speed', () => {
  it('does not slow down with every note that is opened', () => {
    const marked = createMarked();
    const rules = (): number => marked.defaults.extensions?.block?.length ?? 0;
    new MarkdownManager({ extensions: [StarterKit], marked });
    const once = rules();
    for (let i = 0; i < 20; i++) manager();
    expect(once).toBeGreaterThan(0);
    expect(rules()).toBe(once);
  });

  it('reads a very long note in a reasonable time', () => {
    const body = Array.from({ length: 9000 }, (_, i) => `줄 ${i}`).join('\n\n');
    const start = performance.now();
    expect(open(body).content).toHaveLength(9000);
    expect(performance.now() - start).toBeLessThan(2000);
  });
});
