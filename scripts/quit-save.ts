// 종료 직전에 쓴 글과 미뤄 둔 삭제가 남는지 본다. 앱이 꺼진 뒤의 파일을 봐야 해서
// 확인은 run-tests.ts 가 한다. 여기서는 그 상황을 만들고 종료하기만 한다.
import type { DebugContext } from '../src/main/main';

export const LAST_WORDS = '종료 직전에 쓴 글';
export const DOOMED = '지울 것';

export default async function run({
  app,
  win,
  store,
}: DebugContext): Promise<void> {
  const js = (code: string): Promise<unknown> =>
    win.webContents.executeJavaScript(code, true);
  const until = async (code: string): Promise<void> => {
    for (let i = 0; i < 400; i++) {
      if (await js(code)) return;
      await new Promise((r) => setTimeout(r, 25));
    }
    throw new Error(`timed out: ${code}`);
  };
  await until('!!(window.__seorap && __seorap.booted())');
  await store.addText(DOOMED, { note: false });
  await js(`__seorap.setMode('board')`);
  await until("!!document.querySelector('.card .del')");
  await js("document.querySelector('.card .del').click()");
  await js(`__seorap.setMode('notes')`);
  await js('__seorap.newNote()');
  await js(`__seorap.typeIntoEditor('먼저 쓴 글')`);
  await until(
    "document.querySelector('.save-state')?.className.includes('saving') === false",
  );
  // 자동 저장(0.5초)이 돌기 전에 끈다.
  await js(`__seorap.typeIntoEditor('${LAST_WORDS}')`);
  app.quit();
}
