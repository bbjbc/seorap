// 개발용 기능 점검: 화면과 메인 프로세스가 실제로 이어져 있는지 본다.
// 화면이 필요 없는 로직(금고 암호화, 정리, 통계, 버전 비교, scrap:// 경로 규칙)은
// tests/unit 이 훑으므로 여기서는 다루지 않는다.
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  ClipboardItem,
  clipboard,
  type NativeImage,
  nativeImage,
  net,
} from 'electron';
import type { DebugContext } from '../src/main/main';

const ROOT = path.join(__dirname, '..', '..');

const writeImage = (img: NativeImage): Promise<void> =>
  clipboard.write([
    new ClipboardItem({
      'image/png': new Blob([new Uint8Array(img.toPNG())], {
        type: 'image/png',
      }),
    }),
  ]);

async function readImage(): Promise<NativeImage> {
  for (const it of await clipboard.read()) {
    if (it.types.includes('image/png')) {
      const v: unknown = await it.getType('image/png');
      if (v instanceof Blob)
        return nativeImage.createFromBuffer(Buffer.from(await v.arrayBuffer()));
    }
  }
  return nativeImage.createEmpty();
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

/** 렌더러의 AddResult 응답을 느슨하게 검증한다. */
function asAdd(v: unknown): Seorap.AddResult {
  assert(
    isRecord(v) && isRecord(v['item']),
    `AddResult expected, got ${JSON.stringify(v)}`,
  );
  return v as unknown as Seorap.AddResult;
}

export default async function run({
  app,
  win,
  store,
  vault,
}: DebugContext): Promise<void> {
  const sleep = (ms: number): Promise<void> =>
    new Promise((r) => setTimeout(r, ms));
  const js = (code: string): Promise<unknown> =>
    win.webContents.executeJavaScript(code, true);
  const log = (...a: unknown[]): void => console.log('[test]', ...a);
  const failures: string[] = [];

  /**
   * cond 가 참을 돌려줄 때까지 폴링한다. 고정 sleep 은 빠른 머신에서는 낭비이고 느린
   * 머신에서는 부족해서 테스트가 흔들렸다. 실패하면 마지막으로 본 값을 메시지에 담는다.
   */
  const waitFor = async <T>(
    label: string,
    cond: () => T | Promise<T>,
    timeout = 8000,
  ): Promise<T> => {
    const deadline = Date.now() + timeout;
    let last: unknown = '(not evaluated)';
    for (;;) {
      try {
        const v = await cond();
        if (v) return v;
        last = v;
      } catch (err) {
        last = err instanceof Error ? err.message : String(err);
      }
      if (Date.now() >= deadline)
        throw new Error(
          `timed out waiting for ${label} — last: ${JSON.stringify(last)}`,
        );
      await sleep(40);
    }
  };

  /** get() 이 want 와 같아질 때까지 기다린다. 다르면 마지막 값을 보여 준다. */
  const waitEqual = async <T>(
    label: string,
    get: () => T | Promise<T>,
    want: T,
  ): Promise<void> => {
    const json = JSON.stringify(want);
    await waitFor(
      `${label} to equal ${json}`,
      async () => JSON.stringify(await get()) === json,
    );
  };

  const check = async (
    name: string,
    fn: () => void | Promise<void>,
  ): Promise<void> => {
    try {
      // 앞 테스트가 열어 둔 모달을 닫는다. 남아 있으면 elementFromPoint 가 백드롭을
      // 집고, 스타 배너는 모달이 열린 동안 뜨지 않아 엉뚱한 테스트가 실패한다.
      await js('__seorap.resetUi()');
      await fn();
      log('PASS', name);
    } catch (err) {
      failures.push(name);
      log('FAIL', name, '-', err instanceof Error ? err.message : String(err));
    }
  };

  // 렌더러 부팅이 끝나기를 기다린다. 부팅 마지막의 setMode(lastMode) 가 테스트 도중에
  // 끼어들면 모드가 되돌아가고, 그러면 목록 렌더가 멈춰 여러 테스트가 한꺼번에 깨졌다.
  await waitFor(
    'renderer boot',
    () => js('!!(window.__seorap && __seorap.booted && __seorap.booted())'),
    20000,
  );

  await check('clipboard text → item', async () => {
    await clipboard.writeText(`클립보드 테스트 문장 ${Date.now()}`);
    const r = asAdd(await js('scrap.captureClipboard()'));
    assert(r.item.type === 'text' && !r.duplicate);
    const again = asAdd(await js('scrap.captureClipboard()'));
    assert(again.duplicate, 'duplicate detection');
  });

  await check('clipboard image → item + thumb', async () => {
    const img = nativeImage
      .createFromPath(path.join(ROOT, 'assets', 'icon.png'))
      .resize({ width: 900, height: 600 });
    await writeImage(img);
    const r = asAdd(await js('scrap.captureClipboard()'));
    assert(r.item.type === 'image', 'type');
    assert(r.item.width === 900 && r.item.height === 600, 'size');
    const thumbPath = store.absThumb(store.get(r.item.id));
    assert(thumbPath && fs.existsSync(thumbPath), 'thumb file');
    const thumb = nativeImage.createFromPath(thumbPath);
    assert.strictEqual(thumb.getSize().width, 400, 'thumb width 400');
  });

  await check(
    'the same image put into a note reuses the board item',
    async () => {
      const img = store.items.find((i) => i.type === 'image');
      assert(img, 'image item exists');
      const itemsDir = path.join(store.dir, 'items');
      const thumbsDir = path.join(store.dir, 'thumbs');
      const before = {
        items: fs.readdirSync(itemsDir).length,
        thumbs: fs.readdirSync(thumbsDir).length,
        count: store.items.length,
      };
      // 보드에 담길 때 이미 원본(items/)과 썸네일(thumbs/)이 둘 다 만들어져 있다.
      assert(img.file?.startsWith('items/'), `original in items/: ${img.file}`);
      assert(
        img.thumb?.startsWith('thumbs/'),
        `thumb in thumbs/: ${img.thumb}`,
      );

      // 편집기에 붙여넣는 것과 같은 경로. 같은 바이트라 해시가 걸린다.
      const bytes = fs.readFileSync(path.join(store.dir, img.file ?? ''));
      const again = await store.addBuffer(bytes, 'pasted.png');
      assert.strictEqual(
        again?.duplicate,
        true,
        'recognised as the same image',
      );
      assert.strictEqual(again?.item.id, img.id, 'same item, not a copy');

      const after = {
        items: fs.readdirSync(itemsDir).length,
        thumbs: fs.readdirSync(thumbsDir).length,
        count: store.items.length,
      };
      assert.deepStrictEqual(after, before, 'no new file and no new item');
    },
  );

  await check('clipboard url → link', async () => {
    await clipboard.writeText('https://example.com/');
    const r = asAdd(await js('scrap.captureClipboard()'));
    assert(r.item.type === 'link' && r.item.url === 'https://example.com/');
  });

  await check('clipboard file → item, and back', async () => {
    await clipboard.write([
      new ClipboardItem({
        'text/uri-list': pathToFileURL(
          path.join(ROOT, 'package.json'),
        ).toString(),
      }),
    ]);
    const r = asAdd(await js('scrap.captureClipboard()'));
    assert(
      r.item.type === 'file' && r.item.title === 'package.json',
      JSON.stringify(r),
    );
    await js(`scrap.copyItem(${JSON.stringify(r.item.id)})`);
    const items = await clipboard.read();
    assert(
      items[0]?.types.includes('text/uri-list'),
      'file copied back as uri-list',
    );
  });

  await check('copy item back to clipboard', async () => {
    const txt = store.items.find(
      (i) => i.type === 'text' && (i.text ?? '').startsWith('클립보드 테스트'),
    );
    assert(txt, 'text item exists');
    await js(`scrap.copyItem(${JSON.stringify(txt.id)})`);
    assert.strictEqual(await clipboard.readText(), txt.text);
    const img = store.items.find((i) => i.type === 'image');
    assert(img, 'image item exists');
    await js(`scrap.copyItem(${JSON.stringify(img.id)})`);
    assert(!(await readImage()).isEmpty(), 'image on clipboard');
  });

  await check('note autosave through editor', async () => {
    await js(`__seorap.setMode('notes')`);
    await js(`__seorap.newNote()`);
    const newId = String(
      await waitFor('note created', () => js('__seorap.noteId()')),
    );
    await js(`__seorap.typeIntoEditor('자동 저장 테스트\\n둘째 줄')`);
    await waitFor(
      'autosave to land',
      () => store.get(newId)?.title === '자동 저장 테스트',
    );
    const id = await js('__seorap.noteId()');
    assert(typeof id === 'string');
    const it = store.get(id);
    assert(
      it?.text === '자동 저장 테스트\n둘째 줄',
      `text saved: ${JSON.stringify(it?.text)}`,
    );
    assert.strictEqual(it.title, '자동 저장 테스트');
    const p = store.absPath(it);
    assert(p && fs.readFileSync(p, 'utf8') === '자동 저장 테스트\n둘째 줄');
    assert(it.note === true);
  });

  await check('an image inside a note can be copied back out', async () => {
    const image = store.items.find((i) => i.type === 'image');
    assert(image?.file, 'image item exists');
    const openId = String(await js('__seorap.noteId()'));
    const before = store.readFullText(store.get(openId));
    await js(`__seorap.setNoteMd(true)`);
    await js(
      `__seorap.typeIntoEditor(${JSON.stringify(`그림\n\n![](scrap://${image.file})\n`)})`,
    );
    const at = (await waitFor('image drawn', () =>
      js(`(() => {
        const i = document.querySelector('#mdEditor img');
        if (!i || !i.naturalWidth) return null;
        const r = i.getBoundingClientRect();
        return { x: Math.round(r.x + 40), y: Math.round(r.y + 40) };
      })()`),
    )) as { x: number; y: number };
    const click = (x: number, y: number): void => {
      win.webContents.sendInputEvent({ type: 'mouseMove', x, y });
      for (const type of ['mouseDown', 'mouseUp'] as const)
        win.webContents.sendInputEvent({
          type,
          x,
          y,
          button: 'left',
          clickCount: 1,
        });
    };
    await clipboard.writeText('복사 전');
    // 글을 먼저 눌러 편집을 시작한 뒤 그림을 고른다.
    click(at.x, at.y - 55);
    await waitFor('editing', () =>
      js("document.activeElement.id === 'mdEditor'"),
    );
    click(at.x, at.y);
    await waitFor('image selected', () =>
      js("!!document.querySelector('#mdEditor img.ProseMirror-selectednode')"),
    );
    win.webContents.copy(); // Ctrl+C 와 같은 copy 이벤트를 낸다
    const size = await waitFor('image on the clipboard', async () => {
      const img = await readImage();
      return img.isEmpty() ? null : img.getSize();
    });
    assert.deepStrictEqual(size, { width: image.width, height: image.height });
    await js(`__seorap.typeIntoEditor(${JSON.stringify(before)})`);
    await waitFor(
      'note restored',
      () => store.readFullText(store.get(openId)) === before,
    );
  });

  await check('notes never show up on the board', async () => {
    const id = await js('__seorap.noteId()');
    assert(typeof id === 'string');
    await js(`__seorap.setMode('board')`);
    await waitFor('board rendered', () =>
      js("document.querySelectorAll('#grid .card').length > 0"),
    );
    const onBoard = await js(
      `document.querySelectorAll('#grid .card[data-id="${id}"]').length`,
    );
    assert.strictEqual(onBoard, 0, 'note card must not render on board');
    const clip = store.items.find((i) => i.type === 'text' && !i.note);
    assert(clip, 'a clipboard text item exists');
    const clipOnBoard = await js(
      `document.querySelectorAll('#grid .card[data-id="${clip.id}"]').length`,
    );
    assert.strictEqual(clipOnBoard, 1, 'clipboard text still renders on board');
    await js(`__seorap.setMode('notes')`);
    await waitFor('note list rendered', () =>
      js("document.querySelectorAll('#noteList .note-item').length > 0"),
    );
  });

  await check('Ctrl+F finds inside the open note, not the list', async () => {
    // 순수 텍스트 모드. 여기서는 일치 위치가 문자열 오프셋이라 선택 범위까지 확인한다.
    await js(`__seorap.setNoteMd(false)`);
    await waitFor('plain editor mounted', () =>
      js("!!document.getElementById('editor')"),
    );
    await js(`__seorap.typeIntoEditor('사과 바나나 사과\\n포도 사과')`);
    await waitFor('editor filled', () =>
      js("document.getElementById('editor').value.includes('사과')"),
    );
    const r = (await js(`__seorap.findInNote('사과')`)) as {
      open: boolean;
      count: number;
      index: number;
      selStart: number;
      selEnd: number;
    };
    assert(r.open, 'find bar open');
    assert.strictEqual(r.count, 3, 'three matches');
    assert.strictEqual(r.index, 0);
    assert.deepStrictEqual(
      [r.selStart, r.selEnd],
      [0, 2],
      'first match selected',
    );
    // 리스트 검색칸은 건드리지 않는다
    assert.strictEqual(await js(`document.activeElement.id`), 'findInput');
    await js(`__seorap.closeFind()`);
    assert.strictEqual(
      await js(`document.getElementById('findBar').hidden`),
      true,
    );
    await js(`__seorap.typeIntoEditor('자동 저장 테스트\\n둘째 줄')`);
    const openId = String(await js('__seorap.noteId()'));
    await waitFor(
      'note text restored',
      () => store.get(openId)?.title === '자동 저장 테스트',
    );
  });

  await check('the same find works in the rich text editor', async () => {
    await js(`__seorap.setNoteMd(true)`);
    await waitFor('rich text editor mounted', () =>
      js("!!document.getElementById('mdEditor')"),
    );
    await js(`__seorap.typeIntoEditor('사과 바나나 사과\\n\\n포도 사과')`);
    await waitFor('editor filled', () =>
      js("__seorap.editorText().includes('사과')"),
    );

    const r = (await js(`__seorap.findInNote('사과')`)) as {
      open: boolean;
      count: number;
      index: number;
    };
    assert(r.open, 'find bar open');
    assert.strictEqual(r.count, 3, 'three matches');
    assert.strictEqual(r.index, 0);
    // 강조는 확장이 덧그린다. 순수 텍스트 모드의 거울 div 는 여기 없다.
    assert.strictEqual(
      await js(
        "document.querySelectorAll('#mdEditor .find-and-replace-result').length",
      ),
      3,
      'all matches highlighted',
    );
    assert.strictEqual(await js(`document.activeElement.id`), 'findInput');
    // 찾기 칸에서 Enter 를 누를 때마다 한 칸씩 가고, 끝에서 처음으로 돈다.
    const enter = async (shift = false): Promise<unknown> => {
      await js(
        `document.getElementById('findInput').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', shiftKey: ${shift}, bubbles: true, cancelable: true }))`,
      );
      return js(
        `[document.getElementById('findCount').textContent, [...document.querySelectorAll('#mdEditor .find-and-replace-result')].findIndex((el) => el.classList.contains('find-and-replace-result-current')) + 1]`,
      );
    };
    assert.deepStrictEqual(await enter(), ['2 / 3', 2]);
    assert.deepStrictEqual(await enter(), ['3 / 3', 3]);
    assert.deepStrictEqual(await enter(), ['1 / 3', 1]);
    assert.deepStrictEqual(await enter(true), ['3 / 3', 3]);
    // 화면 밖의 일치로 가면 거기까지 스크롤한다.
    await js(
      `__seorap.typeIntoEditor('사과\\n\\n' + 'x\\n\\n'.repeat(80) + '사과')`,
    );
    await js(`__seorap.findInNote('사과')`);
    await enter();
    assert.deepStrictEqual(await enter(), ['1 / 2', 1]);
    assert.deepStrictEqual(await enter(), ['2 / 2', 2]);
    assert.strictEqual(
      await js(`(() => {
        const hit = document.querySelector('.find-and-replace-result-current').getBoundingClientRect();
        const box = document.querySelector('.md-editor-wrap').getBoundingClientRect();
        return hit.top >= box.top && hit.bottom <= box.bottom;
      })()`),
      true,
      'scrolled to the match',
    );
    await js(`__seorap.closeFind()`);
  });

  await check(
    'opening a note with the find bar open keeps the app alive',
    async () => {
      const fence = String.fromCharCode(96, 96, 96);
      const endings = [
        `code\n\n${fence}ts\nconst apple = 1;\n${fence}`,
        'list\n\n- apple\n- pear',
        'heading\n\n# apple',
        'rule apple\n\n---',
        'text apple',
      ];
      const ids: string[] = [];
      for (const text of endings) {
        const r = await store.addText(text, { source: 'manual', note: true });
        assert(r);
        store.update(r.item.id, { md: true });
        ids.push(r.item.id);
      }
      const before = String(await js('__seorap.noteId()'));
      await js(`__seorap.setMode('notes')`);
      const open = async (id: string): Promise<void> => {
        await js(`__seorap.openNote(${JSON.stringify(id)})`);
        await waitFor('opened', () =>
          js(
            `__seorap.noteId() === ${JSON.stringify(id)} && !!document.getElementById('mdEditor')`,
          ),
        );
      };
      await open(String(ids.at(-1)));
      await js(`__seorap.findInNote('apple')`);
      for (const [i, id] of ids.entries()) {
        const saved = store.get(id)?.updatedAt;
        await open(id);
        await waitFor(`match in "${endings[i]}"`, () =>
          js(
            "document.querySelectorAll('#mdEditor .find-and-replace-result').length === 1",
          ),
        );
        // 열기만 한 메모는 고친 것이 아니다. 자동 저장(0.5초)이 돌 시간을 준다.
        await sleep(700);
        assert.strictEqual(store.get(id)?.updatedAt, saved, 'not edited');
      }
      await js('__seorap.closeFind()');
      await js(`__seorap.openNote(${JSON.stringify(before)})`);
      await store.remove(ids);
    },
  );

  await check(
    'code blocks keep their language and get highlighted',
    async () => {
      await js(`__seorap.setNoteMd(true)`);
      await waitFor('rich text editor mounted', () =>
        js("!!document.getElementById('mdEditor')"),
      );
      const openId = String(await js('__seorap.noteId()'));
      await js(
        `__seorap.typeIntoEditor('\\u0060\\u0060\\u0060ts\\nconst n: number = 42;\\n\\u0060\\u0060\\u0060')`,
      );
      await waitFor('code block rendered', () =>
        js("document.querySelectorAll('#mdEditor pre code').length === 1"),
      );

      // lowlight 가 언어를 알아야 토큰에 색이 붙는다.
      assert.strictEqual(
        await js(
          "document.querySelector('#mdEditor pre code').className.includes('language-ts')",
        ),
        true,
        'language kept on the node',
      );
      // 강조가 붙으면 코드 안이 span 으로 쪼개진다. 맨 코드 블록에는 span 이 없다.
      assert(
        Number(
          await js(
            "document.querySelectorAll('#mdEditor pre code span').length",
          ),
        ) > 0,
        'tokens highlighted',
      );

      // 저장되는 본문은 여전히 언어가 붙은 마크다운 울타리다.
      await waitFor(
        'fence saved with language',
        () => store.get(openId)?.text?.includes('```ts') === true,
      );

      // 순수 텍스트로 내려가도 울타리가 그대로 보인다.
      await js(`__seorap.setNoteMd(false)`);
      await waitFor('plain editor mounted', () =>
        js("!!document.getElementById('editor')"),
      );
      const plain = String(await js("document.getElementById('editor').value"));
      assert(plain.includes('```ts'), `fence kept in source: ${plain}`);
      assert(plain.includes('const n: number = 42;'), 'code body kept');
      await js(`__seorap.setNoteMd(true)`);
    },
  );

  await check(
    'the code block shows its language and can change it',
    async () => {
      await js(`__seorap.setNoteMd(true)`);
      await waitFor('rich text editor mounted', () =>
        js("!!document.getElementById('mdEditor')"),
      );
      const openId = String(await js('__seorap.noteId()'));
      await js(
        `__seorap.typeIntoEditor('\\u0060\\u0060\\u0060ts\\nconst n = 42;\\n\\u0060\\u0060\\u0060')`,
      );
      await waitFor('code block rendered', () =>
        js("document.querySelectorAll('#mdEditor .code-block').length === 1"),
      );

      // 지금 언어가 보여야 한다. 울타리의 ts 가 아니라 읽을 수 있는 이름으로.
      assert.strictEqual(
        await js("document.querySelector('#mdEditor .code-lang').textContent"),
        'TypeScript',
        'current language shown',
      );
      assert.strictEqual(
        await js("document.querySelector('#mdEditor .code-lang-pick').value"),
        'typescript',
        'picker matches the fence',
      );
      assert(
        Number(
          await js(
            "document.querySelectorAll('#mdEditor .code-lang-pick option').length",
          ),
        ) > 5,
        'languages listed',
      );

      // 드롭다운으로 파이썬을 고르면 본문의 울타리까지 따라 바뀌어야 한다.
      await js(`(() => {
      const sel = document.querySelector('#mdEditor .code-lang-pick');
      const setter = Object.getOwnPropertyDescriptor(
        HTMLSelectElement.prototype, 'value').set;
      setter.call(sel, 'python');
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
      await waitFor('label follows the picker', async () => {
        const v = await js(
          "document.querySelector('#mdEditor .code-lang').textContent",
        );
        return v === 'Python';
      });
      await waitFor(
        'fence rewritten in the saved body',
        () => store.get(openId)?.text?.includes('```python') === true,
      );
    },
  );

  await check(
    'markdown keeps < > & literal instead of HTML entities',
    async () => {
      const openId = String(await js('__seorap.noteId()'));
      // 순수 텍스트로 적어 두고 위지위그로 넘어갔다가, 거기서 한 글자 고쳐 저장까지 시킨다.
      // 직렬화가 한 번이라도 돌면 그때 엔티티가 파일에 박힌다.
      const cases = ['a -> b', 'x > y', 'a & b', '5 < 6 and 7 > 6'];
      for (const src of cases) {
        await js(`__seorap.setNoteMd(false)`);
        await waitFor('plain editor', () =>
          js("!!document.getElementById('editor')"),
        );
        await js(`__seorap.typeIntoEditor(${JSON.stringify(src)})`);
        await js(`__seorap.setNoteMd(true)`);
        await waitFor('rich editor', () =>
          js("!!document.getElementById('mdEditor')"),
        );

        const back = String(await js('__seorap.editorText()'));
        assert.strictEqual(back, src, `round trip of ${JSON.stringify(src)}`);
        assert(
          !back.includes('&gt;') &&
            !back.includes('&lt;') &&
            !back.includes('&amp;'),
          `no entities in ${JSON.stringify(back)}`,
        );
        await waitFor(
          'saved body stays literal',
          () => store.get(openId)?.text === src,
        );
      }

      // 코드 블록 안에 일부러 적은 엔티티는 그대로 남아야 한다. 되돌리면 그것도 손상이다.
      const fence = String.fromCharCode(96, 96, 96);
      const withCode = `${fence}html\n&lt;div&gt; and <b>\n${fence}`;
      await js(`__seorap.setNoteMd(false)`);
      await waitFor('plain editor', () =>
        js("!!document.getElementById('editor')"),
      );
      await js(`__seorap.typeIntoEditor(${JSON.stringify(withCode)})`);
      await js(`__seorap.setNoteMd(true)`);
      await waitFor('rich editor', () =>
        js("!!document.getElementById('mdEditor')"),
      );
      const codeBack = String(await js('__seorap.editorText()'));
      assert(
        codeBack.includes('&lt;div&gt;'),
        `entities inside code left alone: ${codeBack}`,
      );
      assert(codeBack.includes('<b>'), `raw tag inside code kept: ${codeBack}`);
    },
  );

  await check('switching editors keeps the markdown body intact', async () => {
    const openId = String(await js('__seorap.noteId()'));
    await js(`__seorap.typeIntoEditor('# 제목\\n\\n**굵게** 그리고 보통')`);
    await waitFor(
      'markdown saved',
      () => store.get(openId)?.text?.includes('**굵게**') === true,
    );

    // 위지위그 -> 순수 텍스트: 원문이 그대로 보여야 한다.
    await js(`__seorap.setNoteMd(false)`);
    await waitFor('plain editor mounted', () =>
      js("!!document.getElementById('editor')"),
    );
    const plain = String(await js("document.getElementById('editor').value"));
    assert(plain.includes('# 제목'), 'heading kept as markdown source');
    assert(plain.includes('**굵게**'), 'bold kept as markdown source');

    // 다시 위지위그로: 마크다운이 요소로 그려져야 한다.
    await js(`__seorap.setNoteMd(true)`);
    await waitFor('rich text editor mounted', () =>
      js("!!document.getElementById('mdEditor')"),
    );
    assert.strictEqual(
      await js("document.querySelectorAll('#mdEditor h1').length"),
      1,
      'heading rendered',
    );
    assert.strictEqual(
      await js("document.querySelectorAll('#mdEditor strong').length"),
      1,
      'bold rendered',
    );
    // 저장된 본문은 어느 쪽을 거쳐도 여전히 마크다운이다.
    assert(
      String(store.get(openId)?.text).includes('# 제목'),
      'file still holds markdown',
    );
  });

  await check(
    'note list drag reorder switches to manual sort and persists order',
    async () => {
      const a = (
        await store.addText('정렬 A', { source: 'manual', note: true })
      )?.item;
      const b = (
        await store.addText('정렬 B', { source: 'manual', note: true })
      )?.item;
      const c = (
        await store.addText('정렬 C', { source: 'manual', note: true })
      )?.item;
      assert(a && b && c);
      // 목록에 세 메모가 최신순으로 그려질 때까지 기다린다 (고정 sleep 은 느린 머신에서 부족했다)
      await waitEqual(
        'recent first',
        async () =>
          ((await js('__seorap.noteListIds()')) as string[]).slice(0, 3),
        [c.id, b.id, a.id],
      );
      await js(
        `__seorap.moveNote(${JSON.stringify(a.id)}, ${JSON.stringify(c.id)})`,
      ); // A 를 C 앞으로
      await waitEqual(
        'manual order applied',
        async () =>
          ((await js('__seorap.noteListIds()')) as string[]).slice(0, 3),
        [a.id, c.id, b.id],
      );
      const s = (await js(
        'scrap.getSettings().then(r => r.settings.notes.sort)',
      )) as string;
      assert.strictEqual(s, 'manual');
      assert.strictEqual(store.get(a.id)?.order, 0);
      assert.strictEqual(store.get(c.id)?.order, 1);
      assert.strictEqual(store.get(b.id)?.order, 2);
      assert.strictEqual(
        await js(`document.querySelectorAll('#noteList .group').length`),
        0,
        'no group headers in manual mode',
      );
      await js(`scrap.setSettings({ notes: { sort: 'recent' } })`);
      await waitFor('sort back to recent', () =>
        js("scrap.getSettings().then(r => r.settings.notes.sort === 'recent')"),
      );
      await store.remove([a.id, b.id, c.id]);
      await waitFor(
        'notes removed',
        () => !store.get(a.id) && !store.get(b.id) && !store.get(c.id),
      );
    },
  );

  await check('the note list folds away and comes back', async () => {
    const collapsed = () =>
      js(
        "document.querySelector('#viewNotes .side').classList.contains('collapsed')",
      );
    assert.strictEqual(await collapsed(), false, 'starts open');
    await js("document.getElementById('btnNoteSidebar').click()");
    await waitFor('list folded', collapsed);
    assert.strictEqual(
      await js('scrap.getSettings().then(r => r.settings.notes.sidebar)'),
      false,
      'fold is remembered',
    );
    // 접힌 채로 메모가 없어도 되돌릴 수 있어야 한다
    await js("document.getElementById('btnNoteSidebar').click()");
    await waitFor('list back', async () => !(await collapsed()));
  });

  await check('empty note is discarded on leave', async () => {
    await js(`__seorap.newNote()`);
    const id = await waitFor('note created', () => js('__seorap.noteId()'));
    assert(typeof id === 'string' && store.get(id), 'created');
    await js(`__seorap.setMode('board')`);
    await waitFor('empty note discarded', () => !store.get(id));
    assert(!store.get(id), 'deleted after leaving');
  });

  // 회귀 방지: + 를 연타하면 새 메모를 기다리는 동안 편집기가 비어 보이고 목록이 깜빡였다.
  // 이제 새 메모를 받은 뒤에 이전 것을 정리하고, 겹친 요청은 하나로 합친다.
  await check('rapid new-note clicks never blank the editor', async () => {
    await js(`__seorap.setMode('notes')`);
    await js(`__seorap.newNote()`);
    await waitFor('first note open', () => js('!!__seorap.noteId()'));
    const r = (await js(`(async () => {
      let frames = 0;
      let blank = 0;
      let go = true;
      const tick = () => {
        frames++;
        if (!document.getElementById('editorEmpty').hidden) blank++;
        if (go) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
      for (let i = 0; i < 10; i++) {
        document.getElementById('btnNewNote').click();
        await new Promise((r) => setTimeout(r, 0));
      }
      await new Promise((r) => setTimeout(r, 400));
      go = false;
      return { frames, blank, open: !!__seorap.noteId() };
    })()`)) as { frames: number; blank: number; open: boolean };
    // 단정보다 먼저 정리한다. 실패해도 빈 메모가 남아 다음 테스트를 흔들지 않게.
    await js(`__seorap.setMode('board')`);
    assert(r.frames > 5, `expected to sample several frames, got ${r.frames}`);
    assert.strictEqual(
      r.blank,
      0,
      `editor was blank in ${r.blank}/${r.frames} frames while clicking +`,
    );
    assert(r.open, 'a note stays open after the clicks');
  });

  // 아래 두 검사는 열린 금고가 필요하다. 암호화·잠금·백오프는 tests/unit/main/vault.test.ts 가 본다.
  if (!vault.exists) vault.setup('Correct-Horse-Battery-2026!');
  else vault.unlock('Correct-Horse-Battery-2026!');

  // 회귀 방지: 금고가 열린 상태에서 빈 안내 패널이 창 전체를 덮어 클릭을 삼키던 버그 (v0.1.0)
  await check(
    'vault open state does not block clicks on the rail',
    async () => {
      await js(`__seorap.setMode('vault')`);
      await js(`__seorap.refreshVault()`);
      await waitFor('vault view visible', () =>
        js(
          "document.getElementById('app').dataset.mode === 'vault' && !document.getElementById('viewVault').hidden",
        ),
      );
      // 좌표는 버튼 자기 사각형에서 구한다. 예전에는 (33,140) 을 박아 두어 레일 레이아웃이
      // 바뀌거나 모달이 떠 있으면 엉뚱한 것을 집고 실패했다.
      const hit = await js(
        `(() => {
        const btn = document.querySelector('.rail-btn[data-mode="notes"]');
        if (!btn) return 'no-button';
        const r = btn.getBoundingClientRect();
        const el = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        const own = el && el.closest('.rail-btn');
        return (own && own.dataset.mode) || (el && el.id) || (el && el.className) || 'none';
      })()`,
      );
      assert.strictEqual(
        hit,
        'notes',
        `notes rail button must be on top of its own center, got ${String(hit)}`,
      );
      const paneHit = await js(
        `(() => { const el = document.elementFromPoint(700, 400); return el ? el.className : 'none'; })()`,
      );
      assert(
        !String(paneHit).includes('editor-empty'),
        'empty-state panel must not receive pointer events',
      );
      await js(`__seorap.setMode('board')`);
    },
  );

  await check('vault copy clears clipboard later', async () => {
    const e = vault.add({ name: 'clip', password: 'secret-value-1' });
    await js(`scrap.setSettings({ vault: { clipboardClearSeconds: 5 } })`);
    const r = await js(`scrap.vault.copy(${JSON.stringify(e.id)}, 'password')`);
    assert(isRecord(r) && r['ok'] === true && r['result'] === true, 'copy ok');
    assert.strictEqual(await clipboard.readText(), 'secret-value-1');
    await waitFor(
      'clipboard cleared',
      async () => (await clipboard.readText()) !== 'secret-value-1',
      12000,
    );
    assert.notStrictEqual(
      await clipboard.readText(),
      'secret-value-1',
      'should be cleared',
    );
    vault.remove(e.id);
    await js(`scrap.setSettings({ vault: { clipboardClearSeconds: 30 } })`);
  });

  // 어떤 주소를 허용하는지는 tests/unit/main/scrap-url.test.ts 가 훑는다.
  // 여기서는 그 판단이 실제 프로토콜 핸들러에 연결돼 있는지만 본다.
  await check(
    'scrap:// protocol serves a thumb and refuses the vault',
    async () => {
      const img = store.items.find((i) => i.type === 'image' && i.thumb);
      assert(img?.thumb, 'image with thumb');
      const status = async (u: string): Promise<number | 'err'> => {
        try {
          return (await net.fetch(u)).status;
        } catch {
          return 'err';
        }
      };
      assert.strictEqual(await status(`scrap://${img.thumb}`), 200);
      assert.notStrictEqual(await status('scrap://vault.json'), 200);
    },
  );

  await check(
    'a very long note keeps its tail in the rich editor',
    async () => {
      const body = Array.from({ length: 9000 }, (_, i) => `줄 ${i}`).join(
        '\n\n',
      );
      const item = (await store.addText(body, { note: true }))?.item;
      assert(item);
      store.update(item.id, { md: true });
      await js(`__seorap.setMode('notes'); __seorap.openNote('${item.id}')`);
      await waitFor('opened', () =>
        js(
          `__seorap.noteId() === '${item.id}' && !!document.getElementById('mdEditor')`,
        ),
      );
      await js(`document.getElementById('mdEditor').focus()`);
      win.webContents.insertText('고침 ');
      await waitFor('saved', () => store.readFullText(item).includes('고침'));
      const saved = store.readFullText(item);
      assert(
        saved.endsWith('줄 8999'),
        `tail lost: ${saved.length} of ${body.length}`,
      );
      // 저장 응답이 돌아온 뒤 순수 텍스트로 바꿔도 전체가 보여야 한다.
      await js('__seorap.setNoteMd(false)');
      await waitFor('plain editor', () =>
        js(`!!document.getElementById('editor')`),
      );
      assert(
        (await js(
          `document.getElementById('editor').value.endsWith('줄 8999')`,
        )) === true,
        'plain text is whole',
      );
      await store.remove([item.id]);
    },
  );

  await check(
    'Delete on the board only removes what is visibly selected',
    async () => {
      const memo = (await store.addText(`메모가 될 글 ${Date.now()}`))?.item;
      const hidden = (await store.addText(`필터에 가려질 글 ${Date.now()}`))
        ?.item;
      assert(memo && hidden);
      const card = (id: string): string =>
        `document.querySelector('.card[data-id="${id}"]')`;
      const pressDelete = async (): Promise<void> => {
        await js('document.activeElement.blur()');
        win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Delete' });
        win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Delete' });
        await sleep(150);
      };
      const alive = (id: string): Promise<unknown> =>
        js(`__seorap.items().some((i) => i.id === '${id}')`);
      await js(`__seorap.setMode('board')`);
      await waitFor('cards', () =>
        js(`!!${card(memo.id)} && !!${card(hidden.id)}`),
      );
      // 카드를 두 번 눌러 메모로 보낸 뒤 보드로 돌아와 Delete
      await js(
        `${card(memo.id)}.click(); ${card(memo.id)}.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`,
      );
      await waitFor('note open', () =>
        js(`__seorap.noteId() === '${memo.id}'`),
      );
      await js(`__seorap.setMode('board')`);
      await pressDelete();
      assert.strictEqual(await alive(memo.id), true, 'the memo is still there');
      // 카드를 고른 뒤 다른 종류로 필터를 바꾸고 Delete
      await js(`${card(hidden.id)}.click()`);
      await js(`document.querySelector('.chip[data-type="image"]').click()`);
      await pressDelete();
      await js(`document.querySelector('.chip[data-type="all"]').click()`);
      assert.strictEqual(
        await alive(hidden.id),
        true,
        'the hidden card is still there',
      );
    },
  );

  await check(
    'saving something again calls off its pending delete',
    async () => {
      const text = `지웠다 다시 ${Date.now()}`;
      const item = (await store.addText(text))?.item;
      assert(item);
      await waitFor('card', () =>
        js(`!!document.querySelector('.card[data-id="${item.id}"]')`),
      );
      await js(
        `document.querySelector('.card[data-id="${item.id}"] .del').click()`,
      );
      await js(`scrap.addText(${JSON.stringify(text)}, { note: false })`);
      await waitFor('card is back', () =>
        js(`!!document.querySelector('.card[data-id="${item.id}"]')`),
      );
      assert.strictEqual(
        await js(`document.getElementById('undoBar').hidden`),
        true,
      );
      await sleep(6300); // 삭제가 확정될 시각이 지나도 남아 있어야 한다
      assert(store.get(item.id), 'still stored');
    },
  );

  await check(
    'moving text inside an editor does not create an item',
    async () => {
      await js(`__seorap.setMode('notes')`);
      await js('__seorap.newNote()');
      await waitFor('editor', () =>
        js(`!!document.querySelector('#mdEditor p')`),
      );
      const before = store.items.length;
      await js(`(() => {
      const p = document.querySelector('#mdEditor p');
      const dataTransfer = new DataTransfer();
      dataTransfer.setData('text/plain', '옮기는 글');
      const { x, y } = p.getBoundingClientRect();
      for (const type of ['dragstart', 'dragenter', 'dragover', 'drop', 'dragend'])
        p.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer, clientX: x + 4, clientY: y + 4 }));
    })()`);
      await sleep(300);
      assert.strictEqual(store.items.length, before);
      // 밖에서 끌어온 글은 여전히 저장된다.
      await js(`(() => {
      const dataTransfer = new DataTransfer();
      dataTransfer.setData('text/plain', '밖에서 온 글 ${Date.now()}');
      for (const type of ['dragenter', 'dragover', 'drop'])
        document.body.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer }));
    })()`);
      await waitFor(
        'outside drop saved',
        () => store.items.length === before + 1,
      );
    },
  );

  await check('every card is reachable on a huge screen', async () => {
    const extra = Array.from(
      { length: 700 },
      (_, i) =>
        ({
          ...store.items[0],
          id: `big${i}`,
          type: 'text' as const,
          note: false,
          pinned: false,
          text: `c${i}`,
        }) as Seorap.Item,
    );
    const original = store.items;
    store.items = [...original, ...extra];
    try {
      await js(`__seorap.setMode('board')`);
      await js(`scrap.setSettings({ board: { cardSize: 'small' } })`);
      win.webContents.setZoomFactor(0.25);
      win.webContents.send('items:changed', { type: 'reload' });
      await waitFor('all cards or a scrollbar', () =>
        js(`(() => {
          const s = document.getElementById('boardScroll');
          const n = document.querySelectorAll('.card').length;
          return n >= 700 || (n > 120 && s.scrollHeight > s.clientHeight + 600);
        })()`),
      );
    } finally {
      win.webContents.setZoomFactor(1);
      store.items = original;
      win.webContents.send('items:changed', { type: 'reload' });
      await js(`scrap.setSettings({ board: { cardSize: 'medium' } })`);
    }
  });

  await check(
    'what was just typed in the vault survives locking and hiding',
    async () => {
      const pw = 'Correct-Horse-9x';
      // 앞선 테스트가 만든 금고가 있으면 이 테스트는 따로 만든 금고 파일을 쓴다.
      const file = vault.file;
      vault.lock();
      vault.setFile(path.join(store.dir, 'vault-typing.json'));
      try {
        vault.setup(pw);
        const { id } = vault.add({ name: '메일', notes: '옛 메모' });
        const type = async (text: string): Promise<void> => {
          await js(`__seorap.setMode('vault')`);
          await js('__seorap.refreshVault()');
          await js(`__seorap.selectSecret('${id}')`);
          await js(`(() => {
          const el = document.getElementById('vNotes');
          Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(el, ${JSON.stringify(text)});
          el.dispatchEvent(new Event('input', { bubbles: true }));
        })()`);
        };
        const notesAfterLock = async (): Promise<string | undefined> => {
          await waitFor('locked', () => !vault.unlocked);
          vault.unlock(pw);
          return vault.list()[0]?.notes;
        };
        await type('잠그기 직전');
        await js(`document.getElementById('btnLock').click()`);
        assert.strictEqual(await notesAfterLock(), '잠그기 직전');
        await type('숨기기 직전');
        win.hide();
        assert.strictEqual(await notesAfterLock(), '숨기기 직전');
        win.showInactive();
      } finally {
        vault.lock();
        vault.setFile(file);
      }
    },
  );

  await check('auto-collect watcher picks up new clipboard text', async () => {
    await js(`scrap.setSettings({ autoCollect: true })`);
    await sleep(1200);
    // 앞선 비밀번호 복사가 watcher.ignore 창을 남겼을 수 있다. 그 창 안에서 바뀐 내용은
    // 수집되지 않고 기준점으로 흡수되므로, 매번 다른 내용을 써서 창이 지나가면 잡히게 한다.
    const marker = `자동 수집 ${Date.now()}`;
    let attempt = 0;
    await waitFor(
      'clipboard text collected',
      async () => {
        await clipboard.writeText(`${marker} #${attempt++}`);
        await sleep(900);
        return store.items.some((i) => (i.text ?? '').startsWith(marker));
      },
      15000,
    );
    await js(`scrap.setSettings({ autoCollect: false })`);
  });

  await check(
    'star nudge appears once after 7 days and respects dismissal',
    async () => {
      await js(
        `scrap.setSettings({ installedAt: Date.now() - 8 * 86400e3, starNudge: { done: false, snoozeUntil: 0 } })`,
      );
      await js(`__seorap.setMode('board')`);
      await waitFor('installedAt applied', () =>
        js('__seorap.starNudgeState().installedAt < Date.now() - 7 * 86400e3'),
      );
      await js(`__seorap.evaluateStarNudge()`);
      assert.strictEqual(
        await js('__seorap.starNudgeVisible()'),
        true,
        'nudge should show',
      );
      await js(`document.getElementById('nudgeNever').click()`);
      await waitFor('nudge hidden', () =>
        js('__seorap.starNudgeVisible() === false'),
      );
      assert.strictEqual(
        await js('__seorap.starNudgeVisible()'),
        false,
        'nudge hidden after dismiss',
      );
      const r = await js(
        'scrap.getSettings().then(r => r.settings.starNudge.done)',
      );
      assert.strictEqual(r, true, 'dismissal persisted');
    },
  );

  await check('copying a rich note adds no blank lines', async () => {
    await js(`__seorap.setMode('notes')`);
    await js('__seorap.newNote()');
    await js('__seorap.setNoteMd(true)');
    await waitFor('rich editor', () =>
      js("!!document.getElementById('mdEditor')"),
    );
    // 실제로 Enter 를 눌러 가며 친다.
    await js("document.getElementById('mdEditor').focus()");
    for (const [i, line] of ['one', 'two', '', 'three'].entries()) {
      if (i) {
        win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Return' });
        win.webContents.sendInputEvent({
          type: 'char',
          keyCode: String.fromCharCode(13),
        });
        win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Return' });
      }
      if (line) await win.webContents.insertText(line);
    }
    await waitFor('typed', () =>
      js("document.querySelectorAll('#mdEditor > p').length === 4"),
    );
    const ctrl = (keyCode: string): void => {
      const key = { keyCode, modifiers: ['control' as const] };
      win.webContents.sendInputEvent({ type: 'keyDown', ...key });
      win.webContents.sendInputEvent({ type: 'keyUp', ...key });
    };
    const copied = async (what: string): Promise<void> => {
      const text = await waitFor(what, async () => {
        const t = await clipboard.readText();
        return t.includes('three') ? t : null;
      });
      assert.strictEqual(
        text?.replace(/\r\n/g, '\n'),
        'one\ntwo\n\nthree',
        what,
      );
    };
    await clipboard.writeText('복사 전');
    ctrl('A');
    ctrl('C');
    await copied('Ctrl+A, Ctrl+C');
    // 마우스로 처음부터 끝까지 끌어서 고른다.
    await clipboard.writeText('복사 전');
    const [from, to] = (await js(`(() => {
      const ps = document.querySelectorAll('#mdEditor > p');
      const a = ps[0].getBoundingClientRect();
      const b = ps[3].getBoundingClientRect();
      return [
        { x: Math.round(a.left + 1), y: Math.round(a.top + a.height / 2) },
        { x: Math.round(b.left + 300), y: Math.round(b.top + b.height / 2) },
      ];
    })()`)) as [{ x: number; y: number }, { x: number; y: number }];
    const mouse = (
      type: 'mouseDown' | 'mouseMove' | 'mouseUp',
      at: { x: number; y: number },
    ): void =>
      win.webContents.sendInputEvent({
        type,
        ...at,
        button: 'left',
        clickCount: 1,
        modifiers: type === 'mouseMove' ? ['leftbuttondown'] : [],
      });
    // 선택된 글 위에서 끌면 그 글을 옮기는 OS 드래그가 시작되고, 실제 마우스를 놓을 때까지 앱이 멈춘다.
    // 다른 곳을 눌러 선택부터 푼다.
    mouse('mouseDown', to);
    mouse('mouseUp', to);
    await waitFor('selection cleared', () => js('getSelection().isCollapsed'));
    await sleep(100);
    mouse('mouseDown', from);
    mouse('mouseMove', { x: from.x + 20, y: from.y + 10 });
    mouse('mouseMove', to);
    mouse('mouseUp', to);
    await waitFor('dragged', () =>
      js("getSelection().toString().includes('three')"),
    );
    await sleep(100); // 편집기가 selectionchange 를 받을 틈
    ctrl('C');
    await copied('drag, Ctrl+C');
    await waitFor('saved', () =>
      js("!document.getElementById('saveState').className.includes('saving')"),
    );
    await clipboard.writeText('복사 전');
    await js("document.getElementById('btnNoteCopy').click()");
    await copied('copy all button');
    // 다음 테스트가 '열린 메모 없음' 화면을 본다.
    await js('scrap.deleteItems([__seorap.noteId()])');
    await waitFor('closed', () => js('__seorap.noteId() === null'));
  });

  await check('Tab indents a list item that has no parent', async () => {
    await js(`__seorap.setMode('notes')`);
    await js('__seorap.newNote()');
    await js('__seorap.setNoteMd(true)');
    await waitFor('rich editor', () =>
      js("!!document.getElementById('mdEditor')"),
    );
    await js("document.getElementById('mdEditor').focus()");
    const key = (keyCode: string, char = '', shift = false): void => {
      const modifiers = shift ? ['shift' as const] : [];
      win.webContents.sendInputEvent({ type: 'keyDown', keyCode, modifiers });
      if (char) win.webContents.sendInputEvent({ type: 'char', keyCode: char });
      win.webContents.sendInputEvent({ type: 'keyUp', keyCode, modifiers });
    };
    const enter = (): void => key('Return', String.fromCharCode(13));
    const text = (expected: string): Promise<unknown> =>
      waitFor(expected, () =>
        js(`__seorap.editorText().trimEnd() === ${JSON.stringify(expected)}`),
      );
    key('-', '-');
    key('Space', ' ');
    await waitFor('list', () => js("!!document.querySelector('#mdEditor li')"));
    key('Tab');
    key('Tab');
    await win.webContents.insertText('deep');
    await text('- - - deep');
    enter();
    await win.webContents.insertText('next');
    await text('- - - deep\n    - next');
    key('Tab', '', true);
    await text('- - - deep\n  - next');
    assert.strictEqual(
      await js('document.activeElement.id'),
      'mdEditor',
      'focus stays in the editor',
    );
    // 기호는 글이 있는 두 줄에만 보인다.
    assert.deepStrictEqual(
      await js(
        `[...document.querySelectorAll('#mdEditor li')].map((el) => getComputedStyle(el).listStyleType === 'none')`,
      ),
      [true, true, false, false],
    );
    const shotDir = process.env['SEORAP_SHOT_DIR'];
    if (shotDir)
      fs.writeFileSync(
        path.join(shotDir, 'list-indent.png'),
        (await win.webContents.capturePage()).toPNG(),
      );
    // 줄 맨 앞에서 Backspace 로도 한 단계씩 나온다.
    key('Home');
    // 편집기는 커서가 옮겨진 것을 selectionchange 로 뒤늦게 안다.
    await waitFor('caret at start', () =>
      js('getSelection().focusOffset === 0'),
    );
    await sleep(100);
    key('Backspace');
    await text('- - - deep\n- next');
    await js('scrap.deleteItems([__seorap.noteId()])');
    await waitFor('closed', () => js('__seorap.noteId() === null'));
  });

  // 버전 비교와 릴리스 파싱은 tests/unit/main/update.test.ts 가 본다.
  await check('a new version shows up as a button in the rail', async () => {
    // CI 는 영어 Windows 다. 버튼 글자를 비교하므로 언어를 정해 둔다.
    await js(`scrap.setSettings({ language: 'ko' })`);
    await waitFor('ko applied', () =>
      js("document.documentElement.lang === 'ko'"),
    );
    assert.strictEqual(await js('__seorap.updateVisible()'), false);
    await js(
      `__seorap.showUpdate({ info: { version: '9.9.9', url: 'https://example.com', publishedAt: 0 }, inApp: true, phase: 'idle', percent: 0 })`,
    );
    assert.strictEqual(await js('__seorap.updateVisible()'), true);
    assert.strictEqual(
      await js(`document.getElementById('railUpdateLabel').textContent`),
      'v9.9.9',
    );
    const show = (phase: string, percent: number): Promise<unknown> =>
      js(
        `__seorap.showUpdate({ info: { version: '9.9.9', url: 'https://example.com', publishedAt: 0 }, inApp: true, phase: '${phase}', percent: ${percent} })`,
      );
    await show('downloading', 42);
    assert.deepStrictEqual(
      await js(
        `[document.getElementById('railUpdateLabel').textContent, document.getElementById('railUpdate').disabled]`,
      ),
      ['42%', true],
    );
    await show('ready', 100);
    assert.deepStrictEqual(
      await js(
        `[document.getElementById('railUpdateLabel').textContent, document.getElementById('railUpdate').disabled]`,
      ),
      ['다시 시작', false],
    );
  });

  await check(
    'language switch re-renders static and dynamic strings',
    async () => {
      await js(`scrap.setSettings({ language: 'en' })`);
      await waitFor('en applied', () =>
        js("document.documentElement.lang === 'en'"),
      );
      assert.strictEqual(await js(`document.documentElement.lang`), 'en');
      assert.strictEqual(
        await js(`document.getElementById('search').placeholder`),
        'Search (Ctrl+F)',
      );
      assert.strictEqual(
        await js(
          `document.querySelector('.rail-btn[data-mode="board"] span').textContent`,
        ),
        'Board',
      );
      assert.strictEqual(
        await js(
          `document.querySelector('.chip[data-type="image"] span').textContent`,
        ),
        'Image',
      );
      assert.strictEqual(await js(`document.title`), 'Seorap');
      assert.strictEqual(
        await js(`document.getElementById('noteTitle').textContent`),
        'Notes',
      );
      await js(`scrap.setSettings({ language: 'ko' })`);
      await waitFor('ko applied', () =>
        js("document.documentElement.lang === 'ko'"),
      );
      assert.strictEqual(
        await js(`document.getElementById('search').placeholder`),
        '검색 (Ctrl+F)',
      );
      assert.strictEqual(
        await js(
          `document.querySelector('.rail-btn[data-mode="board"] span').textContent`,
        ),
        '보드',
      );
    },
  );

  log(failures.length ? `FAILED: ${failures.join(', ')}` : 'ALL PASSED');
  app.exit(failures.length ? 1 : 0);
}
