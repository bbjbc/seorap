// 서식 메모를 통째로 복사할 때 쓰는 글. 마크다운은 문단을 빈 줄로 나누므로 저장된 글을 그대로 붙이면
// 화면에서는 붙어 있던 줄 사이마다 빈 줄이 생긴다. 화면에 보이는 빈 줄만 남긴다.

const FENCE = /^\s*(`{3,}|~{3,})/;
const isBlank = (line: string): boolean => /^\s*(?:&nbsp;\s*)?$/.test(line);
/** 인용 안에서 문단을 나누는 ">" 뿐인 줄 */
const isQuoteGap = (line: string): boolean => /^\s*(?:>\s*)+$/.test(line);
/** 글 바로 밑에 붙으면 윗줄을 제목으로 만드는 줄 */
const isRule = (line: string): boolean => /^\s*(?:-{3,}|={3,})\s*$/.test(line);

/**
 * 부모 없이 들여쓴 목록의 윗단계. 화면에는 안 보인다. 글머리는 "- - 내용" 처럼 한 줄에 겹쳐 있고,
 * 번호는 기호만 있는 줄 다음에 더 들여쓴 항목이 온다.
 */
const BARE_BULLETS = /^(\s*)((?:- )+)(?=(?:-|\w+\.)(?:\s|$)|&nbsp;$)/;
const MARKER = /^(\s*)(?:-|\w+\.)\s/;
const isBareLevel = (line: string, next = ''): boolean =>
  /^\s*\w+\.\s*$/.test(line) &&
  (MARKER.exec(next)?.[1]?.length ?? 0) > (/^\s*/.exec(line)?.[0].length ?? 0);

export function tightenMarkdown(md: string): string {
  const out: string[] = [];
  let fence = '';
  let blanks = 0;
  const lines = md.split('\n');
  for (const [i, line] of lines.entries()) {
    if (!fence && isBlank(line)) {
      blanks++;
      continue;
    }
    if (!fence && isQuoteGap(line)) continue;
    if (!fence && isBareLevel(line, lines[i + 1])) continue;
    // 편집기는 빈 문단 n 개를 빈 줄 2n + 1 개로 저장한다.
    let keep = Math.floor(blanks / 2);
    if (!keep && blanks && out.length && isRule(line)) keep = 1;
    for (; keep > 0; keep--) out.push('');
    blanks = 0;
    const mark = FENCE.exec(line)?.[1] ?? '';
    if (!fence) fence = mark;
    else if (mark.startsWith(fence) && line.trim() === mark) fence = '';
    out.push(
      fence || mark
        ? line
        : line.replace(
            BARE_BULLETS,
            (_m, pad: string, bullets: string) =>
              pad + ' '.repeat(bullets.length),
          ),
    );
  }
  return out.join('\n');
}
