// 서식 편집기에서 골라 복사한 글을 순수 텍스트로 만든다. 편집기의 기본 동작은 문단·목록·항목마다
// 줄바꿈을 두 개씩 넣어서, 메모장이나 메신저에 붙이면 줄마다 빈 줄이 생긴다. 화면의 한 줄을 한 줄로 낸다.
import type { Node } from '@tiptap/pm/model';

/** 앞쪽 항목 중 글 없이 하위 목록만 있는 것의 수. 화면에서도 번호를 세지 않는다. */
const bareBefore = (list: Node, index: number): number => {
  let n = 0;
  for (let i = 0; i < index; i++)
    if (!list.child(i).firstChild?.isTextblock) n++;
  return n;
};

/** 목록 안이면 항목의 첫 줄에 붙일 기호와, 이어지는 줄에 붙일 들여쓰기 */
function listPrefix(doc: Node, pos: number): { first: string; rest: string } {
  const $pos = doc.resolve(pos);
  let first = '';
  let rest = '';
  for (let d = 1; d <= $pos.depth; d++) {
    if ($pos.node(d).type.name !== 'listItem') continue;
    const list = $pos.node(d - 1);
    const start: unknown = list.attrs['start'];
    const marker =
      list.type.name === 'orderedList'
        ? `${(typeof start === 'number' ? start : 1) + $pos.index(d - 1) - bareBefore(list, $pos.index(d - 1))}. `
        : '- ';
    // 항목의 첫 문단에만 기호를 붙인다. 안쪽 목록이나 둘째 문단은 들여쓰기만 한다.
    const leads = d === $pos.depth && $pos.index(d) === 0;
    first = rest + (leads ? marker : ' '.repeat(marker.length));
    rest += ' '.repeat(marker.length);
  }
  return { first, rest };
}

export function copyText(doc: Node, from: number, to: number): string {
  const blocks: { text: string; pos: number }[] = [];
  doc.nodesBetween(from, to, (node, pos) => {
    if (node.isTextblock) {
      const start = pos + 1;
      const text = node.textBetween(
        Math.max(from - start, 0),
        Math.min(to - start, node.content.size),
        '',
        (leaf) => (leaf.type.name === 'hardBreak' ? '\n' : ''),
      );
      blocks.push({ text, pos });
      return false;
    }
    if (node.type.name === 'horizontalRule') blocks.push({ text: '---', pos });
    return true;
  });
  // 한 줄 안에서 고른 것은 그 글자만 준다.
  if (blocks.length === 1) return blocks[0]?.text ?? '';
  const text = blocks
    .map(({ text: t, pos }) => {
      if (from > pos + 1) return t; // 줄 중간부터 골랐다
      const { first, rest } = listPrefix(doc, pos);
      return first + t.replaceAll('\n', `\n${rest}`);
    })
    .join('\n');
  // 편집기는 글 끝에 늘 빈 문단을 하나 둔다. 전체를 골랐을 때 그것까지 복사하지 않는다.
  return from === 0 && to === doc.content.size
    ? text.replace(/\n+$/, '')
    : text;
}
