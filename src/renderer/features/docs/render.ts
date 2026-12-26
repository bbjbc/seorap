// 마크다운 → 화면에 붙일 DOM. 문서에 든 HTML 은 DOMPurify 로 거른 뒤에만 쓴다.
import DOMPurify from 'dompurify';
import { canonicalLanguage, lowlight } from '../notes/highlight';

/** 이보다 긴 코드는 색을 입히지 않는다. 창이 뜨는 것이 먼저다. */
const MAX_HIGHLIGHT = 60_000;
const FRONT_MATTER = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;

export interface Rendered {
  nodes: Node[];
  /** 불러오지 않고 막아 둔 바깥 그림 수 */
  blocked: number;
}

/** 옛 한글 문서(CP949)도 읽는다. UTF-8 로 풀리지 않을 때만 그쪽으로 본다. */
export function decodeText(data: Uint8Array): string {
  if (data[0] === 0xff && data[1] === 0xfe)
    return new TextDecoder('utf-16le').decode(data);
  if (data[0] === 0xfe && data[1] === 0xff)
    return new TextDecoder('utf-16be').decode(data);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(data);
  } catch {
    return new TextDecoder('euc-kr').decode(data);
  }
}

/** 맨 앞의 --- 사이 머리말과 본문을 나눈다. */
export function splitFront(source: string): { front: string; body: string } {
  const m = FRONT_MATTER.exec(source);
  return m
    ? { front: m[1]?.trim() ?? '', body: source.slice(m[0].length) }
    : { front: '', body: source };
}

/** GitHub 이 제목에 붙이는 이름. 문서 안 목차 링크(#설치-방법)가 이 규칙을 따른다. */
export const slug = (text: string): string =>
  text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, '')
    .replace(/ /g, '-');

/** 어떤 문서를 열어도 앱 화면은 남아야 한다. 해석하다 실패하면 글자 그대로 보여 준다. */
export function renderMarkdown(
  source: string,
  html: string | null,
  rev: number,
  remote: boolean,
): Rendered {
  if (html === null && source.trim())
    return { nodes: [codeBlock(source, '')], blocked: 0 };
  try {
    return render(splitFront(source).front, html ?? '', rev, remote);
  } catch (err) {
    console.warn('markdown render failed', err);
    return { nodes: [codeBlock(source, '')], blocked: 0 };
  }
}

function render(
  front: string,
  html: string,
  rev: number,
  remote: boolean,
): Rendered {
  const clean = DOMPurify.sanitize(html, {
    USE_PROFILES: { html: true },
    // source 를 빼면 <picture> 는 안쪽 <img> 만 남는다.
    FORBID_TAGS: [
      'style',
      'form',
      'button',
      'textarea',
      'select',
      'source',
      'video',
      'audio',
    ],
    FORBID_ATTR: [
      'style',
      'srcset',
      'background',
      'poster',
      'autofocus',
      'tabindex',
    ],
    SANITIZE_NAMED_PROPS: true,
    ALLOW_DATA_ATTR: false,
    RETURN_DOM_FRAGMENT: true,
  });
  const body = clean ?? document.createDocumentFragment();
  // 코드 언어는 class 로 온다. 색을 입히고 나서 남은 class 는 버린다. 문서가 앱 화면을 흉내 내지 못하게 한다.
  for (const el of body.querySelectorAll('[class]')) {
    const lang = /(?:^|\s)language-(\S+)/.exec(el.className)?.[1];
    el.removeAttribute('class');
    if (lang && el instanceof HTMLElement && el.matches('pre > code'))
      paint(el, el.textContent, lang);
  }
  if (front) body.prepend(codeBlock(front, 'yaml'));
  for (const input of body.querySelectorAll('input'))
    if (input.type !== 'checkbox') input.remove();
    else {
      input.disabled = true;
      input.closest('li')?.classList.add('doc-task');
    }
  nameHeadings(body);
  for (const table of body.querySelectorAll('table')) {
    // 넓은 표는 표만 옆으로 넘긴다.
    const box = document.createElement('div');
    box.className = 'doc-table';
    table.replaceWith(box);
    box.append(table);
  }
  // r 은 문서나 그림이 바뀐 뒤에 옛 그림이 캐시에서 나오지 않게 한다.
  const blocked = pointImages(body, `mdimg://doc/?r=${rev}&p=`, remote);
  return { nodes: [...body.childNodes], blocked };
}

function nameHeadings(body: DocumentFragment): void {
  const used = new Map<string, number>();
  for (const h of body.querySelectorAll('h1,h2,h3,h4,h5,h6')) {
    const name = slug(h.textContent);
    const n = used.get(name) ?? 0;
    used.set(name, n + 1);
    h.setAttribute('data-anchor', n ? `${name}-${n}` : name);
  }
}

function pointImages(
  body: DocumentFragment,
  base: string,
  remote: boolean,
): number {
  let blocked = 0;
  for (const img of body.querySelectorAll('img')) {
    const src = img.getAttribute('src') ?? '';
    if (/^data:/i.test(src)) continue;
    const outside = /^(?:https?:)?\/\//i.test(src);
    if (!outside || remote) {
      // 바깥 그림도 메인이 대신 받아 준다 (main/docs.ts).
      img.src =
        base + encodeURIComponent(src.startsWith('//') ? `https:${src}` : src);
      continue;
    }
    blocked++;
    const box = document.createElement('span');
    box.className = 'doc-blocked';
    box.textContent = img.alt || hostOf(src);
    img.replaceWith(box);
  }
  return blocked;
}

function hostOf(src: string): string {
  try {
    return new URL(src, 'https://x').hostname;
  } catch {
    return src;
  }
}

function codeBlock(code: string, lang: string): HTMLElement {
  const pre = document.createElement('pre');
  const el = document.createElement('code');
  paint(el, code, lang);
  pre.append(el);
  return pre;
}

function paint(el: HTMLElement, code: string, lang: string): void {
  const key = canonicalLanguage(lang);
  if (!key || code.length > MAX_HIGHLIGHT) el.textContent = code;
  else el.replaceChildren(...lowlight.highlight(key, code).children.map(toDom));
}

type Hast = ReturnType<typeof lowlight.highlight>['children'][number];

function toDom(node: Hast): Node {
  if (node.type !== 'element')
    return document.createTextNode('value' in node ? node.value : '');
  const el = document.createElement('span');
  const names = node.properties['className'];
  if (Array.isArray(names)) el.className = names.join(' ');
  el.append(...node.children.map((c) => toDom(c)));
  return el;
}
