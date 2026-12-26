// 문서 뷰어가 다루는 경로 판단. 파일을 읽지 않는 순수 함수만 둔다 (단위 테스트가 이쪽을 훑는다).
import path from 'node:path';

const DOC_RE = /\.(?:md|markdown)$/i;
const IMAGE_RE = /\.(?:png|jpe?g|gif|webp|avif|bmp|ico|svg)$/i;

export const isDoc = (file: string): boolean => DOC_RE.test(file);

/** 실행 인자에서 열 문서를 찾는다. Chromium 이 인자를 덧붙이거나 순서를 바꿀 수 있어 확장자로 고른다. */
export function docFromArgv(
  argv: readonly string[],
  cwd: string,
): string | null {
  const arg = argv
    .slice(1)
    .reverse()
    .find((a) => !a.startsWith('-') && isDoc(a));
  return arg ? path.resolve(cwd, arg) : null;
}

/**
 * 문서 안의 상대 주소를 실제 경로로 바꾼다. "../assets/a.png" 는 흔히 쓰므로 폴더 밖도 허용한다.
 * 다른 드라이브와 \\서버\공유 는 막는다. 네트워크 경로는 읽으려는 것만으로 Windows 계정 정보가 그 서버로 나간다.
 */
export function resolveFromDoc(doc: string, raw: string): string | null {
  const bare = raw.replace(/[?#].*$/, '');
  if (!bare) return null;
  let rel = bare;
  try {
    rel = decodeURIComponent(bare);
  } catch {
    // "100%.png" 처럼 이스케이프가 아닌 % 가 든 이름은 적힌 그대로 쓴다.
  }
  if (rel.includes('\0')) return null;
  const abs = path.resolve(path.dirname(doc), rel);
  const root = (p: string): string => path.parse(p).root.toLowerCase();
  return root(abs) === root(doc) ? abs : null;
}

export function resolveDocImage(doc: string, raw: string): string | null {
  const abs = resolveFromDoc(doc, raw);
  return abs && IMAGE_RE.test(abs) ? abs : null;
}
