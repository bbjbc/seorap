// parse.worker.ts 를 부르는 쪽. 한 번에 문서 하나만 맡기고, 오래 걸리면 끊는다.
const TIMEOUT_MS = 2000;

let worker: Worker | null = null;
let cancel: (() => void) | null = null;

/** 마크다운을 HTML 로. 해석에 실패하거나 너무 오래 걸리면 null. 새로 부르면 앞의 것은 버린다. */
export function parseMarkdown(text: string): Promise<string | null> {
  cancel?.();
  worker ??= new Worker(new URL('./parse.worker.ts', import.meta.url), {
    type: 'module',
  });
  const w = worker;
  return new Promise((resolve) => {
    const finish = (html: string | null): void => {
      clearTimeout(timer);
      cancel = null;
      w.onmessage = null;
      w.onerror = null;
      resolve(html);
    };
    const stop = (): void => {
      w.terminate();
      worker = null;
      finish(null);
    };
    const timer = setTimeout(stop, TIMEOUT_MS);
    cancel = stop;
    w.onmessage = (e: MessageEvent<string | null>) => finish(e.data);
    w.onerror = stop;
    w.postMessage(text);
  });
}
