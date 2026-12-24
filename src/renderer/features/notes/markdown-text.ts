// 서식 편집기에서 쓴 글이 마크다운으로 저장됐다가 다시 열려도 글자 그대로 남게 한다.
// @tiptap/markdown(3.31.3)을 그대로 쓰면 세 가지가 어긋난다.
//   1. & < > 를 HTML 엔티티로 바꿔 저장해서, 순수 텍스트로 열면 "a -&gt; b" 가 보인다.
//   2. "a <b> c" 나 "<!-- 메모 -->" 를 HTML 로 읽어 꺾쇠 부분을 지운다.
//   3. 주소 안의 밑줄까지 이스케이프해서 열고 닫을 때마다 역슬래시가 늘어난다.
// 우리 메모는 사람이 읽고 다른 편집기로도 여는 파일이라, 표준 마크다운의 역슬래시만 쓴다.
//
// 옵션으로 끌 수 없어서 MarkdownManager 의 메서드를 갈아 끼운다. 읽기는 편집기를 만드는 도중에
// 일어나므로 편집기마다 손대지 않고 클래스에 한 번만 건다. tests/unit/renderer/markdown-text.test.ts 가
// 확장을 올렸을 때 어긋나는지 잡아 준다.
import { MarkdownManager } from '@tiptap/markdown';
import { Marked, type MarkedExtension, type marked } from 'marked';

interface Node {
  type?: string;
  text?: string;
  marks?: (string | { type: string })[];
  content?: Node[];
}
interface HtmlToken {
  text?: string;
  raw?: string;
  block?: boolean;
}
interface Internals {
  encodeTextForMarkdown(text: string, node: Node, parent: Node | null): string;
  parseHTMLToken: (this: Internals, token: HtmlToken) => unknown;
  htmlAsLiteralText(html: string, block: boolean): unknown;
}

/** 마크다운이 저절로 링크로 읽는 주소. 이 안에서는 역슬래시도 주소의 일부가 된다. */
const URL_RE = /((?:(?:https?|ftp):\/\/|www\.)[a-z0-9-]\S*)/i;
/** 줄 맨 앞에서 제목·목록·인용·구분선으로 읽히는 기호 */
const BLOCK_START = /^( {0,3})(#{1,6}(?=\s|$)|[-+](?=\s|$)|>|-(?=[-\s]*$)|=)/;
/** 확장은 "A. 답변", "iv) …" 같은 글자 번호도 목록으로 읽는다. */
const ORDERED_START = /^( {0,3}(?:\d+|[a-z]+))([.)])(?=\s|$)/i;

const escapeInline = (s: string): string =>
  s
    .replace(/[\\`*_[\]~]/g, '\\$&')
    .replace(/<(?=[a-z/!?])/gi, '\\<')
    .replace(/&(?=#?\w+;)/g, '\\&');

/** 역슬래시가 통하지 않는 주소 안에서 &lt; 같은 글자를 지키는 유일한 방법이다. */
const escapeUrl = (s: string): string =>
  s.replace(/&(?=#?\w+;)/g, '&amp;').replace(/<(?=[a-z/!?])/gi, '&lt;');

/** "C++ 와 C++" 처럼 ++ 가 두 번 나오면 그 사이가 밑줄이 되며 ++ 가 사라진다. 한 번뿐이면 그대로 둔다. */
const hasUnderlinePair = (text: string, parent: Node | null): boolean =>
  /\+\+[\s\S]+\+\+/.test(
    (parent?.content ?? []).map((n) => n.text ?? '').join('') || text,
  );

const isCode = (node: Node, parent: Node | null): boolean =>
  parent?.type === 'codeBlock' ||
  (node.marks ?? []).some(
    (m) => (typeof m === 'string' ? m : m.type) === 'code',
  );

/** 문단의 첫 글자이거나 줄바꿈 바로 뒤인가 */
function startsLine(node: Node, parent: Node | null): boolean {
  const siblings = parent?.content;
  if (!siblings) return false;
  const i = siblings.indexOf(node);
  return i === 0 || siblings[i - 1]?.type === 'hardBreak';
}

export function encodeText(
  text: string,
  node: Node,
  parent: Node | null,
): string {
  if (isCode(node, parent)) return text;
  // split 에 묶음이 있어 홀수 번째가 주소다.
  const plus = hasUnderlinePair(text, parent);
  const out = text
    .split(URL_RE)
    .map((part, i, parts) => {
      if (i % 2) return escapeUrl(part);
      let s = escapeInline(part);
      // <https://…> 의 꺾쇠
      if (i + 1 < parts.length) s = s.replace(/<$/, '\\<');
      return plus ? s.replace(/\+(?=\+)|(?<=\+)\+/g, '\\+') : s;
    })
    .join('');
  return startsLine(node, parent)
    ? out.replace(BLOCK_START, '$1\\$2').replace(ORDERED_START, '$1\\$2')
    : out;
}

/** 굵게와 기울임이 엇갈릴 때는 확장이 직접 <strong>, <em> 을 쓴다. 이것만 서식으로 읽는다. */
const onlyOwnTags = (html: string): boolean =>
  /<(?:strong|em)>/.test(html) && !/<(?!\/?(?:strong|em)>)[a-z/!?]/i.test(html);

const proto = MarkdownManager.prototype as unknown as Internals;
const parseHTML = proto.parseHTMLToken;
proto.encodeTextForMarkdown = encodeText;
proto.parseHTMLToken = function (this: Internals, token) {
  const html = token.text ?? token.raw ?? '';
  return !html.trim() || onlyOwnTags(html)
    ? parseHTML.call(this, token)
    : this.htmlAsLiteralText(html, !!token.block);
};

/**
 * 번호 목록 확장은 문단마다 남은 글 전체를 줄로 쪼갠 뒤에야 목록인지 본다. 긴 메모에서는 그게 시간의 대부분이라,
 * 첫 줄이 번호로 시작하지 않으면 부르지 않는다.
 */
function skipEarly(ext: MarkedExtension): MarkedExtension {
  const extensions = ext.extensions?.map((e) => {
    if (e.name !== 'orderedList' || !('tokenizer' in e)) return e;
    const { tokenizer } = e;
    return {
      ...e,
      tokenizer(
        this: ThisParameterType<typeof tokenizer>,
        ...args: Parameters<typeof tokenizer>
      ) {
        return /^\s*\w+[.)]\s/.test(args[0])
          ? tokenizer.apply(this, args)
          : undefined;
      },
    };
  });
  return extensions ? { ...ext, extensions } : ext;
}

/**
 * 편집기 하나가 쓸 마크다운 해석기. 따로 주지 않으면 확장이 모듈 전체가 공유하는 해석기에 규칙을 계속
 * 덧붙여서, 메모를 열 때마다 조금씩 느려진다 (200번 열면 수십 배).
 */
export function createMarked(): typeof marked {
  const own = new Marked();
  const use = own.use.bind(own);
  own.use = (...args) => use(...args.map(skipEarly));
  // 확장은 use, lexer, Lexer, defaults 만 쓴다. 타입만 함수형 marked 를 요구한다.
  return own as unknown as typeof marked;
}
