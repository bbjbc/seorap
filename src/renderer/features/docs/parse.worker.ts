// 마크다운 해석만 따로 돌린다. 특이한 문서는 해석에 수십 초가 걸리기도 해서 화면과 떼어 놓는다.
import { Marked } from 'marked';

const marked = new Marked({ gfm: true });

self.addEventListener('message', (e: MessageEvent<string>) => {
  let html: string | null = null;
  try {
    html = marked.parse(e.data, { async: false });
  } catch {
    /* 해석할 수 없는 문서. 화면이 원문을 보여 준다. */
  }
  self.postMessage(html);
});
